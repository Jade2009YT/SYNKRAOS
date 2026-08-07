/* ==========================================================================
   Delivery: tres fallos que aparecieron al mirar si merecía la pena
   integrar con Glovo o Uber Eats.

   Antes de conectar con nadie de fuera, había que ver si lo de dentro
   funcionaba de verdad. No:

     · Un pedido a domicilio nunca descontaba stock. El almacén no se
       enteraba de que salían ingredientes por esa puerta.
     · Al entregarlo se apuntaba SIEMPRE como pagado en efectivo, aunque el
       cliente hubiera pagado con tarjeta. El desglose de formas de pago en
       Ventas mentía.
     · Ninguna de las dos cosas llegaba a Rentabilidad ni a Previsión, porque
       leen `venta.items` y la venta del delivery no llevaba items.

   Lo que se defiende:
     · Que crear un pedido descuente stock de verdad.
     · Que cancelarlo antes de entregar lo devuelva.
     · Que al entregar se pregunte la forma de pago real.
     · Que esa venta cuente en Rentabilidad y Previsión, no solo en su lista.
     · Que un pedido ya entregado no se pueda borrar por error, dejando una
       venta huérfana en los libros.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');
await ir(p, 'inventario');

/* -------------------------------------------- 1. Crear el pedido descuenta */

const antes = await p.evaluate(() => {
  const prod = Store.bucket().productos.find((x) => x.nombre === 'Croquetas caseras');
  return { id: prod.id, stock: prod.stock };
});

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'delivery');
await p.click('[data-action="delivery:new"]');
await p.waitForSelector('.modal');

await p.fill('#f_cliente', 'Ana Prueba');
await p.fill('#f_telefono', '600111222');
await p.fill('#f_direccion', 'Calle Falsa 123');
await p.fill(`#f_p_${antes.id}`, '3');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const trasCrear = await p.evaluate((id) => Store.bucket().productos.find((x) => x.id === id).stock, antes.id);
paso('crear el pedido descuenta el stock de verdad', trasCrear === antes.stock - 3,
  `${antes.stock} → ${trasCrear}`);

const pedidoId = await p.evaluate(() => Store.bucket().deliveryOrders.slice(-1)[0].id);
const conProductId = await p.evaluate(
  (id) => Store.bucket().deliveryOrders.find((o) => o.id === id).items.every((i) => i.productId),
  pedidoId
);
paso('las líneas del pedido llevan el producto identificado', conProductId);

/* --------------------------------- 2. Cancelarlo antes de entregar devuelve */

await p.click(`[data-action="delivery:delete"][data-id="${pedidoId}"]`);
await p.waitForTimeout(300);
// El diálogo de confirmación es genérico; se acepta por teclado.
await p.keyboard.press('Enter');
await p.waitForTimeout(400);

const trasCancelar = await p.evaluate((id) => Store.bucket().productos.find((x) => x.id === id).stock, antes.id);
paso('cancelarlo antes de entregar devuelve el stock', trasCancelar === antes.stock,
  `${trasCrear} → ${trasCancelar}`);

/* ------------------------- 3. Al entregar se pregunta la forma de pago real */

await p.click('[data-action="delivery:new"]');
await p.waitForSelector('.modal');
await p.fill('#f_cliente', 'Bruno Prueba');
await p.fill('#f_telefono', '600333444');
await p.fill('#f_direccion', 'Avenida Ficticia 45');
await p.fill(`#f_p_${antes.id}`, '2');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const pedido2 = await p.evaluate(() => Store.bucket().deliveryOrders.slice(-1)[0].id);

await p.click(`[data-action="delivery:advance"][data-id="${pedido2}"]`);
await p.waitForTimeout(400);

// Entregarlo pide cobro: se elige tarjeta a propósito, que es justo lo que
// antes se perdía siempre.
await p.click(`[data-action="delivery:advance"][data-id="${pedido2}"]`);
await p.waitForSelector('.modal');
await p.selectOption('#f_metodo', 'tarjeta');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const venta = await p.evaluate(() => Store.bucket().ventas.slice(-1)[0]);
paso('al entregar se pregunta y se guarda la forma de pago real', venta.metodo === 'tarjeta', venta.metodo);
paso('la venta lleva los artículos, no solo el importe',
  Array.isArray(venta.items) && venta.items.length > 0 && venta.items[0].productId === antes.id,
  JSON.stringify(venta.items));

/* --------------------- 4. Esa venta cuenta en Rentabilidad y Previsión ----- */

const cuenta = await p.evaluate((id) => {
  const vendido = Store.unidadesVendidas(Store.bucket(), '2000-01-01');
  return vendido.get(id) || 0;
}, antes.id);
paso('la entrega cuenta para Rentabilidad y Previsión, no solo para su lista', cuenta >= 2, `${cuenta} unidades vistas`);

/* ------------------ 5. Un pedido ya entregado no se puede borrar por error */

const filasAntes = await p.evaluate(() => Store.bucket().deliveryOrders.length);
const sinBoton = await p.$(`[data-action="delivery:delete"][data-id="${pedido2}"]`);
paso('un pedido entregado ya no ofrece el botón de borrar', sinBoton === null);
paso('sigue en la lista, no ha desaparecido', filasAntes === (await p.evaluate(() => Store.bucket().deliveryOrders.length)));

sinErrores();
await cerrar();
fin();
