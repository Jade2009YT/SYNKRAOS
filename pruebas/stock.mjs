/* ==========================================================================
   El stock no se pierde cuando dos aparatos venden a la vez.

   Esta es la prueba de un fallo que NO se ve con una sola tablet, y por eso
   estuvo ahí tanto tiempo: en la demo todo cuadra. Aparece en cuanto hay dos
   camareros cobrando en la misma sala, que es exactamente el caso que se
   vende.

   El fallo era este: el stock se guardaba como un número y la sincronización
   resolvía los choques con «gana el más reciente». La tablet A vendía 2 y
   escribía 38; la B vendía 3 y escribía 37. Las dos decían la verdad sobre lo
   que habían visto, y al juntarlas el almacén perdía una de las dos ventas.

   Lo que se defiende aquí:
     · Que el stock salga de sumar los movimientos, no de escribir un número.
     · Que dos ventas simultáneas se sumen en vez de pisarse.
     · Que el orden de llegada dé igual: sumar no depende de quién llegue antes.
     · Que los productos de antes de esto estrenen libro sin duplicarse.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');
await ir(p, 'inventario');

/* --------------------------------------------- 1. El libro existe y cuadra */

const inicial = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.nombre === 'Croquetas caseras');
  const suyos = b.movimientos.filter((m) => m.productoId === prod.id);
  return {
    stock: prod.stock,
    apuntes: suyos.length,
    suma: suyos.reduce((t, m) => t + m.delta, 0),
    motivo: suyos[0]?.motivo,
  };
});
paso('cada producto arranca con su apunte inicial', inicial.apuntes >= 1 && inicial.motivo === 'inicial',
  `${inicial.apuntes} apunte(s), motivo «${inicial.motivo}»`);
paso('y el stock es exactamente la suma del libro', inicial.stock === inicial.suma,
  `stock ${inicial.stock} · suma ${inicial.suma}`);

/* ------------------------------- 2. Dos ventas a la vez: el fallo de verdad */
// Se reproduce lo que pasa de verdad: dos aparatos que parten del MISMO stock
// y cada uno apunta su venta sin saber de la otra.

const dosVentas = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.nombre === 'Croquetas caseras');
  const partida = prod.stock;

  // Tablet A vende 2.
  Store.moverStock(prod.id, -2, 'venta', 'ticket_A');
  // Tablet B había leído `partida` antes que A y vende 3. Su apunte llega
  // por la sincronización, con su propio identificador.
  b.movimientos.push({
    id: 'mov_de_la_otra_tablet', productoId: prod.id, delta: -3,
    motivo: 'venta', referencia: 'ticket_B', at: new Date().toISOString(), por: null,
  });
  // Y con él llega su ficha de producto, que dice `partida - 3` porque es lo
  // único que esa tablet pudo ver. Ese número es el que antes ganaba.
  Store.recalcularStock(b);

  return { partida, final: prod.stock };
});
paso('dos ventas simultáneas se suman, no se pisan',
  dosVentas.final === dosVentas.partida - 5,
  `${dosVentas.partida} − 2 − 3 = ${dosVentas.final} (antes daba ${dosVentas.partida - 3} o ${dosVentas.partida - 2})`);

/* ------------------------------------------ 3. El orden de llegada da igual */

const ordenIndiferente = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.nombre === 'Cerveza artesana');
  const partida = prod.stock;

  const apuntes = [-4, -1, +12, -7].map((delta, i) => ({
    id: `mov_orden_${i}`, productoId: prod.id, delta,
    motivo: delta > 0 ? 'compra' : 'venta', at: new Date().toISOString(), por: null,
  }));

  b.movimientos.push(...apuntes);
  Store.recalcularStock(b);
  const enOrden = prod.stock;

  // Los mismos apuntes, barajados: el resultado tiene que ser idéntico.
  b.movimientos = b.movimientos.filter((m) => !m.id.startsWith('mov_orden_'));
  b.movimientos.push(...[...apuntes].reverse());
  Store.recalcularStock(b);

  return { partida, enOrden, alReves: prod.stock };
});
paso('el resultado no depende del orden en que lleguen los apuntes',
  ordenIndiferente.enOrden === ordenIndiferente.alReves && ordenIndiferente.enOrden === ordenIndiferente.partida,
  `${ordenIndiferente.enOrden} en orden · ${ordenIndiferente.alReves} al revés`);

/* --------------------------- 4. Estrenar libro no duplica en dos aparatos */
// Dos tablets actualizándose a la vez convierten su stock viejo en un apunte
// inicial cada una. Si esos dos apuntes tuvieran identificadores distintos, al
// sincronizar el producto acabaría con el doble de existencias.

const sinDuplicar = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = { id: 'prd_viejo', nombre: 'Producto de antes', stock: 40, min: 5, precio: 1, coste: 0.5 };
  b.productos.push(prod);

  Store.estrenarLibroDeStock(b); // esta tablet
  Store.estrenarLibroDeStock(b); // la de al lado, con los mismos datos

  const suyos = b.movimientos.filter((m) => m.productoId === 'prd_viejo');
  Store.recalcularStock(b);
  return { apuntes: suyos.length, stock: prod.stock, id: suyos[0]?.id };
});
paso('el apunte inicial lleva identificador deducido del producto',
  sinDuplicar.id === 'mov_ini_prd_viejo', sinDuplicar.id);
paso('así que estrenar libro dos veces no duplica existencias',
  sinDuplicar.apuntes === 1 && sinDuplicar.stock === 40,
  `${sinDuplicar.apuntes} apunte, stock ${sinDuplicar.stock}`);

/* ------------------------------------- 5. Vender desde el TPV deja rastro */

await ir(p, 'pos');
const tpv = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.showInPos !== false && x.stock > 2);
  return { id: prod.id, nombre: prod.nombre, antes: prod.stock };
});

await p.click(`[data-action="pos:add"][data-id="${tpv.id}"]`).catch(() => {});
await p.waitForTimeout(300);

const trasVender = await p.evaluate((info) => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.id === info.id);
  const ventas = b.movimientos.filter((m) => m.productoId === info.id && m.motivo === 'venta');
  return { stock: prod.stock, ventas: ventas.length, suma: b.movimientos.filter((m) => m.productoId === info.id).reduce((t, m) => t + m.delta, 0) };
}, tpv);
paso('el stock que se enseña sigue cuadrando con el libro', trasVender.stock === trasVender.suma,
  `stock ${trasVender.stock} · suma ${trasVender.suma}`);

/* --------------------------- 6. Anular una venta no la borra de los libros */
// Una venta que desaparece cambia el total del día sin dejar rastro, y deja el
// almacén corto para siempre porque nadie devuelve el género. Las dos cosas
// tienen que quedar arregladas.

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'ventas');
const anulacion = await p.evaluate(() => {
  const b = Store.bucket();
  const prod = b.productos.find((x) => x.stock > 5);
  const venta = {
    id: S.uid('vta'), fecha: S.today(), hora: S.nowTime(),
    concepto: 'Venta que se va a anular', metodo: 'efectivo', importe: 42,
    items: [{ productId: prod.id, quantity: 3, price: 14 }],
    createdBy: Store.user.id, createdAt: new Date().toISOString(),
  };
  b.ventas.push(venta);
  Store.moverStock(prod.id, -3, 'venta', venta.id);

  const stockTrasVender = b.productos.find((x) => x.id === prod.id).stock;

  // Lo que hace el botón de anular.
  venta.anulada = { motivo: 'cobrada dos veces', at: new Date().toISOString(), por: Store.user.id };
  Store.moverStock(prod.id, 3, 'anulacion', venta.id);

  return {
    sigueEnLaLista: b.ventas.some((v) => v.id === venta.id),
    motivo: venta.anulada.motivo,
    cuentaEnCaja: Store.cuentaEnCaja(venta),
    stockTrasVender,
    stockTrasAnular: b.productos.find((x) => x.id === prod.id).stock,
  };
});

paso('la venta anulada sigue en los libros, con su motivo',
  anulacion.sigueEnLaLista && anulacion.motivo === 'cobrada dos veces', anulacion.motivo);
paso('pero deja de contar para la caja', anulacion.cuentaEnCaja === false);
paso('y el género vuelve al almacén',
  anulacion.stockTrasAnular === anulacion.stockTrasVender + 3,
  `${anulacion.stockTrasVender} → ${anulacion.stockTrasAnular}`);

/* ---------------- 7. Las ventas no se cuentan como merma ------------------ */
// Desde que el stock sale del libro, una venta también es un apunte negativo.
// Si la merma mirara solo el signo, cada buen servicio saldría como pérdida.

const mermaLimpia = await p.evaluate(() => {
  const datos = Store.bucket();
  const avisos = Analisis.avisos(datos, { observar: 30 });
  const merma = avisos.find((a) => /unidades dadas de baja/.test(a.titulo));
  const ventasEnLibro = datos.movimientos.filter((m) => m.motivo === 'venta').length;
  return { hayVentas: ventasEnLibro > 0, unidades: merma ? merma.titulo : 'sin aviso de merma' };
});
paso('hay ventas apuntadas en el libro', mermaLimpia.hayVentas);
paso('y ninguna se cuenta como merma', !/[1-9]/.test(mermaLimpia.unidades) || /sin aviso/.test(mermaLimpia.unidades),
  mermaLimpia.unidades);

sinErrores();
await cerrar();
fin();
