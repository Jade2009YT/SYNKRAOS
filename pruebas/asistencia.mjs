/* ==========================================================================
   Asistencia: el flujo diario del colegio, que es el cliente número uno.

   Tres cosas que aquí no pueden fallar:

   1. Que una tablet que se actualiza no pierda las listas ya pasadas. El
      modelo cambió de «un registro por alumno y día» a «una hoja por día», y
      esa conversión ocurre sola al arrancar. Si se come una marca, se come el
      historial de faltas de un niño.
   2. Que pasar lista entera no llene el registro de sincronización. Una clase
      de treinta alumnos tiene que ser una anotación, no treinta.
   3. Que dos maestros pasando lista el mismo día no se pisen. En un colegio
      eso pasa todas las semanas, y perder la mitad de la lista no se nota
      hasta que alguien reclama una falta.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir();

/* ------------- 1. Datos de la versión anterior: se migran al entrar ------ */
// Se siembra a mano el modelo viejo y se comprueba que al arrancar la
// aplicación lo convierte sin perder nada. Es exactamente lo que le va a
// pasar a la tablet del colegio el día que se actualice.

const antes = await p.evaluate(async () => {
  const d = Store.data;
  const negocio = d.businesses.find((b) => b.modules.includes('attendance'));
  const bucket = d.businessData[negocio.id];
  const alumnos = bucket.alumnos.slice(0, 4);

  bucket.asistencias = [
    { id: 'asi_v1', alumnoId: alumnos[0].id, fecha: '2026-05-04', estado: 'presente', at: '2026-05-04T08:00:00.000Z', by: 'u1' },
    { id: 'asi_v2', alumnoId: alumnos[1].id, fecha: '2026-05-04', estado: 'falta', at: '2026-05-04T08:05:00.000Z', by: 'u1' },
    { id: 'asi_v3', alumnoId: alumnos[2].id, fecha: '2026-05-04', estado: 'justificada', at: '2026-05-04T09:00:00.000Z', by: 'u2' },
    { id: 'asi_v4', alumnoId: alumnos[0].id, fecha: '2026-05-05', estado: 'falta', at: '2026-05-05T08:00:00.000Z', by: 'u1' },
    { id: 'asi_v5', alumnoId: alumnos[3].id, fecha: '2026-05-05', estado: 'retraso', at: '2026-05-05T08:10:00.000Z', by: 'u1' },
  ];
  Store.guardarYa();
  await Store.vaciarPendiente();
  return { negocioId: negocio.id, alumnos: alumnos.map((a) => ({ id: a.id, nombre: a.nombre })) };
});

await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(900);

const migrado = await p.evaluate((ctx) => {
  const bucket = Store.data.businessData[ctx.negocioId];
  return {
    registros: bucket.asistencias.length,
    hojas: bucket.asistencias.map((h) => ({ id: h.id, fecha: h.fecha, estados: h.estados, by: h.by, tieneUpdatedAt: !!h.updatedAt })),
    delAlumno0: Store.asistenciaDeAlumno(bucket, ctx.alumnos[0].id),
    resumen0: Store.asistenciaResumen(bucket).get(ctx.alumnos[0].id),
    estado4mayo: Store.asistenciaDelDia(bucket, '2026-05-04'),
    version: Store.data.schemaVersion,
  };
}, antes);

paso('cinco registros viejos se vuelven dos hojas', migrado.registros === 2, `${migrado.registros} hojas`);
paso('el identificador de la hoja sale de la fecha',
  migrado.hojas.every((h) => h.id === `asi_${h.fecha}`), migrado.hojas.map((h) => h.id).join(', '));
paso('el estado se guarda en una letra', JSON.stringify(migrado.hojas[0].estados).includes('"P"'));
paso('la hoja queda a nombre del último que anotó', migrado.hojas[0].by === 'u2', String(migrado.hojas[0].by));
// Sin `updatedAt` la sincronización trataría la hoja como antiquísima y la
// pisaría con cualquier cosa que llegara de otra tablet.
paso('la hoja migrada lleva updatedAt', migrado.hojas.every((h) => h.tieneUpdatedAt));
paso('no se pierde ninguna marca', migrado.hojas.reduce((n, h) => n + Object.keys(h.estados).length, 0) === 5);
paso('se leen los nombres largos, no las letras',
  migrado.delAlumno0.every((x) => ['presente', 'falta', 'retraso', 'justificada'].includes(x.estado)));
paso('el alumno con dos días conserva los dos', migrado.delAlumno0.length === 2);
paso('el recuento cuadra',
  migrado.resumen0?.presente === 1 && migrado.resumen0?.falta === 1 && migrado.resumen0?.dias === 2,
  JSON.stringify(migrado.resumen0));
paso('un día devuelve a sus tres alumnos', migrado.estado4mayo.length === 3, `${migrado.estado4mayo.length}`);
paso('la versión del esquema sube a 3', migrado.version === 3, String(migrado.version));

/* -------------- 2. Pasar lista de verdad, desde la pantalla -------------- */

await p.goto(`${p.baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(600);
await p.click('.demo-card[data-email="direccion@colegiosantaisabel.gq"]');
await p.click('#login-submit');
await p.waitForSelector('#app:not([hidden])', { timeout: 15000 });
await p.waitForTimeout(500);
await ir(p, 'asistencia');
await p.waitForTimeout(400);

const filas = await p.$$('.roll__row');
paso('la pantalla lista a los alumnos de la clase', filas.length > 0, `${filas.length} filas`);

await (await p.$$('.roll__row'))[0].$('.mark[data-estado="falta"]').then((b) => b.click());
await p.waitForTimeout(400);
await (await p.$$('.roll__row'))[1].$('.mark[data-estado="presente"]').then((b) => b.click());
await p.waitForTimeout(400);

let hoy = await p.evaluate(() => {
  const hoja = Store.hojaAsistencia(Store.bucket(), S.today());
  return { estados: hoja ? hoja.estados : null };
});
paso('marcar crea una sola hoja para hoy', hoy.estados && Object.keys(hoy.estados).length === 2, JSON.stringify(hoy.estados));

const marcado = await p.$eval('.roll__row .mark.is-on', (e) => e.dataset.estado);
paso('el botón marcado se ve marcado', marcado === 'falta', marcado);

// Corregir: el que tenía falta llegó tarde.
await (await p.$$('.roll__row'))[0].$('.mark[data-estado="retraso"]').then((b) => b.click());
await p.waitForTimeout(450);
hoy = await p.evaluate(() => {
  const hoja = Store.hojaAsistencia(Store.bucket(), S.today());
  return { claves: Object.keys(hoja.estados).length, valores: Object.values(hoja.estados) };
});
paso('corregir no duplica: siguen siendo dos alumnos', hoy.claves === 2, `${hoy.claves}`);
paso('la falta se convirtió en retraso', hoy.valores.includes('R'), hoy.valores.join(''));

const pendientesAntes = await p.evaluate(() => Store.pendingChanges().length);
await p.click('[data-action="asistencia:todos"]');
await p.waitForTimeout(400);
await p.click('.modal [data-action="modal:confirm"], .modal .btn--primary');
await p.waitForTimeout(700);

const tras = await p.evaluate(() => {
  const hoja = Store.hojaAsistencia(Store.bucket(), S.today());
  const todas = Store.bucket().asistencias;
  return {
    marcados: Object.keys(hoja.estados).length,
    pendientes: Store.pendingChanges().length,
    hojas: todas.length,
    dias: new Set(todas.map((h) => h.fecha)).size,
  };
});
paso('«todos presentes» marca a toda la clase', tras.marcados >= filas.length, `${tras.marcados} marcados`);
paso('sigue habiendo una hoja por día, no una por alumno', tras.hojas === tras.dias, `${tras.hojas} hojas / ${tras.dias} días`);
// Con una anotación por alumno, un mes de clase deja el registro de
// sincronización tan grande que la copia diaria deja de caber.
paso('pasar lista entera no llena el registro de cambios', tras.pendientes - pendientesAntes <= 1,
  `${tras.pendientes - pendientesAntes} anotaciones para ${tras.marcados} marcas`);

/* ---------------------- 3. Lo que se enseña en pantalla ----------------- */

await ir(p, 'alumnos');
const textoAlumnos = await p.$eval('.view', (e) => e.innerText);
paso('la lista de alumnos sigue diciendo las faltas', /falta/i.test(textoAlumnos));

await p.click('.row [data-action="alumnos:ficha"]');
await p.waitForTimeout(600);
const ficha = await p.$eval('.modal', (e) => e.innerText);
paso('la ficha del alumno muestra días registrados', /d[íi]as registrados/i.test(ficha));
paso('la ficha no enseña letras en vez de estados', !/\bP\b\s*$/m.test(ficha));
await p.keyboard.press('Escape');
await p.waitForTimeout(400);

await ir(p, 'inicio');
const inicio = await p.$eval('.view', (e) => e.innerText);
paso('el inicio avisa si falta pasar lista', /sin pasar lista/i.test(inicio));

/* ------------- 4. Dos maestros el mismo día: la fusión ------------------ */

const fusion = await p.evaluate(() => {
  const b = Store.bucket();
  const alumnos = b.alumnos;

  // Lo que hay en esta tablet: la lista de un maestro.
  b.asistencias = [{
    id: 'asi_2026-03-02', fecha: '2026-03-02',
    estados: { [alumnos[0].id]: 'P', [alumnos[1].id]: 'F' },
    at: '2026-03-02T08:00:00.000Z', updatedAt: '2026-03-02T08:00:00.000Z', by: 'maestro-1',
  }];

  // Lo que llega del servidor: otro maestro, mismo día, más reciente, y que
  // además corrige a uno de los alumnos del primero.
  Store.absorberAsistencia(b, {
    id: 'asi_2026-03-02', fecha: '2026-03-02',
    estados: { [alumnos[2].id]: 'R', [alumnos[1].id]: 'J' },
    at: '2026-03-02T09:00:00.000Z', updatedAt: '2026-03-02T09:00:00.000Z', by: 'maestro-2',
  });

  const hoja = Store.hojaAsistencia(b, '2026-03-02');
  const resultado = {
    hojas: b.asistencias.length,
    alumno0: hoja.estados[alumnos[0].id],
    alumno1: hoja.estados[alumnos[1].id],
    alumno2: hoja.estados[alumnos[2].id],
  };

  // Y ahora un registro del modelo viejo, de una tablet sin actualizar.
  Store.absorberAsistencia(b, {
    id: 'asi_zzz', alumnoId: alumnos[3].id, fecha: '2026-03-02', estado: 'falta',
    at: '2026-03-02T10:00:00.000Z', updatedAt: '2026-03-02T10:00:00.000Z', by: 'tablet-vieja',
  });
  resultado.hojasTrasViejo = b.asistencias.length;
  resultado.alumno3 = Store.hojaAsistencia(b, '2026-03-02').estados[alumnos[3].id];
  return resultado;
});
paso('las dos listas del mismo día caben en una hoja', fusion.hojas === 1, `${fusion.hojas}`);
paso('no se pierde la lista del primer maestro', fusion.alumno0 === 'P', String(fusion.alumno0));
paso('no se pierde la del segundo', fusion.alumno2 === 'R', String(fusion.alumno2));
paso('en un alumno marcado por los dos manda el más reciente', fusion.alumno1 === 'J', String(fusion.alumno1));
paso('una tablet sin actualizar sigue pudiendo pasar lista',
  fusion.alumno3 === 'F' && fusion.hojasTrasViejo === 1, `${fusion.alumno3} · ${fusion.hojasTrasViejo} hojas`);

sinErrores();
await cerrar();
fin();
