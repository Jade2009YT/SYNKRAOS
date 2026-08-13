/* ==========================================================================
   ¿Está la app bien conectada a Supabase?

   No hace falta la cuenta de Supabase para responder a eso, y conviene
   entender por qué: lo que puede estar mal es el CONTRATO entre las tres
   piezas, y las tres están aquí dentro.

     1. `js/sync.js`      · lo que la app envía y las cabeceras que pone
     2. `supabase/functions/sincronizar/index.ts` · lo que la función espera
        y lo que devuelve
     3. `supabase/esquema.sql` · las tablas y columnas que la función usa

   Un desajuste entre cualquiera de las dos parejas no da error hasta que hay
   un cliente delante: la app manda `businessId` y la función lee `negocio`,
   o la función escribe en una columna que el esquema no tiene. Eso es lo que
   se comprueba aquí.

   Se levanta un remedo de la función que exige EXACTAMENTE lo mismo que la
   de verdad —la ruta `/functions/v1/sincronizar`, la `apikey`, el
   `Authorization: Bearer` y la clave del negocio— y se hace sincronizar a
   dos aparatos contra él. Si la app se dejara una cabecera, aquí se ve.

   Lo que esto NO comprueba, y hay que decirlo: que el proyecto de Supabase
   esté creado, que la función esté desplegada y que las tablas existan de
   verdad allí. Eso solo se sabe apuntando a la cuenta real.
   ========================================================================== */

import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { chromium } from 'playwright';
import { RAIZ, ejecutable, paso, fin, puertoLibre } from './ayuda.mjs';

const ANON = 'anon-de-mentira-pero-con-pinta-de-jwt';
const CLAVE_NEGOCIO = 'la-clave-del-restaurante';

/* ==================================================================== */
/* 1. QUE LA FUNCIÓN Y EL ESQUEMA HABLEN DE LAS MISMAS TABLAS           */
/* ==================================================================== */

const funcion = readFileSync(join(RAIZ, 'supabase/functions/sincronizar/index.ts'), 'utf8');
const esquema = readFileSync(join(RAIZ, 'supabase/esquema.sql'), 'utf8');

/* Las tablas que la función toca: `.from('loquesea')`. */
const tablasUsadas = [...new Set([...funcion.matchAll(/\.from\(['"]([a-z_]+)['"]\)/g)].map((m) => m[1]))];
const tablasCreadas = [...esquema.matchAll(/create table if not exists ([a-z_]+)/g)].map((m) => m[1]);

const tablasQueFaltan = tablasUsadas.filter((t) => !tablasCreadas.includes(t));
paso('la función solo usa tablas que el esquema crea', tablasQueFaltan.length === 0,
  tablasQueFaltan.length ? `faltan: ${tablasQueFaltan.join(', ')}` : tablasUsadas.join(', '));

/* Y las funciones SQL que llama con `.rpc(...)`. */
const rpcUsadas = [...new Set([...funcion.matchAll(/\.rpc\(['"]([a-z_]+)['"]/g)].map((m) => m[1]))];
const rpcCreadas = [...esquema.matchAll(/create or replace function ([a-z_]+)/gi)].map((m) => m[1].toLowerCase());
const rpcQueFaltan = rpcUsadas.filter((f) => !rpcCreadas.includes(f));
paso('y solo llama a funciones SQL que existen', rpcQueFaltan.length === 0,
  rpcQueFaltan.length ? `faltan: ${rpcQueFaltan.join(', ')}` : rpcUsadas.join(', '));

/* Las columnas de `cambios`, que es donde va todo el dato. */
const columnasCambios = (esquema.match(/create table if not exists cambios \(([\s\S]*?)\n\);/) || [])[1] || '';
const escribeCambios = [...funcion.matchAll(/^\s{8}([a-z_]+):/gm)].map((m) => m[1]);
const columnasQueFaltan = [...new Set(escribeCambios)].filter((c) => !columnasCambios.includes(c));
paso('lo que la función escribe cabe en la tabla `cambios`', columnasQueFaltan.length === 0,
  columnasQueFaltan.length ? `no existen: ${columnasQueFaltan.join(', ')}` : `${new Set(escribeCambios).size} columnas`);

/* EL NOMBRE DE LA FUNCIÓN, QUE TIENE QUE SER EL MISMO EN CUATRO SITIOS.

   Forma parte de la dirección, así que si la app pide uno y en Supabase hay
   otro, sale un 404 y no sincroniza nada. Aquí se comprueban los cuatro a la
   vez: lo que la app pide, cómo se llama la carpeta, lo que declara el
   `config.toml` y lo que dicen las instrucciones.

   Justo aquí salió el fallo: la app pedía `sync` —lo derivaba de la ruta— y
   la función se llama `sincronizar`. */
{
  const sync = readFileSync(join(RAIZ, 'js/sync.js'), 'utf8');
  const config = readFileSync(join(RAIZ, 'supabase/config.toml'), 'utf8');
  const leeme = readFileSync(join(RAIZ, 'supabase/LEEME.md'), 'utf8');

  const pideLaApp = (sync.match(/const funcion = '([a-z_]+)'/) || [])[1] || '';
  const enConfig = (config.match(/\[functions\.([a-z_]+)\]/) || [])[1] || '';
  const hayCarpeta = existsSync(join(RAIZ, `supabase/functions/${pideLaApp}/index.ts`));

  paso('la app pide una función con nombre fijo, no derivado de la ruta',
    Boolean(pideLaApp), pideLaApp || 'lo sigue derivando de la ruta');
  paso('y ese nombre es el de la carpeta que se despliega', hayCarpeta,
    `supabase/functions/${pideLaApp}/`);
  paso('el config.toml declara esa misma función', enConfig === pideLaApp,
    `config dice «${enConfig}», la app pide «${pideLaApp}»`);
  paso('y las instrucciones mandan ponerle ese nombre',
    leeme.includes(`**\`${pideLaApp}\`**`) || leeme.includes(`deploy ${pideLaApp}`), pideLaApp);
  paso('la función se despliega sin verificar JWT, que es lo que espera la app',
    /verify_jwt\s*=\s*false/.test(config),
    'aquí autoriza la clave del negocio, no Supabase');
}

/* Y que las tablas estén cerradas de verdad.

   La clave pública de Supabase («anon») va DENTRO de la aplicación, así que
   la tiene cualquiera que abra el código: es pública de verdad. Lo único que
   impide que con ella se lea la base entera es que las tablas tengan RLS
   activado y ninguna política que deje pasar. La Edge Function no se ve
   afectada porque entra con la clave de servicio.

   Un `create policy ... using (true)` metido un día con prisa abriría los
   datos de todos los negocios a cualquiera, y no daría ningún error: todo
   seguiría funcionando igual. Por eso se vigila aquí. */
const sinRls = tablasCreadas.filter(
  (t) => !new RegExp(`alter table\\s+${t}\\s+enable row level security`).test(esquema)
);
paso('las tres tablas tienen RLS activado', sinRls.length === 0,
  sinRls.length ? `sin proteger: ${sinRls.join(', ')}` : tablasCreadas.join(', '));

const politicas = [...esquema.matchAll(/create policy/gi)];
paso('y ninguna política abre la puerta a la clave pública', politicas.length === 0,
  politicas.length ? `${politicas.length} políticas: revisar que no dejen leer con la anon` : 'ninguna política, solo entra la función');

/* Las funciones sensibles no las puede llamar cualquiera con la anon. */
for (const nombre of ['alta_negocio', 'comprobar_clave']) {
  paso(`\`${nombre}\` no se puede llamar con la clave pública`,
    new RegExp(`revoke execute on function ${nombre}[^;]*from[^;]*anon`).test(esquema));
}

/* ==================================================================== */
/* 2. EL REMEDO DE SUPABASE, EXIGENTE COMO EL DE VERDAD                 */
/* ==================================================================== */

const recibido = [];
const almacen = new Map(); // clave → { collection, id, op, record, at, by, seq }
let contador = 0;

/*
   El remedo usa las cabeceras CORS DE LA FUNCIÓN DE VERDAD, leídas de su
   código. No es un detalle: es la comprobación más útil de todo el archivo.

   El navegador, antes de una petición con cabeceras propias, manda un
   «preflight» preguntando cuáles se permiten. Si la lista de la función se
   dejara `x-synkra-local` fuera, el navegador cortaría la petición antes de
   salir y la app diría «no se llega al servidor» — sin que nada, ni en
   Supabase ni en la app, apunte a la lista de cabeceras. Es de los fallos
   más difíciles de encontrar mirando código.

   Copiando la lista real aquí, si algún día se toca y se olvida una, esta
   prueba se pone roja el mismo día. */
const permitidas = (funcion.match(/'Access-Control-Allow-Headers':\s*'([^']+)'/) || [])[1] || '';
paso('la función permite por CORS las cabeceras que la app manda',
  ['content-type', 'x-synkra-local', 'apikey', 'authorization'].every((c) => permitidas.includes(c)),
  permitidas || 'no se encontró la lista');

const PUERTO_FUNC = await puertoLibre();
const supabase = createServer(async (req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': permitidas,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  const responder = (codigo, cuerpo) => {
    res.writeHead(codigo, { ...cors, 'Content-Type': 'application/json' });
    res.end(JSON.stringify(cuerpo));
  };

  // El preflight del navegador. Si se contesta mal, la petición de verdad no
  // llega a salir.
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  // La ruta tiene que ser la de una Edge Function, no una cualquiera.
  if (!req.url.startsWith('/functions/v1/sincronizar')) {
    return responder(404, { error: `Ruta equivocada: ${req.url}` });
  }

  // Sin `apikey` una petición no llega ni a la función: Supabase la corta en
  // la puerta. Si la app no la manda, aquí se ve.
  if (req.headers.apikey !== ANON) return responder(401, { error: 'Falta la apikey del proyecto' });
  if (req.headers.authorization !== `Bearer ${ANON}`) {
    return responder(401, { error: 'Falta el Authorization: Bearer' });
  }
  // Y la clave del negocio, que es la que autoriza de verdad.
  if (req.headers['x-synkra-local'] !== CLAVE_NEGOCIO) {
    return responder(401, { error: 'Negocio o clave incorrectos.' });
  }

  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;
  let datos;
  try { datos = JSON.parse(cuerpo); } catch { return responder(400, { error: 'El cuerpo no es JSON válido' }); }

  const { businessId, deviceId, desde = 0, cambios = [] } = datos ?? {};
  if (!businessId || !deviceId) return responder(400, { error: 'Faltan businessId o deviceId' });

  recibido.push({ businessId, deviceId, cuantos: cambios.length, cabeceras: Object.keys(req.headers) });

  let aceptados = 0;
  for (const c of cambios) {
    if (!c?.collection || !c?.id) continue;
    contador += 1;
    almacen.set(`${c.collection}:${c.id}`, { ...c, seq: contador, aparato: deviceId });
    aceptados += 1;
  }

  const pendientes = [...almacen.values()]
    .filter((c) => c.seq > (Number(desde) || 0) && c.aparato !== deviceId)
    .sort((a, b) => a.seq - b.seq)
    .map(({ aparato, ...resto }) => resto);

  responder(200, {
    cambios: pendientes,
    seq: contador,
    hora: new Date().toISOString(),
    aceptados,
    rechazados: cambios.length - aceptados,
  });
});
await new Promise((listo) => supabase.listen(PUERTO_FUNC, listo));

/* ==================================================================== */
/* 3. DOS APARATOS SINCRONIZANDO CONTRA «SUPABASE»                      */
/* ==================================================================== */

const PUERTO_WEB = await puertoLibre();
const web = createServer((peticion, respuesta) => {
  const pedido = decodeURIComponent(peticion.url.split('?')[0]);
  const destino = normalize(join(RAIZ, pedido === '/' ? 'index.html' : pedido));
  if (!destino.startsWith(RAIZ) || !existsSync(destino) || statSync(destino).isDirectory()) {
    respuesta.writeHead(404); respuesta.end('no está'); return;
  }
  const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml', '.png': 'image/png' };
  respuesta.writeHead(200, { 'Content-Type': tipos[extname(destino)] || 'application/octet-stream' });
  respuesta.end(readFileSync(destino));
});
await new Promise((listo) => web.listen(PUERTO_WEB, listo));

const navegador = await chromium.launch({ executablePath: ejecutable, args: ['--no-sandbox'] });
const errores = [];

async function encender(nombre) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', serviceWorkers: 'block' });
  const pagina = await ctx.newPage();
  pagina.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
  await pagina.goto(`http://127.0.0.1:${PUERTO_WEB}/index.html`, { waitUntil: 'domcontentloaded' });
  await pagina.waitForSelector('.demo-card', { timeout: 15000 });
  await pagina.click('.demo-card:has-text("Carlos Ruiz")');
  await pagina.click('#login-submit');
  await pagina.waitForSelector('#app:not([hidden])', { timeout: 15000 });
  await pagina.evaluate((cfg) => {
    Sync.guardarConfig({
      destino: 'supabase', url: cfg.url, clave: cfg.clave, anon: cfg.anon, activo: true, cursores: {},
    });
  }, { url: `http://127.0.0.1:${PUERTO_FUNC}`, clave: CLAVE_NEGOCIO, anon: ANON });
  return { nombre, pagina };
}

const sala = await encender('sala');
const oficina = await encender('oficina');

const sincronizar = async (a) => {
  const r = await a.pagina.evaluate(() => Sync.ahora({ silencioso: true }));
  await a.pagina.waitForTimeout(250);
  return r;
};

/* La primera vuelta ya dice si las cabeceras están bien: el remedo devuelve
   401 en cuanto falte una. */
const primera = await sincronizar(sala);
paso('la app llega a la función de Supabase y es aceptada', primera?.ok === true,
  primera?.ok ? 'sin errores de autorización' : `falló: ${primera?.error}`);

paso('llama a /functions/v1/sincronizar, que es donde vive la función',
  recibido.length > 0, `${recibido.length} peticiones recibidas`);

const cabeceras = recibido[0]?.cabeceras || [];
paso('manda la apikey del proyecto', cabeceras.includes('apikey'));
paso('manda el Authorization: Bearer', cabeceras.includes('authorization'));
paso('y la clave del negocio, que es la que autoriza de verdad',
  cabeceras.includes('x-synkra-local'));

/* Y ahora lo que importa: que un dato viaje. */
const plato = await sala.pagina.evaluate(() => {
  const p = { id: S.uid('prd'), nombre: 'Pulpo a la brasa', categoria: 'Pescados', precio: 24,
    coste: 9, stock: 8, min: 2, alergenos: ['moluscos'], showInPos: true };
  Store.bucket().productos.push(p);
  Store.touch('productos', p);
  Store.guardarYa();
  return p;
});

await sincronizar(sala);
await sincronizar(oficina);

const enOficina = await oficina.pagina.evaluate((id) =>
  Store.bucket().productos.find((x) => x.id === id) || null, plato.id);
paso('un cambio hecho en la sala llega a la oficina por Supabase',
  Boolean(enOficina), enOficina?.nombre || 'no llegó');
paso('y llega entero, no a medias',
  enOficina?.precio === 24 && enOficina?.alergenos?.includes('moluscos'),
  `${enOficina?.precio} € · ${enOficina?.alergenos?.join(', ')}`);

/* Un borrado también tiene que viajar: si no, lo borrado resucita. */
await sala.pagina.evaluate((id) => {
  const b = Store.bucket();
  b.productos = b.productos.filter((x) => x.id !== id);
  Store.track('productos', id, 'delete');
  Store.guardarYa();
}, plato.id);
await sincronizar(sala);
await sincronizar(oficina);
const sigueEnOficina = await oficina.pagina.evaluate((id) =>
  Store.bucket().productos.some((x) => x.id === id), plato.id);
paso('y un borrado también viaja', !sigueEnOficina, 'si no, lo borrado resucitaría');

/* Con la clave mal, la app tiene que enterarse y decirlo. */
const conClaveMala = await sala.pagina.evaluate(async () => {
  const antes = Sync.config();
  Sync.guardarConfig({ clave: 'esta-clave-no-es' });
  const r = await Sync.ahora({ silencioso: true });
  Sync.guardarConfig({ clave: antes.clave });
  return r;
});
paso('con la clave equivocada no sincroniza y lo dice',
  conClaveMala?.ok === false && /clave/i.test(conClaveMala?.error || ''),
  conClaveMala?.error || 'no dio error');

/* Sin la anon, Supabase corta en la puerta. La app tiene que mandarla. */
const sinAnon = await sala.pagina.evaluate(async () => {
  const antes = Sync.config();
  Sync.guardarConfig({ anon: '' });
  const r = await Sync.ahora({ silencioso: true });
  Sync.guardarConfig({ anon: antes.anon });
  return r;
});
paso('sin la clave pública del proyecto tampoco pasa, y se nota',
  sinAnon?.ok === false, sinAnon?.error || 'no dio error');

paso('nada de esto suelta errores de JavaScript', errores.length === 0, errores.slice(0, 2).join(' | '));

await navegador.close();
web.close();
supabase.close();
fin();
