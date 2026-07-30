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

const ORDEN_SCRIPTS = [
  'js/core.js',
  'js/license.js',
  'js/store.js',
  'js/auth.js',
  'js/views.js',
  'js/reports.js',
  'js/seguridad.js',
  'js/geo.js',
  'js/sync.js',
  'js/app.js',
];

const FUENTES = [
  'syne-latin.woff2',
  'syne-latin-ext.woff2',
  'dmsans-latin.woff2',
  'dmsans-latin-ext.woff2',
];

const kb = (texto) => `${Math.round(Buffer.byteLength(texto) / 1024)} KB`;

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

const js = ORDEN_SCRIPTS.map((archivo) => {
  const codigo = readFileSync(archivo, 'utf8');
  console.log(`  ${archivo.padEnd(18)} ${kb(codigo).padStart(7)}`);
  return `/* ===== ${archivo} ===== */\n${codigo}`;
}).join('\n\n');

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

// El marcado del cuerpo, sin las etiquetas <script src> del proyecto.
const marcado = plantilla
  .match(/<body>([\s\S]*?)<\/body>/)[1]
  .replace(/\n\s*<script src="js\/[^"]+"><\/script>/g, '')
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
writeFileSync('dist/synkraos.html', completo);
writeFileSync('dist/embed.html', soloContenido);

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
mkdirSync('www', { recursive: true });
for (const archivo of ['index.html', 'manifest.json', 'sw.js']) {
  copyFileSync(archivo, `www/${archivo}`);
}
for (const carpeta of ['css', 'js', 'assets']) {
  cpSync(carpeta, `www/${carpeta}`, { recursive: true });
}
console.log('www/ preparado para empaquetar como aplicación');

console.log('');
const comunes = {
  'el arranque': /DOMContentLoaded/,
  'los 8 módulos': /js\/sync\.js ===/,
  'las tipografías': /data:font\/woff2/,
  'el cierre del código': /\}\)\(\);\s*<\/script>/,
};
const ok1 = revisar('dist/synkraos.html', completo, { ...comunes, 'el doctype': /^<!DOCTYPE html>/ });
const ok2 = revisar('dist/embed.html', soloContenido, comunes);

if (!ok1 || !ok2) {
  console.error('\nEl empaquetado no ha salido íntegro.');
  process.exit(1);
}
console.log(`\n${(statSync('dist/synkraos.html').size / 1024 / 1024).toFixed(2)} MB · listo`);
