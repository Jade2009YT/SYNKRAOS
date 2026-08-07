/* ==========================================================================
   Lo mismo que `restaurante.mjs`, pero tocando la pantalla.

   Las dos hacen falta y no se solapan. La otra comprueba que las cuentas
   salgan; esta comprueba que un camarero pueda llegar a ellas: un `data-action`
   mal escrito, un campo que no guarda lo que se marcó, un modal que no cierra.
   Eso no lo ve ninguna prueba de lógica, y es la mitad de los fallos reales.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* ------------------------ 1. Alta de plato con alérgenos en botones ------ */

await ir(p, 'inventario');
await p.click('[data-action="inventario:new"]');
await p.waitForSelector('.modal');

const cuantos = await p.$$eval('.chips__opcion', (n) => n.length);
paso('el formulario ofrece los catorce alérgenos en botones', cuantos === 14, `${cuantos} botones`);
paso('y pide el pase de cocina', Boolean(await p.$('#f_tiempo')));

await p.fill('#f_nombre', 'Pulpo a la gallega');
await p.fill('#f_precio', '18.9');
await p.fill('#f_coste', '7.4');
await p.fill('#f_stock', '12');
await p.fill('#f_min', '3');
await p.selectOption('#f_tiempo', 'segundo');
await p.click('.chips__opcion:has-text("Moluscos")');
await p.click('.chips__opcion:has-text("Sulfitos")');

const marcados = await p.$$eval('.chips__opcion[aria-pressed="true"]', (n) => n.map((x) => x.textContent.trim()));
paso('marcar un alérgeno se ve marcado', marcados.length === 2, marcados.join(', '));

await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const guardado = await p.evaluate(() => Store.bucket().productos.find((x) => x.nombre === 'Pulpo a la gallega') || null);
paso('el plato se guarda con sus alérgenos',
  guardado && guardado.alergenos.length === 2 && guardado.alergenos.includes('moluscos'),
  guardado ? guardado.alergenos.join(', ') : 'no se guardó');
paso('y con su coste, para poder calcular margen', guardado?.coste === 7.4, `coste ${guardado?.coste}`);

/* -------- 2. Desmarcar al editar lo quita de verdad ---------------------- */
// Guardar bien es la mitad: un formulario que solo sabe añadir deja platos
// declarando alérgenos que ya no llevan, que es peor que no declarar nada.

await p.click(`[data-action="inventario:edit"][data-id="${guardado.id}"]`);
await p.waitForSelector('.modal');
const preMarcados = await p.$$eval('.chips__opcion[aria-pressed="true"]', (n) => n.length);
paso('al reabrir la ficha vienen marcados los suyos', preMarcados === 2, `${preMarcados} marcados`);

await p.click('.chips__opcion:has-text("Sulfitos")');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(450);
const tras = await p.evaluate((id) => Store.bucket().productos.find((x) => x.id === id).alergenos, guardado.id);
paso('desmarcarlo lo quita', tras.length === 1 && tras[0] === 'moluscos', tras.join(', '));

/* ---------------- 3. Comanda de mesa con nota por línea ----------------- */

await ir(p, 'mesas');
const libre = await p.evaluate(() => Store.bucket().mesas.find((x) => x.estado === 'libre')?.id || null);

// La sala se abre en plano, que es como la usa un camarero. La vista de lista
// sigue existiendo detrás del botón, pero no es la que se prueba aquí.
const enPlano = await p.$$('.plano__mesa');
paso('la sala se abre en plano', enPlano.length > 0, `${enPlano.length} mesas dibujadas`);

await p.click(`.plano__mesa[data-id="${libre}"]`);
await p.waitForTimeout(300);
await p.click(`[data-action="mesas:order"][data-id="${libre}"]`);
await p.waitForSelector('.modal');

const croquetas = await p.evaluate(() => Store.bucket().productos.find((x) => x.nombre === 'Croquetas caseras').id);
await p.fill(`#f_p_${croquetas}`, '2');
await p.fill(`#f_n_${croquetas}`, 'sin picante');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(600);

const comanda = await p.evaluate((mesaId) => {
  const pedido = Store.bucket().pedidos.filter((x) => x.mesaId === mesaId).pop();
  return {
    nota: pedido.items[0].nota,
    tiempo: pedido.items[0].tiempo,
    alergenos: pedido.items[0].alergenos.length,
    cuenta: Boolean(pedido.cuentaId),
    pendiente: Store.cuentaMesa(mesaId).pendiente,
  };
}, libre);
paso('la nota por línea llega a la comanda', comanda.nota === 'sin picante', comanda.nota);
paso('y arrastra pase y alérgenos del plato',
  comanda.tiempo === 'primero' && comanda.alergenos === 3, `${comanda.tiempo}, ${comanda.alergenos} alérgenos`);
paso('la comanda abre cuenta en la mesa', comanda.cuenta && comanda.pendiente === 19, `${comanda.pendiente} €`);

/* ------------------ 4. La cuenta se ve y se cobra desde la sala ---------- */

const filas = await p.$$eval('.cuenta__fila', (n) => n.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
paso('la sala enseña la cuenta de la mesa', filas.some((t) => /Pendiente/.test(t)), filas.join(' | '));

await p.click(`[data-action="mesas:cobrar"][data-id="${libre}"]`);
await p.waitForSelector('.modal');
await p.selectOption('#f_metodo', 'tarjeta');
await p.fill('#f_propina', '2');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(600);

const cobrada = await p.evaluate((mesaId) => {
  const mesa = Store.bucket().mesas.find((m) => m.id === mesaId);
  const venta = Store.bucket().ventas.filter((v) => v.mesaId === mesaId).pop();
  return { estado: mesa.estado, cuentaId: mesa.cuentaId, base: venta?.base, propina: venta?.propina };
}, libre);
paso('cobrar desde la sala libera la mesa',
  cobrada.estado === 'libre' && cobrada.cuentaId === null, `estado ${cobrada.estado}`);
paso('y apunta base y propina por separado',
  cobrada.base === 19 && cobrada.propina === 2, `${cobrada.base} € + ${cobrada.propina} €`);

/* ------------------------- 5. Nada roto en el resto ---------------------- */

for (const vista of ['inicio', 'pos', 'cocina', 'mesas', 'ventas', 'inventario', 'clientes']) {
  await ir(p, vista).catch(() => {});
}
sinErrores('se navega por todas las pantallas sin errores');

await cerrar();
fin();
