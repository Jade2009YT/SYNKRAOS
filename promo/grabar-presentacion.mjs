/* ==========================================================================
   SynkraOS · vídeo de presentación.

     node promo/grabar-presentacion.mjs horizontal
     node promo/grabar-presentacion.mjs vertical

   Lenguaje visual de presentación de producto, al estilo de los vídeos de
   concepto de sistemas operativos:

     · La aplicación NO ocupa la pantalla. Flota reducida, con esquinas
       redondeadas y sombra, sobre un fondo de color grande. El fondo es el
       escenario y cambia de color en cada capítulo.
     · Tipografía FINA y con aire, no negrita. Lo que manda es el espacio
       vacío, no el tamaño de la letra.
     · Las frases se encadenan y se parten entre planos, como una narración
       continua: «Cobrar» … (plano) … «en dos toques».
     · Fundidos lentos. Ni un destello, ni un corte duro. La elegancia está
       en que no pasa nada brusco.

   Todo lo que se ve es la aplicación de verdad, incluido el corte de red.
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const RAIZ = '/home/user/SYNKRAOS';
const BASE = '/tmp/claude-0/-home-user-SYNKRAOS/a1e898a0-fb6a-5076-85a3-7e89f0e3bc73/scratchpad';
const FFMPEG = `${BASE}/node_modules/ffmpeg-static/ffmpeg`;
const SALIDA = `${RAIZ}/promo`;

const modo = process.argv[2] === 'vertical' ? 'vertical' : 'horizontal';
const minuto = process.argv.includes('--minuto');
const M = minuto ? 0.78 : 1;
const vertical = modo === 'vertical';
const V = vertical ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
const PUERTO = 4760;

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const web = createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = join(RAIZ, rel === '/' ? 'index.html' : rel.replace(/^\//, ''));
  if (!existsSync(p)) { r.writeHead(404); r.end('no'); return; }
  r.writeHead(200, { 'Content-Type': TIPOS[extname(p)] || 'application/octet-stream' });
  r.end(readFileSync(p));
});
await new Promise((r) => web.listen(PUERTO, r));

const datos = `${BASE}/pres-datos`;
rmSync(datos, { recursive: true, force: true });
mkdirSync(datos, { recursive: true });
const sync = spawn('node', [`${RAIZ}/servidor/synkra-server.mjs`], {
  env: { ...process.env, PUERTO: String(PUERTO + 1), DATOS: datos },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 1400));

const vids = `${BASE}/crudo-pres-${modo}`;
rmSync(vids, { recursive: true, force: true });

const nav = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--lang=es-ES', '--force-color-profile=srgb'],
  env: { ...process.env, LANG: 'es_ES.UTF-8', LC_ALL: 'es_ES.UTF-8' },
});
const ctx = await nav.newContext({
  viewport: V, recordVideo: { dir: vids, size: V }, deviceScaleFactor: 1,
  locale: 'es-ES', timezoneId: 'Africa/Malabo',
});
const inicioGrabacion = Date.now();
const pag = await ctx.newPage();
const espera = (ms) => pag.waitForTimeout(ms);

const MARCA = readFileSync(`${RAIZ}/sitio/assets/logo.svg`, 'utf8')
  .replace(/\n\s*/g, ' ').replace(/#0B0B0B/g, 'none');

/* ---------------------------------------------------------------- FONDOS */

/* Cada capítulo tiene su color, como en las presentaciones de sistemas
   operativos: el cambio de fondo avisa de que empieza otra idea. */
const FONDOS = {
  verde: 'radial-gradient(120% 90% at 24% 6%, #14A87A 0%, #0B7057 38%, #064338 68%, #03211B 100%)',
  jade: 'radial-gradient(110% 85% at 78% 10%, #1CB489 0%, #0D7D60 40%, #075040 72%, #03251E 100%)',
  hondo: 'radial-gradient(130% 100% at 50% 0%, #0A3329 0%, #06201B 45%, #030F0C 100%)',
  noche: 'radial-gradient(100% 80% at 50% 30%, #0B1512 0%, #050807 60%, #020303 100%)',
};

const CSS = `
  html { background: ${FONDOS.verde}; transition: background 1.4s ease; }
  body { background: transparent !important; }

  /* La aplicación deja de ocupar la pantalla: flota. */
  .app {
    background: #08090b;
    transform: scale(${vertical ? 0.6 : 0.56}) translateY(${vertical ? 4 : 8}%);
    transform-origin: 50% 50%;
    border-radius: ${vertical ? 30 : 26}px;
    overflow: hidden;
    box-shadow: 0 80px 160px -40px rgba(0,0,0,.85), 0 0 0 1px rgba(255,255,255,.07);
    transition: transform 6s linear, opacity .9s ease;
    will-change: transform;
  }
  .app.oculta { opacity: 0; }

  #pr { position: fixed; inset: 0; z-index: 99999; pointer-events: none;
        font-family: 'DM Sans', sans-serif; }

  /* Tipografía fina y con aire. La frase se lee, no se grita. */
  #pr .frase {
    position: absolute; left: 8%; right: 8%;
    ${vertical ? 'top: 5%;' : 'top: 5%;'}
    text-align: center;
    font-weight: 300;
    font-size: ${vertical ? '64px' : '58px'};
    letter-spacing: -.022em; line-height: 1.16;
    color: #fff;
    text-shadow: 0 2px 40px rgba(0,0,0,.35);
  }
  /* La banda de arriba queda libre a propósito: es donde va la frase, fuera
     de la ventana. Escribir encima de la aplicación la ensucia. */
  #pr .frase span { display: inline-block; opacity: 0;
    animation: subir .9s cubic-bezier(.16,.8,.24,1) forwards; }
  #pr .frase b { font-weight: 500; color: #fff; }
  #pr .frase i { font-style: normal; color: #B9F5E1; }
  #pr .frase small { display: block; margin-top: 14px; font-size: ${vertical ? 28 : 25}px;
    font-weight: 300; color: rgba(255,255,255,.72); letter-spacing: 0; }
  @keyframes subir {
    from { opacity: 0; transform: translateY(22px); }
    to   { opacity: 1; transform: none; }
  }
  #pr .frase.fuera span { animation: bajar .5s ease forwards; }
  @keyframes bajar { to { opacity: 0; transform: translateY(-12px); } }

  /* Tarjeta de capítulo o de cierre: sin la aplicación, solo la frase. */
  #pr .tarjeta { position: absolute; inset: 0; display: grid; place-content: center;
    justify-items: center; gap: 30px; text-align: center; padding: 10%;
    opacity: 0; transition: opacity .9s ease; }
  #pr .tarjeta.on { opacity: 1; }
  #pr .tarjeta.negra { background: #030504; }
  #pr .tarjeta svg { width: ${vertical ? 200 : 156}px; height: ${vertical ? 200 : 156}px; }
  #pr .titulo { font-family: 'Syne', sans-serif; font-weight: 700;
    font-size: ${vertical ? '96px' : '84px'}; letter-spacing: -.04em; color: #fff; line-height: 1; }
  #pr .titulo em { color: #16B981; font-style: normal; }
  #pr .lema { font-size: ${vertical ? 34 : 30}px; font-weight: 300; color: rgba(255,255,255,.78);
    max-width: 26ch; line-height: 1.5; }
  #pr .marca-txt { font-family: 'DM Sans', sans-serif; font-weight: 300;
    font-size: ${vertical ? 26 : 23}px; letter-spacing: .42em; text-transform: uppercase;
    color: rgba(255,255,255,.62); }
  #pr .sitio { font-size: ${vertical ? 40 : 34}px; font-weight: 300; color: #16B981; letter-spacing: .02em; }

  #pr .dedo { position: absolute; width: ${vertical ? 72 : 64}px; height: ${vertical ? 72 : 64}px;
    margin: ${vertical ? '-36px 0 0 -36px' : '-32px 0 0 -32px'};
    border-radius: 50%; background: rgba(255,255,255,.26);
    border: 2px solid rgba(255,255,255,.7); opacity: 0;
    transition: left .5s cubic-bezier(.2,.8,.2,1), top .5s cubic-bezier(.2,.8,.2,1), opacity .35s, transform .18s; }
  #pr .dedo.on { opacity: 1; }
  #pr .dedo.toca { transform: scale(.74); background: rgba(255,255,255,.5); }

  #pr .foco { position: absolute; border-radius: 99px; opacity: 0;
    box-shadow: 0 0 0 2px rgba(255,255,255,.9), 0 0 46px 12px rgba(255,255,255,.35);
    transition: opacity .5s ease; }
  #pr .foco.on { opacity: 1; }
`;

await pag.addInitScript(({ css, marca }) => {
  const poner = () => {
    if (document.getElementById('pr')) return;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.append(st);
    const capa = document.createElement('div');
    capa.id = 'pr';
    capa.innerHTML = `<div class="tarjeta" id="r-tarjeta"></div><div class="frase" id="r-frase"></div>
      <div class="dedo" id="r-dedo"></div><div class="foco" id="r-foco"></div>`;
    document.body.append(capa);
    window.__marca = marca;
    const g = sessionStorage.getItem('__prCard');
    if (g) {
      const t = document.getElementById('r-tarjeta');
      t.style.transition = 'none';
      t.innerHTML = g.replace('[[MARCA]]', marca);
      t.className = 'tarjeta on' + (g.includes('data-negra') ? ' negra' : '');
      requestAnimationFrame(() => { t.style.transition = ''; });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner);
  else poner();
}, { css: CSS, marca: MARCA });

/** Frase encadenada. `abajo` la coloca bajo la aplicación en vez de encima. */
const frase = (html) =>
  pag.evaluate((html) => {
    const f = document.getElementById('r-frase');
    if (html === null) {
      f.classList.add('fuera');
      setTimeout(() => { f.innerHTML = ''; f.classList.remove('fuera'); }, 520);
      return;
    }
    const partes = html.split(/(<br\s*\/?>|<small>[\s\S]*?<\/small>)/i).map((t) => {
      if (/^<br/i.test(t) || /^<small/i.test(t)) return t;
      return t.replace(/(<[bi]>.*?<\/[bi]>|[^\s]+)/g, '<span>$1</span>');
    }).join('');
    f.classList.remove('fuera');
    f.innerHTML = partes;
    [...f.querySelectorAll('span')].forEach((s, i) => { s.style.animationDelay = `${i * 130}ms`; });
  }, html);

const tarjeta = (html, on = true) =>
  pag.evaluate(({ html, on }) => {
    const t = document.getElementById('r-tarjeta');
    if (html !== null) {
      t.innerHTML = html.replace('[[MARCA]]', window.__marca);
      t.classList.toggle('negra', html.includes('data-negra'));
    }
    t.classList.toggle('on', on);
    if (on && html !== null) sessionStorage.setItem('__prCard', html);
    if (!on) sessionStorage.removeItem('__prCard');
  }, { html, on });

const fondo = (nombre) =>
  pag.evaluate(({ g }) => { document.documentElement.style.background = g; }, { g: FONDOS[nombre] });

const flotar = (on) => pag.evaluate((on) => document.querySelector('.app')?.classList.toggle('oculta', !on), on);

/** Deriva muy lenta: la imagen respira sin que se note el movimiento. */
const derivar = (e) =>
  pag.evaluate(({ e, base, desp }) => {
    const app = document.querySelector('.app');
    if (app) app.style.transform = `scale(${base * e}) translateY(${desp}%)`;
  }, { e, base: vertical ? 0.6 : 0.56, desp: vertical ? 4 : 8 });

const foco = (sel) =>
  pag.evaluate((sel) => {
    const f = document.getElementById('r-foco');
    if (!sel) { f.classList.remove('on'); return; }
    const e = document.querySelector(sel);
    if (!e) return;
    const c = e.getBoundingClientRect();
    Object.assign(f.style, { left: `${c.left - 8}px`, top: `${c.top - 8}px`, width: `${c.width + 16}px`, height: `${c.height + 16}px` });
    f.classList.add('on');
  }, sel);

async function tocar(sel, { pausa = 520 } = {}) {
  const caja = await pag.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const c = e.getBoundingClientRect();
    return { x: c.left + c.width / 2, y: c.top + c.height / 2 };
  }, sel);
  if (!caja) return false;
  await pag.evaluate(({ x, y }) => {
    const d = document.getElementById('r-dedo');
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.classList.add('on');
  }, caja);
  await espera(480);
  await pag.evaluate(() => document.getElementById('r-dedo').classList.add('toca'));
  await espera(150);
  await pag.click(sel, { force: true }).catch(() => {});
  await pag.evaluate(() => document.getElementById('r-dedo').classList.remove('toca'));
  await espera(pausa);
  return true;
}
const soltarDedo = () => pag.evaluate(() => document.getElementById('r-dedo').classList.remove('on'));
const cerrarVentana = async () => {
  if (!(await pag.$('.modal-overlay'))) return;
  await pag.keyboard.press('Escape');
  await espera(300);
  await pag.evaluate(() => document.querySelectorAll('.modal-overlay').forEach((o) => o.remove()));
};
const irA = async (v) => { await cerrarVentana(); await pag.evaluate((x) => document.querySelector(`[data-view="${x}"]`)?.click(), v); };

async function entrarComo(email) {
  await cerrarVentana();
  const dentro = await pag.evaluate(() => document.getElementById('auth-screen')?.hidden === true);
  if (dentro) {
    await pag.evaluate(() => document.querySelector('[data-action="auth:logout"]')?.click());
    await espera(500);
    await pag.evaluate(() => {
      const b = [...document.querySelectorAll('.modal-overlay button')];
      (b.find((x) => /cerrar sesión/i.test(x.textContent)) || b.pop())?.click();
    });
    await pag.waitForLoadState('networkidle');
    await espera(900);
  }
  await pag.waitForSelector(`.demo-card[data-email="${email}"]`, { timeout: 15000 });
  await pag.click(`.demo-card[data-email="${email}"]`, { force: true });
  await pag.click('button[type=submit]', { force: true });
  await espera(1600);
}

/* --------------------------------------------------------------- ARRANQUE */

await pag.goto(`http://localhost:${PUERTO}/`, { waitUntil: 'networkidle' });
await espera(900);
await tarjeta('<span data-negra></span>');
await espera(400);
await entrarComo('maria@estilomadrid.com');
await pag.evaluate((url) => { Sync.guardarConfig({ url, activo: true }); Sync.arrancar(); }, `http://127.0.0.1:${PUERTO + 1}`);
await espera(2000);
await irA('inicio');
await espera(1000);

const arranque = Date.now();
const paso = (n) => console.log(`  ${n.padEnd(16)} ${((Date.now() - arranque) / 1000).toFixed(1)} s`);
/** Pausa del relato: en la versión de un minuto todas se acortan a la vez. */
const p = (ms) => espera(Math.round(ms * M));

/* ------------------------------------------------------------------ PIEZA */

// 1 · Apertura: solo el fondo y la marca
await fondo('verde');
await tarjeta(`[[MARCA]]<div class="titulo">Syn<em>k</em>ra<em>OS</em></div><div class="marca-txt">Presentación</div>`);
await p(3800);
await tarjeta(null, false);
await p(1100);
paso('apertura');

// 2 · La aplicación aparece flotando
derivar(1.05);
await frase('Todo un negocio.<br><i>Una sola pantalla.</i>');
await p(4200);
await frase(null);
await p(700);
paso('inicio');

// 3 · Agenda
await irA('agenda');
await p(1000);
derivar(1);
await frase('La agenda del día,<br>al minuto.<small>Confirmadas, pendientes y nuevas.</small>');
await p(4200);
await frase(null);
await p(700);
paso('agenda');

// 4 · Cobro: frase partida, como en las presentaciones
await fondo('jade');
await irA('pos');
await p(1100);
derivar(1.05);
await frase('Cobrar');
await p(1700);
await frase(null);
await p(400);
await tocar('.pos-product:nth-of-type(1)');
await tocar('.pos-product:nth-of-type(2)');
await soltarDedo();
await frase('en dos toques.');
await p(3400);
await frase(null);
await p(700);
paso('cobro');

// 5 · Inventario
if (!minuto) {
  await irA('inventario');
  await p(1100);
  derivar(1);
  await frase('Y el stock avisa solo.<small>Antes de quedarte sin producto.</small>');
  await p(4000);
  await frase(null);
  await p(700);
  paso('inventario');
}

// 6 · Capítulo: cada sector
await fondo('hondo');
await tarjeta(`<div class="titulo">Cada sector,<br><em>lo suyo.</em></div><div class="lema">Se activa lo que usas. Lo demás no aparece.</div>`);
await p(3600);

await entrarComo('carlos@lacocina.com');
await irA('mesas');
await p(1000);
await tarjeta(null, false);
await p(900);
derivar(1.04);
await frase('Un restaurante ve su sala.');
await p(3200);
await frase(null);
await p(600);
paso('restaurante');

if (!minuto) {
  await tarjeta('<span data-negra></span>');
  await p(700);
  await entrarComo('miguel@talleresnervion.com');
  await irA('ordenes');
  await p(1000);
  await tarjeta(null, false);
  await p(900);
  derivar(1);
  await frase('Un taller, sus órdenes.');
  await p(3200);
  await frase(null);
  await p(600);
  paso('taller');
}

await tarjeta('<span data-negra></span>');
await p(700);
await entrarComo('direccion@colegiosantaisabel.gq');
await irA('alumnos');
await p(1000);
await tarjeta(null, false);
await p(900);
derivar(1.04);
await frase('Un colegio, sus alumnos.');
await p(3200);
await frase(null);
await p(700);
paso('colegio');

// 7 · El argumento fuerte, con el fondo apagándose
await fondo('noche');
await irA('asistencia');
await p(1100);
derivar(1);
await frase('Se va la luz.');
await p(600);
await ctx.setOffline(true);
await pag.evaluate(() => window.dispatchEvent(new Event('offline')));
await p(1400);
await foco('#sync-chip');
await p(2000);
await frase(null);
await p(500);

await frase('La aplicación no.');
await p(900);
for (let i = 1; i <= 3; i += 1) await tocar(`.roll__row:nth-of-type(${i}) .mark[data-estado="presente"]`, { pausa: 420 });
await soltarDedo();
await p(1200);
await frase(null);
await foco(null);
await p(600);
paso('sin luz');

await ctx.setOffline(false);
await pag.evaluate(() => { window.dispatchEvent(new Event('online')); Sync.ahora({ silencioso: true }); });
await p(1900);
await foco('#sync-chip');
await frase('Y al volver, se ponen<br>de acuerdo <i>solas.</i>');
await p(4000);
await frase(null);
await foco(null);
await p(700);
paso('vuelve');

// 8 · Confianza
await fondo('hondo');
await flotar(false);
await p(900);
await tarjeta(`<div class="titulo">Cada uno ve<br><em>lo suyo.</em></div><div class="lema">Tú decides qué ve cada empleado. Lo que no le toca, no le aparece.</div>`);
await p(3800);
if (!minuto) {
  await tarjeta(`<div class="titulo">Tus datos,<br><em>cifrados.</em></div><div class="lema">Copia diaria. Para abrirla hace falta tu firma, y queda registrada.</div>`);
  await p(3800);
}
paso('confianza');

// 9 · Cierre
await fondo('noche');
await tarjeta(`<span data-negra></span>[[MARCA]]<div class="titulo">Syn<em>k</em>ra<em>OS</em></div><div class="lema">Se compra una vez. Sin cuotas.</div>`);
await p(3600);
await tarjeta(`<span data-negra></span><div class="sitio">synkraos.es</div>`);
await p(2600);
paso('cierre');

console.log(`duración: ${((Date.now() - arranque) / 1000).toFixed(1)} s`);

await ctx.close();
await nav.close();
web.close();
sync.kill();

/* ------------------------------------------------------------ CONVERSIÓN */

const crudo = join(vids, readdirSync(vids).find((f) => f.endsWith('.webm')));
mkdirSync(SALIDA, { recursive: true });
const nombre = `synkraos-presentacion${minuto ? '-1min' : ''}-${modo}`;
const recorte = Math.max(0, (arranque - inicioGrabacion) / 1000 - 0.3);

execFileSync(FFMPEG, [
  '-y', '-ss', recorte.toFixed(2), '-i', crudo,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30',
  join(SALIDA, `${nombre}.mp4`),
], { stdio: 'ignore' });

rmSync(crudo, { force: true });
console.log(`→ promo/${nombre}.mp4`);
