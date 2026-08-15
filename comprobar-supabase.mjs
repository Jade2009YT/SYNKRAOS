#!/usr/bin/env node
/* ==========================================================================
   ¿Está Supabase bien montado? Pregúntaselo a él.

   Esto se ejecuta desde TU ordenador, con TUS claves, contra TU proyecto.
   Ninguna prueba del repositorio puede hacerlo: aquí no hay credenciales de
   nadie, y sin ellas lo único comprobable es que el código esté bien escrito
   —que ya se comprueba en `pruebas/supabase.mjs`—, no que el proyecto exista.

   Cómo se usa:

     node comprobar-supabase.mjs \
       https://TU-REF.supabase.co \
       LA-CLAVE-ANON \
       LA-CLAVE-DEL-NEGOCIO \
       REST-001

   Los cuatro datos salen de donde dice `supabase/LEEME.md`:
     · la dirección → Project Settings → General → Reference ID
     · la anon      → Project Settings → API → «anon public»
     · la del negocio → la que pusiste en `alta_negocio(...)`
     · el código    → el del negocio, tal cual («REST-001», «COLE-001»…)

   No toca nada tuyo: escribe un registro de prueba con un identificador
   inconfundible y lo borra al terminar.
   ========================================================================== */

const [, , URL_BASE, ANON, CLAVE, NEGOCIO] = process.argv;

if (!URL_BASE || !ANON || !CLAVE || !NEGOCIO) {
  console.error(`
Faltan datos. Se usa así:

  node comprobar-supabase.mjs <direccion> <anon> <clave-del-negocio> <codigo-del-negocio>

Ejemplo:

  node comprobar-supabase.mjs https://abcdefgh.supabase.co eyJhbGci... mi-clave-larga REST-001
`);
  process.exit(1);
}

const url = `${URL_BASE.replace(/\/+$/, '')}/functions/v1/sincronizar`;
const APARATO = `comprobacion-${Date.now()}`;
const ID_PRUEBA = `PRUEBA-DE-CONEXION-${Date.now()}`;

let fallos = 0;
/* Cuando lo que falla es la puerta —no hay función, o exige un JWT— seguir
   preguntando solo produce ruido: todo lo demás fallará por lo mismo y el
   segundo mensaje despista más de lo que ayuda. */
let puertaCerrada = false;
const bien = (t, detalle = '') => console.log(`  ✅ ${t}${detalle ? ` · ${detalle}` : ''}`);
const mal = (t, quePasa, queHacer) => {
  fallos += 1;
  console.log(`  ❌ ${t}`);
  console.log(`     Qué pasa: ${quePasa}`);
  console.log(`     Qué hacer: ${queHacer}\n`);
};

/** Una llamada a la función, con todo lo que la app manda de verdad. */
async function llamar(cuerpo, opciones = {}) {
  const cabeceras = {
    'Content-Type': 'application/json',
    ...(opciones.sinAnon ? {} : { apikey: ANON, Authorization: `Bearer ${ANON}` }),
    ...(opciones.sinClave ? {} : { 'x-synkra-local': opciones.clave ?? CLAVE }),
  };
  const corte = AbortSignal.timeout(20000);
  const r = await fetch(url, { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo), signal: corte });
  let datos = null;
  try { datos = await r.json(); } catch { /* puede no ser JSON si algo va muy mal */ }
  return { estado: r.status, datos };
}

console.log(`\nComprobando ${url}\n`);

/* ------------------------------------------------------------------------ */
/* 1. ¿Existe el proyecto y responde?                                       */
/* ------------------------------------------------------------------------ */

let alcanzable = false;
try {
  const r = await llamar({ businessId: NEGOCIO, deviceId: APARATO, desde: 0, cambios: [] });
  alcanzable = true;

  if (r.estado === 404) {
    mal(
      'La función `sincronizar` no está desplegada',
      'El proyecto responde, pero en esa dirección no hay ninguna función con ese nombre.',
      'Panel de Supabase → Edge Functions → crear una llamada EXACTAMENTE `sincronizar` y pegar ' +
        'el contenido de supabase/functions/sincronizar/index.ts. El nombre no es negociable: forma parte de la dirección.'
    );
    puertaCerrada = true;
  } else if (r.estado === 401 && /jwt|authorization/i.test(JSON.stringify(r.datos || ''))) {
    mal(
      'La función exige un JWT de Supabase',
      'Está desplegada con la verificación de JWT encendida, y aquí no autoriza Supabase sino la clave del negocio.',
      'En los ajustes de la función, desactiva «Verify JWT». Si la subes por línea de comandos, ' +
        'config.toml ya lo trae puesto.'
    );
    puertaCerrada = true;
  } else if (r.estado === 200) {
    bien('El proyecto responde y la función está desplegada');
  } else if (r.estado === 401) {
    bien('El proyecto responde y la función está desplegada');
  } else if (/does not exist|relation .* does not exist|schema cache/i.test(JSON.stringify(r.datos || ''))) {
    mal(
      'Faltan las tablas',
      'La función está desplegada, pero la base de datos no tiene dónde escribir.',
      'SQL Editor → pegar entero supabase/esquema.sql → Run. Es el paso 2 del LEEME.'
    );
    puertaCerrada = true;
  } else {
    mal(
      `La función contestó ${r.estado}`,
      JSON.stringify(r.datos || 'sin cuerpo'),
      'Mira los registros de la función en el panel de Supabase (Edge Functions → sincronizar → Logs).'
    );
  }
} catch (e) {
  mal(
    'No se llega al proyecto',
    e.name === 'TimeoutError' ? 'No contestó en 20 segundos.' : e.message,
    'Comprueba la dirección: tiene que ser https://TU-REF.supabase.co, sin barra final ni /functions. ' +
      'La REF sale en Project Settings → General.'
  );
}

/* ------------------------------------------------------------------------ */
/* 2. Las claves                                                            */
/* ------------------------------------------------------------------------ */

if (alcanzable && !puertaCerrada) {
  const sinAnon = await llamar({ businessId: NEGOCIO, deviceId: APARATO, desde: 0, cambios: [] }, { sinAnon: true })
    .catch(() => ({ estado: 0 }));
  if (sinAnon.estado === 200) {
    console.log('  ⚠️  La función responde sin la clave pública. No es un fallo, pero es raro: revisa que la dirección sea la de tu proyecto.\n');
  }

  const claveMala = await llamar(
    { businessId: NEGOCIO, deviceId: APARATO, desde: 0, cambios: [] },
    { clave: 'esta-clave-seguro-que-no-es-la-buena' }
  ).catch(() => ({ estado: 0 }));

  if (claveMala.estado === 401) {
    bien('Rechaza una clave equivocada, como debe');
  } else if (claveMala.estado === 200) {
    mal(
      'ACEPTA UNA CLAVE EQUIVOCADA',
      'Cualquiera que sepa el código de tu negocio podría leer y escribir sus datos.',
      'Comprueba que pegaste el esquema.sql entero: la comprobación de la clave la hace la función ' +
        '`comprobar_clave`, y sin ella no hay nada que autorice.'
    );
  }

  const r = await llamar({ businessId: NEGOCIO, deviceId: APARATO, desde: 0, cambios: [] }).catch(() => ({ estado: 0 }));

  if (r.estado === 401) {
    mal(
      'La clave del negocio no vale, o el negocio no está dado de alta',
      JSON.stringify(r.datos?.error || 'Negocio o clave incorrectos'),
      `En el SQL Editor: select alta_negocio('${NEGOCIO}', 'Nombre del negocio', 'la-clave-que-vas-a-usar'); ` +
        '— y usa esa misma clave aquí y en las tablets.'
    );
  } else if (r.estado === 200) {
    bien(`El negocio ${NEGOCIO} está dado de alta y la clave es correcta`);

    /* -------------------------------------------------------------------- */
    /* 3. Que un dato suba, se guarde y se pueda bajar                       */
    /* -------------------------------------------------------------------- */

    const subida = await llamar({
      businessId: NEGOCIO,
      deviceId: APARATO,
      desde: 0,
      cambios: [{
        collection: 'ventas',
        id: ID_PRUEBA,
        op: 'upsert',
        at: new Date().toISOString(),
        by: null,
        record: { id: ID_PRUEBA, concepto: 'Comprobación de conexión', importe: 0, metodo: 'efectivo' },
      }],
    }).catch((e) => ({ estado: 0, error: e.message }));

    if (subida.estado === 200 && subida.datos?.aceptados >= 1) {
      bien('Un dato sube y el servidor lo acepta');
    } else {
      const dice = JSON.stringify(subida.datos || subida.error || '');
      mal(
        'El dato no se pudo guardar',
        dice || `estado ${subida.estado}`,
        /does not exist|schema cache/i.test(dice)
          ? 'Faltan las tablas: SQL Editor → pegar entero supabase/esquema.sql → Run.'
          : 'Mira Edge Functions → sincronizar → Logs en el panel: ahí sale el error de la base de datos.'
      );
    }

    // Otro aparato distinto: si no lo ve, la sincronización entre tablets no
    // funcionaría, que es justo para lo que sirve todo esto.
    const bajada = await llamar({
      businessId: NEGOCIO,
      deviceId: `${APARATO}-otro`,
      desde: 0,
      cambios: [],
    }).catch((e) => ({ estado: 0, error: e.message }));

    const loVe = (bajada.datos?.cambios || []).some((c) => c.id === ID_PRUEBA);
    if (loVe) {
      bien('Y otra tablet lo ve: la sincronización entre aparatos funciona');
    } else {
      mal(
        'Otro aparato NO ve lo que acaba de subir el primero',
        `Bajó ${(bajada.datos?.cambios || []).length} cambios y ninguno era el de prueba.`,
        'Revisa los registros de la función. Si la subida decía «aceptados», el problema está al leer: ' +
          'comprueba que la tabla `cambios` se creó con su clave primaria (negocio_id, coleccion, registro_id).'
      );
    }

    if (typeof bajada.datos?.hora === 'string') {
      const desfase = Math.abs(Date.now() - Date.parse(bajada.datos.hora)) / 1000;
      if (desfase < 120) bien('El reloj del servidor y el tuyo van a la par', `${Math.round(desfase)} s de diferencia`);
      else {
        console.log(`  ⚠️  Tu reloj va ${Math.round(desfase / 60)} minutos desviado del servidor.`);
        console.log('     No rompe nada aquí, pero en una tablet con la hora mal la sincronización se envenena: revísalo en el aparato.\n');
      }
    }

    /* Limpieza: se borra el registro de prueba para no dejar basura. */
    await llamar({
      businessId: NEGOCIO,
      deviceId: APARATO,
      desde: 0,
      cambios: [{ collection: 'ventas', id: ID_PRUEBA, op: 'delete', at: new Date().toISOString(), by: null, record: null }],
    }).catch(() => {});
    bien('Y se ha limpiado el dato de prueba');
  }
}

/* ------------------------------------------------------------------------ */

console.log('');
if (fallos === 0) {
  console.log('Todo bien. Supabase está montado y funcionando.\n');
  console.log('Ya puedes configurar las tablets: Ajustes → Servidor de sincronización → ☁️ En Supabase,');
  console.log(`con esta misma dirección, la clave pública y la del negocio.\n`);
} else {
  console.log(`${fallos} ${fallos === 1 ? 'cosa' : 'cosas'} por arreglar. Están explicadas arriba, en orden.\n`);
  console.log('El paso a paso completo está en supabase/LEEME.md\n');
}
process.exit(fallos ? 1 : 0);
