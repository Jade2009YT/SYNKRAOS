#!/usr/bin/env node
/* ==========================================================================
   SynkraOS · recolector de Supabase → NAS

   Qué resuelve, y por qué no existía:

   El circuito de copias estaba escrito suponiendo que en el local del cliente
   hay un mini-PC con `synkra-server.mjs`: él tiene los datos en disco, los
   cifra y los empuja al NAS. Pero cuando las tablets sincronizan contra
   SUPABASE no hay mini-PC en el local, así que no había nadie que mandara
   nada: el NAS se quedaba encendido y vacío.

   Esto es esa pieza. Hace de tablet contra Supabase —se baja todo lo que hay
   de cada negocio— y hace de local contra el NAS —lo cifra y lo manda en el
   mismo sobre de siempre—. No inventa formato: usa `respaldo.mjs`, que es el
   mismo que abre `restaurar.mjs`.

   Dónde va: en tu ordenador o en el propio Synology, una vez al día. NO en el
   local del cliente: aquí no hace falta estar cerca de nadie, solo llegar a
   Supabase y al NAS.

   ------------------------------------------------------------------------
   LO QUE MÁS IMPORTA DE TODO ESTE ARCHIVO

   La función de Supabase devuelve COMO MUCHO 2.000 cambios por llamada
   (`.limit(2000)` en supabase/functions/sincronizar/index.ts). Un colegio de
   400 alumnos con un curso de listas pasadas tiene muchísimos más.

   Un recolector que llamara una vez se traería los primeros 2.000, diría
   «copia hecha» y dejaría fuera el resto sin un solo error por pantalla. Por
   eso aquí se PAGINA hasta el final, y por eso al terminar se comprueba que
   lo recogido llega hasta el contador del negocio: una copia incompleta que
   se cree completa es peor que no tener copia, porque además da tranquilidad.

   Uso:
     RESPALDO_CLAVE=... node recolector.mjs
     node recolector.mjs --prueba     (no manda nada; solo dice qué recogería)
   ========================================================================== */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { porSecciones, cifrar, guardarSobreEnCarpeta } from './respaldo.mjs';

/* ------------------------------------------------------ CONFIGURACIÓN --- */

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_ANON = process.env.SUPABASE_ANON || '';
const RESPALDO_CLAVE = process.env.RESPALDO_CLAVE || '';
const NEGOCIOS = resolve(process.env.NEGOCIOS || './negocios.json');
const ORIGEN = process.env.ORIGEN || 'recolector-supabase';
const PRUEBA = process.argv.includes('--prueba');
const GUARDAR_DIAS = Number(process.env.RESPALDO_GUARDAR_DIAS) || 0;

/* A dónde van las copias. Dos caminos, y se elige según lo que haya montado:
 *
 *   RESPALDO_DIR · una CARPETA (normalmente el NAS montado por red). El
 *                  recolector escribe los archivos él mismo, y el NAS no
 *                  ejecuta nada. Es lo que necesita un Synology de gama J
 *                  —como el DS115j—, que no lleva Docker ni el Node moderno
 *                  que este código pide.
 *
 *   RESPALDO_URL · un servidor `synkra-server.mjs` que RECIBE por HTTP. Para
 *                  un NAS o mini-PC que sí puede ejecutar Node.
 *
 * Si están los dos, gana la carpeta: es el destino más simple y sin piezas
 * que se puedan caer.
 */
const RESPALDO_DIR = process.env.RESPALDO_DIR || '';
const RESPALDO_URL = (process.env.RESPALDO_URL || '').replace(/\/+$/, '');
const A_CARPETA = Boolean(RESPALDO_DIR);

/*
   El marcador que demuestra que el NAS está montado de verdad.

   Un NAS por red se monta en una carpeta del Mac. Si ese montaje se cae —se
   apaga el NAS, se corta la wifi—, la carpeta sigue EXISTIENDO pero vacía, ya
   en el disco del Mac. Sin esta comprobación, el recolector escribiría ahí tan
   contento y diría «copiado»: creerías tener la copia en el NAS y estaría en el
   portátil. El día que se moje el portátil, no hay nada.

   La defensa: un archivo `.synkra-nas` que tú creas UNA VEZ dentro de la
   carpeta compartida DEL NAS. Si el montaje está vivo, se ve; si se cayó, la
   carpeta local vacía no lo tiene y el recolector para en vez de escribir a
   ciegas en el sitio equivocado.
*/
const MARCADOR = '.synkra-nas';

/* Un tope de vueltas para que un error del servidor no deje esto girando
   para siempre. 2.000 × 500 son un millón de cambios: muy por encima de lo
   que puede tener un negocio, y aun así acotado. */
const VUELTAS_MAX = 500;

const rojo = (t) => `\x1b[31m${t}\x1b[0m`;
const verde = (t) => `\x1b[32m${t}\x1b[0m`;
const gris = (t) => `\x1b[90m${t}\x1b[0m`;

function morir(mensaje) {
  console.error(`\n  ${rojo('✕')} ${mensaje}\n`);
  process.exit(1);
}

/* ----------------------------------------------------- LOS NEGOCIOS ----- */

/**
 * La lista de negocios a los que hay que hacer copia.
 *
 * Va en un archivo y no en variables de entorno porque cada negocio tiene SU
 * clave, y con tres clientes ya salen seis o nueve variables sin forma de
 * saber cuál va con cuál.
 *
 * Lleva claves dentro: por eso está en `.gitignore` y por eso el programa se
 * niega a arrancar si no existe en vez de hacer como que no hay negocios.
 */
function cargarNegocios() {
  if (!existsSync(NEGOCIOS)) {
    morir(`No encuentro la lista de negocios en ${NEGOCIOS}.
     Copia \`negocios.ejemplo.json\` a \`negocios.json\` y pon los tuyos.`);
  }
  let lista;
  try {
    lista = JSON.parse(readFileSync(NEGOCIOS, 'utf8'));
  } catch (error) {
    morir(`${NEGOCIOS} no es JSON válido: ${error.message}`);
  }
  if (!Array.isArray(lista) || !lista.length) {
    morir(`${NEGOCIOS} tiene que ser una lista con al menos un negocio.`);
  }
  for (const negocio of lista) {
    if (!negocio?.id || !negocio?.clave) {
      morir(`Cada negocio necesita al menos \`id\` y \`clave\`. Revisa ${NEGOCIOS}.`);
    }
  }
  return lista;
}

/* --------------------------------------------------- BAJAR DE SUPABASE -- */

/**
 * Un identificador de aparato que no coincida con ninguna tablet.
 *
 * No es un capricho. La función excluye de la respuesta lo que mandó el
 * propio aparato que pregunta (`.neq('aparato', deviceId)`), para no
 * devolverle lo que ya tiene. Si aquí se usara un nombre fijo tipo
 * «recolector» y alguna tablet se llamara igual, sus cambios NO vendrían — y
 * faltarían justo en la copia de seguridad, en silencio.
 *
 * Al azar y distinto en cada vuelta: así no puede chocar con nadie, y además
 * obliga a bajarlo todo desde cero, que es lo que queremos en un respaldo.
 */
const aparatoDeEstaVuelta = () => `recolector-${randomBytes(8).toString('hex')}`;

async function llamar(negocio, deviceId, desde) {
  const respuesta = await fetch(`${SUPABASE_URL}/functions/v1/sincronizar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON,
      Authorization: `Bearer ${SUPABASE_ANON}`,
      'x-synkra-local': negocio.clave,
    },
    body: JSON.stringify({
      businessId: negocio.id,
      deviceId,
      desde,
      // Un recolector no escribe nunca. Solo mira.
      cambios: [],
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (respuesta.status === 401) {
    throw new Error('la clave del negocio no vale (o el código no existe en Supabase)');
  }
  if (respuesta.status === 404) {
    throw new Error('la función `sincronizar` no está desplegada en ese proyecto');
  }
  if (!respuesta.ok) {
    throw new Error(`Supabase respondió ${respuesta.status}`);
  }
  return respuesta.json();
}

/**
 * Se baja TODO lo que Supabase tiene de un negocio, paginando.
 *
 * Devuelve el estado en la misma forma que el servidor del local guarda en su
 * archivo —`{ seq, registros: { 'coleccion:id': registro } }`— para que
 * `porSecciones` y el resto del circuito no noten de dónde vino.
 */
async function bajarTodo(negocio) {
  const deviceId = aparatoDeEstaVuelta();
  const registros = {};
  let desde = 0;
  let vueltas = 0;
  let contadorDelNegocio = 0;

  for (;;) {
    if (++vueltas > VUELTAS_MAX) {
      throw new Error(`no termina de paginar (${VUELTAS_MAX} vueltas). Algo va mal en el servidor.`);
    }

    const datos = await llamar(negocio, deviceId, desde);
    const cambios = Array.isArray(datos.cambios) ? datos.cambios : [];
    contadorDelNegocio = Number(datos.seq) || contadorDelNegocio;

    if (!cambios.length) break;

    let mayor = desde;
    for (const cambio of cambios) {
      // El cursor avanza con TODO lo que llega, sirva o no. Si una tanda
      // entera viniera con fichas sin `collection` —un volcado a medias, una
      // migración mal hecha—, dejar el cursor quieto haría que la vuelta
      // siguiente pareciera «ya no hay más» y la copia se cortaría ahí.
      if (Number(cambio?.seq) > mayor) mayor = Number(cambio.seq);
      if (!cambio?.collection || !cambio?.id) continue;
      // Vienen ordenados por `seq` ascendente, así que el último que toca una
      // ficha es el que manda. Es la misma regla que aplica el servidor.
      registros[`${cambio.collection}:${cambio.id}`] = {
        collection: cambio.collection,
        id: cambio.id,
        op: cambio.op === 'delete' ? 'delete' : 'upsert',
        at: cambio.at,
        by: cambio.by || null,
        record: cambio.op === 'delete' ? null : cambio.record,
        seq: cambio.seq,
        // Supabase no devuelve de qué aparato salió cada cambio, así que aquí
        // no se puede saber. Se deja en null en vez de inventar un nombre: en
        // una copia de seguridad, un dato falso es peor que un hueco.
        device: null,
      };
    }

    // Si el `seq` no avanza, otra vuelta pediría exactamente lo mismo. Parar
    // es lo correcto; seguir sería un bucle infinito contra el servidor.
    //
    // Y se para SOLO por eso o porque no vuelve nada. Antes había además un
    // «si vienen menos de 2.000, ya está», que ataba el final de la copia a
    // una copia a mano del `.limit()` de Supabase: el día que allí se bajara
    // el tope —o que el proyecto pusiera su propio `max-rows`— la primera
    // tanda vendría corta, esto lo leería como «no hay más» y la copia
    // saldría recortada sin un solo error. Una llamada de más al día es un
    // precio ridículo por quitar esa trampa.
    if (mayor <= desde) break;
    desde = mayor;
  }

  return { estado: { seq: desde, registros }, contadorDelNegocio, vueltas };
}

/* --------------------------------------------- GUARDAR / MANDAR AL NAS -- */

/** Arma el paquete que se guarda o se manda: los mismos campos en los dos casos. */
function sobreDeSeccion(negocio, seccion, contenido) {
  const texto = JSON.stringify(contenido);
  return {
    origen: ORIGEN,
    businessId: negocio.id,
    seccion,
    at: new Date().toISOString(),
    registros: Object.keys(contenido.registros).length,
    // Las lápidas de los borrados van aparte de los datos vivos: contarlas
    // como registros engaña a quien mira el NAS para comprobar que la copia
    // llegó entera. Mismo criterio que el servidor del local.
    vivos: Object.values(contenido.registros).filter((r) => r.op !== 'delete').length,
    // La huella va del contenido en claro: cifrar usa un número al azar cada
    // vez, así que dos sobres del mismo dato salen distintos y no se podría
    // ver que no ha cambiado nada.
    huella: createHash('sha256').update(texto).digest('hex'),
    sobre: cifrar(texto, RESPALDO_CLAVE, negocio.claveCliente || ''),
  };
}

async function mandarSeccion(negocio, seccion, contenido) {
  const paquete = sobreDeSeccion(negocio, seccion, contenido);

  // A una carpeta (el NAS montado por red): lo escribe el recolector con la
  // misma pieza que usa el receptor, así el árbol en disco es idéntico y
  // `restaurar.mjs` lo abre igual. El NAS no ejecuta nada.
  if (A_CARPETA) {
    // Antes de cada escritura: que el NAS siga montado. Si se cayó a mitad, la
    // carpeta local vacía no tiene el marcador y paramos aquí en vez de
    // escribir en el disco del Mac creyendo que va al NAS.
    if (!existsSync(join(RESPALDO_DIR, MARCADOR))) {
      throw new Error(`el NAS no parece montado (falta ${MARCADOR} en ${RESPALDO_DIR})`);
    }
    guardarSobreEnCarpeta(RESPALDO_DIR, paquete, { guardarDias: GUARDAR_DIAS });
    return;
  }

  // O a un servidor que recibe por HTTP.
  const respuesta = await fetch(`${RESPALDO_URL}/respaldo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-synkra-clave': RESPALDO_CLAVE },
    body: JSON.stringify(paquete),
    signal: AbortSignal.timeout(120_000),
  });
  if (!respuesta.ok) throw new Error(`el NAS respondió ${respuesta.status}`);
}

/* ------------------------------------------------------------ ARRANQUE -- */

if (!SUPABASE_URL || !SUPABASE_ANON) {
  morir('Faltan SUPABASE_URL y SUPABASE_ANON. Salen de Project Settings → API.');
}
if (!PRUEBA) {
  if (!RESPALDO_DIR && !RESPALDO_URL) {
    morir(`No hay a dónde guardar la copia. Pon una de las dos:
       RESPALDO_DIR · una carpeta (el NAS montado por red). Lo normal para un
                      Synology que no ejecuta Node, como el DS115j.
       RESPALDO_URL · un servidor synkra-server.mjs que recibe por HTTP.
     Para ver qué recogería sin guardar nada: node recolector.mjs --prueba`);
  }
  if (!RESPALDO_CLAVE) {
    morir('Falta RESPALDO_CLAVE, la mitad de Synkra con la que se cifra y se firma la copia.');
  }
  if (RESPALDO_DIR && !existsSync(RESPALDO_DIR)) {
    morir(`RESPALDO_DIR no existe: ${RESPALDO_DIR}
     ¿Está montado el NAS? Si es una carpeta de red, móntala antes de esto.`);
  }
  if (RESPALDO_DIR && !existsSync(join(RESPALDO_DIR, MARCADOR))) {
    morir(`No encuentro ${MARCADOR} dentro de ${RESPALDO_DIR}.
     Ese archivo confirma que la carpeta es de verdad el NAS montado y no una
     carpeta local vacía porque el montaje se cayó. Créalo UNA VEZ, dentro de
     la carpeta compartida del NAS (no en el Mac):
         touch "${join(RESPALDO_DIR, MARCADOR)}"
     Si el NAS está bien montado, ese touch escribe en el NAS. Si esto falla,
     es que no lo está.`);
  }
}

const negocios = cargarNegocios();
const destino = PRUEBA ? 'PRUEBA, no se guarda nada' : A_CARPETA ? RESPALDO_DIR : RESPALDO_URL;

console.log(`\n  SynkraOS · copia de Supabase al NAS`);
console.log(gris(`  ${negocios.length} negocio(s) · ${destino}\n`));

let conError = 0;
let incompletos = 0;

for (const negocio of negocios) {
  const etiqueta = `${negocio.id}`.padEnd(12);
  try {
    const { estado, contadorDelNegocio, vueltas } = await bajarTodo(negocio);
    const total = Object.keys(estado.registros).length;

    if (!total) {
      // Mandar una copia vacía encima de una buena es la forma de perder lo
      // único que te quedaba. Si no hay nada, se dice y no se manda.
      console.log(`  ${etiqueta} ${rojo('sin datos')} · no se manda nada`);
      conError += 1;
      continue;
    }

    /* La comprobación que convierte esto en un respaldo fiable: si el contador
       del negocio va por delante de lo último que hemos recogido, hay cambios
       que no han llegado. Se avisa fuerte y se manda igualmente —media copia
       es mejor que ninguna—, pero quedando claro que está coja. */
    const completo = contadorDelNegocio <= estado.seq;
    if (!completo) {
      incompletos += 1;
      console.log(`  ${etiqueta} ${rojo('INCOMPLETO')} · recogido hasta ${estado.seq} de ${contadorDelNegocio}`);
    }

    const paquetes = porSecciones(estado);
    const secciones = Object.keys(paquetes);
    const vivos = Object.values(estado.registros).filter((r) => r.op !== 'delete').length;

    if (PRUEBA) {
      console.log(`  ${etiqueta} ${verde('ok')} · ${total} registros (${vivos} vivos) · ` +
        `${secciones.length} secciones · ${vueltas} llamada(s)`);
      console.log(gris(`               ${secciones.join(', ')}`));
      continue;
    }

    /* Cada sección se manda por su cuenta y su fallo se queda en ella.
       Encadenarlas era peor de lo que parece: un 502 pasajero del NAS en la
       primera dejaba sin copia a todas las demás, que habrían llegado sin
       problema. Es el mismo criterio que el servidor del local. */
    let fallos = 0;
    for (const [seccion, contenido] of Object.entries(paquetes)) {
      try {
        await mandarSeccion(negocio, seccion, contenido);
      } catch (error) {
        fallos += 1;
        console.log(`  ${etiqueta} ${rojo('falló')} · sección ${seccion}: ${error.message}`);
      }
    }
    if (fallos) conError += 1;

    const llegaron = fallos ? `${secciones.length - fallos} de ${secciones.length} secciones` : `${secciones.length} secciones`;
    console.log(`  ${etiqueta} ${fallos ? rojo('a medias') : verde('copiado')} · ${total} registros (${vivos} vivos) · ` +
      `${llegaron} · ${vueltas} llamada(s)`);
  } catch (error) {
    conError += 1;
    console.log(`  ${etiqueta} ${rojo('falló')} · ${error.message}`);
  }
}

console.log('');
if (incompletos) {
  console.log(rojo(`  ${incompletos} negocio(s) con la copia incompleta. Míralo: falta parte de sus datos.`));
}
if (conError) {
  console.log(rojo(`  ${conError} negocio(s) sin copiar.`));
}

/* Una copia incompleta también sale con error, no solo las que fallaron.
   Esto lo ejecuta una tarea programada de madrugada y nadie lee su salida:
   lo único que se mira es si terminó bien. Avisar por pantalla de que falta
   media copia y terminar con un 0 —y encima diciendo «Todo copiado»— es
   justo la forma de fallar en silencio contra la que existe este archivo. */
if (conError || incompletos) {
  console.log('');
  process.exit(1);
}
console.log(verde(`  Todo copiado.\n`));
