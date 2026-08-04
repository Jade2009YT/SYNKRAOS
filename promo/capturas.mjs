/* ==========================================================================
   Capturas de verdad de SynkraOS para la web.

   La portada de synkraos.es enseña una maqueta dibujada en HTML: citas de
   mentira, «Producto A», «Producto B». Eso valía cuando no había producto que
   enseñar. Ahora hay pantallas que se defienden solas —el plano de sala, la
   rentabilidad por plato, la previsión y el lector de albaranes— y seguir
   enseñando un dibujo es tirar el mejor argumento que hay.

   Este script abre la aplicación de verdad, con los datos de ejemplo, navega a
   cada pantalla y la fotografía. No se retoca nada: lo que sale en la web es
   exactamente lo que ve un cliente.

       node promo/capturas.mjs

   Las imágenes van a `sitio/assets/capturas/`.
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..');
const DESTINO = join(RAIZ, 'sitio', 'assets', 'capturas');

const CHROMIUM = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const ejecutable = existsSync(CHROMIUM) ? CHROMIUM : undefined;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gz': 'application/gzip',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

const servidor = createServer((peticion, respuesta) => {
  const pedida = decodeURIComponent(peticion.url.split('?')[0]);
  const ruta = join(RAIZ, pedida === '/' ? 'index.html' : pedida);
  if (!existsSync(ruta) || !statSync(ruta).isFile()) {
    respuesta.writeHead(404);
    return respuesta.end('no está');
  }
  respuesta.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream' });
  respuesta.end(readFileSync(ruta));
});

// `listen` no es inmediato: sin esperar, `address()` todavía es null.
await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));

const url = `http://127.0.0.1:${servidor.address().port}`;
mkdirSync(DESTINO, { recursive: true });

const navegador = await chromium.launch({ executablePath: ejecutable, args: ['--no-sandbox'] });

/*
   Tamaño de tablet apaisada, que es como se usa en mostrador y como conviene
   que se vea en la web. `deviceScaleFactor: 2` saca la imagen al doble de
   resolución: en una pantalla de portátil moderna, una captura a 1× se ve
   borrosa y parece que el producto está mal hecho.
*/
const contexto = await navegador.newContext({
  viewport: { width: 1280, height: 860 },
  deviceScaleFactor: 2,
});
const p = await contexto.newPage();

const errores = [];
p.on('pageerror', (e) => errores.push(e.message));

await p.goto(`${url}/index.html`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(400);
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForSelector('.demo-card', { timeout: 20000 });

// Se entra con el encargado del restaurante: es el perfil que ve todas las
// pantallas que interesan para la web.
await p.click('.demo-card:has-text("Carlos Ruiz")');
await p.click('#login-submit');
await p.waitForSelector('#app:not([hidden])', { timeout: 20000 });
await p.waitForTimeout(800);

/**
 * Va a una sección, incluidas las que viven en el menú desplegado.
 *
 * El botón «ver todo» ALTERNA, así que solo se pulsa si la sección no está ya
 * a la vista: pulsarlo a ciegas en cada salto lo abría y lo volvía a cerrar.
 */
async function ir(vista) {
  const selector = `.nav-item[data-view="${vista}"]`;
  if (!(await p.$(selector))) {
    await p.click('[data-action="ui:menu-todo"]').catch(() => {});
    await p.waitForTimeout(300);
  }
  await p.click(selector);
  await p.waitForTimeout(700);
}

async function fotografiar(nombre, titulo) {
  const archivo = join(DESTINO, `${nombre}.png`);
  await p.screenshot({ path: archivo });
  const kb = Math.round(statSync(archivo).size / 1024);
  console.log(`  ✓ ${nombre}.png · ${kb} KB · ${titulo}`);
}

console.log('\nCapturando SynkraOS…\n');

/* ------------------------------------------------- 1. El plano de la sala */
// Se abre una mesa para que no salga la sala vacía: una foto de un plano sin
// nadie sentado no cuenta nada.

await ir('mesas');
await p.waitForTimeout(500);
await fotografiar('sala', 'Plano de sala con las mesas donde están de verdad');

/* ---------------------------------------------------- 2. La rentabilidad */

await ir('rentabilidad');
await fotografiar('rentabilidad', 'Con qué gana dinero el negocio, plato a plato');

/* ------------------------------------------------------- 3. La previsión */

await ir('prevision');
await fotografiar('prevision', 'Qué se va a acabar y cuánto se va a hacer de caja');

/* --------------------------------------------------- 4. El lector de albaranes */
// Se fotografía con un albarán ya leído, no la pantalla vacía: lo que hay que
// enseñar es el resultado, no el botón de hacer la foto.

await ir('albaran');
await p.evaluate(async () => {
  const r = await Albaran.procesar('/pruebas/muestras/albaran-foto.png');
  Views.ui.albaran.resultado = { ...r, lineas: Albaran.casar(r.lineas, Store.bucket().productos) };
  Views.ui.albaran.estado = 'revisando';
  Views.ui.albaran.marcadas = new Set(Views.ui.albaran.resultado.lineas.map((l, i) => (l.productoId ? i : null)).filter((x) => x !== null));
});
await p.click('.nav-item[data-view="albaran"]');
await p.waitForTimeout(600);
await fotografiar('albaran', 'Un albarán leído de una foto, con los costes listos');

/* -------------------------------------------------------- 5. El inicio */

await ir('inicio');
await fotografiar('inicio', 'La pantalla con la que se abre el día');

/* ------------------------------------------------- 6. Vertical, para el móvil */

const movil = await contexto.newPage();
await movil.setViewportSize({ width: 430, height: 900 });
await movil.goto(`${url}/index.html`, { waitUntil: 'domcontentloaded' });
await movil.waitForTimeout(600);
await movil.waitForSelector('#app:not([hidden])', { timeout: 20000 }).catch(() => {});
await movil.waitForTimeout(600);
await movil.screenshot({ path: join(DESTINO, 'movil.png') });
console.log('  ✓ movil.png · la misma aplicación en un teléfono');

if (errores.length) {
  console.log(`\n⚠ ${errores.length} errores de JavaScript durante la captura:`);
  for (const e of errores.slice(0, 5)) console.log(`   ${e}`);
}

await navegador.close();
servidor.close();
console.log(`\nListo. Están en sitio/assets/capturas/\n`);
