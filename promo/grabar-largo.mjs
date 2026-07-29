/* ==========================================================================
   Vídeo largo de SynkraOS · unos 100 segundos.
   Estructura de anuncio de producto: capítulos rotulados, un sector detrás de
   otro, y el argumento fuerte (funciona sin luz y sin internet) en el medio.

   Todo lo que se ve es la aplicación de verdad. El corte de conexión también:
   se corta la red del navegador y la aplicación reacciona sola contra un
   servidor Synkra que está corriendo durante la grabación.

     node promo/grabar-largo.mjs vertical
     node promo/grabar-largo.mjs horizontal
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, rmSync, readdirSync, renameSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const RAIZ = '/home/user/SYNKRAOS';
const BASE = '/tmp/claude-0/-home-user-SYNKRAOS/a1e898a0-fb6a-5076-85a3-7e89f0e3bc73/scratchpad';
const FFMPEG = `${BASE}/node_modules/ffmpeg-static/ffmpeg`;
const SALIDA = `${RAIZ}/promo`;

const modo = process.argv[2] || 'vertical';
const V = modo === 'vertical' ? { width: 720, height: 1280 } : { width: 1280, height: 720 };

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

const web = createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = join(RAIZ, rel === '/' ? 'index.html' : rel.replace(/^\//, ''));
  if (!existsSync(p)) { r.writeHead(404); r.end('no'); return; }
  r.writeHead(200, { 'Content-Type': TIPOS[extname(p)] || 'application/octet-stream' });
  r.end(readFileSync(p));
});
await new Promise((r) => web.listen(4661, r));

const datos = `${BASE}/promo-datos-largo`;
rmSync(datos, { recursive: true, force: true });
mkdirSync(datos, { recursive: true });
const sync = spawn('node', [`${RAIZ}/servidor/synkra-server.mjs`], {
  env: { ...process.env, PUERTO: '4701', DATOS: datos },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 1500));

const vids = `${BASE}/video-crudo-largo`;
rmSync(vids, { recursive: true, force: true });

const nav = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--lang=es-ES'],
  env: { ...process.env, LANG: 'es_ES.UTF-8', LC_ALL: 'es_ES.UTF-8' },
});
const ctx = await nav.newContext({
  viewport: V,
  recordVideo: { dir: vids, size: V },
  deviceScaleFactor: 1,
  locale: 'es-ES',
  timezoneId: 'Africa/Malabo',
});
const inicioGrabacion = Date.now();
const pag = await ctx.newPage();
const espera = (ms) => pag.waitForTimeout(ms);

/* ------------------------------------------------------------ ROTULACIÓN */

const MARCA = readFileSync(`${RAIZ}/sitio/assets/logo.svg`, 'utf8')
  .replace(/\n\s*/g, ' ')
  .replace(/#0B0B0B/g, '#000');

const vertical = modo === 'vertical';

const CSS = `
      #promo { position: fixed; inset: 0; z-index: 99999; pointer-events: none;
               font-family: 'DM Sans', sans-serif; }

      #promo .velo {
        position: absolute; left: 0; right: 0; bottom: 0; height: 44%;
        background: linear-gradient(to top, rgba(0,0,0,.95) 0%, rgba(0,0,0,.84) 42%, transparent 100%);
        opacity: 0; transition: opacity .35s ease;
      }
      #promo .velo.on { opacity: 1; }

      #promo .tarjeta {
        position: absolute; inset: 0; display: grid; place-content: center;
        justify-items: center; gap: 24px; text-align: center; padding: 8%;
        background: radial-gradient(80% 60% at 50% 32%, #101a16 0%, #050505 72%);
        opacity: 0; transition: opacity .45s ease;
      }
      #promo .tarjeta.on { opacity: 1; }
      #promo .tarjeta svg { width: ${vertical ? 170 : 130}px; height: ${vertical ? 170 : 130}px; }

      #promo .capitulo { font-size: ${vertical ? 17 : 15}px; letter-spacing: .28em;
        text-transform: uppercase; color: #16B981; font-weight: 600; }
      #promo .grande { font-family: 'Syne', sans-serif; font-weight: 800;
        font-size: ${vertical ? '58px' : '54px'}; letter-spacing: -.035em; color: #f2f2f2;
        line-height: 1.05; }
      #promo .grande em { color: #16B981; font-style: normal; }
      #promo .chico { font-size: ${vertical ? 23 : 21}px; color: #9aa39e; font-weight: 300;
        line-height: 1.5; max-width: 22ch; }

      #promo .rotulo {
        position: absolute; left: 6%; right: 6%; bottom: ${vertical ? '9%' : '7%'};
        text-align: center; font-family: 'Syne', sans-serif; font-weight: 800;
        font-size: ${vertical ? '46px' : '44px'}; letter-spacing: -.03em; line-height: 1.12;
        color: #fff; text-shadow: 0 2px 26px rgba(0,0,0,.9);
        opacity: 0; transform: translateY(14px); transition: opacity .35s ease, transform .35s ease;
      }
      #promo .rotulo.on { opacity: 1; transform: none; }
      #promo .rotulo em { color: #16B981; font-style: normal; }
      #promo .rotulo small { display: block; margin-top: 10px; font-family: 'DM Sans', sans-serif;
        font-weight: 300; font-size: ${vertical ? 22 : 20}px; color: #c9d2ce; letter-spacing: 0; }

      #promo .dedo {
        position: absolute; width: 62px; height: 62px; margin: -31px 0 0 -31px;
        border-radius: 50%; background: rgba(255,255,255,.28);
        border: 2px solid rgba(255,255,255,.72); opacity: 0;
        transition: left .40s cubic-bezier(.3,.8,.3,1), top .40s cubic-bezier(.3,.8,.3,1), opacity .2s, transform .16s;
      }
      #promo .dedo.on { opacity: 1; }
      #promo .dedo.toca { transform: scale(.72); background: rgba(22,185,129,.55); }

      #promo .foco {
        position: absolute; border-radius: 99px; opacity: 0;
        box-shadow: 0 0 0 3px #16B981, 0 0 34px 8px rgba(22,185,129,.6);
        transition: opacity .3s ease;
      }
      #promo .foco.on { opacity: 1; animation: latir 1.1s ease-in-out infinite; }
      @keyframes latir { 50% { box-shadow: 0 0 0 5px #16B981, 0 0 46px 14px rgba(22,185,129,.75); } }
`;

async function montarCapa() {
  await pag.addInitScript(({ css, marca }) => {
    const poner = () => {
      if (document.getElementById('promo')) return;
      const estilo = document.createElement('style');
      estilo.textContent = css;
      document.head.append(estilo);

      const capa = document.createElement('div');
      capa.id = 'promo';
      capa.innerHTML = `
        <div class="velo" id="p-velo"></div>
        <div class="tarjeta" id="p-tarjeta"></div>
        <div class="rotulo" id="p-rotulo"></div>
        <div class="dedo" id="p-dedo"></div>
        <div class="foco" id="p-foco"></div>`;
      document.body.append(capa);
      window.__marca = marca;

      // Si había una tarjeta puesta antes de la recarga, se vuelve a poner sin
      // transición: así el cambio de negocio queda tapado por completo.
      const guardada = sessionStorage.getItem('__promoCard');
      if (guardada) {
        const t = document.getElementById('p-tarjeta');
        t.style.transition = 'none';
        t.innerHTML = guardada.replace('[[MARCA]]', marca);
        t.classList.add('on');
        requestAnimationFrame(() => { t.style.transition = ''; });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner);
    else poner();
  }, { css: CSS, marca: MARCA });
}

const tarjeta = (html, on = true) =>
  pag.evaluate(({ html, on }) => {
    const t = document.getElementById('p-tarjeta');
    if (html !== null) t.innerHTML = html.replace('[[MARCA]]', window.__marca);
    t.classList.toggle('on', on);
    if (on && html !== null) sessionStorage.setItem('__promoCard', html);
    if (!on) sessionStorage.removeItem('__promoCard');
  }, { html, on });

const rotulo = (html) =>
  pag.evaluate((html) => {
    const r = document.getElementById('p-rotulo');
    const v = document.getElementById('p-velo');
    if (html === null) { r.classList.remove('on'); v.classList.remove('on'); return; }
    r.innerHTML = html;
    r.classList.add('on');
    v.classList.add('on');
  }, html);

const foco = (sel) =>
  pag.evaluate((sel) => {
    const f = document.getElementById('p-foco');
    if (!sel) { f.classList.remove('on'); return; }
    const e = document.querySelector(sel);
    if (!e) return;
    const c = e.getBoundingClientRect();
    Object.assign(f.style, { left: `${c.left - 6}px`, top: `${c.top - 6}px`, width: `${c.width + 12}px`, height: `${c.height + 12}px` });
    f.classList.add('on');
  }, sel);

async function tocar(sel, { pausa = 600 } = {}) {
  await cerrarVentana();
  const caja = await pag.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const c = e.getBoundingClientRect();
    return { x: c.left + c.width / 2, y: c.top + c.height / 2 };
  }, sel);
  if (!caja) return false;
  await pag.evaluate(({ x, y }) => {
    const d = document.getElementById('p-dedo');
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.classList.add('on');
  }, caja);
  await espera(420);
  await pag.evaluate(() => document.getElementById('p-dedo').classList.add('toca'));
  await espera(150);
  await pag.click(sel, { force: true }).catch(() => {});
  await pag.evaluate(() => document.getElementById('p-dedo').classList.remove('toca'));
  await espera(pausa);
  return true;
}

const soltarDedo = () => pag.evaluate(() => document.getElementById('p-dedo').classList.remove('on'));

/** Si una toma deja abierta una ventana, bloquearía todas las pulsaciones
    siguientes. Se cierra antes de continuar. */
const cerrarVentana = async () => {
  if (!(await pag.$('.modal-overlay'))) return;
  await pag.keyboard.press('Escape');
  await espera(350);
  // Si la ventana se resiste, se quita a lo bruto: aquí solo estamos
  // grabando, no probando el comportamiento de la aplicación.
  await pag.evaluate(() => document.querySelectorAll('.modal-overlay').forEach((o) => o.remove()));
  await espera(150);
};
const irA = async (v) => { await cerrarVentana(); await pag.evaluate((x) => document.querySelector(`[data-view="${x}"]`)?.click(), v); };

/** Cambia de negocio detrás de una tarjeta, que hace de cortinilla. */
async function entrarComo(email) {
  await cerrarVentana();
  const dentro = await pag.evaluate(() => document.getElementById('auth-screen')?.hidden === true);
  if (dentro) {
    // Salir pide confirmación y luego recarga la página. La capa se vuelve a
    // montar sola, con la tarjeta puesta, así que el corte no se ve.
    await pag.evaluate(() => document.querySelector('[data-action="auth:logout"]')?.click());
    await espera(500);
    await pag.evaluate(() => {
      const botones = [...document.querySelectorAll('.modal-overlay button')];
      (botones.find((b) => /cerrar sesión/i.test(b.textContent)) || botones.pop())?.click();
    });
    await pag.waitForLoadState('networkidle');
    await espera(900);
  }
  await pag.waitForSelector(`.demo-card[data-email="${email}"]`, { timeout: 15000 });
  await pag.click(`.demo-card[data-email="${email}"]`, { force: true });
  await pag.click('button[type=submit]', { force: true });
  await espera(1600);
}

/* ------------------------------------------------------------- PREPARADO */

// Se registra ANTES de cargar nada: así la capa existe desde el primer
// fotograma y también después de cada recarga.
await montarCapa();
await pag.goto('http://localhost:4661/', { waitUntil: 'networkidle' });
await espera(900);
await tarjeta('[[MARCA]]');
await espera(400);
await entrarComo('maria@estilomadrid.com');
await irA('agenda');
await espera(900);

const arranque = Date.now();
const T = [];
const marca = (n) => { const t = ((Date.now() - arranque) / 1000).toFixed(1); T.push([n, t]); console.log(`  ${n.padEnd(16)} ${t} s`); };

/* ------------------------------------------------------------------ TOMAS */

// 1 · Entrada en frío: la agenda de hoy, sin explicar nada todavía
await tarjeta(null, false);
await espera(700);
await rotulo('Un negocio<br>son mil cosas.');
await espera(2600);
await rotulo(null);
await espera(500);
marca('frío');

// 2 · Marca
await tarjeta(`[[MARCA]]<div class="grande">Syn<em>k</em>ra<em>OS</em></div><div class="chico">Todo tu negocio en una sola pantalla.</div>`);
await espera(3600);
await tarjeta(null, false);
await espera(600);
marca('marca');

// 3 · El día de hoy
await irA('inicio');
await espera(1100);
await rotulo('Al abrir, lo de hoy.<small>Sin buscar. Sin abrir cinco programas.</small>');
await espera(3400);
await rotulo(null);
await espera(400);

await irA('agenda');
await espera(1000);
await rotulo('La agenda,<br>al minuto.');
await espera(3000);
await rotulo(null);
await espera(400);
marca('inicio+agenda');

// 4 · Cobrar
await irA('pos');
await espera(1100);
await rotulo('Cobrar,<br>en <em>dos toques.</em>');
await espera(900);
await tocar('.pos-product:nth-of-type(1)', { pausa: 650 });
await tocar('.pos-product:nth-of-type(2)', { pausa: 650 });
await tocar('.pos-product:nth-of-type(1)', { pausa: 900 });
await soltarDedo();
await espera(1400);
await rotulo(null);
await espera(400);
marca('cobro');

// 5 · Stock
await irA('inventario');
await espera(1100);
await rotulo('El stock<br>avisa <em>solo.</em><small>Antes de quedarte sin producto.</small>');
await espera(3400);
await rotulo(null);
await espera(500);
marca('stock');

// 6 · Capítulo: cada sector
await tarjeta(`<div class="capitulo">Cada sector</div><div class="grande">Lo tuyo,<br>y solo <em>lo tuyo.</em></div><div class="chico">Se activa lo que usas. Lo demás ni aparece.</div>`);
await espera(3600);
await tarjeta(null, false);
await espera(600);

await entrarComo('carlos@lacocina.com');
await irA('mesas');
await espera(1100);
await rotulo('Restaurante:<br>sala y cocina.');
await espera(2600);
await irA('cocina');
await espera(2400);
await rotulo(null);
await espera(400);
marca('restaurante');

await entrarComo('miguel@talleresnervion.com');
await irA('ordenes');
await espera(1200);
await rotulo('Taller:<br>vehículos y órdenes.');
await espera(2600);
await irA('vehiculos');
await espera(2200);
await rotulo(null);
await espera(400);
marca('taller');

await entrarComo('direccion@colegiosantaisabel.gq');
await irA('alumnos');
await espera(1200);
await rotulo('Colegio:<br>alumnos, notas<br>y recibos.');
await espera(2600);
await irA('notas');
await espera(2200);
await irA('recibos');
await espera(2200);
await rotulo(null);
await espera(400);
marca('colegio');

// 7 · Capítulo: el argumento fuerte
await tarjeta(`<div class="capitulo">Lo que de verdad importa</div><div class="grande">Sin internet.<br>Sin <em>luz.</em></div>`);
await espera(3400);
await tarjeta(null, false);
await espera(600);

await pag.evaluate(() => {
  Sync.guardarConfig({ url: 'http://127.0.0.1:4701', activo: true });
  Sync.arrancar();
});
await espera(2200);
await irA('asistencia');
await espera(1100);

await rotulo('Pasar lista:<br>tres toques.');
for (let i = 0; i < 3; i += 1) {
  await tocar(`.roll__row:nth-of-type(${i + 1}) .mark[data-estado="presente"]`, { pausa: 500 });
}
await soltarDedo();
await rotulo(null);
await espera(500);
marca('lista');

await tarjeta(`<div class="grande">Aquí la luz<br>se va.</div>`);
await espera(300);
await ctx.setOffline(true);
await pag.evaluate(() => window.dispatchEvent(new Event('offline')));
await espera(2400);
await tarjeta(null, false);
await espera(700);

await foco('#sync-chip');
await rotulo('La aplicación,<br><em>no.</em><small>Todo se guarda en la tablet.</small>');
await espera(1600);
for (const [fila, estado] of [[2, 'retraso'], [3, 'falta']]) {
  await tocar(`.roll__row:nth-of-type(${fila}) .mark[data-estado="${estado}"]`, { pausa: 620 });
}
await soltarDedo();
await espera(1300);
await rotulo(null);
await foco(null);
await espera(400);
marca('offline');

await ctx.setOffline(false);
await pag.evaluate(() => { window.dispatchEvent(new Event('online')); Sync.ahora({ silencioso: true }); });
await espera(1800);
await foco('#sync-chip');
await rotulo('Y al volver,<br>se pone al día <em>sola.</em><small>Nadie tiene que acordarse de nada.</small>');
await espera(3600);
await rotulo(null);
await foco(null);
await espera(500);
marca('online');

// 8 · Permisos
await tarjeta(`<div class="capitulo">Permisos</div><div class="grande">Cada uno ve<br><em>lo suyo.</em></div>`);
await espera(3200);
await tarjeta(null, false);
await espera(600);

await entrarComo('ana@lacocina.com');
await espera(900);
await rotulo('Un empleado<br>no ve la caja.<small>Ni las nóminas, ni los datos del resto.</small>');
await espera(3600);
await rotulo(null);
await espera(500);
marca('empleado');

// 9 · Datos
await tarjeta(`<div class="capitulo">Tus datos</div><div class="grande">Copias cifradas.<br>Y tu <em>firma.</em></div><div class="chico">Nadie las abre sin que tú lo autorices. Cada apertura queda registrada.</div>`);
await espera(4200);
await tarjeta(null, false);
await espera(500);
marca('datos');

// 10 · Multiplataforma y cierre
await tarjeta(`<div class="capitulo">Donde quieras</div><div class="grande">Tablet. Móvil.<br>Ordenador.</div><div class="chico">La misma aplicación, instalada de verdad. Sin navegador.</div>`);
await espera(4000);
await tarjeta(`[[MARCA]]<div class="grande">Se compra <em>una vez.</em><br>Sin cuotas.</div>`);
await espera(3800);
await tarjeta(`<div class="grande">synkra<em>os</em>.es</div>`);
await espera(2800);
marca('cierre');

console.log(`duración: ${((Date.now() - arranque) / 1000).toFixed(1)} s`);
for (const [n, t] of T) console.log(`  ${n.padEnd(16)} ${t} s`);

await ctx.close();
await nav.close();
web.close();
sync.kill();

/* ------------------------------------------------------------ CONVERSIÓN */

const crudo = join(vids, readdirSync(vids).find((f) => f.endsWith('.webm')));
mkdirSync(SALIDA, { recursive: true });
const nombre = `synkraos-largo-${modo}`;
const recorte = Math.max(0, (arranque - inicioGrabacion) / 1000 - 0.3);

execFileSync(FFMPEG, [
  '-y', '-ss', recorte.toFixed(2), '-i', crudo,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '22',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30',
  join(SALIDA, `${nombre}.mp4`),
], { stdio: 'ignore' });

rmSync(crudo, { force: true });
console.log(`→ promo/${nombre}.mp4`);
