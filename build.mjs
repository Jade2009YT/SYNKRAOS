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

import { readFileSync, writeFileSync, mkdirSync, statSync } from 'fs';

const ORDEN_SCRIPTS = [
  'js/core.js',
  'js/license.js',
  'js/store.js',
  'js/auth.js',
  'js/views.js',
  'js/reports.js',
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

let html = readFileSync('index.html', 'utf8');

// Fuera lo que no tiene sentido en un archivo suelto.
html = html
  .replace(/\n\s*<link rel="manifest"[^>]*>/, '')
  .replace(/\n\s*<link rel="icon"[^>]*>/, '')
  .replace(/\n\s*<link rel="apple-touch-icon"[^>]*>/, '')
  .replace(/\n\s*<link rel="stylesheet"[^>]*>/, () => `\n  <style>\n${css}\n  </style>`);

// Todas las etiquetas <script src> se sustituyen por el código ya unido.
html = html.replace(/\n\s*<script src="js\/[^"]+"><\/script>/g, '');
html = html.replace('</body>', () => `  <script>\n${js}\n  </script>\n</body>`);

// En un archivo local no hay service worker que registrar.
html = html.replace(
  "if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;",
  "if (!('serviceWorker' in navigator) || location.protocol === 'file:' || !document.querySelector('link[rel=\"manifest\"]')) return;"
);

const aviso = `<!--
  SynkraOS · versión de un solo archivo, generada con build.mjs
  Todo va dentro: estilos, tipografías y código. Funciona sin conexión.
  Para la versión instalable como app (PWA), usa el proyecto completo.
-->
`;
html = html.replace('<!DOCTYPE html>', () => `<!DOCTYPE html>\n${aviso}`);

mkdirSync('dist', { recursive: true });
writeFileSync('dist/synkraos.html', html);

/* ------------------------------------------------------- VARIANTE WEB --- */

/**
 * Segunda salida sin `<!DOCTYPE>`, `<html>`, `<head>` ni `<body>`: solo el
 * contenido. Hace falta para publicadores que envuelven el archivo en su
 * propio esqueleto; si se les entrega un documento completo, queda anidado.
 */
const estilos = html.match(/<style>[\s\S]*?<\/style>/)[0];
const cuerpo = html.replace(/^[\s\S]*?<body>\n?/, '').replace(/<\/body>[\s\S]*$/, '');
const soloContenido = `${estilos}\n${cuerpo}`;

writeFileSync('dist/embed.html', soloContenido);

console.log(`\n✓ dist/synkraos.html · ${kb(html)}   (documento completo, doble clic)`);
console.log(`✓ dist/embed.html    · ${kb(soloContenido)}   (solo contenido, para incrustar)`);
