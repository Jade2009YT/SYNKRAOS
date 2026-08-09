/* ==========================================================================
   El andamio de las pruebas.

   Antes cada prueba se traía sus cuarenta líneas de servidor estático, arranque
   del navegador y captura de errores. Copiar eso cada vez tiene dos costes: se
   escriben menos pruebas de las que se deberían, y cuando algo del arranque
   cambia hay que tocar veinte archivos. Aquí está una sola vez.

   Una prueba nueva son cinco líneas:

       import { abrir, cerrar, paso, fin } from './ayuda.mjs';
       const p = await abrir('Carlos Ruiz');
       paso('la caja suma bien', await p.evaluate(() => ...));
       await cerrar();
       fin();
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));

/* Dónde está Chromium. En este contenedor viene preinstalado; en CI lo pone
   `playwright install`, que lo deja donde Playwright lo busca solo. */
const CHROMIUM = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
export const ejecutable = existsSync(CHROMIUM) ? CHROMIUM : undefined;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

/**
 * Un puerto que ahora mismo está libre.
 *
 * Las pruebas que levantan el servidor de sincronización de verdad no pueden
 * usar un número fijo. Si una se corta a la mitad —al depurar, o porque falló
 * una comprobación antes de llegar al `kill`— el servidor se queda vivo con el
 * puerto cogido, y la SIGUIENTE ejecución falla con `EADDRINUSE` por algo que
 * no tiene nada que ver con lo que estaba probando. Pasó exactamente eso, y
 * cuesta un rato entender que la prueba roja no era la rota.
 *
 * Se abre en el puerto 0 (que elige el sistema), se mira cuál tocó y se
 * suelta. Queda una rendija entre soltarlo y usarlo, pero la reparte el
 * sistema empezando por los que no se han usado hace poco, así que en la
 * práctica no choca.
 */
export function puertoLibre() {
  return new Promise((listo) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => listo(port));
    });
  });
}

/* ------------------------------------------------------------- ESTADO --- */

let servidor = null;
let navegador = null;
let contexto = null;
export const errores = [];
let fallos = 0;
let total = 0;

/* ------------------------------------------------------------ SERVIDOR -- */

/**
 * Sirve el proyecto en un puerto libre.
 *
 * Puerto 0 y que el sistema elija: con un puerto fijo, dos pruebas lanzadas a
 * la vez chocan, y en CI eso sale como un fallo intermitente imposible de
 * reproducir en local.
 */
async function levantar() {
  servidor = createServer((peticion, respuesta) => {
    const pedido = decodeURIComponent(peticion.url.split('?')[0]);
    const destino = normalize(join(RAIZ, pedido === '/' ? 'index.html' : pedido));

    // Nadie sirve nada de fuera del proyecto, ni siquiera en una prueba.
    if (!destino.startsWith(RAIZ) || !existsSync(destino) || statSync(destino).isDirectory()) {
      respuesta.writeHead(404);
      respuesta.end('no está');
      return;
    }
    respuesta.writeHead(200, { 'Content-Type': TIPOS[extname(destino)] || 'application/octet-stream' });
    respuesta.end(readFileSync(destino));
  });

  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  return `http://127.0.0.1:${servidor.address().port}`;
}

/* ----------------------------------------------------------- NAVEGADOR -- */

/**
 * Abre la aplicación y entra con una de las cuentas de demostración.
 *
 * `quien` es el nombre que sale en la tarjeta («Carlos Ruiz»). Sin nombre se
 * queda en la pantalla de acceso, que es lo que necesitan las pruebas de
 * bloqueo y de licencias.
 */
export async function abrir(quien = null, opciones = {}) {
  const url = await levantar();
  navegador = await chromium.launch({ executablePath: ejecutable, args: ['--no-sandbox'] });
  contexto = await navegador.newContext({
    viewport: opciones.viewport || { width: 1360, height: 950 },
    locale: 'es-ES',
    // El service worker serviría copias en caché de versiones anteriores y
    // haría que una prueba pasara sobre código que ya no existe.
    serviceWorkers: 'block',
  });

  const pagina = await contexto.newPage();
  pagina.on('pageerror', (e) => errores.push('PAGEERROR: ' + e.message));
  pagina.on('console', (m) => { if (m.type() === 'error') errores.push('CONSOLE: ' + m.text()); });

  // Normalmente se abre la app de pruebas, pero `archivo` permite apuntar a
  // otra copia —la de producción, por ejemplo—, que no trae datos de ejemplo
  // ni tarjetas de acceso rápido. Por eso lo de esperarlas es condicional: en
  // esa copia no aparecen nunca y la espera agotaría el tiempo.
  const destino = opciones.archivo || 'index.html';
  await pagina.goto(`${url}/${destino}`, { waitUntil: 'domcontentloaded' });
  await pagina.waitForTimeout(400);
  await pagina.evaluate(() => localStorage.clear());
  await pagina.reload({ waitUntil: 'domcontentloaded' });

  if (opciones.archivo) {
    await pagina.waitForSelector('#login-email', { timeout: 15000 });
  } else {
    await pagina.waitForSelector('.demo-card', { timeout: 15000 });
  }

  if (quien) {
    await pagina.click(`.demo-card:has-text("${quien}")`);
    await pagina.click('#login-submit');
    await pagina.waitForSelector('#app:not([hidden])', { timeout: 15000 });
    await pagina.waitForTimeout(500);
  }

  pagina.baseUrl = url;
  return pagina;
}

/** Cambia de sección por el menú lateral. */
export async function ir(pagina, vista) {
  await pagina.click(`.nav-item[data-view="${vista}"]`);
  await pagina.waitForTimeout(300);
}

export async function cerrar() {
  if (navegador) await navegador.close();
  if (servidor) servidor.close();
  navegador = null;
  servidor = null;
}

/* ------------------------------------------------------------ APUNTES --- */

/**
 * Anota una comprobación.
 *
 * `detalle` no es decoración: cuando algo falla en CI, es lo único que se ve.
 * Un «FALLO la caja cuadra» sin el número no dice dónde mirar.
 */
export function paso(descripcion, correcto, detalle = '') {
  total += 1;
  if (!correcto) fallos += 1;
  console.log(`${correcto ? '  ok  ' : ' FALLO'} ${descripcion}${detalle ? ' · ' + detalle : ''}`);
}

/** Da por buena la prueba solo si además no hubo errores de JavaScript. */
export function sinErrores(descripcion = 'sin errores de JavaScript') {
  paso(descripcion, errores.length === 0, errores.slice(0, 3).join(' | '));
}

export function fin() {
  console.log(fallos ? `\n${fallos} de ${total} comprobaciones han fallado` : `\n${total} comprobaciones, todo bien`);
  process.exit(fallos ? 1 : 0);
}

/* Una excepción sin capturar tiene que tumbar la prueba, no dejarla colgada
   hasta que el runner la mate: en CI eso son seis minutos de espera para
   acabar sabiendo lo mismo. */
process.on('unhandledRejection', async (motivo) => {
  console.log(` FALLO excepción sin capturar · ${motivo?.message || motivo}`);
  await cerrar().catch(() => {});
  process.exit(1);
});
