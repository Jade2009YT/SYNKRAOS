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

  /* ------------------------------------------------- LOS DATOS DE SYNKRA --- */

  /*
     El CRM, las facturas, los contratos, la wiki y la agenda de Synkra no son
     de ningún negocio: son de la empresa. Y hasta ahora eso significaba que
     NO VIAJABAN. Se anotaban con `businessId: null`, y como `ahora()` exige un
     negocio abierto —y un admin de Synkra no tiene ninguno abierto— no se
     subían jamás. Todo eso vivía en un solo aparato: el portátil que se
     rompiera se llevaba el CRM entero.

     Se arregla tratándolos como un negocio más, con este identificador
     reservado. Así se reutiliza tal cual todo el mecanismo —cursores, cola de
     salida, protocolo del servidor— sin inventar un segundo camino que
     mantener.

     PERO NO PUEDEN IR AL MISMO SERVIDOR, y esto es lo importante.

     El servidor de sincronización es el del LOCAL DEL CLIENTE: el NAS del
     colegio, el mini-PC del restaurante. Subir ahí los datos de Synkra
     pondría los leads de otros clientes, los precios y las facturas al
     alcance de quien tenga la clave de ese local. Por eso los datos de
     Synkra llevan su propio destino, aparte, y si no está configurado
     sencillamente no se sincronizan — que es lo que pasaba antes, solo que
     ahora se dice.
  */
  const ID_SYNKRA = '__synkra__';
  const PREFIJO_SYNKRA = 'synkra.';
  const esSynkra = (id) => id === ID_SYNKRA;

  /* En la cola de salida los cambios de Synkra van con `businessId: null`. */
  const negocioDe = (entrada) => entrada.businessId ?? ID_SYNKRA;

  /* Se anotan como `synkra.wiki`, pero dentro del contenedor la lista se
     llama `wiki` a secas. */
  const claveEnBucket = (col) => (col.startsWith(PREFIJO_SYNKRA) ? col.slice(PREFIJO_SYNKRA.length) : col);

  const bucketDe = (bid) => (esSynkra(bid) ? Store.synkra : Store.data.businessData[bid] || {});

  /*
     Las cuentas de las personas son un caso aparte, y hasta hoy NO viajaban.

     `data.users` es una lista global del aparato, con la gente de todos los
     negocios mezclada, no una colección dentro del bucket de uno. Como no
     estaba en `COLLECTIONS` y nadie llamaba a `touch('users', ...)`, las altas
     y bajas de empleados se quedaban en la tablet donde se hicieron.

     Lo que eso significa en un negocio de verdad: das de alta a un camarero en
     la tablet de la barra y en la de la sala no existe. No puede entrar. Hay
     que crearlo otra vez a mano en cada aparato, con el riesgo de que acabe
     con dos fichas distintas y los fichajes repartidos entre ambas.

     Aquí se tratan como una colección más, pero filtrando por negocio: al
     sincronizar el colegio viajan los usuarios del colegio y ninguno más. Eso
     importa porque la lista es global: sin el filtro, la tablet de un cliente
     recibiría las cuentas de los demás.
  */
  const COL_USUARIOS = 'users';
  const usuariosDe = (bid) => (Store.data.users || []).filter((u) => u && u.businessId === bid);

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

  /* ----------------------------------------------------------- RELOJ --- */

  /*
     El problema del reloj, que en Guinea no es teórico.

     «Gana el cambio más reciente» se decide comparando fechas. Una tablet
     barata que se queda sin batería pierde la hora, y al encenderla puede
     ponerse en 2035 o en 2010. Si se pone en 2035, TODO lo que escriba gana
     para siempre: cada vez que sincronice pisará el trabajo bueno de las
     demás, y nadie entenderá por qué las notas vuelven solas a como estaban.

     Dos defensas:

     1. Nada que llegue con fecha muy por delante de la de aquí se guarda con
        esa fecha: se le pone la de ahora. Sigue ganando este conflicto (acaba
        de llegar, es lo razonable), pero deja de ganar los de mañana.

     2. El servidor manda su hora en cada respuesta. Si la tablet va muy
        desviada, se avisa a quien la está usando, que es el único que puede
        arreglarlo de verdad: poniendo bien la hora.
  */
  const MARGEN_FUTURO_MS = 24 * 60 * 60 * 1000;
  const DESVIO_AVISO_MS = 10 * 60 * 1000;
  let avisadoDelReloj = false;

  /*
     Cuánto se desvía el reloj de esta tablet respecto al del servidor.

     Importa porque la comprobación de «esto viene con fecha del futuro» no
     puede hacerse contra un reloj que también puede estar roto: si la tablet
     rota fuera esta, daría por futuro todo lo que llega y rechazaría el
     trabajo bueno de las demás. El servidor del local es el único reloj que
     comparten todas, así que es el que manda.
  */
  let desfaseServidor = 0;

  const ahoraDeVerdad = () => Date.now() - desfaseServidor;

  /** Si una fecha está tan adelantada que solo puede venir de un reloj roto. */
  const fechaImposible = (valor) => {
    const cuando = Date.parse(valor);
    return !Number.isFinite(cuando) || cuando > ahoraDeVerdad() + MARGEN_FUTURO_MS;
  };

  /**
   * Deja la fecha en algo con lo que se pueda comparar.
   *
   * Una fecha imposible se sustituye por la de llegada: así el registro entra
   * (alguien hizo ese cambio y no se tira), pero deja de ser eternamente «el
   * más reciente» y el siguiente que edite ese dato podrá corregirlo.
   */
  function fechaSensata(valor) {
    if (fechaImposible(valor)) return new Date(ahoraDeVerdad()).toISOString();
    return new Date(Date.parse(valor)).toISOString();
  }

  /** Compara el reloj de esta tablet con el del servidor y avisa una vez. */
  function comprobarReloj(horaServidor) {
    if (!horaServidor) return;
    const suya = Date.parse(horaServidor);
    if (!Number.isFinite(suya)) return;

    const desvio = Date.now() - suya;
    desfaseServidor = desvio;
    if (Math.abs(desvio) < DESVIO_AVISO_MS || avisadoDelReloj) return;

    avisadoDelReloj = true;
    const minutos = Math.round(Math.abs(desvio) / 60000);
    const cuanto =
      minutos < 120 ? `${minutos} minutos` : minutos < 2880 ? `${Math.round(minutos / 60)} horas` : `${Math.round(minutos / 1440)} días`;
    S.toast(
      `La hora de esta tablet va ${cuanto} ${desvio > 0 ? 'adelantada' : 'atrasada'}. ` +
        'Corrígela en los ajustes del aparato: si no, sus cambios se mezclarán mal con los de las demás.',
      'warning',
      12000
    );
  }

  let avisadoDeRegistrosRotos = false;

  /** Avisa una vez de que hay un aparato mandando fechas imposibles. */
  function avisarDeRelojRoto() {
    if (avisadoDeRegistrosRotos) return;
    avisadoDeRegistrosRotos = true;
    S.toast(
      'Hay un aparato con la hora mal: sus cambios llegan fechados en el futuro y se han ' +
        'descartado para no pisar lo que hay aquí. Revisa la hora de las tablets.',
      'warning',
      12000
    );
  }

  /* --------------------------------------------------- CONFIGURACIÓN --- */

  /* `clave` es la del servidor del local. Sin ella el servidor no sincroniza,
     y así nadie que esté en la misma wifi puede pedir los datos del negocio.

     `destino` dice CONTRA QUÉ se sincroniza, y es lo que permite empezar con
     Supabase y pasarse al NAS del local cuando esté montado sin tocar la app:

       'local'    · el servidor del NAS o del mini-PC (servidor/)
       'supabase' · la función `sincronizar` (supabase/)

     Los dos hablan el mismo contrato a propósito. Lo único que cambia es la
     dirección y un par de cabeceras, que es de lo que se ocupa `pedir()`.

     `anon` es la clave pública de Supabase. Es pública de verdad —va dentro
     de la app, así que la tiene cualquiera— y por eso no autoriza nada por sí
     sola: quien autoriza es `clave`, la del negocio. Las tablas están cerradas
     con RLS justamente para que esta no sirva para leer nada. */
  const configDefecto = {
    destino: 'local', url: '', clave: '', anon: '', activo: false, cursores: {},
    /* El destino de los datos de Synkra, aparte del del negocio y por el
       motivo explicado arriba: no pueden acabar en el servidor de un cliente.
       Apagado mientras no haya un servidor propio, que es hoy. */
    synkraActivo: false, synkraDestino: 'local', synkraUrl: '', synkraClave: '', synkraAnon: '',
  };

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

  /**
   * A dónde va cada ruta y con qué cabeceras, según el destino.
   *
   * En el NAS las rutas son `/sync` y `/salud`. En Supabase cada función
   * tiene su propia dirección, y además hay que mandar la clave pública en
   * `apikey` —es como Supabase enruta la petición al proyecto correcto—.
   *
   * Quien AUTORIZA sigue siendo `x-synkra-local`, la clave del negocio, en los
   * dos casos. La pública de Supabase no abre nada por sí sola.
   */
  function destinoDe(ruta, opciones = {}) {
    const cfg = { ...config(), ...opciones };
    if (cfg.destino !== 'supabase') {
      return {
        url: `${cfg.url}${ruta}`,
        cabeceras: cfg.clave ? { 'x-synkra-local': cfg.clave } : {},
      };
    }

    /* En Supabase TODAS las rutas las atiende la misma función.

       El servidor del local distingue por ruta (`/sync`, `/salud`); en
       Supabase solo hay una Edge Function, y se llama `sincronizar` —así lo
       exige `supabase/LEEME.md`, y el nombre no es negociable porque es lo
       que forma la dirección.

       Aquí antes se derivaba el nombre de la ruta, así que `/sync` acababa
       pidiendo `/functions/v1/sync`: una función que no existe. Resultado:
       404 en todas las sincronizaciones contra Supabase, y ninguna posible.

       Lo peor era el diagnóstico. `/salud` sí apuntaba bien a `sincronizar`,
       de modo que al configurar el servidor la comprobación de conexión
       pasaba y fallaba la de la clave —con un «El servidor respondió 404»
       encima del campo de la clave—. Quien lo viera habría estado un rato
       revisando una clave que estaba perfecta. */
    const funcion = 'sincronizar';
    return {
      url: `${cfg.url.replace(/\/+$/, '')}/functions/v1/${funcion}`,
      cabeceras: {
        ...(cfg.clave ? { 'x-synkra-local': cfg.clave } : {}),
        ...(cfg.anon ? { apikey: cfg.anon, Authorization: `Bearer ${cfg.anon}` } : {}),
      },
    };
  }

  async function pedir(ruta, cuerpo, url = config().url, clave = config().clave, extra = {}) {
    if (!url) throw new Error('No hay servidor configurado');

    const { url: direccion, cabeceras } = destinoDe(ruta, { url, clave, ...extra });

    // Sin límite de tiempo, una tablet fuera de cobertura se quedaría
    // esperando para siempre y el temporizador se acumularía.
    const corte = new AbortController();
    const alarma = setTimeout(() => corte.abort(), TIEMPO_MAXIMO_MS);

    try {
      const respuesta = await fetch(direccion, {
        method: cuerpo ? 'POST' : 'GET',
        headers: {
          ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
          ...cabeceras,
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

  /**
   * Comprueba que hay un servidor de SynkraOS al otro lado.
   *
   * Contra el NAS se pregunta por `/salud`, que contesta quién es. Supabase no
   * tiene esa ruta —cada función es una dirección— así que allí se comprueba
   * lo que de verdad importa: que la función de sincronizar responda y acepte
   * la clave del negocio. Si contesta, está bien puesta.
   */
  async function probar(url, clave, extra = {}) {
    const destino = extra.destino || config().destino;
    if (destino === 'supabase') {
      await probarClave(url, clave, extra);
      return { servicio: 'SynkraOS', destino: 'supabase' };
    }
    const datos = await pedir('/salud', null, normalizarUrl(url), clave, extra);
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
  async function probarClave(url, clave, extra = {}) {
    await pedir(
      '/sync',
      { businessId: Store.business ? Store.business.id : 'prueba', deviceId: deviceId(), desde: 0, cambios: [] },
      normalizarUrl(url),
      clave,
      extra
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
    const bucket = bucketDe(businessId);
    const vistos = new Set();
    const paquete = [];
    let hastaSeq = 0;

    // La lista de usuarios de este negocio se filtra UNA vez, no en cada
    // vuelta: es un filtro sobre la lista global (la gente de todos los
    // negocios), y recalcularlo por cada cambio de cuenta era trabajo de más
    // en cada sincronización.
    const usuarios = usuariosDe(businessId);

    // De atrás hacia delante: de cada registro solo interesa su último estado.
    for (const entrada of [...Store.pendingChanges()].reverse()) {
      if (negocioDe(entrada) !== businessId) continue;
      // Hasta dónde se ha enviado se decide aquí, no al volver la respuesta:
      // lo que se anote mientras el envío viaja no se ha enviado, y darlo por
      // enviado era perderlo.
      if (entrada.seq > hastaSeq) hastaSeq = entrada.seq;
      const clave = `${entrada.collection}:${entrada.id}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);

      const lista =
        entrada.collection === COL_USUARIOS
          ? usuarios
          : bucket[claveEnBucket(entrada.collection)];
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
    const bucket = esSynkra(businessId) ? Store.synkra : Store.ensureBusinessData(businessId);
    let aplicados = 0;
    let tocadoElStock = false;

    for (const cambio of cambios) {
      // Lo que llega de fuera no se da por bueno. El servidor puede ser una
      // versión más nueva, más vieja, o estar teniendo un mal día; y entre él
      // y aquí hay una wifi de local. Un registro mal formado metido en la
      // lista no revienta al guardarlo: revienta tres pantallas más allá,
      // cuando alguien abre la ficha de un alumno que resulta ser la cadena
      // «null».
      if (!cambio || typeof cambio !== 'object') continue;
      if (typeof cambio.collection !== 'string' || typeof cambio.id !== 'string' || !cambio.id) continue;

      /* Las cuentas no viven en el bucket del negocio sino en la lista
         global del aparato, así que se atienden aparte. Al escribirlas se
         les fuerza el `businessId` de ESTA sincronización: un servidor que
         devolviera una cuenta con otro negocio dentro no puede colar gente
         en un negocio que no es el suyo. */
      let lista;
      if (cambio.collection === COL_USUARIOS) {
        if (!Array.isArray(Store.data.users)) Store.data.users = [];
        if (cambio.record && typeof cambio.record === 'object') cambio.record.businessId = businessId;
        lista = Store.data.users;
      } else {
        // `hasOwn` y no `in`: `bucket['constructor']` existe en todo objeto y
        // no es una colección de nadie.
        const clave = claveEnBucket(cambio.collection);
        if (!Object.prototype.hasOwnProperty.call(bucket, clave)) continue;
        lista = bucket[clave];
      }
      if (!Array.isArray(lista)) continue; // colección de una versión más nueva

      const indice = lista.findIndex((x) => x.id === cambio.id);

      if (cambio.op === 'delete') {
        if (indice >= 0) {
          /* Un negocio solo puede borrar cuentas SUYAS.

             La lista de usuarios es global —está la gente de todos los
             negocios del aparato— y sin esta comprobación el canal del
             restaurante podía tirar la cuenta de la directora del colegio.
             Y no hacía falta mala fe: basta con que una cuenta ajena se
             anote por error en la cola de salida. Al empaquetar no se
             encuentra entre las del negocio, así que sale como borrado, y
             al aplicarlo la otra tablet la borraba de verdad.

             Con la ficha ya borrada, esa persona no puede entrar en su
             propio negocio y nadie sabe por qué. */
          if (cambio.collection === COL_USUARIOS && lista[indice]?.businessId !== businessId) continue;

          lista.splice(indice, 1);
          if (cambio.collection === 'movimientos' || cambio.collection === 'productos') tocadoElStock = true;
          aplicados += 1;
        }
        continue;
      }
      // Cualquier operación que no se reconozca se ignora: si una versión más
      // nueva inventa una, esta no debe adivinar qué significa.
      if (cambio.op && cambio.op !== 'upsert') continue;

      // El registro tiene que ser un objeto de verdad y ser quien dice ser: un
      // registro con otro id dentro acabaría guardado bajo un id que no es el
      // suyo, y a partir de ahí ni se encuentra ni se borra ni se sincroniza.
      const registro = cambio.record;
      if (!registro || typeof registro !== 'object' || Array.isArray(registro)) continue;
      if (registro.id !== cambio.id) continue;

      /*
         Una tablet con el reloj en 2035 no puede pisar el trabajo bueno.

         Cuando la fecha que trae es imposible, su «yo soy más reciente» no
         vale nada: sabemos que su reloj miente. Si aquí ya hay algo, se
         conserva lo de aquí, que es de lo único de lo que tenemos constancia.
         Si no hay nada, entra igualmente con la fecha de llegada: es un dato
         que alguien metió y tirarlo sería peor.
      */
      const fechaRota = fechaImposible(registro.updatedAt || cambio.at);
      if (fechaRota && indice >= 0) {
        avisarDeRelojRoto();
        continue;
      }
      registro.updatedAt = fechaSensata(registro.updatedAt || cambio.at);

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

      /* Una cuenta ajena tampoco se puede PISAR desde el canal de otro
         negocio, igual que no se puede borrar. Es la otra mitad del mismo
         agujero: al empaquetar se le fuerza el businessId de este canal
         (arriba), así que un upsert de la cuenta de la directora del colegio
         llegado por el canal del restaurante la sobreescribiría Y se la
         llevaría al restaurante, dejándola fuera de su propio negocio. Se
         protege solo lo que ya existe y es de otro; una cuenta nueva de este
         negocio (indice < 0) entra con normalidad. */
      if (cambio.collection === COL_USUARIOS && indice >= 0 && lista[indice].businessId !== businessId) {
        continue;
      }

      // El que ya está gana si es más reciente: puede haberse editado aquí
      // mientras el cambio viajaba.
      if (indice >= 0) {
        const mio = String(lista[indice].updatedAt || '');
        const suyo = String(registro.updatedAt || '');
        if (mio > suyo) continue;

        /*
           Las existencias son la excepción, y no es un capricho.

           «Gana el más reciente» vale para el nombre, el precio o los
           alérgenos: son datos que alguien escribe entero y el último que lo
           escribió sabe más. Con el stock es al revés. Dos tablets que venden
           a la vez no se contradicen, cada una apunta una salida distinta, y
           quedarse con una de las dos pierde la otra: 40 - 2 y 40 - 3 acaban
           en 37 o en 38, nunca en los 35 que hay de verdad en el almacén.

           Así que el número que viene de fuera se descarta y el bueno sale de
           sumar el libro de movimientos, que sí se junta sin perder nada
           porque cada apunte lleva su identificador. Se recalcula al final,
           cuando ya han entrado todos los movimientos de esta tanda.
        */
        if (cambio.collection === 'productos') {
          registro.stock = lista[indice].stock;
          tocadoElStock = true;
        }
        lista[indice] = registro;
      } else {
        lista.push(registro);
      }
      if (cambio.collection === 'movimientos') tocadoElStock = true;
      aplicados += 1;
    }

    // Ahora que están todos los apuntes, el stock vuelve a ser la suma.
    if (tocadoElStock) Store.recalcularStock(bucket);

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
  /**
   * Sube y baja los datos propios de Synkra (CRM, facturas, contratos, wiki,
   * la agenda personal).
   *
   * Va contra SU servidor, no contra el del cliente. Si no está configurado
   * no hace nada y lo dice: es mejor un «no está configurado» que una
   * sensación de que los datos están a salvo cuando no lo están.
   *
   * `markSynced` recibe `null` y no `ID_SYNKRA`: en la cola de salida estas
   * entradas llevan `businessId: null`, y ese es el valor con el que hay que
   * buscarlas. Confundirlo dejaría los cambios sin marcar y se reenviarían
   * para siempre.
   */
  async function ahoraSynkra({ silencioso = true } = {}) {
    const c = config();
    if (!c.synkraActivo || !c.synkraUrl) return { ok: false, motivo: 'synkra_sin_configurar' };
    if (!Store.isSynkraAdmin?.()) return { ok: false, motivo: 'no_eres_synkra' };

    // El mismo cerrojo que la sincronización del negocio, y por dos motivos.
    // Uno: el arranque, el temporizador y el «ha vuelto la red» pueden disparar
    // esto a la vez; dos vueltas solapadas empaquetan los mismos cambios y las
    // dos avanzan el cursor, dando por enviado lo que la segunda aún tenía
    // pendiente —se pierden o se duplican datos del CRM—. Dos: la cola de
    // salida y `Store.data` los comparten con la sincronización del negocio,
    // así que tampoco deben pisarse entre ellas.
    if (sincronizando) return { ok: false, motivo: 'en_curso' };
    sincronizando = true;

    try {
      const { paquete, hastaSeq } = empaquetar(ID_SYNKRA);
      const respuesta = await pedir(
        '/sync',
        { businessId: ID_SYNKRA, deviceId: deviceId(), desde: cursor(ID_SYNKRA), cambios: paquete },
        c.synkraUrl,
        c.synkraClave,
        { destino: c.synkraDestino, anon: c.synkraAnon }
      );

      // Aprender el desfase del reloj del servidor también aquí. En un aparato
      // que SOLO lleva datos de Synkra (el portátil de la oficina), esta es la
      // única sincronización que corre; sin esto, un reloj adelantado nunca se
      // detecta y sus cambios ganarían siempre, que es justo lo que la
      // maquinaria del reloj existe para impedir.
      comprobarReloj(respuesta.hora);
      const bajados = aplicar(ID_SYNKRA, respuesta.cambios || []);
      guardarCursor(ID_SYNKRA, Number(respuesta.seq) || cursor(ID_SYNKRA));
      if (paquete.length) Store.markSynced(hastaSeq, null);
      if (bajados) Store.guardarYa();

      if (!silencioso) S.toast(`Datos de Synkra al día · ${paquete.length} enviados, ${bajados} recibidos`, 'success');
      return { ok: true, subidos: paquete.length, bajados };
    } catch (error) {
      if (!silencioso) S.toast(`No se pudieron sincronizar los datos de Synkra: ${error.message}`, 'error', 6000);
      return { ok: false, error: error.message };
    } finally {
      sincronizando = false;
    }
  }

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

      comprobarReloj(respuesta.hora);
      const bajados = aplicar(businessId, respuesta.cambios || []);

      // Las órdenes a distancia viajan dentro de la ficha del aparato, así que
      // llegan aquí como cualquier otro cambio. Se miran justo después de
      // aplicarlos: es lo que hace que una tablet extraviada se bloquee o se
      // borre en menos de un minuto sin necesitar un canal aparte.
      try {
        if (bajados) Geo.obedecer();
      } catch (_) {
        /* que una orden mal formada no rompa la sincronización */
      }
      guardarCursor(businessId, Number(respuesta.seq) || cursor(businessId));

      // Solo se marcan como enviados los cambios que iban en este paquete y
      // que el servidor confirmó. El negocio se pasa siempre: el outbox lo
      // comparten todos los del aparato y los números corren seguidos entre
      // ellos, así que sin acotarlo se daban por enviados cambios de otro
      // negocio que nunca salieron.
      if (paquete.length) Store.markSynced(hastaSeq, businessId);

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
  const alVolverLaRed = () => {
    if (config().activo) ahora();
    if (config().synkraActivo) ahoraSynkra();
  };

  function arrancar() {
    parar();
    const c = config();
    // Las dos son independientes: un aparato puede llevar solo los datos de
    // Synkra (el portátil de la oficina, que no es de ningún negocio) o solo
    // los de un negocio (la tablet del colegio, que no debe ver nada de
    // Synkra).
    if (!c.activo && !c.synkraActivo) return;

    // Al volver la conexión se sincroniza en cuanto se puede, sin esperar al
    // siguiente turno: es el momento en que hay más cosas que subir.
    window.addEventListener('online', alVolverLaRed);
    temporizador = setInterval(() => {
      if (navigator.onLine === false) return;
      if (config().activo) ahora();
      if (config().synkraActivo) ahoraSynkra();
    }, INTERVALO_MS);
    setTimeout(() => {
      if (config().activo) ahora();
      if (config().synkraActivo) ahoraSynkra();
    }, 2500);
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
    ahoraSynkra, ID_SYNKRA,
    ahora, arrancar, parar, alCambiar, deviceId,
  };
})();
