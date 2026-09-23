/* ==========================================================================
   Que las cuentas de la gente lleguen a todas las tablets.

   ------------------------------------------------------------------------
   POR QUÉ NO ESTABA Y POR QUÉ IMPORTA

   Las cuentas viven en `data.users`, una lista global del aparato con la
   gente de todos los negocios mezclada — no en el bucket de un negocio. Como
   no estaba en las colecciones que se sincronizan, y nadie anotaba sus
   cambios, TODO lo de personal se quedaba en la tablet donde se hizo.

   En un negocio de verdad eso es: das de alta al camarero en la tablet de la
   barra, y en la de la sala esa persona no existe. No puede entrar. Hay que
   crearla otra vez a mano, con el riesgo de acabar con dos fichas distintas
   y los fichajes repartidos entre las dos.

   Aquí se comprueba el caso entero, que es el que se prueba al montar un
   cliente: un jefe y un empleado dados de alta en un aparato, usables desde
   el otro.

   Y la parte que hay que vigilar más que ninguna: que al sincronizar un
   negocio NO viajen las cuentas de los demás. La lista es global, así que
   sin filtro la tablet de un cliente recibiría el personal de todos.
   ========================================================================== */

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { RAIZ, ejecutable, paso, fin, puertoLibre } from './ayuda.mjs';

const CLAVE = 'clave-del-restaurante';
const PUERTO = await puertoLibre();
const datos = mkdtempSync(join(tmpdir(), 'synkra-cuentas-'));
const servidor = spawn(process.execPath, [join(RAIZ, 'servidor', 'synkra-server.mjs')], {
  env: { ...process.env, CLAVE_LOCAL: CLAVE, PUERTO: String(PUERTO), DATOS: datos },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((ok, ko) => {
  const t = setTimeout(() => ko(new Error('el servidor no arrancó')), 15000);
  servidor.stdout.on('data', (d) => { if (/Para pararlo|sincronizaci/i.test(String(d))) { clearTimeout(t); ok(); } });
});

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
    Sync.guardarConfig({ destino: 'local', url: cfg.url, clave: cfg.clave, activo: true, cursores: {} });
  }, { url: `http://127.0.0.1:${PUERTO}`, clave: CLAVE });
  return { nombre, pagina };
}

const sincronizar = async (a) => {
  const r = await a.pagina.evaluate(() => Sync.ahora({ silencioso: true }));
  await a.pagina.waitForTimeout(300);
  return r;
};

const barra = await encender('tablet de la barra');
const sala = await encender('tablet de la sala');

/* ---------------- 1. El jefe da de alta a un empleado ------------------ */

const empleado = await barra.pagina.evaluate(() => {
  const u = {
    id: S.uid('usr'), businessId: Store.business.id, name: 'Nuevo Camarero',
    email: 'camarero@lacocina.com', role: 'empleado', position: 'Camarero',
    salary: 1300, status: 'activo', mustSetPassword: true, createdAt: new Date().toISOString(),
  };
  Store.data.users.push(u);
  Store.touch('users', u, Store.business.id);
  Store.guardarYa();
  return u;
});

const subida = await sincronizar(barra);
paso('la tablet de la barra sube el alta', subida?.ok === true, JSON.stringify(subida?.motivo || 'ok'));

await sincronizar(sala);
const enSala = await sala.pagina.evaluate((id) =>
  Store.data.users.find((u) => u.id === id) || null, empleado.id);
paso('el empleado nuevo aparece en la tablet de la sala', Boolean(enSala),
  enSala?.name || 'NO LLEGÓ · sin esto habría que darlo de alta en cada tablet');
paso('con su puesto y su rol, no a medias',
  enSala?.role === 'empleado' && enSala?.position === 'Camarero',
  `${enSala?.role} · ${enSala?.position}`);
paso('y marcado para que estrene contraseña al entrar', enSala?.mustSetPassword === true);

/* -------- 2. La contraseña que estrena en un sitio vale en el otro ----- */

await sala.pagina.evaluate(async (id) => {
  const u = Store.data.users.find((x) => x.id === id);
  const { salt, hash } = await Store.hashPassword('sucontraseña123');
  u.salt = salt; u.passwordHash = hash; u.mustSetPassword = false;
  Store.touch('users', u, u.businessId);
  Store.guardarYa();
}, empleado.id);

await sincronizar(sala);
await sincronizar(barra);
const enBarra = await barra.pagina.evaluate((id) => {
  const u = Store.data.users.find((x) => x.id === id);
  return { tieneClave: Boolean(u?.passwordHash), lePiden: u?.mustSetPassword };
}, empleado.id);
paso('la contraseña que estrena viaja a la otra tablet',
  enBarra.tieneClave && enBarra.lePiden === false,
  'si no, se la volverían a pedir en cada aparato');

/* ------------- 3. Quitarle el acceso se lo quita en todas -------------- */

await barra.pagina.evaluate((id) => {
  Store.data.users = Store.data.users.filter((u) => u.id !== id);
  Store.track('users', id, 'delete', Store.business.id);
  Store.guardarYa();
}, empleado.id);
await sincronizar(barra);
await sincronizar(sala);
const sigueEnSala = await sala.pagina.evaluate((id) =>
  Store.data.users.some((u) => u.id === id), empleado.id);
paso('dar de baja a alguien le quita el acceso en TODAS las tablets', !sigueEnSala,
  'si no, el despedido sigue entrando por la tablet de al lado');

/* ------- 4. LO IMPORTANTE: un negocio no puede tocar cuentas de otro ---- */

/*
   Se planta LA MISMA cuenta, con el mismo identificador, en las dos tablets y
   marcada como de OTRO negocio (la peluquería). Ponerla a mano en ambas es
   necesario: los datos de ejemplo se generan por separado en cada aparato, así
   que sus identificadores no coinciden y la primera versión de esta prueba
   estaba comprobando el borrado de algo que en la otra tablet nunca existió.

   Luego se anota por error en la cola de salida del restaurante, que es como
   ocurriría de verdad: nadie hace esto a propósito.
*/
const ID_AJENO = 'usr_de_la_peluqueria';
for (const aparato of [barra, sala]) {
  await aparato.pagina.evaluate((id) => {
    Store.data.users.push({
      id, businessId: 'PELU-001', name: 'María de la peluquería',
      email: 'maria@estilomadrid.com', role: 'admin', status: 'activo',
    });
    Store.guardarYa();
  }, ID_AJENO);
}

const antes = await sala.pagina.evaluate((id) =>
  Store.data.users.some((u) => u.id === id), ID_AJENO);
paso('la cuenta ajena está en las dos tablets antes de empezar', antes);

await barra.pagina.evaluate((id) => {
  const otro = Store.data.users.find((u) => u.id === id);
  Store.touch('users', otro, Store.business.id); // el error: negocio equivocado
  Store.guardarYa();
}, ID_AJENO);

await sincronizar(barra);
await sincronizar(sala);

const despues = await sala.pagina.evaluate((id) => {
  const u = Store.data.users.find((x) => x.id === id);
  return { existe: Boolean(u), negocio: u?.businessId || null };
}, ID_AJENO);

/* Al empaquetar solo se miran los usuarios DEL negocio que se sincroniza, así
   que la cuenta ajena ni se encuentra: sale del paquete como un borrado. Lo
   que hay que garantizar es que ese borrado NO se aplique sobre una cuenta de
   otro negocio, porque dejaría a esa persona sin poder entrar en el suyo y
   nadie sabría por qué. */
paso('el canal de un negocio NO borra cuentas de otro', despues.existe,
  despues.existe ? 'la de la peluquería sigue ahí' : 'SE HA BORRADO');
paso('y la cuenta conserva su negocio, no se la queda el que sincronizó',
  despues.negocio === 'PELU-001', `es de «${despues.negocio}»`);

/*
   La OTRA mitad del mismo agujero: un UPSERT ajeno tampoco puede pisar una
   cuenta de otro negocio. Se planta la misma cuenta con el mismo id en las dos
   tablets —una colisión como la de arriba—, pero en la sala es de la
   peluquería (vieja) y en la barra es del restaurante. La barra la sube como
   upsert; la sala, al recibirla, no puede sobreescribir la suya ni llevársela
   al restaurante, porque dejaría a esa persona fuera de la peluquería.
*/
const ID_UPSERT = 'usr_colision_upsert';
await sala.pagina.evaluate((id) => {
  Store.data.users.push({
    id, businessId: 'PELU-001', name: 'Lucía de la peluquería',
    email: 'lucia@estilomadrid.com', role: 'admin', status: 'activo',
    updatedAt: '2020-01-01T00:00:00.000Z', // vieja: si algo la pisa es por el agujero, no por recencia
  });
  Store.guardarYa();
}, ID_UPSERT);

await barra.pagina.evaluate((id) => {
  const u = {
    id, businessId: Store.business.id, name: 'Camarero del restaurante',
    email: 'otro@lacocina.com', role: 'empleado', status: 'activo',
  };
  Store.data.users.push(u);
  Store.touch('users', u, Store.business.id); // upsert legítimo en la barra
  Store.guardarYa();
}, ID_UPSERT);

await sincronizar(barra);
await sincronizar(sala);

const trasUpsert = await sala.pagina.evaluate((id) => {
  const u = Store.data.users.find((x) => x.id === id);
  return { negocio: u?.businessId || null, nombre: u?.name || null };
}, ID_UPSERT);
paso('el canal de un negocio NO se queda una cuenta de otro por upsert',
  trasUpsert.negocio === 'PELU-001',
  `es de «${trasUpsert.negocio}» (${trasUpsert.nombre})`);

paso('nada de esto suelta errores', errores.length === 0, errores.slice(0, 2).join(' | '));

await navegador.close();
web.close();
servidor.kill();
rmSync(datos, { recursive: true, force: true });
fin();
