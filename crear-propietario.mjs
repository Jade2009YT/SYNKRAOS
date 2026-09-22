#!/usr/bin/env node
/* ==========================================================================
   SynkraOS · hornear la contraseña del propietario (OPCIONAL)

   Cuándo hace falta esto, que normalmente NO:

   Por defecto, la versión de producción trae la cuenta del propietario SIN
   contraseña: la estrena el dueño la primera vez que entra, igual que las
   cuentas de los empleados. Eso ya es lo seguro —no hay ninguna contraseña
   escrita en el código— y para casi todo es lo que quieres.

   Este asistente es para el caso contrario: entregar el paquete con la
   contraseña YA puesta (por ejemplo, una tablet que preparas entera antes de
   dársela a alguien). Genera su huella y `build.mjs --produccion` la hornea en
   el paquete. Si no lo usas, se estrena al primer acceso y ya está.

   Cómo lo hace sin que la contraseña acabe en ningún sitio peligroso:

   - Se teclea OCULTA. No se ve al escribirla, no se pasa como argumento (que
     quedaría en el historial del terminal y en la lista de procesos), y no se
     imprime en ningún momento.
   - De ella se guarda solo su HUELLA (PBKDF2, 120.000 vueltas), que es lo
     único que la app necesita para comprobar el acceso y de la que NO se
     puede volver a la contraseña.
   - La huella se escribe en `propietario.json`, que está en `.gitignore`: no
     viaja al repositorio. `build.mjs --produccion` la lee de ahí y la mete en
     el paquete que se entrega.

   Uso:
     node crear-propietario.mjs

   Después:
     node build.mjs --produccion      → el paquete ya lleva tu cuenta
   ========================================================================== */

import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync, existsSync, chmodSync } from 'node:fs';
import { emitKeypressEvents } from 'node:readline';

// Por defecto, en la raíz del proyecto, que es donde lo busca build.mjs. Con
// SYNKRA_PROPIETARIO se puede guardar en otro sitio (el mismo que lee build).
const SALIDA = process.env.SYNKRA_PROPIETARIO || 'propietario.json';

/* La misma derivación que hace la app al comprobar el acceso
   (`hashPassword` en js/store.js): PBKDF2-SHA256, 120.000 vueltas, y la sal
   se usa como sus bytes UTF-8. Si esto no casara al dedillo, la huella sería
   correcta pero NADIE podría entrar con ella, ni tú. */
const derivar = (password, salt) =>
  pbkdf2Sync(password, Buffer.from(salt, 'utf8'), 120000, 32, 'sha256').toString('hex');

/* -------------------------------------------------- LEER SIN QUE SE VEA -- */

/**
 * Lee una línea del teclado sin mostrarla.
 *
 * No usa una librería a propósito: una dependencia más para leer una
 * contraseña es una dependencia más que auditar, y esto es justo el archivo
 * donde no quieres sorpresas. Con el terminal en crudo se leen las teclas una
 * a una y no se hace eco de ninguna.
 */
function pedirOculto(etiqueta) {
  return new Promise((resolver, rechazar) => {
    const entrada = process.stdin;
    if (!entrada.isTTY) {
      rechazar(new Error(
        'Esto necesita un terminal de verdad para poder ocultar lo que escribes.\n' +
        '     Ábrelo en una terminal normal, no por una tubería ni un editor.'));
      return;
    }
    process.stdout.write(etiqueta);
    emitKeypressEvents(entrada);
    entrada.setRawMode(true);
    entrada.resume();

    let valor = '';
    const alTeclear = (car, tecla) => {
      const nombre = tecla?.name;
      if (nombre === 'return' || nombre === 'enter') {
        entrada.setRawMode(false);
        entrada.pause();
        entrada.removeListener('keypress', alTeclear);
        process.stdout.write('\n');
        resolver(valor);
      } else if (tecla?.ctrl && nombre === 'c') {
        entrada.setRawMode(false);
        process.stdout.write('\n');
        process.exit(1);
      } else if (nombre === 'backspace') {
        valor = valor.slice(0, -1);
      } else if (car && !tecla?.ctrl && !tecla?.meta) {
        valor += car;
      }
    };
    entrada.on('keypress', alTeclear);
  });
}

/** Una pregunta normal, visible: para el nombre y el correo, que no son secretos. */
function pedir(etiqueta) {
  return new Promise((resolver) => {
    process.stdout.write(etiqueta);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.once('data', (dato) => {
      process.stdin.pause();
      resolver(String(dato).trim());
    });
  });
}

/* ------------------------------------------------------------- ARRANQUE -- */

console.log(`
  SynkraOS · la cuenta del propietario para producción
  ────────────────────────────────────────────────────
  Con esta cuenta entrarás al panel global y darás de alta los negocios.
  Lo que escribas como contraseña NO se verá y NO se guarda: solo su huella.
`);

if (existsSync(SALIDA)) {
  const seguir = await pedir(`  Ya existe ${SALIDA}. ¿Lo reemplazo? (escribe «sí»): `);
  if (seguir.toLowerCase() !== 'sí' && seguir.toLowerCase() !== 'si') {
    console.log('  Cancelado. No se ha tocado nada.\n');
    process.exit(0);
  }
}

const nombre = (await pedir('  Nombre del propietario: ')).trim() || 'Propietario';
const email = (await pedir('  Correo del propietario:  ')).trim().toLowerCase();

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('\n  ✕ Ese correo no tiene buena pinta. Vuelve a lanzarlo.\n');
  process.exit(1);
}

const password = await pedirOculto('  Contraseña (no se verá):  ');
if (password.length < 8) {
  console.error('\n  ✕ Ponla de 8 caracteres o más. Es la llave de todo tu panel.\n');
  process.exit(1);
}
const otraVez = await pedirOculto('  Repítela para confirmar: ');
if (password !== otraVez) {
  console.error('\n  ✕ No coinciden. No se ha guardado nada. Vuelve a lanzarlo.\n');
  process.exit(1);
}

const salt = randomBytes(16).toString('hex');
const hash = derivar(password, salt);

// Solo para tu usuario (0600): dentro va la huella de tu contraseña de dueño,
// y en una máquina compartida no tiene por qué poder leerla cualquiera.
writeFileSync(SALIDA, `${JSON.stringify({ nombre, email, salt, hash }, null, 2)}\n`, { mode: 0o600 });
chmodSync(SALIDA, 0o600);

console.log(`
  ✓ Guardado en ${SALIDA} (solo la huella; la contraseña no está ahí).

    Propietario: ${nombre} <${email}>

  Ese archivo NO se sube al repositorio: está en .gitignore. Guárdalo tú en
  sitio seguro, porque es lo que hace falta para volver a empaquetar.

  Ahora empaqueta la versión de producción:

     node build.mjs --produccion

  Y comprueba que entras con tu contraseña nueva antes de entregar nada.
`);
