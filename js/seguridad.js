/* ==========================================================================
   SynkraOS · seguridad.js
   Bloqueo del dispositivo por huella o cara, y localización si lo roban.

   Por qué esto SÍ es seguridad de verdad y no teatro:

   El resto de la app vive en la tablet, así que cualquiera con la tablet
   desbloqueada y ganas puede editar los datos. La única forma de defender eso
   es que no lleguen a la tablet desbloqueada. Eso no lo puede hacer el
   JavaScript de la app: lo hace el chip seguro del aparato (el mismo que
   guarda tu huella o tu cara), y a ese chip no se llega desde el navegador ni
   desde el disco. WebAuthn es la puerta a ese chip.

   Cómo funciona el bloqueo:
   - Cada empleado registra su huella o su cara en la tablet (varias caben, como
     en un iPhone). No se guarda la huella en ningún sitio: el aparato guarda
     una llave y solo la usa cuando el chip confirma que eres tú.
   - Al abrir la app, o tras un rato sin tocarla, aparece la pantalla de
     bloqueo. Sin una huella o cara registrada, no se pasa.
   - La comprobación no se cree la respuesta del navegador a ciegas: verifica
     la firma con la llave pública guardada al registrar. Un «di que sí» falso
     no cuela.

   Si el aparato no tiene lector (un PC viejo), se cae a un PIN, que es peor
   pero mejor que nada, y se avisa de la diferencia.
   ========================================================================== */

const Seguridad = (() => {
  'use strict';

  const CRED_KEY = 'synkraos_cerradura'; // credenciales de este aparato
  const PIN_KEY = 'synkraos_pin';
  const CONFIG_KEY = 'synkraos_bloqueo';
  const subtle = window.crypto && window.crypto.subtle;

  /* ------------------------------------------------------- BASE64URL --- */

  const aB64url = (buffer) =>
    btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const deB64url = (texto) => {
    const b64 = texto.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((texto.length + 3) % 4);
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  };

  /* ------------------------------------------------------ ALMACÉN --- */

  const credenciales = () => {
    try {
      const lista = JSON.parse(S.storage.get(CRED_KEY) || '[]');
      return Array.isArray(lista) ? lista : [];
    } catch (_) {
      return [];
    }
  };

  const guardarCredenciales = (lista) => S.storage.set(CRED_KEY, JSON.stringify(lista));

  /*
     `alSalir` — bloquear al salir de la aplicación, no solo por inactividad.

     El caso que resuelve es este: un camarero deja la tablet en la barra con
     la app abierta y se va a la cocina. Cualquiera que la coja es él: puede
     cobrar, anular ventas o mirar nóminas. El bloqueo por inactividad tarda
     minutos en saltar, y en una barra cinco minutos es una eternidad.

     Aviso importante y honesto: **el navegador no distingue apagar la pantalla
     de cambiar de aplicación.** Las dos cosas llegan como el mismo aviso
     («esta página ya no se ve»), y no hay ninguna forma de saber cuál fue.
     Por eso existe `margenSegundos`: si se vuelve antes de ese margen, no se
     bloquea. Apagar la pantalla un momento para mirar quién llama no molesta;
     dejar la tablet en la barra y marcharse, sí bloquea.

     Va a diez segundos por defecto porque es lo que tarda una interrupción de
     verdad. Quien quiera que sea inmediato, lo pone a cero.
  */
  const CONFIG_DEFECTO = { activo: false, inactividadMin: 5, alSalir: true, margenSegundos: 10 };

  const config = () => {
    try {
      return { ...CONFIG_DEFECTO, ...(JSON.parse(S.storage.get(CONFIG_KEY) || '{}') || {}) };
    } catch (_) {
      return { ...CONFIG_DEFECTO };
    }
  };

  const guardarConfig = (cambios) => {
    const nueva = { ...config(), ...cambios };
    S.storage.set(CONFIG_KEY, JSON.stringify(nueva));
    return nueva;
  };

  /** ¿Este aparato tiene lector de huella o cámara de cara utilizables? */
  async function biometriaDisponible() {
    if (!window.PublicKeyCredential || !subtle) return false;
    try {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (_) {
      return false;
    }
  }

  /* ----------------------------------------------------- REGISTRAR --- */

  /**
   * Registra la huella o la cara de un empleado en esta tablet.
   *
   * `etiqueta` es de quién es (para poder quitarla luego). Devuelve la
   * credencial guardada, o lanza un error con motivo si el usuario cancela o
   * el aparato no puede.
   */
  async function registrarBiometria(etiqueta) {
    if (!(await biometriaDisponible())) {
      throw new Error('Este aparato no tiene lector de huella ni cámara compatible.');
    }

    const reto = window.crypto.getRandomValues(new Uint8Array(32));
    const userId = window.crypto.getRandomValues(new Uint8Array(16));

    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: reto,
        rp: { name: 'SynkraOS', id: location.hostname || undefined },
        user: { id: userId, name: etiqueta || 'Empleado', displayName: etiqueta || 'Empleado' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256, por si el aparato solo hace ese
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform', // el chip del propio aparato, no una llave USB
          userVerification: 'required', // exige huella o cara, no vale solo el PIN del sistema
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    });

    if (!cred) throw new Error('No se registró la huella.');

    const spki = cred.response.getPublicKey ? cred.response.getPublicKey() : null;
    const alg = cred.response.getPublicKeyAlgorithm ? cred.response.getPublicKeyAlgorithm() : -7;
    if (!spki) throw new Error('Este navegador es demasiado antiguo para el bloqueo por huella.');

    const registro = {
      id: aB64url(cred.rawId),
      publicKey: aB64url(spki),
      alg,
      etiqueta: etiqueta || 'Empleado',
      // De quién es esta huella.
      //
      // Para desbloquear la tablet da igual —cualquiera de las registradas
      // vale, que es lo que se quiere en un mostrador—, pero para confirmar
      // «soy yo» antes de tocar una cuenta NO da igual: sin esto, la huella
      // de la cajera servía para cambiarle el correo al dueño en su sesión
      // abierta. Ver `abrirConBiometria(soloDe)`.
      dueño: Store.user?.id || null,
      createdAt: new Date().toISOString(),
    };
    const lista = credenciales();
    lista.push(registro);
    guardarCredenciales(lista);
    guardarConfig({ activo: true });
    Store.logAction('bloqueo_alta', `Huella/cara registrada: ${etiqueta || 'Empleado'}`);
    return registro;
  }

  /** Quita una huella o cara registrada. */
  function quitarBiometria(id) {
    const lista = credenciales().filter((c) => c.id !== id);
    guardarCredenciales(lista);
    if (!lista.length && !tienePin()) guardarConfig({ activo: false });
    Store.logAction('bloqueo_baja', 'Huella/cara eliminada');
    return lista;
  }

  /* -------------------------------------------------- VERIFICACIÓN --- */

  const algoritmoDe = (alg) =>
    alg === -257
      ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
      : { name: 'ECDSA', namedCurve: 'P-256' };

  const verificaAlg = (alg) => (alg === -257 ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' });

  /** ECDSA en WebAuthn viene en DER; WebCrypto lo quiere «crudo» (r||s). */
  function derARaw(der) {
    const d = new Uint8Array(der);
    // SEQUENCE(0x30) len, INTEGER(0x02) lenR r, INTEGER(0x02) lenS s
    let i = 2;
    if (d[1] & 0x80) i = 2 + (d[1] & 0x7f);
    const leerEntero = () => {
      i += 1; // saltar 0x02
      let len = d[i]; i += 1;
      let val = d.slice(i, i + len); i += len;
      // Quitar el 0x00 de signo y rellenar a 32 bytes.
      while (val.length > 32 && val[0] === 0) val = val.slice(1);
      const out = new Uint8Array(32);
      out.set(val, 32 - val.length);
      return out;
    };
    const r = leerEntero();
    const s = leerEntero();
    const raw = new Uint8Array(64);
    raw.set(r, 0);
    raw.set(s, 32);
    return raw;
  }

  /**
   * Pide la huella o la cara y comprueba de verdad que es válida.
   *
   * No se fía de que `navigator.credentials.get` haya resuelto: verifica la
   * firma con la llave pública guardada, que el reto sea el que acabamos de
   * generar (no una respuesta reutilizada), y que el chip haya confirmado a la
   * persona (el bit «user verified»). Si algo de eso falla, no se abre.
   */
  /**
   * @param soloDe  Identificador de usuario. Si viene, solo se aceptan las
   *                huellas suyas. Sin él vale cualquiera de las del aparato.
   *
   * La diferencia importa. Para abrir la tablet vale cualquier huella de las
   * registradas: es un mostrador y la usa quien esté. Para confirmar que eres
   * TÚ antes de tocar tu cuenta, no: ahí hay que exigir la tuya, o la huella
   * de un compañero valdría para cambiarte el correo aprovechando que dejaste
   * la sesión abierta.
   */
  async function abrirConBiometria(soloDe = null) {
    const todas = credenciales();
    const lista = soloDe ? todas.filter((c) => c.dueño === soloDe) : todas;
    if (!lista.length) {
      throw new Error(
        soloDe
          ? 'No tienes ninguna huella tuya registrada en este aparato.'
          : 'No hay ninguna huella registrada en este aparato.'
      );
    }

    const reto = window.crypto.getRandomValues(new Uint8Array(32));
    const retoB64 = aB64url(reto);

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: reto,
        allowCredentials: lista.map((c) => ({ type: 'public-key', id: deB64url(c.id) })),
        userVerification: 'required',
        timeout: 60000,
        rpId: location.hostname || undefined,
      },
    });
    if (!assertion) throw new Error('No se reconoció la huella.');

    const usada = lista.find((c) => c.id === aB64url(assertion.rawId));
    if (!usada) throw new Error('Esa huella no está registrada aquí.');

    const resp = assertion.response;
    const clientData = JSON.parse(new TextDecoder().decode(resp.clientDataJSON));
    if (clientData.type !== 'webauthn.get') throw new Error('Respuesta inesperada.');
    if (clientData.challenge !== retoB64) throw new Error('El reto no coincide (respuesta reutilizada).');

    const authData = new Uint8Array(resp.authenticatorData);
    // Byte 32 son las banderas; el bit 2 (0x04) es «usuario verificado».
    const userVerified = (authData[32] & 0x04) === 0x04;
    if (!userVerified) throw new Error('El aparato no confirmó tu huella o cara.');

    // Se firma sobre authenticatorData || SHA-256(clientDataJSON).
    const hashCliente = await subtle.digest('SHA-256', resp.clientDataJSON);
    const firmado = new Uint8Array(authData.length + 32);
    firmado.set(authData, 0);
    firmado.set(new Uint8Array(hashCliente), authData.length);

    const clave = await subtle.importKey('spki', deB64url(usada.publicKey), algoritmoDe(usada.alg), false, ['verify']);
    let firma = new Uint8Array(resp.signature);
    if (usada.alg !== -257) firma = derARaw(firma);

    const ok = await subtle.verify(verificaAlg(usada.alg), clave, firma, firmado);
    if (!ok) throw new Error('La firma de la huella no es válida.');

    Geo.registrarUbicacion('desbloqueo').catch(() => {});
    return { etiqueta: usada.etiqueta };
  }

  /* --------------------------------------------------------- PIN --- */

  const tienePin = () => Boolean(S.storage.get(PIN_KEY));

  function ponerPin(pin) {
    if (!/^\d{4,8}$/.test(String(pin))) throw new Error('El PIN debe tener de 4 a 8 números.');
    // Se guarda solo la huella del PIN, encadenada con la semilla del aparato.
    S.storage.set(PIN_KEY, S.sha256Hex(`pin|${Store.semilla()}|${pin}`));
    guardarConfig({ activo: true });
    Store.logAction('bloqueo_pin', 'PIN de bloqueo establecido');
  }

  function quitarPin() {
    S.storage.remove(PIN_KEY);
    if (!credenciales().length) guardarConfig({ activo: false });
  }

  /**
   * Clave propia del PIN dentro del contador de intentos que ya usa el
   * acceso. No es un email de nadie: es un hueco aparte para que los fallos
   * del PIN no gasten los intentos de la cuenta, pero sí sumen al freno del
   * aparato, que `loginBlockedMinutes` mira siempre.
   */
  const CLAVE_PIN = '__pin_bloqueo__';

  /**
   * Abre con el PIN, con el mismo freno escalado que el acceso normal.
   *
   * El freno faltaba, y era grave: un PIN de cuatro números son diez mil
   * combinaciones, que un script prueba en segundos. Justo la pantalla que
   * protege la tablet cuando el encargado la deja encima de la barra era la
   * única sin límite de intentos, mientras el formulario de acceso sí lo
   * tenía.
   *
   * Devuelve `true` si abre. Si está frenado lanza, para que quien llame
   * tenga que enseñar el motivo en vez de decir «PIN incorrecto» y dejar al
   * dueño probando sin entender por qué no entra.
   */
  function abrirConPin(pin) {
    const guardado = S.storage.get(PIN_KEY);
    if (!guardado) throw new Error('No hay PIN configurado.');

    const frenado = Store.loginBlockedMinutes(CLAVE_PIN);
    if (frenado > 0) {
      throw new Error(
        `Demasiados intentos. Prueba dentro de ${frenado} ${frenado === 1 ? 'minuto' : 'minutos'}, ` +
          'o entra con tu contraseña.'
      );
    }

    const prueba = S.sha256Hex(`pin|${Store.semilla()}|${pin}`);
    // Comparación de tiempo constante.
    let diff = prueba.length === guardado.length ? 0 : 1;
    for (let i = 0; i < prueba.length && i < guardado.length; i += 1) {
      diff |= prueba.charCodeAt(i) ^ guardado.charCodeAt(i);
    }

    if (diff !== 0) {
      Store.recordLoginAttempt(CLAVE_PIN, false);
      return false;
    }

    Store.recordLoginAttempt(CLAVE_PIN, true);
    Geo.registrarUbicacion('desbloqueo').catch(() => {});
    return true;
  }

  /* ------------------------------------------------------- ESTADO --- */

  const bloqueoActivo = () => config().activo && (credenciales().length > 0 || tienePin());

  return {
    biometriaDisponible,
    registrarBiometria,
    quitarBiometria,
    abrirConBiometria,
    credenciales,
    tienePin,
    ponerPin,
    quitarPin,
    abrirConPin,
    bloqueoActivo,
    config,
    guardarConfig,
  };
})();
