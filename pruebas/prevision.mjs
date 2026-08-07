/* ==========================================================================
   Previsión: compras, caja y avisos.

   Todo esto son medias y umbrales, no un modelo, y por eso mismo hay que
   probarlo bien: un número mal calculado aquí no falla con un error en
   pantalla — sale un aviso con pinta de verdad que hace comprar de más, o
   peor, calla cuando algo se está acabando.

   Lo que se defiende:
     · La compra sale del ritmo real de venta, no del mínimo escrito a mano.
     · Los días se cuentan con actividad, no de calendario: un local que cierra
       los lunes no vende menos por eso.
     · La caja típica es la mediana, no la media: una comunión un martes no
       puede convertirse en «lo normal un martes».
     · No se compara lo que no tiene muestras suficientes.
     · Todo resultado sabe explicar de dónde sale.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* Historial controlado: nada al azar, para poder afirmar números exactos. */
const preparado = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = (n) => b.productos.find((x) => x.nombre === n);
  const dia = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

  b.ventas = [];
  b.pedidos = [];
  b.movimientos = [];

  // Diez días de actividad, exactamente 10 cervezas al día.
  const cerveza = prod('Cerveza artesana');
  for (let d = 1; d <= 10; d++) {
    b.ventas.push({
      id: S.uid('vta'), concepto: 'Cerveza', importe: cerveza.precio * 10, base: cerveza.precio * 10,
      metodo: 'tarjeta', fecha: dia(d), hora: '14:00',
      items: [{ productId: cerveza.id, nombre: cerveza.nombre, precio: cerveza.precio, quantity: 10 }],
    });
  }
  cerveza.stock = 20;      // dos días al ritmo actual
  cerveza.min = 5;         // por mínimo NO saltaría: 20 está muy por encima

  // Un producto con mucho stock y venta lenta: no debe pedir nada.
  const vino = prod('Vino tinto Rioja');
  vino.stock = 200;
  vino.min = 10;

  Store.save();
  return { cervezaId: cerveza.id, precioCerveza: cerveza.precio, costeCerveza: cerveza.coste };
});

/* ------------------------------------------------- 1. LISTA DE LA COMPRA */

const compra = await p.evaluate(() => Analisis.compras(Store.bucket()));
const cerveza = compra.lineas.find((l) => l.nombre === 'Cerveza artesana');

paso('cuenta los días con actividad, no los del calendario', compra.dias === 10, `${compra.dias} días`);
paso('calcula el ritmo real de venta', cerveza && cerveza.porDia === 10, `${cerveza?.porDia} al día`);
// 20 unidades a 10/día son 2 días: crítico, aunque el mínimo escrito sea 5.
paso('avisa por ritmo aunque el mínimo diga que hay de sobra',
  cerveza?.urgencia === 'critico', `${cerveza?.urgencia}, mínimo ${20} sobre min 5`);
paso('pide lo que falta para cubrir dos semanas', cerveza?.pedir === 120, `pedir ${cerveza?.pedir} (10×14 − 20)`);
paso('valora el pedido al coste del producto',
  Math.abs(cerveza.coste - 120 * preparado.costeCerveza) < 0.01, `${cerveza.coste} €`);
paso('un producto con stock de sobra no aparece',
  !compra.lineas.some((l) => l.nombre === 'Vino tinto Rioja'));
paso('cada línea explica de dónde sale', compra.lineas.every((l) => l.porque.length > 10));

/* ---------------------------------------------------------- 2. LA CAJA */

const caja = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos[0];
  const dia = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

  b.ventas = [];
  // Cinco martes de 100 € y uno de 5.000 €: una comunión. La media saldría
  // por 916 €; la mediana, por 100. Lo normal un martes son 100.
  const martes = [];
  for (let d = 1; d <= 70 && martes.length < 6; d++) {
    const f = dia(d);
    if (new Date(`${f}T12:00:00`).getDay() === 2) martes.push(f);
  }
  martes.forEach((f, i) => {
    const importe = i === 0 ? 5000 : 100;
    b.ventas.push({ id: S.uid('vta'), concepto: 'x', importe, base: importe, metodo: 'tarjeta', fecha: f, hora: '14:00',
      items: [{ productId: prod.id, nombre: prod.nombre, precio: importe, quantity: 1 }] });
  });
  Store.save();

  const r = Analisis.caja(b);
  return { martes: r.dias[2], diasMedidos: r.diasMedidos };
});
paso('lo normal de un día es la mediana, no la media',
  caja.martes.tipico === 100, `${caja.martes.tipico} € (la media serían 916 €)`);
paso('y aun así guarda el mejor día', caja.martes.mejor === 5000, `${caja.martes.mejor} €`);

/* Sin muestras suficientes no se opina. */
const sinMuestras = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos[0];
  b.ventas = [{ id: S.uid('vta'), concepto: 'x', importe: 50, base: 50, metodo: 'tarjeta',
    fecha: S.today(), hora: '12:00', items: [{ productId: prod.id, nombre: prod.nombre, precio: 50, quantity: 1 }] }];
  Store.save();
  return Analisis.caja(b).hoy;
});
paso('con pocos datos no compara el día de hoy', sinMuestras.comparable === false, `${sinMuestras.muestras} muestras`);

/* ------------------------------------------------------------ 3. AVISOS */

const avisos = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.nombre === 'Tarta de queso');
  const dia = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

  b.movimientos = [
    { id: S.uid('mov'), productoId: prod.id, nombre: prod.nombre, delta: -4, coste: 2, fecha: dia(3), hora: '20:00' },
    { id: S.uid('mov'), productoId: prod.id, nombre: prod.nombre, delta: +10, coste: 2, fecha: dia(3), hora: '09:00' },
  ];
  Store.save();
  return Analisis.avisos(b);
});

const merma = avisos.find((a) => /baja a mano/.test(a.titulo));
paso('las mermas se detectan', Boolean(merma), merma?.titulo || 'no salió');
// Solo las bajadas: una entrada de mercancía no es una merma.
paso('y solo cuentan las bajadas, no las entradas', /^4 unidades/.test(merma?.titulo || ''), merma?.titulo);
paso('valoradas al coste que tenían entonces', /8/.test(merma?.detalle || ''), merma?.detalle);
paso('todos los avisos explican su porqué', avisos.every((a) => a.porque && a.porque.length > 15));

/* --------------------------------------------------- 4. EN LA PANTALLA */

// Las secciones anteriores han ido vaciando el historial a propósito para
// medir casos concretos. Para mirar la pantalla hace falta reponerlo: con
// dos ventas sueltas enseñaría el estado vacío, que es justo lo correcto.
await p.evaluate(() => {
  const b = Store.bucket();
  const prod = (n) => b.productos.find((x) => x.nombre === n);
  const dia = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  b.ventas = [];
  for (let d = 1; d <= 28; d++) {
    for (const [nombre, uds] of [['Cerveza artesana', 12], ['Croquetas caseras', 5]]) {
      const pr = prod(nombre);
      b.ventas.push({
        id: S.uid('vta'), concepto: nombre, importe: pr.precio * uds, base: pr.precio * uds,
        metodo: 'tarjeta', fecha: dia(d), hora: '14:00',
        items: [{ productId: pr.id, nombre, precio: pr.precio, quantity: uds }],
      });
    }
  }
  prod('Cerveza artesana').stock = 10;
  prod('Croquetas caseras').stock = 4;
  Store.save();
});

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'prevision');
await p.waitForTimeout(400);

const enPantalla = await p.$$eval('.avisoCard__porque', (n) => n.length);
paso('la pantalla enseña la explicación de cada aviso', enPantalla > 0, `${enPantalla} explicaciones`);
paso('y el gráfico de la semana', Boolean(await p.$('.semana')));

/* La lista de la compra en papel: quien va al mercado no lleva la tablet. */
const impresa = await p.evaluate(() => {
  let escrito = '';
  const original = window.open;
  window.open = () => {
    const doc = { write(t) { escrito += t; }, close() {} };
    return { document: doc, print() {}, close() {} };
  };
  Reports.listaCompra(Analisis.compras(Store.bucket()));
  window.open = original;
  return escrito;
});
paso('se puede imprimir en rollo de 80 mm', /size:\s*80mm/.test(impresa));
paso('con casillas para ir tachando', /\[ \]/.test(impresa));

sinErrores();
await cerrar();
fin();
