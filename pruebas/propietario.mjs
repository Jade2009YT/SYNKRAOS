/* ==========================================================================
   La cuenta del propietario para producción se puede cambiar por la tuya.

   Por qué importa: la versión que se entrega a un cliente trae dentro la
   cuenta de dueño con la que entras al panel global. Por defecto es la misma
   en todas las copias y su contraseña se puede leer en las pruebas. Para
   vender de verdad, cada entrega debe poder llevar la tuya, privada.

   `crear-propietario.mjs` genera la huella de tu contraseña en
   `propietario.json` (fuera del repositorio), y `build.mjs --produccion` la
   mete en el paquete sustituyendo la de por defecto.

   Lo que se defiende aquí, que es justo lo que no puede fallar el día que
   entregues:

     · Con una cuenta propia, el paquete lleva TU cuenta y TU huella.
     · La cuenta de por defecto —y su huella— DESAPARECEN del paquete. Si
       quedara, el cliente entraría con la contraseña que todos conocen.
     · Se empaqueta la huella, nunca una contraseña en claro.
     · Con esa huella se ENTRA de verdad en la app.
     · Sin cuenta propia el build no se rompe: vuelve a la de por defecto.

   ------------------------------------------------------------------------
   Esta prueba NO toca `propietario.json` de la raíz.

   Escribe su cuenta de mentira en un temporal y se lo pasa a build por
   SYNKRA_PROPIETARIO. Si escribiera en la raíz y la tanda se cortara a
   medias, ese archivo se quedaría y el siguiente build de CUALQUIER otra
   prueba hornearía la cuenta falsa sin enterarse —que es justo el fallo que
   apareció montando esto—. Y para comprobar «sin cuenta, vuelve la de por
   defecto» apunta a una ruta que no existe, en vez de fiarse de que la raíz
   esté vacía: así da igual que tú tengas tu propio propietario.json puesto.
   ========================================================================== */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { abrir, cerrar, paso, fin, RAIZ } from './ayuda.mjs';

const PAQUETE = join(RAIZ, 'dist', 'synkraos-produccion.html');
const CUENTA_TMP = join(tmpdir(), `synkra-propietario-${process.pid}.json`);
const NO_EXISTE = join(tmpdir(), `synkra-propietario-${process.pid}-vacio.json`);

// Empaqueta producción apuntando build a `ruta` como archivo de propietario.
// Si la ruta no existe, build cae en la cuenta de por defecto.
const empaquetar = (ruta) =>
  execFileSync(process.execPath, [join(RAIZ, 'build.mjs'), '--produccion'], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, SYNKRA_PROPIETARIO: ruta },
  });

// El correo del propietario por defecto, el que trae el código sin hornear
// nada. Se lee del propio store.js para que, si cambia, la prueba lo siga. La
// cuenta propia que se inyecta tiene que SUSTITUIRLO en el bloque sembrado.
const store = readFileSync(join(RAIZ, 'js', 'store.js'), 'utf8');
const emailDefecto = (store.match(/const PROPIETARIO = \{[\s\S]*?email: '([^']+)'/) || [])[1];

try {
  // La cuenta de prueba. La contraseña solo vive aquí, para comprobar que su
  // huella entra y el texto no.
  const CONTRASENA = 'una-clave-de-prueba-que-no-se-entrega';
  const salt = randomBytes(16).toString('hex');
  const hash = pbkdf2Sync(CONTRASENA, Buffer.from(salt, 'utf8'), 120000, 32, 'sha256').toString('hex');
  const cuenta = { nombre: 'Dueña de Prueba', email: 'duena@ejemplo.test', salt, hash };
  writeFileSync(CUENTA_TMP, JSON.stringify(cuenta, null, 2));

  empaquetar(CUENTA_TMP);
  const paquete = readFileSync(PAQUETE, 'utf8');

  paso('el paquete lleva la cuenta que puse', paquete.includes('duena@ejemplo.test'));
  paso('y su huella', paquete.includes(hash));

  // La comprobación que de verdad protege: en el bloque del propietario —el
  // que siembra la cuenta al arrancar— NO puede quedar el correo de por
  // defecto. El texto `synkraos@gmail.com` aparece en otros sitios (la tarjeta
  // de la demo, comentarios) que en producción no se ejecutan; lo que no puede
  // pasar es que la cuenta SEMBRADA sea la de por defecto.
  const bloque = (paquete.match(/const PROPIETARIO = \{[\s\S]*?\};/) || [''])[0];
  paso('la cuenta que se siembra es la mía, no la de por defecto',
    bloque.includes('duena@ejemplo.test') && Boolean(emailDefecto) && !bloque.includes(emailDefecto),
    emailDefecto || 'no encontré el correo por defecto en store.js');
  paso('nunca se empaqueta la contraseña en claro, solo su huella',
    !paquete.includes(CONTRASENA));

  // La prueba de verdad: que con esa huella se ENTRE. Ata la derivación del
  // asistente (`crear-propietario.mjs`, la misma fórmula que arriba) con la
  // verificación que hace la app al acceder (`hashPassword` en store.js). Si
  // cualquiera de las dos cambiara sin la otra, la huella sería válida pero
  // nadie podría entrar, ni el dueño; aquí eso se pone rojo antes de entregar.
  //
  // Abre www-produccion, que build deja al lado del paquete de un archivo, con
  // la cuenta ya inyectada (por eso importaba que la inyección llegue también
  // a esa carpeta, que es la que empaquetan el APK y el MSI).
  const p = await abrir(null, { archivo: 'www-produccion/index.html' });
  await p.fill('#login-email', cuenta.email);
  await p.fill('#login-password', CONTRASENA);
  await p.click('#login-submit');
  const entro = await p.waitForSelector('#app:not([hidden])', { timeout: 10000 })
    .then(() => true).catch(() => false);
  paso('se entra de verdad con la contraseña que puse', entro);

  const quien = entro ? await p.evaluate(() => Store.user?.email) : null;
  paso('y entra como la dueña que puse, no otra', quien === cuenta.email, quien || 'no entró');
  await cerrar();

  // Sin cuenta propia (ruta que no existe) el build no se rompe y vuelve la de
  // por defecto, que ahora se estrena al primer acceso (sin huella). Se apunta
  // a una ruta inexistente en vez de a la raíz para que dé igual que haya un
  // propietario.json de verdad puesto. Se mira el BLOQUE del propietario, no
  // todo el paquete: el correo de la demo aparece en otros sitios del código.
  empaquetar(NO_EXISTE);
  const porDefecto = readFileSync(PAQUETE, 'utf8');
  const bloqueDefecto = (porDefecto.match(/const PROPIETARIO = \{[\s\S]*?\};/) || [''])[0];
  paso('sin cuenta propia el build vuelve a la de por defecto, sin huella',
    bloqueDefecto.includes(emailDefecto) && /hash: ''/.test(bloqueDefecto) && !bloqueDefecto.includes('duena@ejemplo.test'));
} finally {
  if (existsSync(CUENTA_TMP)) rmSync(CUENTA_TMP);
  // Deja el www-produccion/dist compartidos en la cuenta de por defecto, pase
  // lo que pase, para no envenenar a la prueba siguiente si esto se corta.
  try { empaquetar(NO_EXISTE); } catch (_) { /* la siguiente prueba lo reconstruye */ }
}

fin();
