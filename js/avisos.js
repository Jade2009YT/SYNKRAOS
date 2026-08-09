/* ==========================================================================
   SynkraOS · avisos.js
   La agenda personal de quien lleva Synkra, y los avisos que la acompañan.

   ------------------------------------------------------------------------
   QUÉ ES Y QUÉ NO ES

   Esto NO es la agenda del negocio. El colegio ya tiene la suya (citas), el
   restaurante sus reservas y el taller sus órdenes. Esto es la libreta de
   quien lleva Synkra: «el martes llamar a la clínica», «el 12 vuelo a
   Malabo», «cobrar la factura del colegio antes de fin de mes».

   Por eso cada apunte lleva `userId`: son tres personas en Synkra y cada una
   ve los suyos. Compartir una libreta en la que apuntas a quién tienes que
   llamar sería un mal invento.

   ------------------------------------------------------------------------
   LOS AVISOS, Y HASTA DÓNDE LLEGAN HOY

   Hay dos maneras de avisar, y conviene no confundirlas porque prometen
   cosas muy distintas:

   1. LO QUE FUNCIONA HOY, sin servidor ni nada que montar:
      - Al abrir la aplicación se dice lo que toca hoy.
      - Con la aplicación abierta, el aviso salta a su hora.
      Funciona en Android, en Windows y en iPhone. No hace falta permiso de
      nadie más que el del propio aparato.

   2. LO QUE HACE FALTA PARA QUE LLEGUE CON LA APLICACIÓN CERRADA:
      un servidor que empuje el aviso (Web Push), con sus claves. Eso es
      Supabase, que todavía no está montado. La parte del aparato está
      preparada aquí abajo y en `sw.js`; el día que haya servidor se
      encienden las dos piezas que faltan y ya está.

   Se dice así de claro porque un aviso que el dueño CREE que le va a llegar
   y no le llega es peor que no tener avisos: se fía, no lo apunta en otro
   sitio, y se le pasa la cita.
   ========================================================================== */

const Avisos = (() => {
  'use strict';

  const COLECCION = 'apuntes';
  /* Al anotar el cambio se usa `synkra.apuntes`, con prefijo, igual que el
     resto de colecciones internas (ver `addSynkra` en app.js): el registro de
     cambios mezcla las de los negocios con las de Synkra y sin prefijo
     `apuntes` chocaría con cualquier colección de un negocio que se llamara
     igual. */
  const RASTRO = `synkra.${COLECCION}`;

  /* Los avisos programados de esta sesión, para poder cancelarlos cuando el
     apunte cambia o se borra. Sin esto, editar la hora de una reunión dejaba
     vivo el aviso viejo y saltaban los dos. */
  const programados = new Map();

  const lista = () => {
    const s = Store.data.synkra;
    if (!Array.isArray(s[COLECCION])) s[COLECCION] = [];
    return s[COLECCION];
  };

  /** Los apuntes de quien está dentro ahora mismo. */
  function mios({ desde = null, hasta = null, incluirHechos = true } = {}) {
    const yo = Store.user?.id;
    return lista()
      .filter((a) => a && a.userId === yo)
      .filter((a) => incluirHechos || !a.hecho)
      .filter((a) => (!desde || a.fecha >= desde) && (!hasta || a.fecha <= hasta))
      .sort((a, b) => `${a.fecha}${a.hora || '00:00'}`.localeCompare(`${b.fecha}${b.hora || '00:00'}`));
  }

  const TIPOS = {
    nota: { icono: '📌', label: 'Recordatorio' },
    reunion: { icono: '🤝', label: 'Reunión' },
    llamada: { icono: '📞', label: 'Llamada' },
    viaje: { icono: '✈️', label: 'Viaje' },
    pago: { icono: '💶', label: 'Cobro o pago' },
  };

  /** Guarda un apunte nuevo. */
  function apuntar({ titulo, fecha, hora = '', tipo = 'nota', notas = '', avisar = 0 }) {
    if (!String(titulo || '').trim()) throw new Error('Hace falta un título.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) throw new Error('Hace falta una fecha.');

    const apunte = {
      id: S.uid('apu'),
      userId: Store.user?.id || null,
      titulo: String(titulo).trim().slice(0, 140),
      fecha,
      hora: /^\d{2}:\d{2}$/.test(hora) ? hora : '',
      tipo: TIPOS[tipo] ? tipo : 'nota',
      notas: String(notas || '').slice(0, 800),
      // Minutos antes. `null` es «no me avises»; 0 es «a la hora».
      avisar: avisar === null ? null : Number(avisar) || 0,
      hecho: false,
      avisadoEl: null,
      createdAt: new Date().toISOString(),
    };

    lista().push(apunte);
    Store.touch(RASTRO, apunte, null);
    Store.save();
    programar(apunte);
    return apunte;
  }

  function editar(id, cambios) {
    const apunte = lista().find((a) => a.id === id);
    if (!apunte) return null;
    Object.assign(apunte, cambios);
    // Cambiar la hora o la fecha estrena el aviso: si no, un apunte movido de
    // día seguiría con el «ya avisado» puesto y no volvería a sonar.
    if ('fecha' in cambios || 'hora' in cambios || 'avisar' in cambios) apunte.avisadoEl = null;
    Store.touch(RASTRO, apunte, null);
    Store.save();
    programar(apunte);
    return apunte;
  }

  function borrar(id) {
    const i = lista().findIndex((a) => a.id === id);
    if (i < 0) return false;
    lista().splice(i, 1);
    Store.track(RASTRO, id, 'delete', null);
    Store.save();
    cancelar(id);
    return true;
  }

  const marcarHecho = (id, hecho = true) => editar(id, { hecho: Boolean(hecho) });

  /* ------------------------------------------------------- LOS AVISOS --- */

  /** Cuándo toca avisar de un apunte, como Date. `null` si no toca. */
  function cuandoAvisar(apunte) {
    if (!apunte || apunte.hecho || apunte.avisar === null) return null;
    // Un apunte sin hora es de todo el día: se avisa por la mañana, no a las
    // doce de la noche, que es cuando empieza el día para un ordenador pero
    // no para una persona.
    const hora = apunte.hora || '09:00';
    const cuando = new Date(`${apunte.fecha}T${hora}:00`);
    if (Number.isNaN(cuando.getTime())) return null;
    return new Date(cuando.getTime() - (Number(apunte.avisar) || 0) * 60000);
  }

  /** ¿Nos deja el aparato sacar avisos del sistema? */
  const permisoDado = () => typeof Notification !== 'undefined' && Notification.permission === 'granted';

  async function pedirPermiso() {
    if (typeof Notification === 'undefined') return 'no-soportado';
    if (Notification.permission !== 'default') return Notification.permission;
    try {
      return await Notification.requestPermission();
    } catch (_) {
      return 'denied';
    }
  }

  /**
   * Saca el aviso.
   *
   * Se prefiere el service worker cuando está: sus notificaciones sobreviven
   * a que se cierre la pestaña, y son las mismas que usará el push del día
   * que haya servidor. `new Notification(...)` es el respaldo, y en Android
   * ni siquiera está permitido.
   */
  async function soltar(apunte) {
    const cuerpo = [apunte.hora, apunte.notas].filter(Boolean).join(' · ');
    const opciones = {
      body: cuerpo || 'Lo tienes apuntado para hoy',
      icon: 'assets/icon-192.png',
      badge: 'assets/icon-192.png',
      tag: `apunte-${apunte.id}`,
      data: { apunteId: apunte.id },
    };
    const titulo = `${TIPOS[apunte.tipo]?.icono || '📌'} ${apunte.titulo}`;

    if (!permisoDado()) return false;
    try {
      const registro = await navigator.serviceWorker?.getRegistration();
      if (registro) {
        await registro.showNotification(titulo, opciones);
        return true;
      }
      new Notification(titulo, opciones);
      return true;
    } catch (_) {
      return false;
    }
  }

  /** Deja puesto el despertador de un apunte, si toca dentro de un rato. */
  function programar(apunte) {
    cancelar(apunte.id);
    const cuando = cuandoAvisar(apunte);
    if (!cuando || apunte.avisadoEl) return;

    const faltan = cuando.getTime() - Date.now();
    /* `setTimeout` con más de 24,8 días desborda y dispara al instante. Se
       programan solo los de menos de un día; del resto se encarga la ronda
       que corre cada cuarto de hora, y el aviso al abrir la aplicación. */
    if (faltan < 0 || faltan > 86400000) return;

    const t = setTimeout(() => {
      soltar(apunte);
      editar(apunte.id, { avisadoEl: new Date().toISOString() });
    }, faltan);
    programados.set(apunte.id, t);
  }

  const cancelar = (id) => {
    if (programados.has(id)) {
      clearTimeout(programados.get(id));
      programados.delete(id);
    }
  };

  /**
   * Los que ya tocaban y todavía no se han avisado.
   *
   * Esto es lo que salva el caso normal: la tablet estuvo apagada toda la
   * noche y a las nueve nadie programó nada. Al abrir, se mira qué se ha
   * pasado y se dice. Un aviso tarde vale; uno que no llega, no.
   */
  const vencidos = () =>
    mios({ incluirHechos: false }).filter((a) => {
      if (a.avisadoEl) return false;
      const cuando = cuandoAvisar(a);
      return cuando && cuando.getTime() <= Date.now();
    });

  /** Lo de hoy, para la campana y el resumen de bienvenida. */
  const deHoy = () => mios({ desde: S.today(), hasta: S.today(), incluirHechos: false });

  /** Lo que ya pasó y sigue sin marcar como hecho. */
  const atrasados = () =>
    mios({ hasta: S.today(), incluirHechos: false }).filter((a) => a.fecha < S.today());

  /* ------------------------------------------------------- LA RONDA ----- */

  let ronda = null;

  /**
   * Repasa cada cuarto de hora.
   *
   * Hace dos cosas: suelta lo que se haya pasado y programa lo que viene en
   * las próximas horas. Un cuarto de hora es un compromiso: bastante fino
   * para que un aviso no llegue tarde de forma molesta, y bastante espaciado
   * para no gastar batería en una tablet que está en la barra todo el día.
   */
  function repasar() {
    if (!Store.user) return;
    for (const a of vencidos()) {
      soltar(a);
      editar(a.id, { avisadoEl: new Date().toISOString() });
    }
    for (const a of mios({ desde: S.today(), incluirHechos: false })) programar(a);
  }

  function arrancar() {
    if (ronda) clearInterval(ronda);
    // El primer repaso va con unos segundos de retraso: al abrir la app lo
    // urgente es que se dibuje, no que suene una notificación.
    setTimeout(() => repasar(), 4000);
    ronda = setInterval(repasar, 15 * 60 * 1000);
    ronda.unref?.();
  }

  function parar() {
    if (ronda) clearInterval(ronda);
    ronda = null;
    for (const id of [...programados.keys()]) cancelar(id);
  }

  /* ------------------------------- CUANDO HAYA SERVIDOR ----------------- */

  /**
   * Se suscribe al push de verdad, el que llega con la aplicación cerrada.
   *
   * Esto NO está encendido: hace falta la clave pública VAPID del servidor, y
   * el servidor —Supabase— todavía no está montado. Queda escrito y probado
   * hasta donde se puede para que el día que exista sea poner la clave en la
   * configuración y llamar aquí, no volver a pensar todo esto.
   *
   * Lo que faltará ese día, y conviene tenerlo apuntado:
   *   1. Generar el par de claves VAPID (una vez, y guardar la privada como
   *      se guardan las de firmar: fuera del repositorio).
   *   2. Guardar la suscripción que devuelve esto en el servidor, contra el
   *      usuario, para poder empujarle avisos.
   *   3. Una función que, a la hora del apunte, mande el push.
   *
   * En iPhone, además, solo funciona con la aplicación instalada desde Safari
   * en la pantalla de inicio. Desde la pestaña del navegador, no.
   */
  async function suscribirAlPush(clavePublicaVapid) {
    if (!clavePublicaVapid) return { ok: false, motivo: 'sin-clave-del-servidor' };
    if (!('PushManager' in window)) return { ok: false, motivo: 'el-aparato-no-lo-soporta' };
    if ((await pedirPermiso()) !== 'granted') return { ok: false, motivo: 'sin-permiso' };

    try {
      const registro = await navigator.serviceWorker.ready;
      const suscripcion = await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlABytes(clavePublicaVapid),
      });
      return { ok: true, suscripcion: suscripcion.toJSON() };
    } catch (e) {
      return { ok: false, motivo: e?.message || 'no-se-pudo' };
    }
  }

  /** La clave VAPID viaja en base64url y `subscribe` la quiere en bytes. */
  function base64UrlABytes(base64Url) {
    const relleno = '='.repeat((4 - (base64Url.length % 4)) % 4);
    const normal = (base64Url + relleno).replace(/-/g, '+').replace(/_/g, '/');
    const crudo = atob(normal);
    return Uint8Array.from(crudo, (c) => c.charCodeAt(0));
  }

  return {
    TIPOS,
    mios, deHoy, atrasados, vencidos,
    apuntar, editar, borrar, marcarHecho,
    cuandoAvisar, permisoDado, pedirPermiso, soltar,
    programar, cancelar, repasar, arrancar, parar,
    suscribirAlPush,
    COLECCION,
  };
})();

window.Avisos = Avisos;
