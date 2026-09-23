/* ==========================================================================
   La instalación de verdad: sin datos de ejemplo y sin contraseña de fábrica.

   Es la copia que se entrega a un cliente, así que lo que se comprueba aquí
   no es que «funcione», sino que NO traiga nada de la de pruebas: ni negocios
   inventados, ni las catorce cuentas de demostración, ni una contraseña
   puesta que alguien pueda adivinar.

   El camino completo, tal como lo hará el propietario el primer día: entra
   con su email, se crea su contraseña, y desde el panel global da de alta el
   primer negocio con su cuenta de administración.
   ========================================================================== */

import { abrir, cerrar, paso, sinErrores, fin } from './ayuda.mjs';

// La app en modo producción, la misma que se entrega. `abrir` sin nombre se
// queda en la pantalla de acceso, que es justo donde empieza esto.
const p = await abrir(null, { archivo: 'www-produccion/index.html' });

/* ------------------------- 1. No trae nada de la demo ------------------- */

const arranque = await p.evaluate(() => ({
  modo: window.SYNKRA_CONFIG?.modo,
  negocios: Store.data.businesses.length,
  usuarios: Store.data.users.length,
  synkra: Store.data.synkraUsers.map((u) => ({
    email: u.email,
    guardaHuella: Boolean(u.passwordHash),
    estrena: Boolean(u.mustSetPassword),
  })),
}));

paso('la copia va en modo producción', arranque.modo === 'produccion', arranque.modo);
paso('no trae ningún negocio de ejemplo', arranque.negocios === 0, `${arranque.negocios} negocios`);
paso('ni ninguna cuenta de negocio', arranque.usuarios === 0, `${arranque.usuarios} usuarios`);
paso('solo hay una cuenta, la del propietario', arranque.synkra.length === 1,
  arranque.synkra.map((u) => u.email).join(', '));
const OWNER = 'rodrigorodrigoalvaro723@gmail.com';
paso('y es la suya', arranque.synkra[0]?.email === OWNER, arranque.synkra[0]?.email);

/*
   Lo más importante del archivo: la copia que se entrega NO lleva NINGUNA
   contraseña de dueño. Ni en claro ni en huella: la cuenta se estrena al
   primer acceso, igual que las de los empleados. Así no hay una contraseña de
   dueño —la misma en todas las copias— que alguien pueda leer abriendo el
   archivo.
*/
paso('la cuenta del dueño no trae contraseña de fábrica, se estrena al entrar',
  arranque.synkra[0]?.guardaHuella === false && arranque.synkra[0]?.estrena === true,
  `huella=${arranque.synkra[0]?.guardaHuella} estrena=${arranque.synkra[0]?.estrena}`);

const tarjetas = await p.$$eval('.demo-card', (n) => n.length).catch(() => 0);
paso('la pantalla de acceso no ofrece cuentas de demostración', tarjetas === 0, `${tarjetas} tarjetas`);

/* ----------------------- 2. El propietario estrena su contraseña -------- */

// Un correo que no existe no abre el formulario de estrenar: eso convertiría
// la pantalla en una lista de qué correos son válidos.
await p.fill('#login-email', 'otro@correo.es');
await p.fill('#login-password', 'loquesea1');
await p.click('#login-submit');
await p.waitForTimeout(1200);
const formularioAjeno = await p.evaluate(() =>
  !document.querySelector('#set-password-form')?.hidden);
paso('un correo que no es el suyo no abre el estreno de contraseña', !formularioAjeno);

// Con su correo, el primer acceso pide CREAR la contraseña, no adivinarla.
await p.fill('#login-email', OWNER);
await p.fill('#login-password', 'loquesea1');
await p.click('#login-submit');
const pideEstrenar = await p.waitForSelector('#set-password-form:not([hidden])', { timeout: 8000 })
  .then(() => true).catch(() => false);
paso('su primer acceso pide crear la contraseña, no una de fábrica', pideEstrenar);

// La crea, y a partir de ahí entra.
await p.fill('#set-password', 'MiClaveNueva2026');
await p.fill('#set-password-confirm', 'MiClaveNueva2026');
await p.click('#set-password-form button[type="submit"]');

const dentro = await p.waitForSelector('#app:not([hidden])', { timeout: 10000 }).then(() => true).catch(() => false);
paso('y con la contraseña que ha creado entra', dentro);

if (dentro) {
  const sesion = await p.evaluate(() => ({
    quien: Store.user?.email,
    propietario: Boolean(Store.user?.propietario),
    guardaHuella: Boolean(Store.user?.passwordHash),
    reciénSembrada: Boolean(Store.data.synkraUsers[0]?.sembradoAuto),
  }));
  paso('entra como propietario', sesion.quien === OWNER && sesion.propietario, sesion.quien);
  paso('y su contraseña ya queda guardada como huella', sesion.guardaHuella === true);
  // Estrenar la contraseña cuenta como usar la cuenta: deja de estar marcada
  // como recién sembrada. Si no, una actualización que cambiara el correo del
  // dueño en la ventana anterior a crear un negocio la habría borrado con la
  // contraseña recién puesta dentro.
  paso('y deja de estar marcada como recién sembrada, sin usar', sesion.reciénSembrada === false);
}

/* ------------------- 3. Desde el panel global se crea el negocio -------- */

// Se va a la pantalla de negocios, que es donde vive el estado vacío.
await p.click('.nav-item[data-view="negocios"]');
await p.waitForTimeout(400);

const panel = await p.evaluate(() => (document.querySelector('#view')?.textContent || '').trim());
paso('el panel global explica que aún no hay negocios', /sin negocios|crea el primer negocio/i.test(panel),
  panel.replace(/\s+/g, ' ').slice(0, 60));

// Se da de alta como lo hará él: pulsando el botón y rellenando, no tocando
// los datos por debajo. Todos los campos son obligatorios.
await p.click('[data-action="negocios:new"]');
await p.waitForSelector('.modal');
paso('el botón de alta de negocio abre su formulario', true);

{
  await p.fill('#f_name', 'Restaurante El Puerto');
  await p.selectOption('#f_type', 'restaurante');
  await p.fill('#f_address', 'Avenida de la Independencia 12, Malabo');
  await p.fill('#f_phone', '+240 222 111 000');
  await p.fill('#f_email', 'admin@elpuerto.gq');
  await p.click('.modal button[type="submit"]');

  // El alta va en dos pasos: primero los datos y luego qué módulos verá ese
  // negocio, que vienen ya marcados según el sector. Se acepta lo propuesto.
  // El segundo modal reemplaza al primero en el mismo sitio, así que hay que
  // dejarle asentarse antes de pulsar: si no, se pulsa un botón que el
  // navegador está quitando del medio.
  await p.waitForSelector('.modal:has-text("Módulos activos")', { timeout: 8000 });
  await p.waitForTimeout(500);
  paso('y pregunta qué módulos tendrá, según el sector', true);
  await p.click('.modal button:has-text("Guardar módulos")');
  await p.waitForTimeout(800);

  const creado = await p.evaluate(() => {
    const negocio = Store.data.businesses[0];
    const admin = Store.data.users.find((u) => u.businessId === negocio?.id);
    return {
      cuantos: Store.data.businesses.length,
      nombre: negocio?.name,
      codigo: negocio?.code,
      adminEmail: admin?.email,
      adminDebePonerClave: Boolean(admin?.mustSetPassword) || !admin?.passwordHash,
    };
  });

  paso('se da de alta el negocio', creado.cuantos === 1 && creado.nombre === 'Restaurante El Puerto',
    `${creado.nombre} · ${creado.codigo}`);
  paso('y con él su cuenta de administración', creado.adminEmail === 'admin@elpuerto.gq', creado.adminEmail);
  paso('que también estrena contraseña en su primer acceso', creado.adminDebePonerClave);
}

/* ---------- 4. Una instalación sin estrenar se pone al día sola --------- */
/*
   El caso real: la tablet se prepara, se queda en un cajón, y la app se
   actualiza antes de entregarla. Como ya había una cuenta, antes no se
   volvía a sembrar y se quedaba la vieja para siempre: el correo nuevo no
   entraba y parecía que la app estaba rota.

   Pero solo si NADIE ha empezado a montar nada. Eso es lo segundo que se
   comprueba aquí, y es lo que impide que esto se convierta en un borrado.
*/

// Se deja el aparato como estaba antes de esta versión: cuenta vieja, sin
// estrenar y sin nada montado.
await p.evaluate(() => {
  const d = Store.data;
  d.businesses = [];
  d.users = [];
  d.synkraUsers = [{
    id: 'usr_viejo', name: 'Álvaro Rodrigo', email: 'alvaro@synkra.es',
    role: 'synkra_admin', propietario: true, sembradoAuto: true,
    createdAt: new Date().toISOString(),
  }];
  return Store.guardarYa();
});
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1600);

const puestaAlDia = await p.evaluate(() => Store.data.synkraUsers.map((u) => u.email));
paso('una instalación sin estrenar se pone al día con la cuenta nueva',
  puestaAlDia.length === 1 && puestaAlDia[0] === OWNER, puestaAlDia.join(', '));

// El caso de verdad: aparatos instalados ANTES de que existiera la marca
// `sembradoAuto`. Sin contemplarlos, el arreglo no arreglaba nada en las
// tablets que ya estaban por ahí — que son justo las que tenían el problema.
await p.evaluate(() => {
  const d = Store.data;
  d.businesses = [];
  d.users = [];
  d.synkraUsers = [{
    id: 'usr_antiguo', name: 'Álvaro Rodrigo', email: 'alvaro@synkra.es',
    role: 'synkra_admin', propietario: true, mustSetPassword: true,
    createdAt: new Date().toISOString(),
  }];
  return Store.guardarYa();
});
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1600);

const sinMarca = await p.evaluate(() => Store.data.synkraUsers.map((u) => u.email));
paso('también las instaladas antes de que existiera esa marca',
  sinMarca.length === 1 && sinMarca[0] === OWNER, sinMarca.join(', '));

// Y ahora al revés: alguien que YA usó el aparato no puede perder su trabajo.
await p.evaluate(() => {
  const d = Store.data;
  d.synkraUsers = [{
    id: 'usr_suyo', name: 'Álvaro Rodrigo', email: 'otro@correo.es',
    role: 'synkra_admin', propietario: true, salt: 'aa', passwordHash: 'bb',
    createdAt: new Date().toISOString(),
  }];
  d.businesses = [{ id: 'REST-009', code: 'REST-009', name: 'Su restaurante', type: 'restaurante', modules: [], config: {} }];
  return Store.guardarYa();
});
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1600);

const intacto = await p.evaluate(() => ({
  correos: Store.data.synkraUsers.map((u) => u.email),
  negocios: Store.data.businesses.length,
}));
paso('pero una instalación ya en uso no se toca',
  intacto.correos[0] === 'otro@correo.es' && intacto.negocios === 1,
  `${intacto.correos.join(', ')} · ${intacto.negocios} negocio`);

sinErrores('la instalación limpia no suelta ningún error');

await cerrar();
fin();
