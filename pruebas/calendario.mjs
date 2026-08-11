/* ==========================================================================
   Mi calendario: la agenda personal de quien lleva Synkra.

   Lo que se defiende, por orden:

   1. QUE SEA PERSONAL. Son tres personas en Synkra. Una libreta donde apuntas
      a quién tienes que llamar y qué le vas a cobrar no se comparte con los
      compañeros porque sí. Si esto se rompe, se rompe en silencio y nadie se
      entera hasta que alguien lee algo que no era suyo.

   2. Que un aviso suene cuando toca, y UNA sola vez. Un aviso repetido acaba
      con la gente ignorándolos todos, que es lo mismo que no tenerlos.

   3. Que lo que se pasó de hora no se pierda. La tablet pasa la noche
      apagada: al abrirla tiene que decir lo que se ha saltado. Un aviso tarde
      vale; uno que no llega, no.

   4. Que se pueda usar de verdad pulsando los botones, no solo desde código.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Álvaro Rodrigo');

/* ------------------------- 1. Está donde tiene que estar --------------- */

const enElMenu = await p.evaluate(() =>
  [...document.querySelectorAll('.nav-item[data-view]')].map((n) => n.dataset.view));
paso('el calendario sale en el menú de Synkra', enElMenu.includes('calendario'));
paso('y de los primeros, no enterrado detrás del «Más»',
  enElMenu.indexOf('calendario') <= 2, `posición ${enElMenu.indexOf('calendario') + 1}`);

const loVeUnEmpleado = await p.evaluate(() =>
  Views.registry.calendario.roles.includes('empleado') || Views.registry.calendario.roles.includes('admin'));
paso('un jefe o un empleado de un negocio NO lo ve', !loVeUnEmpleado,
  'tienen la agenda del negocio, que es otra cosa');

await ir(p, 'calendario');
paso('la pantalla abre sin quedarse en blanco',
  await p.evaluate(() => (document.querySelector('#view')?.textContent || '').includes('Mi calendario')));

/* --------------------------- 2. Apuntar algo --------------------------- */

const hoy = await p.evaluate(() => S.today());

await p.click('[data-action="agenda:nuevo"]');
await p.waitForSelector('.modal');
await p.fill('[name="titulo"]', 'Llamar a la clínica de Bata');
await p.selectOption('[name="tipo"]', 'llamada');
await p.fill('[name="hora"]', '10:30');
await p.selectOption('[name="avisar"]', '30');
await p.fill('[name="notas"]', 'Preguntar por la impresora de recibos');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const apuntado = await p.evaluate(() => Avisos.mios()[0] || null);
paso('lo apuntado se guarda', apuntado?.titulo === 'Llamar a la clínica de Bata', apuntado?.titulo);
paso('con su hora, su tipo y su aviso',
  apuntado?.hora === '10:30' && apuntado?.tipo === 'llamada' && apuntado?.avisar === 30,
  `${apuntado?.hora} · ${apuntado?.tipo} · ${apuntado?.avisar} min`);

const enPantalla = await p.evaluate(() => document.querySelector('#view')?.textContent || '');
paso('y aparece en el día de hoy', enPantalla.includes('Llamar a la clínica de Bata'));
paso('con la nota que se escribió', enPantalla.includes('impresora de recibos'));

/* «No me avises» llega del desplegable como texto, y `Number('no')` es NaN:
   sin traducirlo, el aviso se programaría a una hora inventada. */
const sinAviso = await p.evaluate((f) => {
  const a = Avisos.apuntar({ titulo: 'Sin aviso', fecha: f, hora: '11:00', avisar: null });
  return { avisar: a.avisar, cuando: Avisos.cuandoAvisar(a) };
}, hoy);
paso('un apunte sin aviso no programa nada', sinAviso.avisar === null && sinAviso.cuando === null);

/* ---------------------- 3. Es personal, de verdad ---------------------- */

const deQuien = await p.evaluate(() => ({
  mio: Avisos.mios().length,
  total: Store.synkra.apuntes.length,
  usuario: Store.user.id,
  todosMios: Store.synkra.apuntes.every((a) => a.userId === Store.user.id),
}));
paso('lo apuntado lleva el sello de quién lo apuntó', deQuien.todosMios);

// Se cuela un apunte de OTRO admin, como si hubiera llegado sincronizando.
await p.evaluate(() => {
  Store.synkra.apuntes.push({
    id: 'apu_de_otro', userId: 'otro-admin-cualquiera',
    titulo: 'Lo que Santiago tiene que hacer', fecha: S.today(), hora: '12:00',
    tipo: 'nota', notas: '', avisar: 0, hecho: false, avisadoEl: null,
  });
});

const trasElAjeno = await p.evaluate(() => ({
  mios: Avisos.mios().length,
  total: Store.synkra.apuntes.length,
  seCuela: Avisos.mios().some((a) => a.id === 'apu_de_otro'),
}));
paso('el apunte de otro admin NO aparece en el mío',
  !trasElAjeno.seCuela && trasElAjeno.total === trasElAjeno.mios + 1,
  `${trasElAjeno.mios} míos de ${trasElAjeno.total}`);

await ir(p, 'calendario');
const pantallaTrasAjeno = await p.evaluate(() => document.querySelector('#view')?.textContent || '');
paso('ni se dibuja en la pantalla', !pantallaTrasAjeno.includes('Lo que Santiago'));

/* ----------------------- 4. Cuándo suena el aviso ---------------------- */

const cuentas = await p.evaluate(() => {
  const base = { titulo: 'x', fecha: '2026-03-10', tipo: 'nota', notas: '', hecho: false, avisadoEl: null };
  const cuando = (a) => Avisos.cuandoAvisar(a)?.toISOString() || null;
  return {
    // 10:00 menos 30 minutos = 09:30.
    treintaAntes: cuando({ ...base, hora: '10:00', avisar: 30 }),
    aLaHora: cuando({ ...base, hora: '10:00', avisar: 0 }),
    // Sin hora es de todo el día: por la mañana, no a medianoche.
    todoElDia: cuando({ ...base, hora: '', avisar: 0 }),
    // Uno ya hecho no vuelve a sonar.
    hecho: cuando({ ...base, hora: '10:00', avisar: 0, hecho: true }),
  };
});
paso('avisa 30 minutos antes cuando se pide', /T09:30/.test(cuentas.treintaAntes || ''), cuentas.treintaAntes);
paso('y a la hora cuando se pide a la hora', /T10:00/.test(cuentas.aLaHora || ''), cuentas.aLaHora);
paso('lo de todo el día avisa por la mañana, no a medianoche',
  /T09:00/.test(cuentas.todoElDia || ''), cuentas.todoElDia);
paso('lo ya hecho no vuelve a avisar', cuentas.hecho === null);

/* ------------- 5. Lo que se pasó mientras estaba apagada --------------- */

const seLePaso = await p.evaluate(() => {
  const a = Avisos.apuntar({ titulo: 'Esto era de ayer', fecha: '2020-01-15', hora: '09:00', avisar: 0 });
  return { vencidos: Avisos.vencidos().map((x) => x.titulo), atrasados: Avisos.atrasados().map((x) => x.titulo) };
});
paso('lo que ya tocaba y no se avisó sale como pendiente',
  seLePaso.vencidos.includes('Esto era de ayer'), seLePaso.vencidos.join(', '));
paso('y se enseña aparte como «se te ha pasado»', seLePaso.atrasados.includes('Esto era de ayer'));

await ir(p, 'calendario');
paso('con su aviso en la pantalla',
  /se te ha pasado/i.test(await p.evaluate(() => document.querySelector('#view')?.textContent || '')));

/* Y un repaso no lo avisa dos veces.

   Se mira el efecto de verdad —que el apunte queda sellado como avisado y
   deja de estar «vencido»— en vez de espiar la función que lo enseña. Un
   espía puesto sobre `window.Avisos.soltar` no serviría: dentro del módulo la
   llamada usa su propia referencia, así que cambiarla desde fuera no la toca
   y la comprobación pasaría siempre, mirase lo que mirase. */
const repasos = await p.evaluate(async () => {
  const antes = Avisos.vencidos().length;
  Avisos.repasar();
  await new Promise((r) => setTimeout(r, 300));
  const trasUno = Avisos.vencidos().length;
  const sellado = Avisos.mios().find((a) => a.titulo === 'Esto era de ayer')?.avisadoEl || null;
  Avisos.repasar();
  await new Promise((r) => setTimeout(r, 300));
  return { antes, trasUno, trasDos: Avisos.vencidos().length, sellado };
});
paso('el repaso avisa de lo que estaba pendiente', repasos.antes > 0 && repasos.trasUno === 0,
  `${repasos.antes} → ${repasos.trasUno}`);
paso('y queda sellado, así que un segundo repaso no lo repite',
  Boolean(repasos.sellado) && repasos.trasDos === 0,
  'un aviso que se repite acaba con la gente ignorándolos todos');

/* -------------------- 6. Marcar hecho, editar y borrar ---------------- */

const idLlamada = await p.evaluate(() =>
  Avisos.mios().find((a) => a.titulo.includes('clínica'))?.id);

await p.evaluate((id) => Avisos.marcarHecho(id, true), idLlamada);
paso('marcar algo como hecho lo saca de lo pendiente de hoy',
  !(await p.evaluate(() => Avisos.deHoy().some((a) => a.titulo.includes('clínica')))));

// Mover un apunte de día tiene que estrenar su aviso: si no, uno que ya sonó
// el lunes no volvería a sonar al pasarlo al viernes.
const trasMover = await p.evaluate((id) => {
  Avisos.marcarHecho(id, false);
  const antes = Store.synkra.apuntes.find((a) => a.id === id);
  antes.avisados = ['2026-01-01'];
  Avisos.editar(id, { fecha: '2030-06-01' });
  const despues = Store.synkra.apuntes.find((a) => a.id === id);
  return { avisados: despues.avisados, fecha: despues.fecha };
}, idLlamada);
paso('cambiarlo de día estrena su aviso', trasMover.avisados.length === 0,
  'si no, un apunte movido nunca volvería a sonar');

await p.evaluate((id) => Avisos.borrar(id), idLlamada);
paso('borrar lo borra',
  !(await p.evaluate((id) => Store.synkra.apuntes.some((a) => a.id === id), idLlamada)));

/* ------------------------ 7. Moverse por los meses -------------------- */

const meses = await p.evaluate(() => {
  Views.ui.agenda = { anio: 2026, mes: 11, dia: null }; // diciembre
  const antes = { anio: Views.ui.agenda.anio, mes: Views.ui.agenda.mes };
  document.querySelector('[data-action="agenda:mes"][data-id="1"]')?.click();
  return { antes, despues: { anio: Views.ui.agenda.anio, mes: Views.ui.agenda.mes } };
});
paso('pasar de diciembre lleva a enero del año siguiente',
  meses.despues.anio === 2027 && meses.despues.mes === 0,
  `${meses.despues.mes + 1}/${meses.despues.anio}`);

/* ------------------------ 8. Lo que se repite -------------------------- */

/* Una agenda sin repeticiones es media agenda: «cobrar la licencia el día 1»
   es justo lo que no se quiere estar apuntando doce veces. */
const serie = await p.evaluate(() => {
  const a = Avisos.apuntar({
    titulo: 'Cobrar la licencia', fecha: '2026-01-01', hora: '09:00',
    tipo: 'pago', repite: 'mes', repiteHasta: '2026-06-30',
  });
  return { id: a.id, fechas: Avisos.fechasDe(a, '2026-01-01', '2026-12-31') };
});
paso('un apunte mensual cae todos los meses hasta su fin',
  serie.fechas.length === 6 && serie.fechas[0] === '2026-01-01' && serie.fechas[5] === '2026-06-01',
  serie.fechas.join(' '));

const guardados = await p.evaluate(() => Store.synkra.apuntes.length);
paso('y se guarda UNA vez, no seis', guardados > 0 && guardados < 6,
  `${guardados} apuntes guardados en total`);

const laborables = await p.evaluate(() =>
  Avisos.fechasDe(
    { fecha: '2026-08-10', repite: 'laborables', repiteHasta: '' }, '2026-08-10', '2026-08-16'));
paso('«de lunes a viernes» se salta el fin de semana',
  laborables.length === 5 && !laborables.includes('2026-08-15') && !laborables.includes('2026-08-16'),
  laborables.join(' '));

/* Marcar hecho un mes NO puede dar por hechos los demás. */
const porDias = await p.evaluate((id) => {
  Avisos.marcarHecho(`${id}@2026-01-01`, true);
  const enero = Avisos.mios({ desde: '2026-01-01', hasta: '2026-01-31' })[0];
  const febrero = Avisos.mios({ desde: '2026-02-01', hasta: '2026-02-28' })[0];
  return { enero: enero?.hecho, febrero: febrero?.hecho };
}, serie.id);
paso('dar por hecho un mes deja pendientes los demás',
  porDias.enero === true && porDias.febrero === false,
  `enero ${porDias.enero} · febrero ${porDias.febrero}`);

/* Y no se repite hasta el infinito si nadie pone fecha de fin. */
const sinFin = await p.evaluate(() =>
  Avisos.fechasDe({ fecha: '2020-01-01', repite: 'dia', repiteHasta: '' }, '2020-01-01', '2200-01-01').length);
paso('un «todos los días» sin fin no se dispara sin control', sinFin <= 400, `${sinFin} ocurrencias`);

/* ------------------- 9. Lo que vence solo, en el calendario ----------- */

// Los datos de ejemplo no traen licencias emitidas, así que se pone una: lo
// que se prueba es que una fecha ya guardada en el sistema aparezca en el
// calendario, no que la demo venga con licencias.
const vencen = await p.evaluate(() => {
  Store.data.licencias.push({
    id: 'lic_prueba', businessId: Store.data.businesses[0]?.id,
    businessName: 'Colegio de prueba', expiresAt: '2026-09-15',
  });
  const lista = Avisos.vencimientos({ desde: '2026-09-01', hasta: '2026-09-30' });
  const licencia = lista.find((v) => /licencia/i.test(v.titulo));
  return {
    cuantos: lista.length,
    licencia: licencia?.titulo || null,
    marcado: licencia?.esVencimiento,
    // Van ordenados por fecha, no por tipo: es lo que hace falta para
    // contestar «¿qué me viene primero?».
    ordenados: lista.every((v, i) => i === 0 || lista[i - 1].fecha <= v.fecha),
  };
});
paso('una licencia que caduca sale en el calendario',
  Boolean(vencen.licencia), vencen.licencia || `${vencen.cuantos} vencimientos, ninguno de licencia`);
paso('y va marcada como vencimiento, no como apunte tuyo', vencen.marcado === true,
  'no se puede editar ni borrar desde aquí');
paso('los vencimientos salen ordenados por fecha', vencen.ordenados);

/* ---------------- 10. Llevárselo al calendario del móvil -------------- */

const ics = await p.evaluate(() => Avisos.comoIcal({ desde: '2020-01-01' }));
paso('el archivo del calendario tiene la forma que espera un teléfono',
  ics.startsWith('BEGIN:VCALENDAR') && ics.trimEnd().endsWith('END:VCALENDAR'));
paso('lleva la regla de repetición en vez de cien copias',
  ics.includes('RRULE:FREQ=MONTHLY'), (ics.match(/RRULE:[^\r\n]+/) || [])[0]);
paso('y el aviso, que es lo que hará sonar el teléfono', ics.includes('BEGIN:VALARM'));
paso('las líneas acaban en CRLF, como pide el formato', ics.includes('\r\n'));

/* Un título con coma parte el campo si no se escapa: el teléfono se comería
   media frase o rechazaría el archivo entero. */
const escapado = await p.evaluate(() => {
  Avisos.apuntar({ titulo: 'Llamar a Ana, y a Luis; urgente', fecha: '2026-05-05' });
  return Avisos.comoIcal({ desde: '2026-01-01' });
});
paso('un título con comas y puntos y coma va escapado',
  escapado.includes('Ana\\, y a Luis\\;'),
  (escapado.match(/SUMMARY:[^\r\n]*Ana[^\r\n]*/) || [])[0]);

const largo = await p.evaluate(() => {
  Avisos.apuntar({ titulo: 'X'.repeat(200), fecha: '2026-05-06' });
  return Avisos.comoIcal({ desde: '2026-01-01' })
    .split('\r\n').every((l) => l.length <= 75);
});
paso('ninguna línea pasa de 75 caracteres', largo,
  'una nota larga sin plegar rompe el archivo y el móvil lo rechaza entero');

/* ------------------- 11. Está en el panel, al entrar ------------------ */

/* Se parte de limpio: a estas alturas la prueba ha dejado una docena de
   apuntes viejos, y el panel enseña solo los seis primeros — con los
   atrasados delante, que es lo correcto. Comprobar un título concreto sin
   vaciar antes sería comprobar el orden de la lista, no que el panel
   funcione. */
await p.evaluate(() => {
  Store.synkra.apuntes.length = 0;
  Avisos.apuntar({ titulo: 'Cosa de hoy', fecha: S.today(), hora: '23:00' });
});
await ir(p, 'panel');
const panel = await p.evaluate(() => document.querySelector('#view')?.textContent || '');
paso('lo de hoy sale en el panel sin ir a buscarlo', panel.includes('Cosa de hoy'),
  'una agenda que hay que acordarse de mirar acaba sin mirarse');

/* Y si no hay nada, no se deja un hueco vacío que diga «nada»: eso es ruido
   en la pantalla que más se mira. */
const panelVacio = await p.evaluate(async () => {
  Store.synkra.apuntes.length = 0;
  Store.data.licencias.length = 0;
  document.querySelector('.nav-item[data-view="calendario"]').click();
  await new Promise((r) => setTimeout(r, 200));
  document.querySelector('.nav-item[data-view="panel"]').click();
  await new Promise((r) => setTimeout(r, 200));
  return document.querySelector('#view')?.textContent || '';
});
paso('y sin nada apuntado no se deja un hueco vacío en el panel',
  !/Lo tuyo de hoy/.test(panelVacio));

sinErrores('el calendario no suelta ningún error');

await cerrar();
fin();
