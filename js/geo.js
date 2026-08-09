/* ==========================================================================
   SynkraOS · geo.js
   Localización del dispositivo, para saber dónde está si lo roban.

   Idea: la tablet apunta cada cierto tiempo (y en cada desbloqueo) dónde
   está. Ese rastro se sincroniza como cualquier otro dato, así que la
   dirección lo ve desde OTRO dispositivo aunque el robado esté en manos de
   otro. Si se marca como «perdido», la tablet robada, en cuanto se encienda y
   tenga wifi, deja su última posición antes de que nadie la borre.

   Honesto sobre el alcance:
   - La posición la da el navegador (GPS o wifi cercana). Necesita permiso una
     vez y funciona mejor al aire libre.
   - Esto ayuda a RECUPERAR una tablet, no a impedir el robo. Para impedir que
     lean los datos está el bloqueo por huella (seguridad.js).
   - No es un rastreador oculto: se registra al desbloquear y cuando la
     dirección lo pide. Los datos van cifrados con el resto en la copia.
   ========================================================================== */

const Geo = (() => {
  'use strict';

  const RASTRO_KEY = 'dispositivos'; // colección dentro del bucket del negocio
  const MAX_PUNTOS = 200; // por dispositivo, para no crecer sin fin

  /** Identificador de ESTA tablet (el mismo que usa la sincronización). */
  function idDispositivo() {
    return Sync && typeof Sync.deviceId === 'function' ? Sync.deviceId() : 'este-aparato';
  }

  /** Nombre legible de esta tablet, editable en Ajustes. */
  function nombreDispositivo() {
    return S.storage.get('synkraos_nombre_aparato') || fichaTecnica().sugerido;
  }
  function ponerNombre(nombre) {
    S.storage.set('synkraos_nombre_aparato', String(nombre || '').slice(0, 60));
  }

  /** Número de serie del aparato. Lo apunta Synkra para la garantía. */
  const SERIE_KEY = 'synkraos_serie';
  const numeroSerie = () => S.storage.get(SERIE_KEY) || '';
  const ponerSerie = (serie) => S.storage.set(SERIE_KEY, String(serie || '').trim().slice(0, 40));

  /**
   * Lo que el propio aparato sabe de sí mismo.
   *
   * El navegador no da el número de serie (ninguno lo da, por privacidad: si
   * lo diera, cualquier web podría seguirte). Sí da marca, modelo y sistema, y
   * con eso se propone un nombre decente para que nadie tenga que inventárselo.
   * El de serie se teclea una vez al instalar, mirando la pegatina de detrás.
   */
  function fichaTecnica() {
    const ua = navigator.userAgent || '';
    const datos = navigator.userAgentData || null;

    // Marca y modelo, cuando el sistema los suelta.
    let modelo = '';
    const android = ua.match(/Android [\d.]+; ([^)]+?)(?:\)| Build)/);
    if (android) modelo = android[1].replace(/;.*/, '').trim();
    else if (/iPad/.test(ua)) modelo = 'iPad';
    else if (/iPhone/.test(ua)) modelo = 'iPhone';

    const sistema = /Android/.test(ua)
      ? `Android ${(ua.match(/Android ([\d.]+)/) || [])[1] || ''}`.trim()
      : /iPad|iPhone|Mac OS X/.test(ua)
      ? (/iPad|iPhone/.test(ua) ? 'iPadOS/iOS' : 'macOS')
      : /Windows/.test(ua)
      ? 'Windows'
      : /Linux/.test(ua)
      ? 'Linux'
      : 'Desconocido';

    const envoltorio = window.Capacitor ? 'App instalada' : window.__TAURI__ || window.__TAURI_INTERNALS__ ? 'App de escritorio' : 'Navegador';

    return {
      modelo: modelo || (datos && datos.platform) || '',
      sistema,
      envoltorio,
      pantalla: `${window.screen?.width || 0}×${window.screen?.height || 0}`,
      // Nombre propuesto: «Samsung Galaxy Tab · Android 13» o similar.
      sugerido: modelo ? `${modelo}` : `${sistema} sin nombrar`,
    };
  }

  /** Pide la posición al navegador. Devuelve null si no hay permiso o señal. */
  function posicionActual() {
    return new Promise((resolver) => {
      if (!navigator.geolocation) return resolver(null);
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolver({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            precision: Math.round(pos.coords.accuracy || 0),
          }),
        () => resolver(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
      );
    });
  }

  /**
   * Anota dónde está esta tablet ahora. `motivo` es por qué (desbloqueo,
   * revisión, perdido). No molesta al usuario si no hay permiso: simplemente
   * no anota.
   */
  async function registrarUbicacion(motivo = 'revision') {
    if (!Store.business) return null;
    const pos = await posicionActual();
    if (!pos) return null;

    // El alta y la ficha técnica las mantiene `registrarme`; aquí solo se
    // añade el punto en el mapa.
    const aparato = registrarme();
    if (!aparato) return null;
    if (!Array.isArray(aparato.puntos)) aparato.puntos = [];
    aparato.puntos.push({ ...pos, motivo, at: new Date().toISOString() });
    if (aparato.puntos.length > MAX_PUNTOS) aparato.puntos = aparato.puntos.slice(-MAX_PUNTOS);
    aparato.ultima = aparato.puntos[aparato.puntos.length - 1];

    Store.touch(RASTRO_KEY, aparato);
    Store.save();
    return aparato.ultima;
  }

  /** Lista de dispositivos conocidos del negocio, con su última posición. */
  function dispositivos() {
    const bucket = Store.bucket();
    return Array.isArray(bucket[RASTRO_KEY]) ? bucket[RASTRO_KEY] : [];
  }

  /**
   * Marca o desmarca una tablet como perdida. Una marcada como perdida intenta
   * dar su posición en cuanto puede, aunque nadie la desbloquee.
   */
  function marcarPerdido(id, perdido) {
    const aparato = dispositivos().find((d) => d.id === id);
    if (!aparato) return;
    aparato.perdido = Boolean(perdido);
    Store.touch(RASTRO_KEY, aparato);
    Store.logAction(perdido ? 'aparato_perdido' : 'aparato_recuperado', aparato.nombre);
    Store.save();
    if (perdido && aparato.id === idDispositivo()) latigazoPerdido();
  }

  /** ¿Está ESTA tablet marcada como perdida por la dirección? */
  const estoyPerdido = () => {
    const yo = dispositivos().find((d) => d.id === idDispositivo());
    return Boolean(yo && yo.perdido);
  };

  let temporizadorPerdido = null;

  /**
   * Si esta tablet está marcada como perdida, deja su posición cada poco.
   * Se arranca al iniciar y cada vez que llega esa marca por sincronización.
   */
  function latigazoPerdido() {
    clearInterval(temporizadorPerdido);
    if (!estoyPerdido()) return;
    registrarUbicacion('perdido').catch(() => {});
    temporizadorPerdido = setInterval(() => {
      if (!estoyPerdido()) {
        clearInterval(temporizadorPerdido);
        return;
      }
      registrarUbicacion('perdido').catch(() => {});
    }, 60000);
    temporizadorPerdido.unref?.();
  }

  /**
   * Da de alta esta tablet en el negocio, aunque no haya permiso de ubicación.
   *
   * Es lo que hace que el aparato aparezca en el panel de Synkra en cuanto se
   * instala: la ubicación es opcional, pero saber QUÉ tablet es y de quién no
   * debería depender de que alguien acepte un permiso.
   */
  function registrarme() {
    if (!Store.business) return null;
    const bucket = Store.bucket();
    if (!Array.isArray(bucket[RASTRO_KEY])) bucket[RASTRO_KEY] = [];

    const id = idDispositivo();
    let aparato = bucket[RASTRO_KEY].find((d) => d.id === id);
    if (!aparato) {
      aparato = { id, perdido: false, puntos: [], altaEl: new Date().toISOString() };
      bucket[RASTRO_KEY].push(aparato);
    }
    const ficha = fichaTecnica();
    aparato.nombre = nombreDispositivo();
    aparato.serie = numeroSerie();
    aparato.modelo = ficha.modelo;
    aparato.sistema = ficha.sistema;
    aparato.envoltorio = ficha.envoltorio;
    aparato.pantalla = ficha.pantalla;
    aparato.vistoEl = new Date().toISOString();
    aparato.appVersion = (window.SYNKRA_CONFIG && window.SYNKRA_CONFIG.version) || '';

    Store.touch(RASTRO_KEY, aparato);
    Store.save();
    return aparato;
  }


  /* ====================================================== ÓRDENES A DISTANCIA */

  /**
   * Órdenes que la dirección da a un aparato concreto.
   *
   * Viajan por la sincronización que ya existe, sin canal nuevo: la orden se
   * escribe en la ficha del aparato, esa ficha se sincroniza como cualquier
   * otra, y el aparato al que va dirigida la obedece cuando le llega. Como la
   * sincronización pasa cada 45 segundos, una tablet encendida y con línea
   * obedece en menos de un minuto.
   *
   * HASTA DÓNDE LLEGA ESTO, DICHO CLARO
   *
   * Un aparato sin línea no se entera. Obedecerá cuando vuelva a conectarse,
   * no antes, y no hay forma de que sea de otro modo sin un servicio de
   * gestión de dispositivos de los que cobran por tablet.
   *
   * Y el bloqueo lo aplica la aplicación, no el sistema: quien reinstale la
   * app o borre sus datos desde los ajustes del móvil se lo salta. Sirve
   * contra una tablet extraviada o un empleado que se va, que es el caso real;
   * no contra alguien decidido con el aparato en la mano.
   *
   * Por eso `borrar-datos` existe: para una tablet perdida con historiales de
   * clínica o teléfonos de familias dentro, lo que importa no es impedir el
   * acceso sino que no quede nada que leer.
   */
  const ORDENES = {
    'cerrar-sesion': 'Cerrar la sesión',
    bloquear: 'Bloquear el aparato',
    'borrar-datos': 'Borrar los datos de este aparato',

    /* --- Las de ayudar, que son otra cosa --- */
    diagnostico: 'Pedir un parte de estado',
    resincronizar: 'Forzar una sincronización',
    'vaciar-cache': 'Vaciar la caché y recargar',
  };

  /**
   * Las órdenes que NO se cumplen sin que alguien del negocio dé permiso.
   *
   * La diferencia con las de arriba no es de gravedad, es de a quién van
   * dirigidas. Bloquear y borrar van contra un ladrón con la tablet en la
   * mano, y pedirle permiso a un ladrón no tiene sentido: por eso esas se
   * cumplen solas.
   *
   * Estas otras van dirigidas al cliente, para ayudarle. Ahí el permiso sí
   * importa, y no por trámite: es lo que hace que la respuesta a «¿vosotros
   * podéis entrar en nuestra tablet cuando queráis?» sea «no, solo cuando
   * vosotros nos dejáis, y os sale en pantalla». Esa frase vale dinero
   * cuando el cliente es una clínica.
   */
  const PIDEN_PERMISO = new Set(['diagnostico', 'resincronizar', 'vaciar-cache']);
  const necesitaPermiso = (orden) => PIDEN_PERMISO.has(orden);

  /** Da una orden a un aparato. La cumple él, cuando le llegue. */
  function ordenar(id, orden) {
    if (orden !== null && !ORDENES[orden]) throw new Error('Esa orden no existe.');
    const aparato = dispositivos().find((d) => d.id === id);
    if (!aparato) return null;

    aparato.orden = orden;
    aparato.ordenAt = orden ? new Date().toISOString() : null;
    aparato.ordenPor = orden ? Store.user?.id || null : null;
    // Se limpia el acuse anterior: si no, una orden nueva parecería cumplida
    // desde el primer momento y nadie sabría si ha llegado.
    aparato.ordenCumplidaAt = null;
    // Y la respuesta al permiso, por el mismo motivo y por uno peor: sin esto,
    // pedir un segundo parte de estado no volvería a preguntar —`obedecer` ve
    // que ya hay respuesta y calla—, así que un «sí» de hace un mes valdría
    // para siempre. El permiso es de una vez, no un pase.
    aparato.ordenPermiso = null;
    aparato.ordenRespondidaEl = null;
    aparato.ordenResultado = null;

    Store.touch(RASTRO_KEY, aparato);
    Store.logAction('aparato_orden', `${ORDENES[orden] || 'Orden retirada'} · ${aparato.nombre || id}`);
    Store.save();

    // Si la orden es para este mismo aparato, se cumple sin esperar.
    if (aparato.id === idDispositivo()) obedecer();
    return aparato;
  }

  /** La ficha de ESTE aparato. */
  const yo = () => dispositivos().find((d) => d.id === idDispositivo()) || null;

  /** ¿Está este aparato bloqueado por la dirección? */
  const estoyBloqueado = () => yo()?.orden === 'bloquear';

  let alObedecer = () => {};
  const cuandoLleguenOrdenes = (fn) => { alObedecer = fn || (() => {}); };

  /**
   * Mira si hay una orden para este aparato y la cumple.
   *
   * La llama la sincronización después de aplicar lo que baja, y el arranque.
   * El acuse (`ordenCumplidaAt`) se apunta ANTES de actuar en los casos que
   * cortan la sesión: si se apuntara después, cerrar sesión o borrar impediría
   * que el acuse llegara nunca y en el panel parecería que la orden se ha
   * perdido.
   */
  function obedecer() {
    const aparato = yo();
    if (!aparato || !aparato.orden) return null;

    const orden = aparato.orden;

    if (necesitaPermiso(orden)) {
      // Aquí el acuse NO se apunta todavía: la orden no está cumplida, está
      // esperando a que alguien del negocio diga que sí. Lo apunta `responder`.
      // Y si ya se contestó —que sí o que no—, no se vuelve a preguntar: un
      // cartel que reaparece cada vez que baja la sincronización sería un
      // acoso, y acabaría con alguien tocando «Permitir» sin leerlo.
      if (aparato.ordenPermiso) return null;
      alObedecer(orden);
      return orden;
    }

    if (!aparato.ordenCumplidaAt) {
      aparato.ordenCumplidaAt = new Date().toISOString();
      Store.touch(RASTRO_KEY, aparato);
      Store.save();
    }

    alObedecer(orden);
    return orden;
  }

  /**
   * La respuesta del aparato a una orden de las que piden permiso.
   *
   * `resultado` es lo que se lleva de vuelta al panel: el parte de estado, o
   * un texto corto de qué se hizo. Viaja por la sincronización como todo lo
   * demás, así que aparece en el parque cuando el aparato tenga línea — puede
   * ser dentro de un minuto o mañana, y las dos cosas están bien.
   */
  function responder(permitido, resultado = null) {
    const aparato = yo();
    if (!aparato || !aparato.orden) return null;

    aparato.ordenPermiso = permitido ? 'si' : 'no';
    aparato.ordenRespondidaEl = new Date().toISOString();
    aparato.ordenResultado = permitido ? resultado : null;
    aparato.ordenCumplidaAt = new Date().toISOString();

    Store.touch(RASTRO_KEY, aparato);
    Store.save();
    return aparato;
  }

  /** Se llama al arrancar la app, ya con sesión iniciada. */
  function arrancar() {
    // El alta va siempre; la ubicación solo si hay permiso.
    registrarme();
    if (estoyPerdido()) latigazoPerdido();
    else registrarUbicacion('inicio').catch(() => {});
  }

  return {
    ORDENES,
    PIDEN_PERMISO,
    necesitaPermiso,
    ordenar,
    obedecer,
    responder,
    yo,
    estoyBloqueado,
    cuandoLleguenOrdenes,
    posicionActual,
    registrarUbicacion,
    dispositivos,
    marcarPerdido,
    estoyPerdido,
    nombreDispositivo,
    ponerNombre,
    numeroSerie,
    ponerSerie,
    fichaTecnica,
    idDispositivo,
    registrarme,
    arrancar,
  };
})();
