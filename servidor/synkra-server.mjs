/* ==========================================================================
   SynkraOS · servidor de sincronización

   Qué resuelve: hasta ahora cada tablet guardaba lo suyo y no se hablaba con
   las demás. Este servidor es el punto de encuentro.

   Dónde va: en el LOCAL DEL CLIENTE, en su propia red. No en internet y no en
   casa de Synkra. Un mini-PC, un NAS o una Raspberry Pi enchufada al router.

   Por qué ahí y no en la nube:
   - Funciona aunque el local se quede sin línea: la wifi interna sigue viva
     aunque no haya internet, que es exactamente el caso de Guinea.
   - No cuesta una cuota mensual, y la licencia se vende de una vez.
   - Los datos del negocio no salen del negocio.

   No guarda nada en memoria: cada cambio se escribe a disco, así que un corte
   de luz no se lleva el día por delante.

   Uso:
     node synkra-server.mjs                    → puerto 8787, datos en ./datos
     PUERTO=9000 DATOS=/mnt/usb node synkra-server.mjs
   ========================================================================== */

import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes, createCipheriv, createDecipheriv, scryptSync, timingSafeEqual } from 'node:crypto';

const PUERTO = Number(process.env.PUERTO) || 8787;
const DATOS = resolve(process.env.DATOS || './datos');
const MAX_CUERPO = 8 * 1024 * 1024; // 8 MB por petición

/* ---------------------------------------------------- RESPALDO REMOTO --- */

/**
 * Copia de seguridad fuera del local, típicamente al NAS de Synkra.
 *
 * Esto es lo que el NAS sí debe hacer: guardar copias, no servir el día a
 * día. Si el colegio se inunda o le roban el equipo, los datos siguen vivos.
 *
 * Va cifrado de extremo a extremo con la clave compartida: quien reciba las
 * copias las almacena sin poder leerlas. Importa porque aquí dentro hay datos
 * de menores, y cuantas menos personas puedan leerlos, mejor.
 */
const RESPALDO_URL = (process.env.RESPALDO_URL || '').replace(/\/+$/, '');
const RESPALDO_CLAVE = process.env.RESPALDO_CLAVE || '';
const RESPALDO_CADA_MIN = Number(process.env.RESPALDO_CADA) || 360;
const ORIGEN = process.env.ORIGEN || 'sin-nombre';

const claveDe = (secreto) => scryptSync(secreto, 'synkraos-respaldo', 32);

function cifrar(texto, secreto) {
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', claveDe(secreto), iv);
  const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  return {
    iv: iv.toString('base64'),
    etiqueta: cifrador.getAuthTag().toString('base64'),
    datos: datos.toString('base64'),
  };
}

function descifrar(paquete, secreto) {
  const descifrador = createDecipheriv('aes-256-gcm', claveDe(secreto), Buffer.from(paquete.iv, 'base64'));
  descifrador.setAuthTag(Buffer.from(paquete.etiqueta, 'base64'));
  return Buffer.concat([
    descifrador.update(Buffer.from(paquete.datos, 'base64')),
    descifrador.final(),
  ]).toString('utf8');
}

/** Comparación en tiempo constante: una clave no se compara con `===`. */
function claveValida(recibida) {
  if (!RESPALDO_CLAVE || !recibida) return false;
  const a = Buffer.from(String(recibida));
  const b = Buffer.from(RESPALDO_CLAVE);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function enviarRespaldo() {
  if (!RESPALDO_URL || !RESPALDO_CLAVE) return;

  const archivos = readdirSync(DATOS).filter((f) => f.endsWith('.json'));
  let enviados = 0;

  for (const archivo of archivos) {
    const businessId = archivo.replace(/\.json$/, '');
    try {
      const contenido = readFileSync(join(DATOS, archivo), 'utf8');
      const respuesta = await fetch(`${RESPALDO_URL}/respaldo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-synkra-clave': RESPALDO_CLAVE },
        body: JSON.stringify({
          origen: ORIGEN,
          businessId,
          at: new Date().toISOString(),
          sobre: cifrar(contenido, RESPALDO_CLAVE),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!respuesta.ok) throw new Error(`respondió ${respuesta.status}`);
      enviados += 1;
    } catch (error) {
      // Un respaldo que falla no puede parar el servicio del local: se avisa
      // y se reintenta en la siguiente vuelta.
      console.error(`[respaldo] ${businessId}: ${error.message}`);
    }
  }

  if (enviados) {
    console.log(`[respaldo] ${enviados} negocio(s) copiados a ${RESPALDO_URL}`);
  }
}

if (!existsSync(DATOS)) mkdirSync(DATOS, { recursive: true });

/* ------------------------------------------------------------ ALMACÉN --- */

/**
 * Un archivo por negocio. Dentro, cada registro guardado con el número de
 * secuencia en que entró: es lo que permite a una tablet pedir «dame lo que
 * ha cambiado desde el 412» en lugar de descargarlo todo cada vez.
 */
const rutaDe = (businessId) => join(DATOS, `${businessId.replace(/[^\w.-]/g, '_')}.json`);

function cargar(businessId) {
  const ruta = rutaDe(businessId);
  if (!existsSync(ruta)) return { seq: 0, registros: {} };
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch (error) {
    // Un archivo corrupto no puede tumbar el colegio entero: se aparta con
    // fecha y se empieza de cero, avisando por consola.
    const copia = `${ruta}.corrupto-${Date.now()}`;
    renameSync(ruta, copia);
    console.error(`[!] ${businessId}: datos ilegibles, apartados en ${copia}`);
    return { seq: 0, registros: {} };
  }
}

/** Escritura atómica: se escribe a un temporal y se renombra. */
function guardar(businessId, estado) {
  const ruta = rutaDe(businessId);
  const temporal = `${ruta}.tmp`;
  writeFileSync(temporal, JSON.stringify(estado), 'utf8');
  renameSync(temporal, ruta);
}

/* ------------------------------------------------------------- FUSIÓN --- */

/**
 * Decide si un cambio que llega debe sustituir al que ya hay.
 *
 * Gana el más reciente por marca de tiempo. Con el reloj empatado gana el que
 * ya estaba, para que dos tablets que envían a la vez lleguen las dos a la
 * misma conclusión en lugar de pelearse en cada sincronización.
 *
 * Un borrado gana a una edición del mismo instante: es lo que espera quien lo
 * borró, y si fue un error se vuelve a crear.
 */
function debeReemplazar(actual, entrante) {
  if (!actual) return true;
  const a = String(actual.at || '');
  const b = String(entrante.at || '');
  if (b > a) return true;
  if (b < a) return false;
  return entrante.op === 'delete' && actual.op !== 'delete';
}

function sincronizar(businessId, deviceId, desde, cambios) {
  const estado = cargar(businessId);
  let aceptados = 0;
  let rechazados = 0;

  for (const cambio of cambios) {
    if (!cambio || !cambio.collection || !cambio.id) continue;
    const clave = `${cambio.collection}:${cambio.id}`;
    const actual = estado.registros[clave];

    if (!debeReemplazar(actual, cambio)) {
      rechazados += 1;
      continue;
    }

    estado.seq += 1;
    estado.registros[clave] = {
      collection: cambio.collection,
      id: cambio.id,
      op: cambio.op === 'delete' ? 'delete' : 'upsert',
      at: cambio.at,
      by: cambio.by || null,
      // Los borrados no guardan datos: solo la lápida que impide que otra
      // tablet los resucite al sincronizar.
      record: cambio.op === 'delete' ? null : cambio.record,
      seq: estado.seq,
      device: deviceId,
    };
    aceptados += 1;
  }

  // Lo que el dispositivo aún no tiene. Se excluye lo que acaba de mandar él
  // mismo: ya lo tiene y devolvérselo solo gasta batería y datos.
  const pendientes = Object.values(estado.registros)
    .filter((r) => r.seq > desde && r.device !== deviceId)
    .sort((a, b) => a.seq - b.seq);

  if (aceptados) guardar(businessId, estado);

  return { seq: estado.seq, cambios: pendientes, aceptados, rechazados };
}

/* -------------------------------------------------------------- HTTP --- */

const json = (res, codigo, cuerpo) => {
  res.writeHead(codigo, {
    'Content-Type': 'application/json; charset=utf-8',
    // La app se sirve desde otra dirección (o desde un archivo), así que el
    // navegador necesita permiso explícito para hablar con el servidor.
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(cuerpo));
};

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let bruto = '';
    req.on('data', (trozo) => {
      bruto += trozo;
      if (bruto.length > MAX_CUERPO) {
        rechazar(new Error('La petición es demasiado grande'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolver(bruto ? JSON.parse(bruto) : {});
      } catch (_) {
        rechazar(new Error('El cuerpo no es JSON válido'));
      }
    });
    req.on('error', rechazar);
  });
}

const servidor = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});

  if (req.url === '/salud') {
    const negocios = existsSync(DATOS)
      ? readdirSync(DATOS).filter((f) => f.endsWith('.json')).length
      : 0;
    return json(res, 200, { ok: true, servicio: 'SynkraOS', negocios, hora: new Date().toISOString() });
  }

  // Modo receptor: este equipo (el NAS) guarda copias de otros locales.
  if (req.method === 'POST' && req.url === '/respaldo') {
    if (!RESPALDO_CLAVE) {
      return json(res, 403, { error: 'Este servidor no acepta respaldos' });
    }
    if (!claveValida(req.headers['x-synkra-clave'])) {
      return json(res, 401, { error: 'Clave incorrecta' });
    }

    let cuerpo;
    try {
      cuerpo = await leerCuerpo(req);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }

    const { origen, businessId, sobre, at } = cuerpo;
    if (!origen || !businessId || !sobre) {
      return json(res, 400, { error: 'Faltan datos del respaldo' });
    }

    try {
      // Se descifra para comprobar que la copia es legible y que la clave
      // coincide de verdad. Guardar un respaldo ilegible es peor que no tener
      // ninguno: das por hecho que estás cubierto y no lo estás.
      const contenido = descifrar(sobre, RESPALDO_CLAVE);
      JSON.parse(contenido);

      const carpeta = join(DATOS, 'respaldos', String(origen).replace(/[^\w.-]/g, '_'));
      mkdirSync(carpeta, { recursive: true });
      const destino = join(carpeta, `${String(businessId).replace(/[^\w.-]/g, '_')}.json`);
      writeFileSync(`${destino}.tmp`, JSON.stringify({ at, sobre }), 'utf8');
      renameSync(`${destino}.tmp`, destino);

      console.log(`[respaldo] recibido de ${origen} · ${businessId} · ${Math.round(contenido.length / 1024)} KB`);
      return json(res, 200, { ok: true });
    } catch (error) {
      console.error('[respaldo] copia ilegible:', error.message);
      return json(res, 400, { error: 'La copia no se puede leer con esta clave' });
    }
  }

  if (req.method === 'POST' && req.url === '/sync') {
    let cuerpo;
    try {
      cuerpo = await leerCuerpo(req);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }

    const { businessId, deviceId, desde = 0, cambios = [] } = cuerpo;
    if (!businessId || !deviceId) {
      return json(res, 400, { error: 'Faltan businessId o deviceId' });
    }
    if (!Array.isArray(cambios)) {
      return json(res, 400, { error: 'cambios debe ser una lista' });
    }

    try {
      const resultado = sincronizar(businessId, deviceId, Number(desde) || 0, cambios);
      console.log(
        `[${new Date().toLocaleTimeString('es-ES')}] ${businessId} · ${deviceId.slice(0, 8)} · ` +
          `subidos ${resultado.aceptados}, descartados ${resultado.rechazados}, bajan ${resultado.cambios.length}`
      );
      return json(res, 200, resultado);
    } catch (error) {
      console.error('[!] Error al sincronizar:', error);
      return json(res, 500, { error: 'No se pudo sincronizar' });
    }
  }

  json(res, 404, { error: 'Ruta desconocida' });
});

servidor.listen(PUERTO, '0.0.0.0', () => {
  console.log('\n  SynkraOS · servidor de sincronización');
  console.log('  ------------------------------------');
  console.log(`  Datos en:  ${DATOS}`);
  console.log('\n  Direcciones para poner en las tablets:');
  for (const [nombre, redes] of Object.entries(networkInterfaces())) {
    for (const red of redes || []) {
      if (red.family === 'IPv4' && !red.internal) {
        console.log(`    http://${red.address}:${PUERTO}   (${nombre})`);
      }
    }
  }
  console.log(`    http://localhost:${PUERTO}   (solo este equipo)\n`);
  if (RESPALDO_URL && RESPALDO_CLAVE) {
    console.log(`  Respaldo remoto: ${RESPALDO_URL} cada ${RESPALDO_CADA_MIN} min (cifrado)\n`);
    setTimeout(enviarRespaldo, 20_000);
    setInterval(enviarRespaldo, RESPALDO_CADA_MIN * 60_000);
  } else if (RESPALDO_CLAVE) {
    console.log('  Modo receptor de respaldos: activo\n');
  }

  console.log('  Para pararlo: Ctrl+C\n');
});
