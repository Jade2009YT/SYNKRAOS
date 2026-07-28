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

const PUERTO = Number(process.env.PUERTO) || 8787;
const DATOS = resolve(process.env.DATOS || './datos');
const MAX_CUERPO = 8 * 1024 * 1024; // 8 MB por petición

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
  console.log('  Para pararlo: Ctrl+C\n');
});
