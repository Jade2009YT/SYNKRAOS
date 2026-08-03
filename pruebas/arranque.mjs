/* ==========================================================================
   La red de seguridad: que todo el mundo entre y todas las pantallas pinten.

   Es la prueba más tonta y la que más veces salva. No comprueba ninguna regla
   de negocio: entra con cada cuenta de demostración, recorre todas las
   secciones de su menú y exige que ninguna se quede en blanco ni suelte un
   error de JavaScript.

   Sirve porque el fallo caro de esta aplicación no suele ser una cuenta mal
   hecha: es que una vista deja de abrirse para un perfil concreto y nadie se
   entera hasta que un cliente llama. Un `Store.algo` renombrado, un módulo que
   no está activo en ese negocio, un dato que llega vacío de la sincronización.
   ========================================================================== */

import { abrir, cerrar, paso, fin, errores } from './ayuda.mjs';

const p = await abrir();

const cuentas = await p.$$eval('.demo-card', (tarjetas) =>
  tarjetas.map((t) => t.textContent.replace(/\s+/g, ' ').trim())
);
paso('salen todas las cuentas de demostración', cuentas.length >= 10, `${cuentas.length} tarjetas`);

let vistasVisitadas = 0;
let vistasVacias = [];

for (const cuenta of cuentas) {
  // El nombre de la persona, sin el icono ni el rol.
  const nombre = cuenta.replace(/^[^\p{L}]+/u, '').split('  ')[0].trim();

  // Se cierra la sesión de la cuenta anterior, no el almacén: los datos de
  // demostración tienen que sobrevivir de una cuenta a la siguiente.
  await p.goto(`${p.baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
  await p.evaluate(() => localStorage.removeItem('synkraos_session'));
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.demo-card', { state: 'visible', timeout: 15000 });

  const antes = errores.length;
  await p.click(`.demo-card:has-text("${nombre}")`);
  await p.click('#login-submit');

  const entra = await p.waitForSelector('#app:not([hidden])', { timeout: 15000 }).then(() => true).catch(() => false);
  paso(`entra ${nombre}`, entra);
  if (!entra) continue;
  await p.waitForTimeout(400);

  // «Ver todo» descubre las secciones avanzadas, que si no se quedan sin
  // visitar — y son justo las que menos se abren a mano, o sea donde más
  // tiempo puede pasar un fallo sin que nadie lo note.
  await p.click('[data-action="ui:menu-todo"]').catch(() => {});
  await p.waitForTimeout(250);

  const vistas = await p.$$eval('.nav-item[data-view]', (n) => n.map((x) => x.dataset.view));

  for (const vista of vistas) {
    await p.click(`.nav-item[data-view="${vista}"]`).catch(() => {});
    await p.waitForTimeout(180);
    vistasVisitadas += 1;

    // Una vista que pinta menos de esto está rota, no vacía: incluso las
    // pantallas sin datos llevan su cabecera y su mensaje de «no hay nada».
    const contenido = await p.evaluate(() => (document.querySelector('#view')?.textContent || '').trim().length);
    if (contenido < 40) vistasVacias.push(`${nombre}/${vista}`);
  }

  paso(`  · ${vistas.length} secciones sin errores`, errores.length === antes,
    errores.slice(antes, antes + 2).join(' | '));
}

paso('ninguna pantalla se queda en blanco', vistasVacias.length === 0, vistasVacias.slice(0, 5).join(', '));
paso(`recorrido completo`, vistasVisitadas > 60, `${vistasVisitadas} pantallas visitadas`);

await cerrar();
fin();
