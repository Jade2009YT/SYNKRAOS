/* ==========================================================================
   El TPV: cobrar y que el almacén se entere.

   Esta prueba nace de un fallo real. El cobro guardaba la venta con
   `bucket.ventas.push({…})` sin quedarse el objeto, y la línea siguiente
   pedía `venta.id` para apuntar la salida de almacén. `venta` no existía:
   cada cobro reventaba con un ReferenceError justo después de meter la venta
   en memoria, así que no se descontaba stock, no se apuntaba en el registro
   y no se guardaba nada. Al recargar, la venta había desaparecido.

   Las dieciséis baterías estaban en verde: ninguna tocaba el TPV, que es la
   pantalla que más se usa en una tienda. De ahí este archivo.

   Lo que se exige aquí no es que «no falle»: es que después de cobrar, las
   tres cosas hayan pasado —venta guardada, stock descontado y el apunte de
   almacén apuntando a esa venta—, que es lo que ata el dinero al inventario.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Laura Díaz');

await ir(p, 'pos');

/* ----------------------- 1. El TPV pinta el catálogo -------------------- */

const catalogo = await p.$$eval('.pos-product', (n) => n.length);
paso('el TPV enseña los productos del catálogo', catalogo > 0, `${catalogo} productos`);

// Un producto con existencias de sobra, para que el cobro no choque con un
// aviso de stock y la prueba mida lo que quiere medir.
const articulo = await p.evaluate(() => {
  const prd = Store.bucket().productos.find((x) => x.showInPos !== false && (x.stock || 0) >= 3);
  return prd ? { id: prd.id, nombre: prd.nombre, precio: prd.precio, stock: prd.stock } : null;
});
paso('hay un artículo con existencias para cobrar', Boolean(articulo), articulo?.nombre);

const ventasAntes = await p.evaluate(() => Store.bucket().ventas.length);

/* ------------------------- 2. Se monta el ticket ------------------------ */

await p.click(`.pos-product[data-action="pos:add"][data-id="${articulo.id}"]`);
await p.click(`[data-action="pos:inc"][data-id="${articulo.id}"]`);
await p.waitForTimeout(250);

const enTicket = await p.evaluate((id) => {
  const linea = (Views.ui.posTicket || []).find((x) => x.productId === id);
  return linea ? linea.quantity : 0;
}, articulo.id);
paso('añadir dos veces deja dos unidades en el ticket', enTicket === 2, `${enTicket} unidades`);

/* --------------------------- 3. Se cobra -------------------------------- */

// El efectivo se confirma antes de tocar nada: pregunta cuánto entrega el
// cliente para poder decir el cambio. Sin rellenarlo no hay cobro, que es
// justo lo que se quiere —no se guardan ventas fantasma si el cajero se
// arrepiente— pero obliga a la prueba a pasar por el mismo sitio que él.
await p.click('[data-action="pos:pay"][data-method="efectivo"]');
await p.waitForSelector('.modal');
await p.fill('#f_entregado', String(articulo.precio * 2 + 10));
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(700);

const tras = await p.evaluate(
  ({ id, antes }) => {
    const datos = Store.bucket();
    const venta = datos.ventas[datos.ventas.length - 1];
    const producto = datos.productos.find((x) => x.id === id);
    const apuntes = (datos.movimientos || []).filter((m) => m.productoId === id && m.motivo === 'venta');
    return {
      creadas: datos.ventas.length - antes,
      ventaId: venta?.id || null,
      importe: venta?.importe,
      metodo: venta?.metodo,
      stock: producto?.stock,
      ultimoApunte: apuntes.length ? apuntes[apuntes.length - 1] : null,
      ticket: (Views.ui.posTicket || []).length,
    };
  },
  { id: articulo.id, antes: ventasAntes }
);

paso('cobrar guarda una venta', tras.creadas === 1, `${tras.creadas} ventas nuevas`);
paso('con su importe y su forma de pago',
  tras.importe === articulo.precio * 2 && tras.metodo === 'efectivo',
  `${tras.importe} € en ${tras.metodo}`);

// El corazón de la prueba: sin esto, el fallo original vuelve sin avisar.
paso('descuenta del almacén lo vendido',
  tras.stock === articulo.stock - 2, `quedaban ${articulo.stock}, quedan ${tras.stock}`);
paso('y el apunte de almacén dice de qué cobro viene',
  Boolean(tras.ultimoApunte) && tras.ultimoApunte.referencia === tras.ventaId,
  `referencia ${tras.ultimoApunte?.referencia} · venta ${tras.ventaId}`);
paso('el ticket queda vacío para el siguiente cliente', tras.ticket === 0, `${tras.ticket} líneas`);

/* -------------- 4. El número del almacén cuadra con su libro ------------ */
// `producto.stock` es una copia calculada; la verdad es la suma del libro de
// movimientos. Si las dos cifras se separan, el almacén miente aunque cada
// pantalla por separado parezca correcta.

const cuadra = await p.evaluate((id) => {
  const datos = Store.bucket();
  const producto = datos.productos.find((x) => x.id === id);
  const suma = (datos.movimientos || [])
    .filter((m) => m.productoId === id)
    .reduce((total, m) => total + Number(m.delta), 0);
  return { copia: producto.stock, libro: suma };
}, articulo.id);
paso('el stock guardado coincide con la suma de su libro',
  cuadra.copia === cuadra.libro, `ficha ${cuadra.copia} · libro ${cuadra.libro}`);

sinErrores('cobrar en el TPV no suelta ningún error');

await cerrar();
fin();
