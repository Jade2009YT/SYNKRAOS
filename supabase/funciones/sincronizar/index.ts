/* ==========================================================================
   SynkraOS · sincronización en Supabase

   Hace lo MISMO que `/sync` en `servidor/synkra-server.mjs`, con el mismo
   contrato de entrada y salida. Eso no es casualidad: es lo que permite que
   el día que el NAS esté montado se pase de aquí a allí cambiando una
   dirección en Ajustes, sin tocar la app ni migrar nada.

   Entra:  { businessId, deviceId, desde, cambios: [...] }
   Sale:   { cambios: [...], seq, hora, aceptados, rechazados }

   La clave del negocio viaja en la cabecera `x-synkra-local`, igual que
   contra el NAS.

   Desplegar:
     supabase functions deploy sincronizar --no-verify-jwt

   El `--no-verify-jwt` es a propósito: aquí no autoriza Supabase, autoriza la
   clave del negocio que se comprueba abajo. Es el mismo modelo que el NAS.
   ========================================================================== */

import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-synkra-local, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

/*
   Qué versión de una ficha se queda.

   Copiado del NAS a propósito, y con el mismo defecto conocido: gana la fecha
   más alta. Con dos aparatos editando campos distintos de la misma ficha sin
   cobertura, uno de los dos cambios se pierde. Está explicado y con plan en
   `ARQUITECTURA-REGISTRO.md`; cambiarlo aquí sin cambiarlo allí dejaría los
   dos destinos comportándose distinto, que es peor que el defecto.
*/
function debeReemplazar(actual: { at?: string } | null, entrante: { at?: string }) {
  if (!actual) return true;
  return String(entrante.at || '') >= String(actual.at || '');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Solo POST' }, 405);

  // La clave de servicio se salta RLS. Por eso esta función es la única
  // puerta a esas tablas, y por eso comprueba la clave del negocio antes de
  // tocar nada.
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  let cuerpo;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: 'El cuerpo no es JSON válido' }, 400);
  }

  const { businessId, deviceId, desde = 0, cambios = [] } = cuerpo ?? {};
  if (!businessId || !deviceId) return json({ error: 'Faltan businessId o deviceId' }, 400);
  if (!Array.isArray(cambios)) return json({ error: 'cambios debe ser una lista' }, 400);

  /* ------------------------------------------------------- AUTORIZACIÓN -- */

  const clave = req.headers.get('x-synkra-local') || '';
  if (!clave) return json({ error: 'Falta la clave del negocio.' }, 401);

  const { data: negocio } = await db
    .from('negocios')
    .select('id, activo, clave_hash')
    .eq('id', businessId)
    .maybeSingle();

  if (!negocio || !negocio.activo) {
    // El mismo mensaje que con la clave mal, a propósito: si dijera «ese
    // negocio no existe» se podrían ir tanteando códigos hasta dar con los
    // que sí, que es media respuesta regalada.
    return json({ error: 'Negocio o clave incorrectos.' }, 401);
  }

  const { data: valida } = await db.rpc('comprobar_clave', {
    p_clave: clave,
    p_hash: negocio.clave_hash,
  });
  if (!valida) return json({ error: 'Negocio o clave incorrectos.' }, 401);

  /* ------------------------------------------------------------ SUBIDA -- */

  let aceptados = 0;
  let rechazados = 0;

  if (cambios.length) {
    const claves = cambios
      .filter((c: any) => c?.collection && c?.id)
      .map((c: any) => `${c.collection}:${c.id}`);

    // Lo que ya hay de esas fichas, para decidir cuál gana sin ir una por una.
    const { data: actuales } = await db
      .from('cambios')
      .select('coleccion, registro_id, at')
      .eq('negocio_id', businessId)
      .in('coleccion', [...new Set(cambios.map((c: any) => c?.collection).filter(Boolean))]);

    const porClave = new Map(
      (actuales ?? []).map((r) => [`${r.coleccion}:${r.registro_id}`, r])
    );

    const { data: contador } = await db
      .from('contadores')
      .select('seq')
      .eq('negocio_id', businessId)
      .maybeSingle();

    let seq = Number(contador?.seq) || 0;
    const aEscribir = [];

    for (const cambio of cambios) {
      if (!cambio?.collection || !cambio?.id) continue;
      const actual = porClave.get(`${cambio.collection}:${cambio.id}`) ?? null;
      if (!debeReemplazar(actual, cambio)) {
        rechazados += 1;
        continue;
      }

      seq += 1;
      aEscribir.push({
        negocio_id: businessId,
        seq,
        coleccion: cambio.collection,
        registro_id: cambio.id,
        op: cambio.op === 'delete' ? 'delete' : 'upsert',
        datos: cambio.op === 'delete' ? null : cambio.record,
        at: cambio.at ?? null,
        por: cambio.by ?? null,
        aparato: deviceId,
      });
      aceptados += 1;
    }

    if (aEscribir.length) {
      const { error } = await db
        .from('cambios')
        .upsert(aEscribir, { onConflict: 'negocio_id,coleccion,registro_id' });
      if (error) return json({ error: `No se pudieron guardar los cambios: ${error.message}` }, 500);

      await db.from('contadores').upsert({ negocio_id: businessId, seq });
    }
  }

  /* ------------------------------------------------------------ BAJADA -- */

  // Lo que este aparato aún no tiene. Se excluye lo que acaba de mandar él
  // mismo: ya lo tiene y devolvérselo solo gasta batería y datos.
  const { data: pendientes, error: errorBajada } = await db
    .from('cambios')
    .select('coleccion, registro_id, op, datos, at, por, seq')
    .eq('negocio_id', businessId)
    .gt('seq', Number(desde) || 0)
    .neq('aparato', deviceId)
    .order('seq', { ascending: true })
    .limit(2000);

  if (errorBajada) return json({ error: `No se pudieron leer los cambios: ${errorBajada.message}` }, 500);

  const { data: contadorFinal } = await db
    .from('contadores')
    .select('seq')
    .eq('negocio_id', businessId)
    .maybeSingle();

  await db.from('negocios').update({ ultimo_acceso: new Date().toISOString() }).eq('id', businessId);

  return json({
    // Se devuelven con los mismos nombres que usa la app, que son los del NAS.
    cambios: (pendientes ?? []).map((c) => ({
      collection: c.coleccion,
      id: c.registro_id,
      op: c.op,
      record: c.datos,
      at: c.at,
      by: c.por,
      seq: c.seq,
    })),
    seq: Number(contadorFinal?.seq) || 0,
    // La hora del servidor viaja en cada respuesta. Es el único reloj fiable
    // de la red del cliente: las tablets baratas pierden la hora al quedarse
    // sin batería, y una con el reloj adelantado envenena la sincronización
    // porque «gana el más reciente» le da la razón siempre.
    hora: new Date().toISOString(),
    aceptados,
    rechazados,
  });
});
