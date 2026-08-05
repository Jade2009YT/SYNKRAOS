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

  /**
   * El logo, incrustado.
   *
   * Va como SVG dentro del propio documento y no como <img src="...">: estos
   * documentos se abren en una ventana nueva, se guardan en PDF y se mandan
   * por correo. Un logo enlazado a un archivo se ve roto en cuanto el PDF sale
   * del equipo, que es justo cuando lo mira el cliente.
   */
  const LOGO = (alto = 34) => `
    <svg width="${alto}" height="${alto}" viewBox="0 0 512 512" aria-label="SynkraOS" style="vertical-align:middle">
      <defs>
        <linearGradient id="lg${alto}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#12181c"/><stop offset="1" stop-color="#06090b"/>
        </linearGradient>
        <linearGradient id="lm${alto}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#2ee6a8"/><stop offset="1" stop-color="#0e9268"/>
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill="url(#lg${alto})"/>
      <path d="M330 168c-16-24-45-38-79-38-46 0-79 25-79 62 0 34 25 51 72 62l22 5c47 11 72 28 72 62 0 37-33 62-79 62-34 0-63-14-79-38"
            fill="none" stroke="url(#lm${alto})" stroke-width="34" stroke-linecap="round"/>
      <circle cx="256" cy="256" r="17" fill="#06090b"/>
    </svg>`;


  /* ------------------------------------------------------ CARTEL DE PRECIOS */

  /**
   * Cartel comercial de una hoja: las tres formas de contratar, de un vistazo.
   *
   * Es lo que se deja encima de la mesa al salir de una visita, o lo que se
   * manda por correo antes de ir. Por eso cabe en un A4, se lee de lejos y no
   * tiene letra pequeña que obligue a preguntar.
   *
   * Los precios salen de la tarifa del almacén, no del código: si dirección
   * los cambia en Ajustes, el cartel sale con los nuevos sin tocar nada.
   */
  function priceSheet() {
    const t = Store.tarifa || {};
    const permanente = Number(t.licenciaPermanente) || 3500;
    const anual = Number(t.licenciaAnual) || 750;
    const soporte = Number(t.soporteMensual) || 50;
    const ampliado = Number(t.soporteAmpliadoMensual) || 75;
    const anios = Number(t.soporteObligatorioAnios) || 3;

    /*
       `useGrouping: 'always'` no sobra: el formateador español, por defecto, no
       separa los miles hasta cinco cifras, así que 3500 salía «3500 €». En un
       cartel comercial «3.500 €» se lee de un golpe y lo otro no.
    */
    const redondo = (n) =>
      `${new Intl.NumberFormat('es-ES', { useGrouping: 'always' }).format(Math.round(n))} €`;
    const soporteAnual = soporte * 12;
    const primerPago = permanente + soporteAnual;
    const totalTresAnios = permanente + soporteAnual * anios;

    /* Lo que de verdad cubre el soporte. Es donde está el valor, así que se
       enumera entero en vez de dejarlo en «soporte y garantía». */
    const incluye = [
      ['🖥️', 'Servidor en su local', 'Instalado y mantenido por nosotros. Es lo que hace que todo funcione sin internet.'],
      ['☁️', 'Copia diaria en nuestro servidor', 'Cifrada, fuera del negocio y con histórico. Si se inunda el local, los datos siguen.'],
      ['🔄', 'Versiones nuevas', 'Todo lo que se añada al sistema, incluido. Sin pagar de nuevo.'],
      ['🛠️', 'Arreglos y averías', 'Si algo falla, lo arreglamos. Sin factura por cada visita.'],
      ['🛡️', `Garantía del sistema`, `Sin coste durante los primeros ${anios} años. Cubre cualquier fallo nuestro.`],
      ['📞', 'Atención directa', 'Nos llama a nosotros, no a una centralita.'],
      ['🔐', 'Seguridad al día', 'Bloqueo por huella, cifrado y localización de aparatos.'],
      ['🎓', 'Formación del equipo', 'Cada vez que entre alguien nuevo, se le enseña.'],
    ];

    const body = `
      <p class="lead">
        SynkraOS sustituye los cuadernos, los Excel sueltos y los mensajes de WhatsApp por un
        sistema que funciona <strong>sin depender de internet</strong>: los datos viven en el
        propio negocio y siguen ahí aunque se caiga la línea o la luz.
      </p>

      <h2>1 · Elija cómo quiere la licencia</h2>
      <div class="tarifas">
        <div class="tarifa tarifa--destacada">
          <div class="tarifa__cinta">Recomendada</div>
          <div class="tarifa__nombre">Licencia permanente</div>
          <div class="tarifa__precio">${esc(redondo(permanente))}<span class="tarifa__unidad"> pago único</span></div>
          <div class="tarifa__para">Es suya para siempre. No caduca ni hay que renovarla.</div>
          <ul class="tarifa__lista">
            <li>Todos los módulos de su sector</li>
            <li>Instalación y puesta en marcha</li>
            <li>Formación inicial del equipo</li>
            <li>Sin cuota de licencia, nunca más</li>
          </ul>
        </div>
        <div class="tarifa">
          <div class="tarifa__nombre">Licencia anual</div>
          <div class="tarifa__precio">${esc(redondo(anual))}<span class="tarifa__unidad"> / año</span></div>
          <div class="tarifa__para">Para empezar sin un desembolso grande.</div>
          <ul class="tarifa__lista">
            <li>Exactamente las mismas funciones</li>
            <li>Se renueva cada año</li>
            <li>A partir del año ${Math.ceil(permanente / anual)} sale más cara</li>
            <li>Puede pasar a permanente cuando quiera</li>
          </ul>
        </div>
      </div>

      <h2>2 · El soporte va incluido en el contrato</h2>
      <div class="soporte">
        <div class="soporte__cabecera">
          <div>
            <div class="soporte__titulo">Soporte, servidor y garantía</div>
            <div class="soporte__nota">
              Obligatorio mientras dure la licencia. Con la licencia permanente,
              un mínimo de <strong>${anios} años</strong>.
            </div>
          </div>
          <div class="soporte__precios">
            <div class="soporte__precio">${esc(redondo(soporte))}<span class="tarifa__unidad"> / mes</span></div>
            <div class="soporte__desde">los primeros ${anios} años</div>
          </div>
        </div>

        <div class="incluye">
          ${incluye
            .map(
              ([icono, titulo, texto]) => `
            <div class="incluye__item">
              <div class="incluye__icono">${icono}</div>
              <div>
                <div class="incluye__titulo">${esc(titulo)}</div>
                <div class="incluye__texto">${esc(texto)}</div>
              </div>
            </div>`
            )
            .join('')}
        </div>

        <div class="soporte__pie">
          <strong>Pasados los ${anios} años</strong>, si quiere seguir cubierto, la renovación es de
          <strong>${esc(redondo(ampliado))}/mes</strong>. Si no la renueva, el sistema sigue siendo suyo y sigue
          funcionando, pero deja de recibir versiones nuevas, copias en nuestro servidor y asistencia.
        </div>
      </div>

      <h2>3 · Cómo se paga</h2>
      <table>
        <thead><tr><th>Forma de pago</th><th class="num">Al contratar</th><th class="num">Después</th></tr></thead>
        <tbody>
          <tr>
            <td><strong>Mensual</strong> · lo más cómodo</td>
            <td class="num">${esc(redondo(permanente))}</td>
            <td class="num">${esc(redondo(soporte))} / mes</td>
          </tr>
          <tr>
            <td><strong>Anual</strong> · un solo recibo al año</td>
            <td class="num">${esc(redondo(primerPago))}</td>
            <td class="num">${esc(redondo(soporteAnual))} / año</td>
          </tr>
          <tr>
            <td><strong>Todo de una vez</strong> · licencia y los ${anios} años de soporte</td>
            <td class="num">${esc(redondo(totalTresAnios))}</td>
            <td class="num">Nada hasta el año ${anios + 1}</td>
          </tr>
        </tbody>
      </table>

      <div class="pitch">
        <strong>Los dispositivos no van incluidos.</strong>
        Le configuramos el que elija y no le cobramos nada por encima del precio de la tienda.
        La garantía del aparato es la de su fabricante; la del sistema, nuestra.
      </div>

      <p class="fine">
        Precios sin IVA. La instalación fuera de la ciudad puede llevar gastos de desplazamiento,
        que se comunican siempre por adelantado. Documento informativo; no constituye oferta vinculante.
      </p>`;

    return open('Tarifa', body, { emisor: SYNKRA, autoPrint: false });
  }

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
    .doc__left { display: flex; align-items: center; gap: 12px; }
    .doc__logo { line-height: 0; flex-shrink: 0; }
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
    .sheet { break-inside: avoid-page; }
    .sheet + .sheet { margin-top: 34px; padding-top: 26px; border-top: 2px dashed #bbb; }

    /* --- Cartel de precios --- */
    .tarifas { display: flex; gap: 12px; margin: 4px 0 8px; }
    .tarifa { flex: 1; position: relative; padding: 16px 14px; border: 1px solid #ddd;
      border-radius: 10px; break-inside: avoid; }
    .tarifa--destacada { border: 2px solid #0e9268; background: #f6fffb; padding-top: 30px; }
    .tarifa__cinta { position: absolute; top: 0; left: 0; right: 0;
      background: #0e9268; color: #fff; font-size: 7.5pt; font-weight: 700; letter-spacing: 0.08em;
      text-transform: uppercase; padding: 4px 0; text-align: center; border-radius: 8px 8px 0 0; }
    .tarifa__nombre { font-size: 10pt; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.05em; color: #555; }
    .tarifa__precio { font-size: 22pt; font-weight: 700; margin: 6px 0 2px;
      font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
    .tarifa__unidad { font-size: 9pt; font-weight: 400; color: #666; letter-spacing: 0; }
    .tarifa__para { font-size: 9pt; color: #555; margin-bottom: 8px; min-height: 2.6em; }
    .tarifa__lista { list-style: none; font-size: 9pt; line-height: 1.75; }
    .tarifa__lista li::before { content: '✓ '; color: #0e9268; font-weight: 700; }

    /* --- Bloque de soporte obligatorio --- */
    .soporte { border: 1px solid #ddd; border-radius: 10px; overflow: hidden; break-inside: avoid; }
    .soporte__cabecera { display: flex; justify-content: space-between; align-items: center; gap: 16px;
      padding: 12px 16px; background: #111; color: #fff; }
    .soporte__titulo { font-size: 12pt; font-weight: 700; }
    .soporte__nota { font-size: 8.5pt; color: #cfd8d4; margin-top: 2px; }
    .soporte__nota strong { color: #6ee7b7; }
    .soporte__precios { text-align: right; white-space: nowrap; }
    .soporte__precio { font-size: 19pt; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
    .soporte__precio .tarifa__unidad { color: #cfd8d4; }
    .soporte__desde { font-size: 8pt; color: #cfd8d4; }
    .incluye { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 18px; padding: 12px 16px; }
    .incluye__item { display: flex; gap: 8px; padding: 5px 0; break-inside: avoid; }
    .incluye__icono { font-size: 11pt; line-height: 1.3; }
    .incluye__titulo { font-size: 9.5pt; font-weight: 700; }
    .incluye__texto { font-size: 8.5pt; color: #555; line-height: 1.45; }
    .soporte__pie { padding: 10px 16px; background: #fafafa; border-top: 1px solid #eee;
      font-size: 9pt; line-height: 1.55; color: #333; }

    /* --- Documentos comerciales --- */
    .lead { font-size: 11pt; line-height: 1.6; margin-bottom: 6px; }
    .matrix th.plan { text-align: center; width: 15%; }
    .matrix td.mark { text-align: center; font-size: 12pt; }
    .matrix .yes { color: #12905f; font-weight: 700; }
    .matrix .no { color: #bbb; }
    .matrix tr.price td { font-weight: 700; background: #fafafa; }
    .pitch { margin: 14px 0 0; padding: 10px 12px; border-left: 3px solid #111;
      background: #fafafa; font-size: 10pt; line-height: 1.55; break-inside: avoid; }
    .pitch strong { display: block; margin-bottom: 2px; }
    .fine { font-size: 8.5pt; color: #777; line-height: 1.5; margin-top: 14px; }
    ul.cols2 { columns: 2; column-gap: 26px; padding-left: 18px; font-size: 10pt; line-height: 1.7; }
    ul.cols2 li { break-inside: avoid; }

    /* --- Contrato --- */
    .clause { margin-bottom: 12px; font-size: 10pt; line-height: 1.6; break-inside: avoid; }
    .clause h3 { font-size: 10pt; margin-bottom: 3px; }
    ol.clauses { padding-left: 26px; }
    ol.clauses > li { margin-bottom: 11px; font-size: 10pt; line-height: 1.6; break-inside: avoid; }

    /* Los huecos del contrato se editan en la propia ventana antes de
       imprimir. En pantalla se ven como un campo; en papel, como texto. */
    .fill { display: inline-block; min-width: 90px; padding: 1px 4px;
      border-bottom: 1px solid #999; background: #fffbe6; outline: none; }
    .fill:focus { background: #fff3bf; }
    .fill:empty::before { content: attr(data-ph); color: #aaa; }
    .fill--block { display: block; min-height: 3.2em; margin-top: 4px;
      border: 1px dashed #bbb; border-bottom: 1px dashed #bbb; padding: 5px; }
    .edit-hint { padding: 9px 12px; margin-bottom: 16px; font-size: 9.5pt;
      background: #fffbe6; border: 1px solid #f0d97a; border-radius: 6px; }
    @media print {
      .fill { background: none; border-bottom: 1px solid #555; }
      .fill--block { border: none; border-bottom: none; }
      .fill:empty::before { content: ''; }
      .edit-hint { display: none !important; }
    }
    /* Barra de acciones en el flujo, no flotante: superpuesta tapaba la
       cabecera del documento. Desaparece al imprimir. */
    .noprint { display: flex; gap: 8px; justify-content: flex-end;
      padding: 10px 0 16px; margin-bottom: 4px; border-bottom: 1px solid #eee; }
    .noprint button { font: inherit; padding: 9px 18px; border-radius: 8px; cursor: pointer;
      border: 1px solid #111; background: #111; color: #fff; }
    .noprint button.alt { background: #fff; color: #111; }
    @media print { .noprint { display: none !important; } }
  `;

  /**
   * Abre una ventana con el documento y lanza el diálogo de impresión.
   *
   * Por defecto la cabecera son los datos del negocio activo, que es lo que
   * quieren los informes de operativa. Los documentos que emite Synkra
   * (tarifa, propuesta, contrato, factura) pasan su propia cabecera.
   *
   * `autoPrint: false` deja el documento abierto sin lanzar el diálogo: es lo
   * que necesita el contrato, que se rellena antes de imprimir.
   */
  function open(title, bodyHtml, options = {}) {
    const business = Store.business;
    const emisor = options.emisor || {
      nombre: business ? business.name : 'SynkraOS',
      meta: [business?.address, [business?.phone, business?.email].filter(Boolean).join(' · ')]
        .filter(Boolean)
        .join('<br>'),
      pie: business ? business.code : 'SynkraOS',
    };
    const win = window.open('', '_blank');

    if (!win) {
      S.toast('El navegador ha bloqueado la ventana. Permite las ventanas emergentes para imprimir.', 'error', 7000);
      return null;
    }

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>
      <div class="noprint">
        <button onclick="window.print()">Imprimir o guardar en PDF</button>
        <button class="alt" onclick="window.close()">Cerrar</button>
      </div>
      <header class="doc">
        <div class="doc__left">
          ${emisor.logo ? `<div class="doc__logo">${LOGO(46)}</div>` : ''}
          <div>
            <div class="doc__biz">${esc(emisor.nombre)}</div>
            <div class="doc__meta">${emisor.meta || ''}</div>
          </div>
        </div>
        <div>
          <div class="doc__title">${esc(title)}</div>
          <div class="doc__sub">${esc(options.subtitulo || `Emitido el ${formatDate(S.today(), { day: 'numeric', month: 'long', year: 'numeric' })}`)}</div>
        </div>
      </header>
      ${bodyHtml}
      <footer class="doc">
        <span>${esc(emisor.pie || 'SynkraOS')} · generado por SynkraOS</span>
        <span>${esc(new Date().toLocaleString('es-ES'))}</span>
      </footer>
      </body></html>`;

    win.document.write(html);
    win.document.close();
    // El diálogo se lanza tras el render para que el documento salga completo.
    if (options.autoPrint !== false) {
      win.addEventListener('load', () => setTimeout(() => win.print(), 250));
    }
    return win;
  }

  /** Cabecera de los documentos que emite Synkra, no un negocio cliente. */
  /*
     Cabecera de todo lo que emite Synkra (tarifa, propuesta, contrato,
     factura), con el logo. `logo: true` es lo que lo separa de la cabecera de
     un cliente, que lleva el nombre de su negocio y no el nuestro.
  */
  const SYNKRA = {
    nombre: 'Synkra',
    meta: 'rodri@synkra.es · synkraos.es',
    pie: 'Synkra',
    logo: true,
  };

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
    const ventas = bucket.ventas
      .filter((v) => v.fecha === fecha && Store.cuentaEnCaja(v))
      .sort((a, b) => String(a.hora).localeCompare(b.hora));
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

    const ventas = bucket.ventas.filter((v) => enMes(v.fecha) && Store.cuentaEnCaja(v));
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

    // La cabecera por defecto usa los datos del negocio activo; aquí emite Synkra.
    return open(`Factura ${factura.numero}`, body, {
      emisor: SYNKRA,
      subtitulo: formatDate(factura.fecha, { day: 'numeric', month: 'long', year: 'numeric' }),
    });
  }

  /* ================== DOCUMENTOS COMERCIALES DE SYNKRA ================== */

  /** Nombre legible de un módulo, para las tablas comparativas. */
  const moduleName = (key) => Store.MODULE_CATALOG[key]?.name || key;

  /** Módulos que concede un plan. `null` significa todos. */
  const planModules = (plan) => (plan.modules ? new Set(plan.modules) : null);

  const planIncludes = (plan, key) => {
    const set = planModules(plan);
    return set === null || set.has(key);
  };

  /**
   * Qué añade un plan respecto al inmediatamente inferior de la escalera.
   * Se calcula, no se escribe a mano: si Álvaro edita un plan, la tarifa
   * impresa sigue diciendo la verdad.
   */
  function planUpgrade(plan, anterior) {
    if (!anterior) return [];
    const previos = planModules(anterior);
    if (previos === null) return []; // el anterior ya lo daba todo
    const actuales = planModules(plan);
    const claves = actuales === null ? Object.keys(Store.MODULE_CATALOG) : [...actuales];
    return claves.filter((key) => !previos.has(key)).map(moduleName);
  }

  /* ------------------------------------------------------ TARIFA COMPLETA */

  /**
   * Comparativa de planes: la hoja que se deja encima de la mesa.
   * Se genera desde el catálogo, así que refleja siempre los planes reales.
   */
  function planSheet(planes = Store.data.planes) {
    const orden = License.ladder(planes);
    if (!orden.length) {
      S.toast('No hay planes en el catálogo.', 'warning');
      return null;
    }

    const cabecera = ['', ...orden.map((p) => `${p.icon} ${p.label}`)];

    const fila = (etiqueta, celda) =>
      `<tr><td><strong>${esc(etiqueta)}</strong></td>${orden
        .map((p) => `<td class="mark">${celda(p)}</td>`)
        .join('')}</tr>`;

    const filaModulo = (key) =>
      `<tr><td>${esc(moduleName(key))}</td>${orden
        .map((p) => `<td class="mark">${planIncludes(p, key) ? '<span class="yes">●</span>' : '<span class="no">—</span>'}</td>`)
        .join('')}</tr>`;

    const t = Store.data.tarifa;
    const precioDe = (p) => {
      if (!p.precio) return 'Gratis';
      return License.esCompra(p) ? money(p.precio) : `${money(p.precio)}/mes`;
    };

    let body = `<p class="lead">La licencia <strong>se compra una vez y es tuya</strong>: no hay
      cuota mensual ni caducidad. Incluye la instalación en tu local, el funcionamiento sin
      conexión y ${t.soporteIncluidoMeses} meses de soporte y actualizaciones. Los dispositivos
      (tablet, móviles, pantalla) no están incluidos.</p>

      <h2>Comparativa</h2>
      <table class="matrix">
        <thead><tr>${cabecera.map((h, i) => `<th${i ? ' class="plan"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>
          <tr class="price"><td><strong>Precio</strong></td>${orden
            .map((p) => `<td class="mark">${esc(precioDe(p))}</td>`)
            .join('')}</tr>
          ${fila('Dispositivos', (p) => String(p.devices))}
          ${fila('Vigencia', (p) => (p.days > 0 ? `${p.days} días` : 'Para siempre'))}
          ${fila('Soporte anual (a partir del 2.º año)', (p) =>
            License.esCompra(p) && p.soporte > 0 ? esc(money(p.soporte)) : '—'
          )}
        </tbody>
      </table>

      <h2>Qué incluye cada plan</h2>
      <table class="matrix">
        <thead><tr>${cabecera.map((h, i) => `<th${i ? ' class="plan"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${Object.keys(Store.MODULE_CATALOG).map(filaModulo).join('')}</tbody>
      </table>`;

    body += '<h2>Para quién es cada uno</h2>';
    orden.forEach((plan, i) => {
      const sube = planUpgrade(plan, orden[i - 1]);
      body += `<div class="pitch">
        <strong>${esc(plan.icon)} ${esc(plan.label)} · ${esc(precioDe(plan).toLowerCase())}</strong>
        ${esc(plan.pitch || plan.description)}
        ${sube.length ? `<br><em>Añade sobre ${esc(orden[i - 1].label)}: ${esc(sube.join(', '))}.</em>` : ''}
      </div>`;
    });

    body += `<h2>Si necesitas más</h2>
      ${table(
        ['Concepto', { label: 'Precio', num: true }],
        [
          ['Dispositivo adicional', esc(money(t.dispositivoExtra))],
          ['Añadir un módulo suelto al plan', esc(money(t.moduloExtra))],
          ['Instalación y puesta en marcha en tu local', esc(money(t.instalacion))],
          ['Formación adicional al equipo (por hora)', esc(money(t.formacionHora))],
        ]
      )}

      <div class="pitch">
        <strong>Qué pasa cuando termina el soporte incluido</strong>
        Nada: la licencia sigue funcionando igual, para siempre. El soporte anual es opcional y
        solo cubre la atención directa y las actualizaciones nuevas. Si lo pagas por adelantado,
        ${esc(String(t.descuentoAnualPct))} % de descuento.
      </div>

      <p class="fine">Precios sin IVA. Esta hoja es informativa y no constituye una oferta
      vinculante; las condiciones de cada negocio se recogen en su contrato. SynkraOS es una
      herramienta de gestión: la responsabilidad del registro de jornada y del tratamiento de
      datos personales corresponde a la empresa que la utiliza.</p>`;

    return open('Tarifa y planes', body, { emisor: SYNKRA });
  }

  /* ---------------------------------------------------------- PROPUESTA -- */

  /**
   * Propuesta para un negocio concreto: la tarifa reducida a la opción que le
   * has recomendado, con su nombre y un total claro.
   */
  function proposal({ business, plan, presupuesto, validezDias = 15, notas = '' }) {
    const modulos = plan.modules
      ? plan.modules.map(moduleName)
      : (business?.modules || Object.keys(Store.MODULE_CATALOG)).map(moduleName);

    const valida = new Date(Date.now() + validezDias * 86400000);
    const { lineas, total, recurrente } = presupuesto;

    let body = `<p class="lead">Presupuesto para <strong>${esc(business?.name || '—')}</strong>${
      business?.address ? ` · ${esc(business.address)}` : ''
    }.</p>

      <h2>Plan recomendado</h2>
      <div class="pitch">
        <strong>${esc(plan.icon)} ${esc(plan.label)} · ${esc(String(presupuesto.devices))} dispositivos</strong>
        ${esc(plan.pitch || plan.description)}
      </div>

      <h2>Qué incluye</h2>
      <ul class="cols2">${modulos.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>

      <h2>Presupuesto</h2>
      ${table(
        ['Concepto', 'Detalle', { label: 'Importe', num: true }],
        lineas.map((l) => [esc(l.concepto), esc(l.detalle || ''), esc(money(l.importe))]),
        ['TOTAL', License.esCompra(plan) ? 'Pago único' : 'Pago inicial', esc(money(total))]
      )}`;

    if (License.esCompra(plan)) {
      body += `<div class="pitch">
        <strong>La licencia es tuya para siempre</strong>
        No hay cuota mensual ni caducidad: se paga una vez y el programa sigue funcionando
        aunque no vuelvas a pagar nada nunca más.
        ${
          recurrente.importe > 0
            ? `El soporte y las actualizaciones están incluidos los primeros
               ${esc(String(recurrente.desde))} meses. A partir de ahí son
               ${esc(money(recurrente.importe))} al año, y son opcionales
               (${esc(money(recurrente.anticipado))} pagándolos por adelantado).`
            : 'Soporte incluido.'
        }
      </div>`;
    } else {
      body += `<p class="fine">Después: ${esc(money(recurrente.importe))} al mes.</p>`;
    }

    if (notas) body += `<h2>Notas</h2><p class="clause">${esc(notas)}</p>`;

    body += `<p class="fine">Precios sin IVA. Presupuesto válido hasta el
      ${esc(formatDate(valida.toISOString().slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' }))}.
      Los dispositivos (tablet, móviles y pantalla) no están incluidos.</p>`;

    return open(`Presupuesto · ${business?.name || 'negocio'}`, body, { emisor: SYNKRA });
  }

  /* ----------------------------------------------------------- CONTRATO -- */

  /** Hueco editable en la ventana de impresión. */
  const gap = (valor, placeholder, extra = '') =>
    `<span class="fill${extra}" contenteditable="true" data-ph="${esc(placeholder)}">${esc(valor || '')}</span>`;

  /**
   * Contrato de prestación de servicio, listo para rellenar e imprimir.
   *
   * Los datos que ya conocemos vienen puestos; el resto (NIF, representante,
   * cuenta bancaria…) queda como hueco editable en la propia ventana. Así el
   * mismo documento sirve para cualquier empresa sin tocar código y sin
   * depender de ninguna librería de PDF.
   *
   * No se abre el diálogo de impresión automáticamente: primero se rellena.
   */
  function contract({ business, plan, presupuesto, inicio, notas = '' }) {
    if (!business || !plan) {
      S.toast('Faltan el negocio o el plan para redactar el contrato.', 'warning');
      return null;
    }
    const compra = License.esCompra(plan);
    const t = Store.data.tarifa;
    // Sin presupuesto se redacta igual, con los importes del plan: un contrato
    // a medio hacer es más útil que una pantalla en blanco, y los huecos se
    // rellenan a mano antes de imprimir, que es como se usa este documento.
    const { total, recurrente, devices } = presupuesto || {
      total: Number(plan.precio) || 0,
      recurrente: { importe: Number(plan.soporte) || 0, desde: t.soporteIncluidoMeses },
      devices: plan.devices,
    };

    const finSoporte = (() => {
      const d = new Date(`${inicio}T00:00:00`);
      d.setMonth(d.getMonth() + Number(recurrente.desde || t.soporteIncluidoMeses));
      return d.toISOString().slice(0, 10);
    })();
    const largo = (iso) => formatDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });
    const modulos = plan.modules
      ? plan.modules.map(moduleName)
      : (business?.modules || Object.keys(Store.MODULE_CATALOG)).map(moduleName);

    const body = `
      <div class="edit-hint">
        <strong>Se puede escribir encima.</strong> Los huecos amarillos se rellenan haciendo clic
        sobre ellos. Cuando esté completo, pulsa «Imprimir o guardar en PDF»: los recuadros no salen
        en el documento final.
      </div>

      <h2>Reunidos</h2>
      <p class="clause">
        <strong>De una parte,</strong> ${gap('Synkra', 'nombre o razón social')}, con NIF
        ${gap('', 'NIF')} y domicilio en ${gap('', 'domicilio')}, representada en este acto por
        ${gap('', 'nombre del representante')}, en adelante <strong>el Proveedor</strong>.
      </p>
      <p class="clause">
        <strong>De otra parte,</strong> ${gap(business?.name, 'razón social del cliente')}, con NIF
        ${gap('', 'NIF')} y domicilio en ${gap(business?.address, 'domicilio')}, representada en
        este acto por ${gap('', 'nombre del representante')}, en adelante <strong>el Cliente</strong>.
      </p>
      <p class="clause">Ambas partes se reconocen capacidad suficiente para contratar y acuerdan lo siguiente.</p>

      <h2>Objeto y condiciones</h2>
      <table>
        <tbody>
          <tr><td><strong>Servicio</strong></td><td>${
            compra
              ? 'Compra de licencia perpetua de SynkraOS e instalación en los dispositivos del Cliente'
              : 'Licencia de uso de SynkraOS por suscripción e instalación en los dispositivos del Cliente'
          }</td></tr>
          <tr><td><strong>Plan</strong></td><td>${esc(plan.label)}</td></tr>
          <tr><td><strong>Dispositivos</strong></td><td>${esc(String(devices))}</td></tr>
          ${
            compra
              ? `<tr><td><strong>Precio de la licencia</strong></td><td>${esc(money(total))} · pago único</td></tr>
                 <tr><td><strong>Vigencia de la licencia</strong></td><td>Perpetua, sin caducidad</td></tr>
                 <tr><td><strong>Soporte incluido</strong></td><td>Hasta el ${esc(largo(finSoporte))}</td></tr>
                 <tr><td><strong>Soporte posterior</strong></td><td>${
                   recurrente.importe > 0 ? `${esc(money(recurrente.importe))} al año · opcional` : 'No procede'
                 }</td></tr>`
              : `<tr><td><strong>Pago inicial</strong></td><td>${esc(money(total))}</td></tr>
                 <tr><td><strong>Cuota</strong></td><td>${esc(money(recurrente.importe))} al mes</td></tr>`
          }
          <tr><td><strong>Fecha de entrega</strong></td><td>${esc(largo(inicio))}</td></tr>
          <tr><td><strong>Forma de pago</strong></td><td>${gap('', 'transferencia / efectivo')} · IBAN ${gap('', 'IBAN')}</td></tr>
        </tbody>
      </table>

      <h2>Módulos incluidos</h2>
      <p class="clause">${esc(modulos.join(' · '))}</p>

      <h2>Cláusulas</h2>
      <ol class="clauses">
        <li><strong>Objeto.</strong> El Proveedor ${
          compra
            ? 'vende al Cliente una licencia de uso perpetua, no exclusiva e intransferible de SynkraOS'
            : 'cede al Cliente el derecho de uso no exclusivo e intransferible de SynkraOS'
        } en el plan indicado, e instala la aplicación en los dispositivos del Cliente. La
          propiedad intelectual del software sigue siendo del Proveedor: lo que se
          ${compra ? 'compra' : 'contrata'} es el derecho de uso, no el programa.</li>

        <li><strong>Alcance de la licencia.</strong> La licencia habilita el número de dispositivos
          indicado. Para usarla en más dispositivos hay que ampliar la licencia, al precio de la
          tarifa vigente. El Cliente no puede ceder, revender ni sublicenciar la aplicación a
          terceros, ni instalarla en un negocio distinto del indicado.</li>

        ${
          compra
            ? `<li><strong>Duración.</strong> La licencia es <strong>perpetua</strong>: una vez
                 pagada, el Cliente puede seguir usando la versión entregada indefinidamente, sin
                 cuotas ni renovaciones. Este contrato no tiene fecha de vencimiento ni permanencia.</li>

               <li><strong>Precio y pago.</strong> El precio de ${esc(money(total))} se abona
                 ${gap('a la entrega', 'a la firma / a la entrega')} y es un pago único. Los precios no
                 incluyen IVA. La licencia se entrega una vez cobrado el importe.</li>

               <li><strong>Soporte y actualizaciones.</strong> El precio incluye soporte por teléfono
                 y correo en horario laboral y las actualizaciones publicadas hasta el
                 ${esc(largo(finSoporte))}. A partir de esa fecha, ${
                   recurrente.importe > 0
                     ? `el Cliente puede contratar el mantenimiento anual por ${esc(money(recurrente.importe))} al año.
                        <strong>Es opcional</strong>: si no lo contrata, la aplicación sigue funcionando
                        exactamente igual, pero no recibirá versiones nuevas ni atención prioritaria.`
                     : 'las partes acordarán las condiciones de soporte que procedan.'
                 } No incluye el suministro, la reparación ni la sustitución de los dispositivos.</li>`
            : `<li><strong>Duración y renovación.</strong> El contrato entra en vigor en la fecha
                 indicada y se renueva por periodos iguales salvo que cualquiera de las partes avise
                 por escrito con ${gap(String(30), 'días')} días de antelación.</li>

               <li><strong>Precio y pago.</strong> El pago inicial se abona a la firma. La cuota se
                 factura por meses anticipados. Los precios no incluyen IVA. El impago de una cuota
                 faculta al Proveedor a suspender el servicio previo aviso de
                 ${gap(String(15), 'días')} días.</li>

               <li><strong>Soporte y actualizaciones.</strong> La cuota incluye soporte por teléfono
                 y correo en horario laboral y las actualizaciones de la aplicación. No incluye el
                 suministro, la reparación ni la sustitución de los dispositivos.</li>`
        }

        <li><strong>Datos del Cliente.</strong> La información introducida en la aplicación es
          propiedad del Cliente. Se almacena en sus propios dispositivos y es exportable en
          cualquier momento desde la propia aplicación. El Proveedor no retiene copia de los datos
          del Cliente.</li>

        <li><strong>Protección de datos.</strong> El Cliente es responsable del tratamiento de los
          datos personales de su personal y de su clientela. El Proveedor actúa como encargado del
          tratamiento únicamente en las tareas de soporte e instalación, conforme al Reglamento
          (UE) 2016/679, y no accede a los datos salvo petición expresa del Cliente.</li>

        <li><strong>Alcance del servicio.</strong> SynkraOS es una herramienta de gestión. El
          cumplimiento de las obligaciones legales del Cliente, incluido el registro de jornada,
          corresponde al propio Cliente. El Proveedor no responde de sanciones derivadas de un uso
          incorrecto o incompleto de la aplicación.</li>

        ${
          compra
            ? `<li><strong>Garantía y revocación.</strong> El Proveedor garantiza durante
                 ${gap(String(12), 'meses')} meses que la aplicación funciona conforme a lo descrito, y
                 corregirá sin coste los defectos que se le comuniquen en ese plazo. La licencia
                 solo puede revocarse si el Cliente incumple la cláusula de alcance (revenderla,
                 cederla o instalarla en otro negocio), previo requerimiento por escrito y quince
                 días para subsanarlo.</li>`
            : `<li><strong>Terminación.</strong> Cualquiera de las partes puede resolver el contrato
                 por incumplimiento grave de la otra, previo requerimiento por escrito y un plazo de
                 quince días para subsanarlo.</li>`
        }

        <li><strong>Fuero.</strong> Para cualquier controversia las partes se someten a los
          juzgados y tribunales de ${gap('', 'localidad')}, con renuncia a cualquier otro fuero.</li>

        ${notas ? `<li><strong>Condiciones particulares.</strong> ${esc(notas)}</li>` : ''}

        <li><strong>Otras condiciones acordadas.</strong>
          ${gap('', 'escribe aquí lo que hayáis acordado aparte', ' fill--block')}</li>
      </ol>

      <p class="clause">Y en prueba de conformidad, ambas partes firman el presente contrato por
        duplicado en ${gap('', 'localidad')}, a ${gap('', 'fecha')}.</p>

      <div class="sig">
        <div class="sig__box"><div class="sig__line">Por el Proveedor</div></div>
        <div class="sig__box"><div class="sig__line">Por el Cliente</div></div>
      </div>`;

    return open(`${compra ? 'Contrato de compra' : 'Contrato'} · ${business?.name || 'cliente'}`, body, {
      emisor: SYNKRA,
      subtitulo: `Plan ${plan.label} · ${largo(inicio)}`,
      autoPrint: false, // primero se rellena, luego se imprime
    });
  }


  /* ---------------------------------------------------------- BOLETINES -- */

  /**
   * Boletines de notas de una clase, uno por hoja.
   *
   * Se imprimen todos de una vez porque es como se reparten de verdad: el
   * tutor los saca en un taco al final de la evaluación, no de uno en uno.
   */
  function boletines(clase, periodo) {
    const bucket = Store.bucket();
    const asignaturas = clase.asignaturas || [];
    const alumnos = bucket.alumnos
      .filter((a) => a.claseId === clase.id && a.estado !== 'baja')
      .sort((a, b) => S.compararTexto(a.nombre, b.nombre));

    if (!alumnos.length) {
      S.toast('No hay alumnos matriculados en esta clase.', 'warning');
      return null;
    }

    const notaDe = (alumnoId, asignatura) =>
      bucket.calificaciones.find(
        (n) => n.alumnoId === alumnoId && n.asignatura === asignatura && n.periodo === periodo
      );

    const recuentos = Store.asistenciaResumen(bucket);

    const hojas = alumnos
      .map((alumno, indice) => {
        const suyas = asignaturas.map((m) => notaDe(alumno.id, m));
        const puestas = suyas.filter(Boolean);
        const media = puestas.length
          ? (puestas.reduce((s, n) => s + Number(n.valor || 0), 0) / puestas.length).toFixed(1)
          : '—';

        const asistencia = recuentos.get(alumno.id) || Store.ASISTENCIA_CERO;
        const cuenta = (estado) => asistencia[estado];

        return `
        <section class="sheet"${indice ? ' style="break-before:page"' : ''}>
          <h2>Boletín de notas · ${esc(periodo)}.ª evaluación</h2>
          <table>
            <tbody>
              <tr><td><strong>Alumno</strong></td><td>${esc(alumno.nombre)}</td></tr>
              <tr><td><strong>Clase</strong></td><td>${esc(clase.nombre)}${clase.curso ? ` · ${esc(clase.curso)}` : ''}</td></tr>
              <tr><td><strong>Familia</strong></td><td>${esc(alumno.tutor || '—')}</td></tr>
            </tbody>
          </table>

          <h2>Calificaciones</h2>
          ${table(
            ['Asignatura', { label: 'Nota', num: true }, 'Observaciones'],
            asignaturas.map((m) => {
              const nota = notaDe(alumno.id, m);
              return [
                esc(m),
                nota ? esc(String(nota.valor)) : '—',
                esc(nota?.observaciones || ''),
              ];
            }),
            ['MEDIA', esc(media), '']
          )}

          <h2>Asistencia del curso</h2>
          ${cards([
            { label: 'Faltas', value: String(cuenta('falta')) },
            { label: 'Justificadas', value: String(cuenta('justificada')) },
            { label: 'Retrasos', value: String(cuenta('retraso')) },
            { label: 'Días registrados', value: String(asistencia.dias) },
          ])}

          <div class="sig">
            <div class="sig__box"><div class="sig__line">El tutor o la tutora</div></div>
            <div class="sig__box"><div class="sig__line">La familia (enterada)</div></div>
          </div>
        </section>`;
      })
      .join('');

    return open(`Boletines · ${clase.nombre}`, hojas);
  }


  /* ------------------------------------------------ AUTORIZACIÓN DE ACCESO -- */

  /**
   * Permiso firmado por el dueño para que Synkra abra una copia de sus datos.
   *
   * Por qué existe: los respaldos están cifrados y Synkra tiene la clave, así
   * que técnicamente puede abrirlos. Lo que impide hacerlo a la ligera es este
   * papel: acota qué se abre, para qué y hasta cuándo, y deja constancia de
   * que el cliente lo pidió. Su referencia se anota en el registro de
   * aperturas del servidor, así que papel y hecho quedan enlazados.
   */
  function accessAuth({ business, seccion = '', motivo = '', dias = 7 }) {
    const referencia = `AUT-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const hasta = new Date(Date.now() + Number(dias || 7) * 86400000);
    const largo = (iso) => formatDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });

    const body = `
      <div class="edit-hint">
        <strong>Rellena lo que falte antes de imprimir.</strong> Se firma por duplicado: una copia
        para el cliente y otra para Synkra. Apunta la referencia: es la que se escribe al abrir la
        copia de seguridad.
      </div>

      <h2>Referencia ${esc(referencia)}</h2>
      <table>
        <tbody>
          <tr><td><strong>Cliente</strong></td><td>${esc(business?.name || '—')}</td></tr>
          <tr><td><strong>Código</strong></td><td>${esc(business?.code || '—')}</td></tr>
          <tr><td><strong>Solicitado por</strong></td><td>${gap('', 'nombre de quien lo pide en el cliente')}</td></tr>
          <tr><td><strong>Cargo</strong></td><td>${gap('', 'cargo')}</td></tr>
          <tr><td><strong>Fecha de la petición</strong></td><td>${esc(largo(S.today()))}</td></tr>
          <tr><td><strong>Válida hasta</strong></td><td>${esc(largo(hasta.toISOString().slice(0, 10)))}</td></tr>
        </tbody>
      </table>

      <h2>Qué se autoriza a abrir</h2>
      <table>
        <tbody>
          <tr><td><strong>Sección</strong></td><td>${seccion ? esc(seccion) : gap('', 'agenda / taller / colegio / equipo…')}</td></tr>
          <tr><td><strong>Periodo de los datos</strong></td><td>${gap('', 'desde – hasta, o «todo el histórico»')}</td></tr>
          <tr><td><strong>Motivo</strong></td><td>${motivo ? esc(motivo) : gap('', 'qué se ha perdido y por qué hay que recuperarlo')}</td></tr>
        </tbody>
      </table>

      <h2>Condiciones</h2>
      <ol class="clauses">
        <li><strong>Alcance limitado.</strong> Synkra abrirá <em>únicamente</em> la sección
          indicada arriba. El resto de los datos del Cliente permanece cifrado y sin abrir.</li>

        <li><strong>Solo para lo pedido.</strong> Los datos se usarán exclusivamente para
          recuperar lo que el Cliente ha solicitado. No se copian, no se analizan y no se ceden
          a nadie.</li>

        <li><strong>Se borra al terminar.</strong> La copia descifrada se elimina en cuanto se
          entrega la recuperación, y como muy tarde en la fecha de validez de esta autorización.</li>

        <li><strong>Queda registrado.</strong> Cada apertura se anota automáticamente con la
          fecha, la persona que la hizo y la referencia de esta autorización. El Cliente puede
          pedir ese registro cuando quiera.</li>

        <li><strong>Vigencia.</strong> Esta autorización sirve para una única intervención y
          caduca en la fecha indicada. Pasada esa fecha hace falta una nueva.</li>

        <li><strong>Sin este papel no se abre nada.</strong> Synkra no accede a los datos de un
          cliente por iniciativa propia, ni siquiera para comprobar si algo funciona.</li>
      </ol>

      <p class="clause">En ${gap('', 'localidad')}, a ${gap('', 'fecha')}.</p>

      <div class="sig">
        <div class="sig__box"><div class="sig__line">Por el Cliente (quien autoriza)</div></div>
        <div class="sig__box"><div class="sig__line">Por Synkra (quien accede)</div></div>
      </div>

      <p class="fine">Documento interno de control de accesos. La referencia
      <strong>${esc(referencia)}</strong> es la que hay que escribir en la herramienta de
      restauración; sin ella la apertura no queda enlazada con este permiso.</p>`;

    return open(`Autorización de acceso · ${business?.name || 'cliente'}`, body, {
      emisor: SYNKRA,
      subtitulo: referencia,
      autoPrint: false,
    });
  }

  /* ------------------------------------------------------------- TICKETS -- */

  /**
   * Impresión en rollo de 80 mm: comandas de cocina y cuentas de mesa.
   *
   * Es un formato aparte del A4 de los informes. Una impresora térmica de
   * hostelería corta a 80 mm de ancho y no tiene márgenes, así que un
   * documento pensado para folio sale partido o con media línea por hoja.
   *
   * Sigue sin usarse ninguna librería: se abre una ventana con su hoja de
   * estilos y se lanza el diálogo del sistema, que es lo que funciona igual
   * en una térmica por USB, en una de red y en «guardar como PDF».
   */
  const TICKET_CSS = `
    @page { size: 80mm auto; margin: 3mm; }
    * { box-sizing: border-box; }
    body {
      width: 74mm; margin: 0 auto; padding: 4mm 0;
      font: 12px/1.35 ui-monospace, "Courier New", monospace; color: #000; background: #fff;
    }
    .noprint { margin-bottom: 8px; display: flex; gap: 6px; }
    .noprint button { flex: 1; padding: 8px; font: inherit; cursor: pointer; }
    h1 { font-size: 15px; margin: 0 0 2px; text-align: center; text-transform: uppercase; }
    .sub { text-align: center; margin: 0 0 6px; }
    hr { border: none; border-top: 1px dashed #000; margin: 6px 0; }
    .fila { display: flex; justify-content: space-between; gap: 6px; }
    .fila--total { font-size: 15px; font-weight: bold; }
    .linea { margin: 3px 0; }
    .linea__nombre { display: flex; justify-content: space-between; gap: 6px; }
    /* La nota y los alérgenos, sangrados y en negrita: en cocina son lo que
       no se puede pasar por alto, no un detalle secundario del plato. */
    .nota, .alerg { display: block; padding-left: 10px; font-weight: bold; }
    .alerg { text-transform: uppercase; }
    .pase { margin-top: 5px; border-top: 1px solid #000; padding-top: 3px; font-weight: bold; }
    .pie { margin-top: 8px; text-align: center; font-size: 11px; }
    /* El QR fiscal: centrado, con el número de factura debajo en letra
       pequeña — es lo que alguien teclearía a mano si el escáner falla. */
    .qr-fiscal { text-align: center; margin: 6px 0; }
    .qr-fiscal svg { width: 26mm; height: 26mm; }
    .qr-fiscal__num { font-size: 9px; letter-spacing: 0.02em; margin-top: 2px; }
    @media print { .noprint { display: none !important; } body { padding: 0; } }
  `;

  function ticket(titulo, cuerpoHtml, { autoPrint = true } = {}) {
    const win = window.open('', '_blank');
    if (!win) {
      S.toast('El navegador ha bloqueado la ventana. Permite las ventanas emergentes para imprimir.', 'error', 7000);
      return null;
    }
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
      <title>${esc(titulo)}</title><style>${TICKET_CSS}</style></head><body>
      <div class="noprint">
        <button onclick="window.print()">Imprimir</button>
        <button onclick="window.close()">Cerrar</button>
      </div>
      ${cuerpoHtml}
      </body></html>`);
    win.document.close();

    // El diálogo se lanza desde aquí y no con una etiqueta de script metida en
    // el documento: la aplicación se empaqueta en un único HTML, y una de esas
    // etiquetas dentro de una cadena descuadra el empaquetado. El respiro es
    // para que la ventana llegue a maquetar; sin él, algunas impresoras sacan
    // la hoja en blanco.
    if (autoPrint) setTimeout(() => { try { win.print(); } catch (_) { /* la cerró el usuario */ } }, 250);
    return win;
  }

  /** Las líneas de una comanda, agrupadas por pase igual que en pantalla. */
  function lineasTicket(items) {
    const grupos = new Map();
    for (const item of items || []) {
      const clave = Store.TIEMPOS[item.tiempo] ? item.tiempo : Store.TIEMPO_POR_DEFECTO;
      if (!grupos.has(clave)) grupos.set(clave, []);
      grupos.get(clave).push(item);
    }

    const pintar = (item) => {
      const cuantos = item.cantidad ?? item.quantity ?? 1;
      const alergenos = Store.alergenosDe(item);
      return `<div class="linea">
        <span class="linea__nombre"><span>${esc(cuantos)}× ${esc(item.nombre)}</span></span>
        ${item.nota ? `<span class="nota">* ${esc(item.nota)}</span>` : ''}
        ${alergenos.length ? `<span class="alerg">! ${esc(alergenos.map((a) => a.nombre).join(', '))}</span>` : ''}
      </div>`;
    };

    if (grupos.size <= 1) return (items || []).map(pintar).join('');

    return [...grupos.entries()]
      .sort((a, b) => Store.TIEMPOS[a[0]].orden - Store.TIEMPOS[b[0]].orden)
      .map(([clave, suyos]) => `<div class="pase">${esc(Store.TIEMPOS[clave].nombre)}</div>${suyos.map(pintar).join('')}`)
      .join('');
  }

  /** Comanda para la cocina: sin precios, que ahí no hacen ninguna falta. */
  function comanda(pedido) {
    const donde = pedido.mesaNumero ? `Mesa ${pedido.mesaNumero}` : 'Para llevar';
    return ticket(`Comanda · ${donde}`, `
      <h1>${esc(donde)}</h1>
      <p class="sub">${esc(pedido.hora || '')} · ${esc(S.formatDate(pedido.fecha || S.today()))}</p>
      <hr>
      ${lineasTicket(pedido.items)}
      ${pedido.notas ? `<hr><div class="nota">${esc(pedido.notas)}</div>` : ''}
      <hr>
      <p class="pie">${esc(Store.business?.name || 'SynkraOS')}</p>`);
  }

  /** Cuenta para el cliente: con precios, lo ya pagado y lo que queda. */
  function cuentaMesa(mesa, cuenta) {
    const negocio = Store.business;
    const lineas = cuenta.lineas
      .map(
        (l) => `<div class="linea">
          <span class="linea__nombre">
            <span>${esc(l.cantidad)}× ${esc(l.nombre)}</span>
            <span>${esc(money(l.precio * l.cantidad))}</span>
          </span>
          ${l.nota ? `<span class="nota">${esc(l.nota)}</span>` : ''}
        </div>`
      )
      .join('');

    return ticket(`Cuenta · Mesa ${mesa.numero}`, `
      <h1>${esc(negocio?.name || 'SynkraOS')}</h1>
      <p class="sub">${esc(negocio?.address || '')}</p>
      <hr>
      <div class="fila"><span>Mesa ${esc(mesa.numero)}</span><span>${esc(S.nowTime())}</span></div>
      <hr>
      ${lineas}
      <hr>
      <div class="fila"><span>Total</span><span>${esc(money(cuenta.total))}</span></div>
      ${cuenta.pagado > 0 ? `<div class="fila"><span>Ya cobrado</span><span>-${esc(money(cuenta.pagado))}</span></div>` : ''}
      <div class="fila fila--total"><span>A PAGAR</span><span>${esc(money(cuenta.pendiente))}</span></div>
      <hr>
      <p class="pie">Gracias por su visita</p>
      <p class="pie">${esc(negocio?.code || '')}</p>`);
  }

  /**
   * El ticket fiscal de una venta ya cerrada, con su código QR.
   *
   * Se pide explícitamente sobre una venta y no sobre una cuenta de mesa a
   * propósito: una cuenta puede seguir abierta, con parte cobrado y parte
   * pendiente, y el QR fiscal es de una venta YA hecha, no de una previsión
   * de cobro. Meterlo en el ticket de una cuenta a medio pagar sería peor
   * que no ponerlo: estaría afirmando algo que todavía no es verdad.
   *
   * Si la venta no tiene registro de facturación —negocio sin NIF puesto
   * todavía, por ejemplo— se imprime igual, sin el QR y avisando por qué.
   */
  function facturaVenta(venta) {
    const negocio = Store.business;
    const bucket = Store.bucket();
    const registro = (bucket.registrosFacturacion || []).find((r) => r.id === venta.registroFacturaId);

    const lineas = (venta.items || [])
      .map(
        (item) => `<div class="linea">
          <span class="linea__nombre">
            <span>${esc(item.quantity ?? item.cantidad ?? 1)}× ${esc(item.nombre || '')}</span>
            <span>${esc(money((item.price ?? item.precio ?? 0) * (item.quantity ?? item.cantidad ?? 1)))}</span>
          </span>
        </div>`
      )
      .join('');

    const qr = registro
      ? `<div class="qr-fiscal">
           ${Facturacion.qrSvg(registro, 110)}
           <p class="qr-fiscal__num">${esc(registro.numSerie)}</p>
         </div>`
      : `<p class="nota">Sin registro de facturación: comprueba que el negocio tenga el NIF puesto en Ajustes.</p>`;

    return ticket(`Factura · ${venta.concepto || ''}`, `
      <h1>${esc(negocio?.name || 'SynkraOS')}</h1>
      <p class="sub">${esc(negocio?.nif ? `NIF ${negocio.nif}` : '')}</p>
      <p class="sub">${esc(negocio?.address || '')}</p>
      <hr>
      <div class="fila"><span>${esc(venta.fecha || '')}</span><span>${esc(venta.hora || '')}</span></div>
      <hr>
      ${lineas || `<div class="linea"><span class="linea__nombre"><span>${esc(venta.concepto || 'Venta')}</span><span>${esc(money(venta.importe))}</span></span></div>`}
      <hr>
      <div class="fila fila--total"><span>TOTAL</span><span>${esc(money(venta.total ?? venta.importe))}</span></div>
      <p class="sub">${esc(S.capitalize(venta.metodo || ''))}</p>
      <hr>
      ${qr}
      <p class="pie">Gracias por su visita</p>`);
  }

  /**
   * La lista de la compra, en papel.
   *
   * En papel y no en el móvil a propósito: quien va al mercado en Malabo va
   * con una lista en la mano, no consultando una tablet con una caja en la
   * otra. Lleva casillas para ir tachando.
   */
  function listaCompra(compra) {
    const negocio = Store.business;
    const filas = compra.lineas
      .map(
        (l) => `<div class="linea">
          <span class="linea__nombre">
            <span>[ ] ${esc(l.nombre)}</span>
            <span><b>${esc(l.pedir)}</b></span>
          </span>
          <span class="nota">quedan ${esc(l.stock)} · ${esc(l.porque)}</span>
        </div>`
      )
      .join('');

    return ticket(`Lista de la compra`, `
      <h1>Lista de la compra</h1>
      <p class="sub">${esc(negocio?.name || 'SynkraOS')}</p>
      <p class="sub">${esc(S.formatDate(S.today()))}</p>
      <hr>
      ${filas}
      <hr>
      <div class="fila fila--total"><span>Coste estimado</span><span>${esc(money(compra.totalPedido))}</span></div>
      <p class="pie">Calculado con el ritmo de venta de los últimos ${esc(compra.dias)} días con actividad</p>`);
  }

  /* ---------------------------------------------------------- CARTA DIGITAL */

  /*
     La carta que ve el cliente al escanear el código de la mesa.

     Es un HTML de un único archivo, sin ninguna pieza externa: nada de
     tipografías de Google, nada de un CDN, nada que dependa de que un
     servidor de terceros siga vivo dentro de un año. El motivo no es solo
     principio: el cliente lo abre con SUS datos móviles, en un restaurante
     donde la cobertura es la que es, y una carta que tarda en cargar porque
     está esperando media docena de recursos ajenos es peor que no tenerla.

     No la sirve SynkraOS ni ningún servidor de Synkra. Se descarga como
     archivo y el propio negocio la sube donde quiera —su web, un Netlify
     Drop de treinta segundos, su NAS—: la misma filosofía de «tú eliges
     dónde vive esto» que ya usa el propio programa (ver DISTRIBUCION.md).
  */
  function cartaDigitalHtml() {
    const negocio = Store.business;
    const productos = (Store.bucket().productos || []).filter((p) => p.showInPos !== false);

    const porCategoria = new Map();
    for (const p of productos) {
      const clave = p.categoria || 'Carta';
      if (!porCategoria.has(clave)) porCategoria.set(clave, []);
      porCategoria.get(clave).push(p);
    }

    const secciones = [...porCategoria.entries()]
      .map(([categoria, platos]) => {
        const filas = platos
          .map((p) => {
            const alergenos = Store.alergenosDe(p);
            return `<div class="plato">
              <div class="plato__linea">
                <span class="plato__nombre">${esc(p.nombre)}</span>
                <span class="plato__precio">${esc(money(p.precio))}</span>
              </div>
              ${
                alergenos.length
                  ? `<div class="plato__alergenos">${alergenos
                      .map((a) => `<span title="${esc(a.nombre)}">${a.icono}</span>`)
                      .join(' ')}</div>`
                  : ''
              }
            </div>`;
          })
          .join('');
        return `<section class="cat"><h2>${esc(categoria)}</h2>${filas}</section>`;
      })
      .join('');

    // La leyenda solo enseña los alérgenos que de verdad aparecen en algún
    // plato: una carta de una hamburguesería no necesita explicar el
    // símbolo de los moluscos si ninguno de sus platos los lleva.
    const usados = new Set(productos.flatMap((p) => Store.alergenosDe(p).map((a) => a.icono + '·' + a.nombre)));
    const leyenda = [...usados]
      .map((par) => par.split('·'))
      .map(([icono, nombre]) => `<span>${icono} ${esc(nombre)}</span>`)
      .join(' ');

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(negocio?.name || 'Carta')}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 20px 16px 40px; max-width: 480px; margin-inline: auto;
    font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #1a1a1a; background: #fafaf8;
  }
  header { text-align: center; margin-bottom: 24px; }
  header h1 { font-size: 24px; margin: 0 0 4px; }
  header p { margin: 0; color: #666; font-size: 13px; }
  .cat { margin-bottom: 22px; }
  .cat h2 {
    font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em;
    color: #a08030; border-bottom: 1px solid #e5e0d5; padding-bottom: 6px; margin: 0 0 10px;
  }
  .plato { padding: 8px 0; border-bottom: 1px dotted #e5e0d5; }
  .plato:last-child { border-bottom: none; }
  .plato__linea { display: flex; justify-content: space-between; gap: 10px; }
  .plato__nombre { font-weight: 500; }
  .plato__precio { white-space: nowrap; color: #555; }
  .plato__alergenos { font-size: 13px; margin-top: 3px; opacity: 0.75; }
  footer { margin-top: 30px; padding-top: 14px; border-top: 1px solid #e5e0d5; font-size: 11.5px; color: #888; text-align: center; }
  footer .leyenda { margin: 6px 0; line-height: 1.9; }
  footer .leyenda span { display: inline-block; margin: 0 6px; }
</style>
</head>
<body>
  <header>
    <h1>${esc(negocio?.name || 'Carta')}</h1>
    ${negocio?.address ? `<p>${esc(negocio.address)}</p>` : ''}
  </header>
  ${secciones || '<p style="text-align:center;color:#888">Todavía no hay platos en la carta.</p>'}
  <footer>
    ${leyenda ? `<div class="leyenda">${leyenda}</div>` : ''}
    <p>Alérgenos declarados según el Reglamento (UE) 1169/2011. Pregunta a tu camarero si tienes cualquier duda.</p>
  </footer>
</body>
</html>`;
  }

  /** Descarga la carta como archivo, lista para subir donde el negocio elija. */
  function descargarCarta() {
    const negocio = Store.business;
    S.downloadFile(cartaDigitalHtml(), `carta-${negocio?.code || 'negocio'}.html`, 'text/html;charset=utf-8');
  }

  /**
   * El cartel con el QR para la mesa: página normal (no de ticket térmico),
   * pensada para imprimir en A4 y recortar o plastificar.
   */
  function cartelQr(url, nombreNegocio) {
    const win = window.open('', '_blank');
    if (!win) {
      S.toast('El navegador ha bloqueado la ventana. Permite las ventanas emergentes para imprimir.', 'error', 7000);
      return null;
    }
    win.document.write(`<!doctype html><html lang="es"><head><meta charset="UTF-8">
      <title>Carta · ${esc(nombreNegocio || '')}</title>
      <style>
        @page { size: A4; margin: 20mm; }
        body { font-family: -apple-system, sans-serif; text-align: center; }
        .noprint { margin-bottom: 20px; display: flex; gap: 8px; justify-content: center; }
        .noprint button { padding: 10px 18px; font: inherit; cursor: pointer; }
        h1 { font-size: 22px; margin: 0 0 6px; }
        p.sub { color: #666; margin: 0 0 30px; }
        .marco { display: inline-block; padding: 20px; border: 2px solid #1a1a1a; border-radius: 16px; }
        .marco svg { width: 200px; height: 200px; display: block; }
        p.cta { margin-top: 24px; font-size: 15px; font-weight: 600; }
        p.url { margin-top: 8px; font-size: 11px; color: #888; word-break: break-all; }
        @media print { .noprint { display: none !important; } }
      </style></head><body>
      <div class="noprint">
        <button onclick="window.print()">Imprimir</button>
        <button onclick="window.close()">Cerrar</button>
      </div>
      <h1>${esc(nombreNegocio || '')}</h1>
      <p class="sub">Carta digital</p>
      <div class="marco">${S.qrSvg(url, 200)}</div>
      <p class="cta">📱 Escanea para ver la carta</p>
      <p class="url">${esc(url)}</p>
      </body></html>`);
    win.document.close();
    setTimeout(() => { try { win.print(); } catch (_) { /* la cerró el usuario */ } }, 250);
    return win;
  }

  return {
    daily, monthly, invoice, planSheet, priceSheet, proposal, contract, boletines, accessAuth, open,
    ticket, comanda, cuentaMesa, facturaVenta, listaCompra,
    cartaDigitalHtml, descargarCarta, cartelQr,
  };
})();
