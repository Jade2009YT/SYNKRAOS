/* ==========================================================================
   ¿Aguanta esto una tablet de 80 €?

   No es una pregunta técnica, es comercial. En Malabo el colegio no va a
   comprar un iPad: va a poner tablets Android baratas, con un procesador
   cuatro o seis veces más lento que el de un portátil. Si la aplicación se
   atasca al abrir la lista de alumnos DELANTE DEL CLIENTE, no hay segunda
   demostración.

   Aquí se hacen dos cosas que ninguna otra prueba hace:

   1. DATOS DE VERDAD, no los seis de ejemplo. Un colegio con 400 alumnos y
      un curso entero de asistencia son ~70.000 registros. Un restaurante con
      un año de ventas, otros tantos.

   2. UNA CPU LENTA DE VERDAD. Se frena el procesador con las herramientas
      del navegador para imitar una tablet barata. Medir en el portátil del
      desarrollador es engañarse: ahí todo va rápido.

   El listón: ninguna pantalla debe tardar más de 1,5 segundos en aparecer.
   Por encima de eso la gente cree que se ha colgado y vuelve a tocar.
   ========================================================================== */

import { abrir, cerrar, paso, fin } from './ayuda.mjs';

/* Cuánto se frena la CPU. 4× es una tablet Android de gama baja tirando a
   generosa; las de 80 € están más cerca de 6×. */
const FRENO = 6;
const LIMITE_MS = 1500;

const p = await abrir('Esperanza Nsue');

/* ------------------------- Se llena de datos de verdad ------------------ */

const cuantos = await p.evaluate(() => {
  const b = Store.bucket();
  const hoy = new Date();

  // 400 alumnos, que es un colegio mediano de Malabo.
  const nombres = ['Lucía', 'Mateo', 'Nsue', 'Bindang', 'Ada', 'Obiang', 'Mba', 'Nchama'];
  b.alumnos.length = 0;
  b.clases.length = 0;
  for (let c = 0; c < 12; c += 1) {
    b.clases.push({ id: `cls_${c}`, nombre: `${c + 1}.º`, curso: '2026', tutorId: null });
  }
  for (let i = 0; i < 400; i += 1) {
    b.alumnos.push({
      id: `alu_${i}`,
      nombre: nombres[i % nombres.length],
      apellidos: `${nombres[(i + 3) % nombres.length]} ${nombres[(i + 5) % nombres.length]}`,
      claseId: `cls_${i % 12}`,
      estado: 'activo',
      cuota: 40,
      tutor: `Tutor ${i}`,
      tutorTelefono: '+240222' + String(100000 + i),
      avisoMedico: i % 40 === 0 ? 'Asmático' : '',
    });
  }

  /* Un curso entero de asistencia: 120 días lectivos × 400 alumnos.

     Se genera en el formato REAL de la aplicación —una hoja por día con
     todos los alumnos dentro—, no como un registro suelto por alumno. La
     primera versión de esta prueba lo hacía de la otra forma y parecía que
     la aplicación perdía 48.000 registros al recargar: lo que pasaba es que
     los migraba correctamente al formato nuevo, y 48.000 registros de un
     mismo día son UNA hoja. Medir con datos que la aplicación no usa lleva a
     denunciar fallos que no existen. */
  b.asistencias.length = 0;
  for (let d = 0; d < 120; d += 1) {
    const fecha = new Date(hoy);
    fecha.setDate(fecha.getDate() - d);
    const iso = fecha.toISOString().slice(0, 10);
    const estados = {};
    for (let i = 0; i < 400; i += 1) estados[`alu_${i}`] = i % 25 === 0 ? 'F' : 'P';
    b.asistencias.push({ id: `asi_${iso}`, fecha: iso, estados, at: new Date().toISOString(), by: null });
  }

  // Notas de dos evaluaciones y recibos de todo el curso.
  b.calificaciones.length = 0;
  for (let i = 0; i < 400; i += 1) {
    for (const asignatura of ['Lengua', 'Mates', 'Ciencias']) {
      b.calificaciones.push({
        id: `cal_${i}_${asignatura}`, alumnoId: `alu_${i}`, claseId: `cls_${i % 12}`,
        asignatura, periodo: '1', valor: 5 + (i % 5),
      });
    }
  }
  b.recibos.length = 0;
  for (let m = 1; m <= 9; m += 1) {
    for (let i = 0; i < 400; i += 1) {
      b.recibos.push({
        id: `rec_${m}_${i}`, alumnoId: `alu_${i}`, mes: `2026-0${m}`,
        importe: 40, estado: i % 6 === 0 ? 'pendiente' : 'cobrado',
      });
    }
  }

  Store.guardarYa();
  return {
    alumnos: b.alumnos.length,
    hojas: b.asistencias.length,
    // Lo que de verdad hay apuntado: una marca por alumno y día.
    marcas: b.asistencias.reduce((n, h) => n + Object.keys(h.estados || {}).length, 0),
    notas: b.calificaciones.length,
    recibos: b.recibos.length,
  };
});

const total = cuantos.alumnos + cuantos.marcas + cuantos.notas + cuantos.recibos;
paso('se cargan datos de un colegio de verdad', total > 50000,
  `${cuantos.alumnos} alumnos · ${cuantos.marcas} marcas de asistencia en ${cuantos.hojas} días · ` +
  `${cuantos.notas} notas · ${cuantos.recibos} recibos`);

/* ------------------------- Se frena la CPU ------------------------------ */

const cdp = await p.context().newCDPSession(p);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: FRENO });
paso(`la CPU va ${FRENO} veces más lenta, como una tablet barata`, true);

/* ------------------------- Se mide cada pantalla ------------------------ */

/** Cuánto tarda una pantalla desde que se toca hasta que está dibujada. */
async function medir(vista) {
  // Se mide dentro del navegador para no contar el viaje de Playwright.
  return p.evaluate((v) => {
    const t0 = performance.now();
    document.querySelector(`.nav-item[data-view="${v}"]`)?.click();
    // El dibujado es síncrono: cuando `click` vuelve, el HTML ya está puesto.
    return performance.now() - t0;
  }, vista);
}

const pantallas = ['alumnos', 'asistencia', 'notas', 'recibos', 'inicio'];
const tiempos = {};

for (const vista of pantallas) {
  // Dos vueltas: la primera calienta, la segunda es la que se cuenta. Lo que
  // sufre un usuario es la segunda vez en adelante.
  await medir(vista);
  await p.waitForTimeout(150);
  tiempos[vista] = Math.round(await medir(vista));
  await p.waitForTimeout(150);
}

for (const [vista, ms] of Object.entries(tiempos)) {
  paso(`«${vista}» aparece en menos de ${LIMITE_MS} ms`, ms < LIMITE_MS, `${ms} ms`);
}

/* Pasar lista es la pantalla que más sufre —dibuja una fila por alumno con
   sus cuatro botones— y la que se usa todos los días del curso. */
const listaGrande = await p.evaluate(() => {
  // La clase se elige por el estado de la vista, que es lo que hace el botón.
  Views.ui.claseId = 'cls_0';
  document.querySelector('.nav-item[data-view="asistencia"]')?.click();
  const t0 = performance.now();
  document.querySelector('.nav-item[data-view="asistencia"]')?.click();
  const ms = Math.round(performance.now() - t0);
  return { ms, filas: document.querySelectorAll('.roll__row').length };
});
paso('la lista de una clase se dibuja de verdad', listaGrande.filas > 20,
  `${listaGrande.filas} alumnos en pantalla`);
paso('pasar lista de una clase entera va fluido', listaGrande.ms < LIMITE_MS,
  `${listaGrande.ms} ms · ${listaGrande.filas} filas`);

/* Y lo que de verdad hace un maestro: tocar alumno por alumno.

   Es la acción más repetida de toda la aplicación —treinta veces seguidas,
   todos los días— así que si cada toque cuesta, se nota más que ninguna otra
   cosa. Se miden diez seguidos, como se hacen. */
const marcar = await p.evaluate(async () => {
  const tiempos = [];
  for (let i = 0; i < 10; i += 1) {
    const boton = document.querySelectorAll('[data-action="asistencia:mark"]')[i * 4];
    if (!boton) break;
    const t0 = performance.now();
    boton.click();
    tiempos.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, 20));
  }
  // Se espera a que salte el guardado con retraso, que es donde estaría el
  // atasco si lo hubiera.
  await new Promise((r) => setTimeout(r, 900));
  return {
    peor: Math.round(Math.max(...tiempos)),
    medio: Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length),
    cuantos: tiempos.length,
  };
});
paso('marcar un alumno responde al instante', marcar.peor < 250,
  `peor ${marcar.peor} ms · medio ${marcar.medio} ms · ${marcar.cuantos} toques`);

/* -------------------- Y que guardar no se atragante -------------------- */

const guardado = await p.evaluate(async () => {
  const t0 = performance.now();
  Store.guardarYa();
  await new Promise((r) => setTimeout(r, 0));
  return Math.round(performance.now() - t0);
});
paso('guardar el curso entero no bloquea la pantalla', guardado < LIMITE_MS, `${guardado} ms`);

/* ------------------- El arranque, que es la primera impresión ---------- */

/*
   Esto es lo que ve el cliente cuando le enseñas la aplicación: tocar el
   icono y esperar. Con los datos ya dentro, no vacía como en la demo.

   Se mide hasta que la aplicación está USABLE —el menú dibujado y la primera
   pantalla puesta—, no hasta que el navegador dice que ha terminado de
   cargar. Son cosas distintas y solo la primera es la que sufre una persona.
*/
await p.reload({ waitUntil: 'domcontentloaded' });
const arranque = await p.evaluate(async () => {
  const t0 = performance.now();
  const limite = t0 + 20000;
  while (performance.now() < limite) {
    const listo = document.querySelector('#app:not([hidden])') && document.querySelector('.nav-item');
    if (listo) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  const marca = performance.getEntriesByType('navigation')[0];
  return {
    hastaUsable: Math.round(performance.now()),
    registros: Store.bucket().asistencias.length,
    dom: Math.round(marca?.domContentLoadedEventEnd || 0),
  };
});

/* Cinco segundos es el listón aquí, no 1,5: arrancar incluye descifrar y
   cargar de disco todo lo del negocio, y se hace UNA vez al abrir. Lo que
   no puede es parecer que no responde. */
paso('la aplicación arranca con los datos dentro en menos de 5 s',
  arranque.hastaUsable < 5000,
  `${arranque.hastaUsable} ms`);

/* Que lo guardado siga ahí después de recargar. Parece obvio y es justo lo
   que estuve a punto de dar por roto: un curso entero de listas tiene que
   sobrevivir a apagar la tablet. */
paso('y el curso entero de asistencia sigue ahí',
  arranque.registros === cuantos.hojas,
  `${arranque.registros} días guardados de ${cuantos.hojas}`);

console.log(`\n   Resumen con CPU ${FRENO}× más lenta:`);
for (const [vista, ms] of Object.entries(tiempos)) {
  console.log(`     ${vista.padEnd(14)} ${String(ms).padStart(5)} ms`);
}
console.log(`     ${'pasar lista'.padEnd(14)} ${String(listaGrande.ms).padStart(5)} ms`);
console.log(`     ${'marcar (peor)'.padEnd(14)} ${String(marcar.peor).padStart(5)} ms`);
console.log(`     ${'guardar'.padEnd(14)} ${String(guardado).padStart(5)} ms`);
console.log(`     ${'arrancar'.padEnd(14)} ${String(arranque.hastaUsable).padStart(5)} ms\n`);

await cerrar();
fin();
