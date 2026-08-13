/* ==========================================================================
   El destino de la sincronización se puede cambiar sin tocar la app.

   La idea entera es esta: hoy Supabase para que funcione ya, y el día que el
   NAS esté montado, cambiar un ajuste. Si el cliente construyera la petición
   de forma distinta según el destino —otra ruta, otro cuerpo, otros nombres—,
   ese cambio sería una migración en vez de un ajuste, y esto dejaría de ser
   verdad sin que nadie se enterase hasta el día de mudarse.

   Aquí se levanta un servidor de mentira que apunta TODO lo que recibe, y se
   comprueba que lo que sale de la app hacia el NAS y hacia Supabase es el
   mismo cuerpo, cambiando solo la dirección y las cabeceras.
   ========================================================================== */

import { createServer } from 'node:http';
import { abrir, cerrar, paso, sinErrores, fin } from './ayuda.mjs';

/* ------------------- Un servidor que hace de los dos --------------------- */

const recibido = [];

// Las cabeceras de CORS del espía son las mismas que las de los servidores de
// verdad, y eso importa: la app manda la clave del negocio en una cabecera
// propia, y el navegador NO envía la petición si el servidor no la permite.
// Un espía más permisivo que el servidor real dejaría pasar aquí lo que allí
// se cae. De hecho así se descubrió que al del NAS le faltaba.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, x-synkra-local, apikey, authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const espia = createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  let cuerpo = '';
  req.on('data', (t) => { cuerpo += t; });
  req.on('end', () => {
    recibido.push({
      ruta: req.url,
      metodo: req.method,
      cabeceras: req.headers,
      cuerpo: cuerpo ? JSON.parse(cuerpo) : null,
    });
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
    // Se contesta lo que contestarían los dos de verdad.
    res.end(JSON.stringify({
      servicio: 'SynkraOS',
      cambios: [],
      seq: 0,
      hora: new Date().toISOString(),
      aceptados: 0,
      rechazados: 0,
    }));
  });
});
await new Promise((listo) => espia.listen(4931, listo));

const p = await abrir('Carlos Ruiz');

const sincronizarCon = async (destino, anon) => {
  recibido.length = 0;
  await p.evaluate(async (cfg) => {
    Sync.guardarConfig({
      destino: cfg.destino,
      url: 'http://127.0.0.1:4931',
      clave: 'la-clave-del-negocio',
      anon: cfg.anon,
      // `activo` tiene que ir a true: `ahora()` no manda nada si está apagado.
      activo: true,
      cursores: {},
    });
    await Sync.ahora({ silencioso: true });
  }, { destino, anon });
  await p.waitForTimeout(400);
  return recibido[recibido.length - 1] || null;
};

/* ------------------------------ 1. Contra el NAS ------------------------ */

const alNas = await sincronizarCon('local', '');
paso('contra el NAS se llama a /sync', alNas?.ruta === '/sync', alNas?.ruta);
paso('con la clave del negocio en su cabecera',
  alNas?.cabeceras['x-synkra-local'] === 'la-clave-del-negocio');
paso('y sin arrastrar nada de Supabase', !alNas?.cabeceras.apikey);

/* --------------------------- 2. Contra Supabase ------------------------- */

const aSupabase = await sincronizarCon('supabase', 'clave-publica-de-prueba');

/* La función se llama `sincronizar`, y el nombre no es negociable: forma
   parte de la dirección.

   Esta comprobación esperaba `/functions/v1/sync` y por eso pasaba en verde
   sobre un fallo que impedía sincronizar con Supabase del todo. Estaba
   escrita mirando lo que el código hacía en vez de lo que tenía que hacer, y
   así una prueba deja de avisar y se dedica a cristalizar el error. Al
   comprobarlo contra `supabase/LEEME.md` —que manda ese nombre con todas las
   letras— salió a la primera. */
paso('contra Supabase se llama a su función, que se llama «sincronizar»',
  aSupabase?.ruta === '/functions/v1/sincronizar', aSupabase?.ruta);
paso('mandando la clave pública, que es como enruta al proyecto',
  aSupabase?.cabeceras.apikey === 'clave-publica-de-prueba' &&
  aSupabase?.cabeceras.authorization === 'Bearer clave-publica-de-prueba');

// Lo importante: quien autoriza sigue siendo la clave del negocio. La pública
// va dentro de la app, así que la tiene cualquiera que abra el archivo.
paso('pero quien autoriza sigue siendo la clave del negocio',
  aSupabase?.cabeceras['x-synkra-local'] === 'la-clave-del-negocio');

/* ------------------- 3. Lo que se manda es LO MISMO --------------------- */

const mismoCuerpo =
  JSON.stringify(Object.keys(alNas?.cuerpo || {}).sort()) ===
  JSON.stringify(Object.keys(aSupabase?.cuerpo || {}).sort());

paso('el cuerpo que se envía es idéntico en los dos', mismoCuerpo,
  Object.keys(aSupabase?.cuerpo || {}).sort().join(', '));
paso('y lleva lo que espera el servidor',
  ['businessId', 'deviceId', 'desde', 'cambios'].every((c) => c in (aSupabase?.cuerpo || {})));
paso('los dos van por POST', alNas?.metodo === 'POST' && aSupabase?.metodo === 'POST');

/* --------------- 4. Cambiar de destino no pierde lo pendiente ----------- */
/*
   El día de la mudanza al NAS: lo que aún no se había subido a Supabase no
   puede quedarse por el camino. Como el cursor va por destino y la cola de
   cambios es de la app, al cambiar se sube al nuevo.
*/
const pendientesTrasCambiar = await p.evaluate(async () => {
  // Se toca algo para que haya cambios pendientes de subir.
  const prd = Store.bucket().productos[0];
  prd.precio = Number(prd.precio) + 1;
  Store.touch('productos', prd);
  const antes = Store.pendingChanges().filter((c) => !c.syncedAt).length;

  Sync.guardarConfig({ destino: 'local', url: 'http://127.0.0.1:4931', clave: 'la-clave-del-negocio' });
  return { antes, despues: Store.pendingChanges().filter((c) => !c.syncedAt).length };
});
paso('cambiar de destino no tira lo que estaba sin subir',
  pendientesTrasCambiar.despues >= pendientesTrasCambiar.antes && pendientesTrasCambiar.antes > 0,
  `${pendientesTrasCambiar.antes} pendientes antes, ${pendientesTrasCambiar.despues} después`);

sinErrores('cambiar de destino no suelta ningún error');

await cerrar();
espia.close();
fin();
