/* ==========================================================================
   Firma el aviso de versión que leen los aparatos.

   Se sube `version.json` al servidor —al NAS, o al almacén de Supabase— y
   cada tablet lo mira cada seis horas. Va firmado con la clave privada de
   Synkra, la MISMA que firma las licencias, y los aparatos comprueban esa
   firma antes de hacerle el menor caso.

   Eso es lo que impide que alguien que consiga tocar el servidor —o meterse
   en medio de la línea— pueda anunciar una versión inventada y llevarse por
   delante todas las tablets de todos los clientes. Sin la clave no puede
   firmar, y sin firma buena el aviso se descarta y queda apuntado.

   Esta clave la genera Synkra y no la firma ninguna autoridad: no cuesta
   nada, no caduca y no depende de Apple ni de Google.

   USO

     node firmar-version.mjs --clave clave-privada.json \
       [--version 2.6.1] \
       [--notas "Arreglado el cobro de mesa entre tablets"] \
       [--android https://.../SynkraOS-2.6.1.apk] \
       [--windows https://.../SynkraOS-2.6.1.msi] \
       [--minima 2.6.1]

   Sin `--version` se toma la de `package.json`.

   `--minima` es para los arreglos que no pueden esperar: por debajo de esa
   versión el aviso sale marcado como urgente en las tablets.

   DÓNDE ESTÁ LA CLAVE PRIVADA

   La genera la propia aplicación (Ajustes de Synkra → licencias) y se guarda
   como JSON. NO va en el repositorio ni en el APK: quien la tenga puede
   firmar licencias y versiones en nombre de Synkra. Guárdala como guardas las
   llaves del local.
   ========================================================================== */

import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const args = process.argv.slice(2);
const opcion = (nombre, pordefecto = '') => {
  const i = args.indexOf(`--${nombre}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : pordefecto;
};

const rutaClave = opcion('clave');
if (!rutaClave) {
  console.error('\n  Falta --clave con el archivo de la clave privada.\n');
  console.error('  node firmar-version.mjs --clave clave-privada.json\n');
  process.exit(1);
}

const version = opcion('version') || JSON.parse(readFileSync('package.json', 'utf8')).version;

const aviso = {
  version,
  publicadoEl: new Date().toISOString(),
  notas: opcion('notas'),
  urlAndroid: opcion('android'),
  urlWindows: opcion('windows'),
  minima: opcion('minima'),
};

/*
   El mismo cuerpo, campo a campo, que arma `Actualizar.cuerpoFirmado`.

   Está escrito dos veces —aquí y en `js/actualizar.js`— a propósito: el
   firmador corre en Node y el verificador dentro del navegador, y no
   comparten módulos. Si algún día cambia el orden o se añade un campo, hay
   que cambiarlo EN LOS DOS SITIOS o las firmas dejarán de cuadrar. Lo
   comprueba `pruebas/actualizar.mjs`, que firma aquí y verifica allí.
*/
const cuerpo = [
  aviso.version || '',
  aviso.publicadoEl || '',
  aviso.notas || '',
  aviso.urlAndroid || '',
  aviso.urlWindows || '',
  aviso.minima || '',
].join('|');

const jwk = JSON.parse(readFileSync(rutaClave, 'utf8'));
const clave = await webcrypto.subtle.importKey(
  'jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
);
const firma = await webcrypto.subtle.sign(
  { name: 'ECDSA', hash: 'SHA-256' }, clave, new TextEncoder().encode(cuerpo)
);

aviso.firma = Buffer.from(firma).toString('base64');

writeFileSync('version.json', `${JSON.stringify(aviso, null, 2)}\n`);

console.log('\n  version.json firmado\n');
console.log(`    Versión:  ${aviso.version}`);
if (aviso.notas) console.log(`    Notas:    ${aviso.notas}`);
if (aviso.minima) console.log(`    Urgente por debajo de ${aviso.minima}`);
console.log('\n  Súbelo al servidor:');
console.log('    NAS      · junto al resto de archivos que sirve');
console.log('    Supabase · Storage, cubo «synkraos», como version.json (público)\n');
