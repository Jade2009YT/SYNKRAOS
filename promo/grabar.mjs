/* Graba el vídeo promocional conduciendo la aplicación de verdad.
   El corte de red es real: se corta la conexión del navegador y el aviso
   cambia solo. Nada está trucado ni montado a mano. */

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
const corto = process.argv.includes('--corto');
const V = modo === 'vertical' ? { width: 720, height: 1280 } : { width: 1280, height: 720 };

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

/* --- servidor de la app --- */
const web = createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = join(RAIZ, rel === '/' ? 'index.html' : rel.replace(/^\//, ''));
  if (!existsSync(p)) { r.writeHead(404); r.end('no'); return; }
  r.writeHead(200, { 'Content-Type': TIPOS[extname(p)] || 'application/octet-stream' });
  r.end(readFileSync(p));
});
await new Promise((r) => web.listen(4660, r));

/* --- servidor de sincronización de verdad --- */
const datos = `${BASE}/promo-datos`;
rmSync(datos, { recursive: true, force: true });
mkdirSync(datos, { recursive: true });
const sync = spawn('node', [`${RAIZ}/servidor/synkra-server.mjs`], {
  env: { ...process.env, PUERTO: '4700', DATOS: datos },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 1500));

const vids = `${BASE}/video-crudo`;
rmSync(vids, { recursive: true, force: true });

const nav = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--lang=es-ES'],
  // Chrome pinta el selector de fecha con el idioma de su propia interfaz,
  // que sale del entorno. Sin esto el vídeo de un producto español enseña
  // fechas americanas.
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

async function montarCapa() {
  await pag.addStyleTag({
    content: `
      #promo { position: fixed; inset: 0; z-index: 99999; pointer-events: none;
               font-family: 'DM Sans', sans-serif; }
      #promo .tarjeta {
        position: absolute; inset: 0; display: grid; place-content: center;
        justify-items: center; gap: 26px; text-align: center; padding: 8%;
        background: radial-gradient(80% 60% at 50% 30%, #101a16 0%, #050505 70%);
        opacity: 0; transition: opacity .5s ease;
      }
      #promo .tarjeta.on { opacity: 1; }
      #promo .tarjeta svg { width: 190px; height: 190px; }
      #promo .grande { font-family: 'Syne', sans-serif; font-weight: 800;
        font-size: clamp(30px, 6.4vw, 62px); letter-spacing: -.035em; color: #f2f2f2;
        line-height: 1.06; }
      #promo .grande em { color: #16B981; font-style: normal; }
      #promo .chico { font-size: clamp(15px, 2.6vw, 24px); color: #9aa39e; font-weight: 300; }

      #promo .velo {
        position: absolute; left: 0; right: 0; bottom: 0; height: 42%;
        background: linear-gradient(to top, rgba(0,0,0,.94) 0%, rgba(0,0,0,.82) 40%, transparent 100%);
        opacity: 0; transition: opacity .38s ease;
      }
      #promo .velo.on { opacity: 1; }

      #promo .rotulo {
        position: absolute; left: 5%; right: 5%; bottom: ${modo === 'vertical' ? '9%' : '7%'};
        text-align: center; font-family: 'Syne', sans-serif; font-weight: 800;
        font-size: ${modo === 'vertical' ? 'clamp(26px, 5.4vw, 52px)' : '46px'}; letter-spacing: -.03em; line-height: 1.1;
        color: #fff; text-shadow: 0 2px 26px rgba(0,0,0,.85), 0 0 60px rgba(0,0,0,.7);
        opacity: 0; transform: translateY(14px); transition: opacity .38s ease, transform .38s ease;
      }
      #promo .rotulo.on { opacity: 1; transform: none; }
      #promo .rotulo em { color: #16B981; font-style: normal; }

      #promo .dedo {
        position: absolute; width: 62px; height: 62px; margin: -31px 0 0 -31px;
        border-radius: 50%; background: rgba(255,255,255,.30);
        border: 2px solid rgba(255,255,255,.75); opacity: 0;
        transition: left .42s cubic-bezier(.3,.8,.3,1), top .42s cubic-bezier(.3,.8,.3,1), opacity .2s, transform .16s;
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
    `,
  });
  await pag.evaluate((marca) => {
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
  }, MARCA);
}

const tarjeta = (html, on = true) =>
  pag.evaluate(({ html, on }) => {
    const t = document.getElementById('p-tarjeta');
    if (html !== null) t.innerHTML = html.replace('[[MARCA]]', window.__marca);
    t.classList.toggle('on', on);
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

/** Mueve el círculo hasta el elemento, lo "toca" y hace la pulsación real. */
async function tocar(sel, { pausa = 620 } = {}) {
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
  await espera(430);
  await pag.evaluate(() => document.getElementById('p-dedo').classList.add('toca'));
  await espera(150);
  await pag.click(sel, { force: true });
  await pag.evaluate(() => document.getElementById('p-dedo').classList.remove('toca'));
  await espera(pausa);
  return true;
}

const soltarDedo = () => pag.evaluate(() => document.getElementById('p-dedo').classList.remove('on'));

/* ------------------------------------------------------------- PREPARADO */

await pag.goto('http://localhost:4660/', { waitUntil: 'networkidle' });
await espera(900);
await montarCapa();
await tarjeta('[[MARCA]]');
await espera(400);

await pag.click('.demo-card[data-email="direccion@colegiosantaisabel.gq"]');
await pag.click('button[type=submit]');
await espera(1400);
await pag.evaluate(() => {
  Sync.guardarConfig({ url: 'http://127.0.0.1:4700', activo: true });
  Sync.arrancar();
});
await espera(2500);
const irA = (v) => pag.evaluate((x) => document.querySelector(`[data-view="${x}"]`)?.click(), v);
await irA('asistencia');
await espera(900);
// Que arranque con la lista a medias, como a mitad de mañana.
await pag.evaluate(() => window.scrollTo(0, 0));

/* ------------------------------------------------------------------ TOMAS */

const T = [];
const arranque = Date.now();
const marca = (n) => T.push([n, Date.now()]);
const t0 = Date.now();
marca('inicio');

if (!corto) {
  // 1 · Rótulo de entrada
  await tarjeta(`[[MARCA]]<div class="grande">Syn<em>k</em>ra<em>OS</em></div><div class="chico">Colegio Santa Isabel · Malabo</div>`);
  await espera(3200);
  await tarjeta(null, false);
  await espera(600);
  marca('entrada');
}

// 2 · Pasar lista
await rotulo('Pasar lista:<br>tres toques.');
for (let i = 0; i < 3; i += 1) {
  const marcas = await pag.$$eval('.mark[data-estado="presente"]', (e) => e.length);
  if (i >= marcas) break;
  await tocar(`.roll__row:nth-of-type(${i + 1}) .mark[data-estado="presente"]`, { pausa: 520 });
}
await soltarDedo();
await rotulo(null);
await espera(500);
marca('lista');

// 3 · Se va la luz: se corta la red de verdad
await tarjeta(`<div class="grande">Aquí la luz<br>se va.</div>`);
await espera(300);
await ctx.setOffline(true);
await pag.evaluate(() => window.dispatchEvent(new Event('offline')));
await espera(2500);
await tarjeta(null, false);
await espera(700);
marca('offline');

// 4 · La aplicación no
await foco('#sync-chip');
await rotulo('La aplicación,<br><em>no.</em>');
await espera(1500);
for (const [fila, estado] of [[2, 'retraso'], [3, 'falta']]) {
  await tocar(`.roll__row:nth-of-type(${fila}) .mark[data-estado="${estado}"]`, { pausa: 640 });
}
await soltarDedo();
await espera(1200);
await rotulo(null);
await foco(null);
await espera(400);
marca('sigue');

// 5 · Vuelve la red
await ctx.setOffline(false);
await pag.evaluate(() => { window.dispatchEvent(new Event('online')); Sync.ahora({ silencioso: true }); });
await espera(1800);
await foco('#sync-chip');
await rotulo('Y al volver,<br>se pone al día <em>sola.</em>');
await espera(3000);
await rotulo(null);
await foco(null);
await espera(400);
marca('online');

if (!corto) {
  // 6 · Que no es solo pasar lista
  await rotulo('Alumnos. Notas. Recibos.');
  for (const v of ['alumnos', 'notas', 'recibos']) {
    await irA(v);
    await espera(1900);
  }
  await rotulo(null);
  await espera(400);
  marca('recorrido');

  // 7 · Cierre
  await tarjeta(`[[MARCA]]<div class="grande">Se compra <em>una vez.</em><br>Sin cuotas.</div>`);
  await espera(3400);
  await tarjeta(`<div class="grande">synkra<em>os</em>.es</div>`);
  await espera(2600);
  marca('cierre');
}

console.log(`duración aproximada: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (let i = 1; i < T.length; i += 1) {
  console.log(`  ${T[i][0].padEnd(11)} ${((T[i][1] - t0) / 1000).toFixed(1)} s`);
}

await ctx.close();
await nav.close();
web.close();
sync.kill();

/* ------------------------------------------------------------ CONVERSIÓN */

const crudo = join(vids, readdirSync(vids).find((f) => f.endsWith('.webm')));
mkdirSync(SALIDA, { recursive: true });
const nombre = `synkraos-${corto ? 'corto' : 'promo'}-${modo}`;

// El vídeo empieza a grabarse al abrir el navegador, así que los primeros
// segundos son la preparación. Se recortan.
const recorte = Math.max(0, (arranque - inicioGrabacion) / 1000 - 0.35);
execFileSync(FFMPEG, [
  '-y', '-ss', recorte.toFixed(2), '-i', crudo,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '22',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  '-r', '30',
  join(SALIDA, `${nombre}.mp4`),
], { stdio: 'ignore' });

renameSync(crudo, join(SALIDA, `${nombre}.webm`));
console.log(`→ promo/${nombre}.mp4`);
