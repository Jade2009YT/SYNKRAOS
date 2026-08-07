/* ==========================================================================
   Restauración: alérgenos, pases de cocina, cuenta de mesa y reparto.

   Lo que se comprueba aquí no es que las pantallas pinten algo, sino que el
   dinero cuadre. Esta parte de la aplicación cobra a clientes reales: un error
   aquí no se ve como un error, se ve como una caja que no cuadra al cierre y
   como un dueño que deja de fiarse.

   Las cuatro que importan de verdad:
     · servir no libera una mesa con deuda
     · un mismo plato no se puede cobrar dos veces al repartir
     · la propina no entra en la facturación
     · lo facturado coincide exactamente con lo pedido
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* ---------------------------------------------------------- 1. ALÉRGENOS */

const alerg = await p.evaluate(() => {
  const prod = Store.bucket().productos.find((x) => x.nombre === 'Croquetas caseras');
  return { lista: Store.alergenosDe(prod).map((a) => a.nombre), total: Object.keys(Store.ALERGENOS).length };
});
paso('la lista legal son los catorce del Reglamento (UE) 1169/2011', alerg.total === 14, `hay ${alerg.total}`);
paso('un plato declara los suyos', alerg.lista.length === 3, alerg.lista.join(', '));

await ir(p, 'pos');
const enTpv = await p.$$eval('.pos-product__alergenos', (n) => n.length);
paso('el TPV los enseña en el catálogo', enTpv >= 3, `${enTpv} productos marcados`);

await p.click('.pos-product:has-text("Croquetas")');
await p.waitForTimeout(250);
const enTicket = await p.$$eval('.pos-ticket .pos-product__alergenos', (n) => n.map((x) => x.getAttribute('title')));
paso('y el ticket los lleva, con el nombre en el título',
  enTicket.some((t) => /Gluten/.test(t || '')), enTicket.join(' | '));

/* ------------------------------------------------------ 2. PASES DE COCINA */

const mesaId = await p.evaluate(() => {
  const b = Store.bucket();
  const mesa = b.mesas[0];
  mesa.cuentaId = null;
  b.pedidos.push({
    id: 'pdd_prueba_pases', mesaId: mesa.id, mesaNumero: mesa.numero,
    cuentaId: Store.abrirCuenta(mesa), estado: 'pendiente', pagado: false,
    fecha: S.today(), hora: '13:00',
    items: [
      { nombre: 'Tarta de queso', precio: 6.5, cantidad: 1, tiempo: 'postre', alergenos: ['lacteos'], pagadas: 0 },
      { nombre: 'Croquetas caseras', precio: 9.5, cantidad: 2, tiempo: 'primero', alergenos: ['gluten'], nota: 'poco hechas', pagadas: 0 },
      { nombre: 'Cerveza artesana', precio: 3.5, cantidad: 2, tiempo: 'bebida', alergenos: ['gluten'], pagadas: 0 },
    ],
    total: 32.5,
  });
  mesa.estado = 'ocupada';
  Store.save();
  return mesa.id;
});

await ir(p, 'cocina');
const orden = await p.$$eval('.ticket-card:has-text("Croquetas") .pase__titulo', (n) => n.map((x) => x.textContent.trim()));
paso('la cocina agrupa la comanda por pases', orden.length === 3, orden.join(' → '));
// Se piden en desorden a propósito: postre, primero, bebida.
paso('y los ordena por momento de salida, no de pedido',
  /Bebidas/.test(orden[0]) && /1er/.test(orden[1]) && /Postres/.test(orden[2]), orden.join(' → '));

const alergCocina = await p.$$eval('.ticket-card .alergeno', (n) => n.length);
paso('los alérgenos llegan a la pantalla de cocina', alergCocina > 0, `${alergCocina} avisos`);

/* --------------------------------------------- 3. SERVIR NO ES COBRAR */

const trasServir = await p.evaluate((id) => {
  const b = Store.bucket();
  for (const pedido of b.pedidos.filter((x) => x.mesaId === id)) pedido.estado = 'servido';
  const mesa = b.mesas.find((m) => m.id === id);
  const cuenta = Store.cuentaMesa(id);
  return { estadoMesa: mesa.estado, pendiente: cuenta.pendiente, total: cuenta.total };
}, mesaId);
paso('la cuenta suma lo pedido', Math.abs(trasServir.total - 32.5) < 0.01, `${trasServir.total} €`);
paso('con todo servido, la mesa sigue debiendo', trasServir.pendiente > 0, `${trasServir.pendiente} € pendientes`);

/* ---------------------------------------------- 4. REPARTO POR PRODUCTOS */

const porProductos = await p.evaluate((id) => {
  const croquetas = Store.cuentaMesa(id).lineas.find((l) => l.nombre === 'Croquetas caseras');
  const r = Store.cobrarCuenta(id, {
    importe: croquetas.precio, metodo: 'tarjeta', propina: 1.5,
    lineas: [{ pedidoId: croquetas.pedidoId, indice: croquetas.indice, unidades: 1 }],
  });
  const linea = Store.cuentaMesa(id).lineas.find((l) => l.nombre === 'Croquetas caseras');
  return {
    pendiente: Store.cuentaMesa(id).pendiente,
    libres: linea.libres, pagadas: linea.pagadas,
    base: r.venta.base, propina: r.venta.propina, importe: r.venta.importe, cerrada: r.cerrada,
  };
}, mesaId);
paso('cobrar un plato baja el pendiente', Math.abs(porProductos.pendiente - 23) < 0.01, `${porProductos.pendiente} €`);
paso('y marca solo esa unidad como pagada',
  porProductos.pagadas === 1 && porProductos.libres === 1,
  `pagadas ${porProductos.pagadas}, libres ${porProductos.libres}`);
paso('la propina no infla la facturación',
  porProductos.base === 9.5 && porProductos.propina === 1.5 && porProductos.importe === 11,
  `base ${porProductos.base} + propina ${porProductos.propina} = ${porProductos.importe}`);
paso('la mesa no se cierra con deuda', porProductos.cerrada === false);

/* -------------------------------- 5. UN PLATO NO SE COBRA DOS VECES */

const sinRepetir = await p.evaluate((id) =>
  Store.cuentaMesa(id).lineas.find((l) => l.nombre === 'Croquetas caseras').libres, mesaId);
paso('la unidad ya cobrada no se vuelve a ofrecer', sinRepetir === 1, `quedan ${sinRepetir} libres de 2`);

/* ------------------------------------------- 6. REPARTO A PARTES IGUALES */

const iguales = await p.evaluate((id) => {
  const parte = Math.ceil((Store.cuentaMesa(id).pendiente / 3) * 100) / 100;
  const pasos = [];
  for (let i = 0; i < 3; i++) {
    const queda = Store.cuentaMesa(id).pendiente;
    const r = Store.cobrarCuenta(id, { importe: Math.min(parte, queda), metodo: i === 0 ? 'efectivo' : 'tarjeta' });
    pasos.push({ cobrado: r.venta.base, cerrada: r.cerrada });
  }
  const mesa = Store.bucket().mesas.find((m) => m.id === id);
  return { parte, pasos, estadoMesa: mesa.estado, cuentaId: mesa.cuentaId };
}, mesaId);
// 23 / 3 = 7,666… A la baja la cuenta nunca llegaría a cero.
paso('reparte al alza para que la cuenta pueda cerrar', iguales.parte === 7.67, `${iguales.parte} € cada uno`);
paso('y el último no paga de más', Math.abs(iguales.pasos[2].cobrado - 7.66) < 0.011, `${iguales.pasos[2].cobrado} €`);
paso('al llegar a cero la mesa se libera sola',
  iguales.pasos[2].cerrada && iguales.estadoMesa === 'libre' && iguales.cuentaId === null,
  `estado ${iguales.estadoMesa}`);

/* -------------------------------------------- 7. EL DINERO ESTÁ EN CAJA */

const caja = await p.evaluate(() => {
  const ventas = Store.bucket().ventas.filter((v) => v.cuentaId);
  return {
    apuntes: ventas.length,
    base: Math.round(ventas.reduce((s, v) => s + v.base, 0) * 100) / 100,
    propinas: Math.round(ventas.reduce((s, v) => s + (v.propina || 0), 0) * 100) / 100,
    metodos: [...new Set(ventas.map((v) => v.metodo))].sort(),
  };
});
paso('cada cobro deja su apunte', caja.apuntes === 4, `${caja.apuntes} apuntes`);
paso('lo facturado coincide con lo pedido', Math.abs(caja.base - 32.5) < 0.02, `${caja.base} € de 32,50 €`);
paso('las propinas van aparte', caja.propinas === 1.5, `${caja.propinas} €`);
paso('se respeta cómo pagó cada uno', caja.metodos.join('+') === 'efectivo+tarjeta', caja.metodos.join(', '));

/* ------------------------------------------------------------ 8. TICKETS */

const impresion = await p.evaluate(() => {
  // Se sustituye window.open para quedarse con el documento sin abrir ventanas.
  const abiertas = [];
  const original = window.open;
  window.open = () => {
    const doc = { escrito: '', write(t) { this.escrito += t; }, close() {} };
    abiertas.push(doc);
    return { document: doc, print() {}, close() {} };
  };

  const b = Store.bucket();
  const mesa = b.mesas[1];
  mesa.cuentaId = null;
  b.pedidos.push({
    id: 'pdd_prueba_ticket', mesaId: mesa.id, mesaNumero: mesa.numero,
    cuentaId: Store.abrirCuenta(mesa), estado: 'pendiente', pagado: false,
    fecha: S.today(), hora: '14:20',
    items: [{ nombre: 'Croquetas caseras', precio: 9.5, cantidad: 1, tiempo: 'primero', alergenos: ['gluten', 'lacteos'], nota: 'sin sal', pagadas: 0 }],
    total: 9.5,
  });
  mesa.estado = 'ocupada';

  Reports.comanda(b.pedidos.find((x) => x.id === 'pdd_prueba_ticket'));
  Reports.cuentaMesa(mesa, Store.cuentaMesa(mesa.id));
  window.open = original;
  return { comanda: abiertas[0]?.escrito || '', cuenta: abiertas[1]?.escrito || '' };
});
paso('la comanda sale en rollo de 80 mm', /size:\s*80mm/.test(impresion.comanda));
paso('con la nota y los alérgenos', /sin sal/.test(impresion.comanda) && /Gluten/i.test(impresion.comanda));
// En cocina el precio sobra y distrae.
paso('y sin precios', !/9,50|9\.50/.test(impresion.comanda));
paso('la cuenta del cliente sí lleva importes', /9,50|9\.50/.test(impresion.cuenta));
paso('y dice claramente lo que hay que pagar', /A PAGAR/.test(impresion.cuenta));

sinErrores();
await cerrar();
fin();
