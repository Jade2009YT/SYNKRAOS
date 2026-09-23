/* ==========================================================================
   El recolector de Supabase al NAS.

   Lo que defiende, y por qué merece existir:

   Este programa es el que hace que «Supabase sincroniza, el Synology guarda
   la copia» sea verdad en vez de un dibujo. Y un respaldo tiene una propiedad
   incómoda: cuando falla, no se nota. El NAS se llena de archivos, el
   registro dice «copiado», y el fallo aparece el día del incendio.

   Por eso aquí no se comprueba que «funciona»: se comprueba que las tres
   formas conocidas de fallar EN SILENCIO están cerradas.

     1. Traerse solo los primeros 2.000 cambios. La función de Supabase
        devuelve como mucho ese número por llamada. Un colegio con un curso
        de listas pasadas tiene más, y sin paginar la copia sale coja sin un
        solo error. Aquí se le plantan 4.500 y se exige que estén los 4.500.

     2. Guardar un sobre que luego no se pueda abrir. Se cierra con el
        recolector y se abre con la MISMA pieza que usa `restaurar.mjs`,
        con las dos mitades de llave.

     3. Mandar una copia vacía encima de la buena. Si de un negocio no baja
        nada, no se manda: sustituir lo último que te quedaba por un archivo
        vacío es perder los datos, no respaldarlos.

   Se levantan un Supabase de mentira (con su tope de 2.000 y todo) y un NAS
   de mentira que se queda con los sobres para mirarlos por dentro.
   ========================================================================== */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { paso, fin, RAIZ, puertoLibre } from './ayuda.mjs';
import { descifrar, sobreAutentico } from '../servidor/respaldo.mjs';

const BASE = join(tmpdir(), `synkra-recolector-${process.pid}`);
rmSync(BASE, { recursive: true, force: true });
mkdirSync(BASE, { recursive: true });

const CLAVE_SYNKRA = 'la-mitad-de-synkra-larga-y-secreta';
const CLAVE_CLIENTE = 'la-mitad-del-colegio';
const CLAVE_NEGOCIO = 'clave-del-local-del-colegio';

/* El tope real de la función de Supabase. Si cambia allí, esta prueba lo
   nota: se generan más cambios que el tope y se exige recogerlos todos. */
const TOPE = 2000;
const CUANTOS = 4500;

/* ------------------------------------------------ SUPABASE DE MENTIRA --- */

/* Se comporta como `supabase/functions/sincronizar/index.ts`: pide la clave
   del negocio, filtra por `seq > desde`, ordena y CORTA en 2.000. */
const cambios = [];
for (let i = 1; i <= CUANTOS; i += 1) {
  cambios.push({
    // A propósito de dos secciones distintas (`colegio` y `ventas`): el
    // troceo por secciones es lo que permite restaurarle a un cliente solo
    // lo que ha perdido sin abrirle el resto, y si todas las colecciones de
    // la prueba cayeran en la misma sección eso no quedaría comprobado.
    collection: i % 3 === 0 ? 'asistencias' : i % 3 === 1 ? 'ventas' : 'alumnos',
    id: `reg_${i}`,
    op: i % 50 === 0 ? 'delete' : 'upsert',
    record: i % 50 === 0 ? null : { nombre: `Alumno ${i}`, nota: i },
    at: new Date(Date.now() - i * 1000).toISOString(),
    by: 'usr_prueba',
    seq: i,
  });
}

let llamadas = 0;
let aparatosVistos = new Set();
// El contador del negocio que devuelve Supabase. Mutable para poder montar,
// al final, un escenario completo y pequeño con el que probar el modo carpeta.
let contador = CUANTOS;
const puertoSupabase = await puertoLibre();

const supabase = createServer((req, res) => {
  let bruto = '';
  req.on('data', (t) => { bruto += t; });
  req.on('end', () => {
    const responder = (codigo, cuerpo) => {
      res.writeHead(codigo, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(cuerpo));
    };
    if (req.url !== '/functions/v1/sincronizar') return responder(404, { error: 'no existe' });

    const cuerpo = JSON.parse(bruto || '{}');
    if (req.headers['x-synkra-local'] !== CLAVE_NEGOCIO) {
      return responder(401, { error: 'clave mala' });
    }

    llamadas += 1;
    aparatosVistos.add(cuerpo.deviceId);
    const desde = Number(cuerpo.desde) || 0;
    const pendientes = cambios.filter((c) => c.seq > desde).slice(0, TOPE);
    responder(200, { cambios: pendientes, seq: contador, hora: new Date().toISOString() });
  });
});
await new Promise((ok) => supabase.listen(puertoSupabase, ok));

/* ----------------------------------------------------- NAS DE MENTIRA --- */

const recibidos = [];
const puertoNas = await puertoLibre();
const nas = createServer((req, res) => {
  let bruto = '';
  req.on('data', (t) => { bruto += t; });
  req.on('end', () => {
    if (req.headers['x-synkra-clave'] !== CLAVE_SYNKRA) {
      res.writeHead(401); return res.end('{}');
    }
    recibidos.push(JSON.parse(bruto));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
});
await new Promise((ok) => nas.listen(puertoNas, ok));

/* ------------------------------------------------------- EJECUTARLO ----- */

writeFileSync(join(BASE, 'negocios.json'), JSON.stringify([
  { id: 'COLE-001', clave: CLAVE_NEGOCIO, claveCliente: CLAVE_CLIENTE },
]));

function correr(extra = {}, argumentos = []) {
  return new Promise((listo) => {
    const hijo = spawn('node', [join(RAIZ, 'servidor', 'recolector.mjs'), ...argumentos], {
      cwd: BASE,
      env: {
        ...process.env,
        SUPABASE_URL: `http://127.0.0.1:${puertoSupabase}`,
        SUPABASE_ANON: 'anon-de-mentira',
        RESPALDO_URL: `http://127.0.0.1:${puertoNas}`,
        RESPALDO_CLAVE: CLAVE_SYNKRA,
        NEGOCIOS: join(BASE, 'negocios.json'),
        ...extra,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let salida = '';
    hijo.stdout.on('data', (d) => { salida += d; });
    hijo.stderr.on('data', (d) => { salida += d; });
    hijo.on('close', (codigo) => listo({ salida, codigo }));
  });
}

const primera = await correr();

/* ------------------------------------------------- 1 · LA PAGINACIÓN ---- */

paso('termina bien', primera.codigo === 0, primera.salida.trim().split('\n').pop());

paso('pagina en vez de quedarse en la primera tanda',
  llamadas >= Math.ceil(CUANTOS / TOPE),
  `${llamadas} llamadas para ${CUANTOS} cambios de ${TOPE} en ${TOPE}`);

paso('usa un identificador de aparato que no puede chocar con una tablet',
  aparatosVistos.size === 1 && [...aparatosVistos][0].startsWith('recolector-'),
  [...aparatosVistos][0]);

/* Lo importante de todo: que estén TODOS. Se juntan los registros de todas
   las secciones que llegaron al NAS y se cuentan. */
const porClave = new Map();
for (const envio of recibidos) {
  const contenido = JSON.parse(descifrar(envio.sobre, CLAVE_SYNKRA, CLAVE_CLIENTE));
  for (const [clave, registro] of Object.entries(contenido.registros)) porClave.set(clave, registro);
}

paso('no se deja ni un registro por el camino',
  porClave.size === CUANTOS,
  `${porClave.size} de ${CUANTOS}`);

paso('y el último también está, no solo los primeros 2.000',
  porClave.has(`alumnos:reg_${CUANTOS}`) || porClave.has(`asistencias:reg_${CUANTOS}`),
  `reg_${CUANTOS}`);

/* --------------------------------------------- 2 · EL SOBRE SE ABRE ----- */

paso('el NAS puede comprobar la firma sin poder leer nada',
  recibidos.every((e) => sobreAutentico(e.sobre, CLAVE_SYNKRA)));

let sinLaMitadDelCliente = false;
try {
  descifrar(recibidos[0].sobre, CLAVE_SYNKRA);
} catch (_) {
  sinLaMitadDelCliente = true;
}
paso('con la mitad de Synkra a secas NO se abre · el NAS no puede leer al cliente',
  sinLaMitadDelCliente && recibidos[0].sobre.dosMitades === true);

/* Que el contenido sea el de verdad, no un envoltorio con la forma correcta. */
// `reg_2` cae en `alumnos` con el reparto de arriba (2 % 3 === 2).
const unAlumno = porClave.get('alumnos:reg_2');
paso('lo que va dentro es el dato real',
  unAlumno?.record?.nombre === 'Alumno 2', JSON.stringify(unAlumno?.record));

paso('un borrado viaja como lápida, sin datos dentro',
  porClave.get('asistencias:reg_150')?.op === 'delete' &&
  porClave.get('asistencias:reg_150')?.record === null);

paso('las lápidas no se cuentan como registros vivos',
  recibidos.every((e) => e.vivos <= e.registros) &&
  recibidos.reduce((n, e) => n + e.registros - e.vivos, 0) === Math.floor(CUANTOS / 50),
  `${recibidos.reduce((n, e) => n + e.registros - e.vivos, 0)} lápidas`);

paso('cada sección va por separado, para restaurar solo lo que haga falta',
  new Set(recibidos.map((e) => e.seccion)).size >= 2,
  [...new Set(recibidos.map((e) => e.seccion))].join(', '));

/* ------------------------------------- 3 · LO QUE NO DEBE PASAR NUNCA --- */

/* Un negocio sin datos: no se manda copia vacía encima de la buena. */
const antes = recibidos.length;
writeFileSync(join(BASE, 'vacio.json'), JSON.stringify([
  { id: 'VACIO-001', clave: CLAVE_NEGOCIO },
]));
cambios.length = 0; // Supabase deja de tener nada que dar
const vacia = await correr({ NEGOCIOS: join(BASE, 'vacio.json') });

paso('un negocio sin datos NO manda una copia vacía encima de la buena',
  recibidos.length === antes, `${recibidos.length - antes} envíos nuevos`);

paso('y lo dice en vez de cantar victoria',
  vacia.codigo !== 0 && /sin datos/i.test(vacia.salida));

/* La clave del negocio equivocada tiene que decir cuál es el problema. */
const malaClave = await correr({}, []);
writeFileSync(join(BASE, 'mala.json'), JSON.stringify([
  { id: 'COLE-001', clave: 'esta-no-es' },
]));
const conClaveMala = await correr({ NEGOCIOS: join(BASE, 'mala.json') });
paso('con la clave del negocio mal, dice exactamente eso',
  /clave del negocio no vale/i.test(conClaveMala.salida) && conClaveMala.codigo !== 0);

/* El detector de copia incompleta: el contador va por delante de lo recogido. */
cambios.push({
  collection: 'alumnos', id: 'reg_solo', op: 'upsert',
  record: { nombre: 'Uno' }, at: new Date().toISOString(), by: null, seq: 1,
});
const incompleto = await correr({ NEGOCIOS: join(BASE, 'negocios.json') }, ['--prueba']);
paso('si Supabase dice tener más de lo que se ha podido recoger, avisa',
  /INCOMPLETO/i.test(incompleto.salida),
  'el contador del negocio va por delante');

/* Y que el aviso no se quede en el color rojo de la pantalla: esto lo lanza
   una tarea de madrugada que nadie mira, y lo único que se mira de ella es si
   terminó bien. Media copia no puede terminar bien. */
paso('y una copia incompleta termina con error, sin cantar victoria',
  incompleto.codigo !== 0 && !/Todo copiado/i.test(incompleto.salida),
  `salió con ${incompleto.codigo}`);

/* ------------------------- MODO CARPETA (NAS de gama J) ----------------- */
/*
   Un Synology DS115j no puede ejecutar Node, así que el recolector escribe los
   sobres DIRECTAMENTE en una carpeta —el NAS montado por red—. Lo que se
   defiende aquí es que esa carpeta acaba con lo mismo que dejaría el receptor
   HTTP, y que restaurar.mjs lo puede abrir: si no, el DS115j guardaría copias
   ilegibles y no se sabría hasta el día del incendio.
*/
import { existsSync, readFileSync as leer, readdirSync } from 'node:fs';

// Un escenario completo y pequeño: dos secciones distintas, contador al día.
cambios.length = 0;
cambios.push({ collection: 'alumnos', id: 'a1', op: 'upsert', record: { nombre: 'Ana' }, at: new Date().toISOString(), by: null, seq: 1 });
cambios.push({ collection: 'ventas', id: 'v1', op: 'upsert', record: { total: 10 }, at: new Date().toISOString(), by: null, seq: 2 });
contador = 2;

const CARPETA = join(BASE, 'nas-montado');
mkdirSync(CARPETA, { recursive: true });

// Sin el marcador, para en vez de escribir a ciegas: es lo que protege del
// NAS que se cayó y dejó una carpeta local vacía.
const sinMarcador = await correr({ RESPALDO_DIR: CARPETA }, []);
paso('sin el marcador del NAS no escribe (montaje caído)',
  sinMarcador.codigo !== 0 && /synkra-nas/.test(sinMarcador.salida),
  `salió con ${sinMarcador.codigo}`);

// Con el marcador puesto (el NAS está montado de verdad), ya copia.
writeFileSync(join(CARPETA, '.synkra-nas'), '');
// Se pasa RESPALDO_DIR además del URL de siempre: el modo carpeta tiene que
// GANAR cuando están los dos, que es justo lo que se comprueba.
const enCarpeta = await correr({ RESPALDO_DIR: CARPETA }, []);

paso('en modo carpeta termina bien', enCarpeta.codigo === 0, enCarpeta.salida.trim().split('\n').pop());
paso('y dice que el destino es la carpeta, no el HTTP', enCarpeta.salida.includes(CARPETA));

const base = join(CARPETA, 'respaldos', 'recolector-supabase', 'COLE-001');
paso('deja la última copia de cada sección donde restaurar la busca',
  existsSync(join(base, 'colegio.json')) && existsSync(join(base, 'ventas.json')));
paso('y una copia fechada en el histórico',
  existsSync(join(base, 'historico', 'colegio')) &&
  readdirSync(join(base, 'historico', 'colegio')).some((f) => f.endsWith('.json')));

// Lo que de verdad importa: que el sobre en disco se abra con las dos mitades.
const guardado = JSON.parse(leer(join(base, 'colegio.json'), 'utf8'));
paso('el NAS puede comprobar la firma del archivo guardado', sobreAutentico(guardado.sobre, CLAVE_SYNKRA));
const abierto = JSON.parse(descifrar(guardado.sobre, CLAVE_SYNKRA, CLAVE_CLIENTE));
paso('y restaurar lo abre con las dos mitades, con el dato dentro',
  abierto.registros['alumnos:a1']?.record?.nombre === 'Ana',
  JSON.stringify(abierto.registros['alumnos:a1']?.record));

/* --------------------------------------------------------------- FIN ---- */

supabase.close();
nas.close();
rmSync(BASE, { recursive: true, force: true });
fin();
