/* ==========================================================================
   Que los datos de Synkra viajen entre los aparatos de Synkra.

   ------------------------------------------------------------------------
   POR QUÉ EXISTE ESTA PRUEBA

   Hasta ahora el CRM, las facturas, los contratos, la wiki y la agenda
   personal NO SALÍAN DEL APARATO. Se anotaban con `businessId: null`, y como
   la sincronización exige un negocio abierto —y un admin de Synkra no tiene
   ninguno abierto— no se subían nunca. Nadie se había dado cuenta porque no
   fallaba nada: sencillamente no pasaba nada, que es la peor forma de que
   algo esté roto. El portátil que se rompiera se llevaba el CRM entero.

   Y hay una segunda cosa que defender, más delicada que la primera: esos
   datos NO PUEDEN acabar en el servidor de un cliente. El servidor de
   sincronización es el NAS del colegio o el mini-PC del restaurante; subir
   ahí los leads de otros clientes y los precios sería regalárselos a quien
   tenga la clave de ese local. Por eso van por su propio destino, y eso se
   comprueba aquí explícitamente.
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { RAIZ, ejecutable, paso, fin, puertoLibre } from './ayuda.mjs';

const CLAVE_SYNKRA = 'clave-del-servidor-de-synkra';
const CLAVE_CLIENTE = 'clave-del-nas-del-colegio';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
};

/* Dos servidores: el de Synkra y el «del cliente». Tener los dos es lo que
   permite comprobar que no se cruzan. */
async function levantarServidor(clave, etiqueta) {
  const puerto = await puertoLibre();
  const datos = mkdtempSync(join(tmpdir(), `synkra-${etiqueta}-`));
  const proceso = spawn(process.execPath, [join(RAIZ, 'servidor', 'synkra-server.mjs')], {
    env: { ...process.env, CLAVE_LOCAL: clave, PUERTO: String(puerto), DATOS: datos },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((listo, fallo) => {
    const alarma = setTimeout(() => fallo(new Error(`El servidor ${etiqueta} no arrancó`)), 15000);
    proceso.stdout.on('data', (t) => {
      if (/Para pararlo|servidor de sincronizaci/i.test(String(t))) { clearTimeout(alarma); listo(); }
    });
    proceso.stderr.on('data', (t) => process.stderr.write(`[${etiqueta}] ${t}`));
  });
  return { puerto, proceso, datos, url: `http://127.0.0.1:${puerto}` };
}

const servidorSynkra = await levantarServidor(CLAVE_SYNKRA, 'synkra');
const servidorCliente = await levantarServidor(CLAVE_CLIENTE, 'cliente');

const PUERTO_WEB = await puertoLibre();
const web = createServer((peticion, respuesta) => {
  const pedido = decodeURIComponent(peticion.url.split('?')[0]);
  const destino = normalize(join(RAIZ, pedido === '/' ? 'index.html' : pedido));
  if (!destino.startsWith(RAIZ) || !existsSync(destino) || statSync(destino).isDirectory()) {
    respuesta.writeHead(404); respuesta.end('no está'); return;
  }
  respuesta.writeHead(200, { 'Content-Type': TIPOS[extname(destino)] || 'application/octet-stream' });
  respuesta.end(readFileSync(destino));
});
await new Promise((listo) => web.listen(PUERTO_WEB, listo));

const navegador = await chromium.launch({ executablePath: ejecutable, args: ['--no-sandbox'] });
const errores = [];

/** Un aparato de Synkra: entra como Álvaro y apunta a SU servidor. */
async function encender(nombre) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', serviceWorkers: 'block' });
  const pagina = await ctx.newPage();
  pagina.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
  await pagina.goto(`http://127.0.0.1:${PUERTO_WEB}/index.html`, { waitUntil: 'domcontentloaded' });
  await pagina.waitForSelector('.demo-card', { timeout: 15000 });
  await pagina.click('.demo-card:has-text("Álvaro Rodrigo")');
  await pagina.click('#login-submit');
  await pagina.waitForSelector('#app:not([hidden])', { timeout: 15000 });
  await pagina.evaluate((cfg) => {
    Sync.guardarConfig({
      synkraActivo: true, synkraDestino: 'local', synkraUrl: cfg.url, synkraClave: cfg.clave, cursores: {},
    });
  }, { url: servidorSynkra.url, clave: CLAVE_SYNKRA });
  return { nombre, pagina, ctx };
}

const sincronizar = async (a) => {
  const r = await a.pagina.evaluate(() => Sync.ahoraSynkra({ silencioso: true }));
  await a.pagina.waitForTimeout(300);
  return r;
};

const portatil = await encender('portátil de la oficina');
const movil = await encender('móvil de Álvaro');

paso('los dos aparatos entran como Synkra',
  await portatil.pagina.evaluate(() => Store.isSynkraAdmin()));

/* ---------------- 1. La agenda personal viaja de un aparato a otro ----- */

const apunte = await portatil.pagina.evaluate(() =>
  Avisos.apuntar({ titulo: 'Vuelo a Malabo', fecha: '2026-10-12', hora: '07:30', tipo: 'viaje' }));

const subida = await sincronizar(portatil);
paso('el portátil sube lo suyo', subida?.ok === true, JSON.stringify(subida));

await sincronizar(movil);
const enElMovil = await movil.pagina.evaluate((id) =>
  Store.synkra.apuntes.find((a) => a.id === id) || null, apunte.id);
paso('lo apuntado en el portátil aparece en el móvil', Boolean(enElMovil), enElMovil?.titulo || 'no llegó');
paso('con su hora y su tipo, no a medias',
  enElMovil?.hora === '07:30' && enElMovil?.tipo === 'viaje',
  `${enElMovil?.hora} · ${enElMovil?.tipo}`);

/* ------------------- 2. El CRM también, que era el agujero ------------- */

const lead = await portatil.pagina.evaluate(() => {
  const l = { id: S.uid('led'), nombre: 'Clínica de Bata', estado: 'demo', contacto: 'Dr. Nguema' };
  Store.synkra.leads.push(l);
  Store.touch('synkra.leads', l, null);
  Store.guardarYa();
  return l;
});

await sincronizar(portatil);
await sincronizar(movil);
const leadEnMovil = await movil.pagina.evaluate((id) =>
  Store.synkra.leads.find((l) => l.id === id) || null, lead.id);
paso('un lead del CRM llega al otro aparato', Boolean(leadEnMovil), leadEnMovil?.nombre || 'no llegó');

/* -------------------- 3. Y los cambios vuelven al revés ---------------- */

await movil.pagina.evaluate((id) => {
  const l = Store.synkra.leads.find((x) => x.id === id);
  l.estado = 'ganado';
  Store.touch('synkra.leads', l, null);
  Store.guardarYa();
}, lead.id);

await sincronizar(movil);
await sincronizar(portatil);
const vueltaAlPortatil = await portatil.pagina.evaluate((id) =>
  Store.synkra.leads.find((l) => l.id === id)?.estado, lead.id);
paso('y un cambio hecho en el móvil vuelve al portátil', vueltaAlPortatil === 'ganado', vueltaAlPortatil);

/* ------------- 4. Borrar en un aparato borra en el otro ---------------- */

await portatil.pagina.evaluate((id) => Avisos.borrar(id), apunte.id);
await sincronizar(portatil);
await sincronizar(movil);
const sigueEnMovil = await movil.pagina.evaluate((id) =>
  Store.synkra.apuntes.some((a) => a.id === id), apunte.id);
paso('lo borrado en un aparato desaparece del otro', !sigueEnMovil,
  'si no, resucitaría en la siguiente sincronización');

/* ------- 5. LO IMPORTANTE: nada de esto va al servidor del cliente ----- */

/*
   Se pregunta al servidor del colegio por todo lo que tenga, con su clave.
   Si algo de Synkra hubiera acabado ahí, saldría en esta respuesta.
*/
const loQueTieneElCliente = await portatil.pagina.evaluate(async (cfg) => {
  const salida = [];
  // Se prueban los dos identificadores: el del negocio de verdad y el
  // reservado de Synkra, por si se hubiera colado con ese nombre.
  for (const businessId of cfg.negocios) {
    try {
      const r = await fetch(`${cfg.url}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-synkra-local': cfg.clave },
        body: JSON.stringify({ businessId, deviceId: 'espia', desde: 0, cambios: [] }),
      });
      const j = await r.json();
      for (const c of j.cambios || []) salida.push(`${businessId}:${c.collection}`);
    } catch (e) { salida.push(`error:${e.message}`); }
  }
  return salida;
}, { url: servidorCliente.url, clave: CLAVE_CLIENTE, negocios: ['__synkra__', 'cualquiera'] });

const seColaron = loQueTieneElCliente.filter((x) => x.includes('synkra') || x.includes('leads') || x.includes('apuntes'));
paso('el servidor del cliente NO tiene nada de Synkra', seColaron.length === 0,
  seColaron.join(', ') || 'ni un registro');

/* Y sin configurar el destino de Synkra, no se sincroniza y se dice por qué. */
const sinConfigurar = await portatil.pagina.evaluate(async () => {
  Sync.guardarConfig({ synkraActivo: false });
  return Sync.ahoraSynkra({ silencioso: true });
});
paso('sin destino configurado no se sincroniza, y lo dice',
  sinConfigurar.ok === false && sinConfigurar.motivo === 'synkra_sin_configurar',
  JSON.stringify(sinConfigurar));

paso('nada de esto suelta errores de JavaScript', errores.length === 0, errores.slice(0, 3).join(' | '));

await navegador.close();
web.close();
for (const s of [servidorSynkra, servidorCliente]) {
  s.proceso.kill();
  rmSync(s.datos, { recursive: true, force: true });
}
fin();
