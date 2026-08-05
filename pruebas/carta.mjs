/* ==========================================================================
   La carta digital: el cliente la ve al escanear un código en la mesa.

   No la sirve SynkraOS. Se descarga como un archivo suelto y autocontenido
   —sin tipografías de terceros, sin CDN, sin nada que dependa de que un
   servidor ajeno siga vivo dentro de un año— y el negocio lo sube donde
   quiera. El QR se genera después, cuando ya se sabe la dirección.

   Lo que se defiende:
     · Que la carta salga con los platos, sus precios y sus alérgenos.
     · Que sea de verdad un archivo suelto: nada de recursos externos.
     · Que la leyenda de alérgenos solo enseñe los que de verdad aparecen.
     · Que hace falta una dirección válida antes de generar el cartel.
     · Que la dirección se recuerde, y quede en las dos copias del negocio.
     · Que el cartel lleve un QR de verdad, no un texto que se le parece.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* --------------------------------------- 1. La carta en sí, autocontenida */

const carta = await p.evaluate(() => Reports.cartaDigitalHtml());

paso('lleva los platos de la carta con su precio', /Croquetas caseras/.test(carta) && /€/.test(carta));
paso('y los alérgenos de los que los tienen', /🌾|🥛|🥚/.test(carta));
paso('agrupados por categoría', /<h2>/.test(carta));

const externo = /<link[^>]+href="https?:|<script[^>]+src="https?:|fonts\.googleapis|cdn\./i.test(carta);
paso('no depende de ningún recurso externo: es un archivo suelto de verdad', !externo);
paso('y explica el porqué de los símbolos, según la norma europea', /1169\/2011/.test(carta));

/* ------------------------------- 2. La leyenda no inventa alérgenos de más */

const leyenda = await p.evaluate(() => {
  const b = Store.bucket();
  // Un negocio con un solo plato y un solo alérgeno: la leyenda no debería
  // mencionar los otros trece.
  const antes = b.productos.slice();
  b.productos = [{ id: 'prd_test_carta', nombre: 'Tostada con mantequilla', categoria: 'Desayunos', precio: 2.5, showInPos: true, alergenos: ['gluten'] }];
  const html = Reports.cartaDigitalHtml();
  b.productos = antes;
  return html;
});
paso('la leyenda solo enseña los alérgenos que de verdad aparecen',
  /Gluten/.test(leyenda) && !/Crustáceos/.test(leyenda) && !/Moluscos/.test(leyenda));

/* ---------------------------------------- 3. Hace falta una dirección real */

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'carta');

await p.click('[data-action="carta:guardar-y-qr"]');
await p.waitForTimeout(300);
const sinUrl = await p.evaluate(() => Store.business.config.cartaUrl || null);
paso('sin escribir nada, no se guarda ninguna dirección', sinUrl === null);

await p.fill('#f_carta_url', 'no-es-una-url');
await p.click('[data-action="carta:guardar-y-qr"]');
await p.waitForTimeout(300);
const urlInvalida = await p.evaluate(() => Store.business.config.cartaUrl || null);
paso('una dirección sin https:// tampoco se acepta', urlInvalida === null);

/* --------------------------- 4. Con una dirección válida, guarda y genera QR */

await p.fill('#f_carta_url', 'https://mi-restaurante.netlify.app');
const cartel = await p.evaluate(() => {
  const abiertas = [];
  const original = window.open;
  window.open = () => {
    const doc = { escrito: '', write(t) { this.escrito += t; }, close() {} };
    abiertas.push(doc);
    return { document: doc, print() {}, close() {} };
  };
  // El clic real pasa por el manejador de delegación de eventos.
  document.querySelector('[data-action="carta:guardar-y-qr"]').click();
  window.open = original;
  return abiertas[0]?.escrito || '';
});

await p.waitForTimeout(300);
const guardada = await p.evaluate(() => ({
  enSesion: Store.business.config.cartaUrl,
  enAlmacen: Store.data.businesses.find((b) => b.id === Store.business.id).config.cartaUrl,
}));
paso('con una dirección válida, se guarda en las dos copias del negocio',
  guardada.enSesion === 'https://mi-restaurante.netlify.app' && guardada.enAlmacen === guardada.enSesion);

paso('y se abre el cartel con la dirección y el nombre del negocio',
  /mi-restaurante\.netlify\.app/.test(cartel) && /Restaurante La Cocina/.test(cartel));
paso('con un QR de verdad, no un texto que se le parece', /<svg/.test(cartel));

/* ------------------------------------ 5. La dirección guardada se recuerda */

await ir(p, 'inicio');
// «Ver todo» es una preferencia que se recuerda: pulsarla a ciegas la
// segunda vez la habría vuelto a contraer en vez de expandirla. Solo se
// pulsa si «carta» no está ya alcanzable.
if (!(await p.$('.nav-item[data-view="carta"]'))) {
  await p.click('[data-action="ui:menu-todo"]').catch(() => {});
}
await ir(p, 'carta');
const valorMostrado = await p.$eval('#f_carta_url', (e) => e.value);
paso('al volver a la pantalla, la dirección sigue puesta', valorMostrado === 'https://mi-restaurante.netlify.app');

sinErrores();
await cerrar();
fin();
