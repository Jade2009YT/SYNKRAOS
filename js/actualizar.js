/* ==========================================================================
   SynkraOS · Actualizaciones por la red

   Sin Play Store y sin App Store: los aparatos preguntan al servidor si hay
   una versión más nueva, y se enteran solos.

   ------------------------------------------------------------------------
   LO PRIMERO, PORQUE MANDA SOBRE TODO LO DEMÁS

   Un actualizador es la superficie de ataque más golosa que puede tener este
   producto. Quien consiga que un aparato acepte un aviso falso, se queda con
   TODAS las tablets de TODOS los clientes a la vez, y encima con permiso.

   Por eso el aviso de versión va FIRMADO, y se comprueba en el aparato antes
   de hacerle el menor caso. Se usa la misma firma ECDSA P-256 que ya lleva
   `license.js`, con la misma clave privada de Synkra: sin dependencias
   nuevas, sin otro secreto que guardar, y sin pagar a nadie —esa clave la
   genera Synkra y no la firma ninguna autoridad—.

   Un servidor comprometido, o alguien en medio de la línea, puede impedir que
   llegue el aviso. Lo que no puede es inventarse uno: no tiene la clave.

   ------------------------------------------------------------------------
   POR QUÉ NO HACE FALTA REINSTALAR CASI NUNCA

   Esta aplicación es una web dentro de una carcasa. El APK y el MSI son la
   carcasa; lo que cambia casi siempre es la web de dentro. Un arreglo en el
   cálculo de una cuenta, una pantalla nueva, un texto: nada de eso necesita
   un instalador nuevo.

   Instalada como aplicación web (que es como se usa en el navegador y como se
   sirve desde el NAS), esa parte se actualiza sola: el service worker ya trae
   la maquinaria. Este archivo es lo que faltaba — enterarse de que hay algo
   nuevo, y decirlo.

   Empaquetada como APK o MSI, la carcasa sí hay que cambiarla a mano, y para
   eso está el enlace de descarga que trae el aviso. Es lo honesto: prometer
   que un APK se cambia solo, sin plugin nativo que lo haga, seria mentira.
   ========================================================================== */

const Actualizar = (() => {
  'use strict';

  const CLAVE_ESTADO = 'synkraos_actualizacion';

  /* Cada cuánto se pregunta. Seis horas: lo bastante para que una versión
     urgente llegue el mismo día, y lo bastante poco para no dar la lata ni
     gastar datos de un negocio que paga el móvil por megas. */
  const CADA_MS = 6 * 60 * 60 * 1000;

  const estadoGuardado = () => S.storage.json(CLAVE_ESTADO, {}) || {};
  const guardar = (cambios) =>
    S.storage.set(CLAVE_ESTADO, JSON.stringify({ ...estadoGuardado(), ...cambios }));

  /** La versión que corre en este aparato ahora mismo. */
  const versionActual = () => (window.SYNKRA_CONFIG && window.SYNKRA_CONFIG.version) || '0.0.0';

  /**
   * Compara dos versiones tipo «2.6.0».
   *
   * A mano y no con `localeCompare` porque este ordena por texto, y por texto
   * la 2.10.0 es ANTERIOR a la 2.9.0: se quedarían sin actualizar justo a
   * partir de la décima versión menor.
   */
  function esMasNueva(candidata, referencia) {
    const trocear = (v) => String(v || '0').split('.').map((n) => Number(n) || 0);
    const a = trocear(candidata);
    const b = trocear(referencia);
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      if ((a[i] || 0) > (b[i] || 0)) return true;
      if ((a[i] || 0) < (b[i] || 0)) return false;
    }
    return false;
  }

  /**
   * Lo que se firma de un aviso.
   *
   * Se enumeran los campos uno a uno en vez de firmar el objeto entero: así,
   * añadir mañana un campo nuevo no cambia lo que firmaron las versiones
   * viejas, y un aviso firmado hoy les sigue valiendo. Firmar el JSON tal cual
   * ataría la firma al orden de las claves, que no está garantizado.
   */
  const cuerpoFirmado = (aviso) =>
    [
      aviso.version || '',
      aviso.publicadoEl || '',
      aviso.notas || '',
      aviso.urlAndroid || '',
      aviso.urlWindows || '',
      aviso.minima || '',
    ].join('|');

  /**
   * Comprueba que el aviso lo ha firmado Synkra.
   *
   * Sin clave pública instalada NO se da por bueno. Es deliberado: un aparato
   * que no sabe reconocer la firma no puede distinguir un aviso de Synkra de
   * uno de cualquiera, así que lo correcto es que no haga caso a ninguno.
   */
  async function firmaValida(aviso) {
    if (!aviso || !aviso.firma) return false;
    const publica = License.getPublicKey();
    if (!publica) return false;

    try {
      const subtle = window.crypto?.subtle;
      if (!subtle) return false;
      const clave = await subtle.importKey(
        'jwk', publica, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
      );
      const firma = Uint8Array.from(atob(aviso.firma), (c) => c.charCodeAt(0));
      return await subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        clave,
        firma,
        new TextEncoder().encode(cuerpoFirmado(aviso))
      );
    } catch (_) {
      return false;
    }
  }

  /** Dónde se pregunta: el mismo servidor con el que ya se sincroniza. */
  function direccionDelAviso() {
    const cfg = Sync.config();
    if (!cfg.url) return null;
    if (cfg.destino === 'supabase') {
      // En Supabase el aviso es un archivo público del almacén: no hace falta
      // función ni clave, porque va firmado y no dice nada reservado.
      return `${cfg.url.replace(/\/+$/, '')}/storage/v1/object/public/synkraos/version.json`;
    }
    return `${cfg.url.replace(/\/+$/, '')}/version.json`;
  }

  /**
   * Pregunta si hay algo nuevo.
   *
   * Nunca lanza: esto corre en segundo plano y un servidor caído no puede
   * ensuciar la pantalla de alguien que está cobrando.
   */
  async function comprobar({ forzado = false } = {}) {
    const estado = estadoGuardado();
    if (!forzado && estado.ultimaComprobacion && Date.now() - estado.ultimaComprobacion < CADA_MS) {
      return estado.disponible || null;
    }

    const url = direccionDelAviso();
    if (!url) return null;

    try {
      const corte = new AbortController();
      const alarma = setTimeout(() => corte.abort(), 10000);
      const respuesta = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: corte.signal });
      clearTimeout(alarma);
      if (!respuesta.ok) throw new Error(String(respuesta.status));

      const aviso = await respuesta.json();
      guardar({ ultimaComprobacion: Date.now() });

      if (!(await firmaValida(aviso))) {
        // Se apunta, no se enseña. Que un aviso no cuadre puede ser un fallo
        // al publicarlo, pero también alguien intentando colar una versión: en
        // los dos casos hay que dejar rastro y no hacerle caso.
        Store.logAction('actualizacion_firma_mala', `Aviso de versión sin firma válida en ${url}`);
        guardar({ disponible: null });
        return null;
      }

      if (!esMasNueva(aviso.version, versionActual())) {
        guardar({ disponible: null });
        return null;
      }

      const disponible = {
        version: aviso.version,
        publicadoEl: aviso.publicadoEl || null,
        notas: aviso.notas || '',
        urlAndroid: aviso.urlAndroid || '',
        urlWindows: aviso.urlWindows || '',
        // Por debajo de `minima` la versión vieja ya no debería usarse: sirve
        // para avisar de otra manera cuando un arreglo es de los que no pueden
        // esperar (uno que descuadre dinero, por ejemplo).
        urgente: Boolean(aviso.minima && esMasNueva(aviso.minima, versionActual())),
      };
      guardar({ disponible });
      return disponible;
    } catch (_) {
      // Sin línea o servidor caído: se reintenta a la próxima, en silencio.
      return estadoGuardado().disponible || null;
    }
  }

  /** Lo último que se supo, sin volver a preguntar. */
  const disponible = () => estadoGuardado().disponible || null;

  /** En qué forma corre esta copia, que decide cómo se actualiza. */
  function envoltorio() {
    if (window.Capacitor?.isNativePlatform?.()) return 'android';
    if (window.__TAURI__ || window.__TAURI_INTERNALS__) return 'windows';
    return 'web';
  }

  /**
   * Aplica la actualización, en lo que se pueda.
   *
   * Como aplicación web es automático: se le dice al service worker que se
   * ponga al día y se recarga. Empaquetada, lo único honesto es llevar al
   * instalador nuevo — cambiar el APK desde dentro sin plugin nativo no se
   * puede, y fingir que sí dejaría al dueño creyendo que está al día cuando no.
   */
  async function aplicar() {
    const nueva = disponible();
    const forma = envoltorio();

    if (forma === 'web') {
      try {
        const registro = await navigator.serviceWorker?.getRegistration();
        if (registro) {
          await registro.update();
          registro.waiting?.postMessage('skip-waiting');
        }
      } catch (_) {
        /* si el service worker no está, la recarga basta */
      }
      window.location.reload();
      return { hecho: true, forma };
    }

    const enlace = forma === 'android' ? nueva?.urlAndroid : nueva?.urlWindows;
    if (!enlace) return { hecho: false, forma, motivo: 'sin-enlace' };
    window.open(enlace, '_blank', 'noopener');
    return { hecho: false, forma, motivo: 'descarga-manual' };
  }

  /** Se llama al arrancar: pregunta sin molestar y deja el resultado guardado. */
  function arrancar() {
    // Con retraso a propósito: al abrir la app la gente va a cobrar o a pasar
    // lista, no a leer avisos, y el arranque no puede competir con eso.
    setTimeout(() => { comprobar().catch(() => {}); }, 20000);
  }

  return { comprobar, disponible, aplicar, arrancar, versionActual, esMasNueva, envoltorio, cuerpoFirmado };
})();

window.Actualizar = Actualizar;
