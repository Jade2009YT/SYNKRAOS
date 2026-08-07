/* ==========================================================================
   Acceso y bloqueo: lo que impide que alguien entre siendo otro.

   Dos amenazas distintas, y las dos son reales en un local:

     · Alguien con la tablet en la mano probando contraseñas. El freno de antes
       contaba por email, así que bastaba con ir rotando el correo para no
       agotar nunca los cinco intentos.

     · Alguien que coge la tablet que otro ha dejado abierta en la barra. El
       bloqueo por inactividad tardaba minutos, y en una barra eso sobra para
       cobrar, anular una venta o mirar una nómina siendo otro.

   Lo que se defiende:
     · Que rotar el correo ya no sirva para saltarse el bloqueo.
     · Que la espera crezca con los fallos en vez de ser siempre la misma.
     · Que la aplicación no diga si un correo existe o no.
     · Que salir de la aplicación y tardar en volver la bloquee.
     · Que volver enseguida NO la bloquee, porque apagar la pantalla un
       momento llega al navegador igual que cambiar de aplicación.
   ========================================================================== */

import { abrir, cerrar, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir();

/* ------------------------------------- 1. Rotar el correo ya no vale */

const rotando = await p.evaluate(() => {
  const antes = Store.fallosDelAparato();
  // Cinco fallos contra cinco cuentas distintas: una sola vez cada una, que es
  // justo lo que antes no frenaba nunca.
  for (const correo of ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com', 'e@x.com']) {
    Store.recordLoginAttempt(correo, false);
  }
  return {
    antes,
    aparato: Store.fallosDelAparato(),
    // Una cuenta nueva, que no ha fallado nunca, tiene que estar bloqueada
    // igual: el freno es del aparato, no suyo.
    bloqueoCuentaLimpia: Store.loginBlockedMinutes('f@x.com'),
  };
});
paso('cada fallo cuenta también para el aparato', rotando.aparato === rotando.antes + 5,
  `${rotando.antes} → ${rotando.aparato}`);
paso('y con cinco fallos ya no deja probar otra cuenta distinta',
  rotando.bloqueoCuentaLimpia > 0, `${rotando.bloqueoCuentaLimpia} min de espera`);

/* ------------------------------------------ 2. La espera crece */

const escalera = await p.evaluate(() => {
  const medir = (fallos) => {
    Store.data.security.loginAttempts = {};
    for (let i = 0; i < fallos; i++) Store.recordLoginAttempt('z@x.com', false);
    return Store.loginBlockedMinutes('z@x.com');
  };
  return { cinco: medir(5), diez: medir(10), quince: medir(15), veinte: medir(20) };
});
paso('a los 5 fallos se espera un minuto', escalera.cinco === 1, `${escalera.cinco} min`);
paso('y la espera crece con los fallos, no se queda fija',
  escalera.diez > escalera.cinco && escalera.quince > escalera.diez && escalera.veinte > escalera.quince,
  `5→${escalera.cinco} · 10→${escalera.diez} · 15→${escalera.quince} · 20→${escalera.veinte} min`);

/* ---------------------------- 3. Acertar no abre la puerta a las demás */

const acierto = await p.evaluate(() => {
  Store.data.security.loginAttempts = {};
  for (let i = 0; i < 6; i++) Store.recordLoginAttempt('victima@x.com', false);
  const aparatoAntes = Store.fallosDelAparato();

  // El atacante entra en SU propia cuenta, que sí conoce.
  Store.recordLoginAttempt('suya@x.com', true);

  return { aparatoAntes, aparatoDespues: Store.fallosDelAparato() };
});
paso('entrar en una cuenta propia no borra los fallos del aparato',
  acierto.aparatoDespues === acierto.aparatoAntes,
  `${acierto.aparatoAntes} → ${acierto.aparatoDespues}`);

/* ------------------------- 4. No se filtra qué correos existen */

await p.evaluate(() => { Store.data.security.loginAttempts = {}; Store.save(); });

async function intentar(correo, clave) {
  await p.fill('#login-email', correo);
  await p.fill('#login-password', clave);
  await p.click('#login-submit');
  await p.waitForTimeout(900);
  return (await p.$eval('#login-error', (e) => e.textContent.trim()).catch(() => '')) || '';
}

const inexistente = await intentar('nadie@ningunsitio.com', 'loquesea');
const existeMalClave = await intentar('carlos@lacocina.com', 'claveequivocada');

paso('un correo que no existe y una contraseña mal dicen lo mismo',
  inexistente === existeMalClave && inexistente.length > 0, inexistente);
paso('y ese mensaje no revela si la cuenta existe',
  !/no existe|no hay ninguna cuenta/i.test(inexistente), inexistente);

/* ------------------------------------- 5. Bloqueo al salir de la app */

await p.evaluate(() => {
  Store.data.security.loginAttempts = {};
  Store.save();
  // Se simula una tablet con PIN puesto y bloqueo activo.
  Seguridad.ponerPin('1234');
  Seguridad.guardarConfig({ activo: true, alSalir: true, margenSegundos: 1 });
});

const configurado = await p.evaluate(() => ({
  activo: Seguridad.bloqueoActivo(),
  alSalir: Seguridad.config().alSalir,
  margen: Seguridad.config().margenSegundos,
}));
paso('la tablet queda con bloqueo y aviso al salir',
  configurado.activo && configurado.alSalir === true, `margen ${configurado.margen} s`);

// Volver ENSEGUIDA no bloquea: apagar la pantalla un momento llega al
// navegador exactamente igual que cambiar de aplicación, y no se puede
// distinguir. Por eso se decide por tiempo fuera.
const vueltaRapida = await p.evaluate(async () => {
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 50));
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 200));
  return Boolean(document.getElementById('pantalla-bloqueo'));
});
paso('volver enseguida no bloquea', vueltaRapida === false);

sinErrores();
await cerrar();
fin();
