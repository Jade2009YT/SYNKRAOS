/* ==========================================================================
   Que la aplicación quepa en la pantalla de un móvil.

   POR QUÉ EXISTE ESTA PRUEBA

   Esto se construyó para tablets, que es donde se usa: el colegio pasa lista
   en una, la clínica cobra en otra. En una tablet sobra ancho, así que nada
   avisaba de que media aplicación no cabía en un teléfono — y en un teléfono
   se mira, y se cobra cuando la tablet está ocupada.

   Y no cabía de la peor manera posible. La zona de contenido lleva
   `overflow-x: hidden`, así que lo que se salía no se veía Y NO SE PODÍA
   ALCANZAR: no había barra que arrastrar ni nada que sugiriera que faltaba
   algo. El botón de «Nuevo» de cada pantalla, y los de editar y borrar de cada
   fila, estaban ahí, dibujados, fuera del cristal.

   Eso es justo lo que no puede detectar una persona mirando: se ve una
   pantalla limpia. Por eso está automatizado.

   QUÉ SE COMPRUEBA

   1. Que ninguna vista, de ningún tipo de negocio, se salga de ancho.
   2. Que lo mismo valga para las ventanas de formulario.
   3. Que las tablas anchas —que sí pueden ser más anchas que la pantalla—
      se puedan arrastrar de lado en vez de quedar cortadas.
   4. Que los botones de abajo se puedan tocar con el dedo.
   5. Que los campos midan 16 px, que es lo que evita que Safari haga zoom.

   Se prueba a 390 px (un iPhone normal) y a 320 px (el suelo: un iPhone SE de
   los primeros). Si cabe en 320, cabe en todo.
   ========================================================================== */

import { abrir, cerrar, paso, sinErrores, fin } from './ayuda.mjs';

/* Un dueño de cada tipo de negocio, porque cada uno enseña pantallas
   distintas, más el panel de Synkra, que es el que más columnas tiene. */
const CUENTAS = [
  'Carlos Ruiz',      // restaurante: TPV, mesas, cocina
  'Esperanza Nsue',   // colegio: alumnos, notas, recibos
  'Dra. Pilar Mba',   // clínica: agenda
  'Miguel Torres',    // taller: vehículos, órdenes
  'Pedro Sánchez',    // tienda: reparto
  'Álvaro Rodrigo',   // Synkra: licencias, facturación, parque de aparatos
];

const ANCHOS = [390, 320];

/**
 * Lo que se sale de la pantalla y no hay forma de alcanzar.
 *
 * Se ignora a propósito lo que vive dentro de algo que se puede arrastrar de
 * lado (una tabla de notas con veinte asignaturas, por ejemplo): ahí ser más
 * ancho que la pantalla no es un fallo, es lo esperado. Lo que se persigue es
 * lo que queda tapado por un `overflow: hidden` y no se puede recuperar.
 */
const SE_SALE = () => {
  const vista = document.querySelector('#view');
  if (!vista) return [];
  const limite = window.innerWidth;
  const malos = [];

  for (const n of document.querySelectorAll('#view *, .modal, .modal *')) {
    const r = n.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    if (r.right <= limite + 1 && r.left >= -1) continue;

    /* La subida se PARA en `#view` y en el fondo de las ventanas, y no sigue
       hasta `body`. Es la diferencia entre que esta prueba sirva y que no:
       `#view` lleva `overflow-x: hidden`, que es precisamente lo que esconde
       el problema, así que tomarlo por «se puede arrastrar» daba por bueno
       absolutamente todo. Con la primera versión de esta prueba volví a meter
       el fallo a mano y seguía en verde. */
    let padre = n.parentElement;
    let arrastrable = false;
    while (padre && padre !== vista && !padre.classList.contains('modal-overlay')) {
      if (getComputedStyle(padre).overflowX !== 'visible') { arrastrable = true; break; }
      padre = padre.parentElement;
    }
    if (arrastrable) continue;

    const clases = typeof n.className === 'string' ? n.className.trim().replace(/\s+/g, '.') : '';
    malos.push(`${n.tagName.toLowerCase()}${clases ? '.' + clases : ''} (${Math.round(r.left)}..${Math.round(r.right)} de ${Math.round(limite)})`);
  }
  return malos;
};

for (const ancho of ANCHOS) {
  for (const quien of CUENTAS) {
    const p = await abrir(quien, { viewport: { width: ancho, height: 844 } });

    const vistas = await p.evaluate(() =>
      [...document.querySelectorAll('.nav-item[data-view]')].map((n) => n.dataset.view));

    const rotas = [];
    const rotasModal = [];

    for (const vista of vistas) {
      // Se pulsa el botón del menú lateral aunque en el móvil esté escondido:
      // lo que se prueba aquí es cómo se dibuja cada pantalla, no cómo se
      // llega a ella. A eso se llega por el «Más» de abajo, y de eso se
      // encarga la comprobación de los botones de abajo.
      await p.evaluate((v) => document.querySelector(`.nav-item[data-view="${v}"]`)?.click(), vista);
      await p.waitForTimeout(250);

      const malos = await p.evaluate(SE_SALE);
      if (malos.length) rotas.push(`${vista}: ${malos.slice(0, 2).join(', ')}`);

      // Y la ventana de dar de alta algo, que es un formulario de dos columnas
      // y era lo primero que se salía.
      const abridor = await p.$('#view [data-action$=":nuevo"], #view [data-action$=":new"]');
      if (!abridor) continue;
      try {
        await abridor.click({ timeout: 2500 });
        await p.waitForTimeout(350);
        if (await p.$('.modal')) {
          const malosModal = await p.evaluate(SE_SALE);
          if (malosModal.length) rotasModal.push(`${vista}: ${malosModal.slice(0, 2).join(', ')}`);
          await p.keyboard.press('Escape');
          await p.waitForTimeout(200);
        }
      } catch (_) {
        /* no todos los botones abren una ventana */
      }
    }

    paso(`${quien} · ${ancho}px · ninguna pantalla se sale`, rotas.length === 0, rotas.slice(0, 3).join(' | '));
    paso(`${quien} · ${ancho}px · ninguna ventana se sale`, rotasModal.length === 0, rotasModal.slice(0, 3).join(' | '));

    await cerrar();
  }
}

/* ------------------- Los botones de abajo, con el dedo ------------------- */

const p = await abrir('Álvaro Rodrigo', { viewport: { width: 320, height: 700 } });

const abajo = await p.evaluate(() => {
  const barra = document.querySelector('#bottom-nav');
  const botones = [...barra.querySelectorAll('button')];
  return {
    visible: getComputedStyle(barra).display !== 'none',
    cuantos: botones.length,
    // 44 px es lo que Apple da por mínimo tocable; por debajo se falla el dedo.
    menor: Math.min(...botones.map((b) => b.getBoundingClientRect().width)),
    alto: Math.min(...botones.map((b) => b.getBoundingClientRect().height)),
    seSale: barra.scrollWidth > barra.clientWidth + 1,
    hayMas: botones.some((b) => /m[áa]s/i.test(b.textContent)),
  };
});

paso('en el móvil sale la barra de abajo', abajo.visible);
paso('los botones de abajo se pueden tocar', abajo.menor >= 44 && abajo.alto >= 44,
  `${Math.round(abajo.menor)}×${Math.round(abajo.alto)} px`);
paso('la barra de abajo no se sale', !abajo.seSale);

// Con trece secciones —el panel de Synkra— caben cinco abajo. Sin el «Más» las
// otras ocho quedarían inalcanzables desde un teléfono.
paso('y hay un «Más» para las secciones que no caben', abajo.hayMas,
  `${abajo.cuantos} botones abajo`);

await p.evaluate(() => document.querySelector('[data-action="nav:more"]')?.click());
await p.waitForTimeout(400);
const sabana = await p.evaluate(() => {
  const items = [...document.querySelectorAll('.sheet__item')];
  return { cuantos: items.length, cabe: items.every((i) => i.getBoundingClientRect().right <= window.innerWidth + 1) };
});
paso('el «Más» abre el resto de secciones', sabana.cuantos > 0, `${sabana.cuantos} secciones`);
paso('y ninguna se sale', sabana.cabe);

await p.keyboard.press('Escape');

/* --------------- Los campos, y el zoom de Safari al tocarlos ------------- */

// Safari en iPhone amplía TODA la página al tocar un campo cuyo texto mide
// menos de 16 px, y al salir no la devuelve a su sitio. Se queda uno dentro de
// una aplicación ampliada que ya no cabe. La regla está puesta bajo
// `@media (pointer: coarse)`, así que aquí hay que pedir un contexto táctil
// para verla: en un ratón no se aplica y la comprobación no diría nada.
await cerrar();

const t = await abrir('Carlos Ruiz', { viewport: { width: 390, height: 844 } });
const medida = await t.evaluate(() => {
  // Se pregunta directamente a la hoja de estilo, no al elemento: el navegador
  // de las pruebas no simula un dedo, así que la regla no está activa aquí.
  for (const hoja of document.styleSheets) {
    let reglas;
    try { reglas = hoja.cssRules; } catch (_) { continue; }
    for (const r of reglas) {
      if (r.media && r.conditionText.includes('coarse')) {
        for (const dentro of r.cssRules) {
          if (/input/.test(dentro.selectorText || '')) return dentro.style.fontSize;
        }
      }
    }
  }
  return null;
});
paso('con el dedo, los campos miden 16 px', medida === '16px',
  medida ? `miden ${medida}` : 'no hay regla para pantallas táctiles: Safari hará zoom al tocar un campo');

await cerrar();
sinErrores('recorrer la app en móvil no suelta ningún error');
fin();
