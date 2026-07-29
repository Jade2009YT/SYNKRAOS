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
      Store.save();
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
      setError(`Demasiados intentos fallidos. Vuelve a probar en ${blockedMinutes} min.`);
      return;
    }

    setBusy(true);
    try {
      // 1) Equipo Synkra (acceso global, sin código de negocio).
      const synkraUser = Store.data.synkraUsers.find((user) => S.normalize(user.email) === S.normalize(email));
      if (synkraUser) {
        if (!(await checkPassword(synkraUser, password))) {
          Store.recordLoginAttempt(email, false);
          setError('Contraseña incorrecta.');
          return;
        }
        Store.recordLoginAttempt(email, true);
        Store.user = synkraUser;
        Store.business = null;
        Store.saveSession();
        Store.logAction('login', 'Acceso de administrador Synkra');
        Store.save();
        onAuthenticated();
        return;
      }

      // 2) Usuario de negocio.
      let candidates = findBusinessUsers(email);
      if (!candidates.length) {
        Store.recordLoginAttempt(email, false);
        setError('No existe ninguna cuenta con ese email.');
        return;
      }

      if (candidates.length > 1) {
        if (!businessCode) {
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
          setError('El código de negocio no corresponde a esa cuenta.');
          return;
        }
      }

      const user = candidates[0];
      const business = Store.data.businesses.find((item) => item.id === user.businessId);
      if (!business) {
        setError('El negocio asociado a esta cuenta ya no existe.');
        return;
      }
      if (user.status === 'inactivo') {
        setError('Esta cuenta está desactivada. Contacta con tu responsable.');
        return;
      }

      // Primer acceso: la cuenta aún no tiene contraseña definida.
      if (user.mustSetPassword || (!user.passwordHash && !user.legacyPassword)) {
        pendingPasswordUser = { user, business };
        showSetPasswordForm(user);
        return;
      }

      if (!(await checkPassword(user, password))) {
        Store.recordLoginAttempt(email, false);
        setError('Contraseña incorrecta.');
        return;
      }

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
      Store.save();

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

    Store.user = user;
    Store.business = business;
    Store.ensureBusinessData(business.id);
    Store.logAction('password_set', `Contraseña establecida para ${user.email}`);
    Store.save();
    Store.saveSession();

    hideSetPasswordForm();
    S.toast('Contraseña creada correctamente. ¡Bienvenido!', 'success');
    onAuthenticated();
  }

  /* -------------------------------------------------------- LICENCIAS --- */

  /** Bloquea el acceso y explica por qué, sin dejar al usuario en un callejón. */
  function showLicenseScreen(estado, business) {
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
   * Rellena el formulario con una cuenta demo. Se mantiene visible solo
   * mientras existan los datos de demostración originales.
   */
  function renderDemoAccounts() {
    const container = $('#demo-accounts');
    if (!container) return;

    const demos = [
      { email: 'alvaro@synkra.es', password: 'admin123', label: 'Synkra Admin', detail: 'Panel global de negocios', icon: '🛡️' },
      { email: 'direccion@colegiosantaisabel.gq', password: 'esperanza123', label: 'Colegio · Dirección', detail: 'Santa Isabel, Malabo', icon: '🎓' },
      { email: 'tomas@colegiosantaisabel.gq', password: 'tomas123', label: 'Colegio · Tutor', detail: 'Lo que ve un profesor', icon: '📚' },
      { email: 'recepcion@batasalud.gq', password: 'pilar123', label: 'Clínica · Dirección', detail: 'Bata Salud', icon: '🩺' },
      { email: 'maria@estilomadrid.com', password: 'maria123', label: 'Peluquería · Admin', detail: 'Estilo Madrid', icon: '💇' },
      { email: 'carlos@lacocina.com', password: 'carlos123', label: 'Restaurante · Admin', detail: 'La Cocina', icon: '🍽️' },
      { email: 'miguel@talleresnervion.com', password: 'miguel123', label: 'Taller · Admin', detail: 'Vehículos y órdenes', icon: '🔧' },
      { email: 'ana@lacocina.com', password: 'ana123', label: 'Restaurante · Empleada', detail: 'Vista de empleado', icon: '👤' },
    ];

    const available = demos.filter((demo) => findBusinessUsers(demo.email).length || Store.data.synkraUsers.some((u) => u.email === demo.email));
    if (!available.length) {
      container.closest('.auth__demo')?.remove();
      return;
    }

    container.innerHTML = available
      .map(
        (demo) => `
        <button type="button" class="demo-card" data-action="auth:demo"
                data-email="${esc(demo.email)}" data-password="${esc(demo.password)}">
          <span class="demo-card__icon" aria-hidden="true">${demo.icon}</span>
          <span class="demo-card__text">
            <span class="demo-card__label">${esc(demo.label)}</span>
            <span class="demo-card__detail">${esc(demo.detail)}</span>
          </span>
        </button>`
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
          const estado = await License.verify(licencia, licencia.businessId);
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
      Store.save();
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
