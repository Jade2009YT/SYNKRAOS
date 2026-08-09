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
import { RAIZ, ejecutable, paso, fin, puertoLibre } from './ayuda.mjs';

const CLAVE = 'clave-de-prueba-del-local';
/* Puertos que el sistema da por libres, no números fijos: ver `puertoLibre`
   en ayuda.mjs. Con números fijos, una prueba cortada a medias dejaba el
   servidor vivo y tumbaba la siguiente ejecución por `EADDRINUSE`. */
const PUERTO_SERVIDOR = await puertoLibre();
const PUERTO_WEB = await puertoLibre();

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
   Aquí se toca la aplicación como la toca un camarero: pulsando los botones.

   La versión anterior de esta prueba montaba la comanda llamando a
   `Store.touch` a mano, y eso la volvía inútil justo donde más falta hacía:
   avisar a la sincronización es EXACTAMENTE lo que los botones no hacían.
   La prueba pasaba en verde sobre un flujo roto, porque hacía por su cuenta
   el paso que faltaba.

   Regla que sale de aquí: una prueba de sincronización tiene que entrar por
   la misma puerta que la persona. Si se salta el manejador, no prueba el
   manejador.
*/

await sala.pagina.click('.nav-item[data-view="mesas"]');
await sala.pagina.waitForTimeout(400);

const libre = await sala.pagina.evaluate(() =>
  Store.bucket().mesas.find((m) => m.estado === 'libre')?.id || null);

await sala.pagina.click(`.plano__mesa[data-id="${libre}"], .table[data-id="${libre}"]`);
await sala.pagina.waitForTimeout(300);
await sala.pagina.click(`[data-action="mesas:order"][data-id="${libre}"]`);
await sala.pagina.waitForSelector('.modal');

const croquetas = await sala.pagina.evaluate(() =>
  Store.bucket().productos.find((x) => x.nombre === 'Croquetas caseras').id);
await sala.pagina.fill(`#f_p_${croquetas}`, '2');
await sala.pagina.click('.modal button[type="submit"]');
await sala.pagina.waitForTimeout(600);

// La comanda tiene que viajar ANTES de cobrarla: mientras la mesa está
// ocupada, el resto de aparatos tienen que verla ocupada. Si no, otro
// camarero sienta a alguien encima.
await sincronizar(sala);
await sincronizar(oficina);

const mesaEnOficina = await oficina.pagina.evaluate((id) => {
  const m = Store.bucket().mesas.find((x) => x.id === id);
  const cuenta = Store.cuentaMesa(id);
  return { estado: m?.estado, pendiente: cuenta.pendiente, lineas: cuenta.lineas.length };
}, libre);

paso('la comanda llega a la oficina antes de cobrarse',
  mesaEnOficina.lineas > 0, `${mesaEnOficina.lineas} líneas`);
paso('y allí la mesa se ve ocupada, no libre',
  mesaEnOficina.estado === 'ocupada', `estado ${mesaEnOficina.estado}`);
paso('con su deuda al día', mesaEnOficina.pendiente === 19, `${mesaEnOficina.pendiente} €`);

// Ahora se cobra, también por el botón.
await sala.pagina.click(`[data-action="mesas:cobrar"][data-id="${libre}"]`);
await sala.pagina.waitForSelector('.modal');
await sala.pagina.selectOption('#f_metodo', 'tarjeta');
await sala.pagina.click('.modal button[type="submit"]');
await sala.pagina.waitForTimeout(700);

await sincronizar(sala);
await sincronizar(oficina);

const trasCobrar = await oficina.pagina.evaluate((id) => {
  const b = Store.bucket();
  const m = b.mesas.find((x) => x.id === id);
  return {
    estado: m?.estado,
    pendiente: Store.cuentaMesa(id).pendiente,
    ventasDeLaMesa: b.ventas.filter((v) => v.mesaId === id).length,
  };
}, libre);

paso('el cobro llega a la oficina', trasCobrar.ventasDeLaMesa === 1,
  `${trasCobrar.ventasDeLaMesa} ventas`);
paso('y la mesa queda libre allí también', trasCobrar.estado === 'libre', `estado ${trasCobrar.estado}`);
paso('sin nada pendiente que otro pudiera cobrar dos veces',
  trasCobrar.pendiente === 0, `${trasCobrar.pendiente} €`);

/* --------------- 2b. Una venta del TPV también tiene que viajar --------- */

await sala.pagina.click('.nav-item[data-view="pos"]');
await sala.pagina.waitForTimeout(400);

const ventasAntes = await oficina.pagina.evaluate(() => Store.bucket().ventas.length);

await sala.pagina.click('.pos-product');
await sala.pagina.click('[data-action="pos:pay"][data-method="efectivo"]');
await sala.pagina.waitForSelector('.modal');
await sala.pagina.fill('#f_entregado', '500');
await sala.pagina.click('.modal button[type="submit"]');
await sala.pagina.waitForTimeout(700);

await sincronizar(sala);
await sincronizar(oficina);

const ventasDespues = await oficina.pagina.evaluate(() => Store.bucket().ventas.length);
paso('una venta del TPV llega a la oficina', ventasDespues === ventasAntes + 1,
  `${ventasAntes} → ${ventasDespues}`);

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


/* -------- 3b. Órdenes a distancia: bloquear y cerrar sesión ------------- */
/*
   El caso real: una tablet se queda en un taxi. Desde la oficina se bloquea, y
   la tablet obedece en cuanto tiene línea — sin ir hasta ella y sin ningún
   canal nuevo, porque la orden viaja dentro de su propia ficha.

   Aquí se comprueba lo que de verdad importa: que la orden la cumpla el
   aparato AL QUE VA DIRIGIDA y no el que la da.
*/

const idSala = await sala.pagina.evaluate(() => Geo.idDispositivo());
const idOficina = await oficina.pagina.evaluate(() => Geo.idDispositivo());
paso('cada aparato tiene su propia identidad', idSala && idOficina && idSala !== idOficina);

// Los dos se dan de alta y se conocen.
await sala.pagina.evaluate(() => { Geo.registrarme(); Store.guardarYa(); });
await oficina.pagina.evaluate(() => { Geo.registrarme(); Store.guardarYa(); });
await sincronizar(sala);
await sincronizar(oficina);
await sincronizar(sala);

const losVe = await oficina.pagina.evaluate(() => Geo.dispositivos().length);
paso('la oficina ve los dos aparatos del negocio', losVe >= 2, `${losVe} aparatos`);

// La oficina bloquea la tablet de sala.
await oficina.pagina.evaluate((id) => Geo.ordenar(id, 'bloquear'), idSala);
await sincronizar(oficina);

// La sala aún no lo sabe: no ha sincronizado.
const antesDeEnterarse = await sala.pagina.evaluate(() => Geo.estoyBloqueado());
paso('antes de sincronizar, la sala sigue trabajando', antesDeEnterarse === false);

await sincronizar(sala);
await sala.pagina.waitForTimeout(600);

const bloqueada = await sala.pagina.evaluate(() => ({
  loSabe: Geo.estoyBloqueado(),
  tapada: Boolean(document.querySelector('#pantalla-bloqueado')),
}));
paso('al sincronizar, la sala se entera y se bloquea', bloqueada.loSabe);
paso('y tapa la aplicación entera', bloqueada.tapada);

// El acuse tiene que volver a la oficina: sin él no se sabe si llegó.
await sincronizar(sala);
await sincronizar(oficina);
const acuse = await oficina.pagina.evaluate((id) =>
  Boolean(Geo.dispositivos().find((d) => d.id === id)?.ordenCumplidaAt), idSala);
paso('y la oficina se entera de que la orden llegó', acuse);

// Y la que la dio NO se bloquea a sí misma.
const oficinaLibre = await oficina.pagina.evaluate(() => Geo.estoyBloqueado());
paso('quien da la orden no se bloquea a sí mismo', oficinaLibre === false);

// Desbloquear la devuelve sola, sin tocar la tablet.
await oficina.pagina.evaluate((id) => Geo.ordenar(id, null), idSala);
await sincronizar(oficina);
await sincronizar(sala);
await sala.pagina.waitForTimeout(6000); // la pantalla se vigila cada 5 s

const desbloqueada = await sala.pagina.evaluate(() => ({
  loSabe: Geo.estoyBloqueado(),
  tapada: Boolean(document.querySelector('#pantalla-bloqueado')),
}));
paso('desbloquear la devuelve sin tocarla', desbloqueada.loSabe === false && desbloqueada.tapada === false);

/* ---------------------------- 4. Sin errores ---------------------------- */

paso('ninguno de los dos suelta errores', fallos.length === 0, fallos.slice(0, 2).join(' | '));

await navegador.close();
web.close();
servidorSync.kill();
rmSync(datos, { recursive: true, force: true });
fin();
