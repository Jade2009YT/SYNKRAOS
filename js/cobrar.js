/* ==========================================================================
   SynkraOS · cobrar.js
   Que no se quede dinero sin cobrar, y que el cliente vuelva.

   ------------------------------------------------------------------------
   ES EL MISMO PATRÓN QUE `citas.js`, APLICADO AL RESTO DEL NEGOCIO

   Con las citas se vio claro: la aplicación sabía a quién había que avisar y
   sabía mandar un WhatsApp, pero de uno en uno. Con veinte pendientes, eso
   no lo hace nadie un martes por la tarde, así que la función existía y no
   se usaba. Juntarlo en una tanda lo cambió todo.

   Aquí están los otros dos sitios donde pasaba exactamente lo mismo:

   1. EL COLEGIO Y LOS RECIBOS SIN COBRAR. Un colegio de 200 alumnos con 30
      recibos atrasados a 40 € son 1.200 € parados. Nadie los reclama uno a
      uno; con un botón, sí.

   2. EL TALLER Y LAS ITV QUE VENCEN. Esto no es cobrar, es lo contrario: es
      la razón por la que un taller vuelve a LLAMAR al cliente. Un coche al
      que se le pasa la ITV va a ir a algún taller — la única pregunta es si
      al tuyo. Avisar quince días antes es lo que decide eso, y es gratis.

   ------------------------------------------------------------------------
   LA REGLA QUE NO SE PUEDE ROMPER

   No avisar dos veces de lo mismo. Un negocio que da la brasa por WhatsApp
   acaba bloqueado por sus clientes, y entonces ya no le llega ninguno de sus
   avisos: sería peor que no tener la función. Por eso cada aviso se marca
   con el PERIODO al que se refiere (el mes del recibo, la fecha de la ITV) y
   no con un simple «ya avisado», que impediría volver a avisar el mes
   siguiente.
   ========================================================================== */

const Cobrar = (() => {
  'use strict';

  const bucket = () => Store.bucket();
  const negocio = () => Store.business?.name || 'nosotros';

  /* --------------------------------- 1. RECIBOS DEL COLEGIO ------------ */

  const nombreDelMes = (mes) => {
    const [anio, m] = String(mes || '').split('-');
    if (!anio || !m) return String(mes || '');
    return new Date(Number(anio), Number(m) - 1, 1)
      .toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  };

  const alumnoDe = (recibo) => (bucket().alumnos || []).find((a) => a.id === recibo.alumnoId) || null;

  /**
   * Recibos que hay que reclamar.
   *
   * Solo los de meses YA PASADOS: reclamar el del mes en curso el día 2 es
   * quedar de agobiado con una familia que todavía está en plazo. Y solo a
   * quien tenga teléfono del tutor, que es por donde se avisa.
   */
  function recibosPorReclamar() {
    const mesActual = S.today().slice(0, 7);
    return (bucket().recibos || [])
      .filter((r) => r && r.estado !== 'cobrado')
      .filter((r) => String(r.mes) < mesActual)
      .filter((r) => {
        const alumno = alumnoDe(r);
        return alumno && S.waLink(alumno.tutorTelefono, '');
      })
      // Ya se avisó de ESE mes concreto: el mes que viene volverá a salir.
      .filter((r) => r.reclamadoEl !== r.mes)
      .sort((a, b) => String(a.mes).localeCompare(String(b.mes)));
  }

  function mensajeRecibo(recibo) {
    const alumno = alumnoDe(recibo);
    const nombre = alumno ? `${alumno.nombre || ''} ${alumno.apellidos || ''}`.trim() : 'su hijo/a';
    return (
      `Hola${alumno?.tutor ? ' ' + alumno.tutor : ''}, le escribimos de ${negocio()}. ` +
      `Le recordamos que el recibo de ${nombre} de ${nombreDelMes(recibo.mes)} ` +
      `(${S.money(recibo.importe)}) sigue pendiente. Si ya lo ha pagado, disculpe el aviso y avísenos. Gracias.`
    );
  }

  /** Abre WhatsApp con la reclamación y la deja apuntada. */
  function reclamarRecibo(id) {
    const recibo = (bucket().recibos || []).find((r) => r.id === id);
    if (!recibo) return null;
    const alumno = alumnoDe(recibo);
    const url = S.waLink(alumno?.tutorTelefono, mensajeRecibo(recibo));
    if (!url) return null;

    window.open(url, '_blank', 'noopener');
    recibo.reclamadoEl = recibo.mes;
    Store.touch('recibos', recibo);
    Store.save();
    return recibo;
  }

  /** Lo que hay parado sin cobrar, para poder decirlo en un número. */
  const dineroParado = () =>
    (bucket().recibos || [])
      .filter((r) => r && r.estado !== 'cobrado' && String(r.mes) < S.today().slice(0, 7))
      .reduce((suma, r) => suma + (Number(r.importe) || 0), 0);

  /* ------------------------------- 2. ITV Y REVISIONES DEL TALLER ------ */

  /* Quince días antes. Da tiempo a pedir cita sin que se te olvide otra vez,
     que es lo que pasa si avisas con dos meses. */
  const DIAS_AVISO = 15;

  const diasHasta = (iso) => {
    if (!iso) return null;
    const dias = Math.ceil((S.parseDate(iso) - S.parseDate(S.today())) / 86400000);
    return Number.isFinite(dias) ? dias : null;
  };

  const clienteDe = (vehiculo) => (bucket().clientes || []).find((c) => c.id === vehiculo.clienteId) || null;

  /**
   * Vehículos a cuyo titular hay que llamar: se les acaba la ITV o la
   * revisión, o ya se les pasó.
   *
   * Los vencidos entran también, y con más motivo: un coche con la ITV
   * caducada es alguien que necesita el taller HOY.
   */
  function revisionesPorAvisar() {
    const salida = [];
    for (const v of bucket().vehiculos || []) {
      if (!v) continue;
      const cliente = clienteDe(v);
      if (!S.waLink(cliente?.telefono, '')) continue;

      for (const [campo, que] of [['proximaItv', 'ITV'], ['proximaRevision', 'revisión']]) {
        const fecha = v[campo];
        const dias = diasHasta(fecha);
        if (dias === null || dias > DIAS_AVISO) continue;
        // Ya se avisó de ESA fecha concreta. Cuando se le ponga la próxima
        // (dentro de un año) volverá a salir, que es lo que se quiere.
        if (v[`avisado_${campo}`] === fecha) continue;
        salida.push({ vehiculo: v, cliente, campo, que, fecha, dias });
      }
    }
    return salida.sort((a, b) => a.dias - b.dias);
  }

  function mensajeRevision(aviso) {
    const v = aviso.vehiculo;
    const coche = `${v.marca || ''} ${v.modelo || ''}`.trim() || 'su vehículo';
    const cuando =
      aviso.dias < 0
        ? `le caducó el ${S.formatDate(aviso.fecha)}`
        : aviso.dias === 0
        ? 'le caduca hoy'
        : `le caduca el ${S.formatDate(aviso.fecha)}`;
    return (
      `Hola${aviso.cliente?.nombre ? ' ' + aviso.cliente.nombre : ''}, le escribimos de ${negocio()}. ` +
      `Le avisamos de que la ${aviso.que} de su ${coche} (${v.matricula}) ${cuando}. ` +
      '¿Le buscamos hueco para pasarla? Un saludo.'
    );
  }

  function avisarRevision(matricula, campo) {
    const v = (bucket().vehiculos || []).find((x) => x.matricula === matricula);
    if (!v) return null;
    const aviso = revisionesPorAvisar().find((a) => a.vehiculo.id === v.id && a.campo === campo);
    if (!aviso) return null;

    const url = S.waLink(aviso.cliente?.telefono, mensajeRevision(aviso));
    if (!url) return null;

    window.open(url, '_blank', 'noopener');
    v[`avisado_${campo}`] = aviso.fecha;
    Store.touch('vehiculos', v);
    Store.save();
    return v;
  }

  return {
    recibosPorReclamar, mensajeRecibo, reclamarRecibo, dineroParado, nombreDelMes,
    revisionesPorAvisar, mensajeRevision, avisarRevision, diasHasta, DIAS_AVISO,
  };
})();

window.Cobrar = Cobrar;
