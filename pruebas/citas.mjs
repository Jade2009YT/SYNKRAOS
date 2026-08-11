/* ==========================================================================
   Que no se pierdan citas.

   Es la parte de la aplicación que más dinero mueve, así que es la que más
   hay que sujetar. Sin recordatorio falla entre el 20 % y el 30 % de la
   gente; recordar el día antes corta esa cifra por la mitad. En una
   peluquería de 200 citas al mes con 25 € de ticket, eso son unos 250 € que
   dejan de perderse.

   Lo que se defiende:

   1. QUE NO SE AVISE DOS VECES. Un negocio que manda el mismo WhatsApp dos
      veces acaba bloqueado por sus propios clientes, y entonces ya no llega
      ninguno. Es el fallo que arruina la función entera.

   2. Que se marque la CITA avisada, no «avisado» a secas: un cliente que
      viene todas las semanas tiene que recibir el suyo cada vez.

   3. Que no se moleste a quien no toca: cancelados, sin teléfono, o de otro
      día.

   4. Que quien ha faltado varias veces se avise ANTES de darle hora, que es
      cuando sirve de algo.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('María García'); // peluquería, módulo de citas

const manana = await p.evaluate(() => Citas.maniana());

/* ------------------------- 1. A quién hay que avisar ------------------- */

await p.evaluate((f) => {
  const nuevas = [
    { cliente: 'Ana Torres', telefono: '+240222111222', fecha: f, hora: '10:00', estado: 'pendiente' },
    { cliente: 'Luis Vega', telefono: '+240222333444', fecha: f, hora: '11:30', estado: 'confirmada' },
    // Estos tres NO deben salir.
    { cliente: 'Sin teléfono', telefono: '', fecha: f, hora: '12:00', estado: 'pendiente' },
    { cliente: 'La que canceló', telefono: '+240222555666', fecha: f, hora: '13:00', estado: 'cancelada' },
    { cliente: 'El de otro día', telefono: '+240222777888', fecha: '2030-01-01', hora: '10:00', estado: 'pendiente' },
  ];
  for (const c of nuevas) {
    const cita = { id: S.uid('agd'), ...c, createdAt: new Date().toISOString() };
    Store.bucket().citas.push(cita);
    Store.touch('citas', cita);
  }
  Store.guardarYa();
}, manana);

const aviso = await p.evaluate(() => Citas.paraRecordar().map((c) => c.cliente));
paso('salen los de mañana con teléfono', aviso.includes('Ana Torres') && aviso.includes('Luis Vega'), aviso.join(', '));
paso('no se molesta a quien no tiene teléfono', !aviso.includes('Sin teléfono'));
paso('ni a quien ya canceló', !aviso.includes('La que canceló'),
  'mandarle un recordatorio a quien anuló es quedar mal');
paso('ni a los de otro día', !aviso.includes('El de otro día'));
paso('y salen ordenados por hora, que es como se llama', aviso[0] === 'Ana Torres', aviso.join(' → '));

/* --------------- 2. LO IMPORTANTE: no se avisa dos veces --------------- */

const idAna = await p.evaluate(() =>
  Store.bucket().citas.find((c) => c.cliente === 'Ana Torres').id);

await p.evaluate((id) => {
  // `recordar` abre WhatsApp; en la prueba se tapa `window.open` para que no
  // intente abrir nada y quede solo el efecto que importa: el marcado.
  window.open = () => null;
  Citas.recordar(id);
}, idAna);

const trasAvisar = await p.evaluate(() => Citas.paraRecordar().map((c) => c.cliente));
paso('a quien ya se avisó no vuelve a salir', !trasAvisar.includes('Ana Torres'), trasAvisar.join(', '));
paso('pero los demás siguen pendientes', trasAvisar.includes('Luis Vega'));

/* Se marca la CITA, no la persona: quien viene cada semana tiene que recibir
   el suyo todas las semanas. */
const otraSemana = await p.evaluate((id) => {
  const cita = Store.bucket().citas.find((c) => c.id === id);
  const proxima = { ...cita, id: S.uid('agd'), fecha: '2030-06-15', recordadoEl: cita.recordadoEl };
  Store.bucket().citas.push(proxima);
  Store.guardarYa();
  return Citas.paraRecordar('2030-06-15').map((c) => c.cliente);
}, idAna);
paso('un cliente que repite recibe el suyo cada vez', otraSemana.includes('Ana Torres'),
  'con un simple «ya avisado» se le dejaría de avisar para siempre');

/* ---------------- 3. El mensaje dice lo que tiene que decir ------------ */

const texto = await p.evaluate((id) => Citas.mensaje(Store.bucket().citas.find((c) => c.id === id)), idAna);
paso('el mensaje lleva el nombre del cliente', texto.includes('Ana Torres'), texto.slice(0, 80));
const negocio = await p.evaluate(() => Store.business.name);
paso('y el del negocio, para que se sepa quién escribe',
  texto.includes(negocio), negocio);
paso('y la hora exacta de la cita', texto.includes('10:00'), texto.slice(0, 120));
paso('y le dice cómo avisar si no puede venir', /av[íi]senos|av[íi]same/i.test(texto));

/* --------------------- 4. Quién no vino, y para qué ------------------- */

await p.evaluate(() => {
  for (let i = 0; i < 2; i += 1) {
    const c = {
      id: S.uid('agd'), cliente: 'Pedro Faltón', telefono: '+240222999000',
      fecha: '2026-01-0' + (i + 1), hora: '10:00', estado: 'no_vino', createdAt: new Date().toISOString(),
    };
    Store.bucket().citas.push(c);
  }
  Store.guardarYa();
});

const historial = await p.evaluate(() => Citas.historial('Pedro Faltón', '+240222999000'));
paso('se cuentan las faltas de una persona', historial.faltas === 2, JSON.stringify(historial));

const avisoPlanton = await p.evaluate(() => Citas.avisoDePlantón('Pedro Faltón', '+240222999000'));
paso('y al darle hora otra vez, se avisa', Boolean(avisoPlanton), avisoPlanton);

/* Con una sola falta NO se avisa: a cualquiera se le pasa una cita, y saltar
   a la primera convierte el aviso en ruido que se ignora. */
const unaSola = await p.evaluate(() => {
  const c = { id: S.uid('agd'), cliente: 'Despistado Puntual', telefono: '+240222121212',
    fecha: '2026-02-01', hora: '10:00', estado: 'no_vino' };
  Store.bucket().citas.push(c);
  return Citas.avisoDePlantón('Despistado Puntual', '+240222121212');
});
paso('con una sola falta no se avisa de nada', unaSola === null,
  'saltar a la primera convierte el aviso en ruido');

/* Se reconoce a la misma persona por el teléfono aunque cambie el nombre. */
const porTelefono = await p.evaluate(() => Citas.avisoDePlantón('Pedro F.', '+240222999000'));
paso('se le reconoce por el teléfono aunque el nombre cambie', Boolean(porTelefono),
  'la misma persona se apunta hoy como «Ana» y mañana como «Ana Belén»');

/* ----------------------- 5. La lista de espera ------------------------ */

await p.evaluate(() => {
  Citas.apuntarEnEspera({ cliente: 'Quien sea', telefono: '+240222343434', detalle: 'Corte', desde: '2026-01-01' });
  Citas.apuntarEnEspera({ cliente: 'Solo en julio', desde: '2026-07-01', hasta: '2026-07-31' });
});
const encajan = await p.evaluate(() => Citas.encajanEn('2026-03-10').map((e) => e.cliente));
paso('la lista de espera respeta las fechas de cada uno',
  encajan.includes('Quien sea') && !encajan.includes('Solo en julio'), encajan.join(', '));

/* ------------------------- 6. Se ve en la pantalla -------------------- */

await ir(p, 'agenda');
const pantalla = await p.evaluate(() => document.querySelector('#view')?.textContent || '');
paso('el botón de recordar sale con el número', /Recordar a los de mañana \(\d+\)/.test(pantalla),
  (pantalla.match(/Recordar a los de mañana \(\d+\)/) || [])[0]);
paso('y se explica por qué importa', /20 %|30 %/.test(pantalla));
paso('la lista de espera es alcanzable', /Lista de espera/.test(pantalla));

/* La lista abre filtrada por «Hoy» y la cita avisada es de mañana, así que
   hay que cambiar el filtro para verla — igual que haría quien la busca. */
await p.click('[data-action="filter:agenda"][data-value="week"], [data-filter="agenda"][data-value="week"]');
await p.waitForTimeout(300);
const marcado = await p.evaluate(() => document.querySelector('#view')?.textContent.includes('Avisado'));
paso('a quien ya se avisó se le ve marcado en la lista', marcado,
  'sin esa marca, quien atiende no sabe por dónde iba');

sinErrores('nada de esto suelta errores');

await cerrar();
fin();
