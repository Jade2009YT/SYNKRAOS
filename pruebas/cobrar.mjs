/* ==========================================================================
   Que no se quede dinero sin cobrar, y que el cliente vuelva.

   El mismo patrón que `citas.mjs`, en los otros dos sitios donde la
   aplicación sabía a quién avisar pero solo dejaba hacerlo de uno en uno:

   - EL COLEGIO. 30 recibos atrasados de 40 € son 1.200 € parados que nadie
     reclama a mano.
   - EL TALLER. Un coche al que se le acaba la ITV va a ir a algún taller; la
     única pregunta es si al tuyo.

   Y las dos trampas que hay que evitar, que son propias de cada caso:

   1. NO RECLAMAR EL MES EN CURSO. Reclamarle a una familia el recibo de este
      mes el día 2 es quedar de agobiado con quien está en plazo.
   2. NO AVISAR DOS VECES DE LO MISMO, pero SÍ volver a avisar al mes
      siguiente (o a la ITV del año que viene). Con un simple «ya avisado» se
      dejaría de avisar para siempre, que es el fallo silencioso.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

/* ============================ EL COLEGIO ================================ */

let p = await abrir('Esperanza Nsue');

const mesActual = await p.evaluate(() => S.today().slice(0, 7));
const mesPasado = await p.evaluate(() => {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 7);
});

/* Se preparan tres recibos: uno atrasado, uno de este mes y uno ya cobrado. */
await p.evaluate(({ pasado, actual }) => {
  const alumnos = Store.bucket().alumnos;
  const conTelefono = alumnos.filter((a) => a.tutorTelefono).slice(0, 3);
  Store.bucket().recibos.length = 0;
  Store.bucket().recibos.push(
    { id: 'rec_atrasado', alumnoId: conTelefono[0].id, mes: pasado, importe: 40, estado: 'pendiente' },
    { id: 'rec_esteMes', alumnoId: conTelefono[1].id, mes: actual, importe: 40, estado: 'pendiente' },
    { id: 'rec_cobrado', alumnoId: conTelefono[2].id, mes: pasado, importe: 40, estado: 'cobrado' }
  );
  Store.guardarYa();
}, { pasado: mesPasado, actual: mesActual });

const porReclamar = await p.evaluate(() => Cobrar.recibosPorReclamar().map((r) => r.id));
paso('sale el recibo atrasado', porReclamar.includes('rec_atrasado'), porReclamar.join(', '));
paso('NO se reclama el del mes en curso', !porReclamar.includes('rec_esteMes'),
  'esa familia todavía está en plazo; reclamarle es quedar de agobiado');
paso('ni el que ya está cobrado', !porReclamar.includes('rec_cobrado'));

const parado = await p.evaluate(() => Cobrar.dineroParado());
paso('se dice cuánto dinero hay parado', parado === 40, `${parado} €`);

const textoRecibo = await p.evaluate(() =>
  Cobrar.mensajeRecibo(Store.bucket().recibos.find((r) => r.id === 'rec_atrasado')));
paso('el mensaje dice de qué mes es y cuánto', /\d+/.test(textoRecibo) && textoRecibo.includes('40'),
  textoRecibo.slice(0, 110));
paso('y deja salida por si ya lo pagó', /ya lo ha pagado|disculpe/i.test(textoRecibo),
  'un recibo puede estar pagado en mano y no apuntado: acusar sin más quema a la familia');

/* La regla que no se puede romper. */
await p.evaluate(() => { window.open = () => null; Cobrar.reclamarRecibo('rec_atrasado'); });
const trasReclamar = await p.evaluate(() => Cobrar.recibosPorReclamar().map((r) => r.id));
paso('reclamado una vez, no vuelve a salir', !trasReclamar.includes('rec_atrasado'), trasReclamar.join(', '));

/* Pero el mes siguiente SÍ tiene que volver a salir. */
const otroMes = await p.evaluate(({ pasado }) => {
  const r = Store.bucket().recibos.find((x) => x.id === 'rec_atrasado');
  // El mismo alumno, otro mes: es un recibo distinto y hay que reclamarlo.
  Store.bucket().recibos.push({
    id: 'rec_otroMes', alumnoId: r.alumnoId, mes: '2020-01', importe: 40,
    estado: 'pendiente', reclamadoEl: pasado,
  });
  Store.guardarYa();
  return Cobrar.recibosPorReclamar().map((x) => x.id);
}, { pasado: mesPasado });
paso('un mes distinto del mismo alumno sí se reclama', otroMes.includes('rec_otroMes'),
  'con un «ya avisado» a secas se le dejaría de reclamar para siempre');

await ir(p, 'recibos');
const pantallaRecibos = await p.evaluate(() => document.querySelector('#view')?.textContent || '');
paso('el botón de reclamar sale con el número', /Reclamar atrasados \(\d+\)/.test(pantallaRecibos),
  (pantallaRecibos.match(/Reclamar atrasados \(\d+\)/) || [])[0]);
paso('y se dice cuánto hay sin cobrar', /sin cobrar de meses anteriores/.test(pantallaRecibos));

sinErrores('el colegio no suelta errores');
await cerrar();

/* ============================== EL TALLER =============================== */

p = await abrir('Miguel Torres');

const avisos = await p.evaluate(() => {
  const v = Store.bucket().vehiculos;
  const clientes = Store.bucket().clientes;
  // Se le pone teléfono al titular: sin él no hay por dónde avisar.
  for (const c of clientes) if (!c.telefono) c.telefono = '+240222100200';

  const hoy = new Date();
  const enDias = (n) => {
    const d = new Date(hoy);
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  v[0].proximaItv = enDias(5);      // dentro de poco → avisar
  v[1].proximaItv = enDias(-10);    // ya vencida → avisar con más motivo
  v[2].proximaItv = enDias(200);    // lejísimos → no molestar
  for (const x of v) x.proximaRevision = enDias(300);
  Store.guardarYa();

  return Cobrar.revisionesPorAvisar().map((a) => ({ m: a.vehiculo.matricula, dias: a.dias }));
});
paso('salen los que tienen la ITV cerca o pasada', avisos.length === 2, JSON.stringify(avisos));
paso('no se molesta a quien la tiene lejos', !avisos.some((a) => a.dias > 15));
paso('y los vencidos van primero, que son los urgentes', avisos[0].dias < 0, `${avisos[0].dias} días`);

const textoItv = await p.evaluate(() => Cobrar.mensajeRevision(Cobrar.revisionesPorAvisar()[0]));
paso('el mensaje lleva la matrícula', /[0-9]{4}/.test(textoItv), textoItv.slice(0, 110));
paso('y ofrece hueco, que es de lo que se trata', /hueco|cita/i.test(textoItv));

const matricula = await p.evaluate(() => Cobrar.revisionesPorAvisar()[0].vehiculo.matricula);
await p.evaluate((m) => { window.open = () => null; Cobrar.avisarRevision(m, 'proximaItv'); }, matricula);
const trasAvisar = await p.evaluate(() => Cobrar.revisionesPorAvisar().length);
paso('avisado uno, queda el otro', trasAvisar === 1, `${trasAvisar} pendientes`);

/* Cuando se le ponga la ITV del año que viene, tiene que volver a salir. */
const proximoAnio = await p.evaluate((m) => {
  const v = Store.bucket().vehiculos.find((x) => x.matricula === m);
  const d = new Date();
  d.setDate(d.getDate() + 10);
  v.proximaItv = d.toISOString().slice(0, 10); // fecha nueva
  Store.guardarYa();
  return Cobrar.revisionesPorAvisar().some((a) => a.vehiculo.matricula === m);
}, matricula);
paso('con una ITV nueva vuelve a avisarse', proximoAnio,
  'si no, a ese coche no se le avisaría nunca más');

await ir(p, 'vehiculos');
const pantallaTaller = await p.evaluate(() => document.querySelector('#view')?.textContent || '');
paso('el botón de avisar sale con el número', /Avisar de ITV y revisiones \(\d+\)/.test(pantallaTaller),
  (pantallaTaller.match(/Avisar de ITV y revisiones \(\d+\)/) || [])[0]);

sinErrores('el taller no suelta errores');
await cerrar();
fin();
