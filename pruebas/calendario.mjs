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
await p.evaluate((id) => Avisos.editar(id, { avisadoEl: '2020-01-01T00:00:00Z', hecho: false }), idLlamada);
const trasMover = await p.evaluate((id) => {
  Avisos.editar(id, { fecha: '2030-06-01' });
  return Avisos.mios().find((a) => a.id === id);
}, idLlamada);
paso('cambiarlo de día estrena su aviso', trasMover.avisadoEl === null,
  'si no, un apunte movido nunca volvería a sonar');

await p.evaluate((id) => Avisos.borrar(id), idLlamada);
paso('borrar lo borra', !(await p.evaluate((id) => Avisos.mios().some((a) => a.id === id), idLlamada)));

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

sinErrores('el calendario no suelta ningún error');

await cerrar();
fin();
