/* ==========================================================================
   SynkraOS · pagos.js
   Cobro con tarjeta acercándola a la tablet, sin datáfono aparte (Tap to Pay).

   Lo primero, porque cambia todo lo demás: Synkra **no es un intermediario de
   pagos**. El dinero no pasa por Synkra en ningún momento, ni de camino ni
   parado. Cada negocio conecta su PROPIA cuenta con su PROPIO proveedor de
   cobro, y las tarjetas de sus clientes pagan directo a esa cuenta. Synkra no
   se lleva comisión, no ve los datos de la tarjeta, y no responde de que el
   cobro llegue: eso es entre el negocio y su proveedor.

   Esto no es solo una preferencia de diseño. Si el dinero pasara por Synkra
   aunque fuera un instante, Synkra pasaría a ser una entidad de pago a
   efectos legales, con todo lo que eso exige (licencia, fondos de garantía,
   supervisión). No pasando el dinero, ese problema no existe: SynkraOS es
   software que llama a la cuenta de otro, nada más.

   ------------------------------------------------------------------------
   Por qué esto no se puede hacer desde una página web normal

   El estándar Web NFC de los navegadores EXCLUYE explícitamente leer
   tarjetas de pago: solo sirve para pegatinas NFC sueltas, por diseño y por
   seguridad. Cobrar con el móvil («Tap to Pay») exige el SDK certificado de
   un procesador de pagos (SumUp, Zettle, Stripe…), y esos SDK solo existen
   para aplicaciones nativas de Android o iOS — no para una pestaña de
   navegador, por muy bien hecha que esté.

   SynkraOS ya tiene la puerta abierta para esto: el empaquetado con
   Capacitor (`android/`, `capacitor.config.json`) convierte la aplicación
   web en una aplicación nativa de verdad. Este archivo es el punto donde
   engancharía el SDK del proveedor una vez esté dentro de ese empaquetado.
   Corriendo en un navegador normal (`abrir.bat`, o la demo en un portátil),
   esto no puede funcionar nunca, y lo dice sin disimulo en vez de fingir.

   ------------------------------------------------------------------------
   Qué hay hecho hoy y qué falta

   Hecho: la pantalla donde cada negocio conecta su cuenta, el hueco exacto
   donde entraría el cobro real, y que todo lo demás (el cobro a mano de
   siempre) siga funcionando exactamente igual mientras esto no esté
   conectado a nada.

   Falta, y no es cosa de código: que el negocio abra una cuenta con un
   proveedor de Tap to Pay (SumUp es hoy la opción disponible en España sin
   comprar hardware aparte) y que alguien escriba el puente nativo de verdad
   contra su SDK — un trabajo de un día, no de código pendiente meses, pero
   que necesita cuenta real para poder probarse contra algo que existe.
   ========================================================================== */

const Pagos = (() => {
  'use strict';

  /**
   * Proveedores que se podrán conectar. Uno hoy, ampliable sin tocar el resto
   * de la aplicación: cada negocio puede querer uno distinto según lo que ya
   * tenga contratado con su banco.
   */
  const PROVEEDORES = {
    sumup: {
      id: 'sumup',
      nombre: 'SumUp Tap to Pay',
      descripcion: 'Gratis de activar, sin lector aparte. 2,75 % por cobro, que se lleva SumUp, no Synkra.',
      urlAlta: 'https://www.sumup.com/es-es/tap-to-pay-on-android/',
    },
  };

  /**
   * ¿Puede este aparato, en teoría, cobrar por NFC alguna vez?
   *
   * Tres condiciones, y las tres tienen que darse: que sea la aplicación
   * nativa (no una pestaña de navegador, por lo explicado arriba), que el
   * sistema sea Android —hoy no hay proveedor con esto en iOS a través de
   * Capacitor— y que el aparato tenga NFC. Ninguna de las tres se puede
   * arreglar desde este archivo: son del aparato, no de la configuración.
   */
  function aparatoCapaz() {
    const esNativo = Boolean(window.Capacitor?.isNativePlatform?.());
    const esAndroid = window.Capacitor?.getPlatform?.() === 'android';
    // Aquí NO se mira `NDEFReader`, y merece explicación porque parece que
    // debería mirarse.
    //
    // `NDEFReader` es Web NFC, una API de Chrome para Android que dentro de
    // un WebView —que es donde corre esta app empaquetada— no se expone. O
    // sea: en una tablet real con NFC de sobra, no existe. Exigirla dejaría
    // sin cobro por tarjeta justo a los aparatos que sí pueden.
    //
    // Quien decide de verdad es el plugin nativo, y de eso se ocupa
    // `disponible()` exigiendo `puente()`. Esta función solo responde a «¿es
    // esto la clase de aparato que podría?», y para eso basta el sistema.
    return esNativo && esAndroid;
  }

  /**
   * El puente hacia el SDK nativo, cuando exista.
   *
   * Un futuro plugin de Capacitor lo registraría aquí, en
   * `window.SynkraPagosNativo`, con esta forma:
   *
   *   conectar(credenciales) → Promise<{ ok, cuenta }>
   *   cobrar(importeCentimos) → Promise<{ ok, referencia, error }>
   *   desconectar() → Promise<void>
   *
   * Hasta que ese plugin exista, `puente()` devuelve `null` y todo lo demás
   * de este archivo lo sabe y se comporta en consecuencia: nunca promete un
   * cobro que no puede hacer.
   */
  const puente = () => window.SynkraPagosNativo || null;

  /** Si el negocio ya conectó una cuenta. No dice si el aparato puede usarla. */
  function conectada(business = Store.business) {
    const cfg = business?.config?.pagos;
    return Boolean(cfg && cfg.proveedor && cfg.conectadaEl);
  }

  /**
   * Si el cobro por NFC se puede ofrecer AHORA MISMO, en este aparato, para
   * este negocio. Las dos condiciones a la vez: sin las dos, no se enseña el
   * botón. Enseñarlo a medias —conectado pero sin NFC, o con NFC pero sin
   * cuenta— es peor que no enseñarlo: invita a tocar algo que va a fallar.
   */
  function disponible(business = Store.business) {
    return aparatoCapaz() && conectada(business) && Boolean(puente());
  }

  /**
   * Guarda que el negocio ha conectado una cuenta. `credenciales` es lo que
   * devuelva el proveedor tras su propio inicio de sesión (SumUp, como la
   * mayoría de estos SDK, autentica con su propio login dentro de la app, no
   * con una clave que se copie y pegue) — aquí no se ve ni se guarda nada de
   * eso: solo que la conexión existe y desde cuándo, para poder enseñarlo y
   * poder desconectarla.
   */
  function conectar(business, proveedorId, referenciaCuenta = '') {
    if (!PROVEEDORES[proveedorId]) throw new Error('Proveedor no reconocido.');
    business.config = business.config || {};
    business.config.pagos = {
      proveedor: proveedorId,
      referenciaCuenta,
      conectadaEl: new Date().toISOString(),
      conectadaPor: Store.user?.id || null,
    };
    return business.config.pagos;
  }

  function desconectar(business) {
    if (business?.config) delete business.config.pagos;
  }

  /**
   * El cobro real. Mientras no haya puente nativo, falla con un mensaje
   * claro en vez de simular un cobro que nunca llegó a nadie — simularlo
   * sería el fallo más caro que puede tener un programa de caja.
   */
  async function cobrar(importe) {
    if (!disponible()) {
      throw new Error('El cobro por NFC no está disponible en este aparato o no hay cuenta conectada.');
    }
    const resultado = await puente().cobrar(Math.round(Number(importe) * 100));
    if (!resultado?.ok) throw new Error(resultado?.error || 'El cobro no se ha completado.');
    return resultado;
  }

  return { PROVEEDORES, aparatoCapaz, conectada, disponible, conectar, desconectar, cobrar };
})();
