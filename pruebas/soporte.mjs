/* ==========================================================================
   Ayudar a un cliente que está a 4.000 km.

   Lo que se defiende aquí, por orden de importancia:

   1. QUE EL PERMISO SEA DE VERDAD. Una orden de soporte que se cumpliera sin
      que nadie del negocio dijera que sí convertiría el cartel en decoración,
      y la promesa que se le hace a la clínica —«solo entramos cuando nos
      dejáis»— en mentira. Se comprueba el «no» tanto como el «sí».

   2. Que un permiso concedido no valga para siempre. Si un «sí» de hace un
      mes sirviera para la siguiente petición, el permiso sería un pase.

   3. Que el parte de estado NO lleve datos del negocio. Es lo que hace que
      esto se pueda enseñar a un cliente sin sonrojo.

   4. Que la orden y la respuesta VIAJEN entre aparatos de verdad, contra el
      servidor de verdad. Un soporte que solo funciona en el mismo navegador
      no sirve para nada: el aparato al que hay que ayudar está en Bata.
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { RAIZ, ejecutable, paso, fin, puertoLibre } from './ayuda.mjs';

const CLAVE = 'clave-de-prueba-del-local';
/* Puertos que el sistema da por libres, no números fijos: ver `puertoLibre`
   en ayuda.mjs. Con números fijos, una prueba cortada a medias dejaba el
   servidor vivo y tumbaba la siguiente ejecución por `EADDRINUSE`. */
const PUERTO_SERVIDOR = await puertoLibre();
const PUERTO_WEB = await puertoLibre();

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
};

const datos = mkdtempSync(join(tmpdir(), 'synkra-soporte-'));
const servidorSync = spawn(process.execPath, [join(RAIZ, 'servidor', 'synkra-server.mjs')], {
  env: { ...process.env, CLAVE_LOCAL: CLAVE, PUERTO: String(PUERTO_SERVIDOR), DATOS: datos },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((listo, fallo) => {
  const alarma = setTimeout(() => fallo(new Error('El servidor no arrancó a tiempo')), 15000);
  servidorSync.stdout.on('data', (t) => {
    if (/Para pararlo|servidor de sincronizaci/i.test(String(t))) { clearTimeout(alarma); listo(); }
  });
  servidorSync.stderr.on('data', (t) => process.stderr.write(`[servidor] ${t}`));
});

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
    Sync.guardarConfig({ destino: 'local', url: cfg.url, clave: cfg.clave, activo: true, cursores: {} });
  }, { url: `http://127.0.0.1:${PUERTO_SERVIDOR}`, clave: CLAVE });
  return { nombre, pagina, ctx };
}

const sincronizar = async (a) => {
  await a.pagina.evaluate(() => Sync.ahora({ silencioso: true }));
  await a.pagina.waitForTimeout(300);
};

const tablet = await encender('tablet del cliente');
const oficina = await encender('oficina de Synkra');

// Que los dos se conozcan: cada uno se da de alta y sube su ficha.
await sincronizar(tablet);
await sincronizar(oficina);
await sincronizar(tablet);

const idTablet = await tablet.pagina.evaluate(() => Geo.idDispositivo());
const laVeLaOficina = await oficina.pagina.evaluate(
  (id) => Geo.dispositivos().some((d) => d.id === id), idTablet);
paso('la oficina ve la tablet del cliente en el parque', laVeLaOficina, idTablet);

/* ---------- 1. Sin permiso no pasa nada: el cliente dice que no --------- */

/* La orden se da igual que la da el botón del panel. */
await oficina.pagina.evaluate((id) => Geo.ordenar(id, 'diagnostico'), idTablet);
await sincronizar(oficina);
await sincronizar(tablet);

const saleElCartel = await tablet.pagina.waitForSelector('.modal', { timeout: 8000 }).catch(() => null);
paso('a la tablet le sale un cartel pidiendo permiso', Boolean(saleElCartel),
  'sin esto, Synkra entraría sin avisar');

const textoCartel = await tablet.pagina.evaluate(() => document.querySelector('.modal')?.textContent || '');
paso('el cartel dice qué se va a enviar', /parte de estado/i.test(textoCartel));
paso('y dice explícitamente qué NO se envía', /no se env[íi]a ning[úu]n dato del negocio/i.test(textoCartel),
  textoCartel.slice(0, 90));

// El cliente dice que no.
await tablet.pagina.click('.modal .btn--ghost');
await tablet.pagina.waitForTimeout(400);

const trasElNo = await tablet.pagina.evaluate(() => {
  const yo = Geo.yo();
  return { permiso: yo?.ordenPermiso, resultado: yo?.ordenResultado };
});
paso('si el cliente dice que no, no se manda nada', trasElNo.permiso === 'no' && !trasElNo.resultado,
  JSON.stringify(trasElNo));

await sincronizar(tablet);
await sincronizar(oficina);
const loVeLaOficina = await oficina.pagina.evaluate(
  (id) => Geo.dispositivos().find((d) => d.id === id)?.ordenPermiso, idTablet);
paso('y la oficina se entera de que se ha rechazado', loVeLaOficina === 'no',
  'si no se enterase, se quedaría esperando un parte que no va a llegar');

/* ---------- 2. Un «no» no se pregunta otra vez sola ------------------- */

await tablet.pagina.evaluate(() => Geo.obedecer());
await tablet.pagina.waitForTimeout(400);
const insiste = await tablet.pagina.evaluate(() => Boolean(document.querySelector('.modal')));
paso('y no se le vuelve a preguntar una y otra vez', !insiste,
  'un cartel que reaparece acaba con alguien pulsando «Permitir» sin leerlo');

/* ---------- 3. Con permiso: llega el parte, y sin datos del negocio ---- */

// Segunda petición: el «no» de antes no puede valer como respuesta.
await oficina.pagina.evaluate((id) => Geo.ordenar(id, 'diagnostico'), idTablet);
await sincronizar(oficina);
await sincronizar(tablet);

const vuelveAPreguntar = await tablet.pagina.waitForSelector('.modal', { timeout: 8000 }).catch(() => null);
paso('una petición nueva vuelve a pedir permiso', Boolean(vuelveAPreguntar),
  'si no, un «sí» de hace un mes valdría para siempre');

await tablet.pagina.click('.modal .btn--primary');
await tablet.pagina.waitForTimeout(800);

const parte = await tablet.pagina.evaluate(() => Geo.yo()?.ordenResultado || null);
paso('con permiso, el parte se rellena', Boolean(parte && parte.hechoEl));
paso('y trae lo que hace falta para ayudar',
  Boolean(parte?.version) && typeof parte?.sincronizacion?.pendientes === 'number',
  `v${parte?.version} · ${parte?.sincronizacion?.pendientes} pendientes`);

/* Lo más importante del parte es lo que NO lleva. */
const texto = JSON.stringify(parte);
const nombresDelNegocio = await tablet.pagina.evaluate(() =>
  (Store.bucket().clientes || []).slice(0, 5).map((c) => c.nombre).filter(Boolean));

const seCuela = nombresDelNegocio.filter((n) => texto.includes(n));
paso('el parte NO lleva ni un nombre de cliente', seCuela.length === 0, seCuela.join(', '));

/*
   Se buscan datos personales solo en los TEXTOS del parte, no en el JSON
   entero.

   La primera versión miraba la cadena completa y era intermitente: el parte
   lleva la cuota de disco del aparato («cuota: 1073741824»), y un número de
   diez cifras tiene exactamente la misma forma que un teléfono. Según lo que
   el navegador dijera ese día, la prueba pasaba o no — el peor tipo de
   prueba, porque enseña un fallo que no existe y esconde el día que exista.

   Los números del parte son cuotas, contadores y tamaños: ninguno puede ser
   un teléfono. Lo que hay que vigilar son los campos de texto.
*/
const textos = [];
(function recoger(v) {
  if (typeof v === 'string') textos.push(v);
  else if (v && typeof v === 'object') Object.values(v).forEach(recoger);
}(parte));
// Y de esos textos se apartan las fechas, que son la otra cosa con forma de
// teléfono: «2026-08-09» son diez caracteres de dígitos y guiones.
const soloTexto = textos.join(' | ').replace(/\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?/g, '');

paso('ni correos ni teléfonos',
  !/@[\w-]+\.\w+/.test(soloTexto) && !/\+?\d[\d\s().-]{8,}\d/.test(soloTexto),
  soloTexto.slice(0, 100));

await sincronizar(tablet);
await sincronizar(oficina);
const parteEnOficina = await oficina.pagina.evaluate(
  (id) => Geo.dispositivos().find((d) => d.id === id)?.ordenResultado || null, idTablet);
paso('y el parte llega a la oficina', Boolean(parteEnOficina?.version),
  parteEnOficina?.version || 'no llegó');

/* ---------- 4. Los fallos se apuntan solos y viajan ------------------- */

await tablet.pagina.evaluate(() => {
  // Un error de verdad, del tipo que revienta una pantalla a medias.
  Diagnostico.apuntar('No se puede leer la propiedad «precio» de undefined', {
    donde: 'js/app.js:1234', pila: 'en cobrarMesa (js/app.js:1234)',
  });
});
const apuntada = await tablet.pagina.evaluate(() => Diagnostico.incidencias()[0] || null);
paso('un fallo queda apuntado', Boolean(apuntada?.mensaje), apuntada?.mensaje);
paso('con la pantalla y la versión, que es lo que hace falta para reproducirlo',
  Boolean(apuntada?.version) && apuntada?.aparato === idTablet);

// El mismo error otra vez no llena la lista: suma.
await tablet.pagina.evaluate(() => {
  for (let i = 0; i < 5; i += 1) {
    Diagnostico.apuntar('No se puede leer la propiedad «precio» de undefined', { donde: 'js/app.js:1234' });
  }
});
const contadas = await tablet.pagina.evaluate(() => Diagnostico.incidencias().length);
const veces = await tablet.pagina.evaluate(() => Diagnostico.incidencias()[0]?.veces);
paso('el mismo fallo repetido no llena la lista', contadas === 1 && veces === 6,
  `${contadas} incidencias, ${veces} veces`);

// Y lo que arrastre datos personales se recorta ANTES de guardarse.
const limpia = await tablet.pagina.evaluate(() =>
  Diagnostico.limpiar('Falló al guardar a ana.martinez@lacocina.com con teléfono +240 222 123 456 y DNI 12345678'));
paso('un error con datos dentro se limpia antes de guardarlo',
  !limpia.includes('@lacocina.com') && !limpia.includes('222 123 456') && !limpia.includes('12345678'),
  limpia);

/* Pero limpiar de más también rompe: la fecha es lo primero que se mira para
   entender un fallo, y tiene la misma pinta que un teléfono. */
const conFecha = await tablet.pagina.evaluate(() =>
  Diagnostico.limpiar('Falló el cierre del 2026-08-09 al llamar a ana@lacocina.com'));
paso('y una fecha sobrevive a la limpieza', conFecha.includes('2026-08-09'), conFecha);
paso('sin dejar de tapar el correo que iba al lado', !conFecha.includes('@lacocina.com'), conFecha);

await sincronizar(tablet);
await sincronizar(oficina);
const fallosEnOficina = await oficina.pagina.evaluate(() => Diagnostico.incidencias().length);
paso('los fallos del cliente llegan a Synkra sin que nadie llame', fallosEnOficina >= 1,
  `${fallosEnOficina} en la oficina`);

/* ---------- 5. Las órdenes de seguridad NO piden permiso -------------- */

/* Esto es deliberado y conviene que quede escrito en una prueba: bloquear una
   tablet robada preguntándole al ladrón si le parece bien no tendría sentido. */
const pidenPermiso = await tablet.pagina.evaluate(() => ({
  bloquear: Geo.necesitaPermiso('bloquear'),
  borrar: Geo.necesitaPermiso('borrar-datos'),
  diagnostico: Geo.necesitaPermiso('diagnostico'),
}));
paso('bloquear y borrar siguen sin pedir permiso', !pidenPermiso.bloquear && !pidenPermiso.borrar,
  'van contra un ladrón, no contra el cliente');
paso('y las de ayudar sí lo piden', pidenPermiso.diagnostico);

paso('nada de esto suelta errores de JavaScript', errores.length === 0, errores.slice(0, 3).join(' | '));

await navegador.close();
web.close();
servidorSync.kill();
rmSync(datos, { recursive: true, force: true });
fin();
