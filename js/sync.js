/* ==========================================================================
   SynkraOS · sync.js
   Sincronización entre los dispositivos de un mismo negocio.

   Cómo funciona: cada dispositivo trabaja contra sus propios datos y anota
   los cambios en un registro (`Store.track`). Cada cierto tiempo se los manda
   al servidor del local y se trae los de los demás.

   Decisiones que conviene conocer:

   1. El servidor está en la red del cliente, no en internet. Si se cae la
      línea exterior, las tablets se siguen sincronizando entre ellas por la
      wifi del local. Sin conexión de ningún tipo, cada una sigue trabajando
      sola y sube lo suyo cuando vuelve.

   2. Sincronizar NUNCA bloquea la interfaz. Si el servidor no responde, se
      anota y se reintenta; el usuario no se entera.

   3. Ante un conflicto gana el cambio más reciente. Para casi todo es lo
      correcto: si dos profesores marcan al mismo alumno, vale la última
      marca. La excepción conocida está documentada abajo.
   ========================================================================== */

const Sync = (() => {
  'use strict';

  const CONFIG_KEY = 'synkraos_sync';
  const DEVICE_KEY = 'synkraos_device';
  const INTERVALO_MS = 45_000;
  const TIEMPO_MAXIMO_MS = 12_000;

  let temporizador = null;
  let sincronizando = false;
  let ultimo = null; // { at, ok, subidos, bajados, error }
  const oyentes = new Set();

  /* ------------------------------------------------------ IDENTIDAD --- */

  /**
   * Identificador del dispositivo. Hace falta para dos cosas: que el servidor
   * no le devuelva a una tablet sus propios cambios, y para saber de dónde
   * viene cada dato cuando algo no cuadra.
   */
  function deviceId() {
    let id = S.storage.get(DEVICE_KEY);
    if (!id) {
      id = `dev_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      S.storage.set(DEVICE_KEY, id);
    }
    return id;
  }

  /* --------------------------------------------------- CONFIGURACIÓN --- */

  /* `clave` es la del servidor del local. Sin ella el servidor no sincroniza,
     y así nadie que esté en la misma wifi puede pedir los datos del negocio. */
  const configDefecto = { url: '', clave: '', activo: false, cursores: {} };

  function config() {
    const guardada = S.storage.json(CONFIG_KEY, null);
    return { ...configDefecto, ...(guardada || {}) };
  }

  function guardarConfig(cambios) {
    const nueva = { ...config(), ...cambios };
    S.storage.set(CONFIG_KEY, JSON.stringify(nueva));
    return nueva;
  }

  /** Hasta qué número de secuencia tiene ya este dispositivo, por negocio. */
  const cursor = (businessId) => Number(config().cursores[businessId]) || 0;

  function guardarCursor(businessId, seq) {
    const actual = config();
    actual.cursores[businessId] = seq;
    S.storage.set(CONFIG_KEY, JSON.stringify(actual));
  }

  /** Normaliza lo que teclea alguien: «192.168.1.50» → «http://192.168.1.50:8787». */
  function normalizarUrl(texto) {
    let url = String(texto || '').trim();
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    url = url.replace(/\/+$/, '');
    if (!/:\d+$/.test(url) && !/^https:/i.test(url)) url = `${url}:8787`;
    return url;
  }

  /* ------------------------------------------------------- CONEXIÓN --- */

  async function pedir(ruta, cuerpo, url = config().url, clave = config().clave) {
    if (!url) throw new Error('No hay servidor configurado');

    // Sin límite de tiempo, una tablet fuera de cobertura se quedaría
    // esperando para siempre y el temporizador se acumularía.
    const corte = new AbortController();
    const alarma = setTimeout(() => corte.abort(), TIEMPO_MAXIMO_MS);

    try {
      const respuesta = await fetch(`${url}${ruta}`, {
        method: cuerpo ? 'POST' : 'GET',
        headers: {
          ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
          ...(clave ? { 'x-synkra-local': clave } : {}),
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: corte.signal,
      });
      // Estos tres tienen arreglo conocido, así que se dice cuál en lugar de
      // soltar un número que no ayuda a nadie.
      if (respuesta.status === 401) {
        throw new Error('La clave del servidor no es correcta. Revísala en Ajustes.');
      }
      if (respuesta.status === 429) {
        throw new Error('Demasiados intentos con clave equivocada. Espera un cuarto de hora.');
      }
      if (respuesta.status === 503) {
        throw new Error('El servidor del local no tiene clave configurada. Avisa a Synkra.');
      }
      if (!respuesta.ok) throw new Error(`El servidor respondió ${respuesta.status}`);
      return await respuesta.json();
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('El servidor no responde');
      // «Failed to fetch» es lo que dice el navegador cuando no hay nadie al
      // otro lado. Al usuario hay que decírselo en su idioma y con la causa
      // probable, que casi siempre es la misma.
      if (error instanceof TypeError) {
        throw new Error('No se llega al servidor. Comprueba que está encendido y en la misma wifi.');
      }
      throw new Error(error.message || 'No se pudo conectar');
    } finally {
      clearTimeout(alarma);
    }
  }

  /** Comprueba que hay un servidor de SynkraOS al otro lado. */
  async function probar(url, clave) {
    const datos = await pedir('/salud', null, normalizarUrl(url), clave);
    if (!datos || datos.servicio !== 'SynkraOS') {
      throw new Error('Ahí hay algo, pero no es un servidor de SynkraOS');
    }
    return datos;
  }

  /**
   * Comprueba la clave del local sin tocar nada.
   *
   * Se manda una sincronización vacía: si la clave está mal, el servidor
   * contesta 401 y se sabe al configurar, no dos días después cuando alguien
   * se da cuenta de que su tablet no sube nada.
   */
  async function probarClave(url, clave) {
    await pedir(
      '/sync',
      { businessId: Store.business ? Store.business.id : 'prueba', deviceId: deviceId(), desde: 0, cambios: [] },
      normalizarUrl(url),
      clave
    );
    return true;
  }

  /* --------------------------------------------------------- ENVÍO --- */

  /**
   * Empaqueta los cambios pendientes con el registro completo.
   *
   * El registro de cambios solo guarda «qué» cambió, no el contenido: así no
   * ocupa espacio de más. El contenido se busca aquí, en el momento de subir,
   * que además garantiza que se envía la última versión y no una intermedia.
   */
  function empaquetar(businessId) {
    const bucket = Store.data.businessData[businessId] || {};
    const vistos = new Set();
    const paquete = [];
    let hastaSeq = 0;

    // De atrás hacia delante: de cada registro solo interesa su último estado.
    for (const entrada of [...Store.pendingChanges()].reverse()) {
      if (entrada.businessId !== businessId) continue;
      // Hasta dónde se ha enviado se decide aquí, no al volver la respuesta:
      // lo que se anote mientras el envío viaja no se ha enviado, y darlo por
      // enviado era perderlo.
      if (entrada.seq > hastaSeq) hastaSeq = entrada.seq;
      const clave = `${entrada.collection}:${entrada.id}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);

      const lista = bucket[entrada.collection];
      const registro = Array.isArray(lista) ? lista.find((x) => x.id === entrada.id) : null;

      // Si el registro ya no está, es un borrado aunque la anotación dijera
      // otra cosa: el estado real del dispositivo manda sobre el histórico.
      paquete.push({
        collection: entrada.collection,
        id: entrada.id,
        op: registro ? 'upsert' : 'delete',
        at: registro?.updatedAt || entrada.at,
        by: entrada.by,
        record: registro || null,
      });
    }

    return { paquete: paquete.reverse(), hastaSeq };
  }

  /**
   * Aplica lo que llega de otros dispositivos.
   *
   * Importante: lo recibido NO se vuelve a anotar en el registro de cambios.
   * Si se anotara, cada tablet devolvería al servidor lo que acaba de recibir
   * y la sincronización no pararía nunca.
   */
  function aplicar(businessId, cambios) {
    const bucket = Store.ensureBusinessData(businessId);
    let aplicados = 0;

    for (const cambio of cambios) {
      const lista = bucket[cambio.collection];
      if (!Array.isArray(lista)) continue; // colección de una versión más nueva

      const indice = lista.findIndex((x) => x.id === cambio.id);

      if (cambio.op === 'delete') {
        if (indice >= 0) {
          lista.splice(indice, 1);
          aplicados += 1;
        }
        continue;
      }
      if (!cambio.record) continue;

      // La asistencia no puede resolverse por «gana el más reciente»: la hoja
      // del día la comparten todas las clases, así que quedarse solo con la
      // última versión borraría la lista que otro maestro acaba de pasar. Se
      // unen las dos. `absorberAsistencia` también entiende los registros de
      // la versión anterior, uno por alumno, que siguen llegando de las
      // tablets que aún no se hayan actualizado.
      if (cambio.collection === 'asistencias') {
        if (Store.absorberAsistencia(bucket, cambio.record)) aplicados += 1;
        continue;
      }

      // El que ya está gana si es más reciente: puede haberse editado aquí
      // mientras el cambio viajaba.
      if (indice >= 0) {
        const mio = String(lista[indice].updatedAt || '');
        const suyo = String(cambio.record.updatedAt || cambio.at || '');
        if (mio > suyo) continue;
        lista[indice] = cambio.record;
      } else {
        lista.push(cambio.record);
      }
      aplicados += 1;
    }

    return aplicados;
  }

  /* ------------------------------------------------------- CICLO --- */

  function avisar() {
    for (const oyente of oyentes) {
      try {
        oyente(ultimo);
      } catch (_) {
        /* un oyente roto no puede tumbar la sincronización */
      }
    }
  }

  /**
   * Una vuelta completa: subir lo mío, bajar lo de los demás.
   * Devuelve el resumen; nunca lanza.
   */
  async function ahora({ silencioso = true } = {}) {
    const ajustes = config();
    const business = Store.business;

    if (!ajustes.activo || !ajustes.url) return { ok: false, motivo: 'apagado' };
    if (!business) return { ok: false, motivo: 'sin_negocio' };
    if (sincronizando) return { ok: false, motivo: 'en_curso' };

    sincronizando = true;
    const businessId = business.id;

    try {
      const { paquete, hastaSeq } = empaquetar(businessId);
      const respuesta = await pedir('/sync', {
        businessId,
        deviceId: deviceId(),
        desde: cursor(businessId),
        cambios: paquete,
      });

      const bajados = aplicar(businessId, respuesta.cambios || []);
      guardarCursor(businessId, Number(respuesta.seq) || cursor(businessId));

      // Solo se marcan como enviados los cambios que iban en este paquete y
      // que el servidor confirmó.
      if (paquete.length) Store.markSynced(hastaSeq);

      if (bajados) Store.guardarYa();

      ultimo = {
        at: new Date().toISOString(),
        ok: true,
        subidos: respuesta.aceptados ?? paquete.length,
        bajados,
      };
      avisar();

      if (!silencioso) {
        S.toast(
          bajados || ultimo.subidos
            ? `Sincronizado · ${ultimo.subidos} enviados, ${bajados} recibidos`
            : 'Todo al día',
          'success'
        );
      }
      return ultimo;
    } catch (error) {
      ultimo = { at: new Date().toISOString(), ok: false, error: error.message };
      avisar();
      if (!silencioso) S.toast(`No se pudo sincronizar: ${error.message}`, 'error', 6000);
      return ultimo;
    } finally {
      sincronizando = false;
    }
  }

  /* ------------------------------------------------------ ARRANQUE --- */

  // Se guarda para poder quitarlo: `arrancar` se llama en cada entrada y cada
  // vez que se cambia la configuración, y sin esto se iba acumulando un
  // oyente más en cada llamada. Al volver la wifi disparaban todos a la vez.
  const alVolverLaRed = () => ahora();

  function arrancar() {
    parar();
    if (!config().activo) return;

    // Al volver la conexión se sincroniza en cuanto se puede, sin esperar al
    // siguiente turno: es el momento en que hay más cosas que subir.
    window.addEventListener('online', alVolverLaRed);
    temporizador = setInterval(() => {
      if (navigator.onLine !== false) ahora();
    }, INTERVALO_MS);
    setTimeout(() => ahora(), 2500);
  }

  function parar() {
    if (temporizador) clearInterval(temporizador);
    temporizador = null;
    window.removeEventListener('online', alVolverLaRed);
  }

  const estado = () => ({
    ...config(),
    deviceId: deviceId(),
    ultimo,
    pendientes: Store.business
      ? Store.pendingChanges().filter((e) => e.businessId === Store.business.id).length
      : 0,
  });

  const alCambiar = (fn) => {
    oyentes.add(fn);
    return () => oyentes.delete(fn);
  };

  return {
    estado, config, guardarConfig, normalizarUrl, probar, probarClave,
    ahora, arrancar, parar, alCambiar, deviceId,
  };
})();
