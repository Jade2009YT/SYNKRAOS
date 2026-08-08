/* ==========================================================================
   SynkraOS · build.mjs
   Empaqueta toda la aplicación en un único archivo HTML autocontenido.

   Para qué sirve:
   - Enseñar la app sin montar un servidor (se abre con doble clic).
   - Publicarla en cualquier sitio que solo admita un archivo.
   - Llevarla en un USB a una demostración sin depender de la red.

   Las tipografías se incrustan en base64 y el service worker se desactiva,
   porque en un archivo suelto no hay nada que cachear.

   Uso:  node build.mjs  →  dist/synkraos.html
   ========================================================================== */

import { readFileSync, writeFileSync, mkdirSync, statSync, copyFileSync, cpSync } from 'fs';

/**
 * Los módulos y su orden, sacados de index.html.
 *
 * Antes esta lista estaba escrita a mano aquí, y eso convertía «añadir un
 * módulo» en tres sitios que actualizar: el HTML, el service worker y esta
 * constante. Olvidarse de esta última no rompía nada visible — el empaquetado
 * pasaba en verde y el módulo simplemente no iba dentro.
 *
 * index.html es lo que el navegador ejecuta de verdad, así que es la única
 * lista que no puede mentir.
 */
// No solo `js/`: `assets/qr/qrcode.js` es una librería vendorizada, no un
// módulo propio, y también tiene que acabar dentro del único <script> del
// archivo suelto. Cualquier script local que index.html cargue por `src`
// entra en el empaquetado; lo único que queda fuera son etiquetas sin `src`
// (como la que marca que hay JavaScript, ver más abajo).
const ORDEN_SCRIPTS = [...readFileSync('index.html', 'utf8').matchAll(/<script src="([^"]+\.js)"><\/script>/g)]
  .map((coincidencia) => coincidencia[1]);

if (!ORDEN_SCRIPTS.length) {
  console.error('\n✗ No se ha encontrado ninguna etiqueta de script en index.html.\n');
  process.exit(1);
}


const FUENTES = [
  'syne-latin.woff2',
  'syne-latin-ext.woff2',
  'dmsans-latin.woff2',
  'dmsans-latin-ext.woff2',
];

const kb = (texto) => `${Math.round(Buffer.byteLength(texto) / 1024)} KB`;

/*
   El service worker tiene que precargar TODOS los módulos.

   Se olvidó una vez —faltaban cuatro— y el síntoma es de los malos: la app
   funciona perfecta en el taller, se instala en la tablet del cliente, y el
   día que se queda sin cobertura no arranca. Aquí se compara la lista del
   service worker con lo que se empaqueta de verdad, y si falta alguno el
   empaquetado se para en vez de entregar algo roto.
*/
function revisarServiceWorker() {
  const sw = readFileSync('sw.js', 'utf8');
  const faltan = ORDEN_SCRIPTS.filter((archivo) => !sw.includes(`./${archivo}`));
  if (faltan.length) {
    console.error(`\n✗ sw.js no precarga: ${faltan.join(', ')}`);
    console.error('  Añádelos a SHELL o la app no arrancará sin conexión.\n');
    process.exit(1);
  }
  console.log(`✓ sw.js precarga los ${ORDEN_SCRIPTS.length} módulos`);
}
revisarServiceWorker();

// La versión sale de package.json: un solo sitio del que acordarse.
const VERSION_APP = JSON.parse(readFileSync('package.json', 'utf8')).version;

/* --------------------------------------------------------------- CSS --- */

let css = readFileSync('css/style.css', 'utf8');

// Ojo: los reemplazos usan SIEMPRE función, no cadena. En el texto de
// reemplazo de String.replace, `$$` significa un `$` literal, `$&` el trozo
// encontrado, etc. Al inyectar código con cadenas, cada `$$` del proyecto se
// convertía en `$` y el archivo generado dejaba de funcionar.
for (const fuente of FUENTES) {
  const base64 = readFileSync(`assets/fonts/${fuente}`).toString('base64');
  css = css.replaceAll(`url('../assets/fonts/${fuente}')`, () => `url(data:font/woff2;base64,${base64})`);
}
console.log(`Tipografías incrustadas: ${FUENTES.length} · hoja de estilos ${kb(css)}`);

/* ---------------------------------------------------------------- JS --- */

// `node build.mjs --produccion` empaqueta la versión de lanzamiento: arranca
// limpia, sin el colegio de ejemplo ni las 14 cuentas de demostración.
const PRODUCCION = process.argv.includes('--produccion');

const js = ORDEN_SCRIPTS.map((archivo) => {
  let codigo = readFileSync(archivo, 'utf8');
  if (archivo === 'js/config.js') {
    codigo = codigo.replace(/version: '[^']*'/, `version: '${VERSION_APP}'`);
    if (PRODUCCION) codigo = codigo.replace(/modo: 'demo'/, "modo: 'produccion'");
  }
  console.log(`  ${archivo.padEnd(18)} ${kb(codigo).padStart(7)}`);
  return `/* ===== ${archivo} ===== */\n${codigo}`;
}).join('\n\n');
console.log(`  Modo: ${PRODUCCION ? 'PRODUCCIÓN (limpio)' : 'demo (con datos de ejemplo)'} · versión ${VERSION_APP}`);

/* -------------------------------------------------------------- HTML --- */

/**
 * Las dos salidas se COMPONEN a partir de las piezas; nunca se recorta el
 * resultado ya montado.
 *
 * Recortar era una trampa: `reports.js` genera documentos para imprimir y
 * lleva la cadena `</body>` dentro de una plantilla. Al buscar `</body>` en
 * el HTML final, el corte caía dentro del JavaScript y se perdía media
 * aplicación con el `<script>` sin cerrar.
 */
const plantilla = readFileSync('index.html', 'utf8');

const cabecera = plantilla
  .match(/<head>([\s\S]*?)<\/head>/)[1]
  // En un archivo suelto no hay manifiesto ni iconos que enlazar.
  .replace(/\n\s*<link rel="(manifest|icon|apple-touch-icon)"[^>]*>/g, '')
  .replace(/\n\s*<link rel="stylesheet"[^>]*>/, '');

// El marcado del cuerpo, sin las etiquetas <script src> del proyecto —
// mismo criterio que `ORDEN_SCRIPTS` arriba: cualquier script local por src.
const marcado = plantilla
  .match(/<body>([\s\S]*?)<\/body>/)[1]
  .replace(/\n\s*<script src="[^"]+\.js"><\/script>/g, '')
  .trimEnd();

const estilos = `<style>\n${css}\n</style>`;
// Sin manifiesto no hay service worker que registrar: la comprobación que ya
// existe en app.js lo detecta sola, así que aquí no hace falta tocar nada.
const codigo = `<script>\n${js}\n</script>`;

const aviso = `<!--
  SynkraOS · versión de un solo archivo, generada con build.mjs
  Todo va dentro: estilos, tipografías y código. Funciona sin conexión.
  Para la versión instalable como app (PWA), usa el proyecto completo.
-->`;

const completo = [
  '<!DOCTYPE html>',
  aviso,
  '<html lang="es" data-theme="dark">',
  '<head>',
  cabecera.trim(),
  estilos,
  '</head>',
  '<body>',
  marcado,
  codigo,
  '</body>',
  '</html>',
  '',
].join('\n');

// Variante sin esqueleto, para publicadores que aportan el suyo.
const soloContenido = [estilos, marcado, codigo, ''].join('\n');

mkdirSync('dist', { recursive: true });
// La demo y la de producción conviven: la de pruebas mantiene el nombre de
// siempre; la de lanzamiento lleva su sufijo para no pisarla.
const sufijo = PRODUCCION ? '-produccion' : '';
writeFileSync(`dist/synkraos${sufijo}.html`, completo);
// La variante sin esqueleto se genera en los dos modos. La de producción hace
// falta para poder enseñar la copia limpia dentro de una página que ya aporta
// su propio <html>, que es como se revisa antes de entregarla.
writeFileSync(`dist/embed${sufijo}.html`, soloContenido);

/* ------------------------------------------------- COMPROBACIONES ------ */

const revisar = (nombre, texto, esperados) => {
  const fallos = [];
  if ((texto.match(/<script>/g) || []).length !== (texto.match(/<\/script>/g) || []).length) {
    fallos.push('etiquetas <script> descompensadas');
  }
  for (const [que, patron] of Object.entries(esperados)) {
    if (!patron.test(texto)) fallos.push(`falta ${que}`);
  }
  console.log(`${fallos.length ? '✗' : '✓'} ${nombre.padEnd(20)} ${kb(texto).padStart(7)}${fallos.length ? '  → ' + fallos.join(', ') : ''}`);
  return fallos.length === 0;
};

/* ------------------------------------------------- APP INSTALABLE --- */

/**
 * `www/` es lo que se empaqueta dentro del .apk y del .exe. Es una copia de
 * la aplicación tal cual: dentro del móvil ya no hay red de la que tirar, así
 * que todo tiene que ir incluido.
 */
/*
   Cada modo tiene su carpeta. Antes las dos escribían en `www/`, así que el
   contenido dependía de cuál había sido el último comando: empaquetabas un
   .apk creyendo que era la versión de lanzamiento y salía la demo con el
   colegio de ejemplo y las catorce cuentas. Es el tipo de error que no se ve
   hasta que el cliente abre la tablet.
*/
const destinoWww = PRODUCCION ? 'www-produccion' : 'www';
mkdirSync(destinoWww, { recursive: true });
for (const archivo of ['index.html', 'manifest.json', 'sw.js']) {
  copyFileSync(archivo, `${destinoWww}/${archivo}`);
}
for (const carpeta of ['css', 'js', 'assets']) {
  cpSync(carpeta, `${destinoWww}/${carpeta}`, { recursive: true });
}
{
  let cfg = readFileSync(`${destinoWww}/js/config.js`, 'utf8').replace(/version: '[^']*'/, `version: '${VERSION_APP}'`);
  if (PRODUCCION) cfg = cfg.replace(/modo: 'demo'/, "modo: 'produccion'");
  writeFileSync(`${destinoWww}/js/config.js`, cfg);
}
console.log(`${destinoWww}/ preparado para empaquetar como aplicación (${PRODUCCION ? 'producción' : 'demo'})`);

console.log('');
const comunes = {
  'el arranque': /DOMContentLoaded/,
  'todos los módulos': /js\/app\.js ===/,
  'las tipografías': /data:font\/woff2/,
  'el cierre del código': /\}\)\(\);\s*<\/script>/,
};
const ok1 = revisar(`dist/synkraos${sufijo}.html`, completo, { ...comunes, 'el doctype': /^<!DOCTYPE html>/ });
const ok2 = revisar(`dist/embed${sufijo}.html`, soloContenido, comunes);

if (!ok1 || !ok2) {
  console.error('\nEl empaquetado no ha salido íntegro.');
  process.exit(1);
}
console.log(`\n${(statSync(`dist/synkraos${sufijo}.html`).size / 1024 / 1024).toFixed(2)} MB · listo`);
