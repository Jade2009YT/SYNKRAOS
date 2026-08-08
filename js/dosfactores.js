/* ==========================================================================
   SynkraOS · Verificación en dos pasos

   La contraseña sola ya no basta para entrar. Además hay que escribir un
   código de seis cifras que cambia cada treinta segundos y que sale del móvil
   de su dueño.

   POR QUÉ ESTE Y NO OTRO

   Es TOTP, el estándar (RFC 6238) que usan Google Authenticator, Microsoft
   Authenticator, Authy, 2FAS y el gestor de contraseñas del iPhone. Eso
   significa dos cosas que importan:

     · No hay que instalar nada nuestro. El dueño usa la aplicación que ya
       tiene en el móvil, o cualquiera de las gratuitas.
     · No hace falta servidor, ni internet, ni SMS. El código se calcula con
       un secreto compartido y la hora. Dos aparatos sin conexión, cada uno
       por su lado, sacan el mismo número.

   Eso último es lo que lo hace encajar aquí: una tablet en Malabo sin
   cobertura verifica el código igual que con fibra.

   HASTA DÓNDE PROTEGE, DICHO CLARO

   Protege de quien sabe la contraseña: la ha visto escrita, la ha adivinado,
   se la han dicho. Ese ya no entra, porque le falta el móvil.

   No protege de quien tiene el aparato desbloqueado en la mano y sabe buscar:
   el secreto está guardado en él, porque sin servidor no hay otro sitio donde
   ponerlo. Para eso está el bloqueo por huella o PIN de `seguridad.js`, que
   es la capa de antes.

   Son defensas distintas contra ataques distintos, y las dos hacen falta.
   ========================================================================== */

const Dosfactores = (() => {
  'use strict';

  /** Cada cuánto cambia el código. Treinta segundos es lo que espera todo el mundo. */
  const PASO_SEGUNDOS = 30;

  /** Cifras del código. Seis es lo estándar. */
  const DIGITOS = 6;

  /**
   * Cuántos pasos de margen se aceptan hacia atrás y hacia adelante.
   *
   * Uno, o sea medio minuto por cada lado. Sin margen, el que teclea despacio
   * o tiene el móvil unos segundos desajustado no entra nunca y acaba
   * quitando la verificación, que es peor que no tenerla. Con más margen, la
   * ventana en la que un código robado sigue sirviendo se alarga de más.
   */
  const MARGEN_PASOS = 1;

  const ALFABETO32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  /* ------------------------------------------------------------ BASE32 --- */

  /**
   * Base32, que es como se escriben estos secretos.
   *
   * No es capricho: el secreto se enseña en pantalla para poder teclearlo a
   * mano cuando la cámara no lee el QR. En base32 no hay minúsculas ni los
   * caracteres que se confunden (ni 0 ni 1 ni 8), así que dictarlo por
   * teléfono o copiarlo de un papel no se presta a errores.
   */
  function aBase32(bytes) {
    let bits = 0;
    let valor = 0;
    let salida = '';
    for (const byte of bytes) {
      valor = (valor << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        salida += ALFABETO32[(valor >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) salida += ALFABETO32[(valor << (5 - bits)) & 31];
    return salida;
  }

  function deBase32(texto) {
    const limpio = String(texto || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0;
    let valor = 0;
    const bytes = [];
    for (const letra of limpio) {
      const indice = ALFABETO32.indexOf(letra);
      if (indice < 0) continue;
      valor = (valor << 5) | indice;
      bits += 5;
      if (bits >= 8) {
        bytes.push((valor >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return new Uint8Array(bytes);
  }

  /* ------------------------------------------------------------ SECRETO -- */

  /**
   * Un secreto nuevo, de 20 bytes al azar.
   *
   * Veinte es lo que recomienda la norma para SHA-1 y lo que generan Google y
   * los demás. Salen 32 letras en base32, que es lo que se enseña en pantalla.
   */
  function nuevoSecreto() {
    const bytes = new Uint8Array(20);
    window.crypto.getRandomValues(bytes);
    return aBase32(bytes);
  }

  /**
   * La dirección que se mete en el QR.
   *
   * El formato `otpauth://` lo entienden todas las aplicaciones de
   * autenticación. El emisor y la cuenta son lo que el dueño verá en su lista
   * de códigos, así que se ponen con cuidado: alguien que administra tres
   * negocios necesita distinguir cuál es cuál de un vistazo.
   */
  function direccionOtpauth(secreto, cuenta, emisor = 'SynkraOS') {
    const etiqueta = encodeURIComponent(`${emisor}:${cuenta}`);
    const parametros = new URLSearchParams({
      secret: secreto,
      issuer: emisor,
      algorithm: 'SHA1',
      digits: String(DIGITOS),
      period: String(PASO_SEGUNDOS),
    });
    return `otpauth://totp/${etiqueta}?${parametros.toString()}`;
  }

  /** El QR listo para enseñar, con la librería que ya se usa en la carta. */
  const qrSvg = (secreto, cuenta, tamano = 190) =>
    S.qrSvg(direccionOtpauth(secreto, cuenta), tamano);

  /**
   * El secreto partido de cuatro en cuatro, para poder teclearlo sin perderse.
   *
   * Treinta y dos letras seguidas se copian mal. Así se lee como un número de
   * tarjeta.
   */
  const secretoLegible = (secreto) => String(secreto || '').replace(/(.{4})/g, '$1 ').trim();

  /* ------------------------------------------------------------- CÓDIGO -- */

  /**
   * El código de seis cifras para un momento dado.
   *
   * Esto es TOTP tal cual: se cuenta cuántos tramos de treinta segundos han
   * pasado desde 1970, se firma ese número con el secreto (HMAC-SHA1), y del
   * resultado se sacan seis cifras siempre del mismo modo. Cualquier
   * aplicación de autenticación con el mismo secreto saca el mismo número a la
   * misma hora, sin haber hablado con nosotros jamás.
   */
  async function codigoEn(secreto, contador) {
    const clave = deBase32(secreto);
    if (!clave.length) return null;

    // El contador va en ocho bytes, el más significativo primero.
    const mensaje = new Uint8Array(8);
    let resto = contador;
    for (let i = 7; i >= 0; i -= 1) {
      mensaje[i] = resto & 255;
      resto = Math.floor(resto / 256);
    }

    const importada = await window.crypto.subtle.importKey(
      'raw', clave, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
    );
    const firma = new Uint8Array(await window.crypto.subtle.sign('HMAC', importada, mensaje));

    // Se elige el trozo a partir del último medio byte, que es lo que dice la
    // norma para que el código no salga siempre del mismo sitio de la firma.
    const desde = firma[firma.length - 1] & 0x0f;
    const numero =
      ((firma[desde] & 0x7f) << 24) |
      ((firma[desde + 1] & 0xff) << 16) |
      ((firma[desde + 2] & 0xff) << 8) |
      (firma[desde + 3] & 0xff);

    return String(numero % 10 ** DIGITOS).padStart(DIGITOS, '0');
  }

  /** El contador que toca ahora mismo. */
  const contadorAhora = (cuando = Date.now()) => Math.floor(cuando / 1000 / PASO_SEGUNDOS);

  /** El código de este momento. Sirve para enseñarlo al configurar. */
  const codigoAhora = (secreto) => codigoEn(secreto, contadorAhora());

  /** Segundos que le quedan de vida al código actual. Para la cuenta atrás. */
  const segundosRestantes = () => PASO_SEGUNDOS - (Math.floor(Date.now() / 1000) % PASO_SEGUNDOS);

  /**
   * ¿Es válido este código?
   *
   * Se prueba el tramo actual y uno a cada lado. La comparación es de tiempo
   * constante: aunque sean seis cifras, comparar con `===` filtra por dónde
   * empieza a fallar, y no cuesta nada hacerlo bien.
   */
  async function verificar(secreto, codigo) {
    const limpio = String(codigo || '').replace(/\D/g, '');
    if (limpio.length !== DIGITOS) return false;

    const ahora = contadorAhora();
    for (let salto = -MARGEN_PASOS; salto <= MARGEN_PASOS; salto += 1) {
      const esperado = await codigoEn(secreto, ahora + salto);
      if (esperado && iguales(esperado, limpio)) return true;
    }
    return false;
  }

  function iguales(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  /* -------------------------------------------------- CÓDIGOS DE RESPALDO */

  /**
   * Diez códigos de un solo uso, para el día que el móvil se pierda.
   *
   * Son la respuesta a la pregunta incómoda de cualquier verificación en dos
   * pasos: «¿y si pierdo el teléfono?». Sin ellos, perder el móvil es perder
   * la cuenta, y como no hay servidor no hay nadie a quien llamar para que la
   * devuelva.
   *
   * Se guardan solo sus huellas, igual que las contraseñas: si alguien abre
   * el almacén no se lleva diez llaves de la casa.
   */
  const CUANTOS_RESPALDO = 10;

  function nuevosCodigosRespaldo() {
    const codigos = [];
    for (let i = 0; i < CUANTOS_RESPALDO; i += 1) {
      const bytes = new Uint8Array(5);
      window.crypto.getRandomValues(bytes);
      // Diez letras y números, partidas por la mitad para poder leerlas.
      const texto = aBase32(bytes).slice(0, 8);
      codigos.push(`${texto.slice(0, 4)}-${texto.slice(4)}`);
    }
    return codigos;
  }

  const normalizarRespaldo = (codigo) =>
    String(codigo || '').toUpperCase().replace(/[^A-Z2-7]/g, '');

  /**
   * Una sal propia para los códigos de respaldo, guardada CON la cuenta.
   *
   * Antes se usaba la semilla del aparato, y eso los rompía justo cuando
   * hacían falta: esa semilla vive aparte y no entra en la copia de
   * seguridad, así que al restaurar en una tablet nueva —el caso del móvil
   * perdido o el aparato roto— todos los códigos impresos dejaban de valer.
   *
   * Yendo dentro de `dosFactores`, viajan con la cuenta a donde vaya.
   */
  function nuevaSal() {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return aBase32(bytes);
  }

  async function huellaRespaldo(codigo, sal) {
    return S.sha256Hex(`respaldo|${sal}|${normalizarRespaldo(codigo)}`);
  }

  async function huellasDe(codigos, sal) {
    const huellas = [];
    for (const codigo of codigos) huellas.push(await huellaRespaldo(codigo, sal));
    return huellas;
  }

  /* -------------------------------------------------------------- ESTADO */

  /** La configuración de dos pasos de un usuario, siempre con forma. */
  function estadoDe(usuario) {
    const cfg = usuario && usuario.dosFactores;
    return {
      activo: Boolean(cfg && cfg.activo && cfg.secreto),
      secreto: cfg?.secreto || null,
      respaldos: Array.isArray(cfg?.respaldos) ? cfg.respaldos : [],
      gastados: Array.isArray(cfg?.gastados) ? cfg.gastados : [],
      sal: cfg?.sal || null,
      activadoEl: cfg?.activadoEl || null,
    };
  }

  /** Cuántos códigos de respaldo quedan sin usar. */
  function respaldosDisponibles(usuario) {
    const estado = estadoDe(usuario);
    return estado.respaldos.length - estado.gastados.length;
  }

  /**
   * Comprueba un código, sea de la aplicación o de respaldo.
   *
   * Devuelve qué tipo era, porque no da igual: gastar un código de respaldo
   * hay que decírselo al dueño —le quedan menos— y hay que marcarlo para que
   * no valga dos veces.
   */
  // La sal sale de la propia cuenta, no la pasa quien llama: así no hay forma
  // de comprobar un código con una sal distinta de la que lo generó.
  async function comprobarEntrada(usuario, codigo) {
    const estado = estadoDe(usuario);
    if (!estado.activo) return { ok: true, tipo: 'no-hace-falta' };

    if (await verificar(estado.secreto, codigo)) return { ok: true, tipo: 'aplicacion' };
    if (!estado.sal) return { ok: false, tipo: null };

    // Los de respaldo llevan guion, pero se acepta escrito de cualquier forma.
    const huella = await huellaRespaldo(codigo, estado.sal);
    const indice = estado.respaldos.indexOf(huella);
    if (indice >= 0 && !estado.gastados.includes(huella)) {
      return { ok: true, tipo: 'respaldo', huella, quedan: respaldosDisponibles(usuario) - 1 };
    }

    return { ok: false, tipo: null };
  }

  return {
    nuevoSecreto,
    direccionOtpauth,
    qrSvg,
    secretoLegible,
    codigoAhora,
    segundosRestantes,
    verificar,
    nuevosCodigosRespaldo,
    nuevaSal,
    huellasDe,
    huellaRespaldo,
    normalizarRespaldo,
    estadoDe,
    respaldosDisponibles,
    comprobarEntrada,
    PASO_SEGUNDOS,
    DIGITOS,
    CUANTOS_RESPALDO,
  };
})();

window.Dosfactores = Dosfactores;
