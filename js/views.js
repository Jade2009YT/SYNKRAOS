/* ==========================================================================
   SynkraOS · views.js
   Registro de vistas. Cada entrada declara qué módulo y qué rol la habilitan,
   y devuelve su HTML ya escapado. La navegación se genera a partir de aquí,
   así que es imposible que el menú enlace a una pantalla inexistente.
   ========================================================================== */

const Views = (() => {
  'use strict';

  const { esc, money, formatDate, formatDuration, minutesBetween } = S;

  /* ------------------------------------------------------- COMPONENTES -- */

  const TONE_BY_STATE = {
    pendiente: 'warn', confirmada: 'ok', completada: 'info', cancelada: 'danger', no_vino: 'danger',
    activo: 'ok', inactivo: 'muted', terminado: 'muted',
    aprobada: 'ok', denegada: 'danger',
    libre: 'ok', ocupada: 'danger', reservada: 'warn',
    en_reparto: 'info', entregado: 'ok',
  };

  const stateBadge = (state) =>
    `<span class="badge badge--${TONE_BY_STATE[state] || 'muted'}">${esc(S.capitalize(String(state).replace(/_/g, ' ')))}</span>`;

  function pageHeader({ title, subtitle, actions = [] }) {
    const buttons = actions
      .map(
        (a) =>
          `<button class="btn ${a.variant || 'btn--primary'}" data-action="${esc(a.action)}"${
            a.dataset ? ' ' + Object.entries(a.dataset).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ') : ''
          }>${a.icon ? `<span aria-hidden="true">${a.icon}</span>` : ''}<span>${esc(a.label)}</span></button>`
      )
      .join('');
    return `
      <header class="page-header">
        <div class="page-header__text">
          <h2 class="page-header__title">${esc(title)}</h2>
          ${subtitle ? `<p class="page-header__subtitle">${esc(subtitle)}</p>` : ''}
        </div>
        ${buttons ? `<div class="page-header__actions">${buttons}</div>` : ''}
      </header>`;
  }

  /** stats: [{ label, value, sub, tone, icon }] */
  /*
     Estas tarjetas nacieron para importes: cuatro cifras y un símbolo. Pero
     alguna enseña texto —el proveedor del albarán, por ejemplo— y
     «DISTRIBUCIONES MALABO S.L.» a 28 px no cabe: o se salía de la caja o se
     partía a mitad de palabra, que se lee peor todavía.

     Un valor largo baja de tamaño en vez de romperse. El umbral está en doce
     caracteres porque por encima de ahí ya no es una cifra: los importes de
     verdad («16.418,50 €») caben justo por debajo.
  */
  const VALOR_LARGO = 12;

  function statGrid(stats) {
    return `
      <div class="stat-grid">
        ${stats
          .map((stat) => {
            const valor = String(stat.value ?? '');
            const largo = valor.length > VALOR_LARGO;
            return `
          <article class="stat ${stat.tone ? `stat--${stat.tone}` : ''}">
            ${stat.icon ? `<span class="stat__icon" aria-hidden="true">${stat.icon}</span>` : ''}
            <p class="stat__label">${esc(stat.label)}</p>
            <p class="stat__value ${largo ? 'stat__value--texto' : ''}"${largo ? ` title="${esc(valor)}"` : ''}>${esc(valor)}</p>
            ${stat.sub ? `<p class="stat__sub">${esc(stat.sub)}</p>` : ''}
          </article>`;
          })
          .join('')}
      </div>`;
  }

  function emptyState({ icon = '📭', title, text = '', action, secondary }) {
    return `
      <div class="empty">
        <span class="empty__icon" aria-hidden="true">${icon}</span>
        <p class="empty__title">${esc(title)}</p>
        ${text ? `<p class="empty__text">${esc(text)}</p>` : ''}
        ${action || secondary
          ? `<div class="empty__actions">
              ${action ? `<button class="btn btn--primary" data-action="${esc(action.action)}">${esc(action.label)}</button>` : ''}
              ${secondary ? `<button class="btn btn--ghost" data-action="${esc(secondary.action)}">${esc(secondary.label)}</button>` : ''}
             </div>`
          : ''}
      </div>`;
  }

  /** row: { title, sub, meta, badge, actions:[{icon,label,action,id,tone}] } */
  function listRow(row) {
    const actions = (row.actions || [])
      .filter(Boolean)
      .map(
        (a) =>
          `<button class="icon-btn ${a.tone ? `icon-btn--${a.tone}` : ''}" data-action="${esc(a.action)}" data-id="${esc(a.id)}"
                   title="${esc(a.label)}" aria-label="${esc(a.label)}">${a.icon}</button>`
      )
      .join('');
    return `
      <article class="row">
        <div class="row__main">
          <p class="row__title">${esc(row.title)}</p>
          ${row.sub ? `<p class="row__sub">${esc(row.sub)}</p>` : ''}
          ${row.meta ? `<p class="row__meta">${esc(row.meta)}</p>` : ''}
        </div>
        ${row.trailing ? `<div class="row__trailing">${row.trailing}</div>` : ''}
        ${row.badge || ''}
        ${actions ? `<div class="row__actions">${actions}</div>` : ''}
      </article>`;
  }

  const listOf = (items, renderRow, empty) =>
    items.length ? `<div class="list">${items.map(renderRow).join('')}</div>` : emptyState(empty);

  function filterBar(name, options, active) {
    return `
      <div class="filters" role="tablist" aria-label="Filtros">
        ${options
          .map(
            (opt) =>
              `<button class="chip ${opt.value === active ? 'is-active' : ''}" role="tab"
                       aria-selected="${opt.value === active}"
                       data-action="filter:${esc(name)}" data-value="${esc(opt.value)}">${esc(opt.label)}</button>`
          )
          .join('')}
      </div>`;
  }

  const section = (title, body, extra = '') =>
    `<section class="panel"><div class="panel__head"><h3 class="panel__title">${esc(title)}</h3>${extra}</div>${body}</section>`;

  /* ------------------------------------------------------ ESTADO LOCAL -- */

  /** Estado efímero de la interfaz (filtros, búsqueda, ticket abierto). */
  const ui = {
    filters: { agenda: 'today', delivery: 'all', tareas: 'all', vacaciones: 'all', inventario: 'all', rentabilidad: '30', salaZona: 'todas', ausencias: 'pendiente', ordenes: 'abiertas', crm: 'abiertos', facturas: 'all', alumnos: 'activos', recibos: 'pendientes' },
    search: { productos: '', equipo: '', clientes: '', vehiculos: '', wiki: '', alumnos: '' },
    claseId: null,
    listaFecha: S.today(),
    periodo: '1',
    recibosMes: new Date().toISOString().slice(0, 7),
    posTicket: [],
    // Calendario de fichajes: `null` es «hoy» y «yo», que es lo que hace falta
    // el 99 % de las veces.
    fichajes: { userId: null, anio: null, mes: null },
    // La agenda personal de Synkra. `dia` es el día abierto abajo; `null` es
    // hoy, que es lo que quiere ver quien entra.
    agenda: { anio: null, mes: null, dia: null },
    albaran: {
      estado: 'vacio', fase: '', progreso: 0, resultado: null, marcadas: new Set(),
      // `null` = todavía no se ha mirado si el motor está guardado.
      sinConexion: null, descargando: false, descarga: 0,
    },
    salaVista: 'plano',
    salaEditando: false,
    selectedMesa: null,
    selectedChat: null,
    calendarDate: new Date(),
    nominaMonth: new Date().toISOString().slice(0, 7),
  };

  /* --------------------------------------------------------- UTILIDADES -- */

  const bucket = () => Store.bucket();
  const isRestaurant = () => Store.business?.type === 'restaurante';
  const isClinic = () => Store.business?.type === 'clinica';
  const isSchool = () => Store.business?.type === 'colegio';

  /** El mismo módulo cambia de nombre según el negocio: cliente, paciente. */
  const personaLabel = (plural = false) =>
    isClinic() ? (plural ? 'Pacientes' : 'Paciente') : plural ? 'Clientes' : 'Cliente';

  /** Citas o reservas según el tipo de negocio, en un formato común. */
  function agendaItems() {
    const data = bucket();
    return isRestaurant()
      ? data.reservas.map((r) => ({ ...r, _kind: 'reserva', detalle: `${r.personas} personas` }))
      : data.citas.map((c) => ({
          ...c,
          _kind: 'cita',
          detalle: c.vehiculoId ? `${c.servicio} · ${vehiculoLabel(c.vehiculoId)}` : c.servicio,
        }));
  }

  function filterByRange(items, range) {
    const today = S.today();
    if (range === 'today') return items.filter((item) => item.fecha === today);
    if (range === 'week') {
      const start = S.parseDate(today);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      return items.filter((item) => {
        const date = S.parseDate(item.fecha);
        return date && date >= start && date <= end;
      });
    }
    return items;
  }

  const byDateTime = (a, b) => (a.fecha === b.fecha ? String(a.hora).localeCompare(b.hora) : String(a.fecha).localeCompare(b.fecha));

  /** Fichaje abierto del usuario: se deduce de los datos, no de una variable. */
  function openFichaje(userId = Store.user?.id) {
    return bucket().fichajes.find((f) => f.userId === userId && f.fecha === S.today() && !f.horaSalida) || null;
  }

  function openDescanso(userId = Store.user?.id) {
    return bucket().descansos.find((d) => d.userId === userId && d.fecha === S.today() && !d.horaFin) || null;
  }

  /** Minutos trabajados hoy, descontando descansos cerrados. */
  function workedMinutesToday(userId = Store.user?.id) {
    const today = S.today();
    const worked = bucket()
      .fichajes.filter((f) => f.userId === userId && f.fecha === today)
      .reduce((sum, f) => sum + minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime()), 0);
    const rested = bucket()
      .descansos.filter((d) => d.userId === userId && d.fecha === today && d.horaFin)
      .reduce((sum, d) => sum + minutesBetween(d.horaInicio, d.horaFin), 0);
    return Math.max(0, worked - rested);
  }

  const staffName = (userId) => Store.staff().find((user) => user.id === userId)?.name || 'Sin asignar';

  /* ============================== VISTAS ================================ */

  /* --- Inicio (administración de negocio) -------------------------------- */

  /**
   * A quién le toca escribir hoy, con el botón de WhatsApp ya puesto.
   *
   * No manda nada solo: eso exigiría la API de pago de Meta y un servidor
   * que nunca se apaga, que es justo lo que esta app evita. Lo que sí puede
   * hacer sin coste ni servidor es acordarse por ti — que es el trabajo de
   * verdad, más que apretar el botón — y dejar la conversación abierta con
   * un toque. Dos casos, porque son los que de verdad se olvidan:
   *
   *   · Citas o reservas de mañana que siguen sin confirmar. Un aviso hoy
   *     evita una silla vacía mañana.
   *   · Recibos de meses anteriores todavía sin cobrar. Los de este mes
   *     recién emitido no entran: acaban de salir, no están atrasados.
   */
  function avisosWhatsapp() {
    const data = bucket();
    const today = S.today();
    const avisos = [];

    if (Store.hasModule('appointments')) {
      const manana = S.parseDate(today);
      manana.setDate(manana.getDate() + 1);
      // Mismo ajuste de zona horaria que `S.today()`: sin él, en un huso por
      // delante de UTC (como Guinea Ecuatorial) `toISOString()` podía devolver
      // todavía el día de hoy en vez de mañana.
      manana.setMinutes(manana.getMinutes() - manana.getTimezoneOffset());
      const mananaIso = manana.toISOString().slice(0, 10);
      const label = isRestaurant() ? 'Reserva' : 'Cita';
      agendaItems()
        .filter((item) => item.fecha === mananaIso && item.estado === 'pendiente' && item.telefono)
        .forEach((item) => {
          avisos.push({
            title: item.cliente,
            sub: `${label} mañana a las ${item.hora} · sin confirmar`,
            action: 'agenda:whatsapp',
            id: item.id,
          });
        });
    }

    if (Store.hasModule('tuition')) {
      const mesActual = today.slice(0, 7);
      data.recibos
        .filter((r) => r.estado !== 'cobrado' && r.mes < mesActual)
        .forEach((r) => {
          const alumno = data.alumnos.find((a) => a.id === r.alumnoId);
          if (!alumno?.tutorTelefono) return;
          avisos.push({
            title: alumnoName(r.alumnoId),
            sub: `Recibo de ${nombreMesCorto(r.mes)} sin cobrar · ${money(r.importe)}`,
            action: 'recibos:whatsapp',
            id: r.id,
          });
        });
    }

    return avisos;
  }

  /** '2026-07' → 'julio', para una lista donde ya se sabe el año por contexto. */
  function nombreMesCorto(mesIso) {
    const [anio, m] = String(mesIso || '').split('-');
    if (!anio || !m) return mesIso || '';
    return new Date(Number(anio), Number(m) - 1, 1).toLocaleDateString('es-ES', { month: 'long' });
  }

  function renderInicio() {
    const data = bucket();
    const today = S.today();
    const ventasHoy = data.ventas.filter((v) => v.fecha === today && Store.cuentaEnCaja(v));
    const totalHoy = ventasHoy.reduce((sum, v) => sum + (Number(v.importe) || 0), 0);

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    // Mismo ajuste que `S.today()`: sin él, de madrugada en un huso por
    // delante de UTC (Guinea Ecuatorial, España…) esto podía calcular
    // «ayer» dos días atrás en vez de uno, y el «+X% vs. ayer» salía mal
    // justo a primera hora, que es cuando más se mira esa cifra.
    yesterday.setMinutes(yesterday.getMinutes() - yesterday.getTimezoneOffset());
    const yesterdayIso = yesterday.toISOString().slice(0, 10);
    // Con el mismo filtro que hoy. Sin él, los dos lados de la comparación
    // seguían reglas distintas: una venta de ayer cobrada dos veces y anulada
    // seguía sumando en el «ayer», así que esta mañana el dueño leía que la
    // caja se ha hundido cuando en realidad va igual.
    const totalAyer = data.ventas
      .filter((v) => v.fecha === yesterdayIso && Store.cuentaEnCaja(v))
      .reduce((sum, v) => sum + (Number(v.importe) || 0), 0);
    const delta = totalAyer > 0 ? Math.round(((totalHoy - totalAyer) / totalAyer) * 100) : null;

    const agenda = filterByRange(agendaItems(), 'today');
    const pendientes = agenda.filter((item) => item.estado === 'pendiente' || item.estado === 'confirmada');
    const equipo = Store.staff();
    const fichados = new Set(data.fichajes.filter((f) => f.fecha === today && !f.horaSalida).map((f) => f.userId));
    const stockBajo = data.productos.filter((p) => Number(p.stock) <= Number(p.min));

    const stats = [];
    if (Store.hasModule('sales') || Store.hasModule('pos')) {
      stats.push({
        icon: '💰', label: 'Ventas de hoy', value: money(totalHoy),
        sub: delta === null ? `${ventasHoy.length} operaciones` : `${delta >= 0 ? '+' : ''}${delta}% vs. ayer`,
        tone: delta !== null && delta < 0 ? 'warn' : 'ok',
      });
    }
    if (Store.hasModule('appointments')) {
      stats.push({
        icon: '📅', label: isRestaurant() ? 'Reservas hoy' : 'Citas hoy',
        value: String(agenda.length), sub: `${pendientes.length} por atender`,
      });
    }
    /* Un colegio no vende ni tiene citas, así que se quedaba con una sola
       tarjeta: «equipo fichado». La primera pantalla que ve la dirección
       tiene que decirle lo suyo, no lo de una tienda. */
    const matriculados = data.alumnos.filter((a) => a.estado !== 'baja');
    if (Store.hasModule('students')) {
      stats.push({
        icon: '🎓', label: 'Alumnos', value: String(matriculados.length),
        sub: `${data.clases.length} ${data.clases.length === 1 ? 'clase' : 'clases'}`,
      });
    }
    if (Store.hasModule('attendance')) {
      const listaHoy = Store.asistenciaDelDia(data, today);
      const yaMarcados = new Set(listaHoy.map((a) => a.alumnoId));
      const sinPasar = matriculados.filter((a) => !yaMarcados.has(a.id)).length;
      const faltas = listaHoy.filter((a) => a.estado === 'falta').length;
      stats.push({
        icon: '📋', label: 'Sin pasar lista', value: String(sinPasar),
        sub: sinPasar
          ? `de ${matriculados.length} alumnos`
          : faltas ? `${faltas} ${faltas === 1 ? 'falta' : 'faltas'} hoy` : 'Lista completa',
        tone: sinPasar ? 'warn' : 'ok',
      });
    }
    if (Store.hasModule('tuition')) {
      const mes = today.slice(0, 7);
      const sinCobrar = data.recibos.filter((r) => r.mes === mes && r.estado !== 'cobrado');
      const importe = sinCobrar.reduce((sum, r) => sum + (Number(r.importe) || 0), 0);
      stats.push({
        icon: '🧾', label: 'Cuotas sin cobrar', value: String(sinCobrar.length),
        sub: sinCobrar.length ? money(importe) : 'Todo cobrado este mes',
        tone: sinCobrar.length ? 'warn' : 'ok',
      });
    }

    if (Store.hasModule('employees')) {
      stats.push({ icon: '👥', label: 'Equipo fichado', value: `${fichados.size}/${equipo.length}`, sub: 'Ahora mismo' });
    }
    if (Store.hasModule('inventory')) {
      stats.push({
        icon: '📦', label: 'Alertas de stock', value: String(stockBajo.length),
        sub: stockBajo.length ? 'Requiere reposición' : 'Todo en orden',
        tone: stockBajo.length ? 'danger' : 'ok',
      });
    }

    const quickActions = [
      Store.hasModule('appointments') && { icon: '📅', label: isRestaurant() ? 'Nueva reserva' : 'Nueva cita', action: 'agenda:new' },
      Store.hasModule('pos') && { icon: '🖥️', label: 'Abrir TPV', action: 'nav:pos' },
      Store.hasModule('sales') && { icon: '💰', label: 'Registrar venta', action: 'ventas:new' },
      Store.hasModule('inventory') && { icon: '📦', label: 'Añadir producto', action: 'inventario:new' },
      Store.hasModule('attendance') && { icon: '📋', label: 'Pasar lista', action: 'nav:asistencia' },
      Store.hasModule('students') && { icon: '🎓', label: 'Matricular alumno', action: 'alumnos:new' },
      Store.hasModule('tuition') && { icon: '🧾', label: 'Emitir recibos', action: 'recibos:emitir' },
    ].filter(Boolean);

    const proximas = agenda
      .filter((item) => item.estado !== 'completada' && item.estado !== 'cancelada')
      .sort(byDateTime)
      .slice(0, 4);

    const avisos = avisosWhatsapp();

    return `
      ${pageHeader({ title: `Hola, ${Store.user.name.split(' ')[0]}`, subtitle: S.capitalize(S.formatDateLong(today)) })}
      ${stats.length ? statGrid(stats) : ''}

      <div class="quick-actions">
        ${quickActions
          .map(
            (a) => `<button class="quick-action" data-action="${esc(a.action)}">
                      <span class="quick-action__icon" aria-hidden="true">${a.icon}</span>
                      <span class="quick-action__label">${esc(a.label)}</span>
                    </button>`
          )
          .join('')}
      </div>

      ${
        avisos.length
          ? section(
              `Por avisar hoy · ${avisos.length}`,
              listOf(
                avisos.slice(0, 6),
                (a) => listRow({
                  title: a.title,
                  sub: a.sub,
                  actions: [{ icon: '📲', label: 'Avisar por WhatsApp', action: a.action, id: a.id }],
                }),
                { icon: '📲', title: 'Nada por avisar', text: '' }
              )
            )
          : ''
      }

      <div class="grid-2">
        ${
          Store.hasModule('appointments')
            ? section(
                isRestaurant() ? 'Próximas reservas' : 'Próximas citas',
                listOf(
                  proximas,
                  (item) =>
                    listRow({
                      title: item.cliente,
                      sub: item.detalle,
                      meta: `${item.hora} · ${formatDate(item.fecha)}`,
                      badge: stateBadge(item.estado),
                    }),
                  { icon: '🗓️', title: 'Sin nada pendiente hoy', text: 'La agenda de hoy está despejada.' }
                ),
                `<button class="link-btn" data-action="nav:agenda">Ver agenda</button>`
              )
            : ''
        }
        ${
          Store.hasModule('inventory')
            ? section(
                'Stock bajo mínimos',
                listOf(
                  stockBajo.slice(0, 4),
                  (p) =>
                    listRow({
                      title: p.nombre,
                      sub: p.categoria || 'Sin categoría',
                      meta: `Quedan ${p.stock} · mínimo ${p.min}`,
                      badge: `<span class="badge badge--${Number(p.stock) === 0 ? 'danger' : 'warn'}">${Number(p.stock) === 0 ? 'Agotado' : 'Bajo'}</span>`,
                    }),
                  { icon: '✅', title: 'Inventario saludable', text: 'Ningún producto por debajo del mínimo.' }
                ),
                `<button class="link-btn" data-action="nav:inventario">Ver inventario</button>`
              )
            : ''
        }
      </div>`;
  }

  /* --- Agenda (citas / reservas) ----------------------------------------- */

  function renderAgenda() {
    const range = ui.filters.agenda;
    const items = filterByRange(agendaItems(), range).sort(byDateTime);
    const label = isRestaurant() ? 'reserva' : 'cita';

    /* Los de mañana a quienes todavía no se ha avisado.

       Esto es lo que más dinero mueve de la pantalla: sin recordatorio falla
       entre el 20 % y el 30 % de la gente, y recordar el día antes corta esa
       cifra por la mitad. Por eso el número va en el botón y en grande, y no
       escondido en un menú. */
    const porRecordar = Citas.paraRecordar();
    const enEspera = Citas.esperas();

    return `
      ${pageHeader({
        title: isRestaurant() ? 'Reservas' : 'Citas',
        subtitle: `${items.length} ${items.length === 1 ? label : label + 's'} en este periodo`,
        actions: [
          { label: `Nueva ${label}`, action: 'agenda:new', icon: '＋' },
          porRecordar.length
            ? { label: `Recordar a los de mañana (${porRecordar.length})`, action: 'agenda:recordar-todos', icon: '📲', variant: 'btn--ghost' }
            : null,
          { label: `Lista de espera${enEspera.length ? ` (${enEspera.length})` : ''}`, action: 'agenda:espera', icon: '⏳', variant: 'btn--ghost' },
        ].filter(Boolean),
      })}
      ${
        porRecordar.length
          ? `<div class="note note--accion">
               <strong>${porRecordar.length} ${porRecordar.length === 1 ? `${label} mañana` : `${label}s mañana`} sin avisar.</strong>
               Recordarlo el día antes es lo que evita que la gente falle: sin aviso no viene
               entre el 20 % y el 30 %.
             </div>`
          : ''
      }
      ${filterBar('agenda', [
        { value: 'today', label: 'Hoy' },
        { value: 'week', label: 'Próximos 7 días' },
        { value: 'all', label: 'Todas' },
      ], range)}
      ${listOf(
        items,
        (item) =>
          listRow({
            title: item.cliente,
            sub: item.detalle,
            meta: `${formatDate(item.fecha, { weekday: 'short', day: 'numeric', month: 'short' })} · ${item.hora}`,
            badge: [
              stateBadge(item.estado),
              item.recordadoEl === item.fecha ? '<span class="badge badge--muted">Avisado</span>' : '',
            ].filter(Boolean).join(' '),
            actions: [
              item.estado !== 'completada' && { icon: '✓', label: 'Marcar completada', action: 'agenda:complete', id: item.id, tone: 'ok' },
              // Apuntar quién no vino no es para castigar a nadie: es lo que
              // permite avisar la próxima vez, antes de guardarle el hueco.
              item.estado !== 'completada' && item.estado !== 'no_vino'
                ? { icon: '🚫', label: 'No vino', action: 'agenda:no-vino', id: item.id, tone: 'danger' }
                : null,
              item.telefono && { icon: '📲', label: `Confirmar por WhatsApp`, action: 'agenda:whatsapp', id: item.id },
              { icon: '✏️', label: 'Editar', action: 'agenda:edit', id: item.id },
              { icon: '🗑️', label: 'Eliminar', action: 'agenda:delete', id: item.id, tone: 'danger' },
            ],
          }),
        {
          icon: '🗓️',
          title: `Sin ${label}s en este periodo`,
          text: 'Cambia el filtro o crea una nueva.',
          action: { label: `Nueva ${label}`, action: 'agenda:new' },
        }
      )}`;
  }

  /* --- TPV ---------------------------------------------------------------- */

  function renderPos() {
    const productos = bucket().productos.filter((p) => p.showInPos !== false && Number(p.stock) > 0);
    const total = ui.posTicket.reduce((sum, item) => sum + item.precio * item.quantity, 0);

    const catalogo = productos.length
      ? `<div class="pos-grid">
          ${productos
            .map(
              (p) => `
            <button class="pos-product" data-action="pos:add" data-id="${esc(p.id)}">
              <span class="pos-product__name">${esc(p.nombre)}</span>
              <span class="pos-product__price">${esc(money(p.precio))}</span>
              <span class="pos-product__stock">${esc(p.stock)} uds</span>
              ${alergenosIconos(p)}
            </button>`
            )
            .join('')}
        </div>`
      : emptyState({
          icon: '📦',
          title: 'No hay productos disponibles',
          text: 'Añade productos con stock y márcalos como visibles en TPV.',
          action: { label: 'Ir a inventario', action: 'nav:inventario' },
        });

    const ticket = ui.posTicket.length
      ? ui.posTicket
          .map(
            (item) => `
        <div class="ticket-line">
          <div class="ticket-line__info">
            <p class="ticket-line__name">
              ${esc(item.nombre)}
              ${alergenosIconos(item)}
            </p>
            ${
              item.nota
                ? `<button class="ticket-line__nota" data-action="pos:nota" data-id="${esc(item.productId)}"
                           title="Cambiar la nota">📝 ${esc(item.nota)}</button>`
                : `<button class="ticket-line__unit ticket-line__addnota" data-action="pos:nota" data-id="${esc(item.productId)}">${esc(money(item.precio))} · añadir nota</button>`
            }
          </div>
          <div class="qty">
            <button class="qty__btn" data-action="pos:dec" data-id="${esc(item.productId)}" aria-label="Quitar una unidad">−</button>
            <span class="qty__value">${esc(item.quantity)}</span>
            <button class="qty__btn" data-action="pos:inc" data-id="${esc(item.productId)}" aria-label="Añadir una unidad">＋</button>
          </div>
          <p class="ticket-line__total">${esc(money(item.precio * item.quantity))}</p>
          <button class="icon-btn icon-btn--danger" data-action="pos:remove" data-id="${esc(item.productId)}" aria-label="Eliminar línea">✕</button>
        </div>`
          )
          .join('')
      : emptyState({ icon: '🧾', title: 'Ticket vacío', text: 'Toca un producto para añadirlo.' });

    return `
      ${pageHeader({
        title: 'Caja / TPV',
        subtitle: 'Cobro rápido en mostrador',
        actions: ui.posTicket.length ? [{ label: 'Vaciar ticket', action: 'pos:clear', variant: 'btn--ghost', icon: '🗑️' }] : [],
      })}
      <div class="pos-layout">
        <div class="pos-catalog">${catalogo}</div>
        <aside class="pos-ticket">
          <h3 class="panel__title">Ticket actual</h3>
          <div class="pos-ticket__lines">${ticket}</div>
          <div class="pos-ticket__total">
            <span>Total</span>
            <strong>${esc(money(total))}</strong>
          </div>
          <div class="pos-ticket__pay">
            <button class="btn btn--success" data-action="pos:pay" data-method="efectivo" ${ui.posTicket.length ? '' : 'disabled'}>💵 Efectivo</button>
            <button class="btn btn--primary" data-action="pos:pay" data-method="tarjeta" ${ui.posTicket.length ? '' : 'disabled'}>💳 Tarjeta</button>
            <button class="btn btn--ghost" data-action="pos:pay" data-method="bizum" ${ui.posTicket.length ? '' : 'disabled'}>📱 Bizum</button>
          </div>
        </aside>
      </div>`;
  }

  /* --- Ventas ------------------------------------------------------------- */

  function renderVentas() {
    const today = S.today();
    // Las anuladas se siguen enseñando en la lista, tachadas, pero no suman.
    const ventas = bucket().ventas.filter((v) => v.fecha === today).sort((a, b) => String(b.hora).localeCompare(a.hora));
    const validas = ventas.filter(Store.cuentaEnCaja);
    const total = validas.reduce((sum, v) => sum + (Number(v.importe) || 0), 0);
    const ticketMedio = validas.length ? total / validas.length : 0;

    const porMetodo = validas.reduce((acc, v) => {
      acc[v.metodo] = (acc[v.metodo] || 0) + Number(v.importe || 0);
      return acc;
    }, {});

    return `
      ${pageHeader({
        title: 'Ventas de hoy',
        subtitle: S.capitalize(S.formatDateLong(today)),
        actions: [
          { label: 'Registrar venta', action: 'ventas:new', icon: '＋' },
          { label: 'Cierre del día', action: 'informes:diario', variant: 'btn--ghost', icon: '🖨️' },
          { label: 'Balance mensual', action: 'informes:mensual', variant: 'btn--ghost', icon: '📈' },
          { label: 'CSV', action: 'ventas:export', variant: 'btn--ghost', icon: '⬇️' },
        ],
      })}
      ${statGrid([
        { icon: '💶', label: 'Facturado', value: money(total), sub: `${validas.length} operaciones`, tone: 'ok' },
        { icon: '🧾', label: 'Ticket medio', value: money(ticketMedio) },
        ...Object.entries(porMetodo).map(([metodo, importe]) => ({
          icon: metodo === 'efectivo' ? '💵' : metodo === 'tarjeta' ? '💳' : '📱',
          label: S.capitalize(metodo),
          value: money(importe),
        })),
      ])}
      ${listOf(
        ventas,
        (v) =>
          listRow({
            // `title` y `meta` los escapa `listRow`, así que aquí va texto
            // pelado; el tachado se pone con `badge`, que sí admite HTML.
            title: v.concepto,
            sub: `${v.hora} · ${S.capitalize(v.metodo)}`,
            // Una venta anulada tiene que decir por qué. Ese es justamente el
            // motivo de no borrarla: sin el porqué escrito al lado, la
            // corrección no vale como corrección.
            meta: v.anulada
              ? `Anulada: ${v.anulada.motivo}`
              : v.createdBy ? `Registrada por ${staffName(v.createdBy)}` : '',
            badge: v.anulada ? '<span class="badge badge--danger">Anulada</span>' : '',
            trailing: v.anulada
              ? `<s class="row__amount row__amount--anulada">${esc(money(v.importe))}</s>`
              : `<strong class="row__amount">${esc(money(v.importe))}</strong>`,
            actions: v.anulada
              ? []
              : [
                  { icon: '🧾', label: 'Imprimir factura', action: 'ventas:factura', id: v.id },
                  { icon: '🚫', label: 'Anular venta', action: 'ventas:delete', id: v.id, tone: 'danger' },
                ],
          }),
        { icon: '💰', title: 'Aún no hay ventas hoy', text: 'Las ventas del TPV también aparecen aquí.', action: { label: 'Registrar venta', action: 'ventas:new' } }
      )}`;
  }

  /* --- Inventario --------------------------------------------------------- */

  function renderInventario() {
    const query = S.normalize(ui.search.productos);
    const filter = ui.filters.inventario;
    let productos = bucket().productos;

    if (query) {
      productos = productos.filter(
        (p) => S.normalize(p.nombre).includes(query) || S.normalize(p.categoria).includes(query)
      );
    }
    if (filter === 'bajo') productos = productos.filter((p) => Number(p.stock) > 0 && Number(p.stock) <= Number(p.min));
    if (filter === 'agotado') productos = productos.filter((p) => Number(p.stock) === 0);

    const all = bucket().productos;
    const valorTotal = all.reduce((sum, p) => sum + Number(p.stock || 0) * Number(p.precio || 0), 0);
    const canEdit = Store.isBusinessAdmin();

    return `
      ${pageHeader({
        title: 'Inventario',
        subtitle: `${all.length} referencias · valor ${money(valorTotal)}`,
        actions: canEdit ? [{ label: 'Nuevo producto', action: 'inventario:new', icon: '＋' }] : [],
      })}
      ${statGrid([
        { icon: '📦', label: 'Referencias', value: String(all.length) },
        { icon: '⚠️', label: 'Bajo mínimos', value: String(all.filter((p) => Number(p.stock) > 0 && Number(p.stock) <= Number(p.min)).length), tone: 'warn' },
        { icon: '⛔', label: 'Agotados', value: String(all.filter((p) => Number(p.stock) === 0).length), tone: 'danger' },
      ])}
      <div class="toolbar">
        <label class="search">
          <span class="search__icon" aria-hidden="true">🔍</span>
          <input type="search" class="search__input" placeholder="Buscar por nombre o categoría…"
                 value="${esc(ui.search.productos)}" data-input="inventario:search" aria-label="Buscar productos">
        </label>
        ${filterBar('inventario', [
          { value: 'all', label: 'Todos' },
          { value: 'bajo', label: 'Bajo mínimos' },
          { value: 'agotado', label: 'Agotados' },
        ], filter)}
      </div>
      ${listOf(
        productos,
        (p) => {
          const stock = Number(p.stock);
          const tone = stock === 0 ? 'danger' : stock <= Number(p.min) ? 'warn' : 'ok';
          return listRow({
            title: p.nombre,
            sub: p.categoria || 'Sin categoría',
            meta: `${money(p.precio)} · mínimo ${p.min} uds`,
            badge: `<span class="badge badge--${tone}">${esc(stock)} uds</span>`,
            trailing: `<div class="qty">
                <button class="qty__btn" data-action="inventario:stock" data-id="${esc(p.id)}" data-delta="-1" aria-label="Restar una unidad">−</button>
                <button class="qty__btn" data-action="inventario:stock" data-id="${esc(p.id)}" data-delta="1" aria-label="Sumar una unidad">＋</button>
              </div>`,
            actions: canEdit
              ? [
                  { icon: '✏️', label: 'Editar', action: 'inventario:edit', id: p.id },
                  { icon: '🗑️', label: 'Eliminar', action: 'inventario:delete', id: p.id, tone: 'danger' },
                ]
              : [],
          });
        },
        { icon: '📦', title: 'Sin productos', text: 'Prueba con otro filtro o añade el primero.', action: canEdit ? { label: 'Nuevo producto', action: 'inventario:new' } : null }
      )}`;
  }

  /**
   * Rentabilidad: con qué gana dinero el negocio.
   *
   * Un dueño sabe lo que factura; casi nunca sabe con qué gana, y son dos
   * preguntas distintas. El plato más vendido de la carta puede ser el que
   * menos aporta, y sin esta pantalla eso no se ve nunca.
   */
  function renderRentabilidad() {
    const dias = Number(ui.filters.rentabilidad) || 30;
    const r = Store.rentabilidad(bucket(), { dias });
    const T = Store.TIPOS_RENTABILIDAD;

    // Sin ningún coste declarado la pantalla no puede decir nada útil, así que
    // en vez de enseñar una tabla de ceros explica qué falta por hacer.
    if (!r.hayCostes) {
      return `
        ${pageHeader({ title: 'Rentabilidad', subtitle: 'Con qué gana dinero tu negocio' })}
        ${emptyState({
          icon: '📈',
          title: 'Falta saber lo que te cuestan las cosas',
          text: 'Pon el coste en la ficha de cada producto y aquí verás qué te deja cada uno, cuáles te sostienen el negocio y cuáles te lo comen.',
          action: { label: 'Ir a inventario', action: 'nav:inventario' },
        })}`;
    }

    const filas = r.productos
      .map((p) => {
        const tipo = T[p.tipo] || T.sinDatos;
        const tono = p.margen >= 60 ? 'ok' : p.margen >= 35 ? 'warn' : 'danger';
        return `
        <div class="rent__fila rent__fila--${esc(p.tipo)}">
          <div class="rent__nombre">
            <strong>${esc(p.nombre)}</strong>
            <span class="rent__tipo" title="${esc(tipo.consejo)}">${tipo.icono} ${esc(tipo.nombre)}</span>
          </div>
          <div class="rent__dato"><span>Precio</span><b>${esc(money(p.precio))}</b></div>
          <div class="rent__dato"><span>Coste</span><b>${p.sinCoste ? '—' : esc(money(p.coste))}</b></div>
          <div class="rent__dato"><span>Deja</span><b>${p.sinCoste ? '—' : esc(money(p.beneficio))}</b></div>
          <div class="rent__dato">
            <span>Margen</span>
            <b class="rent__margen rent__margen--${esc(tono)}">${p.sinCoste ? '—' : `${p.margen.toFixed(0)} %`}</b>
          </div>
          <div class="rent__dato"><span>Vendidas</span><b>${esc(p.unidades)}</b></div>
          <div class="rent__dato rent__dato--fuerte"><span>Te ha aportado</span><b>${p.sinCoste ? '—' : esc(money(p.aporta))}</b></div>
        </div>`;
      })
      .join('');

    const porTipo = (clave) => r.productos.filter((p) => p.tipo === clave).length;

    return `
      ${pageHeader({
        title: 'Rentabilidad',
        subtitle: `Últimos ${dias} días · desde el ${esc(S.formatDate(r.desde))}`,
      })}
      ${statGrid([
        { icon: '💰', label: 'Facturado', value: money(r.facturado) },
        { icon: '📈', label: 'Beneficio bruto', value: money(r.beneficioTotal), tone: 'ok' },
        { icon: '📊', label: 'Margen medio', value: `${r.margenMedio.toFixed(0)} %` },
        { icon: '⭐', label: 'Estrellas', value: String(porTipo('estrella')) },
      ])}
      <div class="toolbar">
        ${filterBar('rentabilidad', [
          { value: '7', label: '7 días' },
          { value: '30', label: '30 días' },
          { value: '90', label: '90 días' },
          { value: '365', label: 'Un año' },
        ], String(dias))}
      </div>
      ${
        r.sinCoste
          ? `<p class="aviso aviso--warn">❓ ${esc(r.sinCoste)} ${r.sinCoste === 1 ? 'producto no tiene' : 'productos no tienen'} el coste puesto.
               Hasta que lo rellenes, no cuentan en las medias.</p>`
          : ''
      }
      ${section('Producto a producto', `<div class="rent">${filas}</div>`)}
      ${section(
        'Cómo leer esto',
        `<div class="leyenda">
          ${Object.entries(T)
            .filter(([clave]) => clave !== 'sinDatos')
            .map(([clave, t]) => `
              <div class="leyenda__item leyenda__item--${esc(clave)}">
                <strong>${t.icono} ${esc(t.nombre)}</strong>
                <span>${esc(t.consejo)}</span>
              </div>`)
            .join('')}
        </div>
        <p class="panel__text">Se comparan con la media de tu propio negocio, no con una tabla de fuera:
        lo que en un sitio es buen margen en otro no lo es.</p>`
      )}`;
  }

  /**
   * Previsión: lo que va a pasar, no lo que ya pasó.
   *
   * El resto de la aplicación cuenta el pasado. Esta mira hacia delante con lo
   * mismo que ya hay guardado: qué se va a acabar, cuánto se suele hacer cada
   * día y qué merece que alguien lo mire hoy.
   *
   * Cada número lleva su explicación al lado. Un sistema que dice «algo va
   * mal» sin decir por qué se deja de mirar en dos semanas, y si además señala
   * a una persona sin poder justificarlo, hace daño.
   */
  function renderPrevision() {
    const datos = bucket();
    const compra = Analisis.compras(datos);
    const caja = Analisis.caja(datos);
    const avisos = Analisis.avisos(datos);

    const URGENCIAS = {
      agotado: { etiqueta: 'Agotado', tono: 'danger' },
      critico: { etiqueta: 'Se acaba ya', tono: 'danger' },
      pronto: { etiqueta: 'Esta semana', tono: 'warn' },
    };

    const panelAvisos = avisos.length
      ? `<div class="avisos">
          ${avisos
            .map(
              (a) => `
            <article class="avisoCard avisoCard--${esc(a.tipo)}">
              <span class="avisoCard__icono" aria-hidden="true">${a.icono}</span>
              <div>
                <h4 class="avisoCard__titulo">${esc(a.titulo)}</h4>
                <p class="avisoCard__detalle">${esc(a.detalle)}</p>
                <p class="avisoCard__porque">${esc(a.porque)}</p>
              </div>
            </article>`
            )
            .join('')}
        </div>`
      : emptyState({ icon: '✅', title: 'Nada que mirar hoy', text: 'Ni roturas de stock, ni caja rara, ni mesas olvidadas.' });

    const panelCompra = compra.lineas.length
      ? `<div class="compra">
          ${compra.lineas
            .map((l) => {
              const u = URGENCIAS[l.urgencia];
              return `
            <div class="compra__fila">
              <div class="compra__nombre">
                <strong>${esc(l.nombre)}</strong>
                <span class="compra__porque">${esc(l.porque)}</span>
              </div>
              <span class="badge badge--${u.tono}">${esc(u.etiqueta)}</span>
              <div class="compra__dato"><span>Quedan</span><b>${esc(l.stock)}</b></div>
              <div class="compra__dato"><span>Pedir</span><b class="compra__pedir">${esc(l.pedir)}</b></div>
              <div class="compra__dato"><span>Coste</span><b>${l.coste ? esc(money(l.coste)) : '—'}</b></div>
            </div>`;
            })
            .join('')}
        </div>
        <div class="panel__actions">
          <button class="btn btn--primary" data-action="prevision:imprimir">🖨️ Imprimir lista de la compra</button>
        </div>`
      : emptyState({ icon: '📦', title: 'No hace falta comprar nada', text: 'Con el ritmo de venta actual, hay existencias para más de una semana.' });

    const maximo = Math.max(1, ...caja.dias.map((d) => d.tipico));

    return `
      ${pageHeader({ title: 'Previsión', subtitle: 'Lo que va a pasar, con tus propios datos' })}
      ${section('Para hoy', panelAvisos)}
      ${section(
        `Qué comprar${compra.totalPedido ? ` · ${money(compra.totalPedido)}` : ''}`,
        compra.hayHistorial
          ? panelCompra
          : emptyState({
              icon: '📈',
              title: 'Todavía no hay historial suficiente',
              text: 'En cuanto lleves unos días vendiendo, aquí saldrá qué se te va a acabar y cuánto pedir.',
            })
      )}
      ${section(
        'Cómo va cada día de la semana',
        caja.hayHistorial
          ? `${
              caja.hoy.comparable
                ? `<p class="panel__text">
                     Hoy es <strong>${esc(caja.hoy.nombre)}</strong>. Llevas <strong>${esc(money(caja.hoy.llevaHoy))}</strong>
                     y un ${esc(caja.hoy.nombre)} normal son <strong>${esc(money(caja.hoy.tipico))}</strong>${
                       caja.hoy.desvio !== null
                         ? ` · <span class="${caja.hoy.desvio >= 0 ? 'texto-ok' : 'texto-danger'}">${caja.hoy.desvio >= 0 ? '+' : ''}${esc(caja.hoy.desvio)} %</span>`
                         : ''
                     }.
                   </p>`
                : `<p class="panel__text">Aún no hay suficientes ${esc(Analisis.enPlural(caja.hoy.nombre))} medidos para comparar el de hoy.</p>`
            }
            <div class="semana">
              ${caja.dias
                .map(
                  (d) => `
                <div class="semana__dia ${d.indice === new Date().getDay() ? 'es-hoy' : ''}">
                  <div class="semana__barra" style="height:${Math.round((d.tipico / maximo) * 100)}%"
                       title="${esc(d.muestras)} ${esc(Analisis.enPlural(d.nombre))} medidos"></div>
                  <span class="semana__importe">${d.tipico ? esc(money(d.tipico)) : '—'}</span>
                  <span class="semana__nombre">${esc(d.nombre.slice(0, 3))}</span>
                </div>`
                )
                .join('')}
            </div>
            <p class="field__hint">Es la mediana de ${esc(caja.diasMedidos)} días, no la media:
            una comunión un martes no puede convertirse en «lo normal un martes».</p>`
          : emptyState({
              icon: '📊',
              title: 'Faltan días medidos',
              text: 'Con una semana de ventas ya se puede empezar a comparar.',
            })
      )}`;
  }

  /**
   * La carta digital: el cliente la ve al escanear un código en la mesa.
   *
   * No la sirve SynkraOS. Se descarga como un archivo autocontenido —sin
   * tipografías de terceros, sin CDN, sin nada que dependa de un servidor
   * ajeno— y el negocio la sube donde quiera. El QR se genera después,
   * cuando ya se sabe dónde vive.
   */
  function renderCarta() {
    const negocio = Store.business;
    const productos = (bucket().productos || []).filter((p) => p.showInPos !== false);
    const url = negocio?.config?.cartaUrl || '';
    const conAlergenos = productos.some((p) => Store.alergenosDe(p).length > 0);

    return `
      ${pageHeader({
        title: 'Carta digital',
        subtitle: `${productos.length} platos en la carta actual`,
      })}
      ${section(
        '1 · Descarga la carta',
        `<p class="panel__text">
           Un único archivo con todos los platos, sus precios${conAlergenos ? ' y sus alérgenos' : ''}.
           Se actualiza sola cada vez que cambies algo en Inventario: solo hay que volver a descargarla y
           volver a subirla donde esté.
         </p>
         <div class="panel__actions">
           <button class="btn btn--primary" data-action="carta:descargar">⬇️ Descargar carta.html</button>
         </div>`
      )}
      ${section(
        '2 · Súbela a algún sitio',
        `<p class="panel__text">
           Es un archivo suelto, como cualquier página web: hace falta un sitio que lo sirva por
           internet. La forma más rápida y gratuita:
         </p>
         <ol style="margin:0 0 12px;padding-left:20px;line-height:1.9">
           <li>Entra en <a href="https://app.netlify.com/drop" target="_blank" rel="noopener">app.netlify.com/drop</a> desde un ordenador.</li>
           <li>Arrastra el archivo que acabas de descargar.</li>
           <li>Copia la dirección que te da y pégala aquí abajo.</li>
         </ol>
         <p class="panel__text panel__text--dim">
           También vale tu propia web, tu NAS si es accesible desde fuera, o cualquier sitio que
           sirva archivos. Lo único que hace falta es una dirección a la que apunte el QR.
         </p>`
      )}
      ${section(
        '3 · Genera el QR para la mesa',
        `<div class="field">
           <label class="field__label" for="f_carta_url">Dirección donde está la carta</label>
           <input class="field__control" type="url" id="f_carta_url" name="cartaUrl"
                  placeholder="https://tu-carta.netlify.app" value="${esc(url)}">
         </div>
         <div class="panel__actions">
           <button class="btn btn--primary" data-action="carta:guardar-y-qr">Guardar y generar cartel con QR</button>
           ${url ? `<button class="btn btn--ghost" data-action="carta:qr">🖨️ Volver a imprimir el cartel</button>` : ''}
         </div>
         ${!url ? `<p class="field__hint">El botón de imprimir aparece en cuanto se guarde una dirección.</p>` : ''}`
      )}`;
  }

  /**
   * Leer un albarán con la cámara.
   *
   * Existe porque la pantalla de Rentabilidad no vale nada si nadie mete los
   * costes, y nadie los mete a mano. Aquí se hace una foto y salen propuestos.
   *
   * Nada se guarda sin que alguien lo mire. No es desconfianza en el
   * reconocimiento: un coste mal leído se propaga al margen, a la lista de la
   * compra y a las decisiones del dueño, y para cuando se nota ya lleva
   * semanas mintiendo. Revisar seis líneas cuesta veinte segundos.
   */
  /**
   * Aviso y botón para dejar el lector funcionando sin cobertura.
   *
   * El motor son seis megas que no van en la instalación: un colegio que no
   * fotografía albaranes no tiene por qué descargarlos. Pero si el primer
   * albarán se fotografía sin línea, el lector no funciona — y funcionar sin
   * línea es justo lo que este módulo promete. Así que se avisa antes, con el
   * local todavía conectado, en vez de descubrirlo el día que hace falta.
   */
  function bloqueSinConexion(a) {
    if (a.sinConexion === true) {
      return section(
        'Sin conexión',
        `<p class="panel__text">✅ El lector está guardado en esta tablet.
        Funciona aunque se caiga la línea.</p>`
      );
    }

    if (a.descargando) {
      return section(
        'Preparando para trabajar sin conexión',
        `<div class="gauge"><div class="gauge__fill" style="width:${Math.round((a.descarga || 0) * 100)}%"></div></div>
         <p class="field__hint">Descargando el lector…</p>`
      );
    }

    return section(
      'Sin conexión',
      `<p class="panel__text">El lector todavía no está guardado en esta tablet. Si haces la primera
      foto sin cobertura, no podrá leerla.</p>
      <p class="panel__text">Descárgalo ahora, mientras hay línea, y ya no hará falta nunca más.
      Son unos 6 MB y se guarda para siempre.</p>
      <button class="btn btn--ghost" data-action="albaran:sin-conexion">Dejarlo listo sin conexión</button>`
    );
  }

  function renderAlbaran() {
    const a = ui.albaran;

    const cabecera = pageHeader({
      title: 'Leer albarán',
      subtitle: 'Una foto del albarán y los costes se rellenan solos',
    });

    if (a.estado === 'trabajando') {
      return `
        ${cabecera}
        ${section(
          'Leyendo…',
          `<p class="panel__text">${esc(a.fase || 'preparando')}…</p>
           <div class="gauge"><div class="gauge__fill" style="width:${Math.round((a.progreso || 0) * 100)}%"></div></div>
           <p class="field__hint">Todo esto ocurre dentro de esta tablet: la foto no sale de aquí
           y funciona igual sin conexión. En un aparato modesto tarda entre cinco y quince segundos.</p>`
        )}`;
    }

    if (a.estado !== 'revisando') {
      return `
        ${cabecera}
        ${emptyState({
          icon: '📸',
          title: 'Haz una foto del albarán',
          text: 'Ponlo sobre una superficie lisa, con luz y de frente. Se leerán los productos, las unidades y los precios de compra.',
          action: { label: 'Hacer foto', action: 'albaran:foto' },
        })}
        ${section(
          'Cómo funciona',
          `<p class="panel__text">El reconocimiento va dentro de la aplicación. No se manda nada a internet,
          no hay que contratar nada y no cuesta nada por foto — ni ahora ni dentro de diez años.</p>
          <p class="panel__text">Los precios de compra de tus proveedores son tu margen.
          No salen de este aparato.</p>`
        )}
        ${bloqueSinConexion(a)}`;
    }

    const lineas = a.resultado.lineas || [];
    const marcadas = lineas.filter((l, i) => a.marcadas.has(i) && l.productoId).length;

    const filas = lineas
      .map((l, i) => {
        const marcada = a.marcadas.has(i);
        const cambia = l.costeActual !== null && Math.abs(l.costeActual - l.precio) > 0.005;
        return `
        <div class="alb__fila ${l.fiable ? '' : 'no-cuadra'} ${marcada ? 'is-marcada' : ''}">
          <button class="alb__check" data-action="albaran:marcar" data-id="${i}"
                  aria-pressed="${marcada}" aria-label="Incluir esta línea">${marcada ? '✓' : ''}</button>
          <div class="alb__leido">
            <strong>${esc(l.nombre)}</strong>
            <span>${esc(l.unidades)} × ${esc(money(l.precio))} = ${esc(money(l.importe))}${l.codigo ? ` · ${esc(l.codigo)}` : ''}</span>
            ${l.corregido ? '<em class="alb__aviso">coma decimal repuesta al cuadrar las cuentas</em>' : ''}
            ${!l.fiable ? '<em class="alb__aviso alb__aviso--mal">las cuentas no cuadran, revísala</em>' : ''}
          </div>
          <div class="alb__destino">
            <button class="btn btn--ghost btn--sm" data-action="albaran:asignar" data-id="${i}">
              ${l.productoId ? esc(l.productoNombre) : '⚠️ Elegir producto'}
            </button>
            ${
              l.productoId
                ? `<span class="alb__coste">${
                    cambia
                      ? `${esc(money(l.costeActual))} → <b>${esc(money(l.precio))}</b>`
                      : `sin cambio (${esc(money(l.precio))})`
                  }</span>`
                : '<span class="alb__coste">sin asignar</span>'
            }
          </div>
        </div>`;
      })
      .join('');

    const r = a.resultado;
    return `
      ${cabecera}
      ${statGrid([
        { icon: '🏭', label: 'Proveedor', value: r.proveedor ? r.proveedor.slice(0, 22) : '—' },
        { icon: '📅', label: 'Fecha', value: r.fecha || '—' },
        { icon: '📋', label: 'Líneas leídas', value: String(lineas.length) },
        { icon: '✅', label: 'Se aplicarán', value: String(marcadas), tone: marcadas ? 'ok' : 'muted' },
      ])}
      ${section(
        'Revisa antes de guardar',
        `<div class="alb">${filas || '<p class="panel__text">No se ha reconocido ninguna línea de producto.</p>'}</div>
         <div class="panel__actions">
           <button class="btn btn--primary" data-action="albaran:aplicar" ${marcadas ? '' : 'disabled'}>
             💾 Actualizar ${esc(marcadas)} coste${marcadas === 1 ? '' : 's'}
           </button>
           <button class="btn btn--ghost" data-action="albaran:foto">📸 Otra foto</button>
           <button class="btn btn--ghost" data-action="albaran:descartar">Descartar</button>
         </div>`
      )}
      ${section(
        'Texto reconocido',
        `<pre class="alb__texto">${esc(r.texto || '')}</pre>
         <p class="field__hint">Si algo se ha leído mal, aquí se ve por qué.
         El ángulo detectado fue ${esc((r.angulo || 0).toFixed(1))}°.</p>`
      )}`;
  }

  /* --- Equipo ------------------------------------------------------------- */

  function renderEquipo() {
    const query = S.normalize(ui.search.equipo);
    const today = S.today();
    let equipo = Store.staff();
    if (query) equipo = equipo.filter((u) => S.normalize(u.name).includes(query) || S.normalize(u.position).includes(query));

    const fichajes = bucket().fichajes.filter((f) => f.fecha === today);
    const activos = Store.staff().filter((u) => u.status === 'activo');

    return `
      ${pageHeader({
        title: 'Equipo',
        subtitle: `${activos.length} activos de ${Store.staff().length}`,
        actions: [{ label: 'Añadir persona', action: 'equipo:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '👥', label: 'Personas', value: String(Store.staff().length) },
        { icon: '🟢', label: 'Fichadas ahora', value: String(fichajes.filter((f) => !f.horaSalida).length) },
        { icon: '⏱️', label: 'Horas hoy', value: formatDuration(fichajes.reduce((sum, f) => sum + minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime()), 0)) },
      ])}
      <label class="search">
        <span class="search__icon" aria-hidden="true">🔍</span>
        <input type="search" class="search__input" placeholder="Buscar por nombre o puesto…"
               value="${esc(ui.search.equipo)}" data-input="equipo:search" aria-label="Buscar en el equipo">
      </label>
      ${listOf(
        equipo,
        (user) => {
          const fichaje = fichajes.find((f) => f.userId === user.id && !f.horaSalida);
          const minutos = workedMinutesToday(user.id);
          return listRow({
            title: `${user.name}${user.id === Store.user.id ? ' (tú)' : ''}`,
            sub: `${user.position || 'Sin puesto'} · ${user.role === 'admin' ? 'Administrador' : 'Empleado'}`,
            meta: `${user.email}${user.phone ? ' · ' + user.phone : ''} · ${minutos ? formatDuration(minutos) + ' hoy' : 'Sin fichar hoy'}`,
            badge: fichaje
              ? '<span class="badge badge--ok">Fichado</span>'
              : `<span class="badge badge--${user.status === 'activo' ? 'muted' : 'danger'}">${user.status === 'activo' ? 'Activo' : 'Inactivo'}</span>`,
            actions: [
              { icon: '✏️', label: 'Editar', action: 'equipo:edit', id: user.id },
              user.id !== Store.user.id && { icon: '🗑️', label: 'Eliminar', action: 'equipo:delete', id: user.id, tone: 'danger' },
            ],
          });
        },
        { icon: '👥', title: 'Sin resultados', text: 'Añade a las personas de tu equipo para gestionar fichajes y nóminas.', action: { label: 'Añadir persona', action: 'equipo:new' } }
      )}`;
  }

  /* --- Turnos ------------------------------------------------------------- */

  function renderTurnos() {
    const turnos = [...bucket().turnos].sort((a, b) => String(a.dia).localeCompare(b.dia) || String(a.horaInicio).localeCompare(b.horaInicio));

    /*
       La semana empieza el lunes A MEDIANOCHE, no a la hora que sea ahora.

       Con `new Date()` sin más, el corte quedaba en «lunes a las 15:30», y los
       turnos se leen con `S.parseDate`, que devuelve medianoche. Así que el
       turno del lunes nunca entraba: lunes 00:00 no es mayor que lunes 15:30.
       Los lunes desaparecían de «Turnos esta semana» y de las horas
       planificadas, toda la semana y en todos los negocios.
    */
    const start = S.parseDate(S.today());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // lunes
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);

    const semana = turnos.filter((t) => {
      const date = S.parseDate(t.dia);
      return date && date >= start && date <= end;
    });
    const horasSemana = semana.reduce((sum, t) => sum + minutesBetween(t.horaInicio, t.horaFin), 0);

    return `
      ${pageHeader({
        title: 'Turnos',
        subtitle: 'Planificación del equipo',
        actions: [{ label: 'Nuevo turno', action: 'turnos:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '🗓️', label: 'Turnos esta semana', value: String(semana.length) },
        { icon: '⏱️', label: 'Horas planificadas', value: formatDuration(horasSemana) },
        { icon: '👥', label: 'Personas asignadas', value: String(new Set(semana.map((t) => t.userId)).size) },
      ])}
      ${listOf(
        turnos,
        (t) =>
          listRow({
            title: staffName(t.userId),
            sub: `${formatDate(t.dia, { weekday: 'long', day: 'numeric', month: 'short' })} · ${t.horaInicio} – ${t.horaFin}`,
            meta: `${formatDuration(minutesBetween(t.horaInicio, t.horaFin))}${t.notas ? ' · ' + t.notas : ''}`,
            actions: [
              { icon: '✏️', label: 'Editar', action: 'turnos:edit', id: t.id },
              { icon: '🗑️', label: 'Eliminar', action: 'turnos:delete', id: t.id, tone: 'danger' },
            ],
          }),
        { icon: '🗓️', title: 'Sin turnos planificados', text: 'Crea el primer turno para organizar la semana.', action: { label: 'Nuevo turno', action: 'turnos:new' } }
      )}`;
  }

  /* --- Contratos ---------------------------------------------------------- */

  function renderContratos() {
    const contratos = bucket().contratos;
    const hoy = new Date();
    const porRenovar = contratos.filter((c) => {
      if (!c.fechaFin || c.estado !== 'activo') return false;
      const dias = Math.ceil((S.parseDate(c.fechaFin) - hoy) / 86400000);
      return dias > 0 && dias <= 30;
    });

    return `
      ${pageHeader({
        title: 'Contratos',
        subtitle: 'Documentación laboral del equipo',
        actions: [{ label: 'Nuevo contrato', action: 'contratos:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '📄', label: 'Total', value: String(contratos.length) },
        { icon: '✅', label: 'Activos', value: String(contratos.filter((c) => c.estado === 'activo').length), tone: 'ok' },
        { icon: '⏳', label: 'Vencen en 30 días', value: String(porRenovar.length), tone: porRenovar.length ? 'warn' : undefined },
      ])}
      ${listOf(
        contratos,
        (c) =>
          listRow({
            title: staffName(c.userId),
            sub: `${S.capitalize(c.tipo)} · ${c.horas} h/semana · ${money(c.salario)}/mes`,
            meta: `Desde ${formatDate(c.fechaInicio)}${c.fechaFin ? ` hasta ${formatDate(c.fechaFin)}` : ' · indefinido'}${c.archivo ? ' · ' + c.archivo : ''}`,
            badge: stateBadge(c.estado),
            actions: [
              c.archivoDatos && { icon: '📎', label: 'Abrir documento', action: 'doc:open', id: c.id },
              c.estado === 'activo' && { icon: '⏹️', label: 'Finalizar contrato', action: 'contratos:end', id: c.id },
              { icon: '🗑️', label: 'Eliminar', action: 'contratos:delete', id: c.id, tone: 'danger' },
            ],
          }),
        { icon: '📄', title: 'Sin contratos registrados', text: 'Registra los contratos para que el equipo los vea en sus documentos.', action: { label: 'Nuevo contrato', action: 'contratos:new' } }
      )}`;
  }

  /* --- Mesas -------------------------------------------------------------- */

  /**
   * La cuenta de una mesa: lo pedido, lo cobrado y lo que falta.
   *
   * Antes esta pantalla no existía. Una comanda se marcaba «servida», la mesa
   * se liberaba y el dinero no se apuntaba en ningún sitio: el cierre del día
   * de un restaurante que trabajara por mesas salía a cero. Servir y cobrar
   * son dos cosas distintas y aquí se ven las dos.
   */
  function cuentaDeMesa(mesa) {
    const cuenta = Store.cuentaMesa(mesa.id);
    if (!cuenta.cuentaId || !cuenta.lineas.length) return '';

    const lineas = cuenta.lineas
      .map(
        (l) => `
      <div class="cuenta__linea ${l.libres === 0 ? 'is-pagada' : ''}">
        <span class="cuenta__cant">${esc(l.cantidad)}×</span>
        <span class="cuenta__nombre">
          ${esc(l.nombre)}
          ${l.nota ? `<em class="cuenta__nota">${esc(l.nota)}</em>` : ''}
          ${l.pagadas ? `<em class="cuenta__pagadas">${esc(l.pagadas)} ya pagada${l.pagadas === 1 ? '' : 's'}</em>` : ''}
        </span>
        <span class="cuenta__importe">${esc(money(l.precio * l.cantidad))}</span>
      </div>`
      )
      .join('');

    const parcial = cuenta.pagado > 0;
    return `
      <div class="cuenta">
        <div class="cuenta__lineas">${lineas}</div>
        <div class="cuenta__totales">
          <div class="cuenta__fila"><span>Total</span><strong>${esc(money(cuenta.total))}</strong></div>
          ${parcial ? `<div class="cuenta__fila cuenta__fila--ok"><span>Cobrado</span><strong>${esc(money(cuenta.pagado))}</strong></div>` : ''}
          <div class="cuenta__fila cuenta__fila--grande"><span>Pendiente</span><strong>${esc(money(cuenta.pendiente))}</strong></div>
        </div>
        <div class="cuenta__acciones">
          <button class="btn btn--success" data-action="mesas:cobrar" data-id="${esc(mesa.id)}">💶 Cobrar ${esc(money(cuenta.pendiente))}</button>
          <button class="btn btn--ghost" data-action="mesas:dividir-iguales" data-id="${esc(mesa.id)}">👥 Dividir a partes iguales</button>
          <button class="btn btn--ghost" data-action="mesas:dividir-productos" data-id="${esc(mesa.id)}">🍽️ Dividir por productos</button>
          <button class="btn btn--ghost" data-action="mesas:imprimir" data-id="${esc(mesa.id)}">🖨️ Imprimir cuenta</button>
        </div>
      </div>`;
  }

  /**
   * Dónde se pinta cada mesa en el plano.
   *
   * Una mesa que nunca se ha movido no tiene coordenadas: se le calcula una
   * posición en rejilla a partir de su sitio en la lista. No se guarda hasta
   * que alguien la arrastra, así el plano de un local recién dado de alta ya
   * se ve ordenado sin obligar a colocarlo antes de poder trabajar.
   */
  const sitioMesa = (mesa, indice) => ({
    x: Number.isFinite(Number(mesa.x)) ? Number(mesa.x) : 10 + (indice % 4) * 24,
    y: Number.isFinite(Number(mesa.y)) ? Number(mesa.y) : 12 + Math.floor(indice / 4) * 26,
  });

  const ZONAS = { interior: 'Interior', terraza: 'Terraza', barra: 'Barra', privado: 'Reservado' };

  /**
   * El plano de la sala.
   *
   * Una rejilla de botones no es un plano: para saber si la mesa 7 es la del
   * fondo a la derecha hay que conocerse el local de memoria, y el camarero
   * nuevo de un sábado no se lo conoce. Aquí cada mesa está donde está de
   * verdad, y de un vistazo se ve qué mesa lleva más tiempo sentada y cuánto
   * debe — que es lo que se mira al entrar en la sala.
   */
  function planoSala(mesas, zona) {
    const visibles = mesas
      .map((mesa, indice) => ({ mesa, ...sitioMesa(mesa, indice) }))
      .filter(({ mesa }) => zona === 'todas' || (mesa.zona || 'interior') === zona);

    if (!visibles.length) {
      return emptyState({ icon: '🗺️', title: 'No hay mesas en esta zona', text: 'Cambia de zona o añade una mesa aquí.' });
    }

    // Desde la marca de tiempo, no desde la hora escrita: `abiertaAt` va en
    // UTC y `nowTime()` en hora local, y restarlas daba dos horas de más en
    // España — una mesa recién sentada aparecía marcada como demorada.
    const sentadaMinutos = (mesa) =>
      mesa.abiertaAt ? Math.max(0, Math.floor((Date.now() - new Date(mesa.abiertaAt).getTime()) / 60000)) : 0;

    return `
      <div class="plano ${ui.salaEditando ? 'is-editando' : ''}" data-plano>
        ${
          ui.salaEditando
            ? '<p class="plano__ayuda">Arrastra las mesas para colocarlas como están en tu local.</p>'
            : ''
        }
        ${visibles
          .map(({ mesa, x, y }) => {
            const cuenta = mesa.cuentaId ? Store.cuentaMesa(mesa.id) : null;
            const minutos = sentadaMinutos(mesa);
            // Una mesa que lleva más de hora y media sentada casi siempre está
            // esperando la cuenta, no comiendo.
            const demora = minutos >= 90 ? 'tarde' : minutos >= 60 ? 'rato' : '';
            return `
          <button class="plano__mesa plano__mesa--${esc(mesa.estado)} plano__mesa--${esc(mesa.forma || 'cuadrada')}
                         ${demora ? `plano__mesa--${demora}` : ''} ${mesa.id === ui.selectedMesa ? 'is-selected' : ''}"
                  style="left:${x}%; top:${y}%"
                  data-action="mesas:select" data-id="${esc(mesa.id)}" data-mesa
                  aria-label="Mesa ${esc(mesa.numero)}, ${esc(mesa.capacidad)} comensales, ${esc(mesa.estado)}">
            <span class="plano__num">${esc(mesa.numero)}</span>
            <span class="plano__pax">${esc(mesa.capacidad)}p</span>
            ${cuenta && cuenta.pendiente > 0 ? `<span class="plano__importe">${esc(money(cuenta.pendiente))}</span>` : ''}
            ${minutos > 0 && mesa.estado === 'ocupada' ? `<span class="plano__tiempo">${esc(minutos)}′</span>` : ''}
          </button>`;
          })
          .join('')}
      </div>`;
  }

  function renderMesas() {
    const data = bucket();
    const mesas = data.mesas;
    const selected = mesas.find((m) => m.id === ui.selectedMesa) || null;
    const pedidosAbiertos = data.pedidos.filter((p) => p.estado !== 'servido');
    const zona = ui.filters.salaZona || 'todas';

    // Lo que un encargado quiere saber al entrar: cuánto hay sin cobrar en la
    // sala ahora mismo.
    const enSala = mesas.reduce((suma, m) => suma + (m.cuentaId ? Store.cuentaMesa(m.id).pendiente : 0), 0);
    const zonasUsadas = [...new Set(mesas.map((m) => m.zona || 'interior'))];

    return `
      ${pageHeader({
        title: 'Sala',
        subtitle: `${mesas.filter((m) => m.estado === 'libre').length} libres de ${mesas.length}${enSala > 0 ? ` · ${money(enSala)} sin cobrar` : ''}`,
        actions: [
          { label: ui.salaEditando ? 'Terminar de colocar' : 'Colocar mesas', action: 'sala:editar', icon: ui.salaEditando ? '✓' : '✥', variant: ui.salaEditando ? 'btn--primary' : 'btn--ghost' },
          { label: ui.salaVista === 'lista' ? 'Ver plano' : 'Ver lista', action: 'sala:vista', icon: ui.salaVista === 'lista' ? '🗺️' : '☰', variant: 'btn--ghost' },
          { label: 'Añadir mesa', action: 'mesas:new', icon: '＋' },
        ],
      })}
      <div class="legend">
        <span class="legend__item"><i class="dot dot--ok"></i>Libre</span>
        <span class="legend__item"><i class="dot dot--danger"></i>Ocupada</span>
        <span class="legend__item"><i class="dot dot--warn"></i>Reservada</span>
      </div>
      ${
        zonasUsadas.length > 1
          ? `<div class="toolbar">${filterBar('salaZona', [
              { value: 'todas', label: 'Toda la sala' },
              ...zonasUsadas.map((z) => ({ value: z, label: ZONAS[z] || z })),
            ], zona)}</div>`
          : ''
      }
      ${
        !mesas.length
          ? emptyState({ icon: '🍽️', title: 'Sin mesas configuradas', text: 'Añade las mesas de tu sala.', action: { label: 'Añadir mesa', action: 'mesas:new' } })
          : `<div class="sala ${selected ? 'tiene-seleccion' : ''}">
              <div class="sala__mapa">
                ${
                  ui.salaVista === 'lista'
                    ? `<div class="tables">
                        ${mesas
                          .filter((m) => zona === 'todas' || (m.zona || 'interior') === zona)
                          .map(
                            (m) => `
                          <button class="table table--${esc(m.estado)} ${m.id === ui.selectedMesa ? 'is-selected' : ''}"
                                  data-action="mesas:select" data-id="${esc(m.id)}">
                            <span class="table__number">${esc(m.numero)}</span>
                            <span class="table__seats">${esc(m.capacidad)} pax</span>
                          </button>`
                          )
                          .join('')}
                      </div>`
                    : planoSala(mesas, zona)
                }
              </div>
              ${
                // La cuenta va AL LADO del plano, no debajo. Debajo quedaba
                // fuera de pantalla: tocabas una mesa, no pasaba nada visible y
                // había que bajar seiscientos píxeles para cobrar.
                selected
                  ? `<aside class="sala__detalle">
                      <div class="panel">
                        <div class="panel__head">
                          <h3 class="panel__title">Mesa ${esc(selected.numero)}</h3>
                          <button class="btn btn--ghost btn--sm" data-action="mesas:select" data-id="${esc(selected.id)}"
                                  aria-label="Cerrar el detalle de la mesa">✕</button>
                        </div>
                        <p class="panel__text">${esc(selected.capacidad)} personas · ${esc(selected.estado)}${selected.zona ? ` · ${esc(ZONAS[selected.zona] || selected.zona)}` : ''}</p>
                        ${cuentaDeMesa(selected)}
                        <div class="panel__actions">
                          <button class="btn btn--primary" data-action="mesas:order" data-id="${esc(selected.id)}">📝 Tomar comanda</button>
                          <button class="btn btn--ghost" data-action="mesas:state" data-id="${esc(selected.id)}" data-state="reservada">🕒 Reservada</button>
                          <button class="btn btn--ghost" data-action="mesas:state" data-id="${esc(selected.id)}" data-state="libre">✅ Liberar</button>
                          <button class="btn btn--danger" data-action="mesas:delete" data-id="${esc(selected.id)}">🗑️ Eliminar</button>
                        </div>
                      </div>
                    </aside>`
                  : ''
              }
            </div>`
      }
      ${
        pedidosAbiertos.length
          ? section(
              'Comandas en curso',
              listOf(
                pedidosAbiertos,
                (p) =>
                  listRow({
                    title: `Mesa ${p.mesaNumero}`,
                    sub: p.items.map((i) => `${i.cantidad}× ${i.nombre}${i.nota ? ` (${i.nota})` : ''}`).join(', '),
                    meta: `${p.hora} · ${money(p.total)}${p.notas ? ' · ' + p.notas : ''}`,
                    badge: stateBadge(p.estado),
                    actions: [{ icon: '✅', label: 'Marcar servido', action: 'mesas:served', id: p.id, tone: 'ok' }],
                  }),
                { icon: '🍳', title: 'Sin comandas abiertas' }
              )
            )
          : ''
      }`;
  }

  /* --- Delivery ----------------------------------------------------------- */

  function renderDelivery() {
    const filter = ui.filters.delivery;
    const all = bucket().deliveryOrders;
    const orders = filter === 'all' ? all : all.filter((o) => o.estado === filter);

    return `
      ${pageHeader({
        title: 'Delivery',
        subtitle: `${all.filter((o) => o.estado !== 'entregado').length} pedidos en curso`,
        actions: [{ label: 'Nuevo pedido', action: 'delivery:new', icon: '＋' }],
      })}
      ${filterBar('delivery', [
        { value: 'all', label: 'Todos' },
        { value: 'pendiente', label: 'Pendientes' },
        { value: 'en_reparto', label: 'En reparto' },
        { value: 'entregado', label: 'Entregados' },
      ], filter)}
      ${listOf(
        orders,
        (o) =>
          listRow({
            title: o.cliente,
            sub: o.direccion,
            meta: `${o.telefono} · ${o.items.length} artículos${o.notas ? ' · ' + o.notas : ''}`,
            trailing: `<strong class="row__amount">${esc(money(o.total))}</strong>`,
            badge: stateBadge(o.estado),
            actions: [
              o.estado === 'pendiente' && { icon: '🚴', label: 'Enviar a reparto', action: 'delivery:advance', id: o.id },
              o.estado === 'en_reparto' && { icon: '✅', label: 'Marcar entregado', action: 'delivery:advance', id: o.id, tone: 'ok' },
              o.telefono && { icon: '📲', label: 'Avisar por WhatsApp', action: 'delivery:whatsapp', id: o.id },
              // Uno ya entregado tiene una venta hecha: no se borra desde
              // aquí, se anula desde Ventas si hace falta. Ni se ofrece el
              // botón, para no invitar a intentarlo.
              o.estado !== 'entregado' && { icon: '🗑️', label: 'Eliminar', action: 'delivery:delete', id: o.id, tone: 'danger' },
            ],
          }),
        { icon: '🚴', title: 'Sin pedidos', text: 'Los pedidos a domicilio aparecerán aquí.', action: { label: 'Nuevo pedido', action: 'delivery:new' } }
      )}`;
  }

  /* --- Soporte ------------------------------------------------------------ */


  /** Nombre legible de una sección de datos, para el permiso. */
  const SECCION_LABEL = {
    agenda: 'Agenda, citas y servicios',
    ventas: 'Ventas',
    inventario: 'Inventario',
    cocina: 'Sala, cocina y delivery',
    taller: 'Vehículos y órdenes de taller',
    colegio: 'Alumnos, asistencia, notas y recibos',
    equipo: 'Equipo, fichajes y nóminas',
    clientes: 'Fichas de cliente',
    mensajes: 'Conversaciones',
  };

  /**
   * Petición de acceso dentro del chat.
   *
   * Sustituye al papel firmado: Synkra pide permiso por el mismo sitio por el
   * que el cliente ya escribe cuando tiene un problema, y el dueño autoriza
   * con su firma desde la propia aplicación. Queda con fecha, sección y
   * referencia, que es lo que hay que escribir para abrir la copia.
   */
  function permisoBubble(m) {
    const p = m.permiso;
    const firmado = p.estado === 'firmado';
    const rechazado = p.estado === 'rechazado';
    const soyAdmin = Store.isBusinessAdmin();

    return `
      <article class="permiso ${firmado ? 'is-ok' : rechazado ? 'is-no' : ''}">
        <header class="permiso__head">
          <span class="permiso__icon" aria-hidden="true">${firmado ? '✅' : rechazado ? '🚫' : '🔓'}</span>
          <div>
            <h4 class="permiso__title">Permiso para revisar tus datos</h4>
            <p class="permiso__ref">${esc(p.referencia)}</p>
          </div>
        </header>

        <dl class="permiso__datos">
          <div><dt>Qué quiere revisar</dt><dd>${esc(SECCION_LABEL[p.seccion] || p.seccion || 'Sin concretar')}</dd></div>
          <div><dt>Para qué</dt><dd>${esc(p.motivo || '—')}</dd></div>
          <div><dt>Válido hasta</dt><dd>${esc(formatDate(String(p.hasta).slice(0, 10)))}</dd></div>
        </dl>

        <p class="permiso__nota">
          Synkra solo abrirá esa parte. El resto de tus datos sigue cifrado y sin abrir, y
          cada apertura queda registrada.
        </p>

        ${
          firmado
            ? `<p class="permiso__estado">Autorizado por ${esc(p.firmadoPor)} el ${esc(formatDate(String(p.firmadoEl).slice(0, 10)))}${
                p.firma ? `</p>${S.signatureSvg(p.firma, 42)}` : '</p>'
              }`
            : rechazado
            ? `<p class="permiso__estado">Denegado el ${esc(formatDate(String(p.firmadoEl).slice(0, 10)))}. Synkra no ha accedido a nada.</p>`
            : soyAdmin
            ? `<div class="permiso__acciones">
                 <button class="btn btn--primary btn--sm" data-action="permiso:firmar" data-id="${esc(m.id)}">✍️ Autorizar y firmar</button>
                 <button class="btn btn--ghost btn--sm" data-action="permiso:rechazar" data-id="${esc(m.id)}">No autorizo</button>
               </div>`
            : `<p class="permiso__estado">Pendiente de que lo autorice la dirección.</p>`
        }
        <span class="bubble__time">${esc(m.fromUserName)} · ${esc(m.hora)}</span>
      </article>`;
  }

  function renderSoporte() {
    const mensajes = bucket().chatMessages;
    return `
      ${pageHeader({
        title: 'Soporte Synkra',
        subtitle: 'Escríbenos y te respondemos en menos de 24 h',
        actions: mensajes.filter((m) => m.fromUserId === 'synkra' && !m.leido).length
          ? [{ label: 'Marcar como leídos', action: 'chat:read', variant: 'btn--ghost', icon: '✓' }]
          : [],
      })}
      <div class="chat">
        <div class="chat__log" id="chat-log">
          ${
            mensajes.length
              ? mensajes
                  .map(
                    (m) => `
              ${m.permiso ? permisoBubble(m) : `
              <div class="bubble bubble--${m.fromUserId === 'synkra' ? 'in' : 'out'}">
                ${m.image ? `<img class="bubble__image" src="${esc(m.image)}" alt="Imagen adjunta">` : ''}
                <p class="bubble__text">${esc(m.contenido)}</p>
                <span class="bubble__time">${esc(m.fromUserName)} · ${esc(m.hora)}</span>
              </div>`}`
                  )
                  .join('')
              : emptyState({ icon: '💬', title: 'Sin mensajes todavía', text: 'Cuéntanos qué necesitas.' })
          }
        </div>
        <form class="chat__composer" id="chat-form">
          <textarea id="chat-message" rows="2" placeholder="Escribe tu mensaje…" required aria-label="Mensaje"></textarea>
          <div class="chat__tools">
            <button type="button" class="btn btn--ghost" data-action="chat:attach">📎 Adjuntar</button>
            <span class="chat__attachment" id="chat-attachment"></span>
            <button type="submit" class="btn btn--primary">Enviar</button>
          </div>
        </form>
      </div>`;
  }

  /* --- Mi espacio (empleado) ---------------------------------------------- */

  function renderMiEspacio() {
    const user = Store.user;
    const data = bucket();
    const fichaje = openFichaje();
    const descanso = openDescanso();
    const minutos = workedMinutesToday();
    const today = S.today();

    const tareas = data.tareas.filter((t) => t.userId === user.id && t.estado === 'pendiente');
    const turnos = data.turnos
      .filter((t) => t.userId === user.id && t.dia >= today)
      .sort((a, b) => String(a.dia).localeCompare(b.dia))
      .slice(0, 3);

    return `
      ${pageHeader({ title: `Hola, ${user.name.split(' ')[0]}`, subtitle: S.capitalize(S.formatDateLong(today)) })}
      ${statGrid([
        {
          icon: fichaje ? '🟢' : '⚪',
          label: 'Estado',
          value: descanso ? 'En descanso' : fichaje ? 'Fichado' : 'Sin fichar',
          sub: fichaje ? `Desde las ${fichaje.horaEntrada}` : 'Aún no has entrado',
          tone: descanso ? 'warn' : fichaje ? 'ok' : undefined,
        },
        { icon: '⏱️', label: 'Trabajado hoy', value: formatDuration(minutos), sub: 'Descansos descontados' },
        { icon: '✅', label: 'Tareas pendientes', value: String(tareas.length) },
        { icon: '💳', label: 'Salario base', value: money(user.salary), sub: 'Mensual bruto' },
      ])}

      <div class="clock-card">
        <p class="clock-card__time" id="live-clock">${esc(new Date().toLocaleTimeString('es-ES'))}</p>
        <p class="clock-card__date">${esc(S.capitalize(S.formatDateLong(today)))}</p>
        <div class="clock-card__actions">
          ${
            fichaje
              ? `${
                  descanso
                    ? `<button class="btn btn--success btn--lg" data-action="fichaje:resume">▶️ Terminar descanso</button>`
                    : `<button class="btn btn--ghost btn--lg" data-action="fichaje:break">☕ Iniciar descanso</button>`
                }
                 <button class="btn btn--danger btn--lg" data-action="fichaje:out">🔴 Fichar salida</button>`
              : `<button class="btn btn--success btn--lg" data-action="fichaje:in">🟢 Fichar entrada</button>`
          }
        </div>
      </div>

      <div class="grid-2">
        ${section(
          'Mis tareas pendientes',
          listOf(
            tareas.slice(0, 5),
            (t) =>
              listRow({
                title: t.titulo,
                sub: t.descripcion || '',
                meta: `Prioridad ${t.prioridad}`,
                actions: [{ icon: '✓', label: 'Completar', action: 'tareas:complete', id: t.id, tone: 'ok' }],
              }),
            { icon: '🎉', title: 'Nada pendiente', text: 'No tienes tareas abiertas.' }
          ),
          `<button class="link-btn" data-action="nav:tareas">Ver todas</button>`
        )}
        ${section(
          'Próximos turnos',
          listOf(
            turnos,
            (t) =>
              listRow({
                title: formatDate(t.dia, { weekday: 'long', day: 'numeric', month: 'long' }),
                sub: `${t.horaInicio} – ${t.horaFin}`,
                meta: t.notas || formatDuration(minutesBetween(t.horaInicio, t.horaFin)),
              }),
            { icon: '🗓️', title: 'Sin turnos asignados', text: 'Tu responsable aún no ha planificado turnos.' }
          )
        )}
      </div>`;
  }

  /* --- Fichaje (empleado) -------------------------------------------------- */

  /* ------------------------------------------- CALENDARIO DE FICHAJES --- */

  /*
     El mes de trabajo de una persona, día a día.

     Hasta ahora los fichajes solo se veían del día de hoy. Eso vale para
     fichar, pero no para lo que de verdad se pregunta luego: cuánto trabajé el
     mes pasado, qué día entré tarde, qué pasó el martes que falta media hora.
     Y sobre todo, para lo que hay que poder enseñar si alguien lo reclama: la
     firma con la que se cerró cada jornada.

     El empleado ve el suyo. Quien manda puede elegir a cualquiera del equipo,
     porque es quien tiene que responder por las horas ante una inspección.
  */

  const DIAS_SEMANA = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

  /*
     Minutos trabajados en un fichaje.

     Una jornada abierta HOY cuenta hasta ahora: es alguien que está trabajando
     en este momento y quiere ver lo que lleva.

     Una jornada abierta de un día PASADO no cuenta nada. Es alguien que fichó
     entrada y se fue sin fichar salida, y contar las horas hasta «ahora»
     daría disparates —una entrada olvidada el martes sumaría cuarenta horas al
     mes— que además no se pueden defender ante nadie: no se puede afirmar que
     alguien trabajó hasta una hora que nadie firmó. Se enseña marcada en
     ámbar para que se corrija, que es lo único honesto que se puede hacer.
  */
  function minutosDe(fichaje) {
    if (!fichaje?.horaEntrada) return 0;
    if (fichaje.horaSalida) return minutesBetween(fichaje.horaEntrada, fichaje.horaSalida);
    if (fichaje.fecha !== S.today()) return 0;
    return minutesBetween(fichaje.horaEntrada, S.nowTime());
  }

  /** Los fichajes de una persona en un mes, agrupados por día. */
  function mesDeFichajes(userId, anio, mes) {
    const porDia = new Map();
    for (const f of bucket().fichajes) {
      if (f.userId !== userId || !f.fecha) continue;
      const [a, m] = f.fecha.split('-').map(Number);
      if (a !== anio || m !== mes + 1) continue;
      if (!porDia.has(f.fecha)) porDia.set(f.fecha, []);
      porDia.get(f.fecha).push(f);
    }
    // Ordenados por hora de entrada: una jornada partida se lee en orden.
    for (const lista of porDia.values()) {
      lista.sort((a, b) => String(a.horaEntrada).localeCompare(b.horaEntrada));
    }
    return porDia;
  }

  function renderCalendarioFichajes() {
    const puedeElegir = Store.isBusinessAdmin();
    const equipo = Store.staff();
    const quienId = ui.fichajes.userId || Store.user.id;
    const quien = equipo.find((u) => u.id === quienId) || Store.user;

    const hoy = new Date();
    const anio = ui.fichajes.anio ?? hoy.getFullYear();
    const mes = ui.fichajes.mes ?? hoy.getMonth();

    const porDia = mesDeFichajes(quien.id, anio, mes);
    const diasDelMes = new Date(anio, mes + 1, 0).getDate();
    // getDay() da 0 para domingo; aquí la semana empieza en lunes.
    const primerHueco = (new Date(anio, mes, 1).getDay() + 6) % 7;

    let totalMinutos = 0;
    let diasTrabajados = 0;
    let sinCerrar = 0;
    for (const lista of porDia.values()) {
      diasTrabajados += 1;
      for (const f of lista) {
        totalMinutos += minutosDe(f);
        if (!f.horaSalida) sinCerrar += 1;
      }
    }

    const celdas = [];
    for (let i = 0; i < primerHueco; i += 1) celdas.push('<div class="cal__hueco"></div>');

    for (let dia = 1; dia <= diasDelMes; dia += 1) {
      const fecha = `${anio}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      const lista = porDia.get(fecha) || [];
      const minutos = lista.reduce((t, f) => t + minutosDe(f), 0);
      const abierto = lista.some((f) => !f.horaSalida);
      const esHoy = fecha === S.today();
      const finde = [5, 6].includes((new Date(anio, mes, dia).getDay() + 6) % 7);

      celdas.push(`
        <button class="cal__dia ${lista.length ? 'cal__dia--con' : ''} ${abierto ? 'cal__dia--abierto' : ''} ${esHoy ? 'cal__dia--hoy' : ''} ${finde ? 'cal__dia--finde' : ''}"
                ${lista.length ? `data-action="fichajes:dia" data-id="${fecha}"` : 'disabled'}
                ${lista.length ? `title="${esc(lista.map((f) => `${f.horaEntrada}–${f.horaSalida || 'sin cerrar'}`).join(' · '))}"` : ''}>
          <span class="cal__num">${dia}</span>
          ${lista.length ? `<span class="cal__horas">${esc(formatDuration(minutos))}</span>` : ''}
          ${lista.some((f) => f.firmaEntrada || f.firmaSalida) ? '<span class="cal__firma" aria-label="Con justificante">✍️</span>' : ''}
        </button>`);
    }

    const NOMBRE_MES = new Date(anio, mes, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

    return `
      ${pageHeader({
        title: 'Calendario de fichajes',
        subtitle: puedeElegir ? `${quien.name} · ${S.capitalize(NOMBRE_MES)}` : S.capitalize(NOMBRE_MES),
        actions: [{ label: 'Exportar el mes', action: 'fichajes:export', variant: 'btn--ghost', icon: '⬇️' }],
      })}

      ${statGrid([
        { icon: '⏱️', label: 'Trabajado este mes', value: formatDuration(totalMinutos), tone: 'ok' },
        { icon: '📆', label: 'Días con fichaje', value: String(diasTrabajados) },
        { icon: '📊', label: 'Media por día', value: diasTrabajados ? formatDuration(Math.round(totalMinutos / diasTrabajados)) : '—' },
        ...(sinCerrar
          ? [{
              icon: '⚠️',
              label: 'Jornadas sin cerrar',
              value: String(sinCerrar),
              sub: 'No cuentan horas',
              tone: 'warn',
            }]
          : []),
      ])}

      <div class="toolbar">
        <div class="cal__nav">
          <button class="btn btn--ghost" data-action="fichajes:mes" data-id="-1" aria-label="Mes anterior">‹</button>
          <strong class="cal__mes">${esc(S.capitalize(NOMBRE_MES))}</strong>
          <button class="btn btn--ghost" data-action="fichajes:mes" data-id="1" aria-label="Mes siguiente">›</button>
        </div>
        ${
          puedeElegir && equipo.length > 1
            ? `<label class="campo--linea">
                 <span>De</span>
                 <select data-change="fichajes:quien">
                   ${equipo.map((u) => `<option value="${esc(u.id)}" ${u.id === quien.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
                 </select>
               </label>`
            : ''
        }
      </div>

      ${section(
        'El mes',
        `<div class="cal">
           ${DIAS_SEMANA.map((d) => `<div class="cal__cabecera">${d}</div>`).join('')}
           ${celdas.join('')}
         </div>
         <p class="field__hint">
           Toca un día con fichaje para ver las horas exactas y el justificante firmado.
           La ✍️ marca los días que tienen firma guardada.
         </p>`
      )}

      ${diasTrabajados === 0
        ? emptyState({
            icon: '📆',
            title: 'Sin fichajes este mes',
            text: 'Los días aparecerán marcados en cuanto se fiche entrada y salida.',
          })
        : ''}`;
  }

  function renderFichaje() {
    const user = Store.user;
    const data = bucket();
    const today = S.today();
    const fichajesHoy = data.fichajes.filter((f) => f.userId === user.id && f.fecha === today);
    const descansosHoy = data.descansos.filter((d) => d.userId === user.id && d.fecha === today);
    const fichaje = openFichaje();
    const descanso = openDescanso();

    return `
      ${pageHeader({ title: 'Fichaje', subtitle: 'Control horario diario' })}
      <div class="clock-card">
        <p class="clock-card__time" id="live-clock">${esc(new Date().toLocaleTimeString('es-ES'))}</p>
        <p class="clock-card__date">${esc(S.capitalize(S.formatDateLong(today)))}</p>
        <div class="clock-card__actions">
          ${
            fichaje
              ? `${
                  descanso
                    ? `<button class="btn btn--success btn--lg" data-action="fichaje:resume">▶️ Terminar descanso</button>`
                    : `<button class="btn btn--ghost btn--lg" data-action="fichaje:break">☕ Iniciar descanso</button>`
                }
                 <button class="btn btn--danger btn--lg" data-action="fichaje:out">🔴 Fichar salida</button>`
              : `<button class="btn btn--success btn--lg" data-action="fichaje:in">🟢 Fichar entrada</button>`
          }
        </div>
        <p class="clock-card__hint">${esc(fichaje ? `Entrada registrada a las ${fichaje.horaEntrada} · ${formatDuration(workedMinutesToday())} trabajados` : 'Pulsa para registrar tu entrada')}</p>
      </div>

      ${section(
        'Registro de hoy',
        listOf(
          [...fichajesHoy].reverse(),
          (f) =>
            listRow({
              title: `Entrada ${f.horaEntrada}`,
              sub: f.horaSalida ? `Salida ${f.horaSalida}` : 'Jornada en curso',
              meta: formatDuration(minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime())),
              trailing: [S.signatureSvg(f.firmaEntrada), S.signatureSvg(f.firmaSalida)].join(''),
              badge: f.horaSalida ? '<span class="badge badge--ok">Cerrado</span>' : '<span class="badge badge--warn">Abierto</span>',
            }),
          { icon: '⏰', title: 'Sin fichajes hoy', text: 'Registra tu entrada para empezar la jornada.' }
        )
      )}

      ${section('Calendario del mes', renderCalendarGrid(user.id))}

      ${
        descansosHoy.length
          ? section(
              'Descansos de hoy',
              listOf(
                descansosHoy,
                (d) =>
                  listRow({
                    title: S.capitalize(d.tipo || 'Descanso'),
                    sub: `${d.horaInicio} – ${d.horaFin || 'en curso'}`,
                    meta: d.horaFin ? formatDuration(minutesBetween(d.horaInicio, d.horaFin)) : 'En curso',
                    badge: d.horaFin ? '<span class="badge badge--ok">Cerrado</span>' : '<span class="badge badge--warn">Activo</span>',
                  }),
                { icon: '☕', title: 'Sin descansos' }
              )
            )
          : ''
      }`;
  }

  function renderCalendarGrid(userId) {
    const date = ui.calendarDate;
    const year = date.getFullYear();
    const month = date.getMonth();
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    // getDay() devuelve 0 para domingo; la semana española empieza en lunes.
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const minutesByDay = {};
    for (const f of bucket().fichajes) {
      if (f.userId !== userId) continue;
      const day = S.parseDate(f.fecha);
      if (!day || day.getFullYear() !== year || day.getMonth() !== month) continue;
      minutesByDay[day.getDate()] = (minutesByDay[day.getDate()] || 0) + minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime());
    }

    const now = new Date();
    let cells = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
      .map((day) => `<div class="cal__head">${day}</div>`)
      .join('');
    cells += '<div class="cal__day cal__day--empty"></div>'.repeat(firstWeekday);

    for (let day = 1; day <= daysInMonth; day += 1) {
      const minutes = minutesByDay[day] || 0;
      const tone = minutes >= 480 ? 'full' : minutes > 0 ? 'partial' : '';
      const isToday = day === now.getDate() && month === now.getMonth() && year === now.getFullYear();
      cells += `
        <div class="cal__day ${tone ? `cal__day--${tone}` : ''} ${isToday ? 'cal__day--today' : ''}"
             title="${minutes ? esc(formatDuration(minutes)) : 'Sin fichajes'}">
          <span class="cal__number">${day}</span>
          ${minutes ? `<span class="cal__mark">${minutes >= 480 ? '●' : '○'}</span>` : ''}
        </div>`;
    }

    return `
      <div class="cal">
        <div class="cal__toolbar">
          <button class="icon-btn" data-action="calendar:prev" aria-label="Mes anterior">◀</button>
          <strong>${monthNames[month]} ${year}</strong>
          <button class="icon-btn" data-action="calendar:next" aria-label="Mes siguiente">▶</button>
        </div>
        <div class="cal__grid">${cells}</div>
      </div>`;
  }

  /* --- Tareas / Vacaciones / Nóminas / Documentos (empleado) --------------- */

  /**
   * Compartida por administración y empleados. El admin ve y reparte el
   * trabajo de todo el equipo; el empleado solo el suyo.
   */
  function renderTareas() {
    const filter = ui.filters.tareas;
    const esAdmin = Store.isBusinessAdmin();
    const all = esAdmin ? bucket().tareas : bucket().tareas.filter((t) => t.userId === Store.user.id);
    const tareas = filter === 'all' ? all : all.filter((t) => t.estado === filter);
    const pendientes = all.filter((t) => t.estado === 'pendiente');

    return `
      ${pageHeader({
        title: esAdmin ? 'Tareas del equipo' : 'Mis tareas',
        subtitle: `${pendientes.length} ${pendientes.length === 1 ? 'pendiente' : 'pendientes'}`,
        actions: [{ label: esAdmin ? 'Asignar tarea' : 'Nueva tarea', action: 'tareas:new', icon: '＋' }],
      })}
      ${filterBar('tareas', [
        { value: 'all', label: 'Todas' },
        { value: 'pendiente', label: 'Pendientes' },
        { value: 'completada', label: 'Completadas' },
      ], filter)}
      ${listOf(
        tareas,
        (t) =>
          listRow({
            title: t.titulo,
            sub: t.descripcion || '',
            meta: `${esAdmin ? staffName(t.userId) + ' · ' : ''}prioridad ${t.prioridad} · ${formatDate(t.fecha)}${t.assignedBy && t.assignedBy !== t.userId ? ' · asignada por ' + staffName(t.assignedBy) : ''}`,
            badge: `<span class="badge badge--${t.estado === 'completada' ? 'ok' : t.prioridad === 'urgente' ? 'danger' : 'warn'}">${esc(S.capitalize(t.estado))}</span>`,
            actions: [
              t.estado === 'pendiente' && { icon: '✓', label: 'Completar', action: 'tareas:complete', id: t.id, tone: 'ok' },
              { icon: '🗑️', label: 'Eliminar', action: 'tareas:delete', id: t.id, tone: 'danger' },
            ],
          }),
        {
          icon: '✅',
          title: 'Sin tareas',
          text: esAdmin ? 'Asigna trabajo a tu equipo y sigue su avance.' : 'Crea una tarea para organizarte.',
          action: { label: esAdmin ? 'Asignar tarea' : 'Nueva tarea', action: 'tareas:new' },
        }
      )}`;
  }

  function renderVacaciones() {
    const filter = ui.filters.vacaciones;
    const all = bucket().vacaciones.filter((v) => v.userId === Store.user.id);
    const items = filter === 'all' ? all : all.filter((v) => v.estado === filter);

    const sum = (estado) => all.filter((v) => v.estado === estado).reduce((total, v) => total + v.dias, 0);
    const aprobados = sum('aprobada');

    return `
      ${pageHeader({ title: 'Vacaciones', subtitle: 'Solicitudes y días disponibles', actions: [{ label: 'Solicitar', action: 'vacaciones:new', icon: '＋' }] })}
      ${statGrid([
        { icon: '🏖️', label: 'Días disponibles', value: String(Math.max(0, 30 - aprobados)), sub: 'Sobre 30 anuales', tone: 'ok' },
        { icon: '⏳', label: 'Pendientes', value: String(sum('pendiente')) },
        { icon: '✅', label: 'Aprobados', value: String(aprobados) },
      ])}
      ${filterBar('vacaciones', [
        { value: 'all', label: 'Todas' },
        { value: 'pendiente', label: 'Pendientes' },
        { value: 'aprobada', label: 'Aprobadas' },
        { value: 'denegada', label: 'Denegadas' },
      ], filter)}
      ${listOf(
        items,
        (v) =>
          listRow({
            title: `${formatDate(v.fechaInicio, { day: 'numeric', month: 'long' })} – ${formatDate(v.fechaFin, { day: 'numeric', month: 'long' })}`,
            sub: `${v.dias} ${v.dias === 1 ? 'día' : 'días'}${v.motivo ? ' · ' + v.motivo : ''}`,
            meta: `Solicitado el ${formatDate(v.fechaSolicitud)}`,
            badge: stateBadge(v.estado),
            actions: [v.estado === 'pendiente' && { icon: '🗑️', label: 'Cancelar solicitud', action: 'vacaciones:cancel', id: v.id, tone: 'danger' }],
          }),
        { icon: '🏖️', title: 'Sin solicitudes', text: 'Solicita tus vacaciones con antelación.', action: { label: 'Solicitar', action: 'vacaciones:new' } }
      )}`;
  }

  function renderNominas() {
    const user = Store.user;
    const month = new Date().toISOString().slice(0, 7);
    const fichajes = bucket().fichajes.filter((f) => f.userId === user.id && String(f.fecha).startsWith(month) && f.horaSalida);

    const totalMinutes = fichajes.reduce((sum, f) => sum + minutesBetween(f.horaEntrada, f.horaSalida), 0);
    const extraMinutes = fichajes.reduce((sum, f) => Math.max(0, minutesBetween(f.horaEntrada, f.horaSalida) - 480) + sum, 0);
    const extraRate = 15; // €/hora extra
    const extraPay = (extraMinutes / 60) * extraRate;

    const nominas = bucket().nominas.filter((n) => n.userId === user.id);

    return `
      ${pageHeader({ title: 'Nóminas', subtitle: 'Resumen del mes en curso' })}
      ${statGrid([
        { icon: '💳', label: 'Salario base', value: money(user.salary), sub: 'Mensual bruto' },
        { icon: '⏱️', label: 'Horas trabajadas', value: formatDuration(totalMinutes), sub: `${fichajes.length} jornadas` },
        { icon: '⚡', label: 'Horas extra', value: formatDuration(extraMinutes), sub: `${money(extraPay)} estimados` },
        { icon: '💶', label: 'Estimación total', value: money(user.salary + extraPay), tone: 'ok' },
      ])}
      <p class="note">Estimación orientativa: horas extra a ${esc(money(extraRate))}/h sobre jornadas de más de 8 horas.</p>
      ${section(
        'Histórico',
        listOf(
          nominas,
          (n) =>
            listRow({
              title: `Nómina ${n.mes}`,
              sub: `Base ${money(n.base)} · extras ${money(n.extra)}`,
              meta: `${formatDuration(n.minutos)} trabajados · publicada el ${formatDate(n.fechaPublicacion)}`,
              trailing: `<strong class="row__amount">${esc(money(n.total))}</strong>`,
              actions: [{ icon: '⬇️', label: 'Descargar', action: 'nominas:download', id: n.id }],
            }),
          { icon: '📄', title: 'Sin nóminas publicadas', text: 'Tu responsable aún no ha publicado ninguna nómina.' }
        )
      )}`;
  }

  function renderDocumentos() {
    const user = Store.user;
    const data = bucket();
    const contratos = data.contratos.filter((c) => c.userId === user.id);
    const nominas = data.nominas.filter((n) => n.userId === user.id).sort((a, b) => String(b.mes).localeCompare(a.mes));
    const justificantes = data.vacaciones
      .filter((v) => v.userId === user.id && v.justificante)
      .map((v) => ({ id: v.id, tipo: 'Justificante de vacaciones', fecha: v.fechaInicio, archivo: v.justificante, datos: v.justificanteDatos }));

    return `
      ${pageHeader({ title: 'Mis documentos', subtitle: 'Contratos, justificantes y nóminas' })}
      ${section(
        'Contratos',
        listOf(
          contratos,
          (c) =>
            listRow({
              title: `Contrato ${S.capitalize(c.tipo)}`,
              sub: `${formatDate(c.fechaInicio)} – ${c.fechaFin ? formatDate(c.fechaFin) : 'indefinido'}`,
              meta: `${money(c.salario)}/mes · ${c.horas} h/semana${c.archivo ? ' · ' + c.archivo : ''}`,
              badge: stateBadge(c.estado),
              actions: [c.archivoDatos && { icon: '📎', label: 'Abrir documento', action: 'doc:open', id: c.id }],
            }),
          { icon: '📄', title: 'Sin contratos', text: 'Aún no hay contratos asociados a tu cuenta.' }
        )
      )}
      ${section(
        'Nóminas',
        listOf(
          nominas,
          (n) =>
            listRow({
              title: `Nómina ${n.mes}`,
              sub: `Base ${money(n.base)} · extras ${money(n.extra)}`,
              meta: `${formatDuration(n.minutos)} trabajados · publicada el ${formatDate(n.fechaPublicacion)}`,
              trailing: `<strong class="row__amount">${esc(money(n.total))}</strong>`,
              actions: [{ icon: '⬇️', label: 'Descargar', action: 'nominas:download', id: n.id }],
            }),
          { icon: '💳', title: 'Sin nóminas publicadas', text: 'Tu responsable aún no ha publicado ninguna.' }
        )
      )}
      ${section(
        'Justificantes',
        listOf(
          justificantes,
          (j) =>
            listRow({
              title: j.tipo,
              sub: formatDate(j.fecha),
              meta: j.archivo,
              actions: [j.datos && { icon: '📎', label: 'Abrir', action: 'doc:open', id: j.id }],
            }),
          { icon: '📎', title: 'Sin justificantes' }
        )
      )}`;
  }

  function renderMensajes() {
    const data = bucket();
    const user = Store.user;
    // Solo lo que ha enviado o recibido esta persona. Incluir `toUserId ===
    // 'admin'` mostraba a cada empleado los mensajes de sus compañeros.
    const mensajes = data.mensajes.filter((m) => m.fromUserId === user.id || m.toUserId === user.id);

    return `
      ${pageHeader({ title: 'Mensajes', subtitle: 'Conversación con tu responsable' })}
      <div class="chat">
        <div class="chat__log" id="chat-log">
          ${
            mensajes.length
              ? mensajes
                  .map(
                    (m) => `
              <div class="bubble bubble--${m.fromUserId === user.id ? 'out' : 'in'}">
                <p class="bubble__text">${esc(m.contenido)}</p>
                <span class="bubble__time">${esc(m.fromUserId === user.id ? user.name : staffName(m.fromUserId))} · ${esc(m.hora)}</span>
              </div>`
                  )
                  .join('')
              : emptyState({ icon: '💬', title: 'Sin mensajes', text: 'Escribe a tu responsable para empezar.' })
          }
        </div>
        <form class="chat__composer" id="mensajes-form">
          <textarea id="mensaje-contenido" rows="2" placeholder="Escribe tu mensaje…" required aria-label="Mensaje"></textarea>
          <div class="chat__tools">
            <button type="submit" class="btn btn--primary">Enviar</button>
          </div>
        </form>
      </div>`;
  }

  /* --- Servicios ---------------------------------------------------------- */

  function renderServicios() {
    const servicios = bucket().servicios;
    return `
      ${pageHeader({ title: 'Servicios', subtitle: 'Catálogo y tarifas', actions: [{ label: 'Nuevo servicio', action: 'servicios:new', icon: '＋' }] })}
      ${
        servicios.length
          ? `<div class="cards">
              ${servicios
                .map(
                  (s) => `
                <article class="card ${s.activo ? '' : 'card--muted'}">
                  <header class="card__head">
                    <h3 class="card__title">${esc(s.nombre)}</h3>
                    <span class="card__price">${esc(money(s.precio))}</span>
                  </header>
                  <p class="card__text">${esc(s.descripcion || 'Sin descripción')}</p>
                  <footer class="card__foot">
                    <span class="card__meta">⏱️ ${esc(s.duracion)} min</span>
                    <div class="card__actions">
                      <button class="btn btn--ghost btn--sm" data-action="servicios:toggle" data-id="${esc(s.id)}">${s.activo ? 'Desactivar' : 'Activar'}</button>
                      <button class="icon-btn" data-action="servicios:edit" data-id="${esc(s.id)}" aria-label="Editar">✏️</button>
                      <button class="icon-btn icon-btn--danger" data-action="servicios:delete" data-id="${esc(s.id)}" aria-label="Eliminar">🗑️</button>
                    </div>
                  </footer>
                </article>`
                )
                .join('')}
            </div>`
          : emptyState({ icon: '💇', title: 'Sin servicios', text: 'Define tu catálogo para agilizar citas y cobros.', action: { label: 'Nuevo servicio', action: 'servicios:new' } })
      }`;
  }

  /* --- Ausencias (administración) ----------------------------------------- */

  /**
   * Contrapartida de la vista "Vacaciones" del empleado. Sin esto las
   * solicitudes se quedaban en "pendiente" para siempre: nadie podía
   * aprobarlas ni denegarlas.
   */
  function renderAusencias() {
    const filter = ui.filters.ausencias;
    const all = [...bucket().vacaciones].sort((a, b) => String(b.fechaSolicitud).localeCompare(a.fechaSolicitud));
    const items = filter === 'all' ? all : all.filter((v) => v.estado === filter);
    const pendientes = all.filter((v) => v.estado === 'pendiente');
    const hoy = S.today();

    const fuera = all.filter((v) => v.estado === 'aprobada' && v.fechaInicio <= hoy && v.fechaFin >= hoy);

    return `
      ${pageHeader({ title: 'Ausencias', subtitle: 'Solicitudes de vacaciones del equipo' })}
      ${statGrid([
        { icon: '⏳', label: 'Por revisar', value: String(pendientes.length), sub: pendientes.length ? 'Requieren tu respuesta' : 'Nada pendiente', tone: pendientes.length ? 'warn' : 'ok' },
        { icon: '🏖️', label: 'Fuera hoy', value: String(fuera.length), sub: fuera.map((v) => staffName(v.userId).split(' ')[0]).join(', ') || 'Plantilla completa' },
        { icon: '📆', label: 'Días aprobados', value: String(all.filter((v) => v.estado === 'aprobada').reduce((sum, v) => sum + v.dias, 0)), sub: 'Total del equipo' },
      ])}
      ${filterBar('ausencias', [
        { value: 'pendiente', label: 'Por revisar' },
        { value: 'aprobada', label: 'Aprobadas' },
        { value: 'denegada', label: 'Denegadas' },
        { value: 'all', label: 'Todas' },
      ], filter)}
      ${listOf(
        items,
        (v) =>
          listRow({
            title: staffName(v.userId),
            sub: `${formatDate(v.fechaInicio, { day: 'numeric', month: 'long' })} – ${formatDate(v.fechaFin, { day: 'numeric', month: 'long' })} · ${v.dias} ${v.dias === 1 ? 'día' : 'días'}`,
            meta: `${v.motivo || 'Sin motivo indicado'} · solicitado el ${formatDate(v.fechaSolicitud)}${v.respuesta ? ' · ' + v.respuesta : ''}`,
            badge: stateBadge(v.estado),
            actions: [
              v.justificante && { icon: '📎', label: 'Ver justificante', action: 'doc:open', id: v.id, tone: 'ok' },
              v.estado !== 'aprobada' && { icon: '✅', label: 'Aprobar', action: 'ausencias:approve', id: v.id, tone: 'ok' },
              v.estado !== 'denegada' && { icon: '⛔', label: 'Denegar', action: 'ausencias:deny', id: v.id, tone: 'danger' },
            ],
          }),
        { icon: '🏖️', title: 'Sin solicitudes en este filtro', text: 'Aquí aparecen las vacaciones que pide tu equipo.' }
      )}`;
  }

  /* --- Nóminas (administración) -------------------------------------------- */

  /** Minutos trabajados por una persona en un mes "YYYY-MM". */
  function monthMinutes(userId, month) {
    return bucket()
      .fichajes.filter((f) => f.userId === userId && String(f.fecha).startsWith(month) && f.horaSalida)
      .reduce((sum, f) => sum + minutesBetween(f.horaEntrada, f.horaSalida), 0);
  }

  function monthExtraMinutes(userId, month) {
    return bucket()
      .fichajes.filter((f) => f.userId === userId && String(f.fecha).startsWith(month) && f.horaSalida)
      .reduce((sum, f) => sum + Math.max(0, minutesBetween(f.horaEntrada, f.horaSalida) - 480), 0);
  }

  const EXTRA_RATE = 15; // €/hora extra

  /**
   * Genera y publica nóminas. Antes, la colección `nominas` no se escribía
   * desde ningún sitio, así que el histórico del empleado estaba vacío
   * permanentemente.
   */
  function renderNominasAdmin() {
    const month = ui.nominaMonth;
    const equipo = Store.staff().filter((u) => u.status === 'activo');
    const publicadas = bucket().nominas.filter((n) => n.mes === month);

    const filas = equipo.map((user) => {
      const minutos = monthMinutes(user.id, month);
      const extras = monthExtraMinutes(user.id, month);
      const extraPay = (extras / 60) * EXTRA_RATE;
      const publicada = publicadas.find((n) => n.userId === user.id);
      return { user, minutos, extras, extraPay, total: (Number(user.salary) || 0) + extraPay, publicada };
    });

    const [year, m] = month.split('-');
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    return `
      ${pageHeader({
        title: 'Nóminas',
        subtitle: 'Cálculo a partir de los fichajes registrados',
        actions: [
          { label: 'Publicar todas', action: 'nominas:publish-all', icon: '📤' },
          { label: 'Exportar CSV', action: 'nominas:export', variant: 'btn--ghost', icon: '⬇️' },
        ],
      })}
      <div class="cal__toolbar">
        <button class="icon-btn" data-action="nominas:prev" aria-label="Mes anterior">◀</button>
        <strong>${esc(monthNames[Number(m) - 1])} ${esc(year)}</strong>
        <button class="icon-btn" data-action="nominas:next" aria-label="Mes siguiente">▶</button>
      </div>
      ${statGrid([
        { icon: '👥', label: 'Personas', value: String(equipo.length) },
        { icon: '💶', label: 'Coste del mes', value: money(filas.reduce((sum, f) => sum + f.total, 0)), tone: 'ok' },
        { icon: '⚡', label: 'Horas extra', value: formatDuration(filas.reduce((sum, f) => sum + f.extras, 0)), sub: `A ${money(EXTRA_RATE)}/h` },
        { icon: '📤', label: 'Publicadas', value: `${publicadas.length}/${equipo.length}` },
      ])}
      ${listOf(
        filas,
        (f) =>
          listRow({
            title: f.user.name,
            sub: `${f.user.position || 'Sin puesto'} · base ${money(f.user.salary)}`,
            meta: `${formatDuration(f.minutos)} trabajados · ${formatDuration(f.extras)} extra (${money(f.extraPay)})`,
            trailing: `<strong class="row__amount">${esc(money(f.total))}</strong>`,
            badge: f.publicada ? '<span class="badge badge--ok">Publicada</span>' : '<span class="badge badge--muted">Borrador</span>',
            actions: [
              !f.publicada && { icon: '📤', label: 'Publicar nómina', action: 'nominas:publish', id: f.user.id, tone: 'ok' },
              f.publicada && { icon: '🗑️', label: 'Retirar nómina', action: 'nominas:unpublish', id: f.publicada.id, tone: 'danger' },
            ],
          }),
        { icon: '💳', title: 'Sin personas activas', text: 'Da de alta a tu equipo para calcular nóminas.', action: { label: 'Ir a Equipo', action: 'nav:equipo' } }
      )}
      <p class="note">Cálculo orientativo: salario base más horas extra a ${esc(money(EXTRA_RATE))}/h por encima de 8 h diarias. Al publicar, la persona la ve en sus Nóminas y Documentos.</p>`;
  }

  /* --- Bandeja de mensajes (administración) -------------------------------- */

  /** El otro extremo de la conversación que el empleado ya podía iniciar. */
  function renderBandeja() {
    const data = bucket();
    const equipo = Store.staff().filter((u) => u.id !== Store.user.id);
    const selected = ui.selectedChat && equipo.find((u) => u.id === ui.selectedChat) ? ui.selectedChat : null;

    const hilos = equipo
      .map((user) => {
        const mensajes = data.mensajes.filter((m) => m.fromUserId === user.id || m.toUserId === user.id);
        const ultimo = mensajes[mensajes.length - 1];
        const sinLeer = mensajes.filter((m) => m.fromUserId === user.id && !m.leido).length;
        return { user, mensajes, ultimo, sinLeer };
      })
      .sort((a, b) => (b.ultimo?.createdAt || '').localeCompare(a.ultimo?.createdAt || ''));

    const conversacion = selected ? hilos.find((h) => h.user.id === selected) : null;

    return `
      ${pageHeader({ title: 'Mensajes', subtitle: 'Conversaciones con tu equipo' })}
      <div class="grid-2">
        ${section(
          'Conversaciones',
          listOf(
            hilos,
            (h) =>
              listRow({
                title: h.user.name,
                sub: h.ultimo ? h.ultimo.contenido.slice(0, 60) : 'Sin mensajes todavía',
                meta: h.ultimo ? `${h.ultimo.fromUserId === h.user.id ? 'Recibido' : 'Enviado'} · ${h.ultimo.hora}` : '',
                badge: h.sinLeer ? `<span class="badge badge--warn">${h.sinLeer} sin leer</span>` : '',
                actions: [{ icon: '💬', label: 'Abrir conversación', action: 'bandeja:open', id: h.user.id }],
              }),
            { icon: '👥', title: 'Sin equipo', text: 'Da de alta personas para poder escribirles.' }
          )
        )}
        ${
          conversacion
            ? `<section class="panel">
                <div class="panel__head"><h3 class="panel__title">${esc(conversacion.user.name)}</h3></div>
                <div class="chat">
                  <div class="chat__log" id="chat-log">
                    ${
                      conversacion.mensajes.length
                        ? conversacion.mensajes
                            .map(
                              (m) => `
                      <div class="bubble bubble--${m.fromUserId === Store.user.id ? 'out' : 'in'}">
                        <p class="bubble__text">${esc(m.contenido)}</p>
                        <span class="bubble__time">${esc(formatDate(m.fecha))} · ${esc(m.hora)}</span>
                      </div>`
                            )
                            .join('')
                        : emptyState({ icon: '💬', title: 'Sin mensajes', text: 'Escribe el primero.' })
                    }
                  </div>
                  <form class="chat__composer" id="bandeja-form" data-user="${esc(conversacion.user.id)}">
                    <textarea id="bandeja-mensaje" rows="2" placeholder="Escribe a ${esc(conversacion.user.name.split(' ')[0])}…" required aria-label="Mensaje"></textarea>
                    <div class="chat__tools"><button type="submit" class="btn btn--primary">Enviar</button></div>
                  </form>
                </div>
              </section>`
            : section('Conversación', emptyState({ icon: '💬', title: 'Elige una conversación', text: 'Selecciona a alguien de la lista para leer y responder.' }))
        }
      </div>`;
  }

  /* --- Cocina -------------------------------------------------------------- */

  /**
   * Pantalla de cocina. El módulo `kitchen` solo ofrecía el mapa de sala, así
   * que las comandas enviadas "a cocina" no llegaban a ninguna pantalla.
   */
  function renderCocina() {
    const pedidos = bucket().pedidos;
    const porEstado = (estado) => pedidos.filter((p) => p.estado === estado).sort((a, b) => String(a.hora).localeCompare(b.hora));

    const columna = (titulo, estado, icono, siguiente, etiquetaSiguiente) => {
      const items = porEstado(estado);
      return `
        <section class="panel kds__col">
          <div class="panel__head">
            <h3 class="panel__title">${icono} ${esc(titulo)}</h3>
            <span class="badge badge--${items.length ? 'warn' : 'muted'}">${items.length}</span>
          </div>
          ${
            items.length
              ? `<div class="list">${items
                  .map(
                    (p) => `
              <article class="ticket-card ticket-card--${esc(estado)}">
                <header class="ticket-card__head">
                  <strong>${p.mesaNumero ? `Mesa ${esc(p.mesaNumero)}` : 'Para llevar'}</strong>
                  <span class="ticket-card__time">${esc(p.hora)}</span>
                </header>
                ${porTiempos(p.items)}
                ${p.notas ? `<p class="ticket-card__note">📝 ${esc(p.notas)}</p>` : ''}
                <div class="ticket-card__acciones">
                  ${
                    siguiente
                      ? `<button class="btn btn--primary" data-action="cocina:advance" data-id="${esc(p.id)}" data-next="${esc(siguiente)}">${esc(etiquetaSiguiente)}</button>`
                      : ''
                  }
                  <button class="btn btn--ghost btn--icon" data-action="cocina:imprimir" data-id="${esc(p.id)}"
                          title="Imprimir comanda" aria-label="Imprimir comanda">🖨️</button>
                </div>
              </article>`
                  )
                  .join('')}</div>`
              : emptyState({ icon: '✅', title: 'Nada aquí' })
          }
        </section>`;
    };

    return `
      ${pageHeader({
        title: 'Cocina',
        subtitle: `${porEstado('pendiente').length + porEstado('preparando').length} comandas en curso`,
        actions: [
          { label: 'Nueva comanda', action: 'cocina:new', icon: '＋' },
          { label: 'Modo pantalla', action: 'cocina:screen', variant: 'btn--ghost', icon: '📺' },
        ],
      })}
      <div class="kds">
        ${columna('Pendientes', 'pendiente', '🕐', 'preparando', 'Empezar a preparar')}
        ${columna('En preparación', 'preparando', '🔥', 'servido', 'Marcar servido')}
        ${columna('Servidas', 'servido', '✅', null, null)}
      </div>`;
  }

  /**
   * Vista para la televisión de cocina: solo lectura, letra grande y sin
   * botones. Una tele no es táctil, así que la pantalla informa y el personal
   * marca las comandas desde la tablet o el móvil.
   */
  function renderCocinaPantalla() {
    const pedidos = bucket().pedidos;
    const activos = pedidos
      .filter((p) => p.estado !== 'servido')
      .sort((a, b) => String(a.hora).localeCompare(b.hora));

    // Minutos que lleva esperando la comanda: lo que de verdad importa mirar.
    const espera = (pedido) => S.minutesBetween(pedido.hora, S.nowTime());

    return `
      <div class="tv">
        <header class="tv__bar">
          <span class="tv__title">Cocina · ${esc(Store.business?.name || 'SynkraOS')}</span>
          <span class="tv__count">${activos.length} ${activos.length === 1 ? 'comanda' : 'comandas'}</span>
          <span class="tv__clock" id="live-clock">${esc(new Date().toLocaleTimeString('es-ES'))}</span>
          <button class="tv__exit" data-action="cocina:screen-exit" aria-label="Salir del modo pantalla">✕</button>
        </header>
        ${
          activos.length
            ? `<div class="tv__grid">
                ${activos
                  .map((p) => {
                    const min = espera(p);
                    const urgencia = min >= 20 ? 'late' : min >= 10 ? 'warn' : '';
                    return `
                  <article class="tv__card tv__card--${esc(p.estado)} ${urgencia ? `tv__card--${urgencia}` : ''}">
                    <header class="tv__card-head">
                      <span class="tv__mesa">${p.mesaNumero ? `Mesa ${esc(p.mesaNumero)}` : 'Para llevar'}</span>
                      <span class="tv__wait">${esc(min)}′</span>
                    </header>
                    ${porTiempos(p.items, '')}
                    ${p.notas ? `<p class="tv__note">${esc(p.notas)}</p>` : ''}
                    <footer class="tv__state">${p.estado === 'preparando' ? '🔥 En preparación' : '🕐 Pendiente'}</footer>
                  </article>`;
                  })
                  .join('')}
              </div>`
            : `<div class="tv__empty"><span>✅</span><p>Sin comandas pendientes</p></div>`
        }
      </div>`;
  }

  /* --- Clientes y fidelización --------------------------------------------- */

  /**
   * El módulo `loyalty` se podía activar en el panel de Synkra pero no tenía
   * ninguna pantalla asociada: activarlo no producía ningún efecto.
   */
  function renderClientes() {
    const query = S.normalize(ui.search.clientes);
    let clientes = [...bucket().clientes].sort((a, b) => (b.puntos || 0) - (a.puntos || 0));
    if (query) {
      clientes = clientes.filter(
        (c) => S.normalize(c.nombre).includes(query) || S.normalize(c.telefono).includes(query) || S.normalize(c.email).includes(query)
      );
    }

    const all = bucket().clientes;
    const totalPuntos = all.reduce((sum, c) => sum + (Number(c.puntos) || 0), 0);
    const totalGastado = all.reduce((sum, c) => sum + (Number(c.gastado) || 0), 0);

    return `
      ${pageHeader({
        title: 'Clientes',
        subtitle: 'Fichas y programa de fidelización',
        actions: [{ label: 'Nuevo cliente', action: 'clientes:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '👤', label: 'Clientes', value: String(all.length) },
        { icon: '⭐', label: 'Puntos en circulación', value: S.number(totalPuntos) },
        { icon: '💶', label: 'Gasto acumulado', value: money(totalGastado), tone: 'ok' },
        { icon: '🎁', label: 'Pueden canjear', value: String(all.filter((c) => (c.puntos || 0) >= 100).length), sub: 'Desde 100 puntos' },
      ])}
      <label class="search">
        <span class="search__icon" aria-hidden="true">🔍</span>
        <input type="search" class="search__input" placeholder="Buscar por nombre, teléfono o email…"
               value="${esc(ui.search.clientes)}" data-input="clientes:search" aria-label="Buscar clientes">
      </label>
      ${listOf(
        clientes,
        (c) => {
          const puntos = Number(c.puntos) || 0;
          return listRow({
            title: c.nombre,
            sub: [c.telefono, c.email].filter(Boolean).join(' · ') || 'Sin datos de contacto',
            meta: `${c.visitas || 0} visitas · ${money(c.gastado)} gastados${c.notas ? ' · ' + c.notas : ''}`,
            badge: `<span class="badge badge--${puntos >= 100 ? 'ok' : 'muted'}">⭐ ${esc(puntos)}</span>`,
            actions: [
              { icon: '➕', label: 'Registrar visita', action: 'clientes:visit', id: c.id, tone: 'ok' },
              puntos >= 100 && { icon: '🎁', label: 'Canjear 100 puntos', action: 'clientes:redeem', id: c.id },
              { icon: '✏️', label: 'Editar', action: 'clientes:edit', id: c.id },
              { icon: '🗑️', label: 'Eliminar', action: 'clientes:delete', id: c.id, tone: 'danger' },
            ],
          });
        },
        { icon: '👤', title: 'Sin clientes', text: 'Cada euro gastado suma un punto; a los 100 puntos hay premio.', action: { label: 'Nuevo cliente', action: 'clientes:new' } }
      )}`;
  }

  /* ======================= VERTICAL: TALLER ============================== */

  const clienteName = (id) => bucket().clientes.find((c) => c.id === id)?.nombre || 'Sin cliente';

  /** Ficha corta de un vehículo: "4521 KDR · Seat León". */
  function vehiculoLabel(id) {
    const v = bucket().vehiculos.find((item) => item.id === id);
    return v ? `${v.matricula} · ${v.marca} ${v.modelo}` : 'Vehículo no encontrado';
  }

  /** Días que faltan para una fecha; negativo si ya pasó. */
  const daysUntil = (iso) => {
    const date = S.parseDate(iso);
    if (!date) return null;
    const today = S.parseDate(S.today());
    return Math.round((date - today) / 86400000);
  };

  /** Aviso de vencimiento (ITV, revisión) con su tono correspondiente. */
  function dueBadge(iso, label) {
    const dias = daysUntil(iso);
    if (dias === null) return '';
    if (dias < 0) return `<span class="badge badge--danger">${esc(label)} vencida hace ${Math.abs(dias)} d</span>`;
    if (dias <= 30) return `<span class="badge badge--warn">${esc(label)} en ${dias} d</span>`;
    return '';
  }

  function renderVehiculos() {
    const query = S.normalize(ui.search.vehiculos);
    const all = bucket().vehiculos;
    let vehiculos = [...all].sort((a, b) => String(a.matricula).localeCompare(b.matricula));

    if (query) {
      vehiculos = vehiculos.filter(
        (v) =>
          S.normalize(v.matricula).includes(query) ||
          S.normalize(`${v.marca} ${v.modelo}`).includes(query) ||
          S.normalize(clienteName(v.clienteId)).includes(query)
      );
    }

    const itvVencida = all.filter((v) => daysUntil(v.proximaItv) !== null && daysUntil(v.proximaItv) < 0);
    const itvProxima = all.filter((v) => {
      const d = daysUntil(v.proximaItv);
      return d !== null && d >= 0 && d <= 30;
    });

    /* A quién hay que llamar porque se le acaba la ITV o la revisión.

       Esto no es cobrar: es lo contrario. Es el motivo por el que un taller
       vuelve a hablar con un cliente que hace un año que no aparece. Un coche
       al que se le pasa la ITV va a ir a ALGÚN taller — la única pregunta es
       si al tuyo, y avisar quince días antes es lo que lo decide. */
    const porAvisar = Cobrar.revisionesPorAvisar();

    return `
      ${pageHeader({
        title: 'Vehículos',
        subtitle: `${all.length} fichas en el taller`,
        actions: [
          { label: 'Nuevo vehículo', action: 'vehiculos:new', icon: '＋' },
          porAvisar.length
            ? { label: `Avisar de ITV y revisiones (${porAvisar.length})`, action: 'vehiculos:avisar-todos', icon: '📲', variant: 'btn--ghost' }
            : null,
        ].filter(Boolean),
      })}
      ${
        porAvisar.length
          ? `<div class="note note--accion">
               <strong>${porAvisar.length} ${porAvisar.length === 1 ? 'aviso pendiente' : 'avisos pendientes'}.</strong>
               A esos clientes se les acaba la ITV o la revisión. Avisarles es la forma más barata
               de que vuelvan: si no, la pasarán en otro sitio.
             </div>`
          : ''
      }
      ${statGrid([
        { icon: '🚗', label: 'Vehículos', value: String(all.length) },
        { icon: '⛔', label: 'ITV vencida', value: String(itvVencida.length), sub: itvVencida.map((v) => v.matricula).join(', ') || 'Ninguno', tone: itvVencida.length ? 'danger' : 'ok' },
        { icon: '⏳', label: 'ITV este mes', value: String(itvProxima.length), sub: itvProxima.length ? 'Avísales antes de que la pasen en otro sitio' : 'Nada a la vista', tone: itvProxima.length ? 'warn' : undefined },
        { icon: '🧾', label: 'Órdenes abiertas', value: String(bucket().ordenes.filter((o) => !['facturada', 'rechazada'].includes(o.estado)).length) },
      ])}
      <label class="search">
        <span class="search__icon" aria-hidden="true">🔍</span>
        <input type="search" class="search__input" placeholder="Buscar por matrícula, marca o cliente…"
               value="${esc(ui.search.vehiculos)}" data-input="vehiculos:search" aria-label="Buscar vehículos">
      </label>
      ${listOf(
        vehiculos,
        (v) => {
          const ordenes = bucket().ordenes.filter((o) => o.vehiculoId === v.id);
          const abierta = ordenes.find((o) => !['facturada', 'rechazada'].includes(o.estado));
          return listRow({
            title: `${v.matricula} · ${v.marca} ${v.modelo}`,
            sub: `${clienteName(v.clienteId)} · ${v.anio || '—'} · ${S.number(v.km)} km${v.combustible ? ' · ' + S.capitalize(v.combustible) : ''}`,
            meta: `ITV ${formatDate(v.proximaItv)} · revisión ${formatDate(v.proximaRevision)}${v.notas ? ' · ' + v.notas : ''}`,
            badge: dueBadge(v.proximaItv, 'ITV') || dueBadge(v.proximaRevision, 'Revisión') || (abierta ? '<span class="badge badge--info">En taller</span>' : ''),
            actions: [
              { icon: '🧾', label: 'Nuevo presupuesto', action: 'ordenes:new', id: v.id, tone: 'ok' },
              { icon: '📋', label: 'Ver historial', action: 'vehiculos:history', id: v.id },
              { icon: '✏️', label: 'Editar ficha', action: 'vehiculos:edit', id: v.id },
              { icon: '🗑️', label: 'Eliminar', action: 'vehiculos:delete', id: v.id, tone: 'danger' },
            ],
          });
        },
        { icon: '🚗', title: 'Sin vehículos', text: 'Cada ficha guarda el historial completo del coche, aunque cambie de dueño.', action: { label: 'Nuevo vehículo', action: 'vehiculos:new' } }
      )}`;
  }

  /**
   * Flujo del taller: un presupuesto se aprueba, entra en reparación
   * (descontando recambios del stock), se termina y se factura.
   */
  const ORDEN_FLOW = {
    pendiente:     { label: 'Presupuestado', next: 'aprobada',      nextLabel: 'Cliente lo aprueba', icon: '👍' },
    aprobada:      { label: 'Aprobada',      next: 'en_reparacion', nextLabel: 'Entrar en taller',   icon: '🔧' },
    en_reparacion: { label: 'En reparación', next: 'terminada',     nextLabel: 'Trabajo terminado',  icon: '✅' },
    terminada:     { label: 'Terminada',     next: 'facturada',     nextLabel: 'Facturar y entregar', icon: '💶' },
    facturada:     { label: 'Facturada',     next: null },
    rechazada:     { label: 'Rechazada',     next: null },
  };

  const ORDEN_TONE = {
    pendiente: 'warn', aprobada: 'info', en_reparacion: 'info',
    terminada: 'ok', facturada: 'muted', rechazada: 'danger',
  };

  function renderOrdenes() {
    const filter = ui.filters.ordenes;
    const all = [...bucket().ordenes].sort((a, b) => String(b.numero).localeCompare(a.numero));
    const ordenes = filter === 'all' ? all : filter === 'abiertas'
      ? all.filter((o) => !['facturada', 'rechazada'].includes(o.estado))
      : all.filter((o) => o.estado === filter);

    const abiertas = all.filter((o) => !['facturada', 'rechazada'].includes(o.estado));
    const porAprobar = all.filter((o) => o.estado === 'pendiente');
    const facturado = all.filter((o) => o.estado === 'facturada').reduce((sum, o) => sum + o.total, 0);

    return `
      ${pageHeader({
        title: 'Presupuestos y órdenes',
        subtitle: `${abiertas.length} abiertas · ${porAprobar.length} esperando aprobación`,
        actions: [{ label: 'Nuevo presupuesto', action: 'ordenes:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '🧾', label: 'Abiertas', value: String(abiertas.length), sub: `${money(abiertas.reduce((s, o) => s + o.total, 0))} en curso` },
        { icon: '⏳', label: 'Esperando al cliente', value: String(porAprobar.length), tone: porAprobar.length ? 'warn' : undefined },
        { icon: '🔧', label: 'En el taller', value: String(all.filter((o) => o.estado === 'en_reparacion').length), tone: 'info' },
        { icon: '💶', label: 'Facturado', value: money(facturado), tone: 'ok' },
      ])}
      ${filterBar('ordenes', [
        { value: 'abiertas', label: 'Abiertas' },
        { value: 'pendiente', label: 'Por aprobar' },
        { value: 'en_reparacion', label: 'En reparación' },
        { value: 'facturada', label: 'Facturadas' },
        { value: 'all', label: 'Todas' },
      ], filter)}
      ${
        ordenes.length
          ? `<div class="list">${ordenes
              .map((o) => {
                const flow = ORDEN_FLOW[o.estado] || ORDEN_FLOW.pendiente;
                const obra = o.lineas.filter((l) => l.tipo === 'obra');
                const piezas = o.lineas.filter((l) => l.tipo === 'pieza');
                return `
            <article class="order">
              <header class="order__head">
                <div>
                  <p class="order__number">${esc(o.numero)} · ${esc(vehiculoLabel(o.vehiculoId))}</p>
                  <p class="order__client">${esc(clienteName(o.clienteId))}${o.kmEntrada ? ` · ${esc(S.number(o.kmEntrada))} km` : ''} · ${esc(formatDate(o.fecha))}</p>
                </div>
                <span class="badge badge--${ORDEN_TONE[o.estado]}">${esc(flow.label)}</span>
              </header>
              <div class="order__lines">
                ${obra.length ? `<p class="order__group">Mano de obra</p>` : ''}
                ${obra.map((l) => `<p class="order__line"><span>${esc(l.cantidad)}× ${esc(l.nombre)}</span><span>${esc(money(l.subtotal))}</span></p>`).join('')}
                ${piezas.length ? `<p class="order__group">Recambios</p>` : ''}
                ${piezas.map((l) => `<p class="order__line"><span>${esc(l.cantidad)}× ${esc(l.nombre)}</span><span>${esc(money(l.subtotal))}</span></p>`).join('')}
              </div>
              ${o.notas ? `<p class="order__note">📝 ${esc(o.notas)}</p>` : ''}
              <footer class="order__foot">
                <span class="order__total">Total <strong>${esc(money(o.total))}</strong></span>
                <div class="order__actions">
                  ${flow.next ? `<button class="btn btn--primary btn--sm" data-action="ordenes:advance" data-id="${esc(o.id)}" data-next="${esc(flow.next)}">${flow.icon} ${esc(flow.nextLabel)}</button>` : ''}
                  ${o.estado === 'pendiente' ? `<button class="btn btn--ghost btn--sm" data-action="ordenes:reject" data-id="${esc(o.id)}">No lo aprueba</button>` : ''}
                  <button class="icon-btn" data-action="ordenes:print" data-id="${esc(o.id)}" aria-label="Descargar presupuesto">⬇️</button>
                  <button class="icon-btn icon-btn--danger" data-action="ordenes:delete" data-id="${esc(o.id)}" aria-label="Eliminar">🗑️</button>
                </div>
              </footer>
            </article>`;
              })
              .join('')}</div>`
          : emptyState({
              icon: '🧾',
              title: 'Sin órdenes en este filtro',
              text: 'Un presupuesto aprobado se convierte en orden de reparación y descuenta los recambios del stock.',
              action: { label: 'Nuevo presupuesto', action: 'ordenes:new' },
            })
      }`;
  }


  /* ==================== COLEGIO ==================== */

  /**
   * Vertical de colegio. Sigue el patrón del taller: entidades propias
   * (alumnos, clases) y reutilización de lo genérico (los profesores son
   * `users`, igual que cualquier empleado).
   *
   * La identidad del alumno es su ficha, no la clase: al pasar de curso
   * cambia de clase pero conserva su historial de asistencia y notas.
   */

  const claseName = (id) => bucket().clases.find((c) => c.id === id)?.nombre || 'Sin clase';
  const alumnoName = (id) => bucket().alumnos.find((a) => a.id === id)?.nombre || 'Alumno dado de baja';

  /** Clase con la que se está trabajando ahora mismo. */
  function claseActiva() {
    const clases = bucket().clases;
    if (!clases.length) return null;
    return clases.find((c) => c.id === ui.claseId) || clases[0];
  }

  const ESTADOS_LISTA = {
    presente: { label: 'Presente', icon: '✓', tone: 'ok' },
    retraso: { label: 'Retraso', icon: '⏱', tone: 'warn' },
    justificada: { label: 'Justificada', icon: '📄', tone: 'info' },
    falta: { label: 'Falta', icon: '✕', tone: 'danger' },
  };

  /** Selector de clase compartido por asistencia y notas. */
  function claseChips() {
    const clases = bucket().clases;
    if (!clases.length) return '';
    const activa = claseActiva();
    return `
      <div class="filters" role="tablist" aria-label="Clases">
        ${clases
          .map(
            (c) => `<button class="chip ${c.id === activa.id ? 'is-active' : ''}" role="tab"
                      aria-selected="${c.id === activa.id}"
                      data-action="clases:pick" data-id="${esc(c.id)}">${esc(c.nombre)}</button>`
          )
          .join('')}
        <button class="chip" data-action="clases:new">＋ Nueva clase</button>
      </div>`;
  }

  /* ------------------------------------------------------------ ALUMNOS -- */

  function renderAlumnos() {
    const todos = bucket().alumnos;
    const filtro = ui.filters.alumnos;
    const query = S.normalize(ui.search.alumnos);

    let alumnos = filtro === 'todos' ? [...todos] : todos.filter((a) => a.estado !== 'baja');
    if (query) {
      alumnos = alumnos.filter(
        (a) =>
          S.normalize(a.nombre).includes(query) ||
          S.normalize(a.tutor || '').includes(query) ||
          S.normalize(claseName(a.claseId)).includes(query)
      );
    }
    alumnos.sort((a, b) => S.compararTexto(a.nombre, b.nombre));

    const activos = todos.filter((a) => a.estado !== 'baja');
    const conAviso = activos.filter((a) => a.notasMedicas);
    const mes = ui.recibosMes;
    const pendientes = bucket().recibos.filter((r) => r.mes === mes && r.estado !== 'cobrado');

    // Una sola pasada por el curso para toda la lista: pedir las faltas de
    // cada alumno por separado recorría el curso una vez por fila.
    const recuentos = Store.asistenciaResumen(bucket());

    return `
      ${pageHeader({
        title: 'Alumnos',
        subtitle: `${activos.length} matriculados en ${bucket().clases.length} clases`,
        actions: [
          { label: 'Matricular alumno', action: 'alumnos:new', icon: '＋' },
          { label: 'Importar lista', action: 'alumnos:importar', icon: '📄' },
          { label: 'Nueva clase', action: 'clases:new', icon: '🏫' },
        ],
      })}
      ${statGrid([
        { icon: '🎓', label: 'Matriculados', value: String(activos.length) },
        { icon: '🏫', label: 'Clases', value: String(bucket().clases.length) },
        {
          icon: '⚕️', label: 'Con aviso médico', value: String(conAviso.length),
          sub: conAviso.length ? 'Alergias o medicación' : 'Ninguno',
          tone: conAviso.length ? 'warn' : undefined,
        },
        {
          icon: '🧮', label: 'Recibos sin cobrar', value: String(pendientes.length),
          sub: money(pendientes.reduce((s, r) => s + Number(r.importe || 0), 0)),
          tone: pendientes.length ? 'warn' : 'ok',
        },
      ])}
      <label class="search">
        <span class="search__icon" aria-hidden="true">🔍</span>
        <input type="search" class="search__input" placeholder="Buscar por alumno, familia o clase…"
               value="${esc(ui.search.alumnos)}" data-input="alumnos:search" aria-label="Buscar alumnos">
      </label>
      ${filterBar('alumnos', [
        { value: 'activos', label: 'Matriculados' },
        { value: 'todos', label: 'Todos' },
      ], filtro)}
      ${listOf(
        alumnos,
        (a) => {
          const faltas = recuentos.get(a.id)?.falta || 0;
          return listRow({
            title: a.nombre,
            sub: `${claseName(a.claseId)}${a.fechaNacimiento ? ` · ${edad(a.fechaNacimiento)} años` : ''} · ${a.tutor || 'Sin tutor'}${a.tutorTelefono ? ` · ${a.tutorTelefono}` : ''}`,
            meta: `${faltas} ${faltas === 1 ? 'falta' : 'faltas'} sin justificar${a.notasMedicas ? ` · ⚕️ ${a.notasMedicas}` : ''}${a.cuota ? ` · cuota ${money(a.cuota)}` : ''}`,
            badge: a.estado === 'baja'
              ? '<span class="badge badge--danger">Baja</span>'
              : a.notasMedicas
              ? '<span class="badge badge--warn">Aviso médico</span>'
              : '',
            actions: [
              { icon: '📋', label: 'Ver ficha', action: 'alumnos:ficha', id: a.id },
              { icon: '✏️', label: 'Editar', action: 'alumnos:edit', id: a.id },
              { icon: '🗑️', label: 'Dar de baja', action: 'alumnos:delete', id: a.id, tone: 'danger' },
            ],
          });
        },
        {
          icon: '🎓', title: 'Sin alumnos',
          text: 'Crea primero las clases y después matricula a los alumnos.',
          action: { label: 'Matricular alumno', action: 'alumnos:new' },
        }
      )}`;
  }

  /** Años cumplidos a día de hoy. */
  function edad(iso) {
    const nacimiento = new Date(iso);
    if (Number.isNaN(nacimiento.getTime())) return '—';
    const hoy = new Date();
    let años = hoy.getFullYear() - nacimiento.getFullYear();
    const mes = hoy.getMonth() - nacimiento.getMonth();
    if (mes < 0 || (mes === 0 && hoy.getDate() < nacimiento.getDate())) años -= 1;
    return años;
  }

  /* --------------------------------------------------------- ASISTENCIA -- */

  /**
   * Pasar lista. Cada día tiene una hoja con el estado de cada alumno, así
   * que volver a pulsar corrige en lugar de duplicar: es lo que pasa de
   * verdad cuando un alumno llega tarde después de que le hayan puesto falta.
   */
  function renderAsistencia() {
    const clase = claseActiva();
    const fecha = ui.listaFecha;

    if (!clase) {
      return `
        ${pageHeader({ title: 'Asistencia', subtitle: 'Pasar lista día a día' })}
        ${emptyState({
          icon: '🏫', title: 'Todavía no hay clases',
          text: 'Crea una clase y matricula alumnos para poder pasar lista.',
          action: { label: 'Nueva clase', action: 'clases:new' },
        })}`;
    }

    const alumnos = bucket()
      .alumnos.filter((a) => a.claseId === clase.id && a.estado !== 'baja')
      .sort((a, b) => S.compararTexto(a.nombre, b.nombre));

    const delDia = new Map(Store.asistenciaDelDia(bucket(), fecha).map((m) => [m.alumnoId, m.estado]));
    const estadoDe = (alumnoId) => delDia.get(alumnoId) || null;
    const cuenta = (estado) => alumnos.filter((a) => estadoDe(a.id) === estado).length;
    const sinPasar = alumnos.filter((a) => !estadoDe(a.id)).length;

    return `
      ${pageHeader({
        title: 'Asistencia',
        subtitle: `${clase.nombre} · ${formatDate(fecha, { weekday: 'long', day: 'numeric', month: 'long' })}`,
        actions: [{ label: 'Todos presentes', action: 'asistencia:todos', icon: '✓' }],
      })}
      ${claseChips()}
      <label class="field field--half" style="margin-bottom:16px">
        <span class="field__label">Día</span>
        <input type="date" class="field__control" value="${esc(fecha)}" data-input="asistencia:fecha" max="${esc(S.today())}">
      </label>
      ${statGrid([
        { icon: '✓', label: 'Presentes', value: String(cuenta('presente') + cuenta('retraso')), tone: 'ok' },
        { icon: '✕', label: 'Faltas', value: String(cuenta('falta')), tone: cuenta('falta') ? 'danger' : undefined },
        { icon: '📄', label: 'Justificadas', value: String(cuenta('justificada')) },
        { icon: '⏳', label: 'Sin pasar', value: String(sinPasar), tone: sinPasar ? 'warn' : 'ok' },
      ])}
      ${
        alumnos.length
          ? `<div class="roll">${alumnos
              .map((a) => {
                const estado = estadoDe(a.id);
                return `
                <article class="roll__row">
                  <div class="roll__who">
                    <span class="roll__name">${esc(a.nombre)}</span>
                    ${a.notasMedicas ? `<span class="roll__warn" title="${esc(a.notasMedicas)}">⚕️ ${esc(a.notasMedicas)}</span>` : ''}
                  </div>
                  <div class="roll__marks">
                    ${Object.entries(ESTADOS_LISTA)
                      .map(
                        ([clave, meta]) => `
                      <button class="mark mark--${esc(meta.tone)} ${estado === clave ? 'is-on' : ''}"
                              data-action="asistencia:mark" data-id="${esc(a.id)}" data-estado="${esc(clave)}"
                              aria-pressed="${estado === clave}" title="${esc(meta.label)}">
                        <span aria-hidden="true">${meta.icon}</span>
                        <span class="mark__label">${esc(meta.label)}</span>
                      </button>`
                      )
                      .join('')}
                  </div>
                </article>`;
              })
              .join('')}</div>`
          : emptyState({
              icon: '🎓', title: `Nadie matriculado en ${clase.nombre}`,
              text: 'Matricula alumnos en esta clase para poder pasar lista.',
              action: { label: 'Matricular alumno', action: 'alumnos:new' },
            })
      }`;
  }

  /* -------------------------------------------------------------- NOTAS -- */

  function renderNotas() {
    const clase = claseActiva();
    const periodo = ui.periodo;

    if (!clase) {
      return `
        ${pageHeader({ title: 'Notas', subtitle: 'Calificaciones por evaluación' })}
        ${emptyState({
          icon: '🏫', title: 'Todavía no hay clases',
          text: 'Crea una clase con sus asignaturas para poder poner notas.',
          action: { label: 'Nueva clase', action: 'clases:new' },
        })}`;
    }

    const asignaturas = clase.asignaturas || [];
    const alumnos = bucket()
      .alumnos.filter((a) => a.claseId === clase.id && a.estado !== 'baja')
      .sort((a, b) => S.compararTexto(a.nombre, b.nombre));
    const notas = bucket().calificaciones.filter((n) => n.claseId === clase.id && n.periodo === periodo);
    const notaDe = (alumnoId, asignatura) =>
      notas.find((n) => n.alumnoId === alumnoId && n.asignatura === asignatura)?.valor;

    const puestas = notas.length;
    const total = alumnos.length * asignaturas.length;
    const media = puestas
      ? (notas.reduce((s, n) => s + Number(n.valor || 0), 0) / puestas).toFixed(1)
      : '—';

    return `
      ${pageHeader({
        title: 'Notas',
        subtitle: `${clase.nombre} · ${asignaturas.length} asignaturas`,
        actions: [
          { label: 'Boletines', action: 'notas:boletin', icon: '🖨️' },
          { label: 'Editar asignaturas', action: 'clases:edit', icon: '✏️' },
        ],
      })}
      ${claseChips()}
      ${filterBar('periodo', [
        { value: '1', label: '1.ª evaluación' },
        { value: '2', label: '2.ª evaluación' },
        { value: '3', label: '3.ª evaluación' },
      ], periodo)}
      ${statGrid([
        { icon: '📊', label: 'Nota media', value: String(media), tone: media !== '—' && Number(media) >= 5 ? 'ok' : media === '—' ? undefined : 'warn' },
        { icon: '✍️', label: 'Notas puestas', value: `${puestas}/${total}` },
        { icon: '🎓', label: 'Alumnos', value: String(alumnos.length) },
        { icon: '📉', label: 'Suspensos', value: String(notas.filter((n) => Number(n.valor) < 5).length), tone: notas.some((n) => Number(n.valor) < 5) ? 'warn' : 'ok' },
      ])}
      ${
        alumnos.length && asignaturas.length
          ? `<div class="table-wrap">
              <table class="grades">
                <thead>
                  <tr>
                    <th scope="col">Alumno</th>
                    ${asignaturas.map((m) => `<th scope="col">${esc(m)}</th>`).join('')}
                    <th scope="col">Media</th>
                  </tr>
                </thead>
                <tbody>
                  ${alumnos
                    .map((a) => {
                      const suyas = asignaturas.map((m) => notaDe(a.id, m)).filter((v) => v !== undefined);
                      const suMedia = suyas.length ? (suyas.reduce((s, v) => s + Number(v), 0) / suyas.length).toFixed(1) : '—';
                      return `
                      <tr>
                        <th scope="row">${esc(a.nombre)}</th>
                        ${asignaturas
                          .map((m) => {
                            const valor = notaDe(a.id, m);
                            const suspenso = valor !== undefined && Number(valor) < 5;
                            return `<td>
                              <button class="grade ${valor === undefined ? 'grade--empty' : suspenso ? 'grade--bad' : 'grade--good'}"
                                      data-action="notas:set" data-id="${esc(a.id)}" data-asignatura="${esc(m)}"
                                      aria-label="Nota de ${esc(a.nombre)} en ${esc(m)}">${valor === undefined ? '–' : esc(String(valor))}</button>
                            </td>`;
                          })
                          .join('')}
                        <td><strong class="num">${esc(suMedia)}</strong></td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
          : emptyState({
              icon: '📊',
              title: asignaturas.length ? `Nadie matriculado en ${clase.nombre}` : 'Esta clase no tiene asignaturas',
              text: asignaturas.length
                ? 'Matricula alumnos en esta clase para poder calificarlos.'
                : 'Añade las asignaturas de la clase para poder poner notas.',
              action: asignaturas.length
                ? { label: 'Matricular alumno', action: 'alumnos:new' }
                : { label: 'Editar asignaturas', action: 'clases:edit' },
            })
      }`;
  }

  /* ------------------------------------------------------------ RECIBOS -- */

  /**
   * Cuotas del colegio. Se emiten por mes y por alumno a partir de la cuota
   * de su ficha, así que dar de alta a un alumno a mitad de curso no obliga a
   * tocar nada más.
   */
  function renderRecibos() {
    const mes = ui.recibosMes;
    const filtro = ui.filters.recibos;
    const delMes = bucket().recibos.filter((r) => r.mes === mes);

    const recibos = (filtro === 'todos' ? delMes : delMes.filter((r) => r.estado !== 'cobrado'))
      .slice()
      .sort((a, b) => S.compararTexto(alumnoName(a.alumnoId), alumnoName(b.alumnoId)));

    const cobrado = delMes.filter((r) => r.estado === 'cobrado');
    const pendiente = delMes.filter((r) => r.estado !== 'cobrado');
    const suma = (lista) => lista.reduce((s, r) => s + Number(r.importe || 0), 0);
    const matriculados = bucket().alumnos.filter((a) => a.estado !== 'baja').length;

    const nombreMes = (() => {
      const [anio, m] = mes.split('-');
      return new Date(Number(anio), Number(m) - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    })();

    /* Los atrasados de OTROS meses, no los de este.

       Es dinero parado: un colegio de 200 alumnos con 30 recibos de 40 €
       atrasados tiene 1.200 € sin cobrar, y nadie los reclama uno a uno. El
       botón junta la tanda. Solo cuenta lo de meses ya pasados: reclamar el
       del mes en curso el día 2 es quedar de agobiado con una familia que
       todavía está en plazo. */
    const porReclamar = Cobrar.recibosPorReclamar();
    const parado = Cobrar.dineroParado();

    return `
      ${pageHeader({
        title: 'Recibos',
        subtitle: S.capitalize(nombreMes),
        actions: [
          { label: 'Emitir los del mes', action: 'recibos:emitir', icon: '＋' },
          porReclamar.length
            ? { label: `Reclamar atrasados (${porReclamar.length})`, action: 'recibos:reclamar-todos', icon: '📲', variant: 'btn--ghost' }
            : null,
        ].filter(Boolean),
      })}
      ${
        porReclamar.length
          ? `<div class="note note--accion">
               <strong>${money(parado)} sin cobrar de meses anteriores.</strong>
               Hay ${porReclamar.length} ${porReclamar.length === 1 ? 'familia' : 'familias'} a las que todavía
               no se ha reclamado. Se avisa a todas de una vez por WhatsApp.
             </div>`
          : ''
      }
      <label class="field field--half" style="margin-bottom:16px">
        <span class="field__label">Mes</span>
        <input type="month" class="field__control" value="${esc(mes)}" data-input="recibos:mes">
      </label>
      ${statGrid([
        { icon: '💶', label: 'Cobrado', value: money(suma(cobrado)), sub: `${cobrado.length} recibos`, tone: 'ok' },
        { icon: '⏰', label: 'Pendiente', value: money(suma(pendiente)), sub: `${pendiente.length} familias`, tone: pendiente.length ? 'warn' : undefined },
        { icon: '🎓', label: 'Matriculados', value: String(matriculados) },
        { icon: '🧮', label: 'Emitidos', value: `${delMes.length}/${matriculados}` },
      ])}
      ${filterBar('recibos', [
        { value: 'pendientes', label: 'Pendientes' },
        { value: 'todos', label: 'Todos' },
      ], filtro)}
      ${listOf(
        recibos,
        (r) => {
          const alumno = bucket().alumnos.find((a) => a.id === r.alumnoId);
          return listRow({
            title: alumnoName(r.alumnoId),
            sub: `${claseName(alumno?.claseId)}${alumno?.tutor ? ` · ${alumno.tutor}` : ''}${alumno?.tutorTelefono ? ` · ${alumno.tutorTelefono}` : ''}`,
            meta: r.estado === 'cobrado'
              ? `Cobrado el ${formatDate(r.cobradoEl)}${r.metodo ? ` · ${S.capitalize(r.metodo)}` : ''}`
              : 'Sin cobrar',
            trailing: `<strong class="row__amount">${esc(money(r.importe))}</strong>`,
            badge: r.estado === 'cobrado'
              ? '<span class="badge badge--ok">Cobrado</span>'
              : '<span class="badge badge--warn">Pendiente</span>',
            actions: [
              r.estado !== 'cobrado' && { icon: '💶', label: 'Marcar cobrado', action: 'recibos:cobrar', id: r.id, tone: 'ok' },
              r.estado !== 'cobrado' && alumno?.tutorTelefono && { icon: '📲', label: 'Recordar por WhatsApp', action: 'recibos:whatsapp', id: r.id },
              { icon: '🗑️', label: 'Eliminar', action: 'recibos:delete', id: r.id, tone: 'danger' },
            ],
          });
        },
        {
          icon: '🧮',
          title: filtro === 'pendientes' ? 'Nada pendiente este mes' : 'Sin recibos este mes',
          text: 'Al emitir los del mes se crea un recibo por alumno con la cuota de su ficha.',
          action: { label: 'Emitir los del mes', action: 'recibos:emitir' },
        }
      )}`;
  }

  /* --- Parque de dispositivos (Synkra) ------------------------------------ */

  /**
   * Todas las tablets de todos los clientes, en una sola pantalla.
   *
   * Es el cuaderno que hoy se lleva a mano: qué aparato tiene cada negocio, con
   * su número de serie para la garantía, cuándo se vio por última vez y si
   * alguno está dado por perdido. Cada tablet se da de alta sola en cuanto
   * abre la aplicación, así que la lista se mantiene sin trabajo de nadie.
   */
  function renderParque() {
    const porNegocio = Store.data.businesses
      .map((negocio) => ({
        negocio,
        aparatos: (Store.data.businessData[negocio.id]?.dispositivos || []).filter((d) => d && d.id),
      }))
      .filter((x) => x.aparatos.length);

    const total = porNegocio.reduce((n, x) => n + x.aparatos.length, 0);
    const perdidos = porNegocio.reduce((n, x) => n + x.aparatos.filter((d) => d.perdido).length, 0);
    const sinSerie = porNegocio.reduce((n, x) => n + x.aparatos.filter((d) => !d.serie).length, 0);

    /* Lo que ha fallado en casa de los clientes, de todos los negocios juntos.
       Va en esta pantalla y no en una nueva porque un error sin saber en qué
       tablet pasó no sirve de nada: se miran juntos o no se miran. */
    const averias = Store.data.businesses
      .flatMap((negocio) =>
        (Store.data.businessData[negocio.id]?.incidencias || [])
          .filter((i) => i && !i.resuelta)
          .map((i) => ({ ...i, negocio }))
      )
      .sort((a, b) => String(b.ultimaEl).localeCompare(String(a.ultimaEl)))
      .slice(0, 15);

    const hace = (iso) => {
      if (!iso) return 'nunca';
      const dias = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
      if (!Number.isFinite(dias)) return 'nunca';
      return dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${dias} días`;
    };

    return `
      ${pageHeader({ title: 'Dispositivos', subtitle: 'Todas las tablets entregadas, por negocio' })}
      ${statGrid([
        { icon: '📱', label: 'Tablets dadas de alta', value: String(total) },
        { icon: '🏢', label: 'Negocios con aparatos', value: String(porNegocio.length) },
        {
          icon: '🔖', label: 'Sin número de serie', value: String(sinSerie),
          sub: sinSerie ? 'Apúntalos para la garantía' : 'Todos apuntados',
          tone: sinSerie ? 'warn' : 'ok',
        },
        {
          icon: '🚨', label: 'Dadas por perdidas', value: String(perdidos),
          tone: perdidos ? 'danger' : 'ok',
        },
      ])}
      ${
        averias.length
          ? `<section class="panel">
              <div class="panel__head">
                <h3 class="panel__title">Fallos en casa de los clientes</h3>
                <span class="panel__hint">Los apunta la propia tablet. Sin datos del negocio</span>
              </div>
              ${listOf(averias, (i) =>
                listRow({
                  title: esc(i.mensaje || 'Error sin mensaje'),
                  sub: `${esc(i.negocio.name)} · ${esc(i.aparatoNombre || i.aparato || 'aparato desconocido')}`,
                  meta: `${esc(i.pantalla || '')}${i.version ? ` · v${esc(i.version)}` : ''} · ${hace(i.ultimaEl)}${
                    Number(i.veces) > 1 ? ` · ${i.veces} veces` : ''
                  }`,
                  badge: Number(i.veces) > 3 ? '<span class="badge badge--danger">Se repite</span>' : '',
                  actions: [{ icon: '✅', label: 'Dar por arreglado', action: 'parque:incidencia-ok', id: i.id }],
                })
              )}
            </section>`
          : ''
      }
      ${
        porNegocio.length
          ? porNegocio
              .map(
                ({ negocio, aparatos }) => `
          <section class="panel">
            <h3 class="panel__title">${esc(negocio.name)} <span class="panel__hint">${esc(negocio.code)}</span></h3>
            ${listOf(
              aparatos,
              (d) =>
                listRow({
                  title: d.nombre || 'Tablet sin nombre',
                  sub: [d.modelo, d.sistema, d.pantalla].filter(Boolean).join(' · ') || 'Sin ficha técnica',
                  meta: `${d.serie ? `N.º de serie ${d.serie}` : '⚠️ sin número de serie'} · visto ${hace(d.vistoEl || d.ultima?.at)}${
                    d.appVersion ? ` · v${d.appVersion}` : ''
                  }`,
                  badge: [
                    d.perdido ? '<span class="badge badge--danger">Perdida</span>' : '',
                    d.orden === 'bloquear' ? '<span class="badge badge--danger">Bloqueada</span>' : '',
                    // Que se vea si la orden ha LLEGADO o sigue de camino. Un
                    // aparato apagado o sin línea no obedece hasta que vuelva,
                    // y quien la dio necesita saberlo.
                    d.orden && !d.ordenCumplidaAt ? '<span class="badge badge--warn">Orden pendiente</span>' : '',
                    // Que el cliente haya dicho que no es información, no un
                    // fallo: significa que hay que llamarle, no reintentar.
                    d.ordenPermiso === 'no' ? '<span class="badge badge--warn">Permiso denegado</span>' : '',
                  ].filter(Boolean).join(' '),
                  actions: [
                    d.ultima && {
                      icon: '📍', label: 'Ver en el mapa', action: 'parque:mapa', id: d.id,
                    },
                    { icon: '🩺', label: 'Pedir parte de estado', action: 'parque:diagnostico', id: d.id },
                    d.ordenResultado && {
                      icon: '📄', label: 'Ver el último parte', action: 'parque:ver-parte', id: d.id,
                    },
                    { icon: '🔄', label: 'Forzar sincronización', action: 'parque:resincronizar', id: d.id },
                    { icon: '🧹', label: 'Vaciar caché y recargar', action: 'parque:vaciar-cache', id: d.id },
                    d.orden === 'bloquear'
                      ? { icon: '🔓', label: 'Desbloquear', action: 'parque:desbloquear', id: d.id }
                      : { icon: '🔒', label: 'Bloquear', action: 'parque:bloquear', id: d.id, tone: 'danger' },
                    { icon: '🚪', label: 'Cerrar sesión', action: 'parque:cerrar-sesion', id: d.id },
                    { icon: '🧨', label: 'Borrar datos', action: 'parque:borrar', id: d.id, tone: 'danger' },
                    { icon: d.perdido ? '✅' : '🔎', label: d.perdido ? 'Ya apareció' : 'Marcar perdida',
                      action: 'parque:perdido', id: d.id },
                  ].filter(Boolean),
                }),
              { icon: '📱', title: 'Sin aparatos', text: '' }
            )}
          </section>`
              )
              .join('')
          : emptyState({
              icon: '📱',
              title: 'Todavía no hay tablets dadas de alta',
              text: 'Cada tablet aparece aquí sola en cuanto abre SynkraOS con el negocio configurado.',
            })
      }`;
  }

  /**
   * Una línea de comanda tal y como la lee el cocinero.
   *
   * La nota va en su propia línea y resaltada, no entre paréntesis detrás del
   * nombre: en una pantalla colgada a dos metros, «Hamburguesa (sin tomate)»
   * se lee como «Hamburguesa» y el plato sale mal.
   */
  function lineaComanda(item, etiqueta = '×') {
    const cuantos = item.cantidad ?? item.quantity ?? 1;
    return `<li>
      <b>${esc(cuantos)}${etiqueta}</b> ${esc(item.nombre)}
      ${item.nota ? `<span class="comanda__nota">${esc(item.nota)}</span>` : ''}
      ${alergenosLinea(item)}
    </li>`;
  }

  /**
   * Los alérgenos de una línea, para la pantalla de cocina.
   *
   * Van con el nombre escrito y no solo con el icono: a dos metros un 🥛 y un
   * 🌾 se confunden, y aquí equivocarse no es servir un plato raro — es una
   * urgencia médica. El icono ayuda a localizarlos rápido, la palabra es la
   * que manda.
   */
  function alergenosLinea(item) {
    const lista = Store.alergenosDe(item);
    if (!lista.length) return '';
    return `<span class="comanda__alergenos" role="note" aria-label="Contiene alérgenos">
      ${lista.map((a) => `<span class="alergeno">${a.icono} ${esc(a.nombre)}</span>`).join('')}
    </span>`;
  }

  /**
   * Las líneas de una comanda agrupadas por pase.
   *
   * Una cocina no trabaja por orden de llegada: saca los entrantes de todas
   * las mesas, luego los principales. Con la comanda en una lista plana, el
   * cocinero tenía que ir separando mentalmente qué era de cada pase en cada
   * ticket, y ahí es donde se cuelan los errores en un servicio con prisa.
   *
   * Los grupos vacíos no se pintan, y si toda la comanda es de un solo pase no
   * se pinta ninguna cabecera: no hay nada que separar.
   */
  function porTiempos(items, etiqueta = '×') {
    const lista = items || [];
    if (!lista.length) return '';

    const grupos = new Map();
    for (const item of lista) {
      const clave = Store.TIEMPOS[item.tiempo] ? item.tiempo : Store.TIEMPO_POR_DEFECTO;
      if (!grupos.has(clave)) grupos.set(clave, []);
      grupos.get(clave).push(item);
    }

    if (grupos.size === 1) {
      return `<ul class="ticket-card__items">${lista.map((i) => lineaComanda(i, etiqueta)).join('')}</ul>`;
    }

    return [...grupos.entries()]
      .sort((a, b) => Store.TIEMPOS[a[0]].orden - Store.TIEMPOS[b[0]].orden)
      .map(([clave, suyos]) => {
        const tiempo = Store.TIEMPOS[clave];
        return `
          <div class="pase">
            <p class="pase__titulo">${tiempo.icono} ${esc(tiempo.nombre)}</p>
            <ul class="ticket-card__items">${suyos.map((i) => lineaComanda(i, etiqueta)).join('')}</ul>
          </div>`;
      })
      .join('');
  }

  /**
   * Versión compacta, solo iconos, para el TPV.
   *
   * En caja no hacen falta los nombres: quien tiene que leerlos es la cocina,
   * y ahí sí van escritos. Con los catorce nombres completos la línea del
   * ticket se estiraba a cuatro renglones y dejaba de poder leerse de un
   * vistazo, que es justo para lo que sirve un TPV. El nombre sigue disponible
   * en el título, para quien tenga que decírselo a un cliente.
   */
  function alergenosIconos(producto) {
    const lista = Store.alergenosDe(producto);
    if (!lista.length) return '';
    const nombres = lista.map((a) => a.nombre).join(', ');
    return `<span class="pos-product__alergenos" title="Contiene ${esc(nombres)}"
                  aria-label="Contiene ${esc(nombres)}">${lista.map((a) => a.icono).join('')}</span>`;
  }

  /* --- Panel Synkra ------------------------------------------------------- */

  function renderNegocios() {
    const negocios = Store.data.businesses;
    // El `v &&` no sobra: basta un hueco en la lista de ventas de un solo
    // negocio (una versión anterior, algo llegado por la sincronización) para
    // que el panel de todos los negocios deje de abrirse.
    const totalVentas = Object.values(Store.data.businessData).reduce(
      (sum, b) => sum + (b.ventas || []).reduce((acc, v) => acc + (v ? Number(v.importe || 0) : 0), 0),
      0
    );

    return `
      ${pageHeader({
        title: 'Negocios',
        subtitle: 'Panel global de Synkra',
        actions: [{ label: 'Crear negocio', action: 'negocios:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '🏢', label: 'Negocios', value: String(negocios.length) },
        { icon: '👥', label: 'Usuarios de negocio', value: String(Store.data.users.length) },
        { icon: '🛡️', label: 'Equipo Synkra', value: String(Store.data.synkraUsers.length) },
        { icon: '💶', label: 'Facturación agregada', value: money(totalVentas), tone: 'ok' },
      ])}
      ${listOf(
        negocios,
        (b) => {
          const users = Store.data.users.filter((u) => u.businessId === b.id);
          const type = Store.BUSINESS_TYPES[b.type] || { label: b.type, icon: '🏢' };
          return listRow({
            title: `${type.icon} ${b.name}`,
            sub: `${b.code} · ${type.label} · ${b.modules.length} módulos`,
            meta: `${b.address} · ${users.length} usuarios`,
            actions: [
              { icon: '🔑', label: 'Entrar como este negocio', action: 'negocios:impersonate', id: b.id },
              { icon: '🧩', label: 'Editar módulos', action: 'negocios:modules', id: b.id },
              { icon: '🗑️', label: 'Eliminar', action: 'negocios:delete', id: b.id, tone: 'danger' },
            ],
          });
        },
        { icon: '🏢', title: 'Sin negocios', text: 'Crea el primer negocio para empezar.', action: { label: 'Crear negocio', action: 'negocios:new' } }
      )}

      ${section(
        'Equipo Synkra',
        listOf(
          Store.data.synkraUsers,
          (u) => {
            const esDueno = Store.cuentaPropietaria(u);
            return listRow({
              title: `${u.name}${u.id === Store.user.id ? ' (tú)' : ''}`,
              sub: u.email,
              badge: esDueno
                ? '<span class="badge badge--ok">Propietario</span>'
                : '<span class="badge badge--info">Admin Synkra</span>',
              // Solo el propietario da de baja, y su propia cuenta no se toca.
              actions: [
                Store.esPropietario() &&
                  !esDueno &&
                  u.id !== Store.user.id && { icon: '🗑️', label: 'Eliminar', action: 'synkra:delete-user', id: u.id, tone: 'danger' },
              ],
            });
          },
          { icon: '🛡️', title: 'Sin administradores' }
        ),
        Store.esPropietario()
          ? `<button class="btn btn--ghost btn--sm" data-action="synkra:new-user">＋ Nuevo admin</button>`
          : `<p class="panel__text panel__text--dim">Dar de alta o de baja administradores es cosa del propietario.</p>`
      )}`;
  }

  /**
   * Emisión de licencias. Solo el equipo de Synkra llega aquí: la clave
   * privada de firma vive en este equipo y nunca se distribuye.
   */
  /**
   * Catálogo de planes. Cada plan es una plantilla: define qué módulos
   * concede, cuántos dispositivos y cuánto dura por defecto. Lo que se firma
   * en cada licencia es una copia de esas condiciones, así que editar un plan
   * nunca cambia lo ya entregado a un cliente.
   */
  function planCatalog(planes, emitidas) {
    const usos = (id) => emitidas.filter((l) => l.plan === id).length;

    const tarjetas = planes.length
      ? `<div class="plan-grid">${planes
          .map((plan) => {
            const modulos = plan.modules
              ? plan.modules
                  .map((key) => Store.MODULE_CATALOG[key]?.name)
                  .filter(Boolean)
                  .join(', ')
              : 'Todos los módulos del negocio';
            const enUso = usos(plan.id);
            return `
              <article class="plan-card plan-card--${esc(plan.tone)}">
                <header class="plan-card__head">
                  <span class="plan-card__icon" aria-hidden="true">${esc(plan.icon)}</span>
                  <div>
                    <h4 class="plan-card__name">${esc(plan.label)}</h4>
                    <p class="plan-card__id">${esc(plan.id)}</p>
                  </div>
                  <span class="badge badge--${esc(plan.tone)}">${
                    plan.precio > 0
                      ? esc(License.esCompra(plan) ? money(plan.precio) : `${money(plan.precio)}/mes`)
                      : 'Gratis'
                  }</span>
                </header>
                ${plan.description ? `<p class="plan-card__text">${esc(plan.description)}</p>` : ''}
                ${plan.pitch ? `<p class="plan-card__pitch">${esc(plan.pitch)}</p>` : ''}
                <dl class="plan-card__specs">
                  <div><dt>Licencia</dt><dd>${plan.days > 0 ? `${plan.days} días` : 'Perpetua'}</dd></div>
                  <div><dt>Dispositivos</dt><dd>${plan.devices}</dd></div>
                  <div><dt>${License.esCompra(plan) ? 'Soporte/año' : 'Alta'}</dt><dd>${
                    License.esCompra(plan)
                      ? plan.soporte > 0
                        ? esc(money(plan.soporte))
                        : '—'
                      : plan.alta > 0
                      ? esc(money(plan.alta))
                      : '—'
                  }</dd></div>
                  <div><dt>Emitidas</dt><dd>${enUso}</dd></div>
                </dl>
                <p class="plan-card__modules">${esc(modulos)}</p>
                <div class="plan-card__actions">
                  <button class="btn btn--ghost btn--sm" data-action="planes:edit" data-id="${esc(plan.id)}">Editar</button>
                  <button class="btn btn--ghost btn--sm" data-action="planes:duplicate" data-id="${esc(plan.id)}">Duplicar</button>
                  <button class="btn btn--ghost btn--sm plan-card__danger" data-action="planes:delete" data-id="${esc(plan.id)}">Borrar</button>
                </div>
              </article>`;
          })
          .join('')}</div>`
      : `<p class="panel__text">No hay ningún plan en el catálogo. Crea uno para poder emitir licencias.</p>`;

    return section(
      'Planes',
      `<p class="panel__text">
        Las plantillas con las que emites. Cada licencia se firma con los módulos y los
        dispositivos del plan, así que un plan no es una etiqueta: es el límite real que
        aplica la app en la tablet del cliente.
      </p>
      ${tarjetas}
      <div class="panel__actions">
        <button class="btn btn--primary btn--sm" data-action="planes:new">＋ Nuevo plan</button>
        <button class="btn btn--ghost btn--sm" data-action="planes:reset">Restaurar los de fábrica</button>
      </div>`
    );
  }

  /**
   * Los importes que no dependen del plan. Es lo que hace que el precio final
   * dependa de lo que pida cada cliente.
   */
  function extrasPanel() {
    const t = Store.data.tarifa;
    const fila = (etiqueta, valor) =>
      `<div><dt>${esc(etiqueta)}</dt><dd>${esc(valor)}</dd></div>`;

    return section(
      'Extras',
      `<p class="panel__text">
        Se parte del precio del plan y se suma lo que pidan de más. Al hacer un presupuesto
        estos importes salen ya aplicados.
      </p>
      <dl class="extras-grid">
        ${fila('Dispositivo adicional', money(t.dispositivoExtra))}
        ${fila('Módulo suelto', money(t.moduloExtra))}
        ${fila('Instalación en el local', money(t.instalacion))}
        ${fila('Formación por hora', money(t.formacionHora))}
        ${fila('Soporte incluido', `${t.soporteIncluidoMeses} meses`)}
        ${fila('Pago adelantado', `−${t.descuentoAnualPct} %`)}
      </dl>
      <div class="panel__actions">
        <button class="btn btn--ghost btn--sm" data-action="tarifa:edit">Editar extras</button>
        <button class="btn btn--ghost btn--sm" data-action="tarifa:reset">Restaurar</button>
      </div>`
    );
  }

  /**
   * Los tres papeles con los que se vende. No dependen de la clave de firma,
   * así que se pueden imprimir desde el primer día.
   */
  function salesDocs() {
    return section(
      'Documentos para vender',
      `<p class="panel__text">
        Se abren en una ventana aparte con el botón de imprimir. En el diálogo del sistema,
        «Guardar como PDF» está ahí mismo: sirve tanto para papel como para mandarlo por correo.
      </p>
      <div class="panel__actions">
        <button class="btn btn--primary btn--sm" data-action="tarifa:cartel">💶 Cartel de precios</button>
        <button class="btn btn--ghost btn--sm" data-action="tarifa:print">📋 Tarifa y comparativa</button>
        <button class="btn btn--ghost btn--sm" data-action="propuesta:new">💼 Propuesta para un negocio</button>
        <button class="btn btn--ghost btn--sm" data-action="contrato:print">✍️ Contrato para firmar</button>
        <button class="btn btn--ghost btn--sm" data-action="permiso:pedir">🔓 Pedir permiso por el chat</button>
        <button class="btn btn--ghost btn--sm" data-action="autorizacion:print">🖨️ Autorización en papel</button>
      </div>
      <p class="note">El contrato se rellena en la propia ventana antes de imprimir: los huecos
      amarillos (NIF, domicilio, IBAN, localidad) se escriben haciendo clic encima.</p>
      <p class="note">⚠️ El contrato es una plantilla de trabajo, no un documento revisado por un
      abogado. Antes de usarlo con el primer cliente, que le eche un ojo un profesional.</p>`
    );
  }

  function renderLicencias() {
    const tieneClave = License.hasSigningKey();
    const publica = License.getPublicKey();
    const emitidas = Store.data.licencias || [];
    const planes = Store.data.planes || [];

    if (!tieneClave) {
      return `
        ${pageHeader({ title: 'Licencias', subtitle: 'Firma digital de Synkra' })}
        ${section(
          'Primer paso: crear la clave de firma',
          `<p class="panel__text">
            Aún no hay clave de firma en este equipo. Al generarla se crea una pareja de claves:
            la privada se queda aquí y sirve para emitir licencias; la pública se incrusta en la
            aplicación y solo sirve para comprobarlas.
          </p>
          <p class="note">Guarda una copia de la clave privada en lugar seguro. Si la pierdes, no podrás emitir ni renovar licencias, y habrá que reinstalar la clave pública en todos los dispositivos.</p>
          <div class="panel__actions">
            <button class="btn btn--primary" data-action="licencias:genkey">🔑 Generar clave de firma</button>
            <button class="btn btn--ghost" data-action="licencias:importkey">Importar clave existente</button>
          </div>`
        )}
        ${planCatalog(planes, emitidas)}
        ${extrasPanel()}
        ${salesDocs()}`;
    }

    return `
      ${pageHeader({
        title: 'Licencias',
        subtitle: 'Emisión y control de instalaciones',
        actions: [{ label: 'Emitir licencia', action: 'licencias:issue', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '🔑', label: 'Clave de firma', value: 'Activa', sub: 'ECDSA P-256', tone: 'ok' },
        { icon: '📜', label: 'Licencias emitidas', value: String(emitidas.length) },
        { icon: '🧩', label: 'Planes en catálogo', value: String(planes.length) },
        {
          icon: '⏳', label: 'Caducan en 30 días',
          value: String(emitidas.filter((l) => {
            if (!l.expiresAt) return false;
            const dias = Math.ceil((new Date(l.expiresAt) - Date.now()) / 86400000);
            return dias >= 0 && dias <= 30;
          }).length),
          tone: 'warn',
        },
      ])}
      ${planCatalog(planes, emitidas)}
      ${extrasPanel()}
      ${listOf(
        [...emitidas].sort((a, b) => String(b.issuedAt).localeCompare(a.issuedAt)),
        (l) => {
          const dias = l.expiresAt ? Math.ceil((new Date(l.expiresAt) - Date.now()) / 86400000) : null;
          const badge = dias === null
            ? '<span class="badge badge--info">Perpetua</span>'
            : dias < 0
            ? `<span class="badge badge--danger">Caducada hace ${Math.abs(dias)} d</span>`
            : dias <= 30
            ? `<span class="badge badge--warn">Caduca en ${dias} d</span>`
            : `<span class="badge badge--ok">${dias} días</span>`;
          const alcance = Array.isArray(l.modules) ? `${l.modules.length} módulos` : 'todos los módulos';
          return listRow({
            title: l.businessName,
            sub: `${l.businessId} · ${l.planLabel || l.plan} · ${alcance} · ${l.devices} ${l.devices === 1 ? 'dispositivo' : 'dispositivos'}${l.notes ? ` · ${l.notes}` : ''}`,
            meta: `Emitida el ${formatDate(String(l.issuedAt).slice(0, 10))}${l.expiresAt ? ` · vence el ${formatDate(String(l.expiresAt).slice(0, 10))}` : ' · sin caducidad'}`,
            badge,
            actions: [
              { icon: '⬇️', label: 'Descargar de nuevo', action: 'licencias:download', id: l.id },
              { icon: '🔄', label: 'Renovar', action: 'licencias:renew', id: l.id, tone: 'ok' },
              { icon: '🗑️', label: 'Borrar del registro', action: 'licencias:delete', id: l.id, tone: 'danger' },
            ],
          });
        },
        {
          icon: '📜', title: 'Sin licencias emitidas',
          text: 'Emite una licencia, descarga el archivo e instálalo en la tablet del cliente.',
          action: { label: 'Emitir licencia', action: 'licencias:issue' },
        }
      )}
      ${salesDocs()}
      ${section(
        'Clave pública',
        `<p class="panel__text">Esta es la clave que llevan los dispositivos para comprobar las licencias. No sirve para emitirlas, así que puede distribuirse sin riesgo.</p>
         <pre class="code-block">${esc(JSON.stringify(publica, null, 2))}</pre>
         <div class="panel__actions">
           <button class="btn btn--ghost" data-action="licencias:exportkey">Exportar clave privada</button>
         </div>`
      )}`;
  }

  /* ==================== SYNKRA: LA EMPRESA POR DENTRO ==================== */

  const synkra = () => Store.synkra;
  const businessName = (id) => Store.data.businesses.find((b) => b.id === id)?.name || 'Negocio eliminado';

  /** Días que faltan para una fecha; negativo si ya pasó. */
  const daysTo = (iso) => (iso ? Math.ceil((new Date(iso) - Date.now()) / 86400000) : null);

  /**
   * Avisos que exigen acción. Se calculan al vuelo en lugar de almacenarse:
   * un aviso guardado se queda obsoleto en cuanto cambia el dato que lo causó.
   */
  function computeAlertas() {
    const alertas = [];

    for (const licencia of Store.data.licencias) {
      const dias = daysTo(licencia.expiresAt);
      if (dias === null) continue;
      if (dias < 0) {
        alertas.push({ tone: 'danger', icon: '🔒', titulo: `Licencia caducada · ${licencia.businessName}`, detalle: `Venció hace ${Math.abs(dias)} días`, accion: 'nav:licencias' });
      } else if (dias <= 30) {
        alertas.push({ tone: 'warn', icon: '⏳', titulo: `Licencia por renovar · ${licencia.businessName}`, detalle: `Caduca en ${dias} días`, accion: 'nav:licencias' });
      }
    }

    const existe = (id) => Store.data.businesses.some((b) => b.id === id);

    for (const factura of synkra().facturas) {
      if (factura.estado === 'cobrada' || !existe(factura.businessId)) continue;
      const dias = daysTo(factura.vencimiento);
      if (dias !== null && dias < 0) {
        alertas.push({ tone: 'danger', icon: '💸', titulo: `Factura vencida · ${businessName(factura.businessId)}`, detalle: `${factura.numero} · ${money(factura.importe)} · ${Math.abs(dias)} días de retraso`, accion: 'nav:facturacion' });
      }
    }

    for (const contrato of synkra().contratos) {
      if (!existe(contrato.businessId)) continue;
      const dias = daysTo(contrato.fin);
      if (contrato.estado === 'activo' && dias !== null && dias >= 0 && dias <= 45) {
        alertas.push({ tone: 'warn', icon: '📄', titulo: `Contrato por renovar · ${businessName(contrato.businessId)}`, detalle: `Termina en ${dias} días`, accion: 'nav:contratosSynkra' });
      }
    }

    for (const business of Store.data.businesses) {
      if (!Store.data.licencias.some((l) => l.businessId === business.id)) {
        alertas.push({ tone: 'warn', icon: '🔑', titulo: `Sin licencia · ${business.name}`, detalle: 'El negocio no podrá entrar si el control de licencias está activo', accion: 'nav:licencias' });
      }
      const bucket = Store.data.businessData[business.id];
      /*
         La última venta es la de FECHA más alta, no la última de la lista.

         Dos motivos. Uno: al juntar lo que llega de otro aparato el orden es
         el de llegada, no el cronológico, así que un negocio que ha vendido
         esta mañana podía leerse como que lleva semanas parado y saltaba un
         aviso de «cliente inactivo» que no era verdad. Y dos: un hueco al
         final de la lista —que aquí al lado ya se contempla como algo que
         pasa— tiraba la pantalla de Alertas entera con un error.
      */
      const fechasDeVenta = (bucket?.ventas || []).map((v) => v?.fecha).filter(Boolean);
      const ultimaVenta = fechasDeVenta.length ? fechasDeVenta.reduce((a, b) => (a > b ? a : b)) : null;
      if (ultimaVenta) {
        const inactivo = Math.floor((Date.now() - new Date(ultimaVenta)) / 86400000);
        if (inactivo > 21) {
          alertas.push({ tone: 'warn', icon: '😴', titulo: `Cliente inactivo · ${business.name}`, detalle: `Sin ventas desde hace ${inactivo} días`, accion: 'nav:negocios' });
        }
      }
    }

    const orden = { danger: 0, warn: 1, info: 2 };
    return alertas.sort((a, b) => orden[a.tone] - orden[b.tone]);
  }

  /* --- Panel interno --------------------------------------------------- */

  function renderPanelSynkra() {
    const negocios = Store.data.businesses;
    const facturas = synkra().facturas;
    const mes = S.today().slice(0, 7);

    // El negocio es de venta: lo que manda es cuánto se ha vendido en el año,
    // no una cuota mensual. La cuota solo cuenta si algún cliente la tiene.
    const contratos = synkra().contratos;
    const anio = S.today().slice(0, 4);
    const vendidoAnio = contratos
      .filter((c) => c.modalidad !== 'cuota' && String(c.inicio).startsWith(anio))
      .reduce((sum, c) => sum + (Number(c.precio ?? c.alta) || 0), 0);
    const mrr = contratos
      .filter((c) => c.estado === 'activo' && c.modalidad === 'cuota')
      .reduce((sum, c) => sum + (Number(c.cuota) || 0), 0);
    const mantenimiento = contratos
      .filter((c) => c.estado === 'activo' && c.modalidad !== 'cuota')
      .reduce((sum, c) => sum + (Number(c.soporte) || 0), 0);
    const cobradoMes = facturas.filter((f) => f.estado === 'cobrada' && String(f.fecha).startsWith(mes)).reduce((sum, f) => sum + Number(f.importe || 0), 0);
    const pendiente = facturas.filter((f) => f.estado !== 'cobrada').reduce((sum, f) => sum + Number(f.importe || 0), 0);
    const alertas = computeAlertas();

    const embudo = ['nuevo', 'contactado', 'demo', 'propuesta', 'ganado', 'perdido'];
    const leads = synkra().leads;

    return `
      ${pageHeader({ title: 'Panel Synkra', subtitle: 'La empresa de un vistazo' })}
      ${statGrid([
        { icon: '💰', label: `Vendido en ${anio}`, value: money(vendidoAnio), sub: 'Licencias entregadas', tone: 'ok' },
        mrr > 0
          ? { icon: '🔁', label: 'Cuotas mensuales', value: money(mrr), sub: 'Clientes por suscripción' }
          : { icon: '🔧', label: 'Mantenimiento anual', value: money(mantenimiento), sub: 'Contratado y activo' },
        { icon: '🏢', label: 'Clientes', value: String(negocios.length), sub: `${Store.data.users.length} usuarios` },
        { icon: '⏰', label: 'Pendiente de cobro', value: money(pendiente), sub: `${money(cobradoMes)} cobrado este mes`, tone: pendiente ? 'warn' : undefined },
      ])}

      ${(() => {
        /* Lo tuyo de hoy, nada más entrar.

           Es media docena de líneas y es lo que hace que una agenda sirva:
           una que hay que acordarse de ir a mirar acaba sin mirarse, y
           entonces da igual lo bien hecha que esté. Solo sale si hay algo —un
           panel con un hueco vacío que dice «nada» es ruido. */
        const hoy = Avisos.todo({ desde: S.today(), hasta: S.today() }).filter((a) => !a.hecho);
        const tarde = Avisos.atrasados();
        if (!hoy.length && !tarde.length) return '';

        return section(
          tarde.length ? `Hoy · y ${tarde.length} sin hacer de días pasados` : 'Lo tuyo de hoy',
          listOf(
            [...tarde, ...hoy].slice(0, 6),
            (a) =>
              listRow({
                title: `${a.esVencimiento ? '⏳' : Avisos.TIPOS[a.tipo]?.icono || '📌'} ${esc(a.titulo)}`,
                sub: [a.fecha < S.today() ? formatDate(a.fecha) : a.hora || 'Todo el día', a.notas]
                  .filter(Boolean).join(' · '),
                badge: a.fecha < S.today() ? '<span class="badge badge--danger">Se pasó</span>' : '',
                actions: [{ icon: '📅', label: 'Abrir el calendario', action: 'nav:calendario', id: '' }],
              }),
            { icon: '📭', title: '', text: '' }
          )
        );
      })()}

      <div class="quick-actions">
        <button class="quick-action" data-action="crm:new"><span class="quick-action__icon">🎯</span><span class="quick-action__label">Nuevo lead</span></button>
        <button class="quick-action" data-action="facturacion:new"><span class="quick-action__icon">🧾</span><span class="quick-action__label">Emitir factura</span></button>
        <button class="quick-action" data-action="negocios:new"><span class="quick-action__icon">🏢</span><span class="quick-action__label">Alta de negocio</span></button>
        <button class="quick-action" data-action="licencias:issue"><span class="quick-action__icon">🔑</span><span class="quick-action__label">Emitir licencia</span></button>
      </div>

      <div class="grid-2">
        ${section(
          'Avisos que requieren acción',
          listOf(
            alertas.slice(0, 6),
            (a) =>
              listRow({
                title: `${a.icon} ${a.titulo}`,
                sub: a.detalle,
                badge: `<span class="badge badge--${a.tone}">${a.tone === 'danger' ? 'Urgente' : 'Atención'}</span>`,
              }),
            { icon: '✅', title: 'Todo en orden', text: 'Ni licencias por vencer ni facturas pendientes.' }
          ),
          alertas.length > 6 ? `<button class="link-btn" data-action="nav:alertas">Ver ${alertas.length}</button>` : ''
        )}
        ${section(
          'Embudo comercial',
          leads.length
            ? `<div class="funnel">
                ${embudo
                  .map((etapa) => {
                    const items = leads.filter((l) => l.estado === etapa);
                    const valor = items.reduce((sum, l) => sum + (Number(l.valor) || 0), 0);
                    return `<div class="funnel__row">
                      <span class="funnel__stage">${esc(S.capitalize(etapa))}</span>
                      <span class="funnel__bar"><i style="width:${leads.length ? (items.length / leads.length) * 100 : 0}%"></i></span>
                      <span class="funnel__count">${items.length}</span>
                      <span class="funnel__value">${esc(money(valor))}</span>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : emptyState({ icon: '🎯', title: 'Sin oportunidades', text: 'Registra tus contactos comerciales para seguirlos.', action: { label: 'Nuevo lead', action: 'crm:new' } }),
          `<button class="link-btn" data-action="nav:crm">Ver CRM</button>`
        )}
      </div>`;
  }

  /* --- CRM ------------------------------------------------------------- */

  const LEAD_STAGES = [
    { value: 'nuevo', label: 'Nuevo', tone: 'muted' },
    { value: 'contactado', label: 'Contactado', tone: 'info' },
    { value: 'demo', label: 'Demo hecha', tone: 'info' },
    { value: 'propuesta', label: 'Propuesta enviada', tone: 'warn' },
    { value: 'ganado', label: 'Ganado', tone: 'ok' },
    { value: 'perdido', label: 'Perdido', tone: 'danger' },
  ];

  function renderCrm() {
    const filter = ui.filters.crm;
    const all = [...synkra().leads].sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
    const leads = filter === 'all' ? all : filter === 'abiertos' ? all.filter((l) => !['ganado', 'perdido'].includes(l.estado)) : all.filter((l) => l.estado === filter);

    const abiertos = all.filter((l) => !['ganado', 'perdido'].includes(l.estado));
    const ganados = all.filter((l) => l.estado === 'ganado');
    const tasa = all.length ? Math.round((ganados.length / all.length) * 100) : 0;

    return `
      ${pageHeader({
        title: 'CRM',
        subtitle: 'Oportunidades comerciales y seguimiento',
        actions: [{ label: 'Nuevo lead', action: 'crm:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '🎯', label: 'Oportunidades abiertas', value: String(abiertos.length), sub: money(abiertos.reduce((s, l) => s + (Number(l.valor) || 0), 0)) },
        { icon: '🏆', label: 'Ganados', value: String(ganados.length), sub: `${tasa}% de conversión`, tone: 'ok' },
        { icon: '📞', label: 'Sin contactar', value: String(all.filter((l) => l.estado === 'nuevo').length), tone: all.some((l) => l.estado === 'nuevo') ? 'warn' : undefined },
        { icon: '💶', label: 'Valor en cartera', value: money(abiertos.reduce((s, l) => s + (Number(l.valor) || 0), 0)) },
      ])}
      ${filterBar('crm', [
        { value: 'abiertos', label: 'Abiertos' },
        ...LEAD_STAGES.map((s) => ({ value: s.value, label: s.label })),
        { value: 'all', label: 'Todos' },
      ], filter)}
      ${listOf(
        leads,
        (lead) => {
          const etapa = LEAD_STAGES.find((s) => s.value === lead.estado) || LEAD_STAGES[0];
          const ultimo = lead.timeline?.[lead.timeline.length - 1];
          return listRow({
            title: lead.nombre,
            sub: `${Store.BUSINESS_TYPES[lead.sector]?.label || lead.sector || 'Sector sin definir'}${lead.contacto ? ' · ' + lead.contacto : ''}`,
            meta: [lead.telefono, lead.email].filter(Boolean).join(' · ') + (ultimo ? ` · último: ${ultimo.texto}` : ''),
            trailing: lead.valor ? `<strong class="row__amount">${esc(money(lead.valor))}</strong>` : '',
            badge: `<span class="badge badge--${etapa.tone}">${esc(etapa.label)}</span>`,
            actions: [
              { icon: '📝', label: 'Añadir seguimiento', action: 'crm:log', id: lead.id, tone: 'ok' },
              { icon: '📋', label: 'Ver historial', action: 'crm:timeline', id: lead.id },
              { icon: '✏️', label: 'Editar', action: 'crm:edit', id: lead.id },
              lead.estado === 'ganado' && { icon: '🏢', label: 'Convertir en negocio', action: 'crm:convert', id: lead.id },
              { icon: '🗑️', label: 'Eliminar', action: 'crm:delete', id: lead.id, tone: 'danger' },
            ],
          });
        },
        { icon: '🎯', title: 'Sin oportunidades', text: 'Cada conversación con un negocio potencial vive aquí.', action: { label: 'Nuevo lead', action: 'crm:new' } }
      )}`;
  }

  /* --- Facturación ------------------------------------------------------ */

  function renderFacturacion() {
    const filter = ui.filters.facturas;
    const all = [...synkra().facturas].sort((a, b) => String(b.numero).localeCompare(a.numero));
    const facturas = filter === 'all' ? all : all.filter((f) => f.estado === filter);

    const pendientes = all.filter((f) => f.estado !== 'cobrada');
    const vencidas = pendientes.filter((f) => daysTo(f.vencimiento) < 0);
    const mes = S.today().slice(0, 7);

    return `
      ${pageHeader({
        title: 'Facturación',
        subtitle: 'Facturas emitidas a los negocios',
        actions: [{ label: 'Emitir factura', action: 'facturacion:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '💶', label: 'Cobrado este mes', value: money(all.filter((f) => f.estado === 'cobrada' && String(f.fecha).startsWith(mes)).reduce((s, f) => s + Number(f.importe || 0), 0)), tone: 'ok' },
        { icon: '⏰', label: 'Pendiente', value: money(pendientes.reduce((s, f) => s + Number(f.importe || 0), 0)), sub: `${pendientes.length} facturas` },
        { icon: '🚨', label: 'Vencidas', value: String(vencidas.length), sub: money(vencidas.reduce((s, f) => s + Number(f.importe || 0), 0)), tone: vencidas.length ? 'danger' : undefined },
        { icon: '📄', label: 'Emitidas', value: String(all.length) },
      ])}
      ${filterBar('facturas', [
        { value: 'all', label: 'Todas' },
        { value: 'emitida', label: 'Pendientes' },
        { value: 'cobrada', label: 'Cobradas' },
      ], filter)}
      ${listOf(
        facturas,
        (f) => {
          const dias = daysTo(f.vencimiento);
          const vencida = f.estado !== 'cobrada' && dias !== null && dias < 0;
          return listRow({
            title: `${f.numero} · ${businessName(f.businessId)}`,
            sub: f.concepto,
            meta: `Emitida ${formatDate(f.fecha)} · vence ${formatDate(f.vencimiento)}${vencida ? ` · ${Math.abs(dias)} días de retraso` : ''}`,
            trailing: `<strong class="row__amount">${esc(money(f.importe))}</strong>`,
            badge: f.estado === 'cobrada'
              ? '<span class="badge badge--ok">Cobrada</span>'
              : vencida
              ? '<span class="badge badge--danger">Vencida</span>'
              : '<span class="badge badge--warn">Pendiente</span>',
            actions: [
              f.estado !== 'cobrada' && { icon: '✅', label: 'Marcar cobrada', action: 'facturacion:paid', id: f.id, tone: 'ok' },
              { icon: '🖨️', label: 'Imprimir o guardar en PDF', action: 'facturacion:print', id: f.id },
              { icon: '🗑️', label: 'Eliminar', action: 'facturacion:delete', id: f.id, tone: 'danger' },
            ],
          });
        },
        { icon: '🧾', title: 'Sin facturas', text: 'Emite la primera factura a un cliente.', action: { label: 'Emitir factura', action: 'facturacion:new' } }
      )}`;
  }

  /* --- Contratos con clientes ------------------------------------------- */

  function renderContratosSynkra() {
    const contratos = [...synkra().contratos].sort((a, b) => String(b.inicio).localeCompare(a.inicio));
    const activos = contratos.filter((c) => c.estado === 'activo');

    // Una venta y una suscripción se miden distinto: la primera es dinero
    // cobrado de una vez, la segunda ingreso que se repite. Mezclarlas en un
    // solo total daba una cifra que no significaba nada.
    const ventas = contratos.filter((c) => c.modalidad !== 'cuota');
    const suscripciones = activos.filter((c) => c.modalidad === 'cuota');
    const facturado = ventas.reduce((s, c) => s + Number(c.precio || c.alta || 0), 0);
    const mantenimiento = ventas
      .filter((c) => c.estado === 'activo')
      .reduce((s, c) => s + Number(c.soporte || 0), 0);

    return `
      ${pageHeader({
        title: 'Ventas y contratos',
        subtitle: 'Lo vendido a cada negocio cliente',
        actions: [
          { label: 'Registrar venta', action: 'contratosSynkra:new', icon: '＋' },
          { label: 'Contrato para firmar', action: 'contrato:print', icon: '✍️' },
        ],
      })}
      ${statGrid([
        { icon: '💶', label: 'Licencias vendidas', value: money(facturado), sub: `${ventas.length} ventas`, tone: 'ok' },
        { icon: '🔧', label: 'Mantenimiento anual', value: money(mantenimiento), sub: 'Contratado y activo' },
        ...(suscripciones.length
          ? [{ icon: '🔁', label: 'Cuotas mensuales', value: money(suscripciones.reduce((s, c) => s + Number(c.cuota || 0), 0)) }]
          : [{ icon: '📄', label: 'Activos', value: String(activos.length) }]),
        { icon: '⏳', label: 'Soporte vence en 45 días', value: String(contratos.filter((c) => c.estado === 'activo' && daysTo(c.fin) !== null && daysTo(c.fin) <= 45 && daysTo(c.fin) >= 0).length), tone: 'warn' },
      ])}
      ${listOf(
        contratos,
        (c) => {
          const compra = c.modalidad !== 'cuota';
          const importe = compra ? Number(c.precio ?? c.alta ?? 0) : Number(c.cuota || 0);
          return listRow({
            title: businessName(c.businessId),
            sub: compra
              ? `Plan ${c.plan} · ${money(importe)} en compra${c.devices ? ` · ${c.devices} dispositivos` : ''}${c.soporte ? ` · ${money(c.soporte)}/año de mantenimiento` : ' · sin mantenimiento'}`
              : `Plan ${c.plan} · ${money(importe)}/mes · alta ${money(c.alta || 0)}`,
            meta: `${compra ? 'Entregado' : 'Desde'} ${formatDate(c.inicio)}${c.fin ? ` · soporte hasta ${formatDate(c.fin)}` : compra ? ' · licencia perpetua' : ' · sin fecha de fin'}${c.notas ? ' · ' + c.notas : ''}`,
            badge: stateBadge(c.estado),
            actions: [
              { icon: '🖨️', label: 'Imprimir el contrato', action: 'contratosSynkra:print', id: c.id },
              c.estado === 'activo' && {
                icon: '🧾',
                label: compra ? 'Facturar el mantenimiento' : 'Facturar la cuota',
                action: 'contratosSynkra:invoice', id: c.id, tone: 'ok',
              },
              c.estado === 'activo' && { icon: '⏹️', label: 'Dar de baja', action: 'contratosSynkra:end', id: c.id },
              { icon: '🗑️', label: 'Eliminar', action: 'contratosSynkra:delete', id: c.id, tone: 'danger' },
            ],
          });
        },
        { icon: '📄', title: 'Sin ventas registradas', text: 'Anota cada licencia vendida para llevar el control y facturar.', action: { label: 'Registrar venta', action: 'contratosSynkra:new' } }
      )}`;
  }

  /* --- Nóminas del equipo Synkra ---------------------------------------- */

  function renderNominasSynkra() {
    const nominas = [...synkra().nominas].sort((a, b) => String(b.mes).localeCompare(a.mes));
    const mes = S.today().slice(0, 7);
    const delMes = nominas.filter((n) => n.mes === mes);

    return `
      ${pageHeader({
        title: 'Nóminas del equipo',
        subtitle: 'Retribución del equipo de Synkra',
        actions: [{ label: 'Registrar nómina', action: 'nominasSynkra:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '👥', label: 'Equipo', value: String(Store.data.synkraUsers.length) },
        { icon: '💳', label: 'Coste este mes', value: money(delMes.reduce((s, n) => s + Number(n.total || 0), 0)) },
        { icon: '📆', label: 'Registradas', value: String(nominas.length) },
      ])}
      ${listOf(
        nominas,
        (n) =>
          listRow({
            title: `${Store.data.synkraUsers.find((u) => u.id === n.userId)?.name || 'Persona eliminada'} · ${n.mes}`,
            sub: `Base ${money(n.base)}${n.variable ? ` · variable ${money(n.variable)}` : ''}`,
            meta: n.notas || '',
            trailing: `<strong class="row__amount">${esc(money(n.total))}</strong>`,
            badge: n.pagada ? '<span class="badge badge--ok">Pagada</span>' : '<span class="badge badge--warn">Pendiente</span>',
            actions: [
              !n.pagada && { icon: '✅', label: 'Marcar pagada', action: 'nominasSynkra:paid', id: n.id, tone: 'ok' },
              { icon: '🗑️', label: 'Eliminar', action: 'nominasSynkra:delete', id: n.id, tone: 'danger' },
            ],
          }),
        { icon: '💳', title: 'Sin nóminas registradas', text: 'Lleva aquí la retribución del equipo.', action: { label: 'Registrar nómina', action: 'nominasSynkra:new' } }
      )}`;
  }

  /* --- Referidos --------------------------------------------------------- */

  function renderReferidos() {
    const referidos = [...synkra().referidos].sort((a, b) => String(b.fecha).localeCompare(a.fecha));
    const convertidos = referidos.filter((r) => r.estado === 'convertido');

    return `
      ${pageHeader({
        title: 'Referidos',
        subtitle: 'Clientes que traen clientes',
        actions: [{ label: 'Registrar referido', action: 'referidos:new', icon: '＋' }],
      })}
      ${statGrid([
        { icon: '🤝', label: 'Referidos', value: String(referidos.length) },
        { icon: '🏆', label: 'Convertidos', value: String(convertidos.length), sub: referidos.length ? `${Math.round((convertidos.length / referidos.length) * 100)}% de éxito` : '', tone: 'ok' },
        { icon: '🎁', label: 'Recompensas pendientes', value: money(referidos.filter((r) => r.estado === 'convertido' && !r.recompensaPagada).reduce((s, r) => s + Number(r.recompensa || 0), 0)), tone: 'warn' },
      ])}
      <p class="note">Sugerencia: un mes gratis para quien recomienda y descuento en el alta para el recomendado. Es la vía de captación más barata que tienes.</p>
      ${listOf(
        referidos,
        (r) =>
          listRow({
            title: r.nombre,
            sub: `Recomendado por ${businessName(r.referidoPor)}${r.contacto ? ' · ' + r.contacto : ''}`,
            meta: `${formatDate(r.fecha)}${r.recompensa ? ` · recompensa ${money(r.recompensa)}` : ''}${r.notas ? ' · ' + r.notas : ''}`,
            badge: r.estado === 'convertido'
              ? `<span class="badge badge--${r.recompensaPagada ? 'ok' : 'warn'}">${r.recompensaPagada ? 'Recompensa pagada' : 'Recompensa pendiente'}</span>`
              : stateBadge(r.estado),
            actions: [
              r.estado === 'pendiente' && { icon: '🏆', label: 'Marcar convertido', action: 'referidos:convert', id: r.id, tone: 'ok' },
              r.estado === 'convertido' && !r.recompensaPagada && { icon: '🎁', label: 'Recompensa pagada', action: 'referidos:reward', id: r.id, tone: 'ok' },
              { icon: '🗑️', label: 'Eliminar', action: 'referidos:delete', id: r.id, tone: 'danger' },
            ],
          }),
        { icon: '🤝', title: 'Sin referidos', text: 'Pide recomendaciones a tus clientes contentos.', action: { label: 'Registrar referido', action: 'referidos:new' } }
      )}`;
  }

  /* --- Centro de alertas -------------------------------------------------- */

  function renderAlertas() {
    const alertas = computeAlertas();
    return `
      ${pageHeader({ title: 'Alertas', subtitle: `${alertas.length} avisos abiertos` })}
      ${statGrid([
        { icon: '🚨', label: 'Urgentes', value: String(alertas.filter((a) => a.tone === 'danger').length), tone: 'danger' },
        { icon: '⚠️', label: 'Requieren atención', value: String(alertas.filter((a) => a.tone === 'warn').length), tone: 'warn' },
      ])}
      ${listOf(
        alertas,
        (a) =>
          listRow({
            title: `${a.icon} ${a.titulo}`,
            sub: a.detalle,
            badge: `<span class="badge badge--${a.tone}">${a.tone === 'danger' ? 'Urgente' : 'Atención'}</span>`,
            actions: [{ icon: '→', label: 'Ir', action: a.accion, id: '' }],
          }),
        { icon: '✅', title: 'Nada pendiente', text: 'No hay licencias por vencer, facturas impagadas ni clientes inactivos.' }
      )}`;
  }

  /* --- Calendario personal de Synkra ---------------------------------------
     La libreta de quien lleva la empresa, no la agenda de ningún negocio: «el
     martes llamar a la clínica», «el 12 vuelo a Malabo». Cada admin ve la
     suya. La lógica está en `js/avisos.js`. */

  function renderCalendario() {
    const hoy = new Date();
    const anio = ui.agenda.anio ?? hoy.getFullYear();
    const mes = ui.agenda.mes ?? hoy.getMonth();
    const diaAbierto = ui.agenda.dia || S.today();

    const primero = `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
    const diasDelMes = new Date(anio, mes + 1, 0).getDate();
    const ultimo = `${anio}-${String(mes + 1).padStart(2, '0')}-${String(diasDelMes).padStart(2, '0')}`;

    // Lo apuntado a mano Y lo que vence solo: es la pregunta que se hace de
    // verdad al abrir un calendario, «¿qué me viene?», y separarlo en dos
    // pantallas obligaba a cruzarlas de cabeza.
    const delMes = Avisos.todo({ desde: primero, hasta: ultimo });
    const porDia = new Map();
    for (const a of delMes) {
      if (!porDia.has(a.fecha)) porDia.set(a.fecha, []);
      porDia.get(a.fecha).push(a);
    }

    // getDay() da 0 para domingo; aquí la semana empieza en lunes.
    const primerHueco = (new Date(anio, mes, 1).getDay() + 6) % 7;
    const celdas = [];
    for (let i = 0; i < primerHueco; i += 1) celdas.push('<div class="cal__hueco"></div>');

    for (let dia = 1; dia <= diasDelMes; dia += 1) {
      const fecha = `${anio}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      const suyos = porDia.get(fecha) || [];
      const pendientes = suyos.filter((a) => !a.hecho);
      const finde = [5, 6].includes((new Date(anio, mes, dia).getDay() + 6) % 7);

      celdas.push(`
        <button class="cal__dia ${suyos.length ? 'cal__dia--con' : ''} ${fecha === S.today() ? 'cal__dia--hoy' : ''} ${
        fecha === diaAbierto ? 'cal__dia--abierto' : ''
      } ${finde ? 'cal__dia--finde' : ''}"
                data-action="agenda:dia" data-id="${fecha}"
                ${suyos.length ? `title="${esc(suyos.map((a) => a.titulo).join(' · '))}"` : ''}>
          <span class="cal__num">${dia}</span>
          ${
            pendientes.length
              ? `<span class="cal__puntos">${pendientes
                  .slice(0, 3)
                  .map((a) => `<span class="cal__punto" aria-hidden="true">${Avisos.TIPOS[a.tipo]?.icono || '📌'}</span>`)
                  .join('')}${pendientes.length > 3 ? `<span class="cal__mas">+${pendientes.length - 3}</span>` : ''}</span>`
              : ''
          }
        </button>`);
    }

    const NOMBRE_MES = new Date(anio, mes, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    const delDia = (porDia.get(diaAbierto) || []).slice().sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'));
    const atrasados = Avisos.atrasados();
    const avisosPuestos = Avisos.permisoDado();

    /* Un vencimiento no es un apunte: no se puede editar ni borrar desde aquí
       porque vive en su propia pantalla. Se distingue con su etiqueta y con
       un solo botón, «Ir», en vez de ofrecer tres que no harían nada. */
    const fila = (a) =>
      a.esVencimiento
        ? listRow({
            title: `⏳ ${esc(a.titulo)}`,
            sub: a.notas || '',
            meta: a.fecha !== diaAbierto ? formatDate(a.fecha) : '',
            badge: '<span class="badge badge--warn">Vence</span>',
            actions: [{ icon: '→', label: 'Ir', action: a.ir, id: '' }],
          })
        : listRow({
            title: `${Avisos.TIPOS[a.tipo]?.icono || '📌'} ${esc(a.titulo)}`,
            sub: [a.hora || 'Todo el día', a.notas].filter(Boolean).join(' · '),
            meta: a.fecha !== diaAbierto ? formatDate(a.fecha) : '',
            badge: [
              a.hecho ? '<span class="badge badge--ok">Hecho</span>' : '',
              a.esSerie ? `<span class="badge">${esc(Avisos.REPETICIONES[a.repite]?.label || 'Se repite')}</span>` : '',
              !a.hecho && a.avisar !== null
                ? `<span class="badge">${a.avisar ? `Aviso ${a.avisar} min antes` : 'Aviso a la hora'}</span>`
                : '',
            ].filter(Boolean).join(' '),
            actions: [
              { icon: a.hecho ? '↩️' : '✅', label: a.hecho ? 'Volver a pendiente' : 'Hecho', action: 'agenda:hecho', id: a.id },
              { icon: '✏️', label: a.esSerie ? 'Editar la serie' : 'Editar', action: 'agenda:editar', id: a.id },
              { icon: '🗑️', label: a.esSerie ? 'Borrar la serie' : 'Borrar', action: 'agenda:borrar', id: a.id, tone: 'danger' },
            ],
          });

    return `
      ${pageHeader({
        title: 'Mi calendario',
        subtitle: 'Tus cosas. Cada admin ve las suyas',
        actions: [
          { label: 'Apuntar algo', action: 'agenda:nuevo', icon: '＋' },
          { label: 'Llevar al móvil', action: 'agenda:ical', variant: 'btn--ghost', icon: '📲' },
        ],
      })}

      ${
        !avisosPuestos
          ? `<div class="note">
               Los avisos del sistema están apagados: sin ellos solo verás lo pendiente al entrar aquí.
               <button class="btn btn--ghost" data-action="agenda:permiso">Activar los avisos</button>
             </div>`
          : ''
      }

      ${statGrid([
        { icon: '📅', label: 'Hoy', value: String(Avisos.deHoy().length), sub: 'Sin marcar como hecho' },
        {
          icon: '⏳', label: 'Vence este mes',
          value: String(delMes.filter((a) => a.esVencimiento).length),
          sub: 'Licencias, facturas y contratos',
        },
        {
          icon: '⏰', label: 'Se te ha pasado', value: String(atrasados.length),
          tone: atrasados.length ? 'danger' : 'ok',
          sub: atrasados.length ? 'De días anteriores' : 'Nada atrasado',
        },
        { icon: '🗓️', label: 'Este mes', value: String(delMes.filter((a) => !a.hecho).length) },
      ])}

      ${
        atrasados.length
          ? section(
              'Se te ha pasado',
              listOf(atrasados, fila, { icon: '✅', title: '', text: '' })
            )
          : ''
      }

      <div class="toolbar">
        <div class="cal__nav">
          <button class="btn btn--ghost" data-action="agenda:mes" data-id="-1" aria-label="Mes anterior">‹</button>
          <strong class="cal__mes">${esc(S.capitalize(NOMBRE_MES))}</strong>
          <button class="btn btn--ghost" data-action="agenda:mes" data-id="1" aria-label="Mes siguiente">›</button>
        </div>
        <button class="btn btn--ghost" data-action="agenda:hoy">Hoy</button>
      </div>

      ${section(
        'El mes',
        `<div class="cal cal--agenda">
           ${DIAS_SEMANA.map((d) => `<div class="cal__cabecera">${d}</div>`).join('')}
           ${celdas.join('')}
         </div>`
      )}

      <p class="note">
        Lo que veas con ⏳ no se apunta a mano: sale solo de las licencias, las facturas
        y los contratos, y se cambia en su pantalla.
        Con <strong>Llevar al móvil</strong> te descargas todo esto para el calendario del
        teléfono — y ahí los avisos te llegan aunque SynkraOS esté cerrada.
      </p>

      ${section(
        S.capitalize(S.formatDateLong(diaAbierto)),
        listOf(delDia, fila, {
          icon: '📭',
          title: 'Nada apuntado ese día',
          text: 'Toca «Apuntar algo» para añadir una reunión, una llamada o un recordatorio.',
        })
      )}`;
  }

  /* --- Wiki interna -------------------------------------------------------- */

  function renderWiki() {
    const query = S.normalize(ui.search.wiki);
    let notas = [...synkra().wiki].sort((a, b) => String(b.updatedAt).localeCompare(a.updatedAt));
    if (query) {
      notas = notas.filter((n) => S.normalize(n.titulo).includes(query) || S.normalize(n.contenido).includes(query) || S.normalize(n.categoria).includes(query));
    }
    const categorias = [...new Set(synkra().wiki.map((n) => n.categoria).filter(Boolean))];

    return `
      ${pageHeader({
        title: 'Wiki interna',
        subtitle: 'Procedimientos, precios y respuestas tipo',
        actions: [
          { label: 'Nueva nota', action: 'wiki:new', icon: '＋' },
          { label: 'Chuletas de Synkra', action: 'wiki:chuletas', icon: '📥' },
        ],
      })}
      <label class="search">
        <span class="search__icon" aria-hidden="true">🔍</span>
        <input type="search" class="search__input" placeholder="Buscar en la wiki…"
               value="${esc(ui.search.wiki)}" data-input="wiki:search" aria-label="Buscar en la wiki">
      </label>
      ${categorias.length ? `<p class="note">Categorías: ${categorias.map((c) => esc(c)).join(' · ')}</p>` : ''}
      ${
        notas.length
          ? `<div class="wiki">${notas
              .map(
                (n) => `
        <article class="wiki__note">
          <header class="wiki__head">
            <div>
              <h3 class="wiki__title">${esc(n.titulo)}</h3>
              <p class="wiki__meta">${esc(n.categoria || 'Sin categoría')} · actualizada el ${esc(formatDate(String(n.updatedAt).slice(0, 10)))}</p>
            </div>
            <div class="wiki__actions">
              <button class="icon-btn" data-action="wiki:edit" data-id="${esc(n.id)}" aria-label="Editar">✏️</button>
              <button class="icon-btn icon-btn--danger" data-action="wiki:delete" data-id="${esc(n.id)}" aria-label="Eliminar">🗑️</button>
            </div>
          </header>
          <p class="wiki__body">${esc(n.contenido)}</p>
        </article>`
              )
              .join('')}</div>`
          : emptyState({ icon: '📚', title: 'Wiki vacía', text: 'Guarda aquí lo que repetís: guion de venta, precios, pasos de instalación.', action: { label: 'Nueva nota', action: 'wiki:new' } })
      }`;
  }

  function renderActividad() {
    const log = Store.data.auditLog;
    return `
      ${pageHeader({
        title: 'Actividad',
        subtitle: `Últimos ${log.length} eventos registrados`,
        actions: [{ label: 'Exportar registro', action: 'synkra:export-log', variant: 'btn--ghost', icon: '⬇️' }],
      })}
      ${listOf(
        log.slice(0, 100),
        (entry) =>
          listRow({
            title: entry.action,
            sub: entry.details,
            meta: `${entry.userName} · ${new Date(entry.timestamp).toLocaleString('es-ES')}`,
          }),
        { icon: '📜', title: 'Sin actividad registrada' }
      )}`;
  }

  /* --- Ajustes ------------------------------------------------------------ */


  /**
   * Sincronización entre los dispositivos del negocio.
   *
   * El servidor está en el propio local, no en internet: si se cae la línea
   * exterior, las tablets se siguen poniendo de acuerdo por la wifi interna.
   */
  function syncPanel() {
    if (!Store.business) return '';
    const estado = Sync.estado();
    const ultimo = estado.ultimo;

    const semaforo = !estado.activo
      ? { tono: 'info', texto: 'Apagada' }
      : ultimo?.ok
      ? { tono: 'ok', texto: 'Al día' }
      : ultimo
      ? { tono: 'danger', texto: 'Sin conexión con el servidor' }
      : { tono: 'warn', texto: 'Esperando la primera vuelta' };

    return section(
      'Sincronizar con las demás tablets',
      `<p class="panel__text">
        Los datos de cada aparato se ponen en común a través de un servidor. Puede estar
        <strong>en este local</strong> —una caja enchufada al router, que sigue sincronizando
        aunque se caiga internet— o <strong>en Supabase</strong>, que no hay que montar y llega
        desde cualquier sitio.
      </p>
      <p class="panel__text panel__text--dim">
        Se puede cambiar de uno a otro cuando se quiera: lo que esté sin subir se sube al nuevo.
      </p>
      <dl class="details">
        <div><dt>Estado</dt><dd><span class="badge badge--${esc(semaforo.tono)}">${esc(semaforo.texto)}</span></dd></div>
        <div><dt>Servidor</dt><dd>${estado.url ? esc(estado.url) : 'sin configurar'}</dd></div>
        <div><dt>Cambios sin subir</dt><dd>${estado.pendientes}</dd></div>
        <div><dt>Última vez</dt><dd>${
          ultimo
            ? `${esc(formatDate(ultimo.at.slice(0, 10)))} ${esc(ultimo.at.slice(11, 16))}${
                ultimo.ok ? ` · ${ultimo.subidos} enviados, ${ultimo.bajados} recibidos` : ` · ${esc(ultimo.error || 'falló')}`
              }`
            : 'nunca'
        }</dd></div>
        <div><dt>Este dispositivo</dt><dd><code>${esc(estado.deviceId)}</code></dd></div>
      </dl>
      <div class="panel__actions">
        <button class="btn btn--primary" data-action="sync:config">${estado.url ? 'Cambiar servidor' : 'Configurar servidor'}</button>
        ${estado.url ? `<button class="btn btn--ghost" data-action="sync:now">🔄 Sincronizar ahora</button>` : ''}
        ${estado.url ? `<button class="btn btn--ghost" data-action="sync:toggle">${estado.activo ? 'Apagar' : 'Encender'}</button>` : ''}
      </div>
      <p class="note">Sin servidor configurado, la aplicación funciona igual pero cada dispositivo guarda solo lo suyo.</p>`
    );
  }

  /**
   * Sincronización de los datos propios de Synkra.
   *
   * Va aparte del panel de arriba, y no por orden: por seguridad. Ese
   * sincroniza contra el servidor del LOCAL DEL CLIENTE, y ahí no pueden
   * acabar los leads de otros clientes, los precios ni las facturas. Son dos
   * servidores distintos porque son dos cosas distintas, y juntarlos en una
   * sola casilla sería invitar a cruzarlos un día con prisa.
   */
  function syncSynkraPanel() {
    if (!Store.isSynkraAdmin()) return '';
    const c = Sync.config();
    const cuantos = ['leads', 'facturas', 'contratos', 'nominas', 'referidos', 'wiki', 'apuntes']
      .reduce((n, k) => n + (Store.synkra[k]?.length || 0), 0);

    return section(
      'Tus datos de Synkra',
      `<p class="panel__text">
        El CRM, las facturas, los contratos, la wiki y tu calendario. Ahora mismo hay
        <strong>${cuantos}</strong> registros.
      </p>
      ${
        c.synkraActivo && c.synkraUrl
          ? `<dl class="details">
               <div><dt>Estado</dt><dd><span class="badge badge--ok">Se sincroniza</span></dd></div>
               <div><dt>Servidor</dt><dd>${esc(c.synkraUrl)}</dd></div>
             </dl>`
          : `<p class="panel__text panel__text--dim">
               <strong>Solo están en este aparato.</strong> Si se pierde o se rompe, se pierden con él:
               ni el CRM ni la agenda salen de aquí mientras no haya un servidor propio.
               Las copias de seguridad sí los guardan.
             </p>`
      }
      <div class="panel__actions">
        <button class="btn btn--primary" data-action="sync:synkra-config">
          ${c.synkraUrl ? 'Cambiar el servidor' : 'Configurar un servidor'}
        </button>
        ${c.synkraUrl ? '<button class="btn btn--ghost" data-action="sync:synkra-now">🔄 Sincronizar ahora</button>' : ''}
      </div>
      <p class="note">
        Tiene que ser un servidor <strong>tuyo</strong>, no el del local de un cliente:
        ahí dentro van los datos de todos los negocios y no pueden acabar en el NAS de ninguno.
      </p>`
    );
  }

  const NOMBRES_COLECCION = {
    asistencias: 'Asistencia', alumnos: 'Alumnos', clases: 'Clases',
    calificaciones: 'Notas', recibos: 'Recibos', ventas: 'Ventas',
    productos: 'Productos', servicios: 'Servicios', citas: 'Citas',
    reservas: 'Reservas', fichajes: 'Fichajes', turnos: 'Turnos',
    nominas: 'Nóminas', clientes: 'Clientes', tareas: 'Tareas',
    contratos: 'Contratos', pedidos: 'Pedidos', mensajes: 'Mensajes',
    chatMessages: 'Chat', vehiculos: 'Vehículos', ordenes: 'Órdenes de taller',
    deliveryOrders: 'Reparto', vacaciones: 'Vacaciones', descansos: 'Descansos',
    mesas: 'Mesas',
  };

  /**
   * Espacio ocupado. Se enseña siempre, no solo cuando ya va justo: enterarse
   * el día que el aparato deja de guardar es enterarse tarde.
   */
  /**
   * Estado del registro de acciones: si alguien ha tocado el histórico.
   *
   * Solo para quien manda (admin del negocio o Synkra): es una herramienta de
   * control, no algo que enseñar a un empleado.
   */
  function integridadPanel() {
    if (!Store.isBusinessAdmin() && !Store.isSynkraAdmin()) return '';
    const r = Store.auditoriaIntacta();

    if (r.intacta) {
      return section(
        'Registro de actividad',
        `<p class="panel__text">
           <span class="sello sello--ok">✓ Intacto</span>
           ${r.verificadas} ${r.verificadas === 1 ? 'acción firmada' : 'acciones firmadas'} y sin manipular.
         </p>
         <p class="panel__text panel__text--dim">
           Cada acción (cobros, altas, bajas) se firma encadenada con la anterior. Si alguien
           editara o borrara una línea para tapar algo, aquí se vería.
         </p>`
      );
    }

    return section(
      'Registro de actividad',
      `<p class="panel__text">
         <span class="sello sello--danger">⚠ Manipulado</span>
         Se han detectado <strong>${r.rotas} ${r.rotas === 1 ? 'línea alterada' : 'líneas alteradas'}</strong> en el histórico.
       </p>
       <p class="panel__text">
         Alguien ha editado o borrado el registro de acciones de este dispositivo. Avisa a Synkra:
         es señal de que se ha tocado el almacenamiento por fuera de la aplicación.
       </p>`
    );
  }

  /**
   * Cobro con tarjeta acercándola a la tablet, sin datáfono aparte.
   *
   * Lo primero que dice este panel es a quién pertenece el dinero, porque es
   * lo que hay que dejar clarísimo: **directo a la cuenta del negocio,
   * Synkra no interviene y no cobra nada por ello.** No es un matiz legal
   * de letra pequeña, es la frase que evita que alguien piense que Synkra
   * está de por medio.
   */
  function cobroNfcPanel(business) {
    const conectada = Pagos.conectada(business);
    const capaz = Pagos.aparatoCapaz();
    const cfg = business.config?.pagos;
    const proveedor = cfg ? Pagos.PROVEEDORES[cfg.proveedor] : null;

    if (conectada) {
      return section(
        'Cobro con tarjeta (Tap to Pay)',
        `<p class="panel__text">
           <span class="sello sello--ok">✅ Conectado</span>
           ${proveedor ? esc(proveedor.nombre) : 'Cuenta conectada'} desde el
           ${esc(formatDate(cfg.conectadaEl?.slice(0, 10)))}.
         </p>
         <p class="panel__text panel__text--dim">
           El dinero de cada cobro va directo a la cuenta que conectasteis con ${proveedor ? esc(proveedor.nombre) : 'el proveedor'}.
           Synkra no lo ve pasar y no se lleva nada.
         </p>
         ${
           capaz
             ? ''
             : `<p class="panel__text panel__text--dim">⚠️ Esta tablet en concreto no puede usarlo ahora mismo:
                hace falta la aplicación instalada (no el navegador) en un aparato Android con NFC.
                El cobro a mano de siempre sigue funcionando igual.</p>`
         }
         <div class="panel__actions">
           <button class="btn btn--ghost" data-action="pagos:desconectar">Desconectar cuenta</button>
         </div>`
      );
    }

    return section(
      'Cobro con tarjeta (Tap to Pay)',
      `<p class="panel__text">
         El cliente acerca su tarjeta o su móvil a la tablet, sin datáfono aparte.
         <strong>El dinero va directo a vuestra cuenta</strong>: Synkra no interviene en el cobro ni se lleva comisión.
       </p>
       <p class="panel__text panel__text--dim">
         Hace falta abrir una cuenta con un proveedor de cobro (fuera de SynkraOS, es trámite del negocio) y,
         desde este aparato, conectarla. Sin ella no aparece la opción de cobrar por NFC y todo sigue
         funcionando como hasta ahora: efectivo, tarjeta con datáfono aparte o Bizum, a mano.
       </p>
       <div class="panel__actions">
         ${Object.values(Pagos.PROVEEDORES)
           .map(
             (p) =>
               `<a class="btn btn--ghost" href="${esc(p.urlAlta)}" target="_blank" rel="noopener">
                  Abrir cuenta en ${esc(p.nombre)} ↗
                </a>`
           )
           .join('')}
         <button class="btn btn--primary" data-action="pagos:conectar">Ya tengo cuenta, conectarla</button>
       </div>`
    );
  }

  /**
   * Llamadas automáticas con IA — preparado, no activo.
   *
   * A diferencia del cobro con tarjeta, aquí no hay todavía ningún proveedor
   * real que abrir: montarlo de verdad exige un servidor propio que no se
   * apaga nunca y coste por minuto, y eso no encaja antes de tener ingresos
   * que lo paguen (ver conversación de CEO sobre WhatsApp y llamadas con
   * IA). Este panel no manda ninguna llamada ni cuesta nada: solo dice que
   * la idea sigue en pie y deja el sitio reservado en Ajustes para el día
   * que haya un proveedor de verdad que conectar, sin tener que rediseñar
   * nada — igual que ya se hizo con el Tap to Pay.
   */
  function llamadasIaPanel() {
    return section(
      'Llamadas automáticas con IA',
      `<p class="panel__text">
         <span class="sello sello--dim">🔧 En preparación</span>
         Confirmar citas, recordar recibos o avisar de pedidos por llamada,
         sin que nadie del negocio tenga que descolgar.
       </p>
       <p class="panel__text panel__text--dim">
         Todavía no hay ningún proveedor conectado ni servidor detrás de esto:
         no se hace ninguna llamada real y no tiene ningún coste. El día que
         se conecte un proveedor, se activará desde aquí — como pasó con el
         cobro con tarjeta.
       </p>`
    );
  }

  /**
   * Bloqueo del aparato: huellas y caras registradas, PIN de reserva.
   *
   * Cualquiera con la tablet en la mano puede llegar aquí, así que este panel
   * no esconde nada peligroso: registrar una huella exige pasar el chip del
   * aparato, y quitarla también.
   */
  /**
   * Mi cuenta: contraseña, correo y verificación en dos pasos.
   *
   * Es de cada persona, no del negocio, así que lo ve todo el mundo y cada uno
   * configura el suyo. Va antes que el bloqueo del aparato porque protege la
   * cuenta esté donde esté, mientras que aquel protege solo esta tablet.
   */
  /**
   * Si hay una versión más nueva publicada.
   *
   * El botón dice cosas distintas según cómo esté instalada esta copia, y no
   * es un detalle: como aplicación web se actualiza sola al pulsarlo, pero
   * empaquetada hay que instalar el archivo. Decir «Actualizar» en los dos
   * casos dejaría a medio mundo creyendo que ya está al día cuando no.
   */
  function actualizacionPanel() {
    const nueva = Actualizar.disponible();
    if (!nueva) return '';

    const forma = Actualizar.envoltorio();
    const enlace = forma === 'android' ? nueva.urlAndroid : forma === 'windows' ? nueva.urlWindows : null;
    if (forma !== 'web' && !enlace) return '';

    return section(
      'Hay una versión nueva',
      `<div class="aviso ${nueva.urgente ? 'aviso--warn' : 'aviso--ok'}">
         ${nueva.urgente ? '⚠️ <b>Conviene no dejarlo.</b> ' : '✨ '}
         Versión <b>${esc(nueva.version)}</b>, y esta tablet tiene la ${esc(Actualizar.versionActual())}.
       </div>
       ${nueva.notas ? `<p class="panel__text">${esc(nueva.notas)}</p>` : ''}
       <p class="panel__text panel__text--dim">
         ${forma === 'web'
           ? 'Se pone al día sola: al pulsar se recarga con la versión nueva y no se pierde nada.'
           : 'Se descarga el instalador nuevo. Los datos de esta tablet no se tocan.'}
       </p>
       <div class="panel__actions">
         <button class="btn btn--primary" data-action="app:actualizar">
           ${forma === 'web' ? 'Actualizar ahora' : 'Descargar la versión nueva'}
         </button>
       </div>`
    );
  }

  function miCuentaPanel() {
    const usuario = Store.user;
    if (!usuario) return '';

    const dos = Dosfactores.estadoDe(usuario);
    const quedan = Dosfactores.respaldosDisponibles(usuario);
    const hayBiometria = Seguridad.credenciales().length > 0;

    const estadoDos = dos.activo
      ? `<div class="aviso aviso--ok">
           ✅ <b>Verificación activada.</b> Al entrar se te pedirá el código de tu móvil.
           ${quedan > 0
             ? `Te quedan <b>${quedan}</b> códigos de respaldo.`
             : '<b>No te queda ningún código de respaldo.</b> Genera unos nuevos por si pierdes el móvil.'}
         </div>
         <div class="panel__actions">
           <button class="btn btn--ghost" data-action="cuenta:respaldos-nuevos">Generar códigos nuevos</button>
           <button class="btn btn--ghost btn--danger" data-action="cuenta:dos-pasos-quitar">Desactivar</button>
         </div>`
      : `<p class="panel__text panel__text--dim">
           Con la contraseña sola, quien la sepa entra. Añadiendo este paso hace falta
           además tu móvil: un código de seis cifras que cambia cada medio minuto.
           Funciona con Google Authenticator y con cualquier otra aplicación parecida,
           y no necesita cobertura.
         </p>
         <div class="panel__actions">
           <button class="btn btn--primary" data-action="cuenta:dos-pasos">Activar verificación</button>
         </div>`;

    return section(
      'Mi cuenta',
      `<dl class="details">
         <div><dt>Nombre</dt><dd>${esc(usuario.name || '—')}</dd></div>
         <div><dt>Correo</dt><dd>${esc(usuario.email || '—')}</dd></div>
       </dl>
       <p class="panel__text panel__text--dim">
         El correo es con lo que entras. Cambiarlo pide ${hayBiometria ? 'tu huella o tu cara' : 'tu contraseña'},
         porque es la llave de la cuenta.
       </p>
       <div class="panel__actions">
         <button class="btn btn--ghost" data-action="cuenta:cambiar-correo">Cambiar correo</button>
         <button class="btn btn--ghost" data-action="cuenta:cambiar-clave">Cambiar contraseña</button>
       </div>

       <hr class="separador">
       <h4 class="panel__subtitulo">Verificación en dos pasos</h4>
       ${estadoDos}`
    );
  }

  function seguridadPanel() {
    const creds = Seguridad.credenciales();
    const hayPin = Seguridad.tienePin();
    const activo = Seguridad.bloqueoActivo();

    const lista = creds.length
      ? `<div class="huellas">
           ${creds
             .map(
               (c) => `
             <div class="huella">
               <span class="huella__cara">👤</span>
               <div class="huella__info">
                 <span class="huella__nombre">${esc(c.etiqueta)}</span>
                 <span class="huella__fecha">Registrada el ${esc(formatDate(c.createdAt?.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }))}</span>
               </div>
               <button class="icon-btn icon-btn--danger" data-action="seguridad:quitar-huella" data-id="${esc(c.id)}" title="Quitar" aria-label="Quitar">🗑️</button>
             </div>`
             )
             .join('')}
         </div>`
      : `<p class="panel__text panel__text--dim">Todavía no hay ninguna huella ni cara registrada en esta tablet.</p>`;

    return section(
      'Bloqueo del aparato',
      `<p class="panel__text">
         ${
           activo
             ? '<span class="sello sello--ok">🔒 Activo</span> Esta tablet pide huella, cara o PIN para abrirse.'
             : '<span class="sello sello--danger">🔓 Sin bloqueo</span> Cualquiera que coja esta tablet entra sin más. Registra una huella o cara.'
         }
       </p>
       ${lista}
       <div class="panel__actions">
         <button class="btn btn--primary" data-action="seguridad:anadir-huella">👆 Añadir huella o cara</button>
         <button class="btn btn--ghost" data-action="seguridad:pin">${hayPin ? 'Cambiar PIN' : 'Poner PIN de reserva'}</button>
         ${hayPin ? '<button class="btn btn--ghost" data-action="seguridad:quitar-pin">Quitar PIN</button>' : ''}
       </div>
       <p class="panel__text panel__text--dim">
         La huella y la cara las guarda el chip seguro del aparato, no SynkraOS: ni nosotros ni nadie
         puede sacarlas de aquí. Caben varias, una por empleado.
       </p>
       ${cuandoBloquear(activo)}`
    );
  }

  /**
   * Cuándo se bloquea la tablet sola.
   *
   * Solo aparece si hay bloqueo configurado: ofrecer ajustes de un bloqueo que
   * no existe confunde más que ayuda.
   */
  function cuandoBloquear(activo) {
    if (!activo) return '';
    const c = Seguridad.config();

    return `
      <hr class="sep-sutil">
      <p class="panel__sub">¿Cuándo se bloquea sola?</p>

      <label class="opcion">
        <input type="checkbox" data-change="seguridad:al-salir" ${c.alSalir ? 'checked' : ''}>
        <span>
          <strong>Al salir de la aplicación</strong>
          <em>Si alguien la minimiza o cambia de app, al volver pide huella o PIN.</em>
        </span>
      </label>

      ${
        c.alSalir
          ? `<label class="campo campo--linea">
               <span>Margen antes de bloquear</span>
               <select data-change="seguridad:margen">
                 ${[0, 5, 10, 30, 60]
                   .map(
                     (sg) =>
                       `<option value="${sg}" ${Number(c.margenSegundos) === sg ? 'selected' : ''}>${
                         sg === 0 ? 'Al instante' : `${sg} segundos`
                       }</option>`
                   )
                   .join('')}
               </select>
             </label>
             <p class="field__hint">
               El navegador <strong>no puede distinguir</strong> apagar la pantalla de cambiar de
               aplicación: las dos cosas le llegan igual. Por eso se decide por tiempo. Con este
               margen, apagar la pantalla un momento y volver no molesta; dejar la tablet en la
               barra y marcharse, sí bloquea.
             </p>`
          : ''
      }

      <label class="campo campo--linea">
        <span>Y sin tocarla, a los</span>
        <select data-change="seguridad:inactividad">
          ${[1, 2, 5, 10, 15, 30]
            .map(
              (m) =>
                `<option value="${m}" ${Number(c.inactividadMin) === m ? 'selected' : ''}>${m} min</option>`
            )
            .join('')}
        </select>
      </label>`;
  }

  /**
   * Dispositivos del negocio y dónde están. Solo para quien manda: es para
   * encontrar una tablet perdida o robada.
   */
  function dispositivosPanel() {
    if (!Store.isBusinessAdmin() && !Store.isSynkraAdmin()) return '';
    const aparatos = Geo.dispositivos();
    const esteId = (() => {
      try {
        return Geo.idDispositivo();
      } catch (_) {
        return '';
      }
    })();

    const filas = aparatos.length
      ? aparatos.map((d) => fichaAparato(d, esteId)).join('')
      : `<p class="panel__text panel__text--dim">Aún no hay tablets dadas de alta. Cada una aparece aquí sola en cuanto se abre la aplicación.</p>`;

    return section(
      'Dispositivos y localización',
      `${filas}
       <div class="panel__actions">
         <button class="btn btn--ghost" data-action="dispositivos:ficha">Datos de esta tablet</button>
         <button class="btn btn--ghost" data-action="dispositivos:ubicar">Actualizar mi ubicación</button>
       </div>
       <p class="panel__text panel__text--dim">
         Marca una tablet como perdida y, en cuanto se encienda con wifi, dejará su posición aquí.
         Combínalo con el bloqueo por huella: quien la robe no puede leer los datos ni quitar el rastreo sin desbloquearla.
       </p>`
    );
  }

  /**
   * Ficha de una tablet: lo que hace falta para saber cuál es, de quién y si
   * está donde debería. El número de serie es lo que se apunta para la
   * garantía, así que se enseña grande y se puede copiar.
   */
  function fichaAparato(d, esteId) {
    const u = d.ultima;
    const cuando = u ? formatDate(u.at?.slice(0, 10), { day: 'numeric', month: 'short' }) : null;
    const mapa = u ? `https://www.openstreetmap.org/?mlat=${u.lat}&mlon=${u.lon}#map=17/${u.lat}/${u.lon}` : null;
    const ficha = [d.modelo, d.sistema, d.pantalla, d.envoltorio].filter(Boolean).join(' · ');

    return `
      <div class="aparato ${d.perdido ? 'aparato--perdido' : ''}">
        <div class="aparato__info">
          <span class="aparato__nombre">
            ${esc(d.nombre || 'Tablet sin nombre')}${d.id === esteId ? ' <em>· esta</em>' : ''}
            ${d.perdido ? '<span class="sello sello--danger">Perdida</span>' : ''}
          </span>
          ${d.serie
            ? `<span class="aparato__serie">N.º de serie <code>${esc(d.serie)}</code></span>`
            : `<span class="aparato__serie aparato__serie--falta">Sin número de serie apuntado</span>`}
          ${ficha ? `<span class="aparato__pos">${esc(ficha)}</span>` : ''}
          <span class="aparato__pos">${
            u
              ? `Visto el ${esc(cuando)} · <a href="${esc(mapa)}" target="_blank" rel="noopener">ver en el mapa</a> · ±${u.precision} m`
              : 'Sin ubicación todavía'
          }</span>
        </div>
        <div class="aparato__acciones">
          <button class="btn btn--ghost btn--sm" data-action="dispositivos:editar" data-id="${esc(d.id)}">Editar</button>
          <button class="btn ${d.perdido ? 'btn--primary' : 'btn--ghost'} btn--sm"
                  data-action="dispositivos:perdido" data-id="${esc(d.id)}" data-perdido="${d.perdido ? '0' : '1'}">
            ${d.perdido ? 'Recuperada' : 'Marcar perdida'}
          </button>
        </div>
      </div>`;
  }

  function espacioPanel() {
    const uso = Store.espacio();
    const tono = uso.mb >= uso.avisoMB ? 'danger' : uso.porcentaje >= 60 ? 'warn' : 'ok';
    const cifra = (mb) =>
      mb < 0.1
        ? `${Math.round(mb * 1024)} KB`
        : mb >= 1024
        ? `${(mb / 1024).toFixed(1).replace('.', ',')} GB`
        : `${mb.toFixed(2).replace('.', ',')} MB`;

    const consejo = !uso.grande
      ? tono === 'danger'
        ? 'Casi lleno, y en este navegador solo hay 5 MB. Exporta una copia y avisa a Synkra antes de seguir.'
        : 'Este navegador solo deja guardar 5 MB. Instalada como aplicación, la misma app dispone de todo el disco del aparato.'
      : tono === 'danger'
      ? 'Se está acabando el disco del aparato. Exporta una copia y avisa a Synkra.'
      : 'Sitio de sobra: no hay que archivar nada ni borrar cursos anteriores. Cabe el histórico completo del colegio.';

    const permanencia =
      uso.permanente === true
        ? 'El navegador se ha comprometido a no borrar estos datos para hacer sitio.'
        : uso.permanente === false
        ? 'El navegador podría borrar estos datos si el aparato se queda sin disco. Instalada como aplicación no pasa.'
        : '';

    return section(
      'Espacio ocupado',
      `<p class="panel__text">
         <strong>${esc(cifra(uso.mb))}</strong> de ${esc(cifra(uso.limiteMB))} que da este dispositivo · ${uso.porcentaje < 1 ? 'menos del 1' : uso.porcentaje} %
       </p>
       <div class="gauge gauge--${tono}" role="img" aria-label="Ocupado el ${uso.porcentaje} por ciento">
         <span class="gauge__fill" style="width:${Math.max(uso.porcentaje, 2)}%"></span>
       </div>
       <p class="panel__text">${esc(consejo)}</p>
       ${permanencia ? `<p class="panel__text panel__text--dim">${esc(permanencia)}</p>` : ''}
       ${
         uso.mayores.length
           ? `<dl class="details">
                ${uso.mayores
                  .map(
                    (item) => `<div>
                      <dt>${esc(NOMBRES_COLECCION[item.nombre] || item.nombre)}</dt>
                      <dd>${esc(cifra(item.bytes / (1024 * 1024)))} · ${item.registros} ${item.registros === 1 ? 'registro' : 'registros'}</dd>
                    </div>`
                  )
                  .join('')}
              </dl>`
           : ''
       }`
    );
  }

  /**
   * Los colores que se pueden elegir.
   *
   * `muestra` y `sobre` son solo para pintar el botón del selector; los
   * colores que usa la aplicación de verdad viven en la hoja de estilos, una
   * paleta completa por tema, para que el contraste esté garantizado.
   */
  const COLORES = [
    { clave: 'esmeralda', nombre: 'Esmeralda', muestra: '#16b981', sobre: '#04120d' },
    { clave: 'azul', nombre: 'Azul', muestra: '#3b8ef0', sobre: '#ffffff' },
    { clave: 'violeta', nombre: 'Violeta', muestra: '#a06ef5', sobre: '#ffffff' },
    { clave: 'cian', nombre: 'Cian', muestra: '#26c3d6', sobre: '#04181c' },
    { clave: 'ambar', nombre: 'Ámbar', muestra: '#f0a83a', sobre: '#1a1200' },
    { clave: 'coral', nombre: 'Coral', muestra: '#f0705f', sobre: '#ffffff' },
    { clave: 'rosa', nombre: 'Rosa', muestra: '#ec6cae', sobre: '#ffffff' },
  ];

  function renderAjustes() {
    const business = Store.business;
    const prefs = Store.getPrefs();
    const theme = prefs.theme || 'dark';
    const dayNames = { mon: 'Lunes', tue: 'Martes', wed: 'Miércoles', thu: 'Jueves', fri: 'Viernes', sat: 'Sábado', sun: 'Domingo' };

    const businessSections = business
      ? `
      ${section(
        'Datos del negocio',
        `<dl class="details">
          <div><dt>Nombre</dt><dd>${esc(business.name)}</dd></div>
          <div><dt>Código</dt><dd>${esc(business.code)}</dd></div>
          <div><dt>Dirección</dt><dd>${esc(business.address || '—')}</dd></div>
          <div><dt>Teléfono</dt><dd>${esc(business.phone || '—')}</dd></div>
          <div><dt>Email</dt><dd>${esc(business.email || '—')}</dd></div>
        </dl>
        ${Store.isBusinessAdmin() ? `<div class="panel__actions"><button class="btn btn--primary" data-action="config:business">Editar datos</button></div>` : ''}`
      )}
      ${(Store.hasModule('pos') || Store.hasModule('sales')) && Store.isBusinessAdmin() ? cobroNfcPanel(business) : ''}
      ${Store.isBusinessAdmin() ? llamadasIaPanel() : ''}
      ${section(
        'Horario de apertura',
        `<div class="hours">
          ${Object.entries(dayNames)
            .map(([key, label]) => {
              const day = business.config.hours[key] || { open: '', close: '' };
              const closed = !day.open || !day.close;
              return `<div class="hours__row ${closed ? 'is-closed' : ''}">
                        <span>${label}</span>
                        <span>${closed ? 'Cerrado' : `${esc(day.open)} – ${esc(day.close)}`}</span>
                      </div>`;
            })
            .join('')}
        </div>
        ${Store.isBusinessAdmin() ? `<div class="panel__actions"><button class="btn btn--ghost" data-action="config:hours">Editar horario</button></div>` : ''}`
      )}
      ${section(
        'Avisos',
        `<div class="toggles">
          ${[
            { key: 'stock', label: 'Avisarme cuando un producto baje del mínimo' },
            { key: 'citas', label: 'Avisarme al crear citas o reservas' },
            { key: 'ventas', label: 'Avisarme al registrar ventas' },
          ]
            .map(
              (item) => `
            <label class="toggle">
              <input type="checkbox" data-change="config:notif" data-key="${item.key}" ${business.config.notifications[item.key] ? 'checked' : ''}>
              <span>${esc(item.label)}</span>
            </label>`
            )
            .join('')}
        </div>`
      )}`
      : '';

    return `
      ${pageHeader({ title: 'Ajustes', subtitle: 'Apariencia, datos y copias de seguridad' })}
      ${section(
        'Apariencia',
        `<div class="theme-picker">
          ${[
            { value: 'dark', label: 'Oscuro', icon: '🌙' },
            { value: 'light', label: 'Claro', icon: '☀️' },
            { value: 'auto', label: 'Automático', icon: '🌗' },
          ]
            .map(
              (option) => `
            <button class="theme-option ${theme === option.value ? 'is-active' : ''}" data-action="config:theme" data-value="${option.value}">
              <span aria-hidden="true">${option.icon}</span><span>${esc(option.label)}</span>
            </button>`
            )
            .join('')}
        </div>
        <p class="panel__text">Color de la aplicación</p>
        <div class="colores" role="group" aria-label="Color de la aplicación">
          ${COLORES.map(
            (c) => `
            <button class="color-opcion ${(prefs.color || 'esmeralda') === c.clave ? 'is-active' : ''}"
                    style="background:${c.muestra}; color:${c.sobre}"
                    data-action="config:color" data-value="${esc(c.clave)}"
                    title="${esc(c.nombre)}" aria-label="${esc(c.nombre)}"
                    aria-pressed="${(prefs.color || 'esmeralda') === c.clave}"></button>`
          ).join('')}
        </div>
        <p class="field__hint">Se queda en este aparato. En un local con varias tablets iguales,
        el color es lo que te dice de un vistazo cuál es la tuya.</p>`
      )}
      ${businessSections}
      ${syncPanel()}
      ${syncSynkraPanel()}
      ${actualizacionPanel()}
      ${miCuentaPanel()}
      ${seguridadPanel()}
      ${dispositivosPanel()}
      ${espacioPanel()}
      ${integridadPanel()}
      ${section(
        'Copia de seguridad',
        `<p class="panel__text">Los datos viven en este dispositivo. Exporta una copia con regularidad.</p>
         <div class="panel__actions">
           <button class="btn btn--primary" data-action="config:export">⬇️ Exportar copia</button>
           <button class="btn btn--ghost" data-action="config:import">⬆️ Restaurar copia</button>
         </div>`
      )}
      ${section(
        'Zona de riesgo',
        `<p class="panel__text">Se borrarán todos los negocios, usuarios y registros de este dispositivo.</p>
         <div class="panel__actions">
           <button class="btn btn--danger" data-action="config:reset">⚠️ Borrar todos los datos</button>
         </div>`
      )}`;
  }

  /* ------------------------------------------------------- REGISTRO ------ */

  /**
   * roles: 'admin' (admin de negocio), 'empleado', 'synkra'.
   * module: si se indica, la vista solo existe si el negocio tiene el módulo.
   */
  const registry = {
    inicio:      { label: 'Inicio', icon: '🏠', roles: ['admin'], render: renderInicio },
    agenda:      { label: 'Agenda', icon: '📅', roles: ['admin', 'empleado'], module: 'appointments', render: renderAgenda },
    pos:         { label: 'TPV', icon: '🖥️', roles: ['admin', 'empleado'], module: 'pos', render: renderPos },
    ventas:      { label: 'Ventas', icon: '💰', roles: ['admin'], module: 'sales', render: renderVentas },
    inventario:  { label: 'Inventario', icon: '📦', roles: ['admin', 'empleado'], module: 'inventory', render: renderInventario },
    // Solo administración: enseña márgenes y costes, que no es información
    // para quien está detrás del mostrador.
    rentabilidad: { label: 'Rentabilidad', icon: '📈', roles: ['admin'], module: 'inventory', render: renderRentabilidad },
    prevision:   { label: 'Previsión', icon: '🔮', roles: ['admin'], module: 'inventory', render: renderPrevision },
    carta:       { label: 'Carta digital', icon: '📋', roles: ['admin'], module: 'inventory', render: renderCarta },
    albaran:     { label: 'Leer albarán', icon: '📸', roles: ['admin'], module: 'inventory', render: renderAlbaran },
    mesas:       { label: 'Sala', icon: '🍽️', roles: ['admin', 'empleado'], module: 'kitchen', render: renderMesas },
    cocina:      { label: 'Cocina', icon: '🍳', roles: ['admin', 'empleado'], module: 'kitchen', render: renderCocina },
    // Fuera de MENU_ORDER a propósito: se entra desde Cocina, no desde el menú.
    cocinaTv:    { label: 'Modo pantalla', icon: '📺', roles: ['admin', 'empleado'], module: 'kitchen', render: renderCocinaPantalla },
    delivery:    { label: 'Delivery', icon: '🚴', roles: ['admin', 'empleado'], module: 'delivery', render: renderDelivery },
    servicios:   { label: 'Servicios', icon: '💇', roles: ['admin'], module: 'appointments', render: renderServicios },
    clientes:    { get label() { return personaLabel(true); }, icon: '⭐', roles: ['admin', 'empleado'], module: 'loyalty', render: renderClientes },
    vehiculos:   { label: 'Vehículos', icon: '🚗', roles: ['admin', 'empleado'], module: 'vehicles', render: renderVehiculos },
    ordenes:     { label: 'Órdenes', icon: '🧾', roles: ['admin', 'empleado'], module: 'workorders', render: renderOrdenes },
    alumnos:     { label: 'Alumnos', icon: '🎓', roles: ['admin', 'empleado'], module: 'students', render: renderAlumnos },
    asistencia:  { label: 'Asistencia', icon: '📋', roles: ['admin', 'empleado'], module: 'attendance', render: renderAsistencia },
    notas:       { label: 'Notas', icon: '📊', roles: ['admin', 'empleado'], module: 'grades', render: renderNotas },
    recibos:     { label: 'Recibos', icon: '🧮', roles: ['admin'], module: 'tuition', render: renderRecibos },
    equipo:      { label: 'Equipo', icon: '👥', roles: ['admin'], module: 'employees', render: renderEquipo },
    turnos:      { label: 'Turnos', icon: '🗓️', roles: ['admin'], module: 'shifts', render: renderTurnos },
    ausencias:   { label: 'Ausencias', icon: '🏖️', roles: ['admin'], module: 'employees', render: renderAusencias },
    nominasAdmin:{ label: 'Nóminas', icon: '💳', roles: ['admin'], module: 'employees', render: renderNominasAdmin },
    bandeja:     { label: 'Mensajes', icon: '✉️', roles: ['admin'], module: 'employees', render: renderBandeja },
    contratos:   { label: 'Contratos', icon: '📄', roles: ['admin'], module: 'documents', render: renderContratos },
    soporte:     { label: 'Soporte', icon: '💬', roles: ['admin'], module: 'chat', render: renderSoporte },

    espacio:     { label: 'Mi espacio', icon: '🏠', roles: ['empleado'], render: renderMiEspacio },
    fichaje:     { label: 'Fichaje', icon: '⏰', roles: ['empleado'], render: renderFichaje },
    fichajes:    { label: 'Mis fichajes', icon: '📆', roles: ['admin', 'empleado'], render: renderCalendarioFichajes },
    tareas:      { label: 'Tareas', icon: '✅', roles: ['admin', 'empleado'], render: renderTareas },
    vacaciones:  { label: 'Vacaciones', icon: '🏖️', roles: ['empleado'], render: renderVacaciones },
    nominas:     { label: 'Nóminas', icon: '💳', roles: ['empleado'], render: renderNominas },
    documentos:  { label: 'Documentos', icon: '📁', roles: ['empleado'], render: renderDocumentos },
    mensajes:    { label: 'Mensajes', icon: '💬', roles: ['empleado'], render: renderMensajes },

    panel:            { label: 'Panel', icon: '📊', roles: ['synkra'], render: renderPanelSynkra },
    calendario:       { label: 'Mi calendario', icon: '📅', roles: ['synkra'], render: renderCalendario },
    negocios:         { label: 'Negocios', icon: '🏢', roles: ['synkra'], render: renderNegocios },
    parque:           { label: 'Dispositivos', icon: '📱', roles: ['synkra'], render: renderParque },
    crm:              { label: 'CRM', icon: '🎯', roles: ['synkra'], render: renderCrm },
    facturacion:      { label: 'Facturación', icon: '🧾', roles: ['synkra'], render: renderFacturacion },
    contratosSynkra:  { label: 'Contratos', icon: '📄', roles: ['synkra'], render: renderContratosSynkra },
    nominasSynkra:    { label: 'Nóminas', icon: '💳', roles: ['synkra'], render: renderNominasSynkra },
    referidos:        { label: 'Referidos', icon: '🤝', roles: ['synkra'], render: renderReferidos },
    alertas:          { label: 'Alertas', icon: '🔔', roles: ['synkra'], render: renderAlertas },
    wiki:             { label: 'Wiki', icon: '📚', roles: ['synkra'], render: renderWiki },
    licencias:   { label: 'Licencias', icon: '🔑', roles: ['synkra'], render: renderLicencias },
    actividad:   { label: 'Actividad', icon: '📜', roles: ['synkra'], render: renderActividad },

    ajustes:     { label: 'Ajustes', icon: '⚙️', roles: ['admin', 'empleado', 'synkra'], render: renderAjustes },
  };

  /**
   * Orden del menú por rol. La primera entrada disponible es la pantalla de
   * bienvenida, así que cada perfil empieza donde le resulta útil.
   */
  const MENU_ORDER = {
    admin: [
      'inicio', 'agenda', 'alumnos', 'asistencia', 'notas', 'recibos',
      'vehiculos', 'ordenes', 'pos', 'ventas', 'cocina', 'mesas', 'delivery', 'inventario', 'albaran', 'prevision', 'rentabilidad', 'carta',
      'clientes', 'servicios', 'equipo', 'turnos', 'fichajes', 'tareas', 'ausencias', 'nominasAdmin',
      'bandeja', 'contratos', 'soporte', 'ajustes',
    ],
    empleado: [
      'espacio', 'fichaje', 'fichajes', 'agenda', 'asistencia', 'alumnos', 'notas',
      'vehiculos', 'ordenes', 'pos', 'cocina', 'mesas', 'delivery', 'inventario',
      'clientes', 'tareas', 'vacaciones', 'nominas', 'documentos', 'mensajes', 'ajustes',
    ],
    synkra: [
      // El calendario va el segundo a propósito: en el móvil solo caben cinco
      // secciones abajo y el resto quedan detrás del «Más». Una agenda que hay
      // que ir a buscar es una agenda que no se mira.
      'panel', 'calendario', 'negocios', 'parque', 'crm', 'facturacion', 'contratosSynkra', 'licencias',
      'referidos', 'nominasSynkra', 'alertas', 'wiki', 'actividad', 'ajustes',
    ],
  };

  /** Vistas disponibles para el usuario actual, en orden de menú. */
  /**
   * Secciones que no hacen falta el primer día.
   *
   * Un colegio abría la aplicación y se encontraba catorce apartados en la
   * barra: inicio, alumnos, asistencia, notas, recibos, equipo, turnos,
   * tareas, ausencias, nóminas, mensajes, contratos, soporte y ajustes. Eso
   * no se lee como «completo», se lee como «complicado», y lo que parece
   * complicado no se compra.
   *
   * Estas se guardan detrás de «Ver todo». No se quitan: siguen ahí, a un
   * toque, y en el móvil siguen saliendo en «Más».
   */
  const AVANZADAS = new Set([
    'ventas', 'servicios', 'clientes', 'delivery', 'rentabilidad', 'albaran', 'carta',
    'equipo', 'turnos', 'tareas', 'ausencias', 'nominasAdmin', 'nominas',
    'bandeja', 'contratos', 'documentos', 'vacaciones', 'mensajes',
    // Soporte también: la administración ya tiene el botón flotante de
    // «Habla con Synkra», y es el único perfil que ve esta sección. Tenerla
    // dos veces en pantalla no ayuda a nadie.
    'soporte',
  ]);

  /**
   * @param {{ todo?: boolean, incluir?: string }} opciones
   *   `todo` trae también las avanzadas. `incluir` fuerza una sección aunque
   *   sea avanzada: hace falta para no dejar al usuario en una pantalla que
   *   no aparece en su propio menú.
   */
  function available({ todo = true, incluir = null } = {}) {
    const role = Store.isSynkraAdmin() ? 'synkra' : Store.isBusinessAdmin() ? 'admin' : 'empleado';
    return MENU_ORDER[role]
      .map((id) => ({ id, ...registry[id] }))
      .filter((view) => view.roles && view.roles.includes(role))
      .filter((view) => !view.module || Store.hasModule(view.module))
      .filter((view) => todo || !AVANZADAS.has(view.id) || view.id === incluir);
  }

  /** Cuántas quedan escondidas, para poder decirlo en el botón. */
  const cuantasAvanzadas = () => available().length - available({ todo: false }).length;

  return {
    registry, available, cuantasAvanzadas, ui,
    stateBadge, emptyState, listRow, section,
    staffName, openFichaje, openDescanso, workedMinutesToday, agendaItems, isRestaurant,
    monthMinutes, monthExtraMinutes, EXTRA_RATE,
    vehiculoLabel, clienteName, daysUntil, ORDEN_FLOW,
    alumnoName, claseName, claseActiva, isSchool, isClinic, personaLabel, edad,
    SECCION_LABEL,
    computeAlertas, businessName, LEAD_STAGES,
  };
})();
