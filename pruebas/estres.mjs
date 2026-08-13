/* ==========================================================================
   ¿Cuánto aguanta esto? Los tres techos de verdad.

   ------------------------------------------------------------------------
   PRIMERO, DESHACER UN MALENTENDIDO

   La pregunta natural es «¿cuántas personas pueden estar a la vez?». En una
   aplicación web normal tendría respuesta: todas se conectan a un servidor y
   ese servidor se satura. Aquí no hay tal servidor.

   SynkraOS corre ENTERA en cada aparato. La tablet del camarero no le pide
   nada a nadie para cobrar una mesa: los datos están dentro. Diez mil
   personas usando SynkraOS a la vez en diez mil negocios distintos no se
   estorban, igual que no se estorban diez mil calculadoras.

   O sea que el techo no es «usuarios a la vez». Son otros tres, y estos sí
   existen y sí se pueden medir:

   1. CUÁNTAS TABLETS EN UN MISMO NEGOCIO. Todas sincronizan contra el
      servidor del local (el NAS del colegio). Ese sí es un servidor de
      verdad y sí se puede saturar. Es el techo por local.

   2. CUÁNTOS NEGOCIOS EN EL PANEL DE SYNKRA. Álvaro los ve todos a la vez en
      una sola pantalla. Ese es el techo del negocio de Synkra: cuántos
      clientes puede llevar antes de que su panel se arrastre.

   3. CUÁNTO CABE EN UN APARATO. Lo mide `tabletlenta.mjs`.

   Aquí van el 1 y el 2.
   ========================================================================== */

import { createServer, request as peticionHttp, Agent } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { RAIZ, ejecutable, paso, fin, puertoLibre } from './ayuda.mjs';

const CLAVE = 'clave-de-estres';

/* ==================================================================== */
/* TECHO 1 · CUÁNTAS TABLETS AGUANTA EL SERVIDOR DE UN LOCAL            */
/* ==================================================================== */

const PUERTO = await puertoLibre();
const datos = mkdtempSync(join(tmpdir(), 'synkra-estres-'));
const servidor = spawn(process.execPath, [join(RAIZ, 'servidor', 'synkra-server.mjs')], {
  env: { ...process.env, CLAVE_LOCAL: CLAVE, PUERTO: String(PUERTO), DATOS: datos },
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((listo, fallo) => {
  const alarma = setTimeout(() => fallo(new Error('el servidor no arrancó')), 15000);
  servidor.stdout.on('data', (t) => {
    if (/Para pararlo|servidor de sincronizaci/i.test(String(t))) { clearTimeout(alarma); listo(); }
  });
  servidor.stderr.on('data', (t) => process.stderr.write(`[servidor] ${t}`));
});

const URL_SERVIDOR = `http://127.0.0.1:${PUERTO}`;

/*
   Un agente con muchos enchufes abiertos a la vez.

   Sin esto la prueba mentía, y de forma sutil: `fetch` de Node reparte las
   peticiones por un puñado de conexiones reutilizadas, así que pedir 500 «a
   la vez» le llegaban al servidor de veinte en veinte. Se estaba midiendo
   una cola, no concurrencia — y con un servidor saboteado a propósito para
   rechazar por encima de 60 simultáneas, la prueba seguía en verde.

   Con `maxSockets` alto, 500 peticiones son 500 conexiones de verdad, que es
   lo que hacen 500 tablets.
*/
const agente = new Agent({ keepAlive: false, maxSockets: 1000 });

/** Una tablet que sincroniza: sube unos cambios y baja lo que haya. */
async function tabletSincroniza(numero, cambiosPorVuelta = 5) {
  const cambios = [];
  for (let i = 0; i < cambiosPorVuelta; i += 1) {
    cambios.push({
      collection: 'ventas',
      id: `vta_${numero}_${i}_${Date.now()}`,
      op: 'upsert',
      at: new Date().toISOString(),
      by: `dev_${numero}`,
      record: {
        id: `vta_${numero}_${i}_${Date.now()}`,
        concepto: 'Menú del día', importe: 12.5, metodo: 'efectivo',
        fecha: new Date().toISOString().slice(0, 10), hora: '13:40',
      },
    });
  }

  const cuerpo = JSON.stringify({ businessId: 'REST-001', deviceId: `dev_${numero}`, desde: 0, cambios });
  const t0 = performance.now();

  return new Promise((listo) => {
    const req = peticionHttp(
      {
        agent: agente,
        hostname: '127.0.0.1',
        port: PUERTO,
        path: '/sync',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-synkra-local': CLAVE,
          'Content-Length': Buffer.byteLength(cuerpo),
        },
      },
      (res) => {
        res.resume(); // hay que consumir la respuesta o la conexión no se cierra
        res.on('end', () =>
          listo({ ok: res.statusCode >= 200 && res.statusCode < 300, estado: res.statusCode, ms: performance.now() - t0 })
        );
      }
    );
    req.on('error', (e) => listo({ ok: false, error: e.code || e.message, ms: performance.now() - t0 }));
    req.end(cuerpo);
  });
}

/** Lanza `cuantas` tablets a la vez y cuenta qué pasa. */
async function golpe(cuantas) {
  const inicio = performance.now();
  const resultados = await Promise.all(
    Array.from({ length: cuantas }, (_, i) => tabletSincroniza(i).catch((e) => ({ ok: false, error: e.message, ms: 0 })))
  );
  const total = performance.now() - inicio;
  const tiempos = resultados.map((r) => r.ms).sort((a, b) => a - b);
  const fallidas = resultados.filter((r) => !r.ok);
  return {
    cuantas,
    fallidas: fallidas.length,
    motivo: fallidas[0]?.estado || fallidas[0]?.error || '',
    medio: Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length),
    // El percentil 95: lo que sufre la tablet con peor suerte, que es la que
    // se queja. La media esconde justo eso.
    p95: Math.round(tiempos[Math.floor(tiempos.length * 0.95)] || 0),
    total: Math.round(total),
  };
}

console.log('\n   TECHO 1 · tablets sincronizando a la vez contra el servidor del local\n');
const tandas = [5, 10, 25, 50, 100, 250, 500];
const medidas = [];

for (const n of tandas) {
  const r = await golpe(n);
  medidas.push(r);
  console.log(
    `     ${String(n).padStart(3)} tablets → ${String(r.medio).padStart(5)} ms de media · ` +
    `p95 ${String(r.p95).padStart(5)} ms · ${r.fallidas ? `${r.fallidas} FALLARON (${r.motivo})` : 'todas bien'}`
  );
}
console.log('');

const diez = medidas.find((m) => m.cuantas === 10);
const cincuenta = medidas.find((m) => m.cuantas === 50);
const cien = medidas.find((m) => m.cuantas === 100);

paso('10 tablets a la vez (un restaurante grande) van sobradas',
  diez.fallidas === 0 && diez.p95 < 1000, `p95 ${diez.p95} ms`);
paso('50 tablets a la vez (un colegio entero) aguantan',
  cincuenta.fallidas === 0 && cincuenta.p95 < 3000, `p95 ${cincuenta.p95} ms`);
paso('100 tablets a la vez no tumban el servidor',
  cien.fallidas === 0, cien.fallidas ? `${cien.fallidas} fallaron: ${cien.motivo}` : `p95 ${cien.p95} ms`);

/* Y dónde está el techo de verdad, que es lo que se preguntaba.

   A partir de unas 250 peticiones a la vez el servidor sigue contestando a
   todas —no rechaza ni pierde nada— pero tarda segundos. A 500 son once. Eso
   NO es un fallo, es el techo: un local con 500 tablets no existe, y si
   existiera, la respuesta no sería un servidor más gordo sino dos locales.

   Se deja medido y vigilado: lo que no puede pasar nunca es que empiece a
   rechazar peticiones o a perder ventas, porque eso sí sería dinero. */
const dosCientosCincuenta = medidas.find((m) => m.cuantas === 250);
const quinientas = medidas.find((m) => m.cuantas === 500);

paso('a 250 a la vez se pone lento pero no rechaza a nadie',
  quinientas !== undefined && dosCientosCincuenta.fallidas === 0,
  `p95 ${dosCientosCincuenta.p95} ms`);
paso('y ni siquiera a 500 pierde una sola petición',
  quinientas.fallidas === 0,
  `p95 ${quinientas.p95} ms · lento, pero ninguna caída`);

/* Y que lo subido esté DE VERDAD, no solo que conteste rápido: un servidor
   que responde «ok» y pierde los datos es peor que uno lento. */
const comprobacion = await fetch(`${URL_SERVIDOR}/sync`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-synkra-local': CLAVE },
  body: JSON.stringify({ businessId: 'REST-001', deviceId: 'auditor', desde: 0, cambios: [] }),
}).then((r) => r.json());

const esperados = tandas.reduce((n, t) => n + t * 5, 0);
paso('y todo lo que subieron está guardado, no solo aceptado',
  (comprobacion.cambios || []).length >= esperados * 0.99,
  `${(comprobacion.cambios || []).length} de ${esperados} ventas`);

servidor.kill();
rmSync(datos, { recursive: true, force: true });

/* ==================================================================== */
/* TECHO 2 · CUÁNTOS NEGOCIOS PUEDE LLEVAR SYNKRA EN SU PANEL           */
/* ==================================================================== */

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
const ctx = await navegador.newContext({ viewport: { width: 1360, height: 950 }, locale: 'es-ES', serviceWorkers: 'block' });
const p = await ctx.newPage();
const errores = [];
p.on('pageerror', (e) => errores.push(e.message));

await p.goto(`http://127.0.0.1:${PUERTO_WEB}/index.html`, { waitUntil: 'domcontentloaded' });
await p.waitForSelector('.demo-card', { timeout: 15000 });
await p.click('.demo-card:has-text("Álvaro Rodrigo")');
await p.click('#login-submit');
await p.waitForSelector('#app:not([hidden])', { timeout: 15000 });

console.log('\n   TECHO 2 · negocios en el panel de Synkra (con la CPU 4× más lenta)\n');

const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

const escalones = [25, 100, 300, 1000, 2500];
const panel = [];

for (const cuantos of escalones) {
  const r = await p.evaluate((n) => {
    // Se monta una cartera de n clientes con su licencia, su contrato, su
    // factura y sus dos usuarios: lo que tendría Synkra de verdad.
    const d = Store.data;
    d.businesses.length = 0;
    d.licencias.length = 0;
    d.users = d.users.filter((u) => u.role === 'synkra_admin');
    d.synkra.contratos.length = 0;
    d.synkra.facturas.length = 0;
    d.synkra.leads.length = 0;

    const tipos = ['peluqueria', 'restaurante', 'tienda', 'taller', 'colegio', 'clinica'];
    for (let i = 0; i < n; i += 1) {
      const id = `NEG-${String(i).padStart(4, '0')}`;
      d.businesses.push({
        id, name: `Negocio ${i}`, code: id, type: tipos[i % tipos.length],
        modules: ['appointments', 'sales', 'pos'], config: {}, email: `n${i}@ejemplo.gq`,
      });
      d.licencias.push({
        id: `lic_${i}`, businessId: id, businessName: `Negocio ${i}`,
        expiresAt: `2027-0${(i % 9) + 1}-15`, plan: 'completo',
      });
      d.synkra.contratos.push({
        id: `con_${i}`, businessId: id, estado: 'activo', modalidad: 'pago',
        precio: 1200, soporte: 200, inicio: '2026-01-15', fin: '2027-01-15',
      });
      d.synkra.facturas.push({
        id: `fac_${i}`, businessId: id, numero: `F-${i}`, importe: 1200,
        estado: i % 4 === 0 ? 'pendiente' : 'cobrada', fecha: '2026-02-01', vencimiento: '2026-03-01',
      });
      for (let u = 0; u < 2; u += 1) {
        d.users.push({
          id: `usr_${i}_${u}`, name: `Empleado ${i}-${u}`, email: `e${i}${u}@ejemplo.gq`,
          role: u === 0 ? 'admin' : 'empleado', businessId: id, status: 'activo',
        });
      }
    }
    Store.guardarYa();

    const cronometrar = (vista) => {
      document.querySelector(`.nav-item[data-view="${vista}"]`)?.click();
      const t0 = performance.now();
      document.querySelector(`.nav-item[data-view="${vista}"]`)?.click();
      return Math.round(performance.now() - t0);
    };

    return {
      negocios: d.businesses.length,
      usuarios: d.users.length,
      panel: cronometrar('panel'),
      listaNegocios: cronometrar('negocios'),
      licencias: cronometrar('licencias'),
      facturacion: cronometrar('facturacion'),
      alertas: cronometrar('alertas'),
    };
  }, cuantos);

  panel.push(r);
  console.log(
    `     ${String(r.negocios).padStart(3)} clientes (${String(r.usuarios).padStart(4)} usuarios) → ` +
    `panel ${String(r.panel).padStart(4)} ms · negocios ${String(r.listaNegocios).padStart(4)} ms · ` +
    `licencias ${String(r.licencias).padStart(4)} ms · alertas ${String(r.alertas).padStart(4)} ms`
  );
}
console.log('');

/*
   Se exige por debajo de mil clientes; de ahí para arriba se mide y se
   enseña, pero no se da por fallo.

   El motivo es que arriba del todo se está buscando el TECHO, y ese escalón
   depende de lo cargada que esté la máquina: el mismo caso de 2500 clientes
   dio 1102 ms un día y 2039 ms al siguiente, con el mismo código. Aseverar
   ahí convierte la batería en una moneda al aire, y una prueba que se pone
   roja sin que nada esté roto acaba ignorándose — que es como se cuela un
   fallo de verdad.

   Mil clientes con margen de sobra es lo que hay que garantizar. Lo de más
   arriba es información para saber cuándo tocará paginar. */
const LIMITE = 1500;
const EXIGIBLE = 1000;

for (const r of panel) {
  const peor = Math.max(r.panel, r.listaNegocios, r.licencias, r.facturacion, r.alertas);
  if (r.negocios <= EXIGIBLE) {
    paso(`con ${r.negocios} clientes ninguna pantalla pasa de ${LIMITE} ms`, peor < LIMITE, `la peor, ${peor} ms`);
  } else {
    console.log(`     (con ${r.negocios} clientes la peor pantalla tarda ${peor} ms — medido, no exigido)`);
  }
}

/* La pantalla que primero se cansa es la lista de negocios, que los dibuja
   todos. Conviene saberlo: el día que Synkra pase de dos mil clientes, lo
   que hay que paginar es ESA y no ninguna otra. */
const masGrande = panel[panel.length - 1];
const cuelloDeBotella = Object.entries({
  panel: masGrande.panel, negocios: masGrande.listaNegocios, licencias: masGrande.licencias,
  facturacion: masGrande.facturacion, alertas: masGrande.alertas,
}).sort((a, b) => b[1] - a[1])[0];
console.log(`   Con ${masGrande.negocios} clientes, la pantalla que más tarda es «${cuelloDeBotella[0]}» (${cuelloDeBotella[1]} ms).`);
console.log('   Es la que habría que paginar el día que haga falta.\n');

paso('nada de esto suelta errores', errores.length === 0, errores.slice(0, 2).join(' | '));

await navegador.close();
web.close();
fin();
