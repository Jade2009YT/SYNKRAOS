/* ==========================================================================
   SynkraOS · el sobre de respaldo

   La pieza común a los tres programas que tocan una copia de seguridad:

     · synkra-server.mjs  la escribe (en el local del cliente) y la recibe
                          (en el NAS)
     · recolector.mjs     la escribe, pero leyendo de Supabase en vez de disco
     · restaurar.mjs      la abre

   ------------------------------------------------------------------------
   POR QUÉ ESTO ESTÁ AQUÍ Y NO COPIADO EN CADA UNO

   Estaba copiado, y por eso existe este archivo. `claveDe` vivía dos veces
   —una en el servidor y otra en la herramienta de restaurar— con la misma
   fórmula escrita de dos maneras (escapada en una, con el carácter literal
   en la otra). Mientras las dos digan lo mismo no pasa nada.

   El día que no: el NAS sigue aceptando y guardando copias tan ricamente
   —él solo comprueba la firma, no descifra— y el fallo no aparece hasta que
   alguien intenta RESTAURAR. O sea, el día del incendio, que es el único día
   en que esto importa. Una copia que no se puede abrir es exactamente igual
   de útil que no tener copia, y encima da tranquilidad mientras tanto.

   Con una tercera copia en el recolector la probabilidad de que se separen
   deja de ser teórica. Así que hay un solo sitio donde está escrito.
   ========================================================================== */

import { randomBytes, createCipheriv, createDecipheriv, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

/**
 * El respaldo no se guarda como un bloque único, sino troceado por secciones,
 * igual que está organizada la aplicación.
 *
 * Para qué sirve: si a un taller se le pierden las órdenes, se restaura la
 * carpeta de taller y nada más. No hace falta abrir sus ventas, ni sus
 * nóminas, ni los datos de su personal. Cuanto menos se abre, menos riesgo
 * hay y menos tiene que autorizar el cliente.
 */
export const SECCIONES = {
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
export const seccionDe = (coleccion) => {
  for (const [seccion, colecciones] of Object.entries(SECCIONES)) {
    if (colecciones.includes(coleccion)) return seccion;
  }
  return 'otros';
};

/**
 * Parte el estado de un negocio en un paquete por sección.
 *
 * `estado` es `{ seq, registros: { 'coleccion:id': registro } }`, que es
 * como lo guarda el servidor del local en su archivo por negocio y como lo
 * reconstruye el recolector a partir de lo que baja de Supabase.
 */
export function porSecciones(estado) {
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
 *   RESPALDO_CLAVE  · la de Synkra. Está en el NAS y en quien hace la copia.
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
 *
 * El separador es U+241F (␟). Va escapado a propósito: escrito como carácter
 * literal, un editor que guarde en otra codificación cambiaría la clave sin
 * que se note hasta el día de restaurar.
 */
export const claveDe = (synkra, cliente = '') =>
  scryptSync(cliente ? `${synkra}\u241F${cliente}` : synkra, 'synkraos-respaldo', 32);

/** Cierra el sobre: cifra el contenido y lo firma. */
export function cifrar(texto, synkra, cliente) {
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
export function sobreAutentico(sobre, synkra) {
  if (!sobre || !sobre.iv || !sobre.etiqueta || !sobre.datos || !sobre.hmac) return false;
  const esperado = createHmac('sha256', synkra)
    .update(`${sobre.iv}|${sobre.etiqueta}|${sobre.datos}`)
    .digest();
  const recibido = Buffer.from(String(sobre.hmac), 'base64');
  return esperado.length === recibido.length && timingSafeEqual(esperado, recibido);
}

/**
 * Abre el sobre. Hacen falta las dos mitades si se cerró con las dos.
 *
 * Devuelve el texto en claro. Si la clave no es la buena, AES-GCM falla al
 * comprobar su etiqueta y esto lanza: no hay forma de descifrar «a medias»
 * ni de obtener basura silenciosamente.
 */
export function descifrar(sobre, synkra, cliente = '') {
  const descifrador = createDecipheriv(
    'aes-256-gcm',
    claveDe(synkra, cliente),
    Buffer.from(sobre.iv, 'base64')
  );
  descifrador.setAuthTag(Buffer.from(sobre.etiqueta, 'base64'));
  return Buffer.concat([
    descifrador.update(Buffer.from(sobre.datos, 'base64')),
    descifrador.final(),
  ]).toString('utf8');
}

/* ==========================================================================
   Guardar un sobre en una carpeta de respaldos.

   Lo usan el receptor del NAS (`synkra-server.mjs`) y el recolector de
   Supabase (`recolector.mjs`) cuando escribe directamente en una carpeta —el
   caso de un NAS que no puede ejecutar Node, como un Synology de gama J—. Es
   una sola implementación a propósito: el formato en disco tiene que ser
   idéntico venga de donde venga, porque es lo que abre `restaurar.mjs`. Si
   hubiera dos copias y se separaran, unas copias no se podrían restaurar y no
   se sabría hasta el día del incendio.

   El árbol que deja:

     <base>/respaldos/<origen>/<negocio>/<seccion>.json         ← la última
     <base>/respaldos/<origen>/<negocio>/historico/<seccion>/<sello>.json
   ========================================================================== */

const limpioNombre = (texto) => String(texto).replace(/[^\w.-]/g, '_');

/** Huella de la última copia fechada de una sección, para no repetirla. */
export function ultimaHuella(carpeta) {
  try {
    const copias = readdirSync(carpeta).filter((f) => f.endsWith('.json')).sort();
    if (!copias.length) return null;
    const ultima = JSON.parse(readFileSync(join(carpeta, copias[copias.length - 1]), 'utf8'));
    return ultima.huella || null;
  } catch (_) {
    return null;
  }
}

/** Tira las copias fechadas más viejas que `guardarDias`. 0 = guardarlas todas. */
export function limpiarHistorico(carpeta, guardarDias = 0) {
  if (!guardarDias) return;
  const corte = Date.now() - guardarDias * 86_400_000;
  try {
    for (const nombre of readdirSync(carpeta)) {
      if (!nombre.endsWith('.json')) continue;
      // El nombre es la fecha ISO con los dos puntos y el punto cambiados por guiones.
      const iso = nombre.replace(/\.json$/, '').replace(/-(\d{2})-(\d{2})-(\d{3})Z$/, ':$1:$2.$3Z');
      const cuando = Date.parse(iso);
      if (Number.isFinite(cuando) && cuando < corte) unlinkSync(join(carpeta, nombre));
    }
  } catch (error) {
    console.error(`[respaldo] no se pudo limpiar el histórico: ${error.message}`);
  }
}

/**
 * Escribe un sobre en el árbol de respaldos: la última copia de la sección y,
 * si el contenido cambió respecto a la anterior, una copia fechada más.
 *
 * `cuerpo` es lo que se guarda tal cual en el archivo:
 *   { at, businessId, origen, seccion, registros, vivos, huella, sobre }
 *
 * Escritura atómica (a un `.tmp` y luego renombrar): un corte de luz a mitad
 * no deja un archivo de respaldo a medias, que sería peor que no tenerlo.
 *
 * Devuelve `{ fechada }`: si guardó una copia nueva en el histórico o si la
 * descartó por ser idéntica a la última (en vacaciones, un colegio no cambia).
 */
export function guardarSobreEnCarpeta(baseDir, cuerpo, { guardarDias = 0 } = {}) {
  // Un sobre sin `at` dejaría la copia fechada como `undefined.json`: siempre
  // la misma, pisándose, y sin poder podarse (Date.parse('undefined') es NaN).
  // Antes que eso, se le pone la hora de ahora.
  if (!cuerpo.at) cuerpo = { ...cuerpo, at: new Date().toISOString() };

  const carpeta = join(baseDir, 'respaldos', limpioNombre(cuerpo.origen), limpioNombre(cuerpo.businessId));
  mkdirSync(carpeta, { recursive: true });

  const texto = JSON.stringify(cuerpo, null, 2);
  const seccion = limpioNombre(cuerpo.seccion || 'todo');

  // La última siempre en el mismo sitio: es lo que se lee para restaurar sin
  // tener que buscar cuál es la más nueva.
  const destino = join(carpeta, `${seccion}.json`);
  writeFileSync(`${destino}.tmp`, texto, 'utf8');
  renameSync(`${destino}.tmp`, destino);

  // Y una copia fechada que no se pisa nunca, salvo que sea idéntica a la
  // última: guardar cada día la misma copia no protege de nada y llena disco.
  const historia = join(carpeta, 'historico', seccion);
  mkdirSync(historia, { recursive: true });
  if (cuerpo.huella && ultimaHuella(historia) === cuerpo.huella) {
    return { fechada: false };
  }
  const sello = String(cuerpo.at).replace(/[:.]/g, '-');
  const copia = join(historia, `${sello}.json`);
  writeFileSync(`${copia}.tmp`, texto, 'utf8');
  renameSync(`${copia}.tmp`, copia);
  limpiarHistorico(historia, guardarDias);
  return { fechada: true };
}
