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

  /** Se llama al arrancar la app, ya con sesión iniciada. */
  function arrancar() {
    // El alta va siempre; la ubicación solo si hay permiso.
    registrarme();
    if (estoyPerdido()) latigazoPerdido();
    else registrarUbicacion('inicio').catch(() => {});
  }

  return {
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
