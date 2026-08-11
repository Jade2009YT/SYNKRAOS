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

  /**
   * Lo que tiene apuntado quien está dentro, día por día.
   *
   * Devuelve OCURRENCIAS, no apuntes: un «cada lunes» sale tantas veces como
   * lunes haya en el rango. Sin rango, uno que se repite sin fecha de fin no
   * tiene un número de días que devolver, así que se le pone un horizonte de
   * un año — bastante para cualquier pantalla y para el archivo del
   * calendario, y con final.
   */
  function mios({ desde = null, hasta = null, incluirHechos = true } = {}) {
    const yo = Store.user?.id;
    const tope = hasta || aIso(new Date(Date.now() + 365 * 86400000));

    const salida = [];
    for (const apunte of lista()) {
      if (!apunte || apunte.userId !== yo) continue;
      for (const fecha of fechasDe(apunte, desde, tope)) {
        const o = ocurrencia(apunte, fecha);
        if (!incluirHechos && o.hecho) continue;
        salida.push(o);
      }
    }
    return salida.sort((a, b) =>
      `${a.fecha}${a.hora || '00:00'}`.localeCompare(`${b.fecha}${b.hora || '00:00'}`));
  }

  /** El apunte madre de una ocurrencia: `apu_123@2026-08-11` → `apu_123`. */
  const serieDe = (id) => String(id).split('@')[0];
  const diaDe = (id) => String(id).split('@')[1] || null;

  const TIPOS = {
    nota: { icono: '📌', label: 'Recordatorio' },
    reunion: { icono: '🤝', label: 'Reunión' },
    llamada: { icono: '📞', label: 'Llamada' },
    viaje: { icono: '✈️', label: 'Viaje' },
    pago: { icono: '💶', label: 'Cobro o pago' },
  };

  const REPETICIONES = {
    dia: { label: 'Todos los días', ical: 'FREQ=DAILY' },
    laborables: { label: 'De lunes a viernes', ical: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
    semana: { label: 'Cada semana', ical: 'FREQ=WEEKLY' },
    mes: { label: 'Cada mes', ical: 'FREQ=MONTHLY' },
    anio: { label: 'Cada año', ical: 'FREQ=YEARLY' },
  };

  /* Tope de ocurrencias que se generan de una tacada. Sin esto, «todos los
     días, sin fecha de fin» mirando el año 2200 sería un bucle de sesenta mil
     vueltas dibujando un calendario. Un mes de vista son 31; el tope deja
     sitio de sobra para cualquier rango que se pida de verdad. */
  const MAX_OCURRENCIAS = 400;

  const aFecha = (iso) => {
    // Con `T12:00` en vez de medianoche: en horario de verano, sumar días
    // sobre las 00:00 puede caer en las 23:00 del día anterior y la fecha
    // «retrocede». Al mediodía ese salto no llega a cambiar el día.
    const d = new Date(`${iso}T12:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const aIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /**
   * Las fechas concretas en que cae un apunte dentro de un rango.
   *
   * Uno que no se repite es un caso más: la lista de una sola fecha, si cae
   * dentro. Así el resto del módulo no tiene que distinguir entre unos y
   * otros en ningún sitio.
   */
  function fechasDe(apunte, desde, hasta) {
    if (!apunte?.fecha) return [];
    const regla = REPETICIONES[apunte.repite];
    if (!regla) return (!desde || apunte.fecha >= desde) && (!hasta || apunte.fecha <= hasta) ? [apunte.fecha] : [];

    const fin = [hasta, apunte.repiteHasta].filter(Boolean).sort()[0] || null;
    if (!fin) return []; // sin horizonte no hay nada que dibujar

    const fechas = [];
    const cursor = aFecha(apunte.fecha);
    if (!cursor) return [];

    while (aIso(cursor) <= fin && fechas.length < MAX_OCURRENCIAS) {
      const iso = aIso(cursor);
      const dia = cursor.getDay();
      const cuenta = apunte.repite !== 'laborables' || (dia >= 1 && dia <= 5);
      if (cuenta && (!desde || iso >= desde)) fechas.push(iso);

      if (apunte.repite === 'mes') cursor.setMonth(cursor.getMonth() + 1);
      else if (apunte.repite === 'anio') cursor.setFullYear(cursor.getFullYear() + 1);
      else if (apunte.repite === 'semana') cursor.setDate(cursor.getDate() + 7);
      else cursor.setDate(cursor.getDate() + 1); // día y laborables
    }
    return fechas;
  }

  /**
   * Un apunte «estirado» a un día concreto.
   *
   * Lleva `serieId` y su propia fecha, y `hecho`/`avisado` salen de las listas
   * del apunte madre. Para todo lo demás se comporta como un apunte normal.
   */
  const ocurrencia = (apunte, fecha) => ({
    ...apunte,
    fecha,
    serieId: apunte.id,
    // El identificador de un día concreto de la serie. Es lo que se marca
    // como hecho y lo que se usa de `UID` al exportar al calendario.
    id: apunte.repite ? `${apunte.id}@${fecha}` : apunte.id,
    esSerie: Boolean(apunte.repite),
    hecho: (apunte.hechos || []).includes(fecha),
    avisadoEl: (apunte.avisados || []).includes(fecha) ? fecha : null,
  });

  /** Guarda un apunte nuevo. */
  function apuntar({ titulo, fecha, hora = '', tipo = 'nota', notas = '', avisar = 0, repite = '', repiteHasta = '' }) {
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
      repite: REPETICIONES[repite] ? repite : '',
      repiteHasta: /^\d{4}-\d{2}-\d{2}$/.test(repiteHasta) ? repiteHasta : '',
      /* Un apunte que se repite NO se guarda como cien copias.

         Se guarda una vez con su regla, y las fechas concretas se calculan al
         vuelo cuando hacen falta (`ocurrencias`). Por eso «hecho» y «avisado»
         no pueden ser un sí/no del apunte: son de CADA día. «Cobrar la
         licencia» está hecho el de enero y pendiente el de febrero, y con un
         solo campo no cabe esa diferencia.

         Guardar copias tendría además un problema peor: cambiarle la hora a
         la serie obligaría a repasar las cien, y las que ya hubieran pasado
         se quedarían como estaban. */
      hechos: [],
      avisados: [],
      createdAt: new Date().toISOString(),
    };

    lista().push(apunte);
    Store.touch(RASTRO, apunte, null);
    Store.save();
    programar(apunte);
    return apunte;
  }

  /** Cambia el apunte. Sobre una serie, cambia la serie entera. */
  function editar(id, cambios) {
    const apunte = lista().find((a) => a.id === serieDe(id));
    if (!apunte) return null;
    Object.assign(apunte, cambios);

    // Mover la fecha, la hora o el aviso estrena los avisos: si no, lo ya
    // sonado seguiría marcado y un apunte movido no volvería a avisar nunca.
    if ('fecha' in cambios || 'hora' in cambios || 'avisar' in cambios || 'repite' in cambios) {
      apunte.avisados = [];
    }

    Store.touch(RASTRO, apunte, null);
    Store.save();
    for (const o of mios({ desde: S.today() })) if (o.serieId === apunte.id) programar(o);
    return apunte;
  }

  /** Sella una ocurrencia como ya avisada, para que no vuelva a sonar. */
  function sellarAviso(o) {
    const apunte = lista().find((a) => a.id === serieDe(o.id));
    if (!apunte) return;
    if (!Array.isArray(apunte.avisados)) apunte.avisados = [];
    if (apunte.avisados.includes(o.fecha)) return;
    apunte.avisados.push(o.fecha);
    /* La lista no crece sin fin: de un «cada día» solo interesan los últimos
       para no volver a sonar, no el historial completo desde 2026. */
    if (apunte.avisados.length > 60) apunte.avisados = apunte.avisados.slice(-60);
    Store.touch(RASTRO, apunte, null);
    Store.save();
  }

  /** Borra el apunte entero. Sobre una serie, borra la serie. */
  function borrar(id) {
    const serie = serieDe(id);
    const i = lista().findIndex((a) => a.id === serie);
    if (i < 0) return false;
    lista().splice(i, 1);
    Store.track(RASTRO, serie, 'delete', null);
    Store.save();
    cancelar(id);
    cancelar(serie);
    return true;
  }

  /**
   * Marca hecho UN día, no la serie entera.
   *
   * Es la diferencia entre «ya cobré la licencia de enero» y «ya no hay que
   * cobrarla nunca más». Sin esto, dar por hecha una ocurrencia apagaría
   * también las de los meses siguientes, que es justo lo que no se quiere de
   * un recordatorio que se repite.
   */
  function marcarHecho(id, hecho = true) {
    const apunte = lista().find((a) => a.id === serieDe(id));
    if (!apunte) return null;

    const dia = diaDe(id) || apunte.fecha;
    if (!Array.isArray(apunte.hechos)) apunte.hechos = [];
    apunte.hechos = apunte.hechos.filter((f) => f !== dia);
    if (hecho) apunte.hechos.push(dia);

    Store.touch(RASTRO, apunte, null);
    Store.save();
    return apunte;
  }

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
      sellarAviso(apunte);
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
    for (const o of vencidos()) {
      soltar(o);
      sellarAviso(o);
    }
    for (const o of mios({ desde: S.today(), incluirHechos: false })) programar(o);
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

  /* ------------------------- LO QUE VENCE SOLO -------------------------- */

  /**
   * Fechas que ya existen en el sistema y que hay que tener delante.
   *
   * Una licencia que caduca, una factura que vence, un contrato que termina:
   * eso ya está guardado con su fecha, pero vivía solo en Alertas, que es una
   * lista sin calendario. Puestas en el calendario contestan la pregunta que
   * se hace de verdad —«¿qué me viene esta semana?»— junto a lo demás.
   *
   * No se pueden editar ni borrar desde aquí, y por eso van marcadas aparte:
   * no son apuntes, son el reflejo de algo que se cambia en su propia
   * pantalla. Confundirlos sería prometer un botón que no existe.
   */
  function vencimientos({ desde = null, hasta = null } = {}) {
    if (!Store.isSynkraAdmin?.()) return [];
    const dentro = (f) => f && (!desde || f >= desde) && (!hasta || f <= hasta);
    const salida = [];
    const negocio = (id) => Store.data.businesses.find((b) => b.id === id)?.name || 'un negocio';

    for (const l of Store.data.licencias || []) {
      const f = String(l.expiresAt || '').slice(0, 10);
      if (dentro(f)) {
        salida.push({
          id: `venc-lic-${l.id}`, fecha: f, hora: '', tipo: 'pago', esVencimiento: true,
          titulo: `Caduca la licencia de ${l.businessName || negocio(l.businessId)}`,
          notas: 'Renovarla antes de esta fecha o el negocio dejará de entrar.',
          ir: 'nav:licencias',
        });
      }
    }

    for (const f2 of Store.synkra?.facturas || []) {
      const f = String(f2.vencimiento || '').slice(0, 10);
      if (f2.estado !== 'cobrada' && dentro(f)) {
        salida.push({
          id: `venc-fac-${f2.id}`, fecha: f, hora: '', tipo: 'pago', esVencimiento: true,
          titulo: `Vence la factura ${f2.numero || ''} · ${negocio(f2.businessId)}`.trim(),
          notas: S.money ? S.money(f2.importe) : String(f2.importe || ''),
          ir: 'nav:facturacion',
        });
      }
    }

    for (const c of Store.synkra?.contratos || []) {
      const f = String(c.fin || '').slice(0, 10);
      if (c.estado === 'activo' && dentro(f)) {
        salida.push({
          id: `venc-con-${c.id}`, fecha: f, hora: '', tipo: 'nota', esVencimiento: true,
          titulo: `Termina el contrato de ${negocio(c.businessId)}`,
          notas: 'Renovar o dejar que expire.',
          ir: 'nav:contratosSynkra',
        });
      }
    }

    return salida.sort((a, b) => a.fecha.localeCompare(b.fecha));
  }

  /** Todo junto y ordenado: lo apuntado a mano y lo que vence solo. */
  const todo = (rango = {}) =>
    [...mios(rango), ...vencimientos(rango)].sort((a, b) =>
      `${a.fecha}${a.hora || '00:00'}`.localeCompare(`${b.fecha}${b.hora || '00:00'}`));

  /* --------------------------- LLEVÁRSELO AL MÓVIL ---------------------- */

  /**
   * Genera un archivo .ics con lo apuntado, para meterlo en el calendario del
   * teléfono.
   *
   * Esto merece explicación, porque resuelve por otro camino el problema que
   * el push tiene sin servidor.
   *
   * El aviso propio de la aplicación solo suena con la aplicación abierta:
   * para que llegue con el móvil en el bolsillo haría falta un servidor que
   * lo empuje, y ese servidor no está montado. Pero el calendario del
   * teléfono —Google Calendar, el de Apple— SÍ avisa siempre, sin pedirnos
   * permiso a nosotros ni depender de nada nuestro.
   *
   * Así que en vez de prometer un aviso que hoy no se puede dar, se le pasa
   * lo apuntado al calendario que el dueño ya lleva encima. Se abre el
   * archivo en el móvil, se añade, y a partir de ahí avisa el teléfono.
   *
   * Las series van como una sola entrada con su regla de repetición (`RRULE`),
   * que es como lo entienden todos los calendarios: cien entradas sueltas
   * llenarían la agenda y no se podrían borrar de una vez.
   */
  function comoIcal({ desde = S.today(), hasta = null } = {}) {
    const yo = Store.user?.id;
    const sello = (iso, hora) => `${iso.replace(/-/g, '')}T${(hora || '09:00').replace(':', '')}00`;

    /* El formato exige partir las líneas largas a 75 octetos, y las que
       siguen empiezan por un espacio. Sin esto, una nota larga rompe el
       archivo y el teléfono lo rechaza entero sin decir por qué. */
    const plegar = (linea) => {
      const trozos = [];
      let resto = linea;
      while (resto.length > 74) {
        trozos.push(trozos.length ? ` ${resto.slice(0, 73)}` : resto.slice(0, 74));
        resto = resto.slice(trozos.length === 1 ? 74 : 73);
      }
      trozos.push(trozos.length ? ` ${resto}` : resto);
      return trozos.join('\r\n');
    };

    // Las comas, los puntos y coma y las barras son separadores del formato:
    // sin escapar, un título con una coma parte el campo en dos.
    const escapar = (t) => String(t || '').replace(/\\/g, '\\\\').replace(/[;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

    const lineas = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Synkra//SynkraOS//ES',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:SynkraOS',
    ];

    for (const apunte of lista()) {
      if (!apunte || apunte.userId !== yo) continue;
      if (!apunte.repite && apunte.fecha < desde) continue;
      if (hasta && apunte.fecha > hasta) continue;

      const inicio = sello(apunte.fecha, apunte.hora);
      // Sin hora, se le da una hora de todos modos en vez de usar el formato
      // de día completo: así el aviso del teléfono tiene a qué agarrarse.
      const finMin = apunte.hora ? 60 : 30;
      const fin = new Date(new Date(`${apunte.fecha}T${apunte.hora || '09:00'}:00`).getTime() + finMin * 60000);
      const finSello = `${aIso(fin)}T${String(fin.getHours()).padStart(2, '0')}${String(fin.getMinutes()).padStart(2, '0')}00`;

      lineas.push('BEGIN:VEVENT');
      lineas.push(`UID:${apunte.id}@synkraos`);
      lineas.push(`DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`);
      lineas.push(`DTSTART:${inicio}`);
      lineas.push(`DTEND:${finSello}`);
      lineas.push(plegar(`SUMMARY:${escapar(`${TIPOS[apunte.tipo]?.icono || ''} ${apunte.titulo}`.trim())}`));
      if (apunte.notas) lineas.push(plegar(`DESCRIPTION:${escapar(apunte.notas)}`));

      const regla = REPETICIONES[apunte.repite];
      if (regla) {
        const hasta2 = apunte.repiteHasta ? `;UNTIL=${apunte.repiteHasta.replace(/-/g, '')}T235959Z` : '';
        lineas.push(`RRULE:${regla.ical}${hasta2}`);
      }

      // El aviso, para que lo dé el teléfono.
      if (apunte.avisar !== null) {
        lineas.push('BEGIN:VALARM', 'ACTION:DISPLAY');
        lineas.push(plegar(`DESCRIPTION:${escapar(apunte.titulo)}`));
        lineas.push(`TRIGGER:-PT${Number(apunte.avisar) || 0}M`);
        lineas.push('END:VALARM');
      }
      lineas.push('END:VEVENT');
    }

    lineas.push('END:VCALENDAR');
    // Fin de línea CRLF: lo pide el formato y hay lectores que rechazan el
    // archivo con saltos de Unix.
    return lineas.join('\r\n');
  }

  /** Descarga el .ics. En el móvil, abrirlo lo mete en el calendario. */
  function descargarIcal() {
    const texto = comoIcal();
    const blob = new Blob([texto], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `synkraos-${S.today()}.ics`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return texto;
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
    TIPOS, REPETICIONES,
    fechasDe, serieDe, diaDe,
    comoIcal, descargarIcal,
    mios, todo, vencimientos, deHoy, atrasados, vencidos,
    apuntar, editar, borrar, marcarHecho,
    cuandoAvisar, permisoDado, pedirPermiso, soltar,
    programar, cancelar, repasar, arrancar, parar,
    suscribirAlPush,
    COLECCION,
  };
})();

window.Avisos = Avisos;
