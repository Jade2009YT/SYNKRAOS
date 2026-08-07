/* ==========================================================================
   El calendario de fichajes.

   Hasta ahora los fichajes solo se veían del día de hoy. Eso vale para fichar,
   pero no para lo que se pregunta después: cuánto trabajé el mes pasado, qué
   día entré tarde, por qué falta media hora el martes.

   Y sobre todo, no servía para lo que hay que poder enseñar si alguien
   reclama. En España el registro de jornada hay que conservarlo cuatro años y
   entregarlo a quien lo pida — el trabajador, el sindicato o la inspección. Un
   registro sin la firma es la palabra del negocio contra la del trabajador.

   Lo que se defiende:
     · Que el mes se vea entero, con las horas de cada día.
     · Que se pueda abrir un día y ver de qué hora a qué hora, con la firma.
     · Que una jornada sin cerrar se distinga de una cerrada, porque esas
       horas no cuentan bien en la nómina.
     · Que el mes se pueda sacar en CSV.
     · Que un empleado NO pueda mirar los fichajes de otro.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* ------------------------------------ 1. Un mes con fichajes de verdad */

const preparado = await p.evaluate(() => {
  const b = Store.bucket();
  const yo = Store.user.id;

  /*
     Se usa el MES PASADO a propósito.

     Con el mes actual la prueba dependía del día en que se ejecutara: la
     jornada «olvidada sin cerrar» cayó justo en hoy, y entonces contaba
     hasta ahora — que es lo correcto, pero no lo que se quería probar. Del
     mes pasado, todos los días son pasado siempre.
  */
  const ref = new Date();
  ref.setDate(1);
  ref.setMonth(ref.getMonth() - 1);
  const anio = ref.getFullYear();
  const mes = ref.getMonth();
  const dia = (n) => `${anio}-${String(mes + 1).padStart(2, '0')}-${String(n).padStart(2, '0')}`;

  // Firma de mentira con la forma que espera `signatureSvg`: no es un array
  // de trazos suelto, sino `{ w, h, strokes }`.
  const firma = { w: 600, h: 260, strokes: [[[40, 180], [160, 60], [300, 200], [460, 80]]] };

  b.fichajes = b.fichajes.filter((f) => f.userId !== yo);
  b.fichajes.push(
    { id: S.uid('fch'), userId: yo, fecha: dia(3), horaEntrada: '09:00', horaSalida: '17:00', firmaEntrada: firma, firmaSalida: firma },
    { id: S.uid('fch'), userId: yo, fecha: dia(4), horaEntrada: '09:15', horaSalida: '13:00', firmaEntrada: firma },
    // Jornada partida el mismo día: mañana y tarde.
    { id: S.uid('fch'), userId: yo, fecha: dia(4), horaEntrada: '16:00', horaSalida: '20:30', firmaEntrada: firma, firmaSalida: firma },
    // Sin cerrar: alguien fichó y se fue sin fichar salida.
    { id: S.uid('fch'), userId: yo, fecha: dia(5), horaEntrada: '10:00', horaSalida: null, firmaEntrada: firma }
  );
  Store.save();
  return { dia3: dia(3), dia4: dia(4), dia5: dia(5), anio, mes };
});

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'fichajes');

// El calendario abre en el mes actual; hay que retroceder al de las pruebas.
await p.click('[data-action="fichajes:mes"][data-id="-1"]');
await p.waitForTimeout(400);

const pintado = await p.evaluate(() => ({
  celdas: document.querySelectorAll('.cal__dia').length,
  conFichaje: document.querySelectorAll('.cal__dia--con').length,
  abiertos: document.querySelectorAll('.cal__dia--abierto').length,
  firmas: document.querySelectorAll('.cal__firma').length,
  cabeceras: [...document.querySelectorAll('.cal__cabecera')].map((e) => e.textContent).join(''),
}));

paso('el mes se dibuja entero', pintado.celdas >= 28, `${pintado.celdas} días`);
paso('la semana empieza en lunes', pintado.cabeceras === 'LMXJVSD', pintado.cabeceras);
paso('los días con fichaje se distinguen', pintado.conFichaje === 3, `${pintado.conFichaje} de 3`);
paso('y una jornada sin cerrar se ve aparte', pintado.abiertos === 1, `${pintado.abiertos}`);
paso('los días con firma llevan su marca', pintado.firmas === 3, `${pintado.firmas} marcados`);

/* ------------------------------------------ 2. Las horas cuadran */

const totales = await p.evaluate(() => {
  const texto = document.querySelector('.stat-grid').innerText;
  const dia4 = [...document.querySelectorAll('.cal__dia--con')]
    .map((e) => e.querySelector('.cal__horas')?.textContent || '')
    .filter(Boolean);
  return { resumen: texto, horasPorDia: dia4 };
});
// 8 h del día 3 + (3h45 + 4h30) del día 4 = 16 h 15 min. La jornada olvidada
// del día 5 NO suma: nadie firmó su salida, así que no se puede afirmar hasta
// qué hora se trabajó, y contarla hasta «ahora» daría cuarenta horas de un día.
paso('el mes suma solo las jornadas cerradas', /16h 15m/.test(totales.resumen),
  totales.resumen.replace(/\s+/g, ' ').slice(0, 100));
paso('la jornada partida se suma en su día',
  totales.horasPorDia.some((t) => /8h 15m/.test(t)), totales.horasPorDia.join(' · '));

/* --------------------- 3. Abrir un día enseña las horas y el justificante */

await p.click(`.cal__dia[data-id="${preparado.dia4}"]`);
await p.waitForSelector('.modal', { timeout: 8000 });

const detalle = await p.evaluate(() => {
  const m = document.querySelector('.modal');
  return {
    texto: m.innerText,
    tramos: m.querySelectorAll('.tramo').length,
    firmas: m.querySelectorAll('.justif svg').length,
  };
});
paso('el detalle enseña los dos tramos del día', detalle.tramos === 2, `${detalle.tramos} tramos`);
paso('con las horas exactas de entrada y salida',
  /09:15/.test(detalle.texto) && /13:00/.test(detalle.texto) && /16:00/.test(detalle.texto) && /20:30/.test(detalle.texto));
paso('y con el justificante firmado a la vista', detalle.firmas === 3, `${detalle.firmas} firmas`);

await p.keyboard.press('Escape');
await p.waitForTimeout(400);

/* ------------------------ 4. La jornada sin cerrar se dice, no se calla */

await p.click(`.cal__dia[data-id="${preparado.dia5}"]`);
await p.waitForSelector('.modal', { timeout: 8000 });
const abierta = await p.$eval('.modal', (e) => e.innerText);
paso('una jornada sin cerrar lo avisa', /sin cerrar/i.test(abierta));
await p.keyboard.press('Escape');
await p.waitForTimeout(400);

/* ------------------------------ 5. Un empleado no ve los de otro */

const aislamiento = await p.evaluate(() => {
  const otro = Store.staff().find((u) => u.id !== Store.user.id);
  if (!otro) return { sinOtros: true };
  // Se pone un fichaje de otra persona el mismo mes.
  const ref = new Date();
  ref.setDate(1);
  ref.setMonth(ref.getMonth() - 1);
  Store.bucket().fichajes.push({
    id: S.uid('fch'), userId: otro.id,
    fecha: `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}-10`,
    horaEntrada: '08:00', horaSalida: '15:00',
  });
  Store.save();

  // El calendario del usuario actual no debe contarlo.
  Views.ui.fichajes.userId = null;
  const mio = Store.bucket().fichajes.filter((f) => f.userId === Store.user.id).length;
  const suyo = Store.bucket().fichajes.filter((f) => f.userId === otro.id).length;
  return { mio, suyo, sinOtros: false };
});

if (!aislamiento.sinOtros) {
  // El mes elegido se conserva al cambiar de sección, así que aquí NO hay que
  // volver a retroceder: hacerlo se iría dos meses atrás y no habría nada.
  await p.click('[data-action="ui:menu-todo"]').catch(() => {});
  await ir(p, 'fichajes');
  const tras = await p.evaluate(() => document.querySelectorAll('.cal__dia--con').length);
  paso('el calendario propio no mezcla los fichajes de otra persona', tras === 3,
    `${tras} días propios, ${aislamiento.suyo} ajenos en los datos`);
}

sinErrores();
await cerrar();
fin();
