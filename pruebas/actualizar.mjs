/* ==========================================================================
   Actualizaciones por la red.

   Lo que se comprueba aquí, por orden de importancia:

   1. Que un aviso FALSO se rechace. Un actualizador que acepte cualquier
      aviso es la forma más rápida de perder todas las tablets de todos los
      clientes a la vez, con permiso y sin ruido.

   2. Que el que firma (Node, `firmar-version.mjs`) y el que verifica (el
      navegador, `js/actualizar.js`) se entiendan. El cuerpo firmado está
      escrito en los dos sitios porque no comparten módulos, así que nada
      impide que se separen un día — salvo esto.

   3. Que no se anuncie como nueva una versión que no lo es.
   ========================================================================== */

import { webcrypto } from 'node:crypto';
import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

/* ------------- Un par de claves de mentira, como el de Synkra ------------ */

const par = await webcrypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']
);
const publicaJwk = await webcrypto.subtle.exportKey('jwk', par.publicKey);

// El mismo cuerpo que arma `firmar-version.mjs`. Si alguien cambia el orden
// allí y no aquí, esta prueba se pone roja — que es justo lo que se quiere.
const cuerpoDe = (a) =>
  [a.version || '', a.publicadoEl || '', a.notas || '', a.urlAndroid || '', a.urlWindows || '', a.minima || ''].join('|');

async function firmar(aviso, clave = par.privateKey) {
  const firma = await webcrypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, clave, new TextEncoder().encode(cuerpoDe(aviso))
  );
  return { ...aviso, firma: Buffer.from(firma).toString('base64') };
}

const p = await abrir('Carlos Ruiz');

// La clave pública se pasa a cada comprobación en vez de recargar la app para
// que `License` la relea: lo que se prueba aquí es que el cuerpo firmado sea
// el mismo a los dos lados, y eso no depende de dónde esté guardada.
const laVe = await p.evaluate(() => typeof window.Actualizar?.cuerpoFirmado === 'function');
paso('el aparato sabe armar el cuerpo que se firma', laVe);

/* ------------------------ 1. Comparar versiones ------------------------- */

const comparaciones = await p.evaluate(() => ({
  mayor: Actualizar.esMasNueva('2.7.0', '2.6.0'),
  igual: Actualizar.esMasNueva('2.6.0', '2.6.0'),
  menor: Actualizar.esMasNueva('2.5.9', '2.6.0'),
  // El caso que rompe comparando como texto: «2.10.0» < «2.9.0» alfabéticamente.
  dosCifras: Actualizar.esMasNueva('2.10.0', '2.9.0'),
}));
paso('reconoce una versión más nueva', comparaciones.mayor === true);
paso('y que la misma no lo es', comparaciones.igual === false);
paso('ni una anterior', comparaciones.menor === false);
paso('la 2.10 es posterior a la 2.9, no al revés', comparaciones.dosCifras === true,
  'comparando como texto saldría al revés');

/* --------------- 2. El firmador y el verificador se entienden ----------- */

const avisoBueno = await firmar({
  version: '99.0.0',
  publicadoEl: new Date().toISOString(),
  notas: 'Arreglado el cobro de mesa entre tablets',
  urlAndroid: 'https://ejemplo.es/SynkraOS-99.0.0.apk',
  urlWindows: 'https://ejemplo.es/SynkraOS-99.0.0.msi',
  minima: '',
});

const aceptado = await p.evaluate(async ({ aviso, jwk }) => {
  // Se usa el armador de cuerpo de la app tal cual, no una copia.
  const clave = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
  );
  const firma = Uint8Array.from(atob(aviso.firma), (c) => c.charCodeAt(0));
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    clave, firma, new TextEncoder().encode(window.Actualizar.cuerpoFirmado(aviso))
  );
}, { aviso: avisoBueno, jwk: publicaJwk });

paso('un aviso firmado por Synkra se acepta', aceptado === true,
  'si esto falla, el firmador y el verificador se han separado');

/* ------------------------ 3. Lo falso se rechaza ------------------------ */

// a) Firmado con OTRA clave: alguien que monta su propio servidor.
const otroPar = await webcrypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']
);
const avisoDeOtro = await firmar({ ...avisoBueno, firma: undefined }, otroPar.privateKey);

// b) Firmado por Synkra pero MANIPULADO después: cambiar a dónde apunta la
//    descarga es lo primero que intentaría alguien con acceso al servidor.
const avisoTocado = { ...avisoBueno, urlAndroid: 'https://malo.example/veneno.apk' };

const rechazos = await p.evaluate(async (avisos) => {
  const clave = await crypto.subtle.importKey(
    'jwk', avisos.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
  );
  const comprobar = async (aviso) => {
    try {
      const firma = Uint8Array.from(atob(aviso.firma), (c) => c.charCodeAt(0));
      return await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        clave, firma, new TextEncoder().encode(window.Actualizar.cuerpoFirmado(aviso))
      );
    } catch (_) {
      return false;
    }
  };
  return {
    deOtro: await comprobar(avisos.deOtro),
    tocado: await comprobar(avisos.tocado),
    sinFirma: await comprobar({ ...avisos.tocado, firma: '' }),
  };
}, { deOtro: avisoDeOtro, tocado: avisoTocado, jwk: publicaJwk });

paso('un aviso firmado por otra clave se rechaza', rechazos.deOtro === false);
paso('y uno de Synkra al que le han cambiado la descarga, también',
  rechazos.tocado === false, 'esto es lo que impide colar un APK con veneno');
paso('y uno sin firma ni se mira', rechazos.sinFirma === false);

/* ------------------- 4. El aviso aparece en Ajustes --------------------- */

await p.evaluate((aviso) => {
  S.storage.set('synkraos_actualizacion', JSON.stringify({
    ultimaComprobacion: Date.now(),
    disponible: {
      version: aviso.version, notas: aviso.notas,
      urlAndroid: aviso.urlAndroid, urlWindows: aviso.urlWindows, urgente: false,
    },
  }));
}, avisoBueno);

await ir(p, 'ajustes');
const enPantalla = await p.evaluate(() => (document.querySelector('#view')?.textContent || ''));
paso('Ajustes avisa de que hay versión nueva', /versi[óo]n nueva/i.test(enPantalla));
paso('y dice cuál y qué trae', enPantalla.includes('99.0.0') && /cobro de mesa/i.test(enPantalla));

const boton = await p.evaluate(() =>
  document.querySelector('[data-action="app:actualizar"]')?.textContent.trim() || '');
paso('el botón dice lo que va a pasar de verdad', /actualizar ahora/i.test(boton), boton);

/* ------- Que la versión llegue de verdad a una tablet ya instalada ------ */

/*
   El fallo que esto sujeta no da ningún error: si la versión del service
   worker no cambia, el navegador da por bueno el que ya tiene y no vuelve a
   pedir ni un archivo. Se publica una versión nueva y no la recibe nadie,
   sin nada en rojo por ningún lado. La versión estaba escrita a mano y se
   había quedado clavada mientras la aplicación crecía, así que ahora la pone
   `build.mjs` desde package.json — y esto comprueba que sigue haciéndolo.
*/
{
  const { readFileSync, existsSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const { RAIZ } = await import('./ayuda.mjs');

  const version = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).version;

  /* Se construye aquí mismo en vez de fiarse de que alguien lo haya hecho
     antes. Lo que se comprueba es que `build.mjs` pone bien la versión, no
     que quede una carpeta de una construcción anterior: en CI no la hay, y en
     local puede ser de hace tres versiones — que es justo lo que pasó y lo
     que hizo fallar esta prueba sin que nada estuviera roto. */
  for (const modo of [[], ['--produccion']]) {
    execFileSync(process.execPath, [join(RAIZ, 'build.mjs'), ...modo], { cwd: RAIZ, stdio: 'ignore' });
  }

  for (const carpeta of ['www', 'www-produccion']) {
    const ruta = join(RAIZ, carpeta, 'sw.js');
    if (!existsSync(ruta)) continue; // esa variante no se ha construido
    const sw = readFileSync(ruta, 'utf8');
    paso(
      `el sw.js de ${carpeta} lleva la versión de package.json`,
      sw.includes(`const VERSION = 'synkraos-v${version}'`),
      (sw.match(/const VERSION = '[^']*'/) || [])[0]
    );
  }

  // Y la config que va al lado, para que la app sepa qué versión es.
  const cfg = existsSync(join(RAIZ, 'www', 'js', 'config.js'))
    ? readFileSync(join(RAIZ, 'www', 'js', 'config.js'), 'utf8')
    : '';
  if (cfg) {
    paso('y la config empaquetada dice la misma versión', cfg.includes(`version: '${version}'`),
      (cfg.match(/version: '[^']*'/) || [])[0]);
  }
}

sinErrores('las actualizaciones no sueltan ningún error');

await cerrar();
fin();
