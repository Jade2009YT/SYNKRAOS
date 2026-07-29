/* ==========================================================================
   Dos familias de vídeo, una por sector.

     node promo/grabar-sector.mjs colegio              # explicativo, ~75 s
     node promo/grabar-sector.mjs colegio --rapido     # gancho, ~14 s
     node promo/grabar-sector.mjs restaurante horizontal

   Sectores: colegio · restaurante · taller · peluqueria

   El explicativo se manda a un cliente concreto de ese sector: ve sus
   pantallas, no las de otro negocio. El gancho es para que alguien que no te
   conoce se pare tres segundos.

   Todo es la aplicación de verdad, incluido el corte de red.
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

/* --------------------------------------------------------------- SECTORES */

const SECTORES = {
  colegio: {
    correo: 'direccion@colegiosantaisabel.gq',
    titulo: 'Para tu <em>colegio</em>',
    promesa: 'Alumnos, asistencia, notas y cuotas en una sola aplicación.',
    gancho: 'alumnos',
    planos: [
      ['alumnos', 'Cada alumno,<br>con su <em>ficha.</em>', 'Clase, tutor, teléfono y notas médicas. A la vista de cualquier profesor.'],
      ['asistencia', 'Pasar lista:<br><em>tres toques.</em>', 'Y el parte del día sale hecho.'],
      ['notas', 'Notas y <em>boletines.</em>', 'Se imprimen tal cual, sin pasarlos a mano.'],
      ['recibos', 'Las cuotas<br>del mes.', 'Quién ha pagado y quién no, de un vistazo.'],
    ],
  },
  restaurante: {
    correo: 'carlos@lacocina.com',
    titulo: 'Para tu <em>restaurante</em>',
    promesa: 'Sala, cocina, caja e inventario en una sola aplicación.',
    gancho: 'mesas',
    planos: [
      ['mesas', 'La sala,<br>en una <em>pantalla.</em>', 'Libre, ocupada o reservada. Quien entra lo ve al instante.'],
      ['cocina', 'Lo que entra,<br>la <em>cocina</em> lo ve.', 'Sin gritos y sin comandas perdidas.'],
      ['pos', 'Cobrar en<br><em>dos toques.</em>', 'Efectivo, tarjeta o Bizum. Y el cierre de caja, solo.'],
      ['inventario', 'El stock<br>avisa <em>solo.</em>', 'Antes de quedarte sin género un sábado.'],
    ],
  },
  taller: {
    correo: 'miguel@talleresnervion.com',
    titulo: 'Para tu <em>taller</em>',
    promesa: 'Órdenes, vehículos, presupuestos y recambios en una sola aplicación.',
    gancho: 'ordenes',
    planos: [
      ['ordenes', 'Cada orden,<br>con su <em>historia.</em>', 'Qué se pidió, qué se hizo y qué se cobró.'],
      ['vehiculos', 'El coche<br>y su <em>ficha.</em>', 'Todo lo que ha pasado por tu taller, matrícula a matrícula.'],
      ['pos', 'Cobrar en<br>el <em>mostrador.</em>', 'Sin salir de la aplicación.'],
      ['inventario', 'Recambios<br>bajo <em>control.</em>', 'Con aviso cuando bajan del mínimo que tú pongas.'],
    ],
  },
  peluqueria: {
    correo: 'maria@estilomadrid.com',
    titulo: 'Para tu <em>peluquería</em>',
    promesa: 'Agenda, caja, clientes y producto en una sola aplicación.',
    gancho: 'agenda',
    planos: [
      ['agenda', 'La agenda<br>del <em>día.</em>', 'Confirmadas, pendientes y nuevas, sin llamar a nadie.'],
      ['pos', 'Cobrar en<br><em>dos toques.</em>', 'Servicios y producto en el mismo ticket.'],
      ['clientes', 'Cada cliente,<br>con su <em>historia.</em>', 'Qué se le hizo, qué gastó y a qué es alérgico.'],
      ['inventario', 'El stock<br>avisa <em>solo.</em>', 'Antes de quedarte sin el tinte de siempre.'],
    ],
  },
};

const sector = (process.argv[2] || 'colegio').toLowerCase();
const S = SECTORES[sector];
if (!S) {
  console.error(`Sector desconocido: ${sector}. Opciones: ${Object.keys(SECTORES).join(', ')}`);
  process.exit(1);
}
const rapido = process.argv.includes('--rapido');
const modo = process.argv.includes('horizontal') ? 'horizontal' : 'vertical';
const vertical = modo === 'vertical';
const V = vertical ? { width: 720, height: 1280 } : { width: 1280, height: 720 };
const PUERTO = 4720 + Object.keys(SECTORES).indexOf(sector) * 2;

/* -------------------------------------------------------------- SERVIDORES */

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const web = createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = join(RAIZ, rel === '/' ? 'index.html' : rel.replace(/^\//, ''));
  if (!existsSync(p)) { r.writeHead(404); r.end('no'); return; }
  r.writeHead(200, { 'Content-Type': TIPOS[extname(p)] || 'application/octet-stream' });
  r.end(readFileSync(p));
});
await new Promise((r) => web.listen(PUERTO, r));

const datos = `${BASE}/sector-datos-${sector}`;
rmSync(datos, { recursive: true, force: true });
mkdirSync(datos, { recursive: true });
const sync = spawn('node', [`${RAIZ}/servidor/synkra-server.mjs`], {
  env: { ...process.env, PUERTO: String(PUERTO + 1), DATOS: datos },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 1400));

const vids = `${BASE}/crudo-${sector}-${rapido ? 'rapido' : 'largo'}-${modo}`;
rmSync(vids, { recursive: true, force: true });

const nav = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--lang=es-ES'],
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
  .replace(/\n\s*/g, ' ').replace(/#0B0B0B/g, '#000');

/* ------------------------------------------------------------- ROTULACIÓN */

const CSS = `
  #ad { position: fixed; inset: 0; z-index: 99999; pointer-events: none; font-family: 'DM Sans', sans-serif; }
  #ad .flash { position: absolute; inset: 0; background: #16B981; opacity: 0; }
  #ad .flash.on { animation: golpe .24s ease-out; }
  @keyframes golpe { 0% { opacity: .9; } 100% { opacity: 0; } }

  #ad .velo { position: absolute; left: 0; right: 0; bottom: 0; height: 52%;
    background: linear-gradient(to top, rgba(0,0,0,.96) 0%, rgba(0,0,0,.86) 42%, transparent 100%);
    opacity: 0; transition: opacity .22s ease; }
  #ad .velo.on { opacity: 1; }

  #ad .tipo { position: absolute; left: 6%; right: 6%; ${vertical ? 'bottom: 12%;' : 'bottom: 9%;'}
    text-align: center; font-family: 'Syne', sans-serif; font-weight: 800;
    font-size: ${vertical ? (rapido ? '60px' : '52px') : '48px'}; letter-spacing: -.038em; line-height: 1.04;
    color: #fff; text-shadow: 0 3px 30px rgba(0,0,0,.95); }
  #ad .tipo span { display: inline-block; opacity: 0; animation: entra .32s cubic-bezier(.2,.9,.25,1) forwards; }
  #ad .tipo em { color: #16B981; font-style: normal; }
  #ad .tipo small { display: block; margin-top: 12px; font-family: 'DM Sans', sans-serif;
    font-weight: 300; font-size: ${vertical ? 23 : 20}px; color: #cdd5d1; letter-spacing: 0; line-height: 1.45; }
  @keyframes entra {
    from { opacity: 0; transform: translateY(24px) scale(.95); filter: blur(5px); }
    to { opacity: 1; transform: none; filter: none; }
  }
  #ad .tipo.fuera span { animation: sale .18s ease forwards; }
  @keyframes sale { to { opacity: 0; transform: translateY(-12px); } }

  #ad .tarjeta { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center;
    gap: 22px; text-align: center; padding: 9%;
    background: radial-gradient(80% 60% at 50% 34%, #101a16 0%, #040404 74%);
    opacity: 0; transition: opacity .28s ease; }
  #ad .tarjeta.on { opacity: 1; }
  #ad .tarjeta svg { width: ${vertical ? 156 : 120}px; height: ${vertical ? 156 : 120}px; }
  #ad .grande { font-family: 'Syne', sans-serif; font-weight: 800;
    font-size: ${vertical ? '58px' : '52px'}; letter-spacing: -.04em; color: #f4f4f4; line-height: 1.03; }
  #ad .grande em { color: #16B981; font-style: normal; }
  #ad .chico { font-size: ${vertical ? 24 : 21}px; color: #97a09b; font-weight: 300; max-width: 24ch; line-height: 1.5; }
  #ad .sitio { font-family: 'Syne', sans-serif; font-weight: 800;
    font-size: ${vertical ? 40 : 36}px; letter-spacing: -.02em; color: #16B981; }

  #ad .dedo { position: absolute; width: 62px; height: 62px; margin: -31px 0 0 -31px; border-radius: 50%;
    background: rgba(255,255,255,.3); border: 2px solid rgba(255,255,255,.78); opacity: 0;
    transition: left .3s cubic-bezier(.3,.9,.3,1), top .3s cubic-bezier(.3,.9,.3,1), opacity .15s, transform .12s; }
  #ad .dedo.on { opacity: 1; }
  #ad .dedo.toca { transform: scale(.7); background: rgba(22,185,129,.6); }

  #ad .foco { position: absolute; border-radius: 99px; opacity: 0;
    box-shadow: 0 0 0 3px #16B981, 0 0 38px 10px rgba(22,185,129,.7); transition: opacity .22s ease; }
  #ad .foco.on { opacity: 1; animation: latir 1s ease-in-out infinite; }
  @keyframes latir { 50% { box-shadow: 0 0 0 6px #16B981, 0 0 50px 16px rgba(22,185,129,.85); } }

  .app { transform-origin: 50% 0; transition: transform 3.4s linear; will-change: transform; }
`;

await pag.addInitScript(({ css, marca }) => {
  const poner = () => {
    if (document.getElementById('ad')) return;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.append(st);
    const capa = document.createElement('div');
    capa.id = 'ad';
    capa.innerHTML = `<div class="velo" id="a-velo"></div><div class="tarjeta" id="a-tarjeta"></div>
      <div class="tipo" id="a-tipo"></div><div class="dedo" id="a-dedo"></div>
      <div class="foco" id="a-foco"></div><div class="flash" id="a-flash"></div>`;
    document.body.append(capa);
    window.__marca = marca;
    const g = sessionStorage.getItem('__adCard');
    if (g) {
      const t = document.getElementById('a-tarjeta');
      t.style.transition = 'none';
      t.innerHTML = g.replace('[[MARCA]]', marca);
      t.classList.add('on');
      requestAnimationFrame(() => { t.style.transition = ''; });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner);
  else poner();
}, { css: CSS, marca: MARCA });

const tipo = (html) =>
  pag.evaluate((html) => {
    const t = document.getElementById('a-tipo');
    const v = document.getElementById('a-velo');
    if (html === null) {
      t.classList.add('fuera');
      v.classList.remove('on');
      setTimeout(() => { t.innerHTML = ''; t.classList.remove('fuera'); }, 200);
      return;
    }
    const partes = html.split(/(<br\s*\/?>|<small>[\s\S]*?<\/small>)/i).map((trozo) => {
      if (/^<br/i.test(trozo) || /^<small/i.test(trozo)) return trozo;
      return trozo.replace(/(<em>.*?<\/em>|[^\s]+)/g, '<span>$1</span>');
    }).join('');
    t.classList.remove('fuera');
    t.innerHTML = partes;
    [...t.querySelectorAll('span')].forEach((s, i) => { s.style.animationDelay = `${i * 85}ms`; });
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
  await espera(120);
};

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

const acercar = (e, { ya = false } = {}) =>
  pag.evaluate(({ e, ya }) => {
    const app = document.querySelector('.app');
    if (!app) return;
    if (ya) {
      app.style.transition = 'none';
      app.style.transform = `scale(${e})`;
      void app.offsetWidth;
      app.style.transition = '';
    } else app.style.transform = `scale(${e})`;
  }, { e, ya });

async function tocar(sel, { pausa = 400 } = {}) {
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
  await espera(280);
  await pag.evaluate(() => document.getElementById('a-dedo').classList.add('toca'));
  await espera(110);
  await pag.click(sel, { force: true }).catch(() => {});
  await pag.evaluate(() => document.getElementById('a-dedo').classList.remove('toca'));
  await espera(pausa);
  return true;
}
const soltarDedo = () => pag.evaluate(() => document.getElementById('a-dedo').classList.remove('on'));
const cerrarVentana = async () => {
  if (!(await pag.$('.modal-overlay'))) return;
  await pag.keyboard.press('Escape');
  await espera(280);
  await pag.evaluate(() => document.querySelectorAll('.modal-overlay').forEach((o) => o.remove()));
};
const irA = async (v) => { await cerrarVentana(); await pag.evaluate((x) => document.querySelector(`[data-view="${x}"]`)?.click(), v); };

/** Toques propios del sector, para que el plano tenga movimiento. */
async function accionar() {
  if (sector === 'colegio') {
    for (let i = 1; i <= 3; i += 1) await tocar(`.roll__row:nth-of-type(${i}) .mark[data-estado="presente"]`, { pausa: 330 });
  } else {
    for (const n of [1, 2, 1]) await tocar(`.pos-product:nth-of-type(${n})`, { pausa: 330 });
  }
  await soltarDedo();
}

async function cierre({ breve = false } = {}) {
  await flash();
  await tarjeta(`[[MARCA]]<div class="grande">Syn<em>k</em>ra<em>OS</em></div><div class="chico">Se compra una vez. Sin cuotas.</div>`);
  await espera(breve ? 1900 : 2600);
  await tarjeta(`<div class="sitio">synkraos.es</div>`);
  await espera(breve ? 1500 : 2000);
}

/* ------------------------------------------------------------- PREPARADO */

await pag.goto(`http://localhost:${PUERTO}/`, { waitUntil: 'networkidle' });
await espera(800);
await tarjeta('[[MARCA]]');
await espera(300);
await pag.waitForSelector(`.demo-card[data-email="${S.correo}"]`, { timeout: 15000 });
await pag.click(`.demo-card[data-email="${S.correo}"]`, { force: true });
await pag.click('button[type=submit]', { force: true });
await espera(1500);
await pag.evaluate((url) => { Sync.guardarConfig({ url, activo: true }); Sync.arrancar(); }, `http://127.0.0.1:${PUERTO + 1}`);
await espera(2000);

const primera = rapido ? S.gancho : S.planos[0][0];
await irA(primera);
await espera(900);

const arranque = Date.now();
const paso = (n) => console.log(`  ${n.padEnd(16)} ${((Date.now() - arranque) / 1000).toFixed(1)} s`);

/* ------------------------------------------------------------------ PIEZAS */

if (rapido) {
  /* ---------- GANCHO · unos 14 segundos, un solo golpe ---------- */
  await tarjeta(null, false);
  acercar(1.06);
  await espera(500);
  await tipo(S.titulo.replace(/<em>|<\/em>/g, (m) => m));
  await espera(1500);
  await tipo(null);
  await espera(200);

  await flash();
  acercar(1, { ya: true });
  const [, frase] = S.planos.find(([v]) => v === S.gancho) || S.planos[0];
  await irA(sector === 'colegio' ? 'asistencia' : 'pos');
  await espera(800);
  await tipo(sector === 'colegio' ? 'Pasar lista:<br><em>tres toques.</em>' : 'Cobrar:<br><em>dos toques.</em>');
  await espera(400);
  await accionar();
  await espera(700);
  await tipo(null);
  await espera(200);
  paso('acción');

  await flash();
  await ctx.setOffline(true);
  await pag.evaluate(() => window.dispatchEvent(new Event('offline')));
  await espera(800);
  await foco('#sync-chip');
  await tipo('Y sin <em>luz</em><br>tampoco para.');
  await espera(2400);
  await tipo(null);
  await foco(null);
  await ctx.setOffline(false);
  await espera(300);
  paso('sin luz');
  await cierre({ breve: true });

} else {
  /* ---------- EXPLICATIVO · unos 75 segundos ---------- */
  await tarjeta(`[[MARCA]]<div class="grande">${S.titulo}</div><div class="chico">${S.promesa}</div>`);
  await espera(3600);
  await tarjeta(null, false);
  await espera(500);
  paso('portada');

  for (const [vista, frase, apoyo] of S.planos) {
    if (vista !== S.planos[0][0]) {
      await flash();
      acercar(1, { ya: true });
      await irA(vista);
      await espera(900);
    }
    acercar(1.05);
    await tipo(`${frase}<small>${apoyo}</small>`);
    // Si el plano permite tocar algo, se toca: una pantalla quieta cansa.
    if ((sector === 'colegio' && vista === 'asistencia') || (sector !== 'colegio' && vista === 'pos')) {
      await espera(500);
      await accionar();
      await espera(1200);
    } else {
      await espera(3900);
    }
    await tipo(null);
    await espera(300);
    paso(vista);
  }

  /* Capítulo común: es el argumento que más vende y va en los cuatro. */
  await flash();
  acercar(1, { ya: true });
  await irA(sector === 'colegio' ? 'asistencia' : 'pos');
  await espera(800);
  await ctx.setOffline(true);
  await pag.evaluate(() => window.dispatchEvent(new Event('offline')));
  await espera(700);
  await foco('#sync-chip');
  await tipo('Se va la <em>luz.</em><small>O la wifi. Da igual: la aplicación no se entera.</small>');
  await espera(2400);
  await tipo(null);
  await foco(null);
  await espera(200);
  acercar(1.05);
  await accionar();
  await tipo('Se sigue <em>trabajando.</em><small>Cada aparato guarda lo suyo.</small>');
  await espera(2600);
  await tipo(null);
  await espera(300);
  paso('sin luz');

  await flash();
  acercar(1, { ya: true });
  await ctx.setOffline(false);
  await pag.evaluate(() => { window.dispatchEvent(new Event('online')); Sync.ahora({ silencioso: true }); });
  await espera(1700);
  await foco('#sync-chip');
  await tipo('Y al volver,<br>se ponen de <em>acuerdo.</em><small>Sin que nadie tenga que acordarse de nada.</small>');
  await espera(3200);
  await tipo(null);
  await foco(null);
  await espera(300);
  paso('vuelve');

  await flash();
  await tarjeta(`<div class="grande">Cada uno ve<br><em>lo suyo.</em></div><div class="chico">Tú decides qué ve cada empleado. Lo que no le toca, no le aparece.</div>`);
  await espera(3400);
  await tarjeta(`<div class="grande">Tus datos,<br><em>cifrados.</em></div><div class="chico">Copia diaria. Para abrirla hace falta tu firma, y queda registrada.</div>`);
  await espera(3400);
  paso('confianza');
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
const nombre = `synkraos-${sector}-${rapido ? 'gancho' : 'explicativo'}-${modo}`;
const recorte = Math.max(0, (arranque - inicioGrabacion) / 1000 - 0.25);

execFileSync(FFMPEG, [
  '-y', '-ss', recorte.toFixed(2), '-i', crudo,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '21',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30',
  join(SALIDA, `${nombre}.mp4`),
], { stdio: 'ignore' });

rmSync(crudo, { force: true });
console.log(`→ promo/${nombre}.mp4`);
