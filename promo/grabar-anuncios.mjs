/* ==========================================================================
   Campaña de anuncios cortos de SynkraOS.
   Cuatro piezas, un mensaje cada una, mismo cierre para que se reconozcan
   como una familia.

     node promo/grabar-anuncios.mjs a          # Sin luz
     node promo/grabar-anuncios.mjs b          # Dos toques
     node promo/grabar-anuncios.mjs c          # Cada uno ve lo suyo
     node promo/grabar-anuncios.mjs d          # Tu sector
     node promo/grabar-anuncios.mjs a horizontal

   Diferencia con los otros guiones: aquí la tipografía entra palabra a
   palabra y golpeando, hay destellos entre planos y la imagen se acerca
   despacio. Un vídeo explicativo se ve tranquilo; un anuncio tiene pulso.
   Los cortes van a intervalos regulares para que se le pueda poner música
   encima y caiga en su sitio.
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

const anuncio = (process.argv[2] || 'a').toLowerCase();
const modo = process.argv[3] === 'horizontal' ? 'horizontal' : 'vertical';
const vertical = modo === 'vertical';
const V = vertical ? { width: 720, height: 1280 } : { width: 1280, height: 720 };
const PUERTO = 4670 + anuncio.charCodeAt(0) % 20;

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

const web = createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = join(RAIZ, rel === '/' ? 'index.html' : rel.replace(/^\//, ''));
  if (!existsSync(p)) { r.writeHead(404); r.end('no'); return; }
  r.writeHead(200, { 'Content-Type': TIPOS[extname(p)] || 'application/octet-stream' });
  r.end(readFileSync(p));
});
await new Promise((r) => web.listen(PUERTO, r));

const datos = `${BASE}/anuncio-datos-${anuncio}`;
rmSync(datos, { recursive: true, force: true });
mkdirSync(datos, { recursive: true });
const sync = spawn('node', [`${RAIZ}/servidor/synkra-server.mjs`], {
  env: { ...process.env, PUERTO: String(PUERTO + 100), DATOS: datos },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 1400));

const vids = `${BASE}/crudo-anuncio-${anuncio}-${modo}`;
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

const MARCA = readFileSync(`${RAIZ}/sitio/assets/logo.svg`, 'utf8')
  .replace(/\n\s*/g, ' ')
  .replace(/#0B0B0B/g, '#000');

/* ------------------------------------------------------------- ROTULACIÓN */

const CSS = `
  #ad { position: fixed; inset: 0; z-index: 99999; pointer-events: none;
        font-family: 'DM Sans', sans-serif; }

  /* Destello: el corte entre planos de un anuncio no es un fundido, es un
     golpe. Dura tres fotogramas y marca el ritmo. */
  #ad .flash { position: absolute; inset: 0; background: #16B981; opacity: 0; }
  #ad .flash.on { animation: golpe .26s ease-out; }
  @keyframes golpe { 0% { opacity: .92; } 100% { opacity: 0; } }

  #ad .negro { position: absolute; inset: 0; background: #050505; opacity: 0;
    transition: opacity .3s ease; }
  #ad .negro.on { opacity: 1; }

  #ad .velo { position: absolute; left: 0; right: 0; bottom: 0; height: 50%;
    background: linear-gradient(to top, rgba(0,0,0,.96) 0%, rgba(0,0,0,.86) 40%, transparent 100%);
    opacity: 0; transition: opacity .22s ease; }
  #ad .velo.on { opacity: 1; }

  /* Tipografía que entra palabra a palabra, desde abajo y desenfocada. */
  #ad .tipo { position: absolute; left: 6%; right: 6%;
    ${vertical ? 'bottom: 11%;' : 'bottom: 9%;'}
    text-align: center; font-family: 'Syne', sans-serif; font-weight: 800;
    font-size: ${vertical ? '56px' : '52px'}; letter-spacing: -.038em; line-height: 1.04;
    color: #fff; text-shadow: 0 3px 30px rgba(0,0,0,.95); }
  #ad .tipo span { display: inline-block; opacity: 0;
    animation: entra .34s cubic-bezier(.2,.9,.25,1) forwards; }
  #ad .tipo em { color: #16B981; font-style: normal; }
  @keyframes entra {
    from { opacity: 0; transform: translateY(26px) scale(.94); filter: blur(6px); }
    to   { opacity: 1; transform: none; filter: none; }
  }
  #ad .tipo.fuera span { animation: sale .2s ease forwards; }
  @keyframes sale { to { opacity: 0; transform: translateY(-14px); } }

  #ad .tarjeta { position: absolute; inset: 0; display: grid; place-content: center;
    justify-items: center; gap: 22px; text-align: center; padding: 9%;
    background: radial-gradient(80% 60% at 50% 34%, #101a16 0%, #040404 74%);
    opacity: 0; transition: opacity .28s ease; }
  #ad .tarjeta.on { opacity: 1; }
  #ad .tarjeta svg { width: ${vertical ? 160 : 124}px; height: ${vertical ? 160 : 124}px; }
  #ad .grande { font-family: 'Syne', sans-serif; font-weight: 800;
    font-size: ${vertical ? '60px' : '54px'}; letter-spacing: -.04em; color: #f4f4f4; line-height: 1.02; }
  #ad .grande em { color: #16B981; font-style: normal; }
  #ad .chico { font-size: ${vertical ? 24 : 21}px; color: #97a09b; font-weight: 300; }
  #ad .sitio { font-family: 'Syne', sans-serif; font-weight: 800;
    font-size: ${vertical ? 40 : 36}px; letter-spacing: -.02em; color: #16B981; }

  #ad .dedo { position: absolute; width: 62px; height: 62px; margin: -31px 0 0 -31px;
    border-radius: 50%; background: rgba(255,255,255,.30);
    border: 2px solid rgba(255,255,255,.78); opacity: 0;
    transition: left .3s cubic-bezier(.3,.9,.3,1), top .3s cubic-bezier(.3,.9,.3,1), opacity .15s, transform .12s; }
  #ad .dedo.on { opacity: 1; }
  #ad .dedo.toca { transform: scale(.7); background: rgba(22,185,129,.6); }

  #ad .foco { position: absolute; border-radius: 99px; opacity: 0;
    box-shadow: 0 0 0 3px #16B981, 0 0 38px 10px rgba(22,185,129,.7);
    transition: opacity .22s ease; }
  #ad .foco.on { opacity: 1; animation: latir 1s ease-in-out infinite; }
  @keyframes latir { 50% { box-shadow: 0 0 0 6px #16B981, 0 0 50px 16px rgba(22,185,129,.85); } }

  /* Acercamiento lento: da vida a una captura de pantalla quieta. */
  .app { transform-origin: 50% 0; transition: transform 3.2s linear; will-change: transform; }
`;

async function montarCapa() {
  await pag.addInitScript(({ css, marca }) => {
    const poner = () => {
      if (document.getElementById('ad')) return;
      const estilo = document.createElement('style');
      estilo.textContent = css;
      document.head.append(estilo);
      const capa = document.createElement('div');
      capa.id = 'ad';
      capa.innerHTML = `
        <div class="negro" id="a-negro"></div>
        <div class="velo" id="a-velo"></div>
        <div class="tarjeta" id="a-tarjeta"></div>
        <div class="tipo" id="a-tipo"></div>
        <div class="dedo" id="a-dedo"></div>
        <div class="foco" id="a-foco"></div>
        <div class="flash" id="a-flash"></div>`;
      document.body.append(capa);
      window.__marca = marca;
      const guardada = sessionStorage.getItem('__adCard');
      if (guardada) {
        const t = document.getElementById('a-tarjeta');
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

/** Texto palabra a palabra, con un retardo entre cada una. */
const tipo = (html) =>
  pag.evaluate((html) => {
    const t = document.getElementById('a-tipo');
    const v = document.getElementById('a-velo');
    if (html === null) {
      t.classList.add('fuera');
      v.classList.remove('on');
      setTimeout(() => { t.innerHTML = ''; t.classList.remove('fuera'); }, 220);
      return;
    }
    // Se envuelve palabra por palabra conservando <em> y <br>
    const partes = html.split(/(<br\s*\/?>)/i).map((trozo) => {
      if (/^<br/i.test(trozo)) return trozo;
      return trozo.replace(/(<em>.*?<\/em>|[^\s]+)/g, '<span>$1</span>');
    }).join('');
    t.classList.remove('fuera');
    t.innerHTML = partes;
    [...t.querySelectorAll('span')].forEach((s, i) => { s.style.animationDelay = `${i * 90}ms`; });
    v.classList.add('on');
  }, html);

const tarjeta = (html, on = true) =>
  pag.evaluate(({ html, on }) => {
    const t = document.getElementById('a-tarjeta');
    if (html !== null) t.innerHTML = html.replace('[[MARCA]]', window.__marca);
    t.classList.toggle('on', on);
    if (on && html !== null) sessionStorage.setItem('__adCard', html);
    if (!on) sessionStorage.removeItem('__adCard');
  }, { html, on });

const flash = async () => {
  await pag.evaluate(() => {
    const f = document.getElementById('a-flash');
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
  });
  await espera(130);
};

const negro = (on) => pag.evaluate((on) => document.getElementById('a-negro').classList.toggle('on', on), on);

const foco = (sel) =>
  pag.evaluate((sel) => {
    const f = document.getElementById('a-foco');
    if (!sel) { f.classList.remove('on'); return; }
    const e = document.querySelector(sel);
    if (!e) return;
    const c = e.getBoundingClientRect();
    Object.assign(f.style, { left: `${c.left - 7}px`, top: `${c.top - 7}px`, width: `${c.width + 14}px`, height: `${c.height + 14}px` });
    f.classList.add('on');
  }, sel);

/** Acercamiento lento sobre la pantalla de la aplicación. */
const acercar = (escala, { instantaneo = false } = {}) =>
  pag.evaluate(({ e, ya }) => {
    const app = document.querySelector('.app');
    if (!app) return;
    if (ya) {
      app.style.transition = 'none';
      app.style.transform = `scale(${e})`;
      void app.offsetWidth;
      app.style.transition = '';
    } else {
      app.style.transform = `scale(${e})`;
    }
  }, { e: escala, ya: instantaneo });

async function tocar(sel, { pausa = 420 } = {}) {
  const caja = await pag.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const c = e.getBoundingClientRect();
    return { x: c.left + c.width / 2, y: c.top + c.height / 2 };
  }, sel);
  if (!caja) return false;
  await pag.evaluate(({ x, y }) => {
    const d = document.getElementById('a-dedo');
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.classList.add('on');
  }, caja);
  await espera(300);
  await pag.evaluate(() => document.getElementById('a-dedo').classList.add('toca'));
  await espera(120);
  await pag.click(sel, { force: true }).catch(() => {});
  await pag.evaluate(() => document.getElementById('a-dedo').classList.remove('toca'));
  await espera(pausa);
  return true;
}

const soltarDedo = () => pag.evaluate(() => document.getElementById('a-dedo').classList.remove('on'));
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
    await espera(450);
    await pag.evaluate(() => {
      const b = [...document.querySelectorAll('.modal-overlay button')];
      (b.find((x) => /cerrar sesión/i.test(x.textContent)) || b.pop())?.click();
    });
    await pag.waitForLoadState('networkidle');
    await espera(800);
  }
  await pag.waitForSelector(`.demo-card[data-email="${email}"]`, { timeout: 15000 });
  await pag.click(`.demo-card[data-email="${email}"]`, { force: true });
  await pag.click('button[type=submit]', { force: true });
  await espera(1500);
}

/** Cierre común a las cuatro piezas: es lo que las hace una campaña. */
async function cierre() {
  await flash();
  await tarjeta(`[[MARCA]]<div class="grande">Syn<em>k</em>ra<em>OS</em></div><div class="chico">Se compra una vez. Sin cuotas.</div>`);
  await espera(2600);
  await tarjeta(`<div class="sitio">synkraos.es</div>`);
  await espera(2000);
}

/* ------------------------------------------------------------- PREPARADO */

await montarCapa();
await pag.goto(`http://localhost:${PUERTO}/`, { waitUntil: 'networkidle' });
await espera(800);
await tarjeta('[[MARCA]]');
await espera(300);

const PRIMERO = { a: 'direccion@colegiosantaisabel.gq', b: 'maria@estilomadrid.com', c: 'direccion@colegiosantaisabel.gq', d: 'maria@estilomadrid.com' };
await entrarComo(PRIMERO[anuncio] || 'maria@estilomadrid.com');

if (anuncio === 'a') {
  await pag.evaluate((url) => { Sync.guardarConfig({ url, activo: true }); Sync.arrancar(); }, `http://127.0.0.1:${PUERTO + 100}`);
  await espera(2200);
  await irA('asistencia');
} else if (anuncio === 'b') {
  await irA('pos');
} else if (anuncio === 'c') {
  await irA('recibos');
} else {
  await irA('agenda');
}
await espera(900);

const arranque = Date.now();
const paso = (n) => console.log(`  ${n.padEnd(18)} ${((Date.now() - arranque) / 1000).toFixed(1)} s`);

/* ------------------------------------------------------------------ PIEZAS */

if (anuncio === 'a') {
  /* ---- A · Sin luz ---- */
  await tarjeta(null, false);
  acercar(1.05);
  await espera(700);
  await tipo('Se va la <em>luz.</em>');
  await espera(1700);
  await tipo(null);
  await espera(300);

  await flash();
  acercar(1, { instantaneo: true });
  await ctx.setOffline(true);
  await pag.evaluate(() => window.dispatchEvent(new Event('offline')));
  await espera(900);
  await foco('#sync-chip');
  await tipo('La app <em>sigue.</em>');
  await espera(1900);
  await tipo(null);
  paso('apagón');

  acercar(1.05);
  for (const [fila, estado] of [[1, 'presente'], [2, 'retraso'], [3, 'falta']]) {
    await tocar(`.roll__row:nth-of-type(${fila}) .mark[data-estado="${estado}"]`, { pausa: 360 });
  }
  await soltarDedo();
  await tipo('Se guarda todo<br>en la <em>tablet.</em>');
  await espera(2200);
  await tipo(null);
  await foco(null);
  await espera(300);
  paso('sigue marcando');

  await flash();
  acercar(1, { instantaneo: true });
  await ctx.setOffline(false);
  await pag.evaluate(() => { window.dispatchEvent(new Event('online')); Sync.ahora({ silencioso: true }); });
  await espera(1700);
  await foco('#sync-chip');
  await tipo('Y al volver,<br>se pone al día <em>sola.</em>');
  await espera(2600);
  await tipo(null);
  await foco(null);
  await espera(300);
  paso('vuelve');
  await cierre();

} else if (anuncio === 'b') {
  /* ---- B · Dos toques ---- */
  await tarjeta(null, false);
  acercar(1.06);
  await espera(600);
  await tipo('Cobrar:<br><em>dos toques.</em>');
  await espera(600);
  await tocar('.pos-product:nth-of-type(1)', { pausa: 340 });
  await tocar('.pos-product:nth-of-type(2)', { pausa: 340 });
  await tocar('.pos-product:nth-of-type(1)', { pausa: 900 });
  await soltarDedo();
  await espera(900);
  await tipo(null);
  await espera(250);
  paso('cobro');

  await flash();
  acercar(1);
  await entrarComo('direccion@colegiosantaisabel.gq');
  await irA('asistencia');
  await espera(800);
  await tarjeta(null, false);
  acercar(1.06);
  await tipo('Pasar lista:<br><em>tres toques.</em>');
  await espera(500);
  for (let i = 1; i <= 3; i += 1) {
    await tocar(`.roll__row:nth-of-type(${i}) .mark[data-estado="presente"]`, { pausa: 340 });
  }
  await soltarDedo();
  await espera(800);
  await tipo(null);
  await espera(250);
  paso('lista');

  await flash();
  acercar(1);
  await irA('recibos');
  await espera(900);
  acercar(1.05);
  await tipo('Los recibos del mes:<br><em>un botón.</em>');
  await espera(2500);
  await tipo(null);
  await espera(300);
  paso('recibos');
  await cierre();

} else if (anuncio === 'c') {
  /* ---- C · Cada uno ve lo suyo ---- */
  await tarjeta(null, false);
  acercar(1.05);
  await espera(700);
  await tipo('Esto lo ve<br>la <em>dirección.</em>');
  await espera(2600);
  await tipo(null);
  await espera(300);
  paso('dirección');

  await flash();
  acercar(1);
  await entrarComo('tomas@colegiosantaisabel.gq');
  // A su propia pantalla de inicio no se entra: ahí sale su sueldo, y con el
  // rótulo «sin nóminas» encima quedaría como una contradicción. Se le lleva
  // a su clase, que es lo que se quiere enseñar.
  await irA('asistencia');
  await espera(900);
  await tarjeta(null, false);
  acercar(1.05);
  await tipo('Y esto,<br>el <em>profesor.</em>');
  await espera(2600);
  await tipo(null);
  await espera(300);
  paso('profesor');

  await flash();
  acercar(1, { instantaneo: true });
  await foco('#bottom-nav');
  await tipo('Su clase.<br><em>Nada más.</em>');
  await espera(2500);
  await tipo(null);
  await foco(null);
  await espera(300);
  await tipo('Cada uno ve<br><em>lo suyo.</em>');
  await espera(2400);
  await tipo(null);
  await espera(300);
  paso('permisos');
  await cierre();

} else {
  /* ---- D · Tu sector ---- */
  await tarjeta(null, false);
  acercar(1.05);
  await espera(600);
  await tipo('Peluquería.');
  await espera(1500);
  await tipo(null);
  await espera(200);

  const montaje = [
    ['carlos@lacocina.com', ['mesas', 'cocina'], 'Restaurante.'],
    ['miguel@talleresnervion.com', ['ordenes', 'vehiculos'], 'Taller.'],
    ['direccion@colegiosantaisabel.gq', ['alumnos', 'notas'], 'Colegio.'],
  ];
  for (const [correo, vistas, texto] of montaje) {
    await flash();
    acercar(1);
    await entrarComo(correo);
    await irA(vistas[0]);
    await espera(700);
    await tarjeta(null, false);
    acercar(1.05);
    await tipo(texto);
    await espera(1500);
    await irA(vistas[1]);
    await espera(1500);
    await tipo(null);
    await espera(200);
    paso(texto);
  }

  await flash();
  await negro(true);
  await espera(400);
  await tipo('Un programa.<br><em>Tu sector.</em>');
  await espera(2600);
  await tipo(null);
  await negro(false);
  await espera(300);
  await cierre();
}

console.log(`duración: ${((Date.now() - arranque) / 1000).toFixed(1)} s`);

await ctx.close();
await nav.close();
web.close();
sync.kill();

/* ------------------------------------------------------------ CONVERSIÓN */

const crudo = join(vids, readdirSync(vids).find((f) => f.endsWith('.webm')));
mkdirSync(SALIDA, { recursive: true });
const nombre = `synkraos-anuncio-${anuncio}-${modo}`;
const recorte = Math.max(0, (arranque - inicioGrabacion) / 1000 - 0.25);

execFileSync(FFMPEG, [
  '-y', '-ss', recorte.toFixed(2), '-i', crudo,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '21',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30',
  join(SALIDA, `${nombre}.mp4`),
], { stdio: 'ignore' });

rmSync(crudo, { force: true });
console.log(`→ promo/${nombre}.mp4`);
