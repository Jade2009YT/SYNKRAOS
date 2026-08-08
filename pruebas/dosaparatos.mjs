/* ==========================================================================
   Dos aparatos de verdad, sincronizando contra el servidor de verdad.

   Esta es la prueba que faltaba, y no es un detalle: hasta ahora TODAS las
   demás corren en un solo navegador, así que ninguna podía ver si lo que se
   hace en la tablet llega al ordenador. Por ese hueco se colaron los dos
   fallos peores de la sesión —el cobro de mesa que no salía del aparato y los
   cambios de un negocio que se daban por enviados sin enviarse—, y con las
   diecinueve baterías en verde.

   Aquí se levanta el servidor real (`servidor/synkra-server.mjs`, no un
   remedo) y dos contextos de navegador con almacenamiento separado, que es lo
   que los hace dos aparatos distintos de cara al sistema: cada uno con su
   identificador y su cola de cambios.

   Lo que se comprueba es lo que importa a un negocio: que el dinero cobrado
   en la sala aparezca en la oficina.
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { RAIZ, ejecutable, paso, fin } from './ayuda.mjs';

const CLAVE = 'clave-de-prueba-del-local';
const PUERTO_SERVIDOR = 8791;
const PUERTO_WEB = 4933;

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
};

/* ------------------------- El servidor de sincronización ---------------- */

const datos = mkdtempSync(join(tmpdir(), 'synkra-dos-'));
const servidorSync = spawn(process.execPath, [join(RAIZ, 'servidor', 'synkra-server.mjs')], {
  env: { ...process.env, CLAVE_LOCAL: CLAVE, PUERTO: String(PUERTO_SERVIDOR), DATOS: datos },
  stdio: ['ignore', 'pipe', 'pipe'],
});

// Se espera a que diga que está escuchando, en vez de dormir a ojo: en una
// máquina cargada, un `sleep` fijo se queda corto y la prueba falla por eso y
// no por el código.
await new Promise((listo, fallo) => {
  const alarma = setTimeout(() => fallo(new Error('El servidor no arrancó a tiempo')), 15000);
  servidorSync.stdout.on('data', (t) => {
    if (/Para pararlo|servidor de sincronizaci/i.test(String(t))) { clearTimeout(alarma); listo(); }
  });
  servidorSync.stderr.on('data', (t) => process.stderr.write(`[servidor] ${t}`));
});

/* ------------------------------ La app servida -------------------------- */

const web = createServer((peticion, respuesta) => {
  const pedido = decodeURIComponent(peticion.url.split('?')[0]);
  const destino = normalize(join(RAIZ, pedido === '/' ? 'index.html' : pedido));
  if (!destino.startsWith(RAIZ) || !existsSync(destino) || statSync(destino).isDirectory()) {
    respuesta.writeHead(404); respuesta.end('no está'); return;
  }
  respuesta.writeHead(200, { 'Content-Type': TIPOS[extname(destino)] || 'application/octet-stream' });
  respuesta.end(readFileSync(destino));
});
await new Promise((listo) => web.listen(PUERTO_WEB, listo));

/* --------------------------------- Los aparatos ------------------------- */

const navegador = await chromium.launch({ executablePath: ejecutable, args: ['--no-sandbox'] });
const fallos = [];

/** Un aparato: su propio contexto, o sea su propio almacén y su propia identidad. */
async function encender(nombre) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', serviceWorkers: 'block' });
  const pagina = await ctx.newPage();
  pagina.on('pageerror', (e) => fallos.push(`${nombre}: ${e.message}`));

  await pagina.goto(`http://127.0.0.1:${PUERTO_WEB}/index.html`, { waitUntil: 'domcontentloaded' });
  await pagina.waitForSelector('.demo-card', { timeout: 15000 });
  await pagina.click('.demo-card:has-text("Carlos Ruiz")');
  await pagina.click('#login-submit');
  await pagina.waitForSelector('#app:not([hidden])', { timeout: 15000 });

  await pagina.evaluate((cfg) => {
    Sync.guardarConfig({ destino: 'local', url: cfg.url, clave: cfg.clave, activo: true, cursores: {} });
  }, { url: `http://127.0.0.1:${PUERTO_SERVIDOR}`, clave: CLAVE });

  return { nombre, pagina, ctx };
}

/** Sincroniza y devuelve si el servidor contestó bien. */
const sincronizar = async (aparato) => {
  const r = await aparato.pagina.evaluate(() => Sync.ahora({ silencioso: true }));
  await aparato.pagina.waitForTimeout(250);
  return r;
};

const sala = await encender('sala');
const oficina = await encender('oficina');

paso('los dos aparatos entran en el mismo negocio', true);

const identidades = await Promise.all([
  sala.pagina.evaluate(() => Sync.config().cursores && Store.business.id),
  oficina.pagina.evaluate(() => Store.business.id),
]);
paso('y es el mismo negocio en los dos', identidades[0] === identidades[1], identidades.join(' · '));

/* ------------- 1. Un cambio normal viaja de un aparato al otro ---------- */

// La sala pone un plato nuevo en la carta.
const plato = await sala.pagina.evaluate(() => {
  const p = { id: S.uid('prd'), nombre: 'Pulpo del día', categoria: 'Pescados', precio: 21.5,
    coste: 8, stock: 10, min: 2, alergenos: ['moluscos'], tiempo: 'segundo', showInPos: true };
  Store.bucket().productos.push(p);
  Store.touch('productos', p);
  Store.guardarYa();
  return p;
});

const subida = await sincronizar(sala);
paso('la sala sube su cambio', subida?.ok !== false, JSON.stringify(subida?.motivo || 'ok'));

await sincronizar(oficina);
const enOficina = await oficina.pagina.evaluate((id) =>
  Store.bucket().productos.find((x) => x.id === id) || null, plato.id);

paso('el plato nuevo aparece en el otro aparato', Boolean(enOficina), enOficina?.nombre || 'no llegó');
paso('con sus datos completos, no a medias',
  enOficina?.precio === 21.5 && enOficina?.alergenos?.includes('moluscos'),
  `${enOficina?.precio} € · ${enOficina?.alergenos?.join(', ')}`);

/* ---------------- 2. EL DINERO: cobrar en la sala se ve en la oficina --- */
/*
   Esto es lo que estaba roto y nadie veía. `cobrarCuenta` no avisaba a la
   sincronización, así que el cobro se quedaba dentro de la tablet: en el otro
   aparato la mesa seguía ocupada y debiendo, y el siguiente camarero la
   volvía a cobrar. Cobrarle dos veces al cliente.
*/

const mesa = await sala.pagina.evaluate(() => {
  const m = Store.bucket().mesas.find((x) => x.estado === 'libre');
  const prd = Store.bucket().productos.find((x) => x.nombre === 'Croquetas caseras');
  const pedido = Store.abrirPedidoMesa
    ? null
    : Store.crearPedidoMesa?.(m.id, [{ productId: prd.id, cantidad: 2 }]);
  return { id: m.id, numero: m.numero, pedido: Boolean(pedido) };
});

// Se hace por la vía normal de la app: abrir cuenta con una comanda y cobrar.
const cobro = await sala.pagina.evaluate((mesaId) => {
  const datos = Store.bucket();
  const mesa = datos.mesas.find((m) => m.id === mesaId);
  const prd = datos.productos.find((x) => x.nombre === 'Croquetas caseras');

  // Comanda: abre cuenta en la mesa.
  const cuentaId = S.uid('cta');
  mesa.estado = 'ocupada';
  mesa.cuentaId = cuentaId;
  Store.touch('mesas', mesa);

  const pedido = {
    id: S.uid('ped'), mesaId, cuentaId, fecha: S.today(), hora: S.nowTime(),
    items: [{ productId: prd.id, nombre: prd.nombre, precio: prd.precio, cantidad: 2, pagadas: 0 }],
  };
  datos.pedidos.push(pedido);
  Store.touch('pedidos', pedido);
  Store.guardarYa();

  const antes = Store.cuentaMesa(mesaId);
  const resultado = Store.cobrarCuenta(mesaId, { importe: antes.pendiente, metodo: 'efectivo', propina: 0 });
  Store.guardarYa();
  return { pendienteAntes: antes.pendiente, cerrada: resultado?.cerrada, ventaId: resultado?.venta?.id };
}, mesa.id);

paso('la sala cobra la mesa entera', cobro.cerrada === true, `${cobro.pendienteAntes} € cobrados`);

await sincronizar(sala);
await sincronizar(oficina);

const vistoEnOficina = await oficina.pagina.evaluate((datos) => {
  const b = Store.bucket();
  const mesa = b.mesas.find((m) => m.id === datos.mesaId);
  return {
    estadoMesa: mesa?.estado,
    cuentaAbierta: Boolean(mesa?.cuentaId),
    pendiente: Store.cuentaMesa(datos.mesaId).pendiente,
    tieneLaVenta: b.ventas.some((v) => v.id === datos.ventaId),
  };
}, { mesaId: mesa.id, ventaId: cobro.ventaId });

paso('la venta llega a la oficina', vistoEnOficina.tieneLaVenta);
paso('y la mesa aparece libre allí también',
  vistoEnOficina.estadoMesa === 'libre' && !vistoEnOficina.cuentaAbierta,
  `estado ${vistoEnOficina.estadoMesa}`);
// El que de verdad importa: si esto falla, el segundo camarero cobra otra vez.
paso('sin quedar nada pendiente que se pudiera cobrar dos veces',
  vistoEnOficina.pendiente === 0, `${vistoEnOficina.pendiente} € pendientes`);

/* ------------------- 3. El stock se suma, no se pisa -------------------- */
/*
   Los dos aparatos descuentan del mismo producto sin verse, y luego
   sincronizan. Tienen que restarse LOS DOS descuentos. Es el caso que el
   libro de movimientos vino a arreglar y que con «gana el más reciente» daba
   un resultado mal.
*/

const prdId = await sala.pagina.evaluate(() =>
  Store.bucket().productos.find((x) => x.nombre === 'Filete de ternera').id);

const stockInicial = await sala.pagina.evaluate((id) =>
  Store.bucket().productos.find((x) => x.id === id).stock, prdId);

await sala.pagina.evaluate((id) => { Store.moverStock(id, -2, 'venta'); Store.guardarYa(); }, prdId);
await oficina.pagina.evaluate((id) => { Store.moverStock(id, -3, 'merma'); Store.guardarYa(); }, prdId);

// Suben los dos y luego bajan los dos, que es como pasa en la vida real.
await sincronizar(sala);
await sincronizar(oficina);
await sincronizar(sala);

const stockFinal = await Promise.all([
  sala.pagina.evaluate((id) => Store.bucket().productos.find((x) => x.id === id).stock, prdId),
  oficina.pagina.evaluate((id) => Store.bucket().productos.find((x) => x.id === id).stock, prdId),
]);

paso('los dos descuentos se suman, no se pisan',
  stockFinal[0] === stockInicial - 5,
  `${stockInicial} − 2 − 3 = ${stockFinal[0]}`);
paso('y los dos aparatos ven el mismo número', stockFinal[0] === stockFinal[1],
  `sala ${stockFinal[0]} · oficina ${stockFinal[1]}`);


/* ---------------------------- 4. Sin errores ---------------------------- */

paso('ninguno de los dos suelta errores', fallos.length === 0, fallos.slice(0, 2).join(' | '));

await navegador.close();
web.close();
servidorSync.kill();
rmSync(datos, { recursive: true, force: true });
fin();
