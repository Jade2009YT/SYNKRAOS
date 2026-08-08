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
  })),
  // El código fuente entero, tal como se entrega, para poder registrarlo.
  fuente: document.documentElement.outerHTML,
}));

paso('la copia va en modo producción', arranque.modo === 'produccion', arranque.modo);
paso('no trae ningún negocio de ejemplo', arranque.negocios === 0, `${arranque.negocios} negocios`);
paso('ni ninguna cuenta de negocio', arranque.usuarios === 0, `${arranque.usuarios} usuarios`);
paso('solo hay una cuenta, la del propietario', arranque.synkra.length === 1,
  arranque.synkra.map((u) => u.email).join(', '));
paso('y es la suya', arranque.synkra[0]?.email === 'synkraos@gmail.com', arranque.synkra[0]?.email);

/*
   Lo más importante del archivo: la copia que se entrega NO puede llevar la
   contraseña escrita. Lleva su huella, que es de ida y vuelta imposible.

   Se busca la contraseña de verdad dentro del código fuente entregado. Si
   algún día alguien la pone en claro «para probar», esta comprobación se
   pone roja antes de que salga por la puerta.
*/
paso('la contraseña no aparece escrita en la copia que se entrega',
  !arranque.fuente.includes('Rodrigo20099152026*'));
paso('lo que se guarda es su huella', arranque.synkra[0]?.guardaHuella === true);

const tarjetas = await p.$$eval('.demo-card', (n) => n.length).catch(() => 0);
paso('la pantalla de acceso no ofrece cuentas de demostración', tarjetas === 0, `${tarjetas} tarjetas`);

/* ----------------------- 2. El propietario entra con su clave ----------- */

// Primero, que una contraseña equivocada no entre.
await p.fill('#login-email', 'synkraos@gmail.com');
await p.fill('#login-password', 'Rodrigo2009915202');
await p.click('#login-submit');
await p.waitForTimeout(1200);
const coló = await p.evaluate(() => !document.querySelector('#app')?.hidden);
paso('con la contraseña equivocada no entra', !coló);

await p.fill('#login-email', 'synkraos@gmail.com');
await p.fill('#login-password', 'Rodrigo20099152026*');
await p.click('#login-submit');

const dentro = await p.waitForSelector('#app:not([hidden])', { timeout: 10000 }).then(() => true).catch(() => false);
paso('y con la suya entra directamente', dentro);

if (dentro) {
  const sesion = await p.evaluate(() => ({
    quien: Store.user?.email,
    propietario: Boolean(Store.user?.propietario),
  }));
  paso('entra como propietario', sesion.quien === 'synkraos@gmail.com' && sesion.propietario, sesion.quien);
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

sinErrores('la instalación limpia no suelta ningún error');

await cerrar();
fin();
