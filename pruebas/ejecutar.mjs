/* ==========================================================================
   Corre todas las pruebas de esta carpeta, una detrás de otra, y para en la
   primera que falle.

   En serie y no en paralelo a propósito: cada prueba levanta su propio
   navegador y su propio servidor, y en el runner de dos núcleos de CI,
   lanzarlas todas a la vez las hace más lentas y más inestables que
   ejecutarlas en fila. `ayuda.mjs` no es una prueba en sí — es el andamio que
   usan las demás — así que se excluye por nombre.

   Uso:
     node pruebas/ejecutar.mjs           todas
     node pruebas/ejecutar.mjs restaurante   solo las que casan con ese trozo
   ========================================================================== */

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const CARPETA = dirname(fileURLToPath(import.meta.url));
const filtro = process.argv[2] || '';

const archivos = readdirSync(CARPETA)
  .filter((f) => f.endsWith('.mjs') && f !== 'ayuda.mjs' && f !== 'ejecutar.mjs')
  .filter((f) => f.includes(filtro))
  .sort();

if (!archivos.length) {
  console.log(filtro ? `Ninguna prueba coincide con «${filtro}».` : 'No hay pruebas en esta carpeta.');
  process.exit(filtro ? 1 : 0);
}

console.log(`▸ ${archivos.length} archivo${archivos.length === 1 ? '' : 's'} de prueba\n`);

const ejecutarUno = (archivo) =>
  new Promise((resuelve) => {
    console.log(`\n━━━ ${archivo} ━━━`);
    const hijo = spawn(process.execPath, [join(CARPETA, archivo)], { stdio: 'inherit' });
    hijo.on('exit', (codigo) => resuelve(codigo === 0));
  });

let todoBien = true;
const resultados = [];

for (const archivo of archivos) {
  const ok = await ejecutarUno(archivo);
  resultados.push({ archivo, ok });
  if (!ok) todoBien = false;
}

console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Resumen:');
for (const { archivo, ok } of resultados) console.log(`  ${ok ? '✓' : '✗'} ${archivo}`);
console.log(todoBien ? '\nTodo en verde.' : '\nHay pruebas en rojo — mira el detalle arriba.');

process.exit(todoBien ? 0 : 1);
