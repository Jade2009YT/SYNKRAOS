/* ==========================================================================
   Lanza todas las pruebas y resume.

       npm test              todas
       npm test restaurante  solo las que llevan «restaurante» en el nombre

   Cada prueba corre en su propio proceso a propósito: una que se cuelgue o se
   deje el navegador abierto no puede arrastrar a las demás, y el código de
   salida de cada una es suyo.
   ========================================================================== */

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const AQUI = dirname(fileURLToPath(import.meta.url));
const filtro = process.argv[2] || '';

const suites = readdirSync(AQUI)
  .filter((f) => f.endsWith('.mjs') && !['ayuda.mjs', 'ejecutar.mjs'].includes(f))
  .filter((f) => !filtro || f.includes(filtro))
  .sort();

if (!suites.length) {
  console.log(filtro ? `No hay ninguna prueba que contenga «${filtro}».` : 'No hay pruebas.');
  process.exit(1);
}

const correr = (archivo) =>
  new Promise((resolver) => {
    const desde = Date.now();
    const salida = [];
    const hijo = spawn(process.execPath, [join(AQUI, archivo)], { stdio: ['ignore', 'pipe', 'pipe'] });
    hijo.stdout.on('data', (d) => salida.push(String(d)));
    hijo.stderr.on('data', (d) => salida.push(String(d)));
    hijo.on('close', (codigo) =>
      resolver({ archivo, codigo, segundos: Math.round((Date.now() - desde) / 1000), texto: salida.join('') })
    );
  });

const resultados = [];
for (const suite of suites) {
  console.log(`\n\x1b[1m▸ ${suite}\x1b[0m`);
  const r = await correr(suite);
  // Solo se imprime el detalle de lo que falla: si todo va bien basta el
  // resumen, y si algo se rompe se quiere el registro entero a la vista.
  console.log(r.codigo === 0 ? r.texto.trim().split('\n').pop() : r.texto.trim());
  resultados.push(r);
}

console.log('\n' + '─'.repeat(58));
for (const r of resultados) {
  const marca = r.codigo === 0 ? '\x1b[32mok   \x1b[0m' : '\x1b[31mFALLO\x1b[0m';
  console.log(`  ${marca} ${r.archivo.padEnd(28)} ${String(r.segundos).padStart(3)} s`);
}

const rotas = resultados.filter((r) => r.codigo !== 0);
const total = resultados.reduce((s, r) => s + r.segundos, 0);
console.log('─'.repeat(58));
console.log(
  rotas.length
    ? `\n\x1b[31m${rotas.length} de ${resultados.length} pruebas han fallado\x1b[0m · ${total} s\n`
    : `\n\x1b[32mLas ${resultados.length} pruebas pasan\x1b[0m · ${total} s\n`
);
process.exit(rotas.length ? 1 : 0);
