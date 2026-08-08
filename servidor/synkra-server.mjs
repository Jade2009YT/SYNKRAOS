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
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes, createCipheriv, scryptSync, timingSafeEqual, createHmac, createHash } from 'node:crypto';

const PUERTO = Number(process.env.PUERTO) || 8787;
const DATOS = resolve(process.env.DATOS || './datos');
/*
   Tamaño máximo de una petición.

   Estaban en 8 MB porque un adjunto no podía pasar de 0,8 MB: con el
   almacenamiento del navegador limitado a 5 MB, no cabían archivos de verdad.
   Ahora la aplicación guarda en IndexedDB y un adjunto puede llegar a 25 MB
   (un justificante escaneado, un contrato firmado, una ficha médica), que en
   base64 son unos 34. Con el tope viejo, sincronizar uno de esos habría dado
   «petición demasiado grande» sin explicar por qué.
*/
const MAX_CUERPO = Number(process.env.MAX_CUERPO_MB || 64) * 1024 * 1024;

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
const CLAVE_CLIENTE = process.env.CLAVE_CLIENTE || '';
// Una vez al día por defecto. No se acumulan copias: cada envío SUSTITUYE al
// archivo anterior de esa sección, así que en el NAS siempre hay una sola
// copia por sección, la última. Veinte copias sueltas serían inmanejables.
const RESPALDO_CADA_MIN = Number(process.env.RESPALDO_CADA) || 1440;
const ORIGEN = process.env.ORIGEN || 'sin-nombre';

/**
 * Clave del local. La piden las tablets para sincronizar.
 *
 * Sin esto, cualquiera conectado a la wifi del negocio podía pedir «dame todo
 * lo que tengas desde el registro cero» y llevarse los nombres de los alumnos,
 * los teléfonos de las familias, las notas médicas y las nóminas. La wifi de un
 * colegio la conoce medio barrio.
 *
 * Va aparte de la clave de los respaldos a propósito: esta se queda en el
 * local y la conoce el cliente; la de los respaldos es solo de Synkra. Si un
 * empleado se lleva la del local, no se lleva las copias.
 *
 * Si no está puesta, el servidor arranca pero NO sincroniza: es mejor que la
 * instalación no funcione y se llame por teléfono que dejar los datos al aire
 * sin que nadie se entere.
 */
const CLAVE_LOCAL = process.env.CLAVE_LOCAL || '';

/** Intentos fallidos por IP, para que no se pueda ir probando claves. */
const FALLOS_MAX = 10;
const CASTIGO_MS = 15 * 60_000;
const fallos = new Map();

function bloqueada(ip) {
  const f = fallos.get(ip);
  if (!f) return false;
  if (Date.now() > f.hasta) {
    fallos.delete(ip);
    return false;
  }
  return f.intentos >= FALLOS_MAX;
}

function anotarFallo(ip) {
  const f = fallos.get(ip) || { intentos: 0, hasta: 0 };
  f.intentos += 1;
  f.hasta = Date.now() + CASTIGO_MS;
  fallos.set(ip, f);
  if (f.intentos === FALLOS_MAX) {
    console.error(`[!] ${ip}: ${FALLOS_MAX} claves falladas. Bloqueada ${CASTIGO_MS / 60000} min.`);
  }
}

/*
   ¿La dirección del respaldo va por un camino privado o por internet abierto?

   Importa porque la clave del respaldo viaja en una cabecera HTTP. Dentro de
   una VPN (Tailscale, WireGuard) o de la propia red, eso está cifrado por
   debajo y no lo ve nadie. Apuntando a una IP pública por http:// va en claro:
   cualquiera en el camino la lee y a partir de ahí puede mandar copias falsas
   al NAS. Por eso el servidor lo dice al arrancar en vez de dejarlo pasar.
*/
function caminoPrivado(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch (_) {
    return false;
  }
  if (/^https:/i.test(url)) return true; // va cifrado de todas formas
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.ts.net')) return true;
  // Rangos privados: 10.x, 192.168.x, 172.16-31.x, 127.x y el 100.64/10 de Tailscale.
  const p = host.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n))) return false;
  if (p[0] === 10 || p[0] === 127) return true;
  if (p[0] === 192 && p[1] === 168) return true;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
  if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
  return false;
}

/** Comparación en tiempo constante: comparar con === filtra la clave. */
function claveLocalValida(recibida) {
  if (!CLAVE_LOCAL || !recibida) return false;
  const a = Buffer.from(String(recibida));
  const b = Buffer.from(CLAVE_LOCAL);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * El respaldo no se guarda como un bloque único, sino troceado por secciones,
 * igual que está organizada la aplicación.
 *
 * Para qué sirve: si a un taller se le pierden las órdenes, se restaura la
 * carpeta de taller y nada más. No hace falta abrir sus ventas, ni sus
 * nóminas, ni los datos de su personal. Cuanto menos se abre, menos riesgo
 * hay y menos tiene que autorizar el cliente.
 */
const SECCIONES = {
  agenda: ['citas', 'reservas', 'servicios'],
  ventas: ['ventas'],
  inventario: ['productos'],
  cocina: ['mesas', 'pedidos', 'deliveryOrders'],
  taller: ['vehiculos', 'ordenes'],
  colegio: ['alumnos', 'clases', 'asistencias', 'calificaciones', 'recibos'],
  equipo: ['fichajes', 'descansos', 'vacaciones', 'turnos', 'nominas', 'tareas', 'contratos'],
  clientes: ['clientes'],
  mensajes: ['chatMessages', 'mensajes'],
  aparatos: ['dispositivos'],
};

/** A qué sección pertenece una colección. Lo no listado va a «otros». */
const seccionDe = (coleccion) => {
  for (const [seccion, colecciones] of Object.entries(SECCIONES)) {
    if (colecciones.includes(coleccion)) return seccion;
  }
  return 'otros';
};

/** Parte el estado de un negocio en un paquete por sección. */
function porSecciones(estado) {
  const paquetes = {};
  for (const registro of Object.values(estado.registros)) {
    const seccion = seccionDe(registro.collection);
    if (!paquetes[seccion]) paquetes[seccion] = { seq: estado.seq, registros: {} };
    paquetes[seccion].registros[`${registro.collection}:${registro.id}`] = registro;
  }
  return paquetes;
}

/**
 * La clave de cifrado se compone de DOS mitades:
 *
 *   RESPALDO_CLAVE  · la de Synkra. Está en el NAS y en el local.
 *   CLAVE_CLIENTE   · la del negocio. Solo está en el local del cliente y en
 *                     un papel que guarda el dueño.
 *
 * El NAS recibe y guarda las copias, pero NO tiene la mitad del cliente, así
 * que no puede abrirlas. Para restaurar hacen falta las dos, lo que convierte
 * «solo entro si el jefe me da permiso» en una imposibilidad matemática y no
 * en una promesa: sin llamar al dueño no hay forma de leer sus datos.
 *
 * Si el cliente no quiere esa protección, se deja `CLAVE_CLIENTE` vacía y la
 * copia se cifra solo con la mitad de Synkra.
 */
const claveDe = (synkra, cliente = '') =>
  scryptSync(cliente ? `${synkra}\u241F${cliente}` : synkra, 'synkraos-respaldo', 32);

function cifrar(texto, synkra, cliente) {
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', claveDe(synkra, cliente), iv);
  const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  const sobre = {
    v: 2,
    dosMitades: Boolean(cliente),
    iv: iv.toString('base64'),
    etiqueta: cifrador.getAuthTag().toString('base64'),
    datos: datos.toString('base64'),
  };
  // Firma con la mitad de Synkra: permite al NAS comprobar que la copia es
  // auténtica y no llegó corrupta, SIN poder leer lo que hay dentro.
  sobre.hmac = createHmac('sha256', synkra)
    .update(`${sobre.iv}|${sobre.etiqueta}|${sobre.datos}`)
    .digest('base64');
  return sobre;
}

/** Comprueba la firma del sobre. No descifra: solo valida. */
function sobreAutentico(sobre, synkra) {
  if (!sobre || !sobre.iv || !sobre.etiqueta || !sobre.datos || !sobre.hmac) return false;
  const esperado = createHmac('sha256', synkra)
    .update(`${sobre.iv}|${sobre.etiqueta}|${sobre.datos}`)
    .digest();
  const recibido = Buffer.from(String(sobre.hmac), 'base64');
  return esperado.length === recibido.length && timingSafeEqual(esperado, recibido);
}

/** Comparación en tiempo constante: una clave no se compara con `===`. */
function claveValida(recibida) {
  if (!RESPALDO_CLAVE || !recibida) return false;
  const a = Buffer.from(String(recibida));
  const b = Buffer.from(RESPALDO_CLAVE);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Cuántos días de copias fechadas se guardan. Vacío o 0 = todas.
 *
 * Por defecto no se borra nada: el disco de un NAS es barato y el respaldo que
 * hace falta es siempre el que ya no está.
 */
const GUARDAR_DIAS = Number(process.env.RESPALDO_GUARDAR_DIAS) || 0;

/** Huella de la última copia guardada de una sección, para no repetirla. */
function ultimaHuella(carpeta) {
  try {
    const copias = readdirSync(carpeta).filter((f) => f.endsWith('.json')).sort();
    if (!copias.length) return null;
    const ultima = JSON.parse(readFileSync(join(carpeta, copias[copias.length - 1]), 'utf8'));
    return ultima.huella || null;
  } catch (_) {
    return null;
  }
}

/** Tira las copias fechadas más viejas que RESPALDO_GUARDAR_DIAS. */
function limpiarHistorico(carpeta) {
  if (!GUARDAR_DIAS) return;
  const corte = Date.now() - GUARDAR_DIAS * 86_400_000;
  try {
    for (const nombre of readdirSync(carpeta)) {
      if (!nombre.endsWith('.json')) continue;
      // El nombre es la fecha ISO con los dos puntos cambiados por guiones.
      const iso = nombre.replace(/\.json$/, '').replace(/-(\d{2})-(\d{2})-(\d{3})Z$/, ':$1:$2.$3Z');
      const cuando = Date.parse(iso);
      if (Number.isFinite(cuando) && cuando < corte) unlinkSync(join(carpeta, nombre));
    }
  } catch (error) {
    console.error(`[respaldo] no se pudo limpiar el histórico: ${error.message}`);
  }
}

async function enviarRespaldo() {
  if (!RESPALDO_URL || !RESPALDO_CLAVE) return;

  const archivos = readdirSync(DATOS).filter((f) => f.endsWith('.json'));
  let enviados = 0;
  let fallos = 0;

  for (const archivo of archivos) {
    const businessId = archivo.replace(/\.json$/, '');
    let paquetes;
    try {
      paquetes = porSecciones(JSON.parse(readFileSync(join(DATOS, archivo), 'utf8')));
    } catch (error) {
      console.error(`[respaldo] ${businessId}: no se pudo leer (${error.message})`);
      continue;
    }

    for (const [seccion, contenido] of Object.entries(paquetes)) {
      try {
        const respuesta = await fetch(`${RESPALDO_URL}/respaldo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-synkra-clave': RESPALDO_CLAVE },
          body: JSON.stringify({
            origen: ORIGEN,
            businessId,
            seccion,
            at: new Date().toISOString(),
            registros: Object.keys(contenido.registros).length,
            // Un borrado no quita el registro: deja una lápida, porque si no el
            // siguiente dispositivo que sincronice lo resucitaría. Contarlas
            // como datos engaña a quien mira el registro del NAS para
            // comprobar que la copia llegó completa: «200 registros» cuando en
            // realidad el negocio se ha quedado a cero. Van aparte.
            vivos: Object.values(contenido.registros).filter((r) => r.op !== 'delete').length,
            // La huella va del contenido en claro, no del sobre: cifrar usa un
            // número al azar cada vez, así que dos sobres del mismo dato salen
            // distintos y el NAS no podría ver que no ha cambiado nada.
            huella: createHash('sha256').update(JSON.stringify(contenido)).digest('hex'),
            sobre: cifrar(JSON.stringify(contenido), RESPALDO_CLAVE, CLAVE_CLIENTE),
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!respuesta.ok) throw new Error(`respondió ${respuesta.status}`);
        enviados += 1;
      } catch (error) {
        fallos += 1;
        // Un respaldo que falla no puede parar el servicio del local: se avisa
        // y se reintenta en la siguiente vuelta.
        console.error(`[respaldo] ${businessId}/${seccion}: ${error.message}`);
      }
    }
  }

  if (enviados || fallos) {
    console.log(`[respaldo] ${enviados} secciones copiadas a ${RESPALDO_URL}${fallos ? ` · ${fallos} con error` : ''}`);
  }
  return fallos === 0;
}

/**
 * Programa el siguiente respaldo.
 *
 * Si el envío ha ido bien, se espera lo configurado (un día). Si ha fallado,
 * se reintenta en 30 minutos en lugar de esperar hasta mañana: donde la línea
 * va y viene, esperar un día entero a que vuelva significa quedarse sin copia
 * de ese día. Y si se va la luz esa noche, sin copia a secas.
 */
const REINTENTO_MIN = 30;
let temporizadorRespaldo = null;

function programarRespaldo(minutos) {
  clearTimeout(temporizadorRespaldo);
  temporizadorRespaldo = setTimeout(async () => {
    let bien = false;
    try {
      bien = await enviarRespaldo();
    } catch (error) {
      console.error(`[respaldo] error inesperado: ${error.message}`);
    }
    if (!bien) console.log(`[respaldo] se reintenta en ${REINTENTO_MIN} min`);
    programarRespaldo(bien ? RESPALDO_CADA_MIN : REINTENTO_MIN);
  }, minutos * 60_000);
  // Un temporizador pendiente no debe impedir que el proceso termine si a
  // alguien le da por pararlo.
  temporizadorRespaldo.unref?.();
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
    //
    // `x-synkra-local` tiene que estar en la lista, y faltaba. Es la cabecera
    // con la clave del negocio, o sea que va en TODAS las peticiones: sin
    // permitirla, el navegador ni llega a enviarlas. Se rechazan en el
    // preflight, antes de salir. Desde una tablet con la app instalada —que
    // es otra dirección que la del NAS— no habría sincronizado ninguna.
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, x-synkra-local',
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
    const ipOrigen = req.socket.remoteAddress || 'desconocida';

    /*
       El freno anti-fuerza-bruta va aquí también, y es MÁS importante que en
       /sync: /sync solo lo ve la wifi del local, mientras que este es el que
       se asoma a internet para recibir las copias de los clientes. Estaba
       exactamente al revés: el endpoint expuesto era el único sin freno, y
       alguien podía ir probando claves toda la noche sin coste.
    */
    if (bloqueada(ipOrigen)) {
      return json(res, 429, { error: 'Demasiados intentos. Prueba en un rato.' });
    }
    if (!RESPALDO_CLAVE) {
      return json(res, 403, { error: 'Este servidor no acepta respaldos' });
    }
    if (!claveValida(req.headers['x-synkra-clave'])) {
      anotarFallo(ipOrigen);
      return json(res, 401, { error: 'Clave incorrecta' });
    }

    let cuerpo;
    try {
      cuerpo = await leerCuerpo(req);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }

    const { origen, businessId, seccion = 'todo', sobre, at, registros, vivos, huella } = cuerpo;
    if (!origen || !businessId || !sobre) {
      return json(res, 400, { error: 'Faltan datos del respaldo' });
    }

    // El NAS ya no descifra: con el reparto en dos mitades no tiene la del
    // cliente y no podría aunque quisiera. Lo que sí comprueba es la firma,
    // que le dice que la copia es auténtica y llegó entera.
    if (!sobreAutentico(sobre, RESPALDO_CLAVE)) {
      console.error(`[respaldo] sobre no auténtico o corrupto de ${origen}`);
      return json(res, 400, { error: 'La copia no es auténtica o llegó dañada' });
    }

    try {
      // Una carpeta por negocio y un archivo por sección: restaurar «los
      // vehículos del taller» no obliga a abrir el resto de sus datos.
      const limpio = (texto) => String(texto).replace(/[^\w.-]/g, '_');
      const carpeta = join(DATOS, 'respaldos', limpio(origen), limpio(businessId));
      mkdirSync(carpeta, { recursive: true });

      const cuerpo = JSON.stringify({ at, businessId, origen, seccion, registros, vivos, huella, sobre }, null, 2);

      // El último respaldo siempre en el mismo sitio: es lo que se lee para
      // restaurar y no hay que buscar cuál es el más nuevo.
      const destino = join(carpeta, `${limpio(seccion)}.json`);
      writeFileSync(`${destino}.tmp`, cuerpo, 'utf8');
      renameSync(`${destino}.tmp`, destino);

      /*
         Y además una copia fechada que no se pisa nunca.

         Hasta ahora cada respaldo sobreescribía el anterior: solo existía el
         último. Eso deja sin defensa justo el caso que más miedo da, que no es
         perder el aparato (para eso basta el último) sino que alguien borre
         doscientos alumnos y nadie lo note hasta la semana siguiente. Para
         entonces el respaldo bueno ya estaba pisado.

         Un NAS de 16 TB aguanta el histórico completo sin notarlo: un colegio
         de 500 alumnos son unos 38 MB por copia, así que cinco años de copias
         diarias son 69 GB, el 0,4 % del disco. Si aun así hiciera falta
         recortar, RESPALDO_GUARDAR_DIAS pone un tope en días.
      */
      const historia = join(carpeta, 'historico', limpio(seccion));
      mkdirSync(historia, { recursive: true });

      // Guardar cada día una copia idéntica no protege de nada y llena el
      // disco: en vacaciones los datos de un colegio no cambian. Si la huella
      // repite la de la última copia, no se guarda otra.
      const ultima = ultimaHuella(historia);
      if (huella && ultima === huella) {
        console.log(`[respaldo] ${origen}/${businessId}/${seccion} · sin cambios desde la última copia`);
      } else {
        const sello = String(at).replace(/[:.]/g, '-');
        const copia = join(historia, `${sello}.json`);
        writeFileSync(`${copia}.tmp`, cuerpo, 'utf8');
        renameSync(`${copia}.tmp`, copia);
        limpiarHistorico(historia);
      }

      const tam = Math.round(Buffer.from(sobre.datos, 'base64').length / 1024);
      const lapidas = Number.isFinite(vivos) ? registros - vivos : 0;
      console.log(
        `[respaldo] ${origen}/${businessId}/${seccion} · ${Number.isFinite(vivos) ? vivos : registros || '?'} registros` +
          `${lapidas ? ` (+${lapidas} borrados)` : ''} · ${tam} KB`
      );
      return json(res, 200, { ok: true });
    } catch (error) {
      console.error('[respaldo] no se pudo guardar:', error.message);
      return json(res, 500, { error: 'No se pudo guardar la copia' });
    }
  }

  if (req.method === 'POST' && req.url === '/sync') {
    const ip = req.socket.remoteAddress || 'desconocida';

    if (bloqueada(ip)) {
      return json(res, 429, { error: 'Demasiados intentos. Prueba en un rato.' });
    }
    if (!CLAVE_LOCAL) {
      console.error('[!] Rechazada una sincronización: falta CLAVE_LOCAL. Ver LEEME.md');
      return json(res, 503, {
        error: 'Este servidor no tiene clave configurada y no puede sincronizar. Avisa a Synkra.',
      });
    }
    if (!claveLocalValida(req.headers['x-synkra-local'])) {
      anotarFallo(ip);
      return json(res, 401, { error: 'Clave del servidor incorrecta.' });
    }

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
      // La hora del servidor viaja en cada respuesta. Es el único reloj fiable
      // de la red del cliente: las tablets baratas pierden la hora en cuanto
      // se quedan sin batería, y una tablet con el reloj adelantado envenena
      // la sincronización, porque «gana el más reciente» le da la razón
      // siempre. Con esto la tablet se da cuenta y avisa.
      return json(res, 200, { ...resultado, hora: new Date().toISOString() });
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

  if (CLAVE_LOCAL) {
    console.log('  Clave del local: configurada. Las tablets tienen que llevarla.\n');
  } else {
    console.error('  ┌───────────────────────────────────────────────────────────────┐');
    console.error('  │  FALTA LA CLAVE DEL LOCAL · no se puede sincronizar           │');
    console.error('  │                                                               │');
    console.error('  │  Sin ella, cualquiera en esta wifi podría pedir todos los      │');
    console.error('  │  datos del negocio. El servidor rechaza las peticiones.        │');
    console.error('  │                                                               │');
    console.error('  │  Arráncalo con una clave, por ejemplo:                         │');
    console.error(`  │    CLAVE_LOCAL="${randomBytes(9).toString('base64url')}" node synkra-server.mjs`.padEnd(68) + '│');
    console.error('  │                                                               │');
    console.error('  │  Y ponla en cada tablet: Ajustes → Sincronización.             │');
    console.error('  └───────────────────────────────────────────────────────────────┘\n');
  }
  if (RESPALDO_URL && RESPALDO_CLAVE) {
    console.log(`  Respaldo remoto: ${RESPALDO_URL} cada ${RESPALDO_CADA_MIN} min`);
    console.log(
      CLAVE_CLIENTE
        ? '  Cifrado con DOS claves: hará falta la del cliente para restaurar'
        : '  Cifrado solo con la clave de Synkra'
    );
    console.log(`  Si un envío falla, se reintenta a los ${REINTENTO_MIN} min`);
    if (caminoPrivado(RESPALDO_URL)) {
      console.log('  Camino privado (VPN o red local): la clave viaja cifrada\n');
    } else {
      console.error('');
      console.error('  ┌───────────────────────────────────────────────────────────────┐');
      console.error('  │  EL RESPALDO VA POR INTERNET ABIERTO Y SIN CIFRAR             │');
      console.error('  │                                                               │');
      console.error('  │  La clave del respaldo viaja en claro en cada envío: quien     │');
      console.error('  │  esté en el camino la lee y podrá mandar copias falsas al NAS. │');
      console.error('  │                                                               │');
      console.error('  │  Arréglalo de una de estas dos formas:                         │');
      console.error('  │   1 · (recomendado) VPN entre el local y el NAS, y apunta      │');
      console.error('  │       RESPALDO_URL a la dirección de la VPN. Sin abrir puertos.│');
      console.error('  │   2 · Pon el NAS detrás de https:// con certificado.           │');
      console.error('  │                                                               │');
      console.error('  │  Cómo hacerlo, paso a paso: servidor/CONECTAR-NAS.md           │');
      console.error('  └───────────────────────────────────────────────────────────────┘\n');
    }
    programarRespaldo(20 / 60); // el primero, a los 20 segundos de arrancar
  } else if (RESPALDO_CLAVE) {
    console.log('  Modo receptor de respaldos: activo\n');
  }

  console.log('  Para pararlo: Ctrl+C\n');
});
