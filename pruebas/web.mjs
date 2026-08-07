/* ==========================================================================
   La web comercial (`sitio/`), que es por donde entran los clientes.

   Se prueba aparte de la aplicación porque es otra cosa: no tiene sesión, ni
   datos, ni módulos. Pero es la única puerta de entrada del negocio, así que
   un fallo aquí cuesta más caro que un fallo en una pantalla interna.

   Lo que se defiende:
     · Que las cinco páginas carguen sin errores ni recursos rotos.
     · Que no se pueda mandar el formulario sin consentir el tratamiento de
       datos, que es lo que da base legal para guardar el correo de alguien.
     · Que la web siga sin poner una sola cookie, que es lo que promete su
       propia política.
     · Que los datos fiscales que faltan sigan marcados y a la vista.
     · Que nada se salga de la pantalla en un móvil.
   ========================================================================== */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// El navegador se resuelve donde ya se resolvía: en este contenedor viene
// preinstalado y en CI lo pone `playwright install`.
import { paso, fin, ejecutable } from './ayuda.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'sitio');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
};

const servidor = createServer((peticion, respuesta) => {
  const pedida = decodeURIComponent(peticion.url.split('?')[0]);
  const ruta = join(RAIZ, pedida === '/' ? 'index.html' : pedida);
  if (!existsSync(ruta) || !statSync(ruta).isFile()) {
    respuesta.writeHead(404);
    return respuesta.end('no está');
  }
  respuesta.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] || 'application/octet-stream' });
  respuesta.end(readFileSync(ruta));
}).listen(0);

const url = `http://127.0.0.1:${servidor.address().port}`;

const errores = [];
const navegador = await chromium.launch({ executablePath: ejecutable, args: ['--no-sandbox'] });
const p = await navegador.newPage();
p.on('pageerror', (e) => errores.push(`PAGEERROR: ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errores.push(`CONSOLE: ${m.text()}`); });
p.on('requestfailed', (r) => errores.push(`RECURSO ROTO: ${r.url()}`));

/* ------------------------------------------------- 1. Todas las páginas */

for (const pagina of ['/', '/aviso-legal.html', '/privacidad.html', '/cookies.html']) {
  await p.goto(url + pagina, { waitUntil: 'networkidle' });
  const titulo = await p.title();
  paso(`carga ${pagina}`, titulo.includes('Synkra'), titulo);
}

/* ------------------------- 2. La web cuenta lo que de verdad diferencia */
// La web vendía «citas, stock y ventas», que es lo que vende todo el mundo,
// mientras lo que separa a SynkraOS de un TPV cualquiera no salía por ningún
// lado.

await p.goto(`${url}/`, { waitUntil: 'networkidle' });
paso('existe la sección de diferencias', (await p.$('#diferencia')) !== null);

const texto = await p.$eval('#diferencia', (e) => e.innerText);
paso('cuenta el lector de albaranes', /albar[aá]n/i.test(texto));
paso('cuenta que dice con qué se gana dinero', /gana(s)? dinero/i.test(texto));
paso('cuenta la previsión', /va a pasar/i.test(texto));
paso('y el plano de sala', /sala/i.test(texto));

/* --------------------------------- 2b. Con capturas de verdad, no dibujos */
// La portada enseñaba una maqueta dibujada en HTML con «Producto A» y
// «Producto B». Si alguna captura se rompe o se olvida de generar, la web se
// queda con un hueco justo donde va el argumento.

// Las de más abajo van con `loading="lazy"`, así que hasta que no se llega a
// ellas el navegador ni las pide. Hay que bajar antes de mirar si cargaron.
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await p.waitForTimeout(1200);
await p.evaluate(() => window.scrollTo(0, 0));

const capturas = await p.$$eval('img[src^="assets/capturas/"]', (n) =>
  n.map((x) => ({
    src: x.getAttribute('src'),
    alt: (x.getAttribute('alt') || '').length,
    cargada: x.complete && x.naturalWidth > 0,
    // Si el `width`/`height` declarado no coincide con el real, el navegador
    // reserva un hueco de otra forma y la página pega un salto al cargar.
    declaradoBien: Number(x.getAttribute('width')) === x.naturalWidth,
  }))
);
paso('la portada enseña capturas reales del producto', capturas.length >= 4, `${capturas.length} capturas`);
paso('y todas cargan de verdad', capturas.every((c) => c.cargada),
  capturas.filter((c) => !c.cargada).map((c) => c.src).join(', ') || 'todas');
paso('cada una lleva texto alternativo que describe lo que se ve',
  capturas.every((c) => c.alt > 40), `mínimo ${Math.min(...capturas.map((c) => c.alt))} caracteres`);
paso('y declara su tamaño real, para que la página no dé un salto al cargar',
  capturas.every((c) => c.declaradoBien),
  capturas.filter((c) => !c.declaradoBien).map((c) => c.src).join(', ') || 'todas');

// Pesar la página importa aquí más que en otras webs: el argumento de venta es
// que esto funciona con mala conexión, y llegar con dos megas de capturas lo
// desmiente antes de que nadie lea nada.
const pesoCapturas = await p.evaluate(() =>
  performance.getEntriesByType('resource')
    .filter((r) => r.name.includes('/capturas/'))
    .reduce((t, r) => t + (r.encodedBodySize || 0), 0)
);
paso('las capturas pesan menos de 400 KB entre todas',
  pesoCapturas > 0 && pesoCapturas < 400 * 1024, `${Math.round(pesoCapturas / 1024)} KB`);

/* ------------------------- 2c. La web dice que esto es una beta gratuita */
// Esto no es cosmética. SynkraOS todavía no se vende y detrás no hay ninguna
// empresa dada de alta: una web que promete «tres años de soporte incluidos»
// crea una obligación que responde una persona física con su patrimonio.
// Decir lo que hay protege a las dos partes.

for (const pagina of ['/', '/aviso-legal.html', '/privacidad.html', '/cookies.html']) {
  await p.goto(url + pagina, { waitUntil: 'networkidle' });
  const aviso = await p.$eval('.beta-bar', (e) => e.innerText).catch(() => '');
  paso(`${pagina} avisa de que está en pruebas`, /en pruebas/i.test(aviso) && /no se cobra/i.test(aviso));
}

await p.goto(`${url}/`, { waitUntil: 'networkidle' });
const promesas = await p.evaluate(() => document.body.innerText);
paso('ya no promete tres años de soporte incluidos', !/tres años de soporte/i.test(promesas));
paso('ni pide presupuestos, que es lo que no puede cobrar', !/presupuesto/i.test(promesas));
// La navegación va fuera del `paso`: metida dentro, se cancelaba la descarga
// del icono a medias y la prueba lo contaba como recurso roto.
await p.goto(`${url}/aviso-legal.html`, { waitUntil: 'networkidle' });
const legal = await p.evaluate(() => document.body.innerText);
paso('el aviso legal dice que puede fallar y que no hay garantía comprometida',
  /puede fallar/i.test(legal) && /sin.{0,20}garant|no hay garant/i.test(legal));

/* ----------------------------- 2d. El titular está identificado de verdad */
// Sin un responsable identificable no hay aviso legal que valga, y en una beta
// que lleva una persona sola, el nombre también es lo que hace que alguien se
// fíe lo bastante como para dejar su teléfono.

await p.goto(`${url}/aviso-legal.html`, { waitUntil: 'networkidle' });
const identificacion = await p.evaluate(() => document.body.innerText);
paso('el aviso legal identifica al responsable por su nombre',
  /Álvaro Rodrigo/.test(identificacion));
paso('y da un correo de contacto directo',
  /rodrigorodrigoalvaro723@gmail\.com/.test(identificacion));
paso('ya no le quedan datos por rellenar',
  (await p.$$eval('.pendiente', (n) => n.length)) === 0);

// El nombre va SOLO en las páginas legales, que es donde la ley lo pide. En la
// portada no: es una decisión del titular y la prueba la defiende, para que no
// se cuele otra vez en un cambio futuro.
await p.goto(`${url}/`, { waitUntil: 'networkidle' });
const portada = await p.evaluate(() => document.documentElement.outerHTML);
paso('el nombre del titular no aparece en la portada', !/Álvaro Rodrigo/.test(portada));

/*
   Dos correos, y cada uno en su sitio a propósito.

   El de la empresa es el de cara al público: el formulario, el pie, todo lo
   que tiene que ver con probar SynkraOS. El personal aparece solo en las
   páginas legales, porque ahí la ley pide identificar a una persona concreta
   y un buzón de marca no identifica a nadie.

   Que el personal NO salga en la portada es una decisión del titular, y esta
   prueba la defiende: si algún cambio futuro lo mezcla, salta aquí.
*/
const EMPRESA = 'synkraos@gmail.com';
const TITULAR = 'rodrigorodrigoalvaro723@gmail.com';

const correosPortada = await p.$$eval('a[href^="mailto:"]', (n) =>
  [...new Set(n.map((x) => x.getAttribute('href').replace('mailto:', '').split('?')[0]))]
);
paso('la portada solo enseña el correo de la empresa',
  correosPortada.length === 1 && correosPortada[0] === EMPRESA, correosPortada.join(', '));

// Y para ejercer derechos hay que dar la dirección que de verdad se lee: un
// derecho que se ejerce contra un buzón que nadie mira no se ha ejercido.
await p.goto(`${url}/privacidad.html`, { waitUntil: 'networkidle' });
const priv = await p.evaluate(() => document.body.innerText);
paso('privacidad identifica al responsable con su correo', priv.includes(TITULAR));
paso('y para ejercer derechos da el correo que se atiende a diario',
  new RegExp(`ejercerlos, escribe a ${EMPRESA.replace('.', '\\.')}`).test(priv));

/* ------------------------------------- 3. Las páginas legales se alcanzan */

await p.goto(`${url}/`, { waitUntil: 'networkidle' });
const enlaces = await p.$$eval('.footer-links a', (n) => n.map((x) => x.getAttribute('href')));
paso('el pie enlaza aviso legal, privacidad y cookies',
  ['aviso-legal.html', 'privacidad.html', 'cookies.html'].every((h) => enlaces.includes(h)),
  enlaces.join(', '));

/* ---------------------------------- 4. Sin consentimiento no se manda nada */
// Recoger nombre, correo y teléfono sin base legal es lo único de todo el
// repositorio que lleva multa detrás.

await p.fill('#c-name', 'Prueba Automática');
await p.fill('#c-email', 'prueba@ejemplo.com');
await p.fill('#c-msg', 'Necesito llevar las citas y el stock');
await p.click('#contact-form button[type="submit"]');
await p.waitForTimeout(300);

const aviso = await p.$eval('#c-msg-err', (e) => e.textContent);
paso('sin marcar la casilla no deja enviar', /casilla/i.test(aviso), aviso);

const enlaceP = await p.$eval('.form-consent a', (e) => e.getAttribute('href'));
paso('y la casilla enlaza la política de privacidad', enlaceP === 'privacidad.html', enlaceP);

await p.check('#c-consent');
paso('la casilla se puede marcar', await p.isChecked('#c-consent'));

/* ------------------------------------------ 5. Ni una cookie, como se dice */

const galletas = await p.context().cookies();
paso('la web no pone ni una cookie, como promete su política',
  galletas.length === 0, `${galletas.length} cookies`);

/* --------------------------- 6. Lo que falta por rellenar sigue a la vista */
// Estas páginas no cumplen mientras lleven huecos. Que se vean en rojo es lo
// único que impide publicarlas así sin darse cuenta.

// En privacidad queda un hueco a propósito: el nombre del servicio al que se
// manda el formulario, que depende de cuál se acabe contratando. Mientras siga
// marcado en rojo, se ve que falta.
await p.goto(`${url}/privacidad.html`, { waitUntil: 'networkidle' });
const huecos = await p.$$eval('.pendiente', (n) => n.length);
paso('lo que queda por confirmar sigue marcado en rojo', huecos === 1, `${huecos} hueco(s)`);

/* ------------------------------- 7. Datos estructurados que digan la verdad */
// Marcar preguntas que el visitante no ve es motivo de penalización, así que
// las del marcado tienen que ser exactamente las de la página.

await p.goto(`${url}/`, { waitUntil: 'networkidle' });
const seo = await p.evaluate(() => {
  const bloque = document.querySelector('script[type="application/ld+json"]');
  const datos = JSON.parse(bloque.textContent);
  const faq = datos['@graph'].find((x) => x['@type'] === 'FAQPage');
  return {
    entidades: datos['@graph'].map((x) => x['@type']),
    marcadas: faq.mainEntity.length,
    visibles: document.querySelectorAll('.faq-item').length,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
  };
});
paso('el marcado incluye empresa, sitio, programa y preguntas',
  ['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage'].every((t) => seo.entidades.includes(t)),
  seo.entidades.join(', '));
paso('y hay tantas preguntas marcadas como visibles',
  seo.marcadas === seo.visibles, `${seo.marcadas} marcadas · ${seo.visibles} visibles`);
paso('la portada declara su dirección canónica', seo.canonical === 'https://synkraos.es/', seo.canonical);

/* ------------------------------------------------- 8. En un móvil de verdad */

await p.setViewportSize({ width: 360, height: 780 });
for (const pagina of ['/', '/privacidad.html']) {
  await p.goto(url + pagina, { waitUntil: 'networkidle' });
  const desborda = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  paso(`en móvil ${pagina} no se desplaza en horizontal`, !desborda);
}

paso('sin errores de JavaScript ni recursos rotos', errores.length === 0, errores.slice(0, 3).join(' | '));

await navegador.close();
servidor.close();
fin();
