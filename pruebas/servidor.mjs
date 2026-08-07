/* ==========================================================================
   El servidor de respaldos, en las condiciones en que va a correr de verdad.

   No hace falta navegador: aquí se comprueba el proceso que vive en el NAS y
   en el mini-PC de cada local. Se arranca igual que lo arranca el contenedor
   —mismas variables de entorno, datos en una carpeta aparte— y se le exige lo
   que tiene que cumplir para que `read_only: true` no lo rompa: que no escriba
   ni un byte fuera de su carpeta de datos.

   Lo que se defiende aquí es el último recurso del cliente. Si esto falla, el
   día que un colegio pierda su base de datos no hay de dónde sacarla.
   ========================================================================== */

import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { paso, fin, RAIZ } from './ayuda.mjs';

const BASE = join(tmpdir(), `synkra-pruebas-${process.pid}`);
rmSync(BASE, { recursive: true, force: true });
mkdirSync(join(BASE, 'datos'), { recursive: true });

const CLAVE = 'clave-de-prueba-larga-y-secreta';
const PUERTO = 5000 + (process.pid % 2000);
const registro = [];

const servidor = spawn('node', [join(RAIZ, 'servidor', 'synkra-server.mjs')], {
  // `cwd` fuera de la carpeta de datos a propósito: si el servidor escribiera
  // en el directorio actual, aparecería aquí y la prueba lo cazaría.
  cwd: BASE,
  env: { ...process.env, DATOS: join(BASE, 'datos'), PUERTO: String(PUERTO), RESPALDO_CLAVE: CLAVE },
  stdio: ['ignore', 'pipe', 'pipe'],
});
servidor.stdout.on('data', (d) => registro.push(String(d)));
servidor.stderr.on('data', (d) => registro.push(String(d)));

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
await esperar(2500);

const pedir = (ruta, opciones = {}) =>
  fetch(`http://127.0.0.1:${PUERTO}${ruta}`, opciones)
    .then(async (r) => ({ status: r.status, cuerpo: await r.json().catch(() => null) }))
    .catch((e) => ({ status: 0, error: String(e) }));

/* 1. El latido que usa el HEALTHCHECK del contenedor. */
const salud = await pedir('/salud');
paso('el servidor responde en /salud', salud.status === 200 && salud.cuerpo?.servicio === 'SynkraOS', `HTTP ${salud.status}`);
// Sin clave a propósito: es el latido, no una puerta a los datos.
paso('y /salud no pide clave', salud.status === 200);

/* 2. Un sobre manipulado no entra aunque la clave sea buena. */
const copia = {
  origen: 'colegio-santa-isabel', businessId: 'COLE-001', seccion: 'colegio',
  at: new Date().toISOString(), registros: 5, vivos: 5, huella: 'huella-de-prueba',
  sobre: { v: 2, dosMitades: true, iv: 'aXZpdg==', etiqueta: 'dGFn', datos: 'ZGF0b3M=', hmac: 'firma-falsa' },
};
const manipulado = await pedir('/respaldo', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-synkra-clave': CLAVE },
  body: JSON.stringify(copia),
});
paso('un sobre con la firma falseada se rechaza',
  manipulado.status === 400 || manipulado.status === 422,
  `HTTP ${manipulado.status} · ${manipulado.cuerpo?.error || ''}`);

/* 3. Autenticación y freno a la fuerza bruta. */
const malaClave = await pedir('/respaldo', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'x-synkra-clave': 'no-es' },
  body: JSON.stringify(copia),
});
paso('con la clave equivocada no entra', malaClave.status === 401, `HTTP ${malaClave.status}`);

let bloqueado = false;
for (let i = 0; i < 12 && !bloqueado; i++) {
  const r = await pedir('/respaldo', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-synkra-clave': `intento-${i}` },
    body: JSON.stringify(copia),
  });
  bloqueado = r.status === 429;
}
paso('probar claves a lo bruto acaba bloqueado', bloqueado);

/* 4. Nada fuera de la carpeta de datos: es lo que permite `read_only: true`. */
const enLaRaiz = readdirSync(BASE).sort();
paso('no escribe fuera de la carpeta de datos', enLaRaiz.join(',') === 'datos',
  `en la raíz hay: ${enLaRaiz.join(', ') || '(nada)'}`);

/* 5. Respeta la configuración que le pasa el compose. */
const salida = registro.join('');
paso('usa la carpeta de datos que se le indica', salida.includes(join(BASE, 'datos')));
paso('arranca como receptor de respaldos', /receptor de respaldos/i.test(salida));
// Contra el NAS no sincroniza ninguna tablet, así que este aviso es correcto.
paso('avisa de que no puede sincronizar sin CLAVE_LOCAL', /FALTA LA CLAVE DEL LOCAL/i.test(salida));

servidor.kill();
rmSync(BASE, { recursive: true, force: true });
fin();
