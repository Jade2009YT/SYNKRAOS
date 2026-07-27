/* ==========================================================================
   SynkraOS · reports.js
   Informes imprimibles (cierre diario, balance mensual, nóminas, presupuestos).

   No se usa ninguna librería de PDF. El código antiguo llamaba a jsPDF sin
   cargarla nunca, así que fallaba siempre. En lugar de incrustar 350 KB de
   dependencia, se genera un documento HTML con estilos de impresión y se abre
   el diálogo del sistema: en Android y en escritorio, "Guardar como PDF" está
   ahí mismo. Funciona sin conexión y sin añadir peso.
   ========================================================================== */

const Reports = (() => {
  'use strict';

  const { esc, money, formatDate, formatDuration } = S;

  /* ------------------------------------------------------------ PLANTILLA */

  /** Estilos del documento. Van embebidos: la ventana de impresión es aislada. */
  const PRINT_CSS = `
    @page { size: A4; margin: 16mm 14mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font: 11pt/1.5 -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #111; background: #fff; padding: 0;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    header.doc { display: flex; justify-content: space-between; align-items: flex-start;
      gap: 20px; padding-bottom: 14px; border-bottom: 2px solid #111; margin-bottom: 22px; }
    .doc__biz { font-size: 16pt; font-weight: 700; letter-spacing: -0.02em; }
    .doc__meta { font-size: 9pt; color: #555; margin-top: 3px; line-height: 1.45; }
    .doc__title { font-size: 13pt; font-weight: 700; text-align: right; }
    .doc__sub { font-size: 9pt; color: #555; text-align: right; margin-top: 3px; }

    h2 { font-size: 11pt; margin: 22px 0 8px; padding-bottom: 5px;
      border-bottom: 1px solid #ccc; text-transform: uppercase; letter-spacing: 0.06em; }
    h2:first-of-type { margin-top: 0; }

    table { width: 100%; border-collapse: collapse; font-size: 10pt; }
    th { text-align: left; font-weight: 600; padding: 6px 8px; background: #f2f2f2;
      border-bottom: 1px solid #ccc; }
    td { padding: 6px 8px; border-bottom: 1px solid #eee; }
    tr:last-child td { border-bottom: none; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    tfoot td { font-weight: 700; border-top: 2px solid #111; border-bottom: none; padding-top: 8px; }

    .cards { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
    .card { flex: 1 1 130px; padding: 10px 12px; border: 1px solid #ddd; border-radius: 6px; }
    .card__l { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.06em; color: #666; }
    .card__v { font-size: 15pt; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }

    .empty { padding: 14px; font-size: 10pt; color: #777; font-style: italic; }
    footer.doc { margin-top: 28px; padding-top: 10px; border-top: 1px solid #ddd;
      font-size: 8pt; color: #777; display: flex; justify-content: space-between; }
    .sig { margin-top: 26px; display: flex; gap: 40px; }
    .sig__box { flex: 1; }
    .sig__line { border-top: 1px solid #111; margin-top: 42px; padding-top: 5px; font-size: 9pt; }
    tr, .card { break-inside: avoid; }
    /* Barra de acciones en el flujo, no flotante: superpuesta tapaba la
       cabecera del documento. Desaparece al imprimir. */
    .noprint { display: flex; gap: 8px; justify-content: flex-end;
      padding: 10px 0 16px; margin-bottom: 4px; border-bottom: 1px solid #eee; }
    .noprint button { font: inherit; padding: 9px 18px; border-radius: 8px; cursor: pointer;
      border: 1px solid #111; background: #111; color: #fff; }
    .noprint button.alt { background: #fff; color: #111; }
    @media print { .noprint { display: none !important; } }
  `;

  /** Abre una ventana con el documento y lanza el diálogo de impresión. */
  function open(title, bodyHtml) {
    const business = Store.business;
    const win = window.open('', '_blank');

    if (!win) {
      S.toast('El navegador ha bloqueado la ventana. Permite las ventanas emergentes para imprimir.', 'error', 7000);
      return null;
    }

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
      <title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>
      <div class="noprint">
        <button onclick="window.print()">Imprimir o guardar en PDF</button>
        <button class="alt" onclick="window.close()">Cerrar</button>
      </div>
      <header class="doc">
        <div>
          <div class="doc__biz">${esc(business ? business.name : 'SynkraOS')}</div>
          <div class="doc__meta">
            ${esc(business?.address || '')}${business?.address ? '<br>' : ''}
            ${esc(business?.phone || '')}${business?.phone && business?.email ? ' · ' : ''}${esc(business?.email || '')}
          </div>
        </div>
        <div>
          <div class="doc__title">${esc(title)}</div>
          <div class="doc__sub">Emitido el ${esc(formatDate(S.today(), { day: 'numeric', month: 'long', year: 'numeric' }))}</div>
        </div>
      </header>
      ${bodyHtml}
      <footer class="doc">
        <span>${esc(business ? business.code : 'SynkraOS')} · generado por SynkraOS</span>
        <span>${esc(new Date().toLocaleString('es-ES'))}</span>
      </footer>
      </body></html>`;

    win.document.write(html);
    win.document.close();
    // El diálogo se lanza tras el render para que el documento salga completo.
    win.addEventListener('load', () => setTimeout(() => win.print(), 250));
    return win;
  }

  /* ------------------------------------------------------------ UTILIDADES */

  const table = (headers, rows, footer) => {
    if (!rows.length) return '<p class="empty">Sin movimientos en este periodo.</p>';
    return `<table>
      <thead><tr>${headers.map((h) => `<th${h.num ? ' class="num"' : ''}>${esc(h.label ?? h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${row.map((cell, i) => `<td${headers[i]?.num ? ' class="num"' : ''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
      ${footer ? `<tfoot><tr>${footer.map((cell, i) => `<td${headers[i]?.num ? ' class="num"' : ''}>${cell}</td>`).join('')}</tr></tfoot>` : ''}
    </table>`;
  };

  const cards = (items) =>
    `<div class="cards">${items
      .map((item) => `<div class="card"><div class="card__l">${esc(item.label)}</div><div class="card__v">${esc(item.value)}</div></div>`)
      .join('')}</div>`;

  const sumBy = (list, key) => list.reduce((total, item) => total + (Number(item[key]) || 0), 0);

  /* --------------------------------------------------------- CIERRE DIARIO */

  function daily(fecha = S.today()) {
    const bucket = Store.bucket();
    const ventas = bucket.ventas.filter((v) => v.fecha === fecha).sort((a, b) => String(a.hora).localeCompare(b.hora));
    const total = sumBy(ventas, 'importe');

    const porMetodo = ventas.reduce((acc, v) => {
      acc[v.metodo] = (acc[v.metodo] || 0) + Number(v.importe || 0);
      return acc;
    }, {});

    const agenda = Views.isRestaurant()
      ? bucket.reservas.filter((r) => r.fecha === fecha)
      : bucket.citas.filter((c) => c.fecha === fecha);

    const fichajes = bucket.fichajes.filter((f) => f.fecha === fecha);
    const stockBajo = bucket.productos.filter((p) => Number(p.stock) <= Number(p.min));

    let body = `<h2>Resumen</h2>${cards([
      { label: 'Facturado', value: money(total) },
      { label: 'Operaciones', value: String(ventas.length) },
      { label: 'Ticket medio', value: money(ventas.length ? total / ventas.length : 0) },
      { label: Views.isRestaurant() ? 'Reservas' : 'Citas', value: String(agenda.length) },
    ])}`;

    body += `<h2>Ventas del día</h2>${table(
      ['Hora', 'Concepto', 'Método', { label: 'Importe', num: true }],
      ventas.map((v) => [esc(v.hora), esc(v.concepto), esc(S.capitalize(v.metodo)), esc(money(v.importe))]),
      ['', '', 'TOTAL', esc(money(total))]
    )}`;

    if (Object.keys(porMetodo).length) {
      body += `<h2>Desglose por forma de pago</h2>${table(
        ['Forma de pago', { label: 'Importe', num: true }],
        Object.entries(porMetodo).map(([metodo, importe]) => [esc(S.capitalize(metodo)), esc(money(importe))])
      )}`;
    }

    if (agenda.length) {
      body += `<h2>${Views.isRestaurant() ? 'Reservas' : 'Citas'}</h2>${table(
        ['Hora', 'Cliente', 'Detalle', 'Estado'],
        agenda
          .sort((a, b) => String(a.hora).localeCompare(b.hora))
          .map((i) => [esc(i.hora), esc(i.cliente), esc(i.servicio || `${i.personas} personas`), esc(S.capitalize(i.estado))])
      )}`;
    }

    if (fichajes.length) {
      body += `<h2>Jornadas registradas</h2>${table(
        ['Persona', 'Entrada', 'Salida', { label: 'Horas', num: true }, 'Firmado'],
        fichajes.map((f) => [
          esc(Views.staffName(f.userId)),
          esc(f.horaEntrada),
          esc(f.horaSalida || 'en curso'),
          esc(formatDuration(S.minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime()))),
          f.firmaEntrada ? 'Sí' : 'No',
        ])
      )}`;
    }

    if (stockBajo.length) {
      body += `<h2>Productos bajo mínimos</h2>${table(
        ['Producto', 'Categoría', { label: 'Stock', num: true }, { label: 'Mínimo', num: true }],
        stockBajo.map((p) => [esc(p.nombre), esc(p.categoria || '—'), esc(p.stock), esc(p.min)])
      )}`;
    }

    body += `<div class="sig">
      <div class="sig__box"><div class="sig__line">Responsable del cierre</div></div>
      <div class="sig__box"><div class="sig__line">Fecha y firma</div></div>
    </div>`;

    return open(`Cierre diario · ${formatDate(fecha, { day: 'numeric', month: 'long', year: 'numeric' })}`, body);
  }

  /* ------------------------------------------------------- BALANCE MENSUAL */

  function monthly(month = S.today().slice(0, 7)) {
    const bucket = Store.bucket();
    const enMes = (fecha) => String(fecha || '').startsWith(month);

    const ventas = bucket.ventas.filter((v) => enMes(v.fecha));
    const total = sumBy(ventas, 'importe');

    // Agrupación por día para ver la evolución del mes.
    const porDia = ventas.reduce((acc, v) => {
      acc[v.fecha] = (acc[v.fecha] || 0) + Number(v.importe || 0);
      return acc;
    }, {});
    const dias = Object.keys(porDia).sort();
    const mejorDia = dias.reduce((best, dia) => (porDia[dia] > (porDia[best] || 0) ? dia : best), dias[0]);

    const porMetodo = ventas.reduce((acc, v) => {
      acc[v.metodo] = (acc[v.metodo] || 0) + Number(v.importe || 0);
      return acc;
    }, {});

    const [year, m] = month.split('-');
    const nombreMes = new Date(Number(year), Number(m) - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

    let body = `<h2>Resumen del mes</h2>${cards([
      { label: 'Facturado', value: money(total) },
      { label: 'Operaciones', value: String(ventas.length) },
      { label: 'Ticket medio', value: money(ventas.length ? total / ventas.length : 0) },
      { label: 'Días con ventas', value: String(dias.length) },
    ])}`;

    if (mejorDia) {
      body += `<p class="empty">Mejor día: ${esc(formatDate(mejorDia, { weekday: 'long', day: 'numeric', month: 'long' }))} con ${esc(money(porDia[mejorDia]))}.</p>`;
    }

    body += `<h2>Evolución diaria</h2>${table(
      ['Día', { label: 'Importe', num: true }],
      dias.map((dia) => [esc(formatDate(dia, { weekday: 'short', day: 'numeric', month: 'short' })), esc(money(porDia[dia]))]),
      ['TOTAL', esc(money(total))]
    )}`;

    body += `<h2>Formas de pago</h2>${table(
      ['Forma de pago', { label: 'Importe', num: true }, { label: '%', num: true }],
      Object.entries(porMetodo).map(([metodo, importe]) => [
        esc(S.capitalize(metodo)),
        esc(money(importe)),
        esc(total ? `${Math.round((importe / total) * 100)} %` : '—'),
      ])
    )}`;

    // Horas trabajadas por persona, base para revisar las nóminas del mes.
    const equipo = Store.staff();
    if (equipo.length) {
      const filas = equipo.map((user) => {
        const minutos = Views.monthMinutes(user.id, month);
        const extra = Views.monthExtraMinutes(user.id, month);
        return [esc(user.name), esc(user.position || '—'), esc(formatDuration(minutos)), esc(formatDuration(extra))];
      });
      body += `<h2>Horas del equipo</h2>${table(
        ['Persona', 'Puesto', { label: 'Trabajadas', num: true }, { label: 'Extra', num: true }],
        filas
      )}`;
    }

    if (Store.hasModule('workorders')) {
      const ordenes = bucket.ordenes.filter((o) => enMes(o.fecha));
      if (ordenes.length) {
        body += `<h2>Órdenes de taller</h2>${table(
          ['Nº', 'Vehículo', 'Estado', { label: 'Importe', num: true }],
          ordenes.map((o) => [esc(o.numero), esc(Views.vehiculoLabel(o.vehiculoId)), esc(S.capitalize(o.estado)), esc(money(o.total))]),
          ['', '', 'TOTAL', esc(money(sumBy(ordenes, 'total')))]
        )}`;
      }
    }

    return open(`Balance mensual · ${S.capitalize(nombreMes)}`, body);
  }

  /* ---------------------------------------------------- FACTURA DE SYNKRA */

  /** Factura que Synkra emite a uno de sus negocios cliente. */
  function invoice(factura) {
    const business = Store.data.businesses.find((b) => b.id === factura.businessId);
    const base = Number(factura.importe) || 0;
    const iva = base * 0.21;

    const body = `
      <h2>Datos de facturación</h2>
      <table>
        <tbody>
          <tr><td><strong>Cliente</strong></td><td>${esc(business ? business.name : factura.businessId)}</td></tr>
          <tr><td><strong>Dirección</strong></td><td>${esc(business?.address || '—')}</td></tr>
          <tr><td><strong>Factura nº</strong></td><td>${esc(factura.numero)}</td></tr>
          <tr><td><strong>Fecha de emisión</strong></td><td>${esc(formatDate(factura.fecha, { day: 'numeric', month: 'long', year: 'numeric' }))}</td></tr>
          <tr><td><strong>Vencimiento</strong></td><td>${esc(formatDate(factura.vencimiento, { day: 'numeric', month: 'long', year: 'numeric' }))}</td></tr>
        </tbody>
      </table>

      <h2>Detalle</h2>
      ${table(
        ['Concepto', { label: 'Importe', num: true }],
        [[esc(factura.concepto), esc(money(base))]],
        ['', '']
      )}
      <table style="margin-top:-1px">
        <tbody>
          <tr><td>Base imponible</td><td class="num">${esc(money(base))}</td></tr>
          <tr><td>IVA (21 %)</td><td class="num">${esc(money(iva))}</td></tr>
        </tbody>
        <tfoot><tr><td>TOTAL</td><td class="num">${esc(money(base + iva))}</td></tr></tfoot>
      </table>

      <p class="empty">Documento informativo generado por SynkraOS. Verifica los requisitos de facturación
      que te apliquen antes de entregarlo a un cliente.</p>`;

    // La cabecera usa los datos del negocio activo; aquí emite Synkra.
    const win = window.open('', '_blank');
    if (!win) {
      S.toast('El navegador ha bloqueado la ventana emergente.', 'error', 6000);
      return null;
    }
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
      <title>Factura ${esc(factura.numero)}</title><style>${PRINT_CSS}</style></head><body>
      <div class="noprint">
        <button onclick="window.print()">Imprimir o guardar en PDF</button>
        <button class="alt" onclick="window.close()">Cerrar</button>
      </div>
      <header class="doc">
        <div><div class="doc__biz">Synkra</div>
        <div class="doc__meta">rodri@synkra.es</div></div>
        <div><div class="doc__title">Factura ${esc(factura.numero)}</div>
        <div class="doc__sub">${esc(formatDate(factura.fecha, { day: 'numeric', month: 'long', year: 'numeric' }))}</div></div>
      </header>
      ${body}
      <footer class="doc"><span>Synkra · generado por SynkraOS</span><span>${esc(new Date().toLocaleString('es-ES'))}</span></footer>
      </body></html>`);
    win.document.close();
    win.addEventListener('load', () => setTimeout(() => win.print(), 250));
    return win;
  }

  return { daily, monthly, invoice, open };
})();
