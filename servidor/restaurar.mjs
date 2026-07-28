/* ==========================================================================
   SynkraOS · abrir una copia de seguridad

   Esta es la ÚNICA forma de leer un respaldo, y hace falta:

     1. La clave de Synkra   → la tienes tú.
     2. La clave del cliente → la tiene el dueño del negocio, en papel.

   Sin las dos, el archivo no se abre. No es una norma interna ni un permiso
   que se pueda saltar: es que matemáticamente no se puede. Por eso puedes
   decirle a un cliente «yo solo no puedo entrar en tus datos» y es verdad.

   Cada apertura deja rastro en `aperturas.log`, al lado del respaldo.

   Uso:
     node restaurar.mjs copia.json                 → pide las claves y descifra
     node restaurar.mjs copia.json --salida x.json → guarda el resultado
     node restaurar.mjs --nueva-clave              → genera una clave de cliente
   ========================================================================== */

import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { createDecipheriv, scryptSync, randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { createInterface } from 'node:readline';
import { hostname, userInfo } from 'node:os';

const claveDe = (synkra, cliente = '') =>
  scryptSync(cliente ? `${synkra}␟${cliente}` : synkra, 'synkraos-respaldo', 32);

/* ------------------------------------------------- CLAVE DEL CLIENTE --- */

/**
 * Clave legible: cuatro bloques de cinco caracteres, sin las letras y números
 * que se confunden al copiarlos a mano (0/O, 1/I/l). El dueño la va a
 * escribir en un papel y a leerla por teléfono; tiene que aguantar eso.
 */
function nuevaClave() {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(20);
  const bloques = [];
  for (let b = 0; b < 4; b += 1) {
    let bloque = '';
    for (let i = 0; i < 5; i += 1) bloque += alfabeto[bytes[b * 5 + i] % alfabeto.length];
    bloques.push(bloque);
  }
  return bloques.join('-');
}

if (process.argv.includes('--nueva-clave')) {
  const clave = nuevaClave();
  console.log(`
  CLAVE DEL CLIENTE
  =================

      ${clave}

  Qué hacer con ella:

  1. Ponla en el servidor del local, en la variable CLAVE_CLIENTE.
  2. IMPRÍMELA y dásela al dueño del negocio. Que la guarde donde guarda
     los papeles importantes, no en el móvil.
  3. NO te la quedes tú. Ese es el sentido de todo esto: si tú la tienes,
     puedes abrir sus datos sin pedir permiso, y entonces no sirve de nada.

  Sin esta clave, sus copias de seguridad no se pueden abrir. Ni por ti,
  ni por nadie que entre en el NAS. Explícaselo al dueño con esas palabras:
  vende mucha confianza y es literalmente cierto.
`);
  process.exit(0);
}

/* ------------------------------------------------------------ ENTRADA --- */

const argumentos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const archivo = argumentos[0];
const iSalida = process.argv.indexOf('--salida');
const salida = iSalida > -1 ? process.argv[iSalida + 1] : null;

if (!archivo) {
  console.error('Uso: node restaurar.mjs <copia.json> [--salida destino.json]');
  console.error('     node restaurar.mjs --nueva-clave');
  process.exit(1);
}
if (!existsSync(archivo)) {
  console.error(`No encuentro el archivo: ${archivo}`);
  process.exit(1);
}

/**
 * Pregunta por consola.
 *
 * Con la entrada por tubería (`printf ... | node restaurar.mjs`), readline se
 * come todas las líneas de golpe y la segunda pregunta no se resolvía nunca.
 * Por eso, cuando no hay terminal, se lee la entrada entera de una vez y se
 * van sirviendo las respuestas por orden.
 */
const interactivo = Boolean(process.stdin.isTTY);
const pendientes = interactivo ? [] : readFileSync(0, 'utf8').split(/\r?\n/);
const rl = interactivo ? createInterface({ input: process.stdin, output: process.stdout }) : null;

const preguntar = (texto) => {
  if (!interactivo) {
    const valor = (pendientes.shift() || '').trim();
    process.stdout.write(`${texto}${valor ? '·'.repeat(Math.min(valor.length, 12)) : ''}\n`);
    return Promise.resolve(valor);
  }
  return new Promise((r) => rl.question(texto, (v) => r(v.trim())));
};

const cerrarEntrada = () => { if (rl) rl.close(); };

/* ---------------------------------------------------------- APERTURA --- */

const copia = JSON.parse(readFileSync(archivo, 'utf8'));
const sobre = copia.sobre;

if (!sobre || !sobre.datos) {
  console.error('Ese archivo no es un respaldo de SynkraOS.');
  process.exit(1);
}

console.log(`
  Copia de seguridad
  ------------------
  Negocio:  ${copia.businessId || '(sin identificar)'}
  Origen:   ${copia.origen || '(sin identificar)'}
  Fecha:    ${copia.at || '(sin fecha)'}
  Cifrado:  ${sobre.dosMitades ? 'DOS claves · hace falta la del dueño' : 'solo clave de Synkra'}
`);

if (sobre.dosMitades) {
  console.log('  Llama al dueño del negocio y pídele su clave antes de seguir.\n');
}

const claveSynkra = await preguntar('  Clave de Synkra: ');
const claveCliente = sobre.dosMitades ? await preguntar('  Clave del cliente: ') : '';
cerrarEntrada();

// La firma se comprueba antes de intentar descifrar: si el archivo está
// manipulado conviene saberlo por separado de «la clave está mal».
const esperado = createHmac('sha256', claveSynkra)
  .update(`${sobre.iv}|${sobre.etiqueta}|${sobre.datos}`)
  .digest();
const recibido = Buffer.from(String(sobre.hmac || ''), 'base64');
const firmaOk = esperado.length === recibido.length && timingSafeEqual(esperado, recibido);

if (sobre.hmac && !firmaOk) {
  console.error('\n  ✕ La clave de Synkra no es correcta, o el archivo se ha modificado.\n');
  process.exit(1);
}

let contenido;
try {
  const descifrador = createDecipheriv(
    'aes-256-gcm',
    claveDe(claveSynkra, claveCliente),
    Buffer.from(sobre.iv, 'base64')
  );
  descifrador.setAuthTag(Buffer.from(sobre.etiqueta, 'base64'));
  contenido = Buffer.concat([
    descifrador.update(Buffer.from(sobre.datos, 'base64')),
    descifrador.final(),
  ]).toString('utf8');
} catch (_) {
  console.error(`
  ✕ No se ha podido abrir.

  ${sobre.dosMitades
    ? 'Comprueba que la clave del cliente está bien escrita. Se distingue\n  entre guiones y las letras van en mayúscula.'
    : 'La clave de Synkra no es la que se usó para cifrar esta copia.'}
`);
  process.exit(1);
}

const datos = JSON.parse(contenido);
const registros = Object.values(datos.registros || {});
const porColeccion = registros.reduce((cuenta, r) => {
  cuenta[r.collection] = (cuenta[r.collection] || 0) + 1;
  return cuenta;
}, {});

// Toda apertura queda registrada. Si algún día un cliente pregunta quién ha
// mirado sus datos, la respuesta tiene que estar escrita en alguna parte.
try {
  appendFileSync(
    join(dirname(archivo), 'aperturas.log'),
    `${new Date().toISOString()}\t${basename(archivo)}\t${userInfo().username}@${hostname()}\t${registros.length} registros\n`,
    'utf8'
  );
} catch (_) {
  console.warn('  (no se pudo escribir el registro de aperturas)');
}

console.log(`
  ✓ Abierta correctamente

  ${registros.length} registros · última secuencia ${datos.seq}
`);
for (const [coleccion, n] of Object.entries(porColeccion).sort((a, b) => b[1] - a[1])) {
  console.log(`    ${String(n).padStart(5)}  ${coleccion}`);
}

if (salida) {
  writeFileSync(salida, contenido, 'utf8');
  console.log(`\n  Guardado en ${salida}`);
  console.log('  Bórralo en cuanto termines: es el único sitio donde queda sin cifrar.\n');
} else {
  console.log('\n  Usa --salida archivo.json para volcarlo a disco.\n');
}
