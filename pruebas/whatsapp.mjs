/* ==========================================================================
   Avisos por WhatsApp: recordar un recibo, avisar de un pedido, confirmar
   una cita.

   Guinea Ecuatorial se mueve por WhatsApp mucho más que por email o por
   llamada — hay poca cobertura de datos fuera de wifi, pero WhatsApp
   funciona con casi nada. El teléfono del tutor, del cliente de delivery o
   del paciente ya se guardaba en la ficha y no servía para nada más que
   enseñarlo en la lista. Estas pruebas defienden:

     · `S.waLink` construye la URL de verdad y rechaza teléfonos a medias.
     · El botón solo aparece cuando hay teléfono guardado; si no, ni se
       ofrece un enlace roto.
     · El mensaje que se abre lleva los datos correctos (nombre, importe,
       fecha), no un texto genérico.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

/* -------------------------------------------------- 1. El helper en seco -- */

const p0 = await abrir('Carlos Ruiz');
const helper = await p0.evaluate(() => ({
  bienFormado: S.waLink('+240 555 100 111', 'hola'),
  corto: S.waLink('12345', 'hola'),
  vacio: S.waLink('', 'hola'),
  quitaSignos: S.waLink('+34 600 111 222', 'x'),
}));
paso('un teléfono completo genera un enlace a wa.me', helper.bienFormado.startsWith('https://wa.me/240555100111'));
paso('el mensaje va escrito en la URL', helper.bienFormado.includes(encodeURIComponent('hola')));
paso('un teléfono a medias no genera enlace', helper.corto === '');
paso('sin teléfono no genera enlace', helper.vacio === '');
paso('espacios y el signo + se quitan, solo quedan dígitos', helper.quitaSignos === 'https://wa.me/34600111222?text=x');
await cerrar();

/* --------------------------------------------- 2. Recordar un recibo (colegio) */

const p1 = await abrir('Esperanza Nsue');
await p1.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p1, 'recibos');
await p1.click('[data-action="recibos:emitir"]');
await p1.waitForTimeout(300);
await p1.click('.modal button[type="submit"]').catch(() => {}); // confirma si sale diálogo
await p1.waitForTimeout(400);

const capturaRecibo = await p1.evaluate(() => {
  const abiertas = [];
  const original = window.open;
  window.open = (url) => { abiertas.push(url); return null; };
  const boton = document.querySelector('[data-action="recibos:whatsapp"]');
  const habia = Boolean(boton);
  if (boton) boton.click();
  window.open = original;
  return { habia, url: abiertas[0] || '' };
});
paso('un recibo pendiente con teléfono ofrece el botón de WhatsApp', capturaRecibo.habia);
paso('al pulsarlo se abre wa.me con el teléfono del tutor', /^https:\/\/wa\.me\/240555100/.test(capturaRecibo.url));
paso('el mensaje menciona el colegio', capturaRecibo.url.includes(encodeURIComponent('Santa Isabel')));

/* Un recibo de un mes anterior sin cobrar debe salir en el aviso de inicio;
   uno del mes recién emitido, no — acaba de salir, no está atrasado. */
await p1.evaluate(() => {
  const alumno = Store.bucket().alumnos.find((a) => a.tutorTelefono);
  Store.bucket().recibos.push({
    id: 'rec_atrasado_prueba', alumnoId: alumno.id, mes: '2026-06',
    importe: 38, estado: 'pendiente', createdAt: new Date().toISOString(),
  });
});
await ir(p1, 'inicio');
await p1.waitForTimeout(300);
const avisoInicio = await p1.evaluate(() => {
  const boton = document.querySelector('[data-action="recibos:whatsapp"][data-id="rec_atrasado_prueba"]');
  return Boolean(boton);
});
paso('un recibo atrasado de un mes anterior aparece en «Por avisar hoy»', avisoInicio);
await cerrar();

/* ------------------------------------------------ 3. Avisar de un pedido -- */

const p2 = await abrir('Carlos Ruiz');
await p2.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p2, 'delivery');
await p2.click('[data-action="delivery:new"]');
await p2.waitForSelector('.modal');
await p2.fill('#f_cliente', 'Wa Prueba');
await p2.fill('#f_telefono', '+240 555 999 000');
await p2.fill('#f_direccion', 'Calle Prueba 9');
const primerProducto = await p2.evaluate(() => Store.bucket().productos.find((x) => x.stock > 0).id);
await p2.fill(`#f_p_${primerProducto}`, '1');
await p2.click('.modal button[type="submit"]');
await p2.waitForTimeout(400);

const capturaPedido = await p2.evaluate(() => {
  const abiertas = [];
  const original = window.open;
  window.open = (url) => { abiertas.push(url); return null; };
  const boton = [...document.querySelectorAll('[data-action="delivery:whatsapp"]')].pop();
  const habia = Boolean(boton);
  if (boton) boton.click();
  window.open = original;
  return { habia, url: abiertas[0] || '' };
});
paso('un pedido con teléfono ofrece el botón de WhatsApp', capturaPedido.habia);
paso('el enlace lleva el teléfono del pedido', capturaPedido.url.startsWith('https://wa.me/240555999000'));
paso('el mensaje de un pedido pendiente dice que se ha recibido', capturaPedido.url.includes(encodeURIComponent('hemos recibido')));
await cerrar();

/* ------------------------------------------------ 4. Confirmar una cita -- */

const p3 = await abrir('Dra. Pilar Mba');
await p3.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p3, 'agenda');
const hoy = await p3.evaluate(() => S.today());
await p3.click('[data-action="agenda:new"]');
await p3.waitForSelector('.modal');
await p3.fill('#f_cliente', 'Paciente Prueba');
await p3.fill('#f_telefono', '+240 555 888 000');
await p3.fill('#f_fecha', hoy);
await p3.fill('#f_hora', '10:00');
await p3.fill('#f_servicio', 'Revisión');
await p3.click('.modal button[type="submit"]');
await p3.waitForTimeout(400);

const capturaCita = await p3.evaluate(() => {
  const abiertas = [];
  const original = window.open;
  window.open = (url) => { abiertas.push(url); return null; };
  const boton = [...document.querySelectorAll('[data-action="agenda:whatsapp"]')].pop();
  const habia = Boolean(boton);
  if (boton) boton.click();
  window.open = original;
  return { habia, url: abiertas[0] || '' };
});
paso('una cita con teléfono ofrece el botón de confirmar por WhatsApp', capturaCita.habia);
paso('el enlace lleva el teléfono de la cita', capturaCita.url.startsWith('https://wa.me/240555888000'));
paso('el mensaje confirma fecha y hora', capturaCita.url.includes(encodeURIComponent('10:00')));

/* Sin teléfono, ni se ofrece el botón: mejor nada que un enlace roto. */
await p3.click('[data-action="agenda:new"]');
await p3.waitForSelector('.modal');
await p3.fill('#f_cliente', 'Paciente Sin Teléfono');
await p3.fill('#f_fecha', hoy);
await p3.fill('#f_hora', '11:00');
await p3.fill('#f_servicio', 'Revisión');
await p3.click('.modal button[type="submit"]');
await p3.waitForTimeout(400);
const filaSinTelefono = await p3.evaluate(() => {
  const filas = [...document.querySelectorAll('.row')];
  const fila = filas.find((f) => f.textContent.includes('Paciente Sin Teléfono'));
  return fila ? Boolean(fila.querySelector('[data-action="agenda:whatsapp"]')) : null;
});
paso('sin teléfono en la cita, el botón de WhatsApp no aparece', filaSinTelefono === false);

/* Una cita de mañana sin confirmar debe salir en el aviso de inicio. */
const manana = await p3.evaluate(() => {
  const d = S.parseDate(S.today());
  d.setDate(d.getDate() + 1);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
});
await p3.click('[data-action="agenda:new"]');
await p3.waitForSelector('.modal');
await p3.fill('#f_cliente', 'Paciente Mañana');
await p3.fill('#f_telefono', '+240 555 777 000');
await p3.fill('#f_fecha', manana);
await p3.fill('#f_hora', '09:00');
await p3.fill('#f_servicio', 'Revisión');
await p3.click('.modal button[type="submit"]');
await p3.waitForTimeout(400);

await ir(p3, 'inicio');
await p3.waitForTimeout(300);
const avisoCitaManana = await p3.evaluate(() =>
  [...document.querySelectorAll('.row')].some((f) => f.textContent.includes('Paciente Mañana') && f.querySelector('[data-action="agenda:whatsapp"]'))
);
paso('una cita de mañana sin confirmar aparece en «Por avisar hoy»', avisoCitaManana);

await cerrar();

sinErrores();
fin();
