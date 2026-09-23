/* ==========================================================================
   SynkraOS · auth.js
   Pantalla de acceso, verificación de credenciales y primer inicio de sesión.

   Mejora de usabilidad: el código de negocio ya no se pide de entrada. Se
   deduce del email y solo se solicita si ese email existe en varios negocios.
   ========================================================================== */

const Auth = (() => {
  'use strict';

  const { $, el, esc } = S;

  let onAuthenticated = () => {};
  let pendingPasswordUser = null; // usuario en flujo de "primer acceso"
  // Negocio cuya licencia bloqueó el acceso. Hace falta al importar una
  // licencia nueva: es contra este contra el que hay que comprobarla.
  let negocioBloqueado = null;

  /* --------------------------------------------------------- CREDENCIALES */

  /**
   * Comprueba la contraseña de un usuario y migra al vuelo las contraseñas
   * antiguas guardadas en claro (esquema v1) al formato con hash + sal.
   */
  async function checkPassword(user, password) {
    if (user.passwordHash) {
      return Store.verifyPassword(password, user.salt, user.passwordHash);
    }
    if (user.legacyPassword !== undefined && user.legacyPassword !== '') {
      if (user.legacyPassword !== password) return false;
      const { salt, hash } = await Store.hashPassword(password);
      user.salt = salt;
      user.passwordHash = hash;
      delete user.legacyPassword;
      Store.guardarYa();
      return true;
    }
    return false;
  }

  /** Usuarios de negocio que coinciden con un email (puede haber varios). */
  function findBusinessUsers(email) {
    const needle = S.normalize(email);
    return Store.data.users.filter((user) => S.normalize(user.email) === needle);
  }

  /* --------------------------------------------------------------- LOGIN -- */

  function setError(message) {
    const node = $('#login-error');
    if (!node) return;
    node.textContent = message || '';
    node.classList.toggle('is-visible', Boolean(message));
  }

  function setBusy(isBusy) {
    const button = $('#login-submit');
    if (!button) return;
    button.disabled = isBusy;
    button.classList.toggle('is-busy', isBusy);
    button.textContent = isBusy ? 'Comprobando…' : 'Entrar';
  }

  /*
     Un solo mensaje para «ese correo no existe» y «esa contraseña está mal».

     Antes se distinguían, y eso le regala media respuesta a quien prueba: con
     el mensaje de «no existe ninguna cuenta» se puede ir tanteando correos
     hasta dar con los que sí valen, y solo entonces empezar con las
     contraseñas. Diciendo lo mismo en los dos casos hay que adivinar las dos
     cosas a la vez.

     El precio es que a quien se equivoca de correo se le ayuda menos. Por eso
     el mensaje menciona las dos posibilidades: quien se ha equivocado de
     verdad sabe qué mirar, y quien está probando no saca nada.
  */
  const CREDENCIALES_MAL = 'El email o la contraseña no son correctos. Revisa los dos.';

  /*
     Un momento de espera en cada fallo.

     Sin esto, cada intento tarda milisegundos y se pueden encadenar todos los
     que quepan antes de que salte el bloqueo. Medio segundo no lo nota quien
     se ha equivocado escribiendo, y a quien va probando le multiplica el
     tiempo por mil.

     Se aplica DESPUÉS de apuntar el fallo, no antes, para que cerrar la
     pestaña a mitad no sirva para saltárselo.
  */
  const castigo = () => new Promise((listo) => setTimeout(listo, 600));

  /**
   * El segundo paso, cuando la cuenta lo tiene puesto.
   *
   * Va DESPUÉS de dar la contraseña por buena, nunca antes: preguntar el
   * código a quien no ha acertado la contraseña le estaría diciendo que ese
   * correo existe y que además tiene verificación, que es justo lo que no
   * queremos regalar.
   *
   * Devuelve `true` si puede pasar. Si el usuario cierra el cuadro, no pasa:
   * quedarse a medias no es entrar.
   */
  async function superaDosPasos(user) {
    const estado = Dosfactores.estadoDe(user);
    if (!estado.activo) return true;

    const quedan = Dosfactores.respaldosDisponibles(user);
    const valores = await S.formModal({
      title: 'Verificación en dos pasos',
      subtitle: 'Escribe el código de seis cifras de tu aplicación de autenticación.',
      size: 'sm',
      submitLabel: 'Entrar',
      fields: [
        {
          // El nombre del campo distingue este cuadro del de activarla en
          // Ajustes. Los borradores de formulario se guardan por título y
          // campo, así que llamándose los dos `codigo` compartían borrador: un
          // código caducado de un intento de acceso abandonado aparecía escrito
          // al ir a activar la verificación, y daba un error incomprensible.
          name: 'codigoAcceso', label: 'Código', type: 'text', required: true, autofocus: true,
          placeholder: '000000',
          hint: `Si has perdido el móvil, escribe aquí uno de tus códigos de respaldo (te quedan ${quedan}).`,
        },
      ],
    });
    if (!valores) return false;

    const resultado = await Dosfactores.comprobarEntrada(user, valores.codigoAcceso);
    if (!resultado.ok) {
      Store.recordLoginAttempt(user.email, false);
      await castigo();
      setError('El código no es correcto o ya ha caducado. Mira el que sale ahora en tu móvil.');
      return false;
    }

    // Un código de respaldo vale una sola vez. Se marca gastado en cuanto se
    // usa, y se avisa de cuántos quedan: enterarse de que no queda ninguno el
    // día que se pierde el móvil es demasiado tarde.
    if (resultado.tipo === 'respaldo') {
      user.dosFactores.gastados = [...(user.dosFactores.gastados || []), resultado.huella];
      Store.guardarYa();
      S.toast(
        resultado.quedan > 0
          ? `Código de respaldo usado. Te quedan ${resultado.quedan}.`
          : 'Has usado el último código de respaldo. Genera códigos nuevos desde Ajustes.',
        resultado.quedan > 2 ? 'info' : 'warning',
        7000
      );
    }
    return true;
  }

  async function handleLogin(event) {
    event.preventDefault();
    setError('');

    const email = $('#login-email').value.trim();
    const password = $('#login-password').value;
    const businessCode = ($('#login-business-code')?.value || '').trim().toUpperCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setError('Introduce un email válido.');
      return;
    }

    const blockedMinutes = Store.loginBlockedMinutes(email);
    if (blockedMinutes > 0) {
      setError(
        `Demasiados intentos fallidos. Vuelve a probar en ${blockedMinutes} min. ` +
          'Si no recuerdas la contraseña, pídele a tu responsable que te la restablezca.'
      );
      return;
    }

    setBusy(true);
    try {
      // 1) Equipo Synkra (acceso global, sin código de negocio).
      const synkraUser = Store.data.synkraUsers.find((user) => S.normalize(user.email) === S.normalize(email));
      if (synkraUser) {
        // Primer acceso también para el equipo de Synkra. Una instalación
        // nueva trae la cuenta del propietario SIN contraseña puesta —así no
        // hay ninguna de fábrica que se pueda filtrar—, y la crea él la
        // primera vez que entra. Sin esto, esa cuenta no podría entrar nunca.
        if (synkraUser.mustSetPassword || (!synkraUser.passwordHash && !synkraUser.legacyPassword)) {
          await castigo();
          pendingPasswordUser = { user: synkraUser, business: null };
          showSetPasswordForm(synkraUser);
          return;
        }
        if (!(await checkPassword(synkraUser, password))) {
          Store.recordLoginAttempt(email, false);
          await castigo();
          setError(CREDENCIALES_MAL);
          return;
        }
        if (!(await superaDosPasos(synkraUser))) return;

        // Ya la ha estrenado: a partir de ahora es su cuenta, y una
        // actualización de la app no puede volver a sembrarla encima.
        Store.estrenarCuentaSembrada(synkraUser);

        Store.recordLoginAttempt(email, true);
        Store.user = synkraUser;
        Store.business = null;
        Store.saveSession();
        Store.logAction('login', 'Acceso de administrador Synkra');
        Store.guardarYa();
        onAuthenticated();
        return;
      }

      // 2) Usuario de negocio.
      let candidates = findBusinessUsers(email);
      if (!candidates.length) {
        Store.recordLoginAttempt(email, false);
        await castigo();
        setError(CREDENCIALES_MAL);
        return;
      }

      /*
         Las salidas de aquí abajo confirman que el email existe. El mensaje
         concreto se conserva a propósito —a un empleado con la cuenta
         desactivada hay que decirle eso, no «credenciales mal»—, pero todas
         pasan por `castigo()`, que es lo que impedía probar correos.

         Sin la espera, esta pantalla era una lista de clientes: se metían mil
         emails, se miraba cuáles daban un mensaje distinto, y ya se sabía
         quién usa SynkraOS. Las que además son un callejón sin salida cuentan
         como intento fallido; las que son un paso intermedio legítimo, solo
         esperan.
      */
      if (candidates.length > 1) {
        if (!businessCode) {
          await castigo();
          revealBusinessCodeField();
          setError('Ese email pertenece a varios negocios. Indica el código para continuar.');
          return;
        }
        candidates = candidates.filter((user) => {
          const business = Store.data.businesses.find((item) => item.id === user.businessId);
          return business && business.code.toUpperCase() === businessCode;
        });
        if (!candidates.length) {
          Store.recordLoginAttempt(email, false);
          await castigo();
          setError('El código de negocio no corresponde a esa cuenta.');
          return;
        }
      }

      const user = candidates[0];
      const business = Store.data.businesses.find((item) => item.id === user.businessId);
      if (!business) {
        Store.recordLoginAttempt(email, false);
        await castigo();
        setError('El negocio asociado a esta cuenta ya no existe.');
        return;
      }
      if (user.status === 'inactivo') {
        Store.recordLoginAttempt(email, false);
        await castigo();
        setError('Esta cuenta está desactivada. Contacta con tu responsable.');
        return;
      }

      // Primer acceso: la cuenta aún no tiene contraseña definida. Espera
      // como las demás salidas, para que no se distinga por lo rápida.
      if (user.mustSetPassword || (!user.passwordHash && !user.legacyPassword)) {
        await castigo();
        pendingPasswordUser = { user, business };
        showSetPasswordForm(user);
        return;
      }

      if (!(await checkPassword(user, password))) {
        Store.recordLoginAttempt(email, false);
        await castigo();
        setError(CREDENCIALES_MAL);
        return;
      }

      if (!(await superaDosPasos(user))) return;

      // La licencia se comprueba tras validar las credenciales: así el usuario
      // sabe que su contraseña es correcta y que el problema es la licencia.
      const licencia = await License.status(business.id);
      if (!licencia.valid) {
        Store.recordLoginAttempt(email, true);
        showLicenseScreen(licencia, business);
        return;
      }

      Store.recordLoginAttempt(email, true);
      Store.user = user;
      Store.business = business;
      // El plan de la licencia recorta los módulos visibles. Se aplica antes
      // de construir el menú, que se genera a partir de `Store.hasModule`.
      Store.grant = License.grantOf(licencia.license);
      Store.ensureBusinessData(business.id);
      Store.saveSession();
      Store.logAction('login', `Acceso a ${business.name}`);
      Store.guardarYa();

      if (licencia.daysLeft !== null && licencia.daysLeft !== undefined && licencia.daysLeft <= 15) {
        S.toast(`Tu licencia caduca en ${licencia.daysLeft} días. Contacta con Synkra para renovarla.`, 'warning', 8000);
      }
      onAuthenticated();
    } catch (error) {
      console.error('[SynkraOS] Error durante el acceso:', error);
      setError('Se produjo un error inesperado al iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  function revealBusinessCodeField() {
    const field = $('#login-business-field');
    if (field) field.hidden = false;
  }

  /* ------------------------------------------------------ PRIMER ACCESO -- */

  function showSetPasswordForm(user) {
    $('#login-form').hidden = true;
    $('#set-password-form').hidden = false;
    $('#set-password-intro').textContent = `Hola ${user.name}. Es tu primer acceso: crea una contraseña para tu cuenta.`;
    $('#set-password').focus();
  }

  function hideSetPasswordForm() {
    $('#set-password-form').hidden = true;
    $('#login-form').hidden = false;
    pendingPasswordUser = null;
  }

  async function handleSetPassword(event) {
    event.preventDefault();
    const errorNode = $('#set-password-error');
    const password = $('#set-password').value;
    const confirmation = $('#set-password-confirm').value;

    const fail = (message) => {
      errorNode.textContent = message;
      errorNode.classList.add('is-visible');
    };
    errorNode.classList.remove('is-visible');

    if (password.length < 8) return fail('La contraseña debe tener al menos 8 caracteres.');
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return fail('Combina letras y números.');
    if (password !== confirmation) return fail('Las contraseñas no coinciden.');
    if (!pendingPasswordUser) return fail('La sesión ha caducado. Vuelve a introducir tu email.');

    const { user, business } = pendingPasswordUser;
    const { salt, hash } = await Store.hashPassword(password);
    user.salt = salt;
    user.passwordHash = hash;
    user.mustSetPassword = false;
    delete user.legacyPassword;
    // Estrenar la contraseña ES usar la cuenta: a partir de aquí ya no es «la
    // que puso la instalación y nadie ha tocado». Sin esto, la cuenta del
    // propietario seguía marcada como recién sembrada hasta un segundo acceso,
    // y una actualización que cambiara el correo del dueño en esa ventana la
    // habría borrado —con la contraseña que se acaba de crear dentro—. El
    // acceso normal ya lo hacía (más abajo); el primer acceso, no.
    Store.estrenarCuentaSembrada(user);
    /* Que la contraseña recién estrenada viaje a las demás tablets. Sin esto,
       el empleado la crea en la tablet de la barra y en la de la sala se la
       vuelven a pedir — con la misma cuenta y sin entender por qué. Solo se
       comparte lo que ya se guardaba: el hash PBKDF2 y su semilla, nunca la
       contraseña. */
    if (user.businessId) Store.touch('users', user, user.businessId);

    // La licencia se comprueba también aquí, igual que en el acceso normal.
    // Faltaba, y era la puerta de atrás del producto: estrenando contraseña
    // se entraba sin mirar la licencia, y como `Store.grant` se quedaba sin
    // poner, `hasModule()` decía que sí a todos los módulos del negocio. Un
    // plan básico veía el producto entero, y una licencia caducada entraba.
    //
    // La contraseña ya se ha guardado a estas alturas a propósito: quien la
    // acaba de crear no debería tener que repetirla el día que se renueve la
    // licencia.
    // Sin negocio es una cuenta del equipo de Synkra, que no lleva licencia:
    // la licencia es del negocio del cliente, no de quien lo administra.
    if (business) {
      const licencia = await License.status(business.id);
      Store.guardarYa();
      if (!licencia.valid) {
        hideSetPasswordForm();
        showLicenseScreen(licencia, business);
        return;
      }
      Store.grant = License.grantOf(licencia.license);
      Store.ensureBusinessData(business.id);
    }

    Store.user = user;
    Store.business = business || null;
    Store.logAction('password_set', `Contraseña establecida para ${user.email}`);
    Store.guardarYa();
    Store.saveSession();

    hideSetPasswordForm();
    S.toast('Contraseña creada correctamente. ¡Bienvenido!', 'success');
    onAuthenticated();
  }

  /* -------------------------------------------------------- LICENCIAS --- */

  /** Bloquea el acceso y explica por qué, sin dejar al usuario en un callejón. */
  function showLicenseScreen(estado, business) {
    negocioBloqueado = business || null;
    $('#auth-screen').hidden = true;
    $('#app').hidden = true;
    $('#license-screen').hidden = false;

    $('#license-reason').textContent = License.REASONS[estado.reason] || 'La licencia no se ha podido verificar.';

    const licencia = estado.license;
    const fechaLarga = { day: 'numeric', month: 'long', year: 'numeric' };
    const caducada = estado.reason === 'expired';
    const filas = [
      ['Negocio', business ? business.name : licencia?.businessName || '—'],
      licencia?.plan ? ['Plan', licencia.planLabel || S.capitalize(licencia.plan)] : null,
      licencia?.expiresAt
        ? [caducada ? 'Caducó el' : 'Vigente hasta', S.formatDate(licencia.expiresAt.slice(0, 10), fechaLarga)]
        : null,
      licencia?.devices ? ['Dispositivos', String(licencia.devices)] : null,
    ].filter(Boolean);

    $('#license-details').innerHTML = filas
      .map(([dt, dd]) => `<div><dt>${esc(dt)}</dt><dd>${esc(dd)}</dd></div>`)
      .join('');
  }

  function hideLicenseScreen() {
    $('#license-screen').hidden = true;
    $('#auth-screen').hidden = false;
  }

  /* -------------------------------------------------- CUENTAS DE PRUEBA -- */

  /**
   * Todas las cuentas de demostración, agrupadas por negocio. Están todas a
   * propósito: para enseñar la aplicación hace falta poder saltar de la
   * dirección al empleado sin escribir contraseñas delante del cliente.
   * Se mantienen visibles solo mientras existan los datos de demostración.
   */
  const DEMO_GROUPS = [
    {
      grupo: 'Synkra · nosotros', cuentas: [
        { email: 'synkraos@gmail.com', password: 'admin123', label: 'Álvaro Rodrigo', detail: 'Panel global de negocios', icon: '🛡️' },
        { email: 'santiago@synkra.es', password: 'santiago123', label: 'Santiago López', detail: 'Panel global de negocios', icon: '🛡️' },
        { email: 'nerea@synkra.es', password: 'nerea123', label: 'Nerea Ortiz', detail: 'Panel global de negocios', icon: '🛡️' },
      ],
    },
    {
      grupo: 'Colegio Santa Isabel · Malabo', cuentas: [
        { email: 'direccion@colegiosantaisabel.gq', password: 'esperanza123', label: 'Esperanza Nsue', detail: 'Dirección · lo ve todo', icon: '🎓' },
        { email: 'tomas@colegiosantaisabel.gq', password: 'tomas123', label: 'Tomás Obiang', detail: 'Tutor · su clase, sin recibos', icon: '📚' },
      ],
    },
    {
      grupo: 'Clínica Bata Salud · Bata', cuentas: [
        { email: 'recepcion@batasalud.gq', password: 'pilar123', label: 'Dra. Pilar Mba', detail: 'Dirección médica', icon: '🩺' },
      ],
    },
    {
      grupo: 'Peluquería Estilo Madrid', cuentas: [
        { email: 'maria@estilomadrid.com', password: 'maria123', label: 'María García', detail: 'Directora', icon: '💇' },
        { email: 'juan@estilomadrid.com', password: 'juan123', label: 'Juan López', detail: 'Estilista · vista de empleado', icon: '👤' },
      ],
    },
    {
      grupo: 'Restaurante La Cocina', cuentas: [
        { email: 'carlos@lacocina.com', password: 'carlos123', label: 'Carlos Ruiz', detail: 'Gerente', icon: '🍽️' },
        { email: 'ana@lacocina.com', password: 'ana123', label: 'Ana Martínez', detail: 'Jefa de sala · vista de empleado', icon: '👤' },
      ],
    },
    {
      grupo: 'Tienda ElectroMadrid', cuentas: [
        { email: 'pedro@electromadrid.com', password: 'pedro123', label: 'Pedro Sánchez', detail: 'Encargado', icon: '🛒' },
        { email: 'laura@electromadrid.com', password: 'laura123', label: 'Laura Díaz', detail: 'Dependienta · vista de empleado', icon: '👤' },
      ],
    },
    {
      grupo: 'Talleres Nervión', cuentas: [
        { email: 'miguel@talleresnervion.com', password: 'miguel123', label: 'Miguel Torres', detail: 'Jefe de taller', icon: '🔧' },
        { email: 'ivan@talleresnervion.com', password: 'ivan123', label: 'Iván Prieto', detail: 'Mecánico · vista de empleado', icon: '👤' },
      ],
    },
  ];

  function renderDemoAccounts() {
    const container = $('#demo-accounts');
    if (!container) return;

    // En producción no hay cuentas de ejemplo que ofrecer: se quita el bloque
    // entero para no enseñar botones de demostración a un cliente de verdad.
    const esProduccion = window.SYNKRA_CONFIG && window.SYNKRA_CONFIG.modo === 'produccion';
    if (esProduccion) {
      container.closest('.auth__demo')?.remove();
      return;
    }

    const existe = (email) =>
      findBusinessUsers(email).length || Store.data.synkraUsers.some((u) => u.email === email);

    const grupos = DEMO_GROUPS
      .map((g) => ({ ...g, cuentas: g.cuentas.filter((c) => existe(c.email)) }))
      .filter((g) => g.cuentas.length);

    if (!grupos.length) {
      container.closest('.auth__demo')?.remove();
      return;
    }

    const tarjeta = (demo) => `
      <button type="button" class="demo-card" data-action="auth:demo"
              data-email="${esc(demo.email)}" data-password="${esc(demo.password)}">
        <span class="demo-card__icon" aria-hidden="true">${demo.icon}</span>
        <span class="demo-card__text">
          <span class="demo-card__label">${esc(demo.label)}</span>
          <span class="demo-card__detail">${esc(demo.detail)}</span>
        </span>
      </button>`;

    container.innerHTML = grupos
      .map(
        (g) => `
        <div class="demo-group">
          <p class="demo-group__title">${esc(g.grupo)}</p>
          <div class="demo-group__cards">${g.cuentas.map(tarjeta).join('')}</div>
        </div>`
      )
      .join('');
  }

  /* ---------------------------------------------------------------- INIT -- */

  function init(callbacks = {}) {
    onAuthenticated = callbacks.onAuthenticated || (() => {});

    $('#login-form').addEventListener('submit', handleLogin);
    $('#set-password-form').addEventListener('submit', handleSetPassword);

    S.action('auth:demo', ({ email, password }) => {
      $('#login-email').value = email;
      $('#login-password').value = password;
      setError('');
      $('#login-submit').focus();
    });

    S.action('auth:cancel-password', () => {
      hideSetPasswordForm();
      setError('');
    });

    S.action('auth:toggle-visibility', (_, trigger) => {
      const input = $(`#${trigger.dataset.target}`);
      if (!input) return;
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      trigger.textContent = isHidden ? '🙈' : '👁️';
      trigger.setAttribute('aria-label', isHidden ? 'Ocultar contraseña' : 'Mostrar contraseña');
    });

    S.action('license:back', () => {
      hideLicenseScreen();
      show();
    });

    /** Instala en este dispositivo el JSON de licencia que emite Synkra. */
    S.action('license:import', () => {
      const input = S.el('input', { type: 'file', accept: '.json,application/json' });
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          const licencia = JSON.parse(await S.readFileAsText(file));
          // Se comprueba contra el negocio que está bloqueado, no contra el
          // que dice el propio archivo. Compararlo consigo mismo hacía que el
          // aviso de «esta licencia es de otro negocio» no saltara nunca: se
          // podía instalar la licencia del restaurante en la tablet del
          // colegio, pisar la buena y dejar el aparato sin acceso.
          const contra = negocioBloqueado?.id || Store.business?.id || licencia.businessId;
          const estado = await License.verify(licencia, contra);
          if (!estado.valid) {
            S.toast(License.REASONS[estado.reason] || 'Licencia no válida.', 'error', 6000);
            return;
          }
          License.install(licencia);
          S.toast(`Licencia de ${licencia.businessName} instalada correctamente.`, 'success', 5000);
          hideLicenseScreen();
          show();
        } catch (_) {
          S.toast('El archivo no es una licencia de SynkraOS.', 'error', 5000);
        }
      });
      input.click();
    });

    S.action('auth:logout', async () => {
      const confirmed = await S.confirm({
        title: 'Cerrar sesión',
        message: '¿Seguro que quieres salir de SynkraOS?',
        confirmLabel: 'Cerrar sesión',
      });
      if (!confirmed) return;
      Store.logAction('logout', 'Cierre de sesión');
      // Recargar corta cualquier escritura a medias, así que aquí se espera a
      // que esté todo en el disco antes de irse.
      await Store.vaciarPendiente();
      Store.clearSession();
      window.location.reload();
    });

    renderDemoAccounts();
  }

  function show() {
    $('#auth-screen').hidden = false;
    $('#app').hidden = true;
    hideSetPasswordForm();
    renderDemoAccounts();
    setError('');
    $('#login-form').reset();
  }

  return { init, show, checkPassword, showLicenseScreen };
})();
