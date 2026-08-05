/* ==========================================================================
   Cobro con tarjeta acercándola a la tablet (Tap to Pay), sin datáfono.

   Lo primero que hay que dejar fijado no es una función, es una frase: el
   dinero va directo a la cuenta del negocio, Synkra no interviene y no cobra
   comisión. Este archivo no puede hacer un cobro real dentro de una prueba
   automatizada —eso exige el SDK certificado de un proveedor y un aparato
   Android de verdad—, así que lo que se defiende es la tubería: que ofrecer
   el cobro por NFC dependa de las dos cosas a la vez (aparato capaz y cuenta
   conectada), que sin ninguna de las dos todo siga funcionando como hasta
   ahora, y que nunca se finja un cobro que no ha llegado a ningún sitio.

   Lo que se defiende:
     · Sin cuenta conectada, no se ofrece el cobro por NFC en ningún caso.
     · Con cuenta conectada pero en un aparato que no puede (navegador,
       iOS, sin NFC), tampoco se ofrece: se explica por qué, no se esconde.
     · Con las dos cosas, y solo entonces, se puede intentar.
     · Un intento sin puente nativo falla con un mensaje claro, nunca en
       silencio y nunca fingiendo que cobró.
     · Conectar y desconectar la cuenta queda igual en las dos copias
       (`Store.business` y `Store.data.businesses`), que es donde vive de
       verdad — igual que el nombre o el horario del negocio.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* ------------------------------------- 1. Sin cuenta, no hay nada que hacer */

const sinNada = await p.evaluate(() => ({
  conectada: Pagos.conectada(Store.business),
  disponible: Pagos.disponible(Store.business),
}));
paso('sin cuenta conectada, no hay nada que ofrecer', !sinNada.conectada && !sinNada.disponible);

/* --------------------------------------------- 2. Conectar deja constancia */

await ir(p, 'ajustes');
const panelAntes = await p.$eval('.view', (e) => e.innerText);
paso('el panel explica que el dinero va directo, sin Synkra de por medio',
  /directo/i.test(panelAntes) && /no (interviene|cobra)/i.test(panelAntes));

await p.click('[data-action="pagos:conectar"]');
await p.waitForSelector('.modal');
await p.selectOption('#f_proveedor', 'sumup');
await p.fill('#f_referencia', 'Cuenta de pruebas');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const conectado = await p.evaluate(() => ({
  enSesion: Store.business.config.pagos,
  enAlmacen: Store.data.businesses.find((b) => b.id === Store.business.id).config.pagos,
}));
paso('conectar guarda el proveedor y cuándo se conectó',
  conectado.enSesion?.proveedor === 'sumup' && Boolean(conectado.enSesion?.conectadaEl));
paso('y queda igual en las dos copias del negocio, como el resto de sus datos',
  JSON.stringify(conectado.enSesion) === JSON.stringify(conectado.enAlmacen));

/* --------------------- 3. Conectada, pero en un navegador no se ofrece nada */
// Esta prueba corre en un navegador de escritorio: exactamente el caso real
// de un aparato que NO puede, aunque el negocio ya tenga cuenta.

const enNavegador = await p.evaluate(() => ({
  conectada: Pagos.conectada(Store.business),
  capaz: Pagos.aparatoCapaz(),
  disponible: Pagos.disponible(Store.business),
}));
paso('la cuenta queda conectada aunque este aparato no pueda usarla', enNavegador.conectada);
paso('pero un navegador normal no se hace pasar por capaz', !enNavegador.capaz);
paso('así que no se ofrece cobrar por NFC en este aparato', !enNavegador.disponible);

await ir(p, 'ajustes');
const panelConectado = await p.$eval('.view', (e) => e.innerText);
paso('y el panel lo explica en vez de esconder el botón sin más',
  /esta tablet en concreto no puede/i.test(panelConectado));

/* ---------------------------------- 4. Simulando un aparato capaz, con puente */
// Se finge lo que pondría un futuro plugin de Capacitor, para probar la
// tubería sin necesitar un Android de verdad ni una cuenta real.

const conPuente = await p.evaluate(async () => {
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  window.SynkraPagosNativo = { cobrar: async (centimos) => ({ ok: true, referencia: 'sim_' + centimos }) };

  const disponible = Pagos.disponible(Store.business);
  const resultado = await Pagos.cobrar(12.5);
  return { disponible, resultado };
});
paso('con aparato capaz y cuenta conectada, sí se ofrece', conPuente.disponible);
paso('y el cobro pasa por el puente con el importe en céntimos',
  conPuente.resultado.ok && conPuente.resultado.referencia === 'sim_1250', JSON.stringify(conPuente.resultado));

/* --------------------------- 5. Sin puente, un intento falla con claridad */

const sinPuenteAunCapaz = await p.evaluate(async () => {
  delete window.SynkraPagosNativo;
  try {
    await Pagos.cobrar(10);
    return { fallo: false };
  } catch (error) {
    return { fallo: true, mensaje: error.message };
  }
});
paso('sin el puente nativo, cobrar falla con un mensaje claro, nunca en silencio',
  sinPuenteAunCapaz.fallo && sinPuenteAunCapaz.mensaje.length > 0, sinPuenteAunCapaz.mensaje);

/* --------------------------------------------------- 6. Desconectar la cuenta */

await p.evaluate(() => { delete window.Capacitor; delete window.SynkraPagosNativo; });
await ir(p, 'ajustes');
await p.click('[data-action="pagos:desconectar"]');
await p.waitForTimeout(300);
await p.keyboard.press('Enter');
await p.waitForTimeout(400);

const desconectado = await p.evaluate(() => ({
  enSesion: Store.business.config.pagos,
  enAlmacen: Store.data.businesses.find((b) => b.id === Store.business.id).config.pagos,
  disponible: Pagos.disponible(Store.business),
}));
paso('desconectar la quita de las dos copias', !desconectado.enSesion && !desconectado.enAlmacen);
paso('y deja de ofrecerse en cualquier caso', !desconectado.disponible);

sinErrores();
await cerrar();
fin();
