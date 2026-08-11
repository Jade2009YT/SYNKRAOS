/* ==========================================================================
   SynkraOS · citas.js
   Que no se pierdan citas. Es lo que más dinero mueve de toda la aplicación.

   ------------------------------------------------------------------------
   POR QUÉ ESTO EXISTE

   Un negocio de citas pierde entre el 20 % y el 30 % de ellas cuando no
   avisa a nadie. La gente no falla por mala fe: se le olvida. Y cada hueco
   vacío es una hora pagada de un sillón, un box o un elevador que no ha
   cobrado nada.

   Recordar el día antes corta esa cifra por la mitad. En una peluquería de
   200 citas al mes con 25 € de ticket, eso son unos 250 € al mes que dejan
   de perderse — más que lo que cuesta cualquier programa del mercado.

   Es también lo que los programas caros venden como su función estrella, y
   por lo que cobran suscripción mensual. Aquí sale por WhatsApp, que en
   Guinea es lo que todo el mundo usa y no cuesta nada; los de fuera lo
   mandan por SMS y lo facturan aparte.

   ------------------------------------------------------------------------
   LAS TRES PIEZAS

   1. RECORDAR EN TANDA. Los de mañana, todos de una vez, sin repetir a quien
      ya se avisó.
   2. QUIÉN NO VINO. Se apunta, y al dar cita a alguien que falla mucho, se
      avisa antes de reservarle el hueco.
   3. LISTA DE ESPERA. Cuando se cancela algo, ese hueco tiene quien lo
      quiera: se ofrece en vez de perderse.
   ========================================================================== */

const Citas = (() => {
  'use strict';

  const ESPERAS = 'esperas';

  /** La colección de la agenda depende del negocio: reservas o citas. */
  const coleccion = () => (Views.isRestaurant() ? 'reservas' : 'citas');
  const lista = () => {
    const b = Store.bucket();
    return Array.isArray(b[coleccion()]) ? b[coleccion()] : [];
  };
  const palabra = () => (Views.isRestaurant() ? 'reserva' : 'cita');

  /** El día siguiente a uno dado, en ISO. */
  function maniana(desde = S.today()) {
    const d = S.parseDate(desde);
    d.setDate(d.getDate() + 1);
    // El mismo ajuste de huso que usa `S.today()`: sin él, en Guinea —que va
    // por delante de UTC— `toISOString()` puede devolver todavía hoy.
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }

  /* ------------------------------------------------- 1. RECORDAR ------- */

  /**
   * A quién hay que recordarle la cita de mañana.
   *
   * Se deja fuera a quien no tiene teléfono (no hay por dónde avisarle), a
   * las canceladas y completadas, y a quien YA se avisó. Esto último es la
   * parte que importa: sin ello, pulsar dos veces el botón manda el mismo
   * mensaje dos veces, y un negocio que da la brasa por WhatsApp acaba
   * bloqueado por sus propios clientes.
   */
  function paraRecordar(fecha = maniana()) {
    return lista()
      .filter((c) => c && c.fecha === fecha)
      .filter((c) => c.estado !== 'cancelada' && c.estado !== 'completada' && c.estado !== 'no_vino')
      .filter((c) => S.waLink(c.telefono, ''))
      .filter((c) => c.recordadoEl !== fecha)
      .sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
  }

  /** El texto que se le manda. Corto: es un recordatorio, no una carta. */
  function mensaje(cita) {
    const negocio = Store.business?.name || 'nosotros';
    const cuando = `${S.formatDate(cita.fecha)} a las ${cita.hora}`;
    return Views.isRestaurant()
      ? `Hola ${cita.cliente}, le recordamos su reserva en ${negocio} el ${cuando}` +
        `${cita.personas ? ` para ${cita.personas} personas` : ''}. Si no puede venir, avísenos y liberamos la mesa. ¡Gracias!`
      : `Hola ${cita.cliente}, le recordamos su cita en ${negocio} el ${cuando}` +
        `${cita.detalle || cita.servicio ? ` (${cita.detalle || cita.servicio})` : ''}. ` +
        'Si no puede venir, avísenos y le damos otra hora. ¡Gracias!';
  }

  /** Abre WhatsApp con el recordatorio y lo deja apuntado como enviado. */
  function recordar(id) {
    const cita = lista().find((c) => c.id === id);
    if (!cita) return null;
    const url = S.waLink(cita.telefono, mensaje(cita));
    if (!url) return null;

    window.open(url, '_blank', 'noopener');

    /* Se marca la FECHA de la cita, no la de hoy.

       Con un simple `true` no se podría distinguir «ya avisé de la cita del
       martes» de «ya avisé de la del jueves», y a un cliente que viene todas
       las semanas se le dejaría de avisar para siempre después del primer
       recordatorio. */
    cita.recordadoEl = cita.fecha;
    Store.touch(coleccion(), cita);
    Store.save();
    return cita;
  }

  /* ------------------------------------------------ 2. QUIÉN NO VINO --- */

  /** Apunta que alguien no se presentó. */
  function noVino(id) {
    const cita = lista().find((c) => c.id === id);
    if (!cita) return null;
    cita.estado = 'no_vino';
    Store.touch(coleccion(), cita);
    Store.logAction('cita_no_vino', `${cita.cliente} · ${cita.fecha} ${cita.hora}`);
    Store.save();
    return cita;
  }

  /**
   * Cuántas veces ha faltado alguien, y cuántas ha venido.
   *
   * Se busca por nombre y por teléfono a la vez: la misma persona se apunta
   * hoy como «Ana» y mañana como «Ana Belén», y el teléfono es lo único que
   * de verdad la identifica. Cualquiera de los dos vale como coincidencia.
   */
  function historial(cliente, telefono = '') {
    const nombre = S.normalize(cliente || '');
    const tel = String(telefono || '').replace(/\D/g, '');
    const suyas = lista().filter((c) => {
      const mismoTel = tel && String(c.telefono || '').replace(/\D/g, '') === tel;
      const mismoNombre = nombre && S.normalize(c.cliente || '') === nombre;
      return mismoTel || mismoNombre;
    });
    return {
      total: suyas.length,
      faltas: suyas.filter((c) => c.estado === 'no_vino').length,
      vino: suyas.filter((c) => c.estado === 'completada').length,
    };
  }

  /**
   * ¿Hay que avisar antes de darle hora a esta persona?
   *
   * Dos faltas es el umbral, y no una: a cualquiera se le pasa una cita
   * alguna vez, y saltar a la primera convertiría el aviso en ruido que se
   * ignora. Dos ya es un patrón.
   *
   * Esto NO impide dar la cita ni marca a nadie de cara al cliente: es un
   * dato para quien atiende, que decidirá si pide señal, confirma por
   * teléfono o no hace nada.
   */
  function avisoDePlantón(cliente, telefono = '') {
    const h = historial(cliente, telefono);
    if (h.faltas < 2) return null;
    return `${cliente} ha faltado ${h.faltas} veces${h.vino ? ` (y ha venido ${h.vino})` : ''}.`;
  }

  /* ------------------------------------------------ 3. LISTA DE ESPERA -- */

  const esperas = () => {
    const b = Store.bucket();
    if (!Array.isArray(b[ESPERAS])) b[ESPERAS] = [];
    return b[ESPERAS];
  };

  function apuntarEnEspera({ cliente, telefono = '', detalle = '', desde = S.today(), hasta = '' }) {
    if (!String(cliente || '').trim()) throw new Error('Hace falta el nombre.');
    const registro = {
      id: S.uid('esp'),
      cliente: String(cliente).trim().slice(0, 80),
      telefono: String(telefono || '').trim(),
      detalle: String(detalle || '').slice(0, 120),
      desde,
      hasta: hasta || '',
      avisadoEl: null,
      createdAt: new Date().toISOString(),
    };
    esperas().push(registro);
    Store.touch(ESPERAS, registro);
    Store.save();
    return registro;
  }

  function quitarDeEspera(id) {
    const i = esperas().findIndex((e) => e.id === id);
    if (i < 0) return false;
    esperas().splice(i, 1);
    Store.track(ESPERAS, id, 'delete');
    Store.save();
    return true;
  }

  /** Quién encaja en un hueco que se ha quedado libre ese día. */
  const encajanEn = (fecha) =>
    esperas()
      .filter((e) => (!e.desde || e.desde <= fecha) && (!e.hasta || e.hasta >= fecha))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

  /** Ofrece el hueco por WhatsApp a alguien de la lista. */
  function ofrecerHueco(id, fecha, hora) {
    const espera = esperas().find((e) => e.id === id);
    if (!espera) return null;
    const negocio = Store.business?.name || 'nosotros';
    const texto =
      `Hola ${espera.cliente}, se ha quedado libre un hueco en ${negocio} el ${S.formatDate(fecha)}` +
      `${hora ? ` a las ${hora}` : ''}. ¿Le viene bien? Contésteme y se lo reservo.`;
    const url = S.waLink(espera.telefono, texto);
    if (!url) return null;

    window.open(url, '_blank', 'noopener');
    espera.avisadoEl = new Date().toISOString();
    Store.touch(ESPERAS, espera);
    Store.save();
    return espera;
  }

  return {
    coleccion, palabra, maniana,
    paraRecordar, mensaje, recordar,
    noVino, historial, avisoDePlantón,
    esperas, apuntarEnEspera, quitarDeEspera, encajanEn, ofrecerHueco,
    ESPERAS,
  };
})();

window.Citas = Citas;
