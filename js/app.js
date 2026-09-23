/* ==========================================================================
   SynkraOS · app.js
   Arranque, navegación y manejadores de acciones.

   Ninguna acción se declara con `onclick` en el HTML: todo pasa por
   `S.action(nombre, fn)` y delegación de eventos, así que los identificadores
   viajan como datos (`data-id`) y nunca como código interpolado.
   ========================================================================== */

(() => {
  'use strict';

  const { $, esc, money } = S;

  /**
   * Código de la moneda del negocio, para las etiquetas de los formularios.
   *
   * Se pide en el momento de dibujar y no se guarda en una constante: la
   * moneda cambia al abrir otro negocio, y una etiqueta que se hubiera
   * quedado con el símbolo del anterior pediría euros donde se cobran francos.
   *
   * Solo lo usan las pantallas del negocio. La tarifa de Synkra, sus facturas
   * y sus nóminas siguen en euros a propósito: eso lo factura Synkra desde
   * España, no el cliente desde su local.
   */
  const moneda = () => S.monedaDelNegocio().codigo;

  let currentView = null;
  let clockTimer = null;

  /* ------------------------------------------------------------ ARRANQUE -- */

  document.addEventListener('DOMContentLoaded', init);

  /**
   * La versión del pie, sacada de la configuración.
   *
   * Estaba escrita a mano en el HTML y se había quedado dos versiones atrás:
   * la aplicación decía «v2.4» ejecutando la 2.6. Eso no es un detalle
   * estético — cuando un cliente llama, lo primero que se le pregunta es qué
   * versión tiene, y si la pantalla miente se diagnostica sobre datos falsos.
   */
  function ponerVersion() {
    const nodo = document.querySelector('.sidebar__version');
    if (!nodo) return;
    const config = window.SYNKRA_CONFIG || {};
    const sufijo = config.modo === 'demo' ? ' · demo' : '';
    nodo.textContent = `SynkraOS v${config.version || '?'}${sufijo}`;
  }

  async function init() {
    S.bindDelegation();
    registerActions();
    applyTheme(Store.getPrefs().theme || 'dark');
    aplicarColor(Store.getPrefs().color);
    ponerVersion();

    await Store.cargar();

    // Si ya hay otra ventana de SynkraOS abierta, esta no puede escribir: las
    // dos tienen el almacén entero en memoria y la última en guardar borraría
    // el trabajo de la otra sin decir nada.
    if (!Store.pedirTurno()) avisarSegundaVentana();
    Store.alPerderTurno(avisarSegundaVentana);
    window.addEventListener('pagehide', () => Store.soltarTurno());

    // Primer arranque. En demo se siembra el colegio de ejemplo y las cuentas
    // de prueba; en producción se arranca limpio y se guía al dueño para crear
    // su negocio. `modoDemo` lo decide js/config.js (o `build.mjs --produccion`).
    const vacio = !Store.data.synkraUsers.length && !Store.data.businesses.length;
    if (vacio && modoDemo()) {
      await Store.seedDemoData();
    } else if (vacio) {
      // Instalación de verdad recién puesta: entra únicamente la cuenta del
      // propietario. Los negocios se dan de alta después desde el panel
      // global, uno a uno, con su administrador.
      await Store.sembrarPropietario();
    } else if (!modoDemo() && Store.sembradoCaduco()) {
      // El aparato ya se había instalado, pero nadie llegó a estrenarlo y
      // mientras tanto la app se actualizó. Se pone al día la cuenta sembrada
      // en vez de dejar la vieja, que ya no serviría para entrar. Solo ocurre
      // si no hay absolutamente nada montado: ver `sembradoCaduco`.
      await Store.sembrarPropietario();
    }

    // Pedirle al navegador que no borre nada cuando el disco vaya justo, y
    // preguntarle cuánto sitio da. No se espera: la app arranca igual y el
    // panel de espacio se dibuja después, cuando se entra en Ajustes.
    Store.medirCapacidad();
    protegerCierre();

    // Si el navegador prohíbe el almacenamiento (navegación privada estricta,
    // cookies bloqueadas, iframe con origen opaco), la app funciona igual
    // durante la sesión pero no guarda nada. Mejor decirlo que perder el
    // trabajo del día sin avisar.
    if (!S.storage.available && !Store.almacenGrande) {
      setTimeout(() => {
        S.toast(
          'Este navegador no permite guardar datos: puedes probar la app, pero los cambios se perderán al cerrar.',
          'warning',
          9000
        );
      }, 1600);
    }

    Auth.init({ onAuthenticated: enterApp });

    /*
       El asistente de primera vez es para quien se instala SynkraOS por su
       cuenta y monta un solo negocio: pide nombre, sector y cuenta del dueño,
       y arranca ahí mismo.

       No se usa cuando ya hay una cuenta de propietario sembrada, que es lo
       normal en las instalaciones que entrega Synkra: ahí se entra con esa
       cuenta y los negocios se dan de alta desde el panel global, cada uno
       con su administrador. Poner el asistente delante en ese caso obligaría
       a inventarse un negocio antes de poder hacer nada.
    */
    if (vacio && !modoDemo() && !Store.data.synkraUsers.length) {
      // El splash se quita ANTES del asistente: si no, tapa el formulario
      // (el asistente espera a que se rellene, así que nada de después corre).
      hideSplash();
      await asistentePrimeraVez();
      startClock();
      registerServiceWorker();
      return;
    }

    // El bloqueo del aparato va ANTES que nada: si esta tablet está bloqueada
    // por huella o cara, no se enseña ni la pantalla de acceso hasta que se
    // desbloquee. Es lo que protege una tablet robada.
    if (Seguridad.bloqueoActivo()) {
      await pantallaBloqueo();
    }

    const sesion = await resumeSession();
    if (sesion === 'ok') enterApp();
    else if (sesion === 'none') Auth.show(); // 'blocked' ya muestra la licencia

    startClock();
    vigilarInactividad();
    hideSplash();
    registerServiceWorker();
  }

  /**
   * Tapa la aplicación entera porque la dirección ha bloqueado este aparato.
   *
   * No se cierra la sesión ni se borra nada: un bloqueo puede ser temporal —un
   * empleado de baja, una tablet que se presta— y quitarlo tiene que devolver
   * el aparato tal como estaba, sin volver a configurarlo.
   *
   * Se queda mirando: en cuanto la dirección retira la orden y esa retirada
   * llega por sincronización, la pantalla se va sola. Nadie tiene que ir hasta
   * la tablet a tocarla.
   */
  function pantallaBloqueado() {
    if ($('#pantalla-bloqueado')) return;

    const capa = S.el('div', { class: 'bloqueado', id: 'pantalla-bloqueado' });
    capa.innerHTML = `
      <div class="bloqueado__caja">
        <div class="bloqueado__icono" aria-hidden="true">🔒</div>
        <h1 class="bloqueado__titulo">Aparato bloqueado</h1>
        <p class="bloqueado__texto">
          La dirección ha bloqueado esta tablet. Los datos siguen aquí y no se ha perdido nada.
        </p>
        <p class="bloqueado__texto bloqueado__texto--dim">
          Se desbloquea desde el panel de dispositivos. En cuanto se haga, esta pantalla
          desaparecerá sola.
        </p>
      </div>`;
    document.body.append(capa);

    const vigilar = setInterval(() => {
      if (!Geo.estoyBloqueado()) {
        clearInterval(vigilar);
        capa.remove();
        S.toast('La dirección ha desbloqueado este aparato.', 'success', 6000);
      }
    }, 5000);
  }

  /**
   * Synkra pide hacer algo en este aparato para ayudar. Se pregunta primero.
   *
   * Este cartel es el producto, no un trámite. Es la diferencia entre «Synkra
   * puede entrar en nuestras tablets» y «Synkra nos pide permiso y lo vemos en
   * pantalla», y esa segunda frase es la que deja tranquila a una clínica.
   *
   * Por eso el texto dice EXACTAMENTE qué se va a hacer, sin adornos, y por
   * eso rechazar es tan fácil como aceptar: un permiso que cuesta rechazar no
   * es un permiso.
   */
  async function atenderSoporte(orden) {
    const QUE_HACE = {
      diagnostico: {
        titulo: 'Synkra pide un parte de estado',
        que: 'Se enviará cómo está esta tablet: versión, espacio libre, si está sincronizando y cuántos registros hay.',
        no: 'No se envía ningún dato del negocio: ni clientes, ni pacientes, ni alumnos, ni importes.',
        boton: 'Enviar el parte',
      },
      resincronizar: {
        titulo: 'Synkra pide sincronizar ahora',
        que: 'Se enviará al servidor lo que este aparato tenga pendiente y se traerá lo que haya nuevo.',
        no: 'No se borra nada. Es lo mismo que hace la app sola cada poco, pero ahora.',
        boton: 'Sincronizar',
      },
      'vaciar-cache': {
        titulo: 'Synkra pide recargar la aplicación',
        que: 'Se vaciará la copia guardada de la aplicación y se volverá a cargar. Tarda unos segundos.',
        no: 'Los datos del negocio NO se tocan: siguen guardados en este aparato.',
        boton: 'Recargar',
      },
    };
    const texto = QUE_HACE[orden];
    if (!texto) return;

    const permitido = await S.confirm({
      title: texto.titulo,
      message: `${texto.que}\n\n${texto.no}`,
      confirmLabel: texto.boton,
      cancelLabel: 'Ahora no',
    });

    if (!permitido) {
      Geo.responder(false);
      Store.logAction('soporte_rechazado', `Se ha rechazado: ${Geo.ORDENES[orden]}`);
      Store.save();
      return;
    }

    Store.logAction('soporte_permitido', `Se ha permitido: ${Geo.ORDENES[orden]}`);

    try {
      if (orden === 'diagnostico') {
        Geo.responder(true, await Diagnostico.parteDeEstado());
        S.toast('Parte enviado a Synkra.', 'success');
        return;
      }

      if (orden === 'resincronizar') {
        const antes = Sync.estado().pendientes;
        await Sync.ahora();
        const despues = Sync.estado().pendientes;
        Geo.responder(true, { hecho: 'resincronizar', pendientesAntes: antes, pendientesDespues: despues });
        S.toast('Sincronizado.', 'success');
        return;
      }

      if (orden === 'vaciar-cache') {
        // La respuesta se apunta ANTES de recargar, no después: al recargar,
        // este código deja de existir a media frase y el acuse no llegaría
        // nunca. En el panel parecería una orden perdida.
        Geo.responder(true, { hecho: 'vaciar-cache' });
        await Sync.ahora().catch(() => {});
        if (window.caches) {
          const nombres = await caches.keys();
          await Promise.all(nombres.map((n) => caches.delete(n)));
        }
        window.location.reload();
      }
    } catch (e) {
      // Que falle la reparación no puede dejar la orden colgada para siempre:
      // el panel tiene que ver que se intentó y que salió mal.
      Geo.responder(true, { error: Diagnostico.limpiar(e?.message || 'No se pudo completar') });
      S.toast('No se ha podido completar lo que pedía Synkra.', 'error');
    }
  }

  /** ¿Esta instalación es la de pruebas (con datos de ejemplo)? */
  const modoDemo = () => (window.SYNKRA_CONFIG ? window.SYNKRA_CONFIG.modo : 'demo') !== 'produccion';

  /* --------------------------------------------- PRIMERA VEZ ---- */

  /**
   * Asistente de primer arranque en producción.
   *
   * Cuatro datos y el negocio queda montado: nombre, sector, y la cuenta del
   * dueño. Nada de datos de ejemplo. Al terminar, el dueño entra directamente.
   */
  async function asistentePrimeraVez() {
    $('#auth-screen').hidden = true;
    $('#app').hidden = true;

    let values = null;
    while (!values) {
      values = await S.formModal({
        title: 'Bienvenido a SynkraOS',
        subtitle: 'Vamos a configurar tu negocio. Solo se hace una vez.',
        size: 'lg',
        dismissable: false,
        fields: [
          { name: 'name', label: 'Nombre del negocio', type: 'text', required: true, placeholder: 'Ej. Colegio Santa Isabel' },
          {
            name: 'type', label: '¿A qué se dedica?', type: 'select', required: true,
            options: Object.entries(Store.BUSINESS_TYPES).map(([value, meta]) => ({ value, label: `${meta.icon} ${meta.label}` })),
          },
          { name: 'address', label: 'Dirección', type: 'text', placeholder: 'Ciudad, país' },
          { name: 'phone', label: 'Teléfono', type: 'tel', width: 'half' },
          { name: 'adminName', label: 'Tu nombre (dueño)', type: 'text', required: true, width: 'half', placeholder: 'Ej. Álvaro' },
          { name: 'email', label: 'Tu correo (será tu usuario)', type: 'email', required: true },
          { name: 'password', label: 'Contraseña', type: 'password', required: true, hint: 'Mínimo 6 caracteres' },
          { name: 'password2', label: 'Repite la contraseña', type: 'password', required: true },
        ],
        values: { type: 'colegio' },
        submitLabel: 'Crear mi negocio',
        onValidate: (d) => {
          if (String(d.password).length < 6) return { password: 'Mínimo 6 caracteres' };
          if (d.password !== d.password2) return { password2: 'Las contraseñas no coinciden' };
          return null;
        },
      });
    }

    const modules = Store.BUSINESS_PRESETS[values.type] || [];
    const code = Store.nextBusinessCode(values.type);
    const business = Store.normalizeBusiness({
      id: code,
      code,
      name: values.name,
      type: values.type,
      address: values.address || '',
      phone: values.phone || '',
      email: values.email,
      modules,
      createdAt: new Date().toISOString(),
    });
    Store.data.businesses.push(business);
    Store.ensureBusinessData(code);

    const { salt, hash } = await Store.hashPassword(values.password);
    const admin = {
      id: S.uid('usr'),
      businessId: code,
      name: values.adminName,
      email: values.email,
      role: 'admin',
      position: 'Dueño',
      phone: values.phone || '',
      salary: 0,
      status: 'activo',
      salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    Store.data.users.push(admin);

    Store.user = admin;
    Store.business = business;
    Store.grant = License.grantOf(null);
    Store.logAction('primer_arranque', `${values.name} (${code})`);
    Store.saveSession();
    await Store.guardarYa();

    S.toast(`¡Listo! ${values.name} está montado. Este es tu panel.`, 'success', 6000);
    enterApp();

    // Sugerir el bloqueo por huella nada más entrar: es una tablet nueva.
    setTimeout(() => {
      Seguridad.biometriaDisponible().then((hay) => {
        if (hay && !Seguridad.bloqueoActivo()) {
          S.toast('Protege esta tablet: ve a Ajustes → Bloqueo del aparato y registra tu huella o cara.', 'info', 9000);
        }
      });
    }, 3000);
  }

  /* ----------------------------------------------------- BLOQUEO ---- */

  let bloqueada = false;

  /**
   * Pantalla de bloqueo por huella, cara o PIN. Devuelve una promesa que se
   * resuelve cuando se desbloquea. Tapa todo lo demás.
   */
  function pantallaBloqueo() {
    if (bloqueada) return Promise.resolve();
    bloqueada = true;

    return new Promise((resolver) => {
      const hayBio = Seguridad.credenciales().length > 0;
      const hayPin = Seguridad.tienePin();
      const perdido = (() => {
        try {
          return Store.user && Geo.estoyPerdido();
        } catch (_) {
          return false;
        }
      })();

      const pantalla = S.el('div', { class: 'bloqueo', id: 'pantalla-bloqueo' });
      const caja = S.el('div', { class: 'bloqueo__caja' });
      caja.innerHTML = `
        <div class="bloqueo__logo">🔒</div>
        <p class="bloqueo__titulo">SynkraOS bloqueado</p>
        <p class="bloqueo__texto">${
          perdido
            ? 'Este aparato está marcado como perdido. Si no eres de Synkra, devuélvelo.'
            : 'Desbloquea con tu huella o tu cara para continuar.'
        }</p>
        <div class="bloqueo__error" id="bloqueo-error"></div>
      `;

      const errorEl = () => caja.querySelector('#bloqueo-error');
      const fallar = (msg) => {
        const e = errorEl();
        if (e) e.textContent = msg;
      };

      const desbloquear = (comoQuien) => {
        pantalla.remove();
        bloqueada = false;
        if (comoQuien) S.toast(`Desbloqueado${comoQuien.etiqueta ? ` · ${comoQuien.etiqueta}` : ''}`, 'success', 2500);
        resolver();
      };

      if (hayBio) {
        const btn = S.el('button', { class: 'btn btn--primary bloqueo__btn', type: 'button', text: '👆 Huella o cara' });
        btn.addEventListener('click', async () => {
          fallar('');
          btn.disabled = true;
          btn.textContent = 'Acerca el dedo o mira a la cámara…';
          try {
            const quien = await Seguridad.abrirConBiometria();
            desbloquear(quien);
          } catch (error) {
            fallar(error.message || 'No se pudo desbloquear.');
            btn.disabled = false;
            btn.textContent = '👆 Huella o cara';
          }
        });
        caja.append(btn);
      }

      if (hayPin) {
        const form = S.el('form', { class: 'bloqueo__pin' });
        form.innerHTML = `
          <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8"
                 class="bloqueo__pininput" placeholder="PIN" aria-label="PIN de desbloqueo">
          <button class="btn btn--ghost" type="submit">Entrar con PIN</button>
        `;
        form.addEventListener('submit', (ev) => {
          ev.preventDefault();
          fallar('');
          const pin = form.querySelector('input').value;
          try {
            if (Seguridad.abrirConPin(pin)) desbloquear(null);
            else fallar('PIN incorrecto.');
          } catch (error) {
            fallar(error.message);
          }
        });
        caja.append(form);
      }

      pantalla.append(caja);
      document.body.append(pantalla);

      // Intento automático de biometría al aparecer: es lo natural en una
      // tablet, acercas el dedo y ya.
      if (hayBio && !perdido) {
        setTimeout(() => caja.querySelector('.bloqueo__btn')?.click(), 400);
      }
    });
  }

  /* ------------------------------------------------- INACTIVIDAD ---- */

  let temporizadorInactividad = null;

  /** Vuelve a bloquear la tablet tras un rato sin tocarla. */
  function vigilarInactividad() {
    const reiniciar = () => {
      clearTimeout(temporizadorInactividad);
      if (!Seguridad.bloqueoActivo()) return;
      const min = Number(Seguridad.config().inactividadMin) || 5;
      temporizadorInactividad = setTimeout(() => {
        if (!bloqueada) pantallaBloqueo();
      }, min * 60000);
    };
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
      document.addEventListener(ev, reiniciar, { passive: true });
    }
    reiniciar();
    vigilarSalida();
  }

  /*
     Bloquear al salir de la aplicación.

     El caso real: el camarero deja la tablet en la barra con la app abierta y
     se va a la cocina. El bloqueo por inactividad tarda minutos, y en una
     barra eso es tiempo de sobra para que otro cobre, anule una venta o mire
     las nóminas siendo él.

     Lo que hay que saber antes de tocar esto: **el navegador no distingue
     apagar la pantalla de cambiar de aplicación.** Las dos llegan como el
     mismo aviso (`visibilitychange` a `hidden`) y no existe ninguna API que
     diga cuál fue. Se ha buscado; no la hay.

     Así que se resuelve por tiempo fuera, no por causa: si se vuelve dentro
     del margen no se bloquea, y si se tarda más, sí. Apagar la pantalla para
     mirar quién llama y volver no molesta. Dejar la tablet y marcharse
     bloquea. Es lo mismo que hacen las aplicaciones de banco, y por la misma
     razón.
  */
  let salioEn = 0;

  function vigilarSalida() {
    document.addEventListener('visibilitychange', () => {
      if (!Seguridad.bloqueoActivo() || !Seguridad.config().alSalir) return;

      if (document.visibilityState === 'hidden') {
        salioEn = Date.now();
        return;
      }

      // Al volver: si se tardó más que el margen, se bloquea.
      const margen = (Number(Seguridad.config().margenSegundos) ?? 10) * 1000;
      if (salioEn && Date.now() - salioEn > margen && !bloqueada) pantallaBloqueo();
      salioEn = 0;
    });
  }

  /**
   * Guardar en IndexedDB no es instantáneo, así que puede quedar una escritura
   * a medias cuando la pestaña se va. Al ocultarse (que en un móvil es lo que
   * pasa de verdad: se cierra la tapa, entra una llamada, se apaga la
   * pantalla) se termina lo que quede pendiente.
   */
  /**
   * Cartel de la ventana que llega segunda.
   *
   * No se disimula ni se deja seguir «a ver si suena la flauta»: si escribiera,
   * borraría lo de la otra. Se dice lo que pasa y se dan las dos salidas
   * razonables, cerrar esta o quedarse con esta.
   */
  function avisarSegundaVentana() {
    if ($('#segunda-ventana')) return;

    const aviso = S.el('div', { class: 'segunda', id: 'segunda-ventana' }, [
      S.el('div', { class: 'segunda__caja' }, [
        S.el('p', { class: 'segunda__titulo', text: 'SynkraOS ya está abierto en otra ventana' }),
        S.el('p', {
          class: 'segunda__texto',
          text:
            'Solo una ventana puede guardar cambios. Si las dos guardaran, la última ' +
            'borraría el trabajo de la otra. Aquí puedes mirar, pero no se guardará nada.',
        }),
        S.el('div', { class: 'segunda__botones' }, [
          S.el('button', {
            class: 'btn btn--primary',
            type: 'button',
            text: 'Trabajar en esta ventana',
            on: {
              click: async () => {
                // Se recargan los datos antes de tomar el mando: la otra
                // ventana puede haber guardado cosas mientras tanto, y
                // escribir lo que había en memoria las borraría.
                Store.pedirTurno({ forzar: true });
                await Store.cargar();
                aviso.remove();
                S.toast('Esta ventana pasa a ser la buena. Cierra la otra.', 'success', 6000);
                if (Store.user) refresh();
              },
            },
          }),
          S.el('button', {
            class: 'btn btn--ghost',
            type: 'button',
            text: 'Cerrar esta',
            on: { click: () => window.close() },
          }),
        ]),
      ]),
    ]);
    document.body.append(aviso);
  }

  function protegerCierre() {
    const vaciar = () => {
      Store.vaciarPendiente();
    };
    window.addEventListener('pagehide', vaciar);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') vaciar();
    });
  }

  function hideSplash() {
    const splash = $('#splash');
    if (!splash) return;
    setTimeout(() => {
      splash.classList.add('is-hidden');
      setTimeout(() => splash.remove(), 600);
    }, 550);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;

    // Dentro de la aplicación instalada (.apk o .exe) los archivos ya están en
    // el dispositivo: no hay nada que cachear y el service worker solo daría
    // errores en la consola.
    if (window.Capacitor || window.__TAURI__ || window.__TAURI_INTERNALS__) return;

    // El manifiesto solo existe en el despliegue completo. En la versión de un
    // solo archivo no hay `sw.js` que registrar, y pedirlo dejaba un 404 en la
    // consola en cada arranque.
    if (!document.querySelector('link[rel="manifest"]')) return;

    navigator.serviceWorker.register('sw.js').catch((error) => {
      console.warn('[SynkraOS] Service worker no registrado:', error.message);
    });
  }

  /* ------------------------------------------------------------- SESIÓN --- */

  /**
   * Reanuda la sesión guardada comprobando la licencia otra vez.
   *
   * Sin esto, una licencia que caduca a mitad de jornada seguía dando acceso
   * hasta que expirase la sesión (12 h), y bastaba con no cerrar la app para
   * estirarla indefinidamente.
   */
  async function resumeSession() {
    if (!Store.restoreSession()) return 'none';

    const business = Store.business;
    if (!business) return 'ok'; // Synkra Admin: no depende de licencia.

    const licencia = await License.status(business.id);
    if (!licencia.valid) {
      Store.clearSession();
      Auth.showLicenseScreen(licencia, business);
      return 'blocked';
    }

    Store.grant = License.grantOf(licencia.license);
    return 'ok';
  }

  function enterApp() {
    $('#auth-screen').hidden = true;
    $('#app').hidden = false;

    const user = Store.user;
    $('#user-name').textContent = user.name;
    $('#user-role').textContent = Store.isSynkraAdmin()
      ? 'Synkra Admin'
      : Store.isBusinessAdmin()
      ? 'Administración'
      : 'Empleado';
    $('#user-avatar').textContent = user.name.trim().charAt(0).toUpperCase();
    $('#brand-name').textContent = Store.business ? Store.business.name : 'SynkraOS';

    buildNavigation();
    updateSupportFab();

    // La sincronización solo tiene sentido dentro de un negocio: el panel de
    // Synkra no comparte datos con las tablets de nadie.
    if (Store.business) {
      Sync.arrancar();
      Sync.alCambiar(() => {
        updateSyncChip();
        if (currentView === 'ajustes') refresh();
      });
      // La tablet apunta dónde está (o insiste, si la marcaron como perdida).
      Geo.arrancar();

      // Y empieza a apuntar lo que le falle. Va aquí, después del alta del
      // aparato, para que cada incidencia sepa de qué tablet viene: sin eso,
      // una lista de errores no dice a quién llamar.
      Diagnostico.arrancar();

      // La agenda personal, solo para quien lleva Synkra: es la única que la
      // tiene, y poner un temporizador cada cuarto de hora en la tablet de un
      // camarero sería gastar batería para nada.
      if (Store.isSynkraAdmin()) Avisos.arrancar();

      /*
         Y obedece lo que la dirección le haya mandado.

         Se engancha aquí y no dentro de `geo.js` porque cerrar sesión, tapar
         la pantalla o vaciar el almacén son cosas de la aplicación, no del
         módulo que sabe dónde está el aparato. Geo decide QUÉ hay que hacer;
         esto lo hace.
      */
      Geo.cuandoLleguenOrdenes(async (orden) => {
        if (orden === 'bloquear') return pantallaBloqueado();

        if (orden === 'cerrar-sesion') {
          S.toast('La dirección ha cerrado la sesión en este aparato.', 'warning', 8000);
          Store.clearSession();
          window.location.reload();
          return;
        }

        if (orden === 'borrar-datos') {
          // Se avisa aunque no haya nadie mirando: si el aparato aparece, su
          // dueño tiene que poder entender qué le ha pasado.
          S.toast('La dirección ha borrado los datos de este aparato.', 'error', 10000);
          await Store.borrarTodo();
          window.location.reload();
          return;
        }

        if (Geo.necesitaPermiso(orden)) await atenderSoporte(orden);
      });
      Geo.obedecer();

      // Y mira si hay versión nueva. Va con retraso: al abrir la app la gente
      // va a cobrar, no a leer avisos.
      Actualizar.arrancar();
    } else {
      Sync.parar();
    }
    const views = Views.available();
    navigate(views.length ? views[0].id : 'ajustes');
  }

  /**
   * Botón flotante "Habla con Synkra". Solo lo ve el administrador del
   * negocio, y muestra cuántas respuestas hay sin leer.
   */
  function updateSupportFab() {
    const fab = $('#support-fab');
    const badge = $('#support-badge');
    if (!fab) return;

    const visible = Store.isBusinessAdmin() && Store.hasModule('chat');
    fab.hidden = !visible;
    if (!visible) return;

    const sinLeer = Store.bucket().chatMessages.filter((m) => m.fromUserId === 'synkra' && !m.leido).length;
    badge.hidden = sinLeer === 0;
    badge.textContent = sinLeer > 9 ? '9+' : String(sinLeer);
  }

  /* --------------------------------------------------------- NAVEGACIÓN --- */

  const MOBILE_NAV_SLOTS = 5;

  /**
   * El menú arranca corto. Las secciones que no hacen falta el primer día
   * quedan detrás de «Ver todo», y la elección se recuerda por dispositivo:
   * quien las quiere siempre a la vista las pone una vez y ya está.
   */
  const menuCompleto = () => Store.getPrefs().menuCompleto === true;

  function buildNavigation() {
    const todo = menuCompleto();
    const views = Views.available({ todo, incluir: currentView });
    const escondidas = todo ? 0 : Views.cuantasAvanzadas();

    $('#sidebar-nav').innerHTML = views
      .map(
        (view) => `
      <button class="nav-item" data-action="nav:go" data-view="${esc(view.id)}">
        <span class="nav-item__icon" aria-hidden="true">${view.icon}</span>
        <span class="nav-item__label">${esc(view.label)}</span>
      </button>`
      )
      .join('') +
      (escondidas || todo
        ? `<button class="nav-item nav-item--mas" data-action="ui:menu-todo">
             <span class="nav-item__icon" aria-hidden="true">${todo ? '▴' : '▾'}</span>
             <span class="nav-item__label">${todo ? 'Ver menos' : `Ver todo (${escondidas})`}</span>
           </button>`
        : '');

    /*
       La barra de abajo y el «Más» salen de LA MISMA lista, y eso importa.

       Antes los cinco botones salían del menú corto y el «Más» del menú
       completo, cortando los dos por el mismo sitio. Como no son la misma
       lista, el corte no cuadraba: en un restaurante, `mesas` aparecía en la
       barra Y en el «Más», mientras que `ventas` no aparecía en ninguno de los
       dos. Desde el móvil no había forma de llegar a Ventas.

       En el móvil no hay «Ver todo», así que se parte siempre de la lista
       completa: los cinco primeros abajo y el resto detrás del «Más». Así no
       falta ninguna ni se repite.
    */
    const todasLasVistas = Views.available({ incluir: currentView });
    const primary = todasLasVistas.slice(0, MOBILE_NAV_SLOTS);
    const overflow = todasLasVistas.slice(MOBILE_NAV_SLOTS);

    $('#bottom-nav').innerHTML =
      primary
        .map(
          (view) => `
      <button class="tab" data-action="nav:go" data-view="${esc(view.id)}">
        <span class="tab__icon" aria-hidden="true">${view.icon}</span>
        <span class="tab__label">${esc(view.label)}</span>
      </button>`
        )
        .join('') +
      (overflow.length
        ? `<button class="tab" data-action="nav:more">
             <span class="tab__icon" aria-hidden="true">⋯</span>
             <span class="tab__label">Más</span>
           </button>`
        : '');
  }

  /**
   * Dibuja una vista.
   *
   * `conservarSitio` es lo que separa cambiar de pantalla de repintar la que
   * ya estás mirando. Antes se ponía el scroll a cero siempre, también al
   * repintar: pasar lista al alumno número veinte te devolvía arriba del todo
   * en cada marca, y había que volver a bajar con el dedo treinta veces por
   * clase. Al repintar hay que quedarse donde estabas.
   */
  function navigate(viewId, { conservarSitio = false } = {}) {
    const view = Views.registry[viewId];
    if (!view) {
      S.toast('Esa sección no está disponible.', 'warning');
      return;
    }
    currentView = viewId;

    const lienzo = $('#view');
    const sitio = conservarSitio ? lienzo.scrollTop : 0;
    const foco = conservarSitio ? recordarFoco() : null;

    S.render('#view', view.render());
    lienzo.scrollTop = sitio;
    if (foco) devolverFoco(foco);

    // Mirar si el lector de albaranes está guardado hay que hacerlo fuera del
    // dibujado, porque consultar la caché es asíncrono y `render` tiene que
    // devolver texto ya. Se pregunta una sola vez por sesión.
    if (viewId === 'albaran' && Views.ui.albaran.sinConexion === null && !Views.ui.albaran.descargando) {
      Views.ui.albaran.sinConexion = false; // evita volver a lanzarlo mientras responde
      Albaran.estaListoSinConexion().then((listo) => {
        if (!listo) return;
        Views.ui.albaran.sinConexion = true;
        if (currentView === 'albaran') refresh();
      });
    }

    for (const node of S.$$('[data-view]')) {
      node.classList.toggle('is-active', node.dataset.view === viewId);
    }
    // La pestaña "Más" queda activa cuando la vista no cabe en la barra.
    const inBottomBar = S.$$('#bottom-nav [data-view]').some((node) => node.dataset.view === viewId);
    const moreTab = $('#bottom-nav [data-action="nav:more"]');
    if (moreTab) moreTab.classList.toggle('is-active', !inBottomBar);

    attachViewHandlers(viewId);
    updateSupportFab();
    updateSyncChip();
  }

  /**
   * Aviso de sincronización de la barra superior.
   *
   * Solo aparece si el negocio tiene servidor configurado: a quien trabaja con
   * una sola tablet no hay que darle la lata con algo que no le afecta.
   *
   * Lo importante es que nunca diga que va mal cuando va bien, ni al revés.
   * Un profesor que ve «3 sin enviar» sabe que tiene que dejar la tablet
   * encendida y con wifi un rato; si no lo ve, no lo sabe.
   */
  function updateSyncChip() {
    const chip = $('#sync-chip');
    if (!chip) return;

    const estado = Store.business ? Sync.estado() : null;
    if (!estado || !estado.activo || !estado.url) {
      chip.hidden = true;
      return;
    }

    const pendientes = estado.pendientes;
    const falloUltimo = estado.ultimo && !estado.ultimo.ok;
    const sinRed = navigator.onLine === false;

    let clase = 'is-ok';
    let texto = 'Al día';
    const donde = Sync.config().destino === 'supabase' ? 'en Supabase' : 'en el servidor del local';
    let detalle = `Todo lo de esta tablet está ${donde}.`;

    if (sinRed || falloUltimo) {
      clase = 'is-off';
      texto = pendientes ? `Sin conexión · ${pendientes}` : 'Sin conexión';
      detalle = pendientes
        ? `${pendientes} ${pendientes === 1 ? 'cambio' : 'cambios'} guardados en esta tablet, esperando al servidor. No se pierde nada: se envían solos cuando vuelva la red.`
        : `No se llega al servidor (${donde}). Se sigue trabajando con normalidad.`;
    } else if (pendientes) {
      clase = 'is-wait';
      texto = `${pendientes} sin enviar`;
      detalle = 'Guardado en esta tablet. Se envía en el próximo turno de sincronización.';
    }

    chip.hidden = false;
    chip.className = `syncchip ${clase}`;
    chip.textContent = texto;
    chip.title = detalle;
    chip.setAttribute('aria-label', `Sincronización: ${texto}. ${detalle}`);
  }

  /**
   * Repinta la vista actual sin moverte de sitio ni quitarte el teclado.
   *
   * Al rehacer el HTML el navegador tira el elemento que tenía el foco, así
   * que escribir en un buscador perdía el cursor a cada letra. Se apunta quién
   * lo tenía y por dónde iba, y se le devuelve.
   */
  const refresh = () => navigate(currentView, { conservarSitio: true });

  /**
   * Los buscadores de las listas.
   *
   * Antes cada uno repetía lo mismo: guardar el texto, repintar y volver a
   * poner el cursor a mano, porque repintar se llevaba el foco por delante.
   * Eso ya lo hace `refresh`. Lo que queda es la espera: repintar a cada letra
   * costaba 44 ms por pulsación en una tablet barata, y escribir se sentía
   * pegajoso. Se espera a que la mano pare 140 ms —menos de lo que se tarda en
   * teclear la siguiente letra— y así escribir «Nchama» repinta una vez en vez
   * de seis.
   */
  const ESPERA_BUSQUEDA_MS = 140;
  let temporizadorBusqueda = null;

  function buscador(clave) {
    return (_, input) => {
      Views.ui.search[clave] = input.value;
      clearTimeout(temporizadorBusqueda);
      temporizadorBusqueda = setTimeout(refresh, ESPERA_BUSQUEDA_MS);
    };
  }

  function recordarFoco() {
    const activo = document.activeElement;
    if (!activo || !activo.dataset || !activo.dataset.input) return null;
    return {
      input: activo.dataset.input,
      inicio: activo.selectionStart,
      fin: activo.selectionEnd,
    };
  }

  function devolverFoco(foco) {
    const campo = $(`[data-input="${foco.input}"]`);
    if (!campo) return;
    campo.focus();
    // Los campos de fecha o número no admiten selección; da igual, el foco es
    // lo que importa.
    try {
      if (foco.inicio !== null) campo.setSelectionRange(foco.inicio, foco.fin);
    } catch (_) {
      /* tipo de campo sin selección */
    }
  }

  /** Enlaza los formularios que solo existen dentro de ciertas vistas. */
  function attachViewHandlers(viewId) {
    if (viewId === 'soporte') {
      $('#chat-form')?.addEventListener('submit', sendSupportMessage);
      scrollChatToBottom();
    }
    if (viewId === 'mensajes') {
      $('#mensajes-form')?.addEventListener('submit', sendStaffMessage);
      scrollChatToBottom();
    }
    if (viewId === 'bandeja') {
      $('#bandeja-form')?.addEventListener('submit', sendAdminMessage);
      scrollChatToBottom();
    }
  }

  function scrollChatToBottom() {
    const log = $('#chat-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  async function showMoreMenu() {
    // El mismo corte que en `buildNavigation`, sobre la misma lista: si aquí
    // se cortara distinto, volverían las secciones repetidas y las perdidas.
    const overflow = Views.available({ incluir: currentView }).slice(MOBILE_NAV_SLOTS);
    const choice = await S.Modal.open({
      title: 'Más secciones',
      size: 'sm',
      build: (api) => {
        const list = S.el('div', { class: 'modal__body sheet' });
        for (const view of overflow) {
          list.append(
            S.el('button', {
              class: `sheet__item ${view.id === currentView ? 'is-active' : ''}`,
              type: 'button',
              on: { click: () => api.close(view.id) },
            }, [
              S.el('span', { class: 'sheet__icon', text: view.icon }),
              S.el('span', { text: view.label }),
            ])
          );
        }
        return list;
      },
    });
    if (choice) navigate(choice);
  }

  /* ------------------------------------------------------- MODO PANTALLA -- */

  let kitchenTimer = null;
  let wakeLock = null;

  /**
   * Repinta la pantalla de cocina cada 15 s. No hay sincronización todavía,
   * pero sí actualiza los minutos de espera de cada comanda, que es lo que
   * el cocinero mira.
   */
  function startKitchenRefresh() {
    stopKitchenRefresh();
    kitchenTimer = setInterval(() => {
      if (currentView === 'cocinaTv') refresh();
      else stopKitchenRefresh();
    }, 15000);
  }

  function stopKitchenRefresh() {
    clearInterval(kitchenTimer);
    kitchenTimer = null;
  }

  /* -------------------------------------------------------------- RELOJ --- */

  function startClock() {
    clearInterval(clockTimer);
    // El navegador avisa en cuanto se cae o vuelve la wifi. Es lo que hace
    // que el aviso cambie en el momento y no dentro de un minuto.
    window.addEventListener('online', updateSyncChip);
    window.addEventListener('offline', updateSyncChip);
    const tick = () => {
      const now = new Date();
      const topClock = $('#top-clock');
      if (topClock) topClock.textContent = now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      const liveClock = $('#live-clock');
      if (liveClock) liveClock.textContent = now.toLocaleTimeString('es-ES');
    };
    tick();
    clockTimer = setInterval(tick, 1000);
  }

  /* -------------------------------------------------------------- TEMA ---- */

  /**
   * El color de la marca elegido en este aparato.
   *
   * Es un atributo en la raíz y nada más: las paletas completas están en la
   * hoja de estilos, una por tema. Aquí no se calcula ningún color, que es lo
   * que evita acabar con un botón cuyo texto no se lee.
   */
  function aplicarColor(color) {
    const raiz = document.documentElement;
    if (!color || color === 'esmeralda') delete raiz.dataset.color;
    else raiz.dataset.color = color;
  }

  function applyTheme(theme) {
    const resolved =
      theme === 'auto' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
    document.documentElement.dataset.theme = resolved;
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = resolved === 'light' ? '#f5f6f8' : '#08090b';
  }

  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if ((Store.getPrefs().theme || 'dark') === 'auto') applyTheme('auto');
  });

  /* --------------------------------------------------------- PERSISTIR ---- */

  /** Guarda, notifica y vuelve a pintar la vista actual. */
  function commit(message, tone = 'success') {
    Store.save();
    if (message) S.toast(message, tone);
    refresh();
  }

  const findIn = (collection, id) => Store.bucket()[collection].find((item) => item.id === id);

  /**
   * Borra un registro dejando constancia del borrado. Sin esa lápida, el
   * siguiente dispositivo que sincronice devolvería el registro a la vida.
   */
  const removeFrom = (collection, id) => {
    const bucket = Store.bucket();
    bucket[collection] = bucket[collection].filter((item) => item.id !== id);
    Store.track(collection, id, 'delete');
  };

  /** Añade un registro nuevo a una colección del negocio activo. */
  const addTo = (collection, record) => {
    Store.bucket()[collection].push(record);
    Store.touch(collection, record);
    return record;
  };

  /** Aplica cambios sobre un registro existente. */
  const editIn = (collection, record, changes) => {
    Object.assign(record, changes);
    Store.touch(collection, record);
    return record;
  };

  async function confirmDelete(what) {
    return S.confirm({
      title: `Eliminar ${what}`,
      message: 'Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      tone: 'danger',
    });
  }

  /* ------------------------------------------------------------ ACCIONES -- */

  function registerActions() {
    /* — Navegación — */
    S.action('nav:go', ({ view }) => navigate(view));
    S.action('nav:more', showMoreMenu);
    for (const shortcut of ['inicio', 'agenda', 'pos', 'ventas', 'inventario', 'tareas', 'equipo', 'soporte', 'clientes', 'vehiculos', 'asistencia', 'alumnos', 'notas', 'recibos', 'licencias', 'facturacion', 'contratosSynkra', 'crm', 'alertas', 'negocios', 'calendario']) {
      S.action(`nav:${shortcut}`, () => navigate(shortcut));
    }

    S.action('ui:toggle-sidebar', () => document.body.classList.toggle('sidebar-collapsed'));

    S.action('ui:menu-todo', () => {
      Store.setPref('menuCompleto', !menuCompleto());
      buildNavigation();
      // Se vuelve a marcar la sección activa, que se pierde al repintar.
      for (const node of S.$$('[data-view]')) {
        node.classList.toggle('is-active', node.dataset.view === currentView);
      }
    });

    /* — Filtros y búsquedas genéricos — */
    for (const name of Object.keys(Views.ui.filters)) {
      S.action(`filter:${name}`, ({ value }) => {
        Views.ui.filters[name] = value;
        refresh();
      });
    }
    S.action('inventario:search', buscador('productos'));
    S.action('equipo:search', buscador('equipo'));

    S.action('clientes:search', buscador('clientes'));

    S.action('chat:read', () => {
      for (const mensaje of Store.bucket().chatMessages) mensaje.leido = true;
      commit('Mensajes marcados como leídos');
    });

    registerAgendaActions();
    registerSalesActions();
    registerInventoryActions();
    registerCartaActions();
    registerStaffActions();
    registerEmployeeActions();
    registerRestaurantActions();
    registerHrActions();
    registerLoyaltyActions();
    registerWorkshopActions();
    registerSchoolActions();
    registerSyncActions();
    registerPermisoActions();
    registerLicenseActions();
    registerSynkraInternalActions();
    registerReportActions();
    registerSynkraActions();
    registerConfigActions();
  }

  /* --------------------------------------------------------- ADJUNTOS ----- */

  /**
   * Lee un adjunto para incrustarlo. Por encima del límite se conserva solo la
   * referencia: base64 infla un 33 % y localStorage ronda los 5 MB.
   */
  async function readAttachment(file) {
    if (!file) return { nombre: null, datos: null };
    try {
      const datos = await S.readFileAsDataURL(file, Store.MAX_ATTACHMENT_MB);
      return { nombre: file.name, datos };
    } catch (_) {
      S.toast(
        `"${file.name}" supera ${Store.MAX_ATTACHMENT_MB} MB: se guarda la referencia, pero no el archivo. Comprímelo para adjuntarlo.`,
        'warning',
        7000
      );
      return { nombre: file.name, datos: null };
    }
  }

  /** Abre un adjunto guardado (contrato o justificante) en una pestaña nueva. */
  S.action('doc:open', ({ id }) => {
    const bucket = Store.bucket();
    const contrato = bucket.contratos.find((c) => c.id === id);
    const vacacion = bucket.vacaciones.find((v) => v.id === id);
    const datos = contrato?.archivoDatos || vacacion?.justificanteDatos;
    const nombre = contrato?.archivo || vacacion?.justificante || 'documento';

    if (!datos) {
      S.toast(`Solo se guardó el nombre del archivo (${nombre}), no su contenido.`, 'warning', 5000);
      return;
    }
    // Un data: URL no se puede abrir directamente por seguridad del navegador,
    // así que lo convertimos en blob temporal.
    const [meta, base64] = datos.split(',');
    const mime = (meta.match(/:(.*?);/) || [, 'application/octet-stream'])[1];
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });

  /* --- Agenda ------------------------------------------------------------- */

  function agendaCollection() {
    return Views.isRestaurant() ? 'reservas' : 'citas';
  }

  function agendaFields(values = {}) {
    const servicios = Store.bucket().servicios.filter((s) => s.activo);
    const base = [
      { name: 'cliente', label: 'Cliente', type: 'text', required: true, placeholder: 'Nombre y apellidos' },
      { name: 'telefono', label: 'Teléfono (opcional)', type: 'tel', width: 'half', placeholder: '+240 222 100 200' },
      { name: 'fecha', label: 'Fecha', type: 'date', required: true, width: 'half', value: S.today() },
      { name: 'hora', label: 'Hora', type: 'time', required: true, width: 'half' },
    ];

    if (Views.isRestaurant()) {
      base.push({ name: 'personas', label: 'Comensales', type: 'number', required: true, min: 1, max: 30, width: 'half' });
    } else if (servicios.length) {
      base.push({
        name: 'servicio',
        label: 'Servicio',
        type: 'select',
        required: true,
        options: servicios.map((s) => ({ value: s.nombre, label: `${s.nombre} · ${money(s.precio)}` })),
      });
    } else {
      base.push({ name: 'servicio', label: 'Servicio', type: 'text', required: true, placeholder: 'Ej. Corte, revisión…' });
    }

    // En un taller se cita un coche, no una persona: sin la matrícula el
    // mecánico no sabe qué le entra por la puerta.
    if (Store.hasModule('vehicles')) {
      const vehiculos = Store.bucket().vehiculos;
      if (vehiculos.length) {
        base.push({
          name: 'vehiculoId', label: 'Vehículo', type: 'select',
          options: [{ value: '', label: 'Sin vehículo asignado' }, ...vehiculos.map((v) => ({ value: v.id, label: `${v.matricula} · ${v.marca} ${v.modelo}` }))],
        });
      }
    }

    base.push({
      name: 'estado',
      label: 'Estado',
      type: 'select',
      width: 'half',
      options: [
        { value: 'pendiente', label: 'Pendiente' },
        { value: 'confirmada', label: 'Confirmada' },
        { value: 'completada', label: 'Completada' },
        { value: 'cancelada', label: 'Cancelada' },
      ],
    });

    return base.map((field) => ({ ...field, value: values[field.name] ?? field.value }));
  }

  function registerAgendaActions() {
    const label = () => (Views.isRestaurant() ? 'reserva' : 'cita');

    S.action('agenda:new', async () => {
      const fields = agendaFields();
      const values = await S.formModal({
        title: `Nueva ${label()}`,
        fields,
        values: { fecha: S.today(), estado: 'pendiente' },
        submitLabel: 'Guardar',
      });
      if (!values) return;

      /* Si esa persona ya ha faltado dos veces, se dice ANTES de guardar.

         Aquí es donde el dato sirve: cuando todavía se puede pedir señal,
         confirmar por teléfono o dar la hora a otro. Dicho después sería una
         curiosidad. Y se avisa, no se impide: quien atiende conoce a su
         clientela mucho mejor que un contador. */
      const aviso = Citas.avisoDePlantón(values.cliente, values.telefono);
      if (aviso) {
        const seguir = await S.confirm({
          title: 'Ojo con esta persona',
          message: `${aviso}\n\nPuedes darle la hora igual — es solo para que lo sepas antes de guardar el hueco.`,
          confirmLabel: 'Darle la hora igual',
          cancelLabel: 'Mejor no',
        });
        if (!seguir) return;
      }

      addTo(agendaCollection(), { id: S.uid('agd'), ...values, createdAt: new Date().toISOString() });
      Store.logAction('agenda_create', `${label()} de ${values.cliente}`);
      commit(`${S.capitalize(label())} creada`);

      if (Store.business.config.notifications.citas) {
        S.toast(`${S.capitalize(label())} de ${values.cliente} el ${S.formatDate(values.fecha)} a las ${values.hora}`, 'info');
      }
    });

    S.action('agenda:edit', async ({ id }) => {
      const collection = agendaCollection();
      const item = findIn(collection, id);
      if (!item) return;

      // Se edita sobre una copia: el registro original solo se toca al guardar.
      const values = await S.formModal({
        title: `Editar ${label()}`,
        fields: agendaFields(item),
        values: item,
        submitLabel: 'Guardar cambios',
      });
      if (!values) return;

      editIn(collection, item, values);
      commit('Cambios guardados');
    });

    S.action('agenda:complete', ({ id }) => {
      const item = findIn(agendaCollection(), id);
      if (!item) return;
      item.estado = 'completada';
      commit('Marcada como completada');
    });

    S.action('agenda:delete', async ({ id }) => {
      if (!(await confirmDelete(`esta ${label()}`))) return;
      removeFrom(agendaCollection(), id);
      Store.logAction('agenda_delete', `${label()} eliminada`);
      commit(`${S.capitalize(label())} eliminada`);
    });

    // Confirmar por WhatsApp en vez de solo esperar a que aparezcan reduce
    // el porcentaje de gente que no se presenta — que en una clínica es una
    // hora de consulta pagada a nadie, y en un restaurante una mesa
    // reservada que se queda vacía. El teléfono es opcional al crear la
    // cita: si no se apuntó, el botón simplemente no aparece en la lista.
    /* --- Que no se pierdan citas --------------------------------------- */

    /**
     * El cartel de «avisar a varios de una vez».
     *
     * Lo usan las tres tandas que hay —citas de mañana, recibos atrasados e
     * ITV que vencen— porque las tres son el mismo gesto: una lista de
     * personas, un botón por cada una, y que se vea por dónde vas.
     *
     * Se abren de uno en uno a propósito, no en cadena. Dos motivos: el
     * navegador bloquea la segunda ventana en adelante, así que la cadena
     * sencillamente no funcionaría; y quien atiende quiere poder saltarse a
     * alguien concreto sin abortar la tanda entera.
     */
    async function tandaDeAvisos({ titulo, explicacion, items, nombreDe, detalleDe, alEnviar }) {
      await S.Modal.open({
        title: `${titulo} · ${items.length}`,
        size: 'md',
        build: (api) => {
          const caja = S.el('div', { class: 'modal__body' });
          caja.append(S.el('p', { class: 'panel__text', text: explicacion }));

          const filas = S.el('div', { class: 'lista' });
          for (const item of items) {
            const fila = S.el('div', { class: 'lista__fila' });
            fila.append(
              S.el('div', {}, [
                S.el('strong', { text: nombreDe(item) }),
                S.el('div', { class: 'lista__sub', text: detalleDe(item) }),
              ])
            );
            const boton = S.el('button', {
              class: 'btn btn--primary',
              type: 'button',
              text: 'Enviar',
              on: {
                click: () => {
                  alEnviar(item);
                  boton.textContent = '✓ Enviado';
                  boton.disabled = true;
                  fila.classList.add('is-hecho');
                },
              },
            });
            fila.append(boton);
            filas.append(fila);
          }
          caja.append(filas);
          caja.append(
            S.el('div', { class: 'modal__actions' }, [
              S.el('button', { class: 'btn btn--ghost', type: 'button', text: 'Cerrar', on: { click: () => api.close(true) } }),
            ])
          );
          return caja;
        },
      });
      refresh();
    }


    S.action('agenda:recordar-todos', async () => {
      const pendientes = Citas.paraRecordar();
      if (!pendientes.length) return S.toast('No queda nadie por avisar para mañana.', 'info');

      await tandaDeAvisos({
        titulo: 'Recordar a los de mañana',
        explicacion:
          'Se abre WhatsApp con el mensaje escrito. Cada uno se marca solo al enviarlo, ' +
          'así que puedes parar y seguir después sin repetir a nadie.',
        items: pendientes,
        nombreDe: (c) => c.cliente,
        detalleDe: (c) => `${c.hora} · ${c.telefono}`,
        alEnviar: (c) => Citas.recordar(c.id),
      });
    });

    S.action('agenda:no-vino', async ({ id }) => {
      const item = findIn(agendaCollection(), id);
      if (!item) return;
      const ok = await S.confirm({
        title: 'No se presentó',
        message: `Se apunta que ${item.cliente} no vino a la ${Citas.palabra()} del ${S.formatDate(item.fecha)}.\n\n` +
          'Sirve para avisarte la próxima vez que le des hora. No se le manda nada ni lo ve nadie de fuera.',
        confirmLabel: 'Apuntarlo',
        tone: 'danger',
      });
      if (!ok) return;
      Citas.noVino(id);
      // El hueco que se acaba de quedar libre puede tener quien lo quiera.
      const esperando = Citas.encajanEn(item.fecha);
      commit(
        esperando.length
          ? `Apuntado. Hay ${esperando.length} en lista de espera para ese día.`
          : 'Apuntado'
      );
    });

    S.action('agenda:espera', async () => {
      const enLista = Citas.esperas();
      await S.Modal.open({
        title: 'Lista de espera',
        size: 'md',
        build: (api) => {
          const caja = S.el('div', { class: 'modal__body' });
          caja.append(
            S.el('p', {
              class: 'panel__text',
              text: enLista.length
                ? 'Cuando se cancele algo, ofrécele el hueco a quien lleve más tiempo esperando.'
                : 'Aquí se apunta quien quiere hueco pero no lo hay. Cuando alguien cancele, se le ofrece en vez de perderlo.',
            })
          );

          const filas = S.el('div', { class: 'lista' });
          for (const e of enLista) {
            const fila = S.el('div', { class: 'lista__fila' });
            fila.append(
              S.el('div', {}, [
                S.el('strong', { text: e.cliente }),
                S.el('div', {
                  class: 'lista__sub',
                  text: [e.detalle, e.telefono, e.avisadoEl ? 'ya avisado' : ''].filter(Boolean).join(' · '),
                }),
              ])
            );
            const acciones = S.el('div', { class: 'lista__acciones' });
            if (S.waLink(e.telefono, '')) {
              acciones.append(
                S.el('button', {
                  class: 'btn btn--ghost', type: 'button', text: '📲 Ofrecer hueco',
                  on: { click: () => Citas.ofrecerHueco(e.id, S.today(), '') },
                })
              );
            }
            acciones.append(
              S.el('button', {
                class: 'btn btn--ghost', type: 'button', text: '🗑️',
                on: { click: () => { Citas.quitarDeEspera(e.id); fila.remove(); } },
              })
            );
            fila.append(acciones);
            filas.append(fila);
          }
          caja.append(filas);
          caja.append(
            S.el('div', { class: 'modal__actions' }, [
              S.el('button', {
                class: 'btn btn--primary', type: 'button', text: '＋ Apuntar a alguien',
                on: { click: () => api.close('nuevo') },
              }),
              S.el('button', { class: 'btn btn--ghost', type: 'button', text: 'Cerrar', on: { click: () => api.close(true) } }),
            ])
          );
          return caja;
        },
      }).then(async (r) => {
        if (r !== 'nuevo') return;
        const values = await S.formModal({
          title: 'Apuntar en la lista de espera',
          fields: [
            { name: 'cliente', label: 'Nombre', required: true },
            { name: 'telefono', label: 'Teléfono', type: 'tel', width: 'half', placeholder: '+240 222 100 200' },
            { name: 'detalle', label: 'Qué quiere', width: 'half', placeholder: 'Corte y tinte' },
            { name: 'desde', label: 'A partir de', type: 'date', width: 'half', value: S.today() },
            { name: 'hasta', label: 'Hasta (opcional)', type: 'date', width: 'half' },
          ],
          submitLabel: 'Apuntar',
        });
        if (!values) return;
        Citas.apuntarEnEspera(values);
        commit('Apuntado en la lista de espera');
      });
      refresh();
    });

    S.action('agenda:whatsapp', ({ id }) => {
      const item = findIn(agendaCollection(), id);
      if (!item) return;
      const mensaje = `Hola ${item.cliente}, te confirmamos tu ${label()} en ${Store.business.name} el ${S.formatDate(item.fecha)} a las ${item.hora}.`;
      const url = S.waLink(item.telefono, mensaje);
      if (!url) return S.toast(`Esta ${label()} no tiene teléfono guardado.`, 'warning', 5000);
      window.open(url, '_blank', 'noopener');
    });
  }

  /* --- Ventas y TPV -------------------------------------------------------- */

  function registerSalesActions() {
    S.action('ventas:new', async () => {
      const values = await S.formModal({
        title: 'Registrar venta',
        fields: [
          { name: 'concepto', label: 'Concepto', type: 'text', required: true, placeholder: 'Producto o servicio' },
          { name: 'importe', label: `Importe (${moneda()})`, type: 'number', required: true, min: 0, step: '0.01', width: 'half' },
          {
            name: 'metodo', label: 'Método de pago', type: 'select', width: 'half',
            options: [
              { value: 'efectivo', label: 'Efectivo' },
              { value: 'tarjeta', label: 'Tarjeta' },
              { value: 'bizum', label: 'Bizum' },
              { value: 'transferencia', label: 'Transferencia' },
            ],
          },
        ],
        submitLabel: 'Registrar',
      });
      if (!values) return;

      addTo('ventas', {
        id: S.uid('vta'),
        ...values,
        fecha: S.today(),
        hora: S.nowTime(),
        createdBy: Store.user.id,
        createdAt: new Date().toISOString(),
      });
      Store.logAction('venta_create', `${values.concepto} · ${money(values.importe)}`);
      commit(`Venta de ${money(values.importe)} registrada`);
    });

    /**
     * Anula una venta sin borrarla.
     *
     * Antes esto la quitaba de la lista, y eso está mal por dos motivos
     * distintos y los dos serios.
     *
     * El primero es de almacén: la venta había descontado género, y al
     * desaparecer nadie lo devolvía. El inventario se quedaba corto para
     * siempre y sin rastro de por qué.
     *
     * El segundo es de contabilidad. Un apunte que se esfuma cambia el total
     * del día sin dejar constancia, y eso es justo lo que ninguna inspección
     * acepta: los registros de venta se corrigen con un apunte que dice «esta
     * venta queda anulada», no haciéndolos desaparecer. Vendemos trazabilidad
     * y registro encadenado; borrar ventas era lo único de la aplicación que
     * remaba en contra de ese argumento.
     *
     * Así que la venta se queda, marcada, y se apunta su contraria.
     */
    S.action('ventas:delete', async ({ id }) => {
      const venta = findIn('ventas', id);
      if (!venta) return;
      if (venta.anulada) return S.toast('Esta venta ya estaba anulada.', 'info');

      const motivo = await S.formModal({
        title: 'Anular venta',
        subtitle: `${venta.concepto || 'Venta'} · ${money(venta.total ?? venta.importe ?? 0)}`,
        size: 'sm',
        borrador: false,
        fields: [
          {
            name: 'motivo', label: '¿Por qué se anula?', type: 'text', required: true,
            placeholder: 'Ej. cobrada dos veces, error de importe…',
            hint: 'Queda escrito en el registro. No se borra nada.',
          },
        ],
        submitLabel: 'Anular la venta',
        submitTone: 'danger',
      });
      if (!motivo) return;

      venta.anulada = {
        motivo: motivo.motivo,
        at: new Date().toISOString(),
        por: Store.user?.id || null,
      };
      Store.touch('ventas', venta);

      // Y el género vuelve al almacén, apunte por apunte.
      let devueltas = 0;
      for (const linea of venta.items || []) {
        if (!linea.productId) continue;
        Store.moverStock(linea.productId, Number(linea.quantity) || 0, 'anulacion', venta.id);
        devueltas += Number(linea.quantity) || 0;
      }

      // El registro fiscal de esta venta no desaparece: se añade uno nuevo
      // que dice que queda anulado, encadenado al anterior. El de alta sigue
      // ahí para siempre, solo que ya no cuenta.
      Facturacion.anular(Store.bucket(), venta, Store.business, motivo.motivo);

      Store.logAction('venta_anular', `Venta ${id} anulada: ${motivo.motivo}`);
      commit(devueltas ? `Venta anulada. ${devueltas} uds. devueltas al stock.` : 'Venta anulada.');
    });

    /**
     * Imprime el ticket fiscal de una venta, con su QR.
     *
     * No se ofrece sobre una venta anulada: lo que se entrega en mano es el
     * registro de anulación, no un ticket que finja que la venta sigue en
     * pie. `Reports.facturaVenta` avisa solo si el negocio no tiene NIF.
     */
    S.action('ventas:factura', ({ id }) => {
      const venta = findIn('ventas', id);
      if (!venta) return;
      if (venta.anulada) return S.toast('Esta venta está anulada. No se imprime como factura vigente.', 'info');
      Reports.facturaVenta(venta);
    });

    S.action('ventas:export', () => {
      const today = S.today();
      const ventas = Store.bucket().ventas.filter((v) => v.fecha === today);
      if (!ventas.length) return S.toast('No hay ventas que exportar hoy.', 'warning');

      const rows = [
        ['Hora', 'Concepto', 'Método', `Importe (${moneda()})`],
        ...ventas.map((v) => [v.hora, v.concepto, v.metodo, Number(v.importe).toFixed(2)]),
        [],
        ['', '', 'TOTAL', ventas.reduce((sum, v) => sum + Number(v.importe || 0), 0).toFixed(2)],
      ];
      // Punto y coma: es el separador que Excel espera en configuración española.
      const csv = S.filasCsv(rows);
      S.downloadFile(`﻿${csv}`, `cierre_${Store.business.code}_${today}.csv`, 'text/csv;charset=utf-8');
      S.toast('Cierre del día descargado', 'success');
    });

    /* — TPV — */
    const ticket = () => Views.ui.posTicket;

    /** Añade una unidad al ticket sin superar el stock disponible. */
    function addToTicket(id) {
      const producto = findIn('productos', id);
      if (!producto) return;
      const line = ticket().find((item) => item.productId === id);
      if ((line ? line.quantity : 0) >= Number(producto.stock)) {
        S.toast(`Solo quedan ${producto.stock} unidades de ${producto.nombre}.`, 'warning');
        return;
      }
      if (line) line.quantity += 1;
      else
        ticket().push({
          productId: id,
          nombre: producto.nombre,
          precio: Number(producto.precio),
          quantity: 1,
          // Copiados, no consultados: si mañana cambia la receta del plato, el
          // ticket de ayer tiene que seguir diciendo lo que se sirvió ayer.
          alergenos: [...(producto.alergenos || [])],
          tiempo: producto.tiempo || Store.TIEMPO_POR_DEFECTO,
        });
      refresh();
    }

    S.action('pos:add', ({ id }) => addToTicket(id));
    S.action('pos:inc', ({ id }) => addToTicket(id));
    S.action('pos:dec', ({ id }) => {
      const line = ticket().find((item) => item.productId === id);
      if (!line) return;
      line.quantity -= 1;
      if (line.quantity <= 0) Views.ui.posTicket = ticket().filter((item) => item.productId !== id);
      refresh();
    });
    /**
     * Nota de una línea del ticket: «sin tomate», «poco hecho», «para llevar».
     *
     * Va por línea y no por comanda entera porque es lo que pasa de verdad en
     * una mesa: uno pide la hamburguesa sin tomate y el resto normal. Con una
     * nota suelta al final, en cocina no se sabe de qué plato hablaba.
     */
    S.action('pos:nota', async ({ id }) => {
      const line = ticket().find((item) => item.productId === id);
      if (!line) return;

      const values = await S.formModal({
        title: line.nombre,
        subtitle: 'Lo que se pinta en la pantalla de cocina',
        size: 'sm',
        borrador: false,
        fields: [
          {
            name: 'nota', label: 'Nota para cocina', type: 'text',
            placeholder: 'Sin tomate, poco hecho, sin gluten…',
            hint: 'Déjalo vacío para quitar la nota',
          },
        ],
        values: { nota: line.nota || '' },
        submitLabel: 'Guardar nota',
      });
      if (!values) return;

      const nota = String(values.nota || '').trim();
      if (nota) line.nota = nota;
      else delete line.nota;
      refresh();
    });

    S.action('pos:remove', ({ id }) => {
      Views.ui.posTicket = ticket().filter((item) => item.productId !== id);
      refresh();
    });
    S.action('pos:clear', () => {
      Views.ui.posTicket = [];
      refresh();
    });

    S.action('pos:pay', async ({ method }) => {
      const lines = ticket();
      if (!lines.length) return S.toast('El ticket está vacío.', 'warning');

      const total = lines.reduce((sum, item) => sum + item.precio * item.quantity, 0);

      // El cobro en efectivo se confirma ANTES de tocar stock ni ventas:
      // antes se guardaba la venta y luego se preguntaba, dejando ventas
      // fantasma si el cajero cancelaba.
      if (method === 'efectivo') {
        const result = await S.formModal({
          title: 'Cobro en efectivo',
          subtitle: `Total a cobrar: ${money(total)}`,
          size: 'sm',
          submitLabel: 'Cobrar',
          fields: [
            {
              name: 'entregado', label: `Entregado por el cliente (${moneda()})`, type: 'number', required: true,
              min: 0, step: '0.01',
              validate: (value) => (value < total ? `Importe insuficiente, faltan ${money(total - value)}` : null),
            },
          ],
        });
        if (!result) return;
        const change = result.entregado - total;
        if (change > 0) S.toast(`Cambio a devolver: ${money(change)}`, 'info', 6000);
      }

      const bucket = Store.bucket();
      // La venta va a una variable antes de guardarse porque su identificador
      // hace falta justo después, para que cada salida de almacén sepa de qué
      // cobro viene. Empujarla suelta al montón deja el `venta.id` de abajo
      // apuntando a nada, y entonces revienta el cobro entero.
      const venta = {
        id: S.uid('vta'),
        concepto: lines.length === 1 ? lines[0].nombre : `Venta TPV · ${lines.length} artículos`,
        importe: total,
        metodo: method,
        fecha: S.today(),
        hora: S.nowTime(),
        items: lines.map((item) => ({ ...item })),
        createdBy: Store.user.id,
        createdAt: new Date().toISOString(),
      };
      addTo('ventas', venta);

      // Cada salida se apunta en el libro en vez de reescribir el número: dos
      // cajas cobrando a la vez suman sus dos apuntes, y ninguna pisa a la otra.
      for (const line of lines) {
        Store.moverStock(line.productId, -Number(line.quantity), 'venta', venta.id);
      }

      Views.ui.posTicket = [];
      Store.logAction('pos_sale', `${money(total)} en ${method}`);
      commit(`Cobro de ${money(total)} registrado`);
    });
  }

  /* --- Inventario ---------------------------------------------------------- */

  /**
   * Deja constancia de un ajuste de stock hecho a mano.
   *
   * Las bajadas de stock por venta ya están en `ventas`; lo que no estaba en
   * ninguna parte son las que hace una persona con los botones. Y esas son
   * justo las que interesan: lo que baja sin haberse vendido es merma —
   * roturas, caducados, lo que se lleva alguien— y es de lo que más margen se
   * come sin que nadie lo mire.
   */
  /**
   * Apunta un movimiento de almacén.
   *
   * Delega en `Store.moverStock`, que es quien manda: el stock del producto es
   * la suma de su libro, no un número que se escriba aparte. Aquí se añade lo
   * que hace falta para los informes y que el libro por sí solo no sabe: el
   * nombre y el coste **del momento**, porque si mañana cambia el coste el
   * histórico tiene que seguir diciendo lo que costó entonces.
   */
  function anotarMovimiento(producto, delta, motivo = 'ajuste') {
    if (!delta) return null;
    const movimiento = Store.moverStock(producto.id, Number(delta), motivo || 'ajuste');
    if (!movimiento) return null;
    Object.assign(movimiento, {
      nombre: producto.nombre,
      coste: Number(producto.coste) || 0,
      fecha: S.today(),
      hora: S.nowTime(),
      by: Store.user?.id,
    });
    return movimiento;
  }

  /**
   * Los campos de cocina (tiempo y alérgenos) solo aparecen si el negocio
   * tiene el módulo: a una peluquería preguntarle por el pase de un champú no
   * le aporta nada, y cada campo de más es una razón menos para rellenar la
   * ficha entera.
   */
  const productFields = () => [
    { name: 'nombre', label: 'Nombre', type: 'text', required: true, placeholder: 'Nombre del producto' },
    { name: 'categoria', label: 'Categoría', type: 'text', placeholder: 'Ej. Bebidas, Herramientas…' },
    { name: 'stock', label: 'Stock actual', type: 'number', required: true, min: 0, width: 'half' },
    { name: 'min', label: 'Stock mínimo', type: 'number', required: true, min: 0, width: 'half', hint: 'Avisaremos al bajar de aquí' },
    { name: 'precio', label: `Precio de venta (${moneda()})`, type: 'number', required: true, min: 0, step: '0.01', width: 'half' },
    // El coste es lo que convierte «he vendido mucho» en «he ganado dinero».
    // Opcional a propósito: quien no lo sepa todavía puede rellenarlo después.
    {
      name: 'coste', label: `Coste (${moneda()})`, type: 'number', min: 0, step: '0.01', width: 'half',
      hint: 'Lo que te cuesta a ti. Con esto calculamos el margen',
    },
    ...(Store.hasModule('kitchen')
      ? [
          {
            name: 'tiempo', label: 'Pase de cocina', type: 'select', width: 'half',
            options: Object.entries(Store.TIEMPOS).map(([valor, t]) => ({ value: valor, label: `${t.icono} ${t.nombre}` })),
            value: Store.TIEMPO_POR_DEFECTO,
            hint: 'En qué momento sale de cocina',
          },
          {
            name: 'alergenos', label: 'Alérgenos', type: 'chips',
            options: Object.entries(Store.ALERGENOS).map(([valor, a]) => ({ value: valor, label: `${a.icono} ${a.nombre}` })),
            hint: 'Los catorce de declaración obligatoria (Reglamento UE 1169/2011)',
          },
        ]
      : []),
    { name: 'showInPos', label: 'Disponible en el TPV', type: 'checkbox', value: true },
  ];

  function registerInventoryActions() {
    S.action('inventario:new', async () => {
      const values = await S.formModal({
        title: 'Nuevo producto',
        fields: productFields(),
        values: { stock: 0, min: 5, precio: 0, coste: null, tiempo: Store.TIEMPO_POR_DEFECTO, alergenos: [], showInPos: true },
        submitLabel: 'Guardar producto',
      });
      if (!values) return;

      const nuevo = { id: S.uid('prd'), ...values, stock: 0, createdAt: new Date().toISOString() };
      addTo('productos', nuevo);
      Store.touch('productos', nuevo);
      // Las existencias con las que se da de alta son el primer apunte de su
      // libro, no un número escrito en la ficha.
      Store.moverStock(nuevo.id, Number(values.stock) || 0, 'alta');
      commit('Producto añadido');
      if (values.stock <= values.min && Store.business.config.notifications.stock) {
        S.toast(`${values.nombre} ya está por debajo del mínimo.`, 'warning');
      }
    });

    S.action('inventario:edit', async ({ id }) => {
      const producto = findIn('productos', id);
      if (!producto) return;
      const values = await S.formModal({
        title: 'Editar producto',
        fields: productFields(),
        values: producto,
        submitLabel: 'Guardar cambios',
      });
      if (!values) return;
      // El stock del formulario no se copia encima: se apunta la diferencia,
      // que es lo que sabe viajar sin perderse al sincronizar.
      const { stock, ...ficha } = values;
      Object.assign(producto, ficha, { updatedAt: new Date().toISOString() });
      Store.touch('productos', producto);
      Store.ajustarStock(producto.id, Number(stock) || 0, 'ajuste');
      commit('Producto actualizado');
    });

    S.action('inventario:delete', async ({ id }) => {
      if (!(await confirmDelete('este producto'))) return;
      removeFrom('productos', id);
      commit('Producto eliminado');
    });

    S.action('inventario:stock', ({ id, delta }) => {
      const producto = findIn('productos', id);
      if (!producto) return;
      const next = Number(producto.stock) + Number(delta);
      if (next < 0) return;
      anotarMovimiento(producto, Number(delta));
      Store.save();
      refresh();
      if (producto.stock <= producto.min && Store.business.config.notifications.stock) {
        S.toast(`${producto.nombre}: quedan ${producto.stock} uds.`, 'warning');
      }
    });
  }

  /* --- Carta digital --------------------------------------------------------
     No hay servidor de Synkra de por medio: se descarga un archivo suelto y
     el propio negocio lo aloja donde quiera. Ver `Reports.cartaDigitalHtml`
     para el porqué de que sea un único archivo sin piezas externas. */

  function registerCartaActions() {
    S.action('carta:descargar', () => {
      Reports.descargarCarta();
      Store.logAction('carta_descargar', 'Carta digital descargada');
    });

    /** Guarda la dirección donde vive la carta y, con ella ya guardada, imprime el cartel. */
    S.action('carta:guardar-y-qr', () => {
      const url = ($('#f_carta_url')?.value || '').trim();
      if (!url) return S.toast('Pega primero la dirección donde has subido la carta.', 'warning');
      if (!/^https?:\/\//i.test(url)) return S.toast('Tiene que ser una dirección completa, empezando por https://', 'warning');

      const business = Store.business;
      business.config.cartaUrl = url;
      const stored = Store.data.businesses.find((b) => b.id === business.id);
      if (stored) {
        stored.config = stored.config || {};
        stored.config.cartaUrl = url;
      }
      commit('Dirección guardada');
      Reports.cartelQr(url, business.name);
      Store.logAction('carta_qr', `Cartel de carta generado: ${url}`);
    });

    S.action('carta:qr', () => {
      const url = Store.business?.config?.cartaUrl;
      if (!url) return S.toast('Todavía no hay ninguna dirección guardada.', 'warning');
      Reports.cartelQr(url, Store.business.name);
    });
  }

  /* --- Equipo, turnos y contratos ------------------------------------------ */

  function registerStaffActions() {
    const staffFields = (isEdit) => [
      { name: 'name', label: 'Nombre completo', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'email', required: true, hint: isEdit ? '' : 'La persona creará su contraseña en el primer acceso' },
      { name: 'position', label: 'Puesto', type: 'text', width: 'half', placeholder: 'Ej. Estilista' },
      { name: 'phone', label: 'Teléfono', type: 'tel', width: 'half', placeholder: '+34 600 000 000' },
      {
        name: 'role', label: 'Permisos', type: 'select', width: 'half',
        options: [
          { value: 'empleado', label: 'Empleado' },
          { value: 'admin', label: 'Administrador' },
        ],
      },
      { name: 'salary', label: `Salario bruto mensual (${moneda()})`, type: 'number', min: 0, step: '0.01', width: 'half' },
      {
        name: 'status', label: 'Estado', type: 'select', width: 'half',
        options: [
          { value: 'activo', label: 'Activo' },
          { value: 'inactivo', label: 'Inactivo' },
        ],
      },
    ];

    S.action('equipo:new', async () => {
      if (Store.staff().length >= Store.MAX_USERS_PER_BUSINESS) {
        return S.toast(`Límite de ${Store.MAX_USERS_PER_BUSINESS} usuarios alcanzado.`, 'error');
      }
      const values = await S.formModal({
        title: 'Añadir persona',
        fields: staffFields(false),
        values: { role: 'empleado', status: 'activo', salary: 0 },
        submitLabel: 'Añadir',
        onValidate: (data) =>
          Store.data.users.some((u) => u.businessId === Store.business.id && S.normalize(u.email) === S.normalize(data.email))
            ? { email: 'Ya existe una cuenta con ese email en este negocio' }
            : null,
      });
      if (!values) return;

      const nuevo = {
        id: S.uid('usr'),
        businessId: Store.business.id,
        ...values,
        salary: Number(values.salary) || 0,
        mustSetPassword: true,
        createdAt: new Date().toISOString(),
      };
      Store.data.users.push(nuevo);
      // Sin esto la cuenta se queda en ESTA tablet: en la de al lado esa
      // persona no existe y no puede entrar.
      Store.touch('users', nuevo, Store.business.id);
      Store.logAction('user_create', `${values.name} añadido al equipo`);
      commit(`${values.name} añadido. Podrá entrar con su email y crear su contraseña.`);
    });

    S.action('equipo:edit', async ({ id }) => {
      const user = Store.data.users.find((candidate) => candidate.id === id);
      if (!user) return;
      const values = await S.formModal({
        title: 'Editar persona',
        fields: staffFields(true),
        values: user,
        submitLabel: 'Guardar cambios',
        onValidate: (data) =>
          Store.data.users.some(
            (u) => u.id !== id && u.businessId === Store.business.id && S.normalize(u.email) === S.normalize(data.email)
          )
            ? { email: 'Ese email ya está en uso en este negocio' }
            : null,
      });
      if (!values) return;

      Object.assign(user, values, { salary: Number(values.salary) || 0 });
      Store.touch('users', user, user.businessId);
      commit('Datos actualizados');
    });

    S.action('equipo:delete', async ({ id }) => {
      const user = Store.data.users.find((candidate) => candidate.id === id);
      if (!user) return;
      if (user.id === Store.user.id) return S.toast('No puedes eliminar tu propia cuenta.', 'error');

      const confirmed = await S.confirm({
        title: `Eliminar a ${user.name}`,
        message: 'Se conservarán sus fichajes y ventas históricos, pero perderá el acceso.',
        confirmLabel: 'Eliminar',
        tone: 'danger',
      });
      if (!confirmed) return;

      Store.data.users = Store.data.users.filter((candidate) => candidate.id !== id);
      // El borrado también tiene que viajar: si no, la persona a la que se le
      // quitó el acceso lo conserva en las demás tablets.
      Store.track('users', id, 'delete', user.businessId);
      Store.logAction('user_delete', `${user.name} eliminado`);
      commit('Persona eliminada');
    });

    /* — Turnos — */
    const shiftFields = () => [
      {
        name: 'userId', label: 'Persona', type: 'select', required: true,
        options: Store.staff().map((u) => ({ value: u.id, label: u.name })),
      },
      { name: 'dia', label: 'Día', type: 'date', required: true, width: 'half' },
      { name: 'horaInicio', label: 'Entrada', type: 'time', required: true, width: 'half' },
      { name: 'horaFin', label: 'Salida', type: 'time', required: true, width: 'half' },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, placeholder: 'Opcional' },
    ];

    const shiftValidator = (data) =>
      S.minutesBetween(data.horaInicio, data.horaFin) === 0 ? { horaFin: 'La salida debe ser distinta de la entrada' } : null;

    S.action('turnos:new', async () => {
      if (!Store.staff().length) return S.toast('Añade personas al equipo antes de planificar turnos.', 'warning');
      const values = await S.formModal({
        title: 'Nuevo turno',
        fields: shiftFields(),
        values: { dia: S.today() },
        submitLabel: 'Crear turno',
        onValidate: shiftValidator,
      });
      if (!values) return;
      addTo('turnos', { id: S.uid('trn'), ...values, createdAt: new Date().toISOString() });
      commit('Turno creado');
    });

    S.action('turnos:edit', async ({ id }) => {
      const turno = findIn('turnos', id);
      if (!turno) return;
      const values = await S.formModal({
        title: 'Editar turno',
        fields: shiftFields(),
        values: turno,
        submitLabel: 'Guardar cambios',
        onValidate: shiftValidator,
      });
      if (!values) return;
      editIn('turnos', turno, values);
      commit('Turno actualizado');
    });

    S.action('turnos:delete', async ({ id }) => {
      if (!(await confirmDelete('este turno'))) return;
      removeFrom('turnos', id);
      commit('Turno eliminado');
    });

    /* — Contratos — */
    S.action('contratos:new', async () => {
      if (!Store.staff().length) return S.toast('Añade personas al equipo antes de crear contratos.', 'warning');
      const values = await S.formModal({
        title: 'Nuevo contrato',
        fields: [
          {
            name: 'userId', label: 'Persona', type: 'select', required: true,
            options: Store.staff().map((u) => ({ value: u.id, label: u.name })),
          },
          {
            name: 'tipo', label: 'Tipo de contrato', type: 'select', width: 'half',
            options: [
              { value: 'indefinido', label: 'Indefinido' },
              { value: 'temporal', label: 'Temporal' },
              { value: 'practicas', label: 'Prácticas' },
              { value: 'formacion', label: 'Formación' },
            ],
          },
          { name: 'horas', label: 'Horas semanales', type: 'number', required: true, min: 1, max: 48, width: 'half' },
          { name: 'fechaInicio', label: 'Fecha de inicio', type: 'date', required: true, width: 'half' },
          { name: 'fechaFin', label: 'Fecha de fin', type: 'date', width: 'half', hint: 'Vacío si es indefinido' },
          { name: 'salario', label: `Salario bruto mensual (${moneda()})`, type: 'number', required: true, min: 0, step: '0.01' },
          { name: 'archivo', label: 'Documento PDF', type: 'file', accept: '.pdf', hint: 'Solo se guarda el nombre del archivo' },
        ],
        values: { tipo: 'indefinido', horas: 40, fechaInicio: S.today() },
        submitLabel: 'Crear contrato',
        onValidate: (data) =>
          data.fechaFin && data.fechaFin < data.fechaInicio ? { fechaFin: 'La fecha de fin es anterior al inicio' } : null,
      });
      if (!values) return;

      const adjunto = await readAttachment(values.archivo);
      addTo('contratos', {
        id: S.uid('ctr'),
        userId: values.userId,
        tipo: values.tipo,
        horas: values.horas,
        fechaInicio: values.fechaInicio,
        fechaFin: values.fechaFin || null,
        salario: values.salario,
        archivo: adjunto.nombre,
        archivoDatos: adjunto.datos,
        estado: 'activo',
        createdAt: new Date().toISOString(),
      });

      const user = Store.data.users.find((candidate) => candidate.id === values.userId);
      if (user) user.salary = values.salario;

      Store.logAction('contract_create', `Contrato ${values.tipo} para ${user ? user.name : values.userId}`);
      commit('Contrato creado');
    });

    S.action('contratos:end', async ({ id }) => {
      const contrato = findIn('contratos', id);
      if (!contrato) return;
      const confirmed = await S.confirm({
        title: 'Finalizar contrato',
        message: 'Se marcará como terminado con la fecha de hoy.',
        confirmLabel: 'Finalizar',
      });
      if (!confirmed) return;
      contrato.estado = 'terminado';
      contrato.fechaFin = S.today();
      commit('Contrato finalizado');
    });

    S.action('contratos:delete', async ({ id }) => {
      if (!(await confirmDelete('este contrato'))) return;
      removeFrom('contratos', id);
      commit('Contrato eliminado');
    });

    /* — Servicios — */
    const serviceFields = [
      { name: 'nombre', label: 'Nombre del servicio', type: 'text', required: true },
      { name: 'descripcion', label: 'Descripción', type: 'textarea', rows: 2 },
      { name: 'precio', label: `Precio (${moneda()})`, type: 'number', required: true, min: 0, step: '0.01', width: 'half' },
      { name: 'duracion', label: 'Duración (min)', type: 'number', required: true, min: 5, step: 5, width: 'half' },
    ];

    S.action('servicios:new', async () => {
      const values = await S.formModal({ title: 'Nuevo servicio', fields: serviceFields, values: { precio: 0, duracion: 30 }, submitLabel: 'Crear servicio' });
      if (!values) return;
      addTo('servicios', { id: S.uid('srv'), ...values, activo: true, createdAt: new Date().toISOString() });
      commit('Servicio creado');
    });

    S.action('servicios:edit', async ({ id }) => {
      const servicio = findIn('servicios', id);
      if (!servicio) return;
      const values = await S.formModal({ title: 'Editar servicio', fields: serviceFields, values: servicio, submitLabel: 'Guardar cambios' });
      if (!values) return;
      editIn('servicios', servicio, values);
      commit('Servicio actualizado');
    });

    S.action('servicios:toggle', ({ id }) => {
      const servicio = findIn('servicios', id);
      if (!servicio) return;
      servicio.activo = !servicio.activo;
      commit(servicio.activo ? 'Servicio activado' : 'Servicio desactivado');
    });

    S.action('servicios:delete', async ({ id }) => {
      if (!(await confirmDelete('este servicio'))) return;
      removeFrom('servicios', id);
      commit('Servicio eliminado');
    });
  }

  /* --- Empleado: fichaje, tareas, vacaciones ------------------------------- */

  function registerEmployeeActions() {
    /**
     * Pide la firma que acompaña a cada marcaje. Es la prueba de presencia
     * que evita el fichaje fantasma: sin firma, no se registra nada.
     */
    async function pedirFirma(accion) {
      const firma = await S.signatureModal({
        title: accion,
        subtitle: `${Store.user.name} · ${S.nowTime()} del ${S.formatDate(S.today())}`,
      });
      return firma;
    }

    S.action('fichaje:in', async () => {
      if (Views.openFichaje()) return S.toast('Ya tienes una jornada abierta.', 'warning');

      const firma = await pedirFirma('Firma de entrada');
      if (!firma) return;

      addTo('fichajes', {
        id: S.uid('fch'),
        userId: Store.user.id,
        fecha: S.today(),
        horaEntrada: S.nowTime(),
        horaSalida: null,
        firmaEntrada: firma,
        // Se guarda también la hora del dispositivo en formato completo: al
        // sincronizar contra el servidor permitirá detectar relojes alterados.
        entradaAt: new Date().toISOString(),
      });
      Store.logAction('clock_in', 'Entrada registrada con firma');
      commit('Entrada registrada. ¡Buena jornada!');
    });

    S.action('fichaje:out', async () => {
      // El fichaje abierto se busca en los datos, no en una variable en memoria:
      // antes, recargar la página impedía cerrar la jornada.
      const fichaje = Views.openFichaje();
      if (!fichaje) return S.toast('No tienes ninguna jornada abierta.', 'warning');

      const descanso = Views.openDescanso();
      if (descanso) {
        const confirmed = await S.confirm({
          title: 'Descanso sin cerrar',
          message: 'Tienes un descanso en curso. Se cerrará automáticamente al fichar la salida.',
          confirmLabel: 'Fichar salida',
        });
        if (!confirmed) return;
      }

      const firma = await pedirFirma('Firma de salida');
      if (!firma) return;

      if (descanso) descanso.horaFin = S.nowTime();
      fichaje.horaSalida = S.nowTime();
      fichaje.firmaSalida = firma;
      fichaje.salidaAt = new Date().toISOString();
      Store.touch('fichajes', fichaje);
      if (descanso) Store.touch('descansos', descanso);

      Store.logAction('clock_out', `Salida registrada · ${S.formatDuration(Views.workedMinutesToday())}`);
      commit(`Salida registrada. Hoy has trabajado ${S.formatDuration(Views.workedMinutesToday())}.`);
    });

    S.action('fichaje:break', async () => {
      if (!Views.openFichaje()) return S.toast('Ficha tu entrada antes de descansar.', 'warning');
      if (Views.openDescanso()) return S.toast('Ya tienes un descanso en curso.', 'warning');

      const values = await S.formModal({
        title: 'Iniciar descanso',
        size: 'sm',
        submitLabel: 'Iniciar',
        fields: [
          {
            name: 'tipo', label: 'Tipo', type: 'select',
            options: [
              { value: 'cafe', label: 'Café' },
              { value: 'comida', label: 'Comida' },
              { value: 'personal', label: 'Asunto personal' },
              { value: 'medico', label: 'Visita médica' },
            ],
          },
          { name: 'motivo', label: 'Nota', type: 'text', placeholder: 'Opcional' },
        ],
      });
      if (!values) return;

      addTo('descansos', {
        id: S.uid('dsc'),
        userId: Store.user.id,
        fecha: S.today(),
        horaInicio: S.nowTime(),
        horaFin: null,
        ...values,
      });
      commit('Descanso iniciado');
    });

    S.action('fichaje:resume', async () => {
      const descanso = Views.openDescanso();
      if (!descanso) return S.toast('No tienes ningún descanso abierto.', 'warning');

      const firma = await pedirFirma('Firma de fin de descanso');
      if (!firma) return;

      descanso.horaFin = S.nowTime();
      descanso.firmaFin = firma;
      commit(`Descanso de ${S.formatDuration(S.minutesBetween(descanso.horaInicio, descanso.horaFin))} registrado`);
    });

    S.action('calendar:prev', () => {
      Views.ui.calendarDate.setMonth(Views.ui.calendarDate.getMonth() - 1);
      refresh();
    });
    S.action('calendar:next', () => {
      Views.ui.calendarDate.setMonth(Views.ui.calendarDate.getMonth() + 1);
      refresh();
    });

    S.action('tareas:new', async () => {
      // La administración reparte trabajo; el empleado solo se organiza el suyo.
      const esAdmin = Store.isBusinessAdmin();
      const values = await S.formModal({
        title: esAdmin ? 'Asignar tarea' : 'Nueva tarea',
        fields: [
          esAdmin && {
            name: 'userId', label: 'Asignar a', type: 'select', required: true,
            options: Store.staff().map((u) => ({ value: u.id, label: u.id === Store.user.id ? `${u.name} (yo)` : u.name })),
          },
          { name: 'titulo', label: 'Título', type: 'text', required: true },
          { name: 'descripcion', label: 'Descripción', type: 'textarea', rows: 2 },
          {
            name: 'prioridad', label: 'Prioridad', type: 'select',
            options: [
              { value: 'baja', label: 'Baja' },
              { value: 'media', label: 'Media' },
              { value: 'alta', label: 'Alta' },
              { value: 'urgente', label: 'Urgente' },
            ],
          },
        ].filter(Boolean),
        values: { prioridad: 'media', userId: Store.user.id },
        submitLabel: esAdmin ? 'Asignar' : 'Crear tarea',
      });
      if (!values) return;

      const destinatario = values.userId || Store.user.id;
      addTo('tareas', {
        id: S.uid('tsk'),
        userId: destinatario,
        titulo: values.titulo,
        descripcion: values.descripcion,
        prioridad: values.prioridad,
        assignedBy: Store.user.id,
        estado: 'pendiente',
        fecha: S.today(),
        createdAt: new Date().toISOString(),
      });
      commit(destinatario === Store.user.id ? 'Tarea creada' : `Tarea asignada a ${Views.staffName(destinatario)}`);
    });

    S.action('tareas:complete', ({ id }) => {
      const tarea = findIn('tareas', id);
      if (!tarea) return;
      tarea.estado = 'completada';
      tarea.completadaAt = new Date().toISOString();
      Store.touch('tareas', tarea);
      commit('¡Tarea completada!');
    });

    S.action('tareas:delete', async ({ id }) => {
      if (!(await confirmDelete('esta tarea'))) return;
      removeFrom('tareas', id);
      commit('Tarea eliminada');
    });

    S.action('vacaciones:new', async () => {
      const values = await S.formModal({
        title: 'Solicitar vacaciones',
        fields: [
          { name: 'fechaInicio', label: 'Primer día', type: 'date', required: true, width: 'half' },
          { name: 'fechaFin', label: 'Último día', type: 'date', required: true, width: 'half' },
          { name: 'motivo', label: 'Motivo', type: 'textarea', rows: 2, placeholder: 'Opcional' },
          { name: 'justificante', label: 'Justificante', type: 'file', accept: '.pdf,.jpg,.jpeg,.png' },
        ],
        values: { fechaInicio: S.today() },
        submitLabel: 'Enviar solicitud',
        onValidate: (data) =>
          data.fechaFin < data.fechaInicio ? { fechaFin: 'El último día no puede ser anterior al primero' } : null,
      });
      if (!values) return;

      const dias = Math.round((S.parseDate(values.fechaFin) - S.parseDate(values.fechaInicio)) / 86400000) + 1;
      const adjunto = await readAttachment(values.justificante);
      addTo('vacaciones', {
        id: S.uid('vac'),
        userId: Store.user.id,
        fechaInicio: values.fechaInicio,
        fechaFin: values.fechaFin,
        dias,
        motivo: values.motivo,
        justificante: adjunto.nombre,
        justificanteDatos: adjunto.datos,
        estado: 'pendiente',
        respuesta: '',
        fechaSolicitud: S.today(),
        createdAt: new Date().toISOString(),
      });
      commit(`Solicitud de ${dias} ${dias === 1 ? 'día' : 'días'} enviada. Tu responsable la revisará.`);
    });

    S.action('vacaciones:cancel', async ({ id }) => {
      if (!(await confirmDelete('esta solicitud'))) return;
      removeFrom('vacaciones', id);
      commit('Solicitud cancelada');
    });
  }

  /* --- Restaurante: mesas, comandas y delivery ------------------------------ */

  function registerRestaurantActions() {
    S.action('mesas:select', ({ id }) => {
      // Colocando el plano, tocar una mesa es agarrarla, no abrirla: si no, al
      // soltarla se abría su cuenta encima y había que cerrarla cada vez.
      if (Views.ui.salaEditando) return;
      Views.ui.selectedMesa = Views.ui.selectedMesa === id ? null : id;
      refresh();
    });

    S.action('mesas:new', async () => {
      const mesas = Store.bucket().mesas;
      const values = await S.formModal({
        title: 'Añadir mesa',
        size: 'sm',
        fields: [
          { name: 'numero', label: 'Número', type: 'number', required: true, min: 1, width: 'half' },
          { name: 'capacidad', label: 'Comensales', type: 'number', required: true, min: 1, max: 20, width: 'half' },
          {
            name: 'zona', label: 'Zona', type: 'select', width: 'half',
            options: [
              { value: 'interior', label: 'Interior' },
              { value: 'terraza', label: 'Terraza' },
              { value: 'barra', label: 'Barra' },
              { value: 'privado', label: 'Reservado' },
            ],
            value: 'interior',
          },
          {
            name: 'forma', label: 'Forma', type: 'select', width: 'half',
            options: [
              { value: 'cuadrada', label: 'Cuadrada' },
              { value: 'redonda', label: 'Redonda' },
              { value: 'alargada', label: 'Alargada' },
            ],
            value: 'cuadrada',
          },
        ],
        values: { numero: mesas.length + 1, capacidad: 4, zona: 'interior', forma: 'cuadrada' },
        submitLabel: 'Añadir',
        onValidate: (data) =>
          mesas.some((m) => Number(m.numero) === Number(data.numero)) ? { numero: 'Ya existe una mesa con ese número' } : null,
      });
      if (!values) return;
      mesas.push({
        id: S.uid('msa'),
        numero: values.numero,
        capacidad: values.capacidad,
        zona: values.zona,
        forma: values.forma,
        estado: 'libre',
      });
      commit('Mesa añadida');
    });

    /* — El plano de la sala — */

    S.action('sala:vista', () => {
      Views.ui.salaVista = Views.ui.salaVista === 'lista' ? 'plano' : 'lista';
      // Colocar mesas solo tiene sentido sobre el plano.
      if (Views.ui.salaVista === 'lista') Views.ui.salaEditando = false;
      refresh();
    });

    S.action('sala:editar', () => {
      Views.ui.salaEditando = !Views.ui.salaEditando;
      if (Views.ui.salaEditando) Views.ui.salaVista = 'plano';
      refresh();
      if (Views.ui.salaEditando) S.toast('Arrastra las mesas hasta dejarlas como en tu local.', 'info', 5000);
    });

    /**
     * Arrastrar mesas por el plano.
     *
     * Va con eventos de puntero y no de ratón porque esto se usa sobre todo en
     * una tablet, con el dedo. Las coordenadas se guardan en porcentaje del
     * contenedor: así el plano se ve igual en el móvil del camarero, en la
     * tablet de la barra y en la pantalla del despacho, que tienen tres
     * anchuras distintas.
     */
    (function habilitarArrastre() {
      let arrastrando = null;

      const dentro = (valor) => Math.max(0, Math.min(92, valor));

      document.addEventListener('pointerdown', (evento) => {
        if (!Views.ui.salaEditando) return;
        const mesa = evento.target.closest('[data-mesa]');
        const plano = evento.target.closest('[data-plano]');
        if (!mesa || !plano) return;

        const caja = plano.getBoundingClientRect();
        arrastrando = {
          id: mesa.dataset.id,
          nodo: mesa,
          caja,
          // Se guarda el punto agarrado dentro de la mesa para que no dé un
          // salto al empezar: se mueve desde donde la tocaste, no centrada.
          dx: evento.clientX - mesa.getBoundingClientRect().left,
          dy: evento.clientY - mesa.getBoundingClientRect().top,
          movida: false,
        };
        mesa.setPointerCapture?.(evento.pointerId);
        mesa.classList.add('is-arrastrando');
      });

      document.addEventListener('pointermove', (evento) => {
        if (!arrastrando) return;
        evento.preventDefault();
        const { caja, nodo, dx, dy } = arrastrando;
        const x = dentro(((evento.clientX - dx - caja.left) / caja.width) * 100);
        const y = dentro(((evento.clientY - dy - caja.top) / caja.height) * 100);
        nodo.style.left = `${x}%`;
        nodo.style.top = `${y}%`;
        arrastrando.x = x;
        arrastrando.y = y;
        arrastrando.movida = true;
      });

      const soltar = () => {
        if (!arrastrando) return;
        const { id, nodo, x, y, movida } = arrastrando;
        nodo.classList.remove('is-arrastrando');
        arrastrando = null;
        if (!movida) return;

        const mesa = Store.bucket()?.mesas?.find((m) => m.id === id);
        if (!mesa) return;
        mesa.x = Math.round(x * 10) / 10;
        mesa.y = Math.round(y * 10) / 10;
        Store.track('mesas', mesa.id);
        Store.save();
      };

      document.addEventListener('pointerup', soltar);
      document.addEventListener('pointercancel', soltar);
    })();

    S.action('mesas:state', ({ id, state }) => {
      const mesa = findIn('mesas', id);
      if (!mesa) return;
      mesa.estado = state;
      Store.touch('mesas', mesa);
      commit(state === 'libre' ? 'Mesa liberada' : `Mesa marcada como ${state}`);
    });

    S.action('mesas:delete', async ({ id }) => {
      if (!(await confirmDelete('esta mesa'))) return;
      removeFrom('mesas', id);
      Views.ui.selectedMesa = null;
      commit('Mesa eliminada');
    });

    S.action('mesas:order', async ({ id }) => {
      const mesa = findIn('mesas', id);
      if (!mesa) return;
      const productos = Store.bucket().productos.filter((p) => p.showInPos !== false);
      if (!productos.length) return S.toast('Añade productos al inventario para tomar comandas.', 'warning');

      const values = await S.formModal({
        title: `Comanda · Mesa ${mesa.numero}`,
        subtitle: 'Unidades de cada artículo, y lo que haya que avisar a cocina',
        fields: [
          // Cantidad y nota van emparejadas por producto: «2 hamburguesas, una
          // sin tomate» es una comanda normal, y con una nota suelta al final
          // en cocina no se sabe a cuál de los dos platos se refería.
          ...productos.flatMap((p) => [
            {
              name: `p_${p.id}`,
              label: `${p.nombre} · ${money(p.precio)}`,
              type: 'number',
              min: 0,
              width: 'half',
              value: 0,
            },
            {
              name: `n_${p.id}`,
              label: 'Nota',
              type: 'text',
              width: 'half',
              placeholder: 'Sin tomate, poco hecho…',
            },
          ]),
          { name: 'notas', label: 'Nota general de la comanda', type: 'textarea', rows: 2, placeholder: 'Alergias, prisa, celebración…' },
        ],
        submitLabel: 'Enviar a cocina',
        onValidate: (data) =>
          productos.every((p) => !Number(data[`p_${p.id}`])) ? { notas: 'Selecciona al menos un artículo' } : null,
      });
      if (!values) return;

      const items = productos
        .map((p) => ({
          productId: p.id,
          nombre: p.nombre,
          precio: Number(p.precio),
          cantidad: Number(values[`p_${p.id}`]) || 0,
          nota: String(values[`n_${p.id}`] || '').trim(),
          // Copiados del producto, no consultados al vuelo: la comanda de hoy
          // tiene que seguir diciendo lo que se sirvió aunque mañana cambie la
          // ficha del plato.
          tiempo: p.tiempo || Store.TIEMPO_POR_DEFECTO,
          alergenos: [...(p.alergenos || [])],
          pagadas: 0,
        }))
        .filter((item) => item.cantidad > 0)
        .map((item) => ({ ...item, subtotal: item.precio * item.cantidad }));

      addTo('pedidos', {
        id: S.uid('pdd'),
        mesaId: mesa.id,
        mesaNumero: mesa.numero,
        // La cuenta se abre al primer pedido y agrupa toda la sentada: se
        // puede pedir tres veces y pagar en cinco, sin mezclarse con la mesa
        // siguiente que ocupe el sitio.
        cuentaId: Store.abrirCuenta(mesa),
        items,
        total: items.reduce((sum, item) => sum + item.subtotal, 0),
        notas: values.notas,
        estado: 'pendiente',
        pagado: false,
        fecha: S.today(),
        hora: S.nowTime(),
        createdBy: Store.user.id,
      });
      mesa.estado = 'ocupada';
      Store.touch('mesas', mesa);
      S.beep({ times: 2 });
      commit('Comanda enviada a cocina');
    });

    S.action('mesas:served', ({ id }) => advanceOrder(id, 'servido'));

    /* — Cobro de la sala — */

    const METODOS = [
      { value: 'efectivo', label: '💵 Efectivo' },
      { value: 'tarjeta', label: '💳 Tarjeta' },
      { value: 'bizum', label: '📱 Bizum' },
    ];

    /**
     * Pide método, propina y (si es efectivo) el dinero entregado.
     *
     * La propina se pregunta aquí y no se calcula sola: en España no hay un
     * porcentaje asumido, y proponer un 10 % por defecto es decidir por el
     * cliente. Se guarda separada del importe porque es del personal, no
     * facturación del negocio.
     */
    async function pedirCobro({ titulo, aCobrar }) {
      const values = await S.formModal({
        title: titulo,
        subtitle: `A cobrar: ${money(aCobrar)}`,
        size: 'sm',
        borrador: false,
        fields: [
          { name: 'metodo', label: 'Forma de pago', type: 'select', options: METODOS, value: 'tarjeta' },
          { name: 'propina', label: `Propina (${moneda()})`, type: 'number', min: 0, step: '0.01', width: 'half', hint: 'Opcional' },
          {
            name: 'entregado', label: `Entregado en efectivo (${moneda()})`, type: 'number', min: 0, step: '0.01', width: 'half',
            hint: 'Solo si paga en efectivo, para calcular el cambio',
          },
        ],
        submitLabel: `Cobrar ${money(aCobrar)}`,
        onValidate: (data) => {
          if (data.metodo !== 'efectivo') return null;
          const entregado = Number(data.entregado) || 0;
          const conPropina = aCobrar + (Number(data.propina) || 0);
          return entregado && entregado < conPropina
            ? { entregado: `Faltan ${money(conPropina - entregado)}` }
            : null;
        },
      });
      if (!values) return null;

      const propina = Number(values.propina) || 0;
      const entregado = Number(values.entregado) || 0;
      if (values.metodo === 'efectivo' && entregado > 0) {
        const cambio = entregado - aCobrar - propina;
        if (cambio > 0) S.toast(`Cambio a devolver: ${money(cambio)}`, 'info', 6000);
      }
      return { metodo: values.metodo, propina };
    }

    /** Aplica el cobro y avisa según cierre la cuenta o quede pendiente. */
    function aplicarCobro(mesaId, datos) {
      const resultado = Store.cobrarCuenta(mesaId, datos);
      if (!resultado) return S.toast('No se pudo registrar el cobro.', 'warning');

      Store.logAction('mesa_cobro', `${money(datos.importe)} en mesa ${resultado.venta.mesaNumero}`);
      commit(
        resultado.cerrada
          ? `Mesa ${resultado.venta.mesaNumero} cobrada y liberada`
          : `Cobrados ${money(datos.importe)} · quedan ${money(resultado.cuenta.pendiente)}`
      );
    }

    S.action('mesas:cobrar', async ({ id }) => {
      const cuenta = Store.cuentaMesa(id);
      if (cuenta.pendiente <= 0) return S.toast('Esta mesa no tiene nada pendiente.', 'info');

      const cobro = await pedirCobro({ titulo: `Cobrar mesa ${cuenta.mesa.numero}`, aCobrar: cuenta.pendiente });
      if (!cobro) return;
      aplicarCobro(id, { ...cobro, importe: cuenta.pendiente, concepto: `Mesa ${cuenta.mesa.numero}` });
    });

    /**
     * Reparto a partes iguales.
     *
     * Cobra UNA parte por llamada, no las N de golpe: en la práctica cada
     * comensal paga con lo suyo — uno en efectivo, otro con tarjeta — y hacer
     * un solo apunte por el total mentiría sobre cómo entró el dinero en caja.
     */
    S.action('mesas:dividir-iguales', async ({ id }) => {
      const cuenta = Store.cuentaMesa(id);
      if (cuenta.pendiente <= 0) return S.toast('Esta mesa no tiene nada pendiente.', 'info');

      const reparto = await S.formModal({
        title: `Dividir mesa ${cuenta.mesa.numero}`,
        subtitle: `Pendiente: ${money(cuenta.pendiente)}`,
        size: 'sm',
        borrador: false,
        fields: [
          {
            name: 'personas', label: '¿Entre cuántas personas?', type: 'number', required: true,
            min: 2, max: 50, value: Math.max(2, Number(cuenta.mesa.capacidad) || 2),
          },
        ],
        submitLabel: 'Calcular',
      });
      if (!reparto) return;

      const personas = Math.max(2, Number(reparto.personas) || 2);
      // Al alza y con la precisión de la moneda del negocio: repartir 30 € entre
      // 3 da 10,00 y cierra; entre 7 daría 4,285… y redondeando a la baja la
      // cuenta no llegaría nunca a cero. En francos CFA, que no tienen
      // céntimos, la parte sube al franco entero por la misma razón.
      const parte = S.techoMoneda(cuenta.pendiente / personas);

      const cobro = await pedirCobro({
        titulo: `1 de ${personas} · mesa ${cuenta.mesa.numero}`,
        aCobrar: Math.min(parte, cuenta.pendiente),
      });
      if (!cobro) return;

      const importe = Math.min(parte, cuenta.pendiente);
      aplicarCobro(id, { ...cobro, importe, concepto: `Mesa ${cuenta.mesa.numero} · 1/${personas}` });
    });

    /**
     * Reparto por productos: cada uno paga lo que ha tomado.
     *
     * Solo se ofrecen las unidades que quedan libres, así dos camareros
     * cobrando a la vez en la misma mesa no pueden cobrar el mismo plato dos
     * veces.
     */
    S.action('mesas:dividir-productos', async ({ id }) => {
      const cuenta = Store.cuentaMesa(id);
      if (cuenta.pendiente <= 0) return S.toast('Esta mesa no tiene nada pendiente.', 'info');

      const disponibles = cuenta.lineas.filter((l) => l.libres > 0);
      if (!disponibles.length) {
        return S.toast('Todos los platos están asignados. Usa «Cobrar» para el resto.', 'info');
      }

      const seleccion = await S.formModal({
        title: `Repartir mesa ${cuenta.mesa.numero}`,
        subtitle: 'Marca lo que paga esta persona',
        fields: disponibles.map((l) => ({
          name: `l_${l.clave}`,
          label: `${l.nombre}${l.nota ? ` (${l.nota})` : ''} · ${money(l.precio)}`,
          type: 'number',
          min: 0,
          max: l.libres,
          width: 'half',
          value: 0,
          hint: `Quedan ${l.libres}`,
        })),
        submitLabel: 'Calcular',
        onValidate: (data) =>
          disponibles.every((l) => !Number(data[`l_${l.clave}`]))
            ? { [`l_${disponibles[0].clave}`]: 'Selecciona al menos un plato' }
            : null,
      });
      if (!seleccion) return;

      const elegidas = disponibles
        .map((l) => ({ linea: l, unidades: Math.min(l.libres, Number(seleccion[`l_${l.clave}`]) || 0) }))
        .filter((x) => x.unidades > 0);

      const importe = Math.round(elegidas.reduce((suma, x) => suma + x.linea.precio * x.unidades, 0) * 100) / 100;

      const cobro = await pedirCobro({
        titulo: `Parte de la mesa ${cuenta.mesa.numero}`,
        aCobrar: importe,
      });
      if (!cobro) return;

      aplicarCobro(id, {
        ...cobro,
        importe,
        lineas: elegidas.map((x) => ({ pedidoId: x.linea.pedidoId, indice: x.linea.indice, unidades: x.unidades })),
        concepto: `Mesa ${cuenta.mesa.numero} · ${elegidas.map((x) => `${x.unidades}× ${x.linea.nombre}`).join(', ')}`,
      });
    });

    /* — Cocina — */

    /**
     * Avanza una comanda. Al servir la última de una mesa, la mesa se libera
     * sola: así la sala refleja el estado real sin intervención manual.
     */
    function advanceOrder(id, next) {
      const pedido = findIn('pedidos', id);
      if (!pedido) return;
      pedido.estado = next;
      pedido[next === 'preparando' ? 'iniciadoAt' : 'servidoAt'] = new Date().toISOString();
      Store.touch('pedidos', pedido);

      // Servir no es cobrar. Antes, al marcar servida la última comanda la
      // mesa se liberaba sola — con la cuenta sin pagar y sin que la venta se
      // hubiera apuntado en ninguna parte. Ahora la mesa solo se libera si no
      // queda nada pendiente de cobro; de eso se encarga `cobrarCuenta`.
      if (next === 'servido' && pedido.mesaId) {
        const bucket = Store.bucket();
        const mesa = bucket.mesas.find((m) => m.id === pedido.mesaId);
        const sinComandasVivas = mesa && !bucket.pedidos.some((p) => p.mesaId === mesa.id && p.estado !== 'servido');
        if (sinComandasVivas && Store.cuentaMesa(mesa.id).pendiente <= 0) {
          mesa.estado = 'libre';
          mesa.cuentaId = null;
          Store.touch('mesas', mesa);
        }
      }
      commit(next === 'preparando' ? 'Comanda en preparación' : 'Comanda servida');
    }

    S.action('cocina:advance', ({ id, next }) => advanceOrder(id, next));

    S.action('cocina:imprimir', ({ id }) => {
      const pedido = findIn('pedidos', id);
      if (!pedido) return;
      Reports.comanda(pedido);
    });

    /* — Leer albaranes con la cámara — */

    /**
     * Abre la cámara (o el carrete) y lee el albarán.
     *
     * `capture="environment"` hace que en una tablet se abra directamente la
     * cámara trasera en vez del selector de archivos, que es lo que quiere
     * quien tiene el papel en la mano.
     */
    S.action('albaran:foto', async () => {
      const entrada = document.createElement('input');
      entrada.type = 'file';
      entrada.accept = 'image/*';
      entrada.capture = 'environment';

      const archivo = await new Promise((listo) => {
        entrada.onchange = () => listo(entrada.files?.[0] || null);
        // Si el usuario cancela no salta ningún evento, así que se suelta la
        // promesa al volver el foco a la ventana.
        window.addEventListener('focus', () => setTimeout(() => listo(entrada.files?.[0] || null), 400), { once: true });
        entrada.click();
      });
      if (!archivo) return;

      const estado = Views.ui.albaran;
      estado.estado = 'trabajando';
      estado.fase = 'preparando la foto';
      estado.progreso = 0;
      refresh();

      try {
        const resultado = await Albaran.procesar(archivo, (fase, progreso) => {
          estado.fase = fase;
          estado.progreso = progreso || 0;
          // Repintar solo la barra: un refresh completo por cada aviso de
          // progreso dejaría la tablet inservible mientras lee.
          const barra = S.$('.gauge__fill');
          const texto = S.$('.panel__text');
          if (barra) barra.style.width = `${Math.round(estado.progreso * 100)}%`;
          if (texto) texto.textContent = `${fase}…`;
        });

        resultado.lineas = Albaran.casar(resultado.lineas, Store.bucket().productos);
        estado.resultado = resultado;
        // Vienen marcadas las que se pueden aplicar sin tocar nada; el resto
        // exige una decisión, y así se ve cuáles son.
        estado.marcadas = new Set(
          resultado.lineas.map((l, i) => (l.productoId && l.fiable ? i : -1)).filter((i) => i >= 0)
        );
        estado.estado = 'revisando';

        if (!resultado.lineas.length) {
          S.toast('No se ha reconocido ninguna línea. Prueba con más luz y el papel de frente.', 'warning', 7000);
        }
      } catch (error) {
        estado.estado = 'vacio';
        S.toast(`No se ha podido leer: ${error.message}`, 'error', 7000);
      }
      refresh();
    });

    S.action('albaran:marcar', ({ id }) => {
      const marcadas = Views.ui.albaran.marcadas;
      const i = Number(id);
      if (marcadas.has(i)) marcadas.delete(i);
      else marcadas.add(i);
      refresh();
    });

    S.action('albaran:asignar', async ({ id }) => {
      const linea = Views.ui.albaran.resultado?.lineas?.[Number(id)];
      if (!linea) return;
      const productos = Store.bucket().productos;

      const values = await S.formModal({
        title: 'A qué producto corresponde',
        subtitle: `${linea.nombre} · ${money(linea.precio)} la unidad`,
        size: 'sm',
        borrador: false,
        fields: [
          {
            name: 'productoId',
            label: 'Producto del catálogo',
            type: 'select',
            options: [
              { value: '', label: '— ninguno, no aplicar —' },
              ...productos.map((p) => ({ value: p.id, label: `${p.nombre}${p.coste ? ` (coste ${money(p.coste)})` : ''}` })),
            ],
            value: linea.productoId || '',
          },
        ],
        submitLabel: 'Asignar',
      });
      if (!values) return;

      const producto = productos.find((p) => p.id === values.productoId);
      linea.productoId = producto ? producto.id : null;
      linea.productoNombre = producto ? producto.nombre : '';
      linea.costeActual = producto ? Number(producto.coste) || 0 : null;
      if (!producto) Views.ui.albaran.marcadas.delete(Number(id));
      else Views.ui.albaran.marcadas.add(Number(id));
      refresh();
    });

    S.action('albaran:aplicar', () => {
      const estado = Views.ui.albaran;
      const productos = Store.bucket().productos;
      let cambiados = 0;

      for (const [i, linea] of (estado.resultado?.lineas || []).entries()) {
        if (!estado.marcadas.has(i) || !linea.productoId) continue;
        const producto = productos.find((p) => p.id === linea.productoId);
        if (!producto) continue;
        producto.coste = linea.precio;
        producto.updatedAt = new Date().toISOString();
        Store.track('productos', producto.id);
        cambiados += 1;
      }

      // Queda en el registro de auditoría: cambiar costes mueve los márgenes
      // de todo el negocio, y tiene que poder saberse quién y cuándo.
      Store.logAction(
        'albaran_costes',
        `${cambiados} costes desde albarán${estado.resultado?.proveedor ? ` de ${estado.resultado.proveedor}` : ''}`
      );
      estado.estado = 'vacio';
      estado.resultado = null;
      estado.marcadas = new Set();
      commit(`${cambiados} coste${cambiados === 1 ? '' : 's'} actualizado${cambiados === 1 ? '' : 's'}`);
    });

    S.action('albaran:descartar', () => {
      Object.assign(Views.ui.albaran, { estado: 'vacio', resultado: null, marcadas: new Set(), progreso: 0 });
      refresh();
    });

    S.action('albaran:sin-conexion', async () => {
      const a = Views.ui.albaran;
      a.descargando = true;
      a.descarga = 0;
      refresh();

      try {
        await Albaran.prepararSinConexion((hechas, total) => {
          a.descarga = hechas / total;
          refresh();
        });
        a.sinConexion = true;
        S.toast('Listo. El lector ya funciona sin conexión.', 'success');
      } catch (error) {
        // Decir por qué ha fallado importa: casi siempre es que se ha caído la
        // línea a mitad, y entonces basta con volver a darle.
        a.sinConexion = false;
        S.toast(`No se pudo descargar el lector: ${error.message}. Inténtalo otra vez con línea.`, 'error', 9000);
      } finally {
        a.descargando = false;
        refresh();
      }
    });

    S.action('prevision:imprimir', () => {
      const compra = Analisis.compras(Store.bucket());
      if (!compra.lineas.length) return S.toast('No hace falta comprar nada ahora mismo.', 'info');
      Reports.listaCompra(compra);
    });

    S.action('mesas:imprimir', ({ id }) => {
      const cuenta = Store.cuentaMesa(id);
      if (!cuenta.cuentaId) return S.toast('Esta mesa no tiene cuenta abierta.', 'info');
      Reports.cuentaMesa(cuenta.mesa, cuenta);
    });

    /**
     * El modo pantalla oculta la navegación y se refresca solo. Pensado para
     * una tele colgada en cocina, que no es táctil.
     */
    S.action('cocina:screen', () => {
      document.body.classList.add('tv-mode');
      navigate('cocinaTv');
      startKitchenRefresh();
      // Mantener la pantalla encendida mientras dure el servicio.
      if (navigator.wakeLock) {
        navigator.wakeLock.request('screen').then((lock) => { wakeLock = lock; }).catch(() => {});
      }
      S.toast('Modo pantalla activo. Las comandas se marcan desde la tablet.', 'info', 5000);
    });

    S.action('cocina:screen-exit', () => {
      document.body.classList.remove('tv-mode');
      stopKitchenRefresh();
      if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
      navigate('cocina');
    });

    S.action('cocina:new', async () => {
      const bucket = Store.bucket();
      const productos = bucket.productos.filter((p) => p.showInPos !== false);
      if (!productos.length) return S.toast('Añade productos al inventario para tomar comandas.', 'warning');

      const values = await S.formModal({
        title: 'Nueva comanda',
        fields: [
          {
            name: 'mesaId', label: 'Mesa', type: 'select',
            options: [
              { value: '', label: 'Para llevar' },
              ...bucket.mesas.map((m) => ({ value: m.id, label: `Mesa ${m.numero} · ${m.capacidad} pax` })),
            ],
          },
          ...productos.map((p) => ({
            name: `p_${p.id}`, label: `${p.nombre} · ${money(p.precio)}`,
            type: 'number', min: 0, width: 'half', value: 0,
          })),
          { name: 'notas', label: 'Notas para cocina', type: 'textarea', rows: 2 },
        ],
        submitLabel: 'Enviar a cocina',
        onValidate: (data) => (productos.every((p) => !Number(data[`p_${p.id}`])) ? { notas: 'Selecciona al menos un artículo' } : null),
      });
      if (!values) return;

      const items = productos
        .map((p) => ({ nombre: p.nombre, precio: Number(p.precio), cantidad: Number(values[`p_${p.id}`]) || 0 }))
        .filter((item) => item.cantidad > 0)
        .map((item) => ({ ...item, subtotal: item.precio * item.cantidad }));

      const mesa = bucket.mesas.find((m) => m.id === values.mesaId);
      addTo('pedidos', {
        id: S.uid('pdd'),
        mesaId: mesa ? mesa.id : null,
        mesaNumero: mesa ? mesa.numero : null,
        items,
        total: items.reduce((sum, item) => sum + item.subtotal, 0),
        notas: values.notas,
        estado: 'pendiente',
        fecha: S.today(),
        hora: S.nowTime(),
        createdBy: Store.user.id,
      });
      if (mesa) {
        mesa.estado = 'ocupada';
        Store.touch('mesas', mesa);
      }
      S.beep({ times: 2 });
      commit('Comanda enviada a cocina');
    });

    S.action('delivery:new', async () => {
      const productos = Store.bucket().productos.filter((p) => p.showInPos !== false);
      const values = await S.formModal({
        title: 'Nuevo pedido a domicilio',
        fields: [
          { name: 'cliente', label: 'Cliente', type: 'text', required: true },
          { name: 'telefono', label: 'Teléfono', type: 'tel', required: true, width: 'half' },
          { name: 'direccion', label: 'Dirección de entrega', type: 'text', required: true },
          ...productos.map((p) => ({
            name: `p_${p.id}`,
            label: `${p.nombre} · ${money(p.precio)}`,
            type: 'number',
            min: 0,
            width: 'half',
            value: 0,
          })),
          { name: 'notas', label: 'Notas', type: 'textarea', rows: 2 },
        ],
        submitLabel: 'Crear pedido',
        onValidate: (data) =>
          productos.length && productos.every((p) => !Number(data[`p_${p.id}`]))
            ? { notas: 'Selecciona al menos un artículo' }
            : null,
      });
      if (!values) return;

      // El total se calcula de verdad: antes se guardaba siempre 0 €.
      // `productId` es lo que faltaba para que este pedido contara en algo
      // más que su propia lista: sin él, ni el almacén se enteraba de que
      // salían ingredientes, ni Rentabilidad ni Previsión veían estas ventas.
      const items = productos
        .map((p) => ({ productId: p.id, nombre: p.nombre, precio: Number(p.precio), cantidad: Number(values[`p_${p.id}`]) || 0 }))
        .filter((item) => item.cantidad > 0)
        .map((item) => ({ ...item, subtotal: item.precio * item.cantidad }));

      const pedido = {
        id: S.uid('dlv'),
        cliente: values.cliente,
        telefono: values.telefono,
        direccion: values.direccion,
        notas: values.notas,
        items,
        total: items.reduce((sum, item) => sum + item.subtotal, 0),
        estado: 'pendiente',
        fecha: S.today(),
        hora: S.nowTime(),
        createdAt: new Date().toISOString(),
      };
      addTo('deliveryOrders', pedido);

      // El ingrediente sale del almacén al aceptar el pedido, no al
      // entregarlo: es cuando cocina se compromete a prepararlo. Si el
      // pedido se cancela después, `delivery:delete` lo devuelve.
      for (const item of items) Store.moverStock(item.productId, -item.cantidad, 'venta', pedido.id);

      commit('Pedido creado');
    });

    S.action('delivery:advance', async ({ id }) => {
      const order = findIn('deliveryOrders', id);
      if (!order) return;

      if (order.estado === 'pendiente') {
        order.estado = 'en_reparto';
        return commit('Pedido en reparto');
      }

      // Al entregarlo se pregunta cómo ha pagado, igual que en la sala: antes
      // se apuntaba siempre como efectivo aunque hubiera pagado con tarjeta,
      // y eso desmontaba el desglose de formas de pago en Ventas.
      const cobro = await pedirCobro({ titulo: `Entrega · ${order.cliente}`, aCobrar: order.total });
      if (!cobro) return;

      order.estado = 'entregado';
      // Los `items` viajan a la venta: sin ellos, esta entrega no contaría
      // para Rentabilidad ni para Previsión, que leen `venta.items`.
      addTo('ventas', {
        id: S.uid('vta'),
        concepto: `Delivery · ${order.cliente}`,
        importe: order.total,
        metodo: cobro.metodo,
        propina: cobro.propina,
        items: order.items.map((item) => ({ productId: item.productId, nombre: item.nombre, quantity: item.cantidad, price: item.precio })),
        fecha: S.today(),
        hora: S.nowTime(),
        createdBy: Store.user.id,
      });
      commit('Pedido entregado y facturado');
    });

    // El teléfono del pedido ya se pedía al crearlo y no se usaba para nada
    // más que enseñarlo en la lista. Avisar de que el pedido va de camino
    // reduce las llamadas de "¿dónde está mi pedido?" a mitad de reparto, que
    // es tiempo del repartidor y del que está en caja.
    S.action('delivery:whatsapp', ({ id }) => {
      const order = findIn('deliveryOrders', id);
      if (!order) return;
      const mensajes = {
        pendiente: `Hola ${order.cliente}, hemos recibido tu pedido de ${Store.business.name} por ${money(order.total)}. Te avisamos cuando salga.`,
        en_reparto: `Hola ${order.cliente}, tu pedido de ${Store.business.name} ya va de camino a ${order.direccion}.`,
        entregado: `Hola ${order.cliente}, gracias por tu pedido en ${Store.business.name}.`,
      };
      const url = S.waLink(order.telefono, mensajes[order.estado] || mensajes.pendiente);
      if (!url) return S.toast('Este pedido no tiene un teléfono válido.', 'warning', 5000);
      window.open(url, '_blank', 'noopener');
    });

    S.action('delivery:delete', async ({ id }) => {
      const order = findIn('deliveryOrders', id);
      if (!order) return;

      // Uno ya entregado tiene una venta hecha y facturada: borrarlo aquí la
      // dejaría huérfana, con un ingreso en los libros que ya no se puede
      // explicar. Esa venta se anula desde Ventas, con su motivo por escrito.
      if (order.estado === 'entregado') {
        return S.toast('Este pedido ya está entregado y facturado. Anula la venta desde Ventas si hace falta.', 'info');
      }

      if (!(await confirmDelete('este pedido'))) return;

      // El ingrediente había salido del almacén al crear el pedido: cancelar
      // sin devolverlo dejaría el inventario corto sin que nadie supiera por qué.
      for (const item of order.items || []) {
        if (item.productId) Store.moverStock(item.productId, item.cantidad, 'anulacion', order.id);
      }

      removeFrom('deliveryOrders', id);
      commit('Pedido eliminado y stock repuesto');
    });
  }

  /* --- Chat y mensajes ------------------------------------------------------ */

  let pendingAttachment = null;

  S.action('chat:attach', async () => {
    const input = S.el('input', { type: 'file', accept: 'image/*' });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        pendingAttachment = await S.readFileAsDataURL(file, 1.5);
        const label = $('#chat-attachment');
        if (label) label.textContent = `📎 ${file.name}`;
      } catch (error) {
        S.toast(error.message, 'error');
      }
    });
    input.click();
  });

  function sendSupportMessage(event) {
    event.preventDefault();
    const field = $('#chat-message');
    const content = field.value.trim();
    if (!content) return;

    const bucket = Store.bucket();
    addTo('chatMessages', {
      id: S.uid('msg'),
      fromUserId: Store.user.id,
      fromUserName: Store.user.name,
      contenido: content,
      fecha: S.today(),
      hora: S.nowTime(),
      image: pendingAttachment,
      createdAt: new Date().toISOString(),
    });
    pendingAttachment = null;
    Store.save();
    refresh();

    setTimeout(() => {
      addTo('chatMessages', {
        id: S.uid('msg'),
        fromUserId: 'synkra',
        fromUserName: 'Soporte Synkra',
        contenido: `Gracias, ${Store.user.name.split(' ')[0]}. Hemos recibido tu mensaje y te respondemos en menos de 24 h.`,
        fecha: S.today(),
        hora: S.nowTime(),
        createdAt: new Date().toISOString(),
      });
      Store.save();
      if (currentView === 'soporte') refresh();
      S.toast('Nueva respuesta de Soporte Synkra', 'info');
    }, 1200);
  }

  function sendStaffMessage(event) {
    event.preventDefault();
    const field = $('#mensaje-contenido');
    const content = field.value.trim();
    if (!content) return;

    addTo('mensajes', {
      id: S.uid('msg'),
      fromUserId: Store.user.id,
      toUserId: 'admin',
      contenido: content,
      fecha: S.today(),
      hora: S.nowTime(),
      leido: false,
      createdAt: new Date().toISOString(),
    });
    commit('Mensaje enviado');
  }

  /* --- RRHH: ausencias, nóminas y bandeja ----------------------------------- */

  function registerHrActions() {
    /* — Aprobación de vacaciones — */
    const resolver = async (id, estado) => {
      const vacacion = findIn('vacaciones', id);
      if (!vacacion) return;
      const persona = Views.staffName(vacacion.userId);

      const values = await S.formModal({
        title: estado === 'aprobada' ? `Aprobar vacaciones de ${persona}` : `Denegar vacaciones de ${persona}`,
        subtitle: `${S.formatDate(vacacion.fechaInicio)} – ${S.formatDate(vacacion.fechaFin)} · ${vacacion.dias} ${vacacion.dias === 1 ? 'día' : 'días'}`,
        size: 'sm',
        submitLabel: estado === 'aprobada' ? 'Aprobar' : 'Denegar',
        fields: [{ name: 'respuesta', label: 'Comentario para la persona', type: 'textarea', rows: 2, placeholder: 'Opcional' }],
      });
      if (!values) return;

      vacacion.estado = estado;
      vacacion.respuesta = values.respuesta || '';
      vacacion.resueltaPor = Store.user.id;
      vacacion.resueltaEl = new Date().toISOString();

      // La respuesta llega como mensaje, para que la persona se entere.
      addTo('mensajes', {
        id: S.uid('msg'),
        fromUserId: Store.user.id,
        toUserId: vacacion.userId,
        contenido: `Tu solicitud de vacaciones del ${S.formatDate(vacacion.fechaInicio)} al ${S.formatDate(vacacion.fechaFin)} ha sido ${estado}.${values.respuesta ? ' ' + values.respuesta : ''}`,
        fecha: S.today(),
        hora: S.nowTime(),
        leido: false,
        createdAt: new Date().toISOString(),
      });

      Store.logAction('vacaciones_' + estado, `${persona}: ${vacacion.dias} días`);
      commit(estado === 'aprobada' ? 'Vacaciones aprobadas' : 'Solicitud denegada');
    };

    S.action('ausencias:approve', ({ id }) => resolver(id, 'aprobada'));
    S.action('ausencias:deny', ({ id }) => resolver(id, 'denegada'));

    /* — Nóminas — */
    const shiftMonth = (delta) => {
      const [year, month] = Views.ui.nominaMonth.split('-').map(Number);
      const date = new Date(year, month - 1 + delta, 1);
      Views.ui.nominaMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      refresh();
    };
    S.action('nominas:prev', () => shiftMonth(-1));
    S.action('nominas:next', () => shiftMonth(1));

    /** Calcula la nómina de una persona para un mes concreto. */
    function buildNomina(user, month) {
      const minutos = Views.monthMinutes(user.id, month);
      const extras = Views.monthExtraMinutes(user.id, month);
      const extra = (extras / 60) * Views.EXTRA_RATE;
      const base = Number(user.salary) || 0;
      return {
        id: S.uid('nom'),
        userId: user.id,
        mes: month,
        base,
        extra,
        total: base + extra,
        minutos,
        minutosExtra: extras,
        fechaPublicacion: S.today(),
        publicadaPor: Store.user.id,
        createdAt: new Date().toISOString(),
      };
    }

    const publish = (user, month) => {
      const bucket = Store.bucket();
      // Republicar sustituye la anterior en vez de duplicarla.
      bucket.nominas = bucket.nominas.filter((n) => !(n.userId === user.id && n.mes === month));
      addTo('nominas', buildNomina(user, month));
    };

    S.action('nominas:publish', ({ id }) => {
      const user = Store.staff().find((candidate) => candidate.id === id);
      if (!user) return;
      publish(user, Views.ui.nominaMonth);
      Store.logAction('nomina_publish', `${user.name} · ${Views.ui.nominaMonth}`);
      commit(`Nómina de ${user.name} publicada`);
    });

    S.action('nominas:publish-all', async () => {
      const month = Views.ui.nominaMonth;
      const equipo = Store.staff().filter((u) => u.status === 'activo');
      if (!equipo.length) return S.toast('No hay personas activas en el equipo.', 'warning');

      const confirmed = await S.confirm({
        title: `Publicar ${equipo.length} nóminas`,
        message: `Se publicarán las nóminas de ${month} para todo el equipo activo. Las ya publicadas se recalcularán.`,
        confirmLabel: 'Publicar',
      });
      if (!confirmed) return;

      for (const user of equipo) publish(user, month);
      Store.logAction('nomina_publish_all', `${equipo.length} nóminas de ${month}`);
      commit(`${equipo.length} nóminas publicadas`);
    });

    S.action('nominas:unpublish', async ({ id }) => {
      if (!(await confirmDelete('esta nómina'))) return;
      removeFrom('nominas', id);
      commit('Nómina retirada');
    });

    S.action('nominas:export', () => {
      const month = Views.ui.nominaMonth;
      const equipo = Store.staff().filter((u) => u.status === 'activo');
      if (!equipo.length) return S.toast('No hay personas activas que exportar.', 'warning');

      const rows = [
        ['Persona', 'Puesto', 'Horas', 'Horas extra', `Base (${moneda()})`, `Extra (${moneda()})`, `Total (${moneda()})`],
        ...equipo.map((user) => {
          const n = buildNomina(user, month);
          return [
            user.name, user.position || '',
            (n.minutos / 60).toFixed(2), (n.minutosExtra / 60).toFixed(2),
            n.base.toFixed(2), n.extra.toFixed(2), n.total.toFixed(2),
          ];
        }),
      ];
      const csv = S.filasCsv(rows);
      S.downloadFile(`﻿${csv}`, `nominas_${Store.business.code}_${month}.csv`, 'text/csv;charset=utf-8');
      S.toast('Resumen de nóminas descargado', 'success');
    });

    S.action('nominas:download', ({ id }) => {
      const nomina = findIn('nominas', id);
      if (!nomina) return;
      const user = Store.staff().find((candidate) => candidate.id === nomina.userId);
      const texto = [
        `${Store.business.name}`,
        `Nómina de ${nomina.mes}`,
        '',
        `Persona:            ${user ? user.name : nomina.userId}`,
        `Puesto:             ${user?.position || '—'}`,
        '',
        `Horas trabajadas:   ${S.formatDuration(nomina.minutos)}`,
        `Horas extra:        ${S.formatDuration(nomina.minutosExtra)}`,
        '',
        `Salario base:       ${money(nomina.base)}`,
        `Horas extra:        ${money(nomina.extra)}`,
        `TOTAL BRUTO:        ${money(nomina.total)}`,
        '',
        `Publicada el ${S.formatDate(nomina.fechaPublicacion)}`,
        '',
        'Documento informativo generado por SynkraOS. No sustituye a la nómina oficial.',
      ].join('\n');
      S.downloadFile(texto, `nomina_${nomina.mes}_${(user?.name || 'empleado').replace(/\s+/g, '_')}.txt`, 'text/plain;charset=utf-8');
      S.toast('Nómina descargada', 'success');
    });

    /* — Bandeja — */
    S.action('bandeja:open', ({ id }) => {
      Views.ui.selectedChat = id;
      // Al abrir el hilo, sus mensajes dejan de estar sin leer.
      for (const mensaje of Store.bucket().mensajes) {
        if (mensaje.fromUserId === id) mensaje.leido = true;
      }
      Store.save();
      refresh();
    });
  }

  function sendAdminMessage(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = $('#bandeja-mensaje');
    const content = field.value.trim();
    if (!content) return;

    addTo('mensajes', {
      id: S.uid('msg'),
      fromUserId: Store.user.id,
      toUserId: form.dataset.user,
      contenido: content,
      fecha: S.today(),
      hora: S.nowTime(),
      leido: false,
      createdAt: new Date().toISOString(),
    });
    commit('Mensaje enviado');
  }

  /* --- Clientes y fidelización ---------------------------------------------- */

  function registerLoyaltyActions() {
    const clientFields = [
      { name: 'nombre', label: 'Nombre', type: 'text', required: true },
      { name: 'telefono', label: 'Teléfono', type: 'tel', width: 'half', placeholder: '+34 600 000 000' },
      { name: 'email', label: 'Email', type: 'email', width: 'half' },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, placeholder: 'Preferencias, alergias, historial…' },
    ];

    S.action('clientes:new', async () => {
      const values = await S.formModal({ title: 'Nuevo cliente', fields: clientFields, submitLabel: 'Guardar cliente' });
      if (!values) return;
      addTo('clientes', {
        id: S.uid('cli'),
        ...values,
        puntos: 0,
        visitas: 0,
        gastado: 0,
        createdAt: new Date().toISOString(),
      });
      commit('Cliente añadido');
    });

    S.action('clientes:edit', async ({ id }) => {
      const cliente = findIn('clientes', id);
      if (!cliente) return;
      const values = await S.formModal({ title: 'Editar cliente', fields: clientFields, values: cliente, submitLabel: 'Guardar cambios' });
      if (!values) return;
      editIn('clientes', cliente, values);
      commit('Cliente actualizado');
    });

    S.action('clientes:delete', async ({ id }) => {
      if (!(await confirmDelete('esta ficha de cliente'))) return;
      removeFrom('clientes', id);
      commit('Cliente eliminado');
    });

    S.action('clientes:visit', async ({ id }) => {
      const cliente = findIn('clientes', id);
      if (!cliente) return;

      const values = await S.formModal({
        title: `Visita de ${cliente.nombre}`,
        subtitle: 'Cada euro gastado suma un punto',
        size: 'sm',
        submitLabel: 'Registrar',
        fields: [
          { name: 'importe', label: `Importe gastado (${moneda()})`, type: 'number', required: true, min: 0, step: '0.01' },
          { name: 'registrarVenta', label: 'Registrar también como venta', type: 'checkbox', value: true },
        ],
      });
      if (!values) return;

      cliente.visitas = (Number(cliente.visitas) || 0) + 1;
      cliente.gastado = (Number(cliente.gastado) || 0) + values.importe;
      cliente.puntos = (Number(cliente.puntos) || 0) + Math.floor(values.importe);
      cliente.ultimaVisita = S.today();

      if (values.registrarVenta && Store.hasModule('sales')) {
        addTo('ventas', {
          id: S.uid('vta'),
          concepto: `Visita · ${cliente.nombre}`,
          importe: values.importe,
          metodo: 'efectivo',
          fecha: S.today(),
          hora: S.nowTime(),
          clienteId: cliente.id,
          createdBy: Store.user.id,
        });
      }
      commit(`Visita registrada · +${Math.floor(values.importe)} puntos`);
    });

    S.action('clientes:redeem', async ({ id }) => {
      const cliente = findIn('clientes', id);
      if (!cliente) return;
      if ((Number(cliente.puntos) || 0) < 100) return S.toast('Necesita al menos 100 puntos.', 'warning');

      const confirmed = await S.confirm({
        title: `Canjear premio de ${cliente.nombre}`,
        message: `Se descontarán 100 puntos. Le quedarán ${cliente.puntos - 100}.`,
        confirmLabel: 'Canjear',
      });
      if (!confirmed) return;

      cliente.puntos -= 100;
      Store.logAction('loyalty_redeem', `${cliente.nombre} canjeó 100 puntos`);
      commit('Premio canjeado');
    });
  }

  /* --- Vertical taller: vehículos y órdenes de reparación -------------------- */

  function registerWorkshopActions() {
    const clienteOptions = () => Store.bucket().clientes.map((c) => ({ value: c.id, label: c.nombre }));

    const vehicleFields = () => [
      { name: 'matricula', label: 'Matrícula', type: 'text', required: true, placeholder: '0000 XXX', width: 'half' },
      {
        name: 'clienteId', label: 'Titular', type: 'select', required: true,
        options: clienteOptions(), width: 'half',
        hint: 'La ficha guarda el historial del coche aunque cambie de dueño',
      },
      { name: 'marca', label: 'Marca', type: 'text', required: true, width: 'half', placeholder: 'Seat' },
      { name: 'modelo', label: 'Modelo', type: 'text', required: true, width: 'half', placeholder: 'León 1.5 TSI' },
      { name: 'anio', label: 'Año', type: 'number', min: 1950, max: new Date().getFullYear() + 1, width: 'half' },
      { name: 'km', label: 'Kilómetros', type: 'number', min: 0, width: 'half' },
      {
        name: 'combustible', label: 'Combustible', type: 'select', width: 'half',
        options: [
          { value: 'gasolina', label: 'Gasolina' },
          { value: 'diesel', label: 'Diésel' },
          { value: 'hibrido', label: 'Híbrido' },
          { value: 'electrico', label: 'Eléctrico' },
          { value: 'glp', label: 'GLP' },
        ],
      },
      { name: 'bastidor', label: 'Bastidor (VIN)', type: 'text', width: 'half', placeholder: 'Opcional' },
      { name: 'proximaItv', label: 'Próxima ITV', type: 'date', width: 'half' },
      { name: 'proximaRevision', label: 'Próxima revisión', type: 'date', width: 'half' },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2, placeholder: 'Manías del cliente, avisos, historial…' },
    ];

    /** La matrícula identifica al vehículo: no puede repetirse en el taller. */
    const plateTaken = (matricula, exceptId) =>
      Store.bucket().vehiculos.some(
        (v) => v.id !== exceptId && S.normalize(v.matricula).replace(/\s+/g, '') === S.normalize(matricula).replace(/\s+/g, '')
      );

    S.action('vehiculos:avisar-todos', async () => {
      const pendientes = Cobrar.revisionesPorAvisar();
      if (!pendientes.length) return S.toast('No hay ninguna ITV ni revisión a la vista.', 'info');

      await tandaDeAvisos({
        titulo: 'Avisar de ITV y revisiones',
        explicacion:
          'A estos clientes se les acaba la ITV o la revisión. Avisarles es la forma más barata de que ' +
          'vuelvan: un coche al que se le pasa la ITV va a ir a algún taller, y la pregunta es si al tuyo.',
        items: pendientes,
        nombreDe: (a) => `${a.cliente?.nombre || 'Sin nombre'} · ${a.vehiculo.matricula}`,
        detalleDe: (a) =>
          `${S.capitalize(a.que)} ${a.dias < 0 ? `vencida hace ${Math.abs(a.dias)} días` : a.dias === 0 ? 'vence hoy' : `en ${a.dias} días`}` +
          ` · ${`${a.vehiculo.marca || ''} ${a.vehiculo.modelo || ''}`.trim()}`,
        alEnviar: (a) => Cobrar.avisarRevision(a.vehiculo.matricula, a.campo),
      });
    });

    S.action('vehiculos:new', async () => {
      if (!Store.bucket().clientes.length) {
        S.toast('Antes de dar de alta un vehículo, crea la ficha de su titular en Clientes.', 'warning', 6000);
        return navigate('clientes');
      }
      const values = await S.formModal({
        title: 'Nuevo vehículo',
        fields: vehicleFields(),
        values: { combustible: 'gasolina', km: 0 },
        submitLabel: 'Guardar ficha',
        onValidate: (data) => (plateTaken(data.matricula) ? { matricula: 'Ya existe un vehículo con esa matrícula' } : null),
      });
      if (!values) return;

      addTo('vehiculos', { id: S.uid('veh'), ...values, createdAt: new Date().toISOString() });
      Store.logAction('vehiculo_create', `${values.matricula} · ${values.marca} ${values.modelo}`);
      commit('Vehículo dado de alta');
    });

    S.action('vehiculos:edit', async ({ id }) => {
      const vehiculo = findIn('vehiculos', id);
      if (!vehiculo) return;
      const values = await S.formModal({
        title: `Ficha de ${vehiculo.matricula}`,
        fields: vehicleFields(),
        values: vehiculo,
        submitLabel: 'Guardar cambios',
        onValidate: (data) => (plateTaken(data.matricula, id) ? { matricula: 'Otra ficha ya usa esa matrícula' } : null),
      });
      if (!values) return;
      editIn('vehiculos', vehiculo, values);
      commit('Ficha actualizada');
    });

    S.action('vehiculos:delete', async ({ id }) => {
      const ordenes = Store.bucket().ordenes.filter((o) => o.vehiculoId === id);
      if (ordenes.length) {
        return S.toast(`No se puede borrar: el vehículo tiene ${ordenes.length} órdenes en su historial.`, 'error', 6000);
      }
      if (!(await confirmDelete('esta ficha de vehículo'))) return;
      removeFrom('vehiculos', id);
      commit('Ficha eliminada');
    });

    S.action('vehiculos:history', ({ id }) => {
      const vehiculo = findIn('vehiculos', id);
      if (!vehiculo) return;
      const ordenes = Store.bucket()
        .ordenes.filter((o) => o.vehiculoId === id)
        .sort((a, b) => String(b.fecha).localeCompare(a.fecha));

      S.Modal.open({
        title: `${vehiculo.matricula} · ${vehiculo.marca} ${vehiculo.modelo}`,
        subtitle: `${Views.clienteName(vehiculo.clienteId)} · ${S.number(vehiculo.km)} km`,
        size: 'lg',
        build: () => {
          const body = S.el('div', { class: 'modal__body' });
          const gastado = ordenes.filter((o) => o.estado === 'facturada').reduce((sum, o) => sum + o.total, 0);

          body.append(
            S.el('p', { class: 'panel__text', text: `${ordenes.length} intervenciones · ${S.money(gastado)} facturados en total.` })
          );

          if (!ordenes.length) {
            body.append(S.el('p', { class: 'field__static', text: 'Este vehículo aún no tiene intervenciones registradas.' }));
          }
          for (const orden of ordenes) {
            const detalle = orden.lineas.map((l) => `${l.cantidad}× ${l.nombre}`).join(', ');
            body.append(
              S.el('article', { class: 'row' }, [
                S.el('div', { class: 'row__main' }, [
                  S.el('p', { class: 'row__title', text: `${orden.numero} · ${S.formatDate(orden.fecha)}` }),
                  S.el('p', { class: 'row__sub', text: detalle }),
                  S.el('p', { class: 'row__meta', text: `${(Views.ORDEN_FLOW[orden.estado] || {}).label || orden.estado}${orden.kmEntrada ? ' · ' + S.number(orden.kmEntrada) + ' km' : ''}` }),
                ]),
                S.el('strong', { class: 'row__amount', text: S.money(orden.total) }),
              ])
            );
          }
          return body;
        },
      });
    });

    /* — Presupuestos y órdenes — */

    /** Numeración correlativa por negocio: OR-0001, OR-0002… */
    function nextOrderNumber() {
      const numeros = Store.bucket()
        .ordenes.map((o) => Number(String(o.numero).replace(/\D/g, '')))
        .filter(Number.isFinite);
      return `OR-${String((numeros.length ? Math.max(...numeros) : 0) + 1).padStart(4, '0')}`;
    }

    S.action('ordenes:new', async ({ id }) => {
      const bucket = Store.bucket();
      if (!bucket.vehiculos.length) {
        S.toast('Da de alta un vehículo antes de presupuestar.', 'warning');
        return navigate('vehiculos');
      }

      const manoObra = bucket.servicios.filter((s) => s.activo);
      const piezas = bucket.productos;

      const values = await S.formModal({
        title: 'Nuevo presupuesto',
        subtitle: 'Indica unidades de mano de obra y recambios',
        size: 'lg',
        fields: [
          {
            name: 'vehiculoId', label: 'Vehículo', type: 'select', required: true,
            options: bucket.vehiculos.map((v) => ({ value: v.id, label: `${v.matricula} · ${v.marca} ${v.modelo}` })),
            value: id || undefined,
          },
          { name: 'kmEntrada', label: 'Kilómetros de entrada', type: 'number', min: 0, width: 'half' },
          ...manoObra.map((s) => ({
            name: `o_${s.id}`, label: `${s.nombre} · ${money(s.precio)}`,
            type: 'number', min: 0, width: 'half', value: 0,
          })),
          ...piezas.map((p) => ({
            name: `p_${p.id}`, label: `${p.nombre} · ${money(p.precio)} (${p.stock} uds)`,
            type: 'number', min: 0, width: 'half', value: 0,
          })),
          { name: 'notas', label: 'Notas y avería declarada', type: 'textarea', rows: 2, placeholder: 'Qué dice el cliente que le pasa…' },
        ],
        submitLabel: 'Crear presupuesto',
        onValidate: (data) => {
          const algo = [...manoObra, ...piezas].some((item) => Number(data[`o_${item.id}`]) || Number(data[`p_${item.id}`]));
          return algo ? null : { notas: 'Añade al menos una línea de mano de obra o un recambio' };
        },
      });
      if (!values) return;

      const lineas = [
        ...manoObra
          .map((s) => ({ tipo: 'obra', refId: s.id, nombre: s.nombre, precio: Number(s.precio), cantidad: Number(values[`o_${s.id}`]) || 0 }))
          .filter((l) => l.cantidad > 0),
        ...piezas
          .map((p) => ({ tipo: 'pieza', refId: p.id, nombre: p.nombre, precio: Number(p.precio), cantidad: Number(values[`p_${p.id}`]) || 0 }))
          .filter((l) => l.cantidad > 0),
      ].map((l) => ({ ...l, subtotal: l.precio * l.cantidad }));

      const vehiculo = bucket.vehiculos.find((v) => v.id === values.vehiculoId);
      if (values.kmEntrada && vehiculo) vehiculo.km = values.kmEntrada;

      addTo('ordenes', {
        id: S.uid('ord'),
        numero: nextOrderNumber(),
        vehiculoId: values.vehiculoId,
        clienteId: vehiculo ? vehiculo.clienteId : null,
        kmEntrada: values.kmEntrada || null,
        lineas,
        total: lineas.reduce((sum, l) => sum + l.subtotal, 0),
        estado: 'pendiente',
        notas: values.notas,
        fecha: S.today(),
        createdBy: Store.user.id,
        createdAt: new Date().toISOString(),
      });

      Store.logAction('orden_create', `${vehiculo ? vehiculo.matricula : ''} · ${money(lineas.reduce((s, l) => s + l.subtotal, 0))}`);
      commit('Presupuesto creado. Pendiente de que el cliente lo apruebe.');
      navigate('ordenes');
    });

    S.action('ordenes:advance', async ({ id, next }) => {
      const orden = findIn('ordenes', id);
      if (!orden) return;
      const bucket = Store.bucket();

      // Al entrar en taller se descuentan los recambios: es el momento en que
      // salen físicamente del almacén, no cuando se presupuestan.
      if (next === 'en_reparacion') {
        const sinStock = orden.lineas
          .filter((l) => l.tipo === 'pieza')
          .map((l) => ({ linea: l, producto: bucket.productos.find((p) => p.id === l.refId) }))
          .filter(({ linea, producto }) => producto && Number(producto.stock) < linea.cantidad);

        if (sinStock.length) {
          const detalle = sinStock.map(({ linea, producto }) => `${linea.nombre} (hay ${producto.stock}, hacen falta ${linea.cantidad})`).join('; ');
          const seguir = await S.confirm({
            title: 'No hay recambios suficientes',
            message: `${detalle}. Puedes continuar y dejar el stock a cero, pero tendrás que pedir material.`,
            confirmLabel: 'Continuar igualmente',
            tone: 'danger',
          });
          if (!seguir) return;
        }

        for (const linea of orden.lineas.filter((l) => l.tipo === 'pieza')) {
          const producto = bucket.productos.find((p) => p.id === linea.refId);
          if (producto) Store.moverStock(producto.id, -Number(linea.cantidad), 'venta', orden.id);
        }
      }

      // Al facturar se registra la venta y se propone la próxima revisión.
      if (next === 'facturada') {
        const values = await S.formModal({
          title: `Facturar ${orden.numero}`,
          subtitle: `${Views.vehiculoLabel(orden.vehiculoId)} · ${money(orden.total)}`,
          size: 'sm',
          submitLabel: 'Facturar y entregar',
          fields: [
            {
              name: 'metodo', label: 'Forma de pago', type: 'select',
              options: [
                { value: 'efectivo', label: 'Efectivo' },
                { value: 'tarjeta', label: 'Tarjeta' },
                { value: 'transferencia', label: 'Transferencia' },
              ],
            },
            { name: 'proximaRevision', label: 'Próxima revisión', type: 'date', hint: 'Deja la fecha para poder avisar al cliente' },
          ],
        });
        if (!values) return;

        addTo('ventas', {
          id: S.uid('vta'),
          concepto: `${orden.numero} · ${Views.vehiculoLabel(orden.vehiculoId)}`,
          importe: orden.total,
          metodo: values.metodo,
          fecha: S.today(),
          hora: S.nowTime(),
          ordenId: orden.id,
          createdBy: Store.user.id,
        });

        const vehiculo = bucket.vehiculos.find((v) => v.id === orden.vehiculoId);
        if (vehiculo && values.proximaRevision) vehiculo.proximaRevision = values.proximaRevision;

        // Si hay fidelización activa, la reparación suma puntos al titular.
        const cliente = bucket.clientes.find((c) => c.id === orden.clienteId);
        if (cliente) {
          cliente.visitas = (Number(cliente.visitas) || 0) + 1;
          cliente.gastado = (Number(cliente.gastado) || 0) + orden.total;
          if (Store.hasModule('loyalty')) cliente.puntos = (Number(cliente.puntos) || 0) + Math.floor(orden.total);
          cliente.ultimaVisita = S.today();
        }
      }

      orden.estado = next;
      orden[`${next}At`] = new Date().toISOString();
      Store.touch('ordenes', orden);
      Store.logAction('orden_' + next, `${orden.numero} · ${money(orden.total)}`);
      commit(
        next === 'facturada' ? `${orden.numero} facturada · ${money(orden.total)}`
        : next === 'en_reparacion' ? 'Vehículo en taller, recambios descontados'
        : next === 'aprobada' ? 'Presupuesto aprobado por el cliente'
        : 'Trabajo terminado, listo para facturar'
      );
    });

    S.action('ordenes:reject', async ({ id }) => {
      const orden = findIn('ordenes', id);
      if (!orden) return;
      const confirmed = await S.confirm({
        title: `El cliente rechaza ${orden.numero}`,
        message: 'La orden se archiva como rechazada. El historial del vehículo la conserva.',
        confirmLabel: 'Marcar rechazada',
      });
      if (!confirmed) return;
      orden.estado = 'rechazada';
      Store.touch('ordenes', orden);
      commit('Presupuesto rechazado');
    });

    S.action('ordenes:delete', async ({ id }) => {
      if (!(await confirmDelete('esta orden'))) return;
      removeFrom('ordenes', id);
      commit('Orden eliminada');
    });

    S.action('ordenes:print', ({ id }) => {
      const orden = findIn('ordenes', id);
      if (!orden) return;
      const vehiculo = Store.bucket().vehiculos.find((v) => v.id === orden.vehiculoId);
      const ancho = 46;
      const linea = (l) => `${String(l.cantidad).padStart(3)} x ${l.nombre}`.padEnd(ancho) + money(l.subtotal).padStart(12);

      const texto = [
        Store.business.name,
        Store.business.address || '',
        Store.business.phone || '',
        '',
        `PRESUPUESTO ${orden.numero}`,
        `Fecha: ${S.formatDate(orden.fecha)}`,
        '',
        `Cliente:  ${Views.clienteName(orden.clienteId)}`,
        `Vehículo: ${vehiculo ? `${vehiculo.matricula} · ${vehiculo.marca} ${vehiculo.modelo}` : '—'}`,
        vehiculo?.bastidor ? `Bastidor: ${vehiculo.bastidor}` : '',
        orden.kmEntrada ? `KM:       ${S.number(orden.kmEntrada)}` : '',
        '',
        '-'.repeat(ancho + 12),
        'MANO DE OBRA',
        ...orden.lineas.filter((l) => l.tipo === 'obra').map(linea),
        '',
        'RECAMBIOS',
        ...orden.lineas.filter((l) => l.tipo === 'pieza').map(linea),
        '-'.repeat(ancho + 12),
        'TOTAL'.padEnd(ancho) + money(orden.total).padStart(12),
        '',
        orden.notas ? `Observaciones: ${orden.notas}` : '',
        '',
        'Presupuesto sin compromiso. Impuestos no incluidos.',
        'Documento generado por SynkraOS.',
      ].filter((row) => row !== '').join('\n');

      S.downloadFile(texto, `${orden.numero}_${vehiculo ? vehiculo.matricula : 'presupuesto'}.txt`, 'text/plain;charset=utf-8');
      S.toast('Presupuesto descargado', 'success');
    });

    S.action('vehiculos:search', buscador('vehiculos'));
  }


  /* --- Colegio -------------------------------------------------------------- */

  function registerSchoolActions() {
    const clases = () => Store.bucket().clases;
    const alumnos = () => Store.bucket().alumnos;

    /** Clase sobre la que se está trabajando; la primera si no hay elegida. */
    const claseActual = () => clases().find((c) => c.id === Views.ui.claseId) || clases()[0] || null;

    /* — Clases — */

    const claseFields = [
      { name: 'nombre', label: 'Nombre de la clase', required: true, placeholder: '3.º A', width: 'half' },
      { name: 'curso', label: 'Curso', placeholder: 'Primaria', width: 'half' },
      {
        name: 'tutorId', label: 'Profesor tutor', type: 'select',
        options: [{ value: '', label: 'Sin asignar' }, ...Store.staff().map((u) => ({ value: u.id, label: u.name }))],
      },
      {
        name: 'asignaturas', label: 'Asignaturas', type: 'textarea', rows: 3,
        placeholder: 'Lengua, Matemáticas, Ciencias, Inglés',
        hint: 'Separadas por comas. Son las columnas de la hoja de notas.',
      },
    ];

    /** El texto libre de asignaturas se guarda como lista, sin huecos ni repetidas. */
    const parseAsignaturas = (texto) => [
      ...new Set(
        String(texto || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      ),
    ];

    S.action('clases:pick', ({ id }) => {
      Views.ui.claseId = id;
      refresh();
    });

    S.action('clases:new', async () => {
      const values = await S.formModal({
        title: 'Nueva clase',
        subtitle: 'Las asignaturas se pueden cambiar después',
        fields: claseFields,
        values: { asignaturas: 'Lengua, Matemáticas, Ciencias, Inglés' },
        submitLabel: 'Crear clase',
        onValidate: (data) =>
          clases().some((c) => S.normalize(c.nombre) === S.normalize(data.nombre))
            ? { nombre: 'Ya existe una clase con ese nombre' }
            : null,
      });
      if (!values) return;

      const clase = addTo('clases', {
        id: S.uid('cla'),
        nombre: values.nombre,
        curso: values.curso,
        tutorId: values.tutorId || null,
        asignaturas: parseAsignaturas(values.asignaturas),
        createdAt: new Date().toISOString(),
      });
      Views.ui.claseId = clase.id;
      commit(`Clase ${clase.nombre} creada`);
    });

    S.action('clases:edit', async () => {
      const clase = claseActual();
      if (!clase) return S.toast('Crea antes una clase.', 'warning');

      const values = await S.formModal({
        title: `Editar ${clase.nombre}`,
        fields: claseFields,
        values: { ...clase, asignaturas: (clase.asignaturas || []).join(', ') },
        submitLabel: 'Guardar cambios',
      });
      if (!values) return;

      editIn('clases', clase, {
        nombre: values.nombre,
        curso: values.curso,
        tutorId: values.tutorId || null,
        asignaturas: parseAsignaturas(values.asignaturas),
      });
      commit('Clase actualizada');
    });

    /* — Alumnos — */

    const alumnoFields = () => [
      { name: 'nombre', label: 'Nombre y apellidos', required: true },
      {
        name: 'claseId', label: 'Clase', type: 'select', required: true, width: 'half',
        options: clases().map((c) => ({ value: c.id, label: c.nombre })),
      },
      { name: 'fechaNacimiento', label: 'Fecha de nacimiento', type: 'date', width: 'half' },
      { name: 'tutor', label: 'Padre, madre o tutor', width: 'half' },
      { name: 'tutorTelefono', label: 'Teléfono de contacto', type: 'tel', width: 'half' },
      { name: 'tutorEmail', label: 'Correo de la familia', type: 'email' },
      {
        name: 'cuota', label: `Cuota mensual (${moneda()})`, type: 'number', min: 0, step: '0.01', width: 'half',
        hint: 'Se usa al emitir los recibos del mes',
      },
      {
        name: 'notasMedicas', label: 'Alergias o medicación', width: 'half',
        placeholder: 'Alergia a los frutos secos',
        hint: 'Sale marcado al pasar lista',
      },
    ];

    /**
     * Importar alumnos desde una hoja de cálculo.
     *
     * Un colegio tiene doscientos alumnos y nadie los va a teclear a mano: sin
     * esto, la instalación se atasca el primer día. Y en una reunión, soltar el
     * Excel de matrícula y ver sus propios alumnos en pantalla a los treinta
     * segundos vende más que cualquier explicación.
     *
     * Se acepta CSV porque es lo que Excel exporta con «Guardar como», y
     * leerlo no depende de ninguna biblioteca externa ni de que el archivo
     * venga de una versión concreta de Excel.
     */
    S.action('alumnos:importar', async () => {
      const file = await S.pickFile('.csv,.txt');
      if (!file) return;

      let hoja;
      try {
        hoja = S.parseCsv(await S.readFileSmart(file));
      } catch (_) {
        return S.toast('No se pudo leer el archivo.', 'error');
      }
      if (!hoja.filas.length) {
        return S.toast('El archivo no tiene filas con datos.', 'warning', 5000);
      }

      // Las cabeceras las escribe el colegio, no nosotros, así que se aceptan
      // los nombres que de verdad usa la gente.
      const col = (...nombres) => S.columnaCsv(hoja.cabeceras, nombres);
      const iNombre = col('nombre', 'alumno', 'nombrecompleto', 'nombreyapellidos', 'apellidosynombre');
      const iClase = col('clase', 'curso', 'grupo', 'aula');
      const iTutor = col('tutor', 'familia', 'padre', 'madre', 'responsable', 'contacto');
      const iTel = col('telefono', 'tel', 'movil', 'contactotelefono', 'telefonotutor');
      const iEmail = col('email', 'correo', 'correoelectronico');
      const iCuota = col('cuota', 'mensualidad', 'importe');
      const iNac = col('fechanacimiento', 'nacimiento', 'fnac', 'fechadenacimiento');
      const iMed = col('notasmedicas', 'alergias', 'medico', 'observacionesmedicas', 'salud');

      if (iNombre === -1) {
        return S.toast(
          `No encuentro la columna del nombre. Las columnas del archivo son: ${hoja.cabeceras.join(', ')}`,
          'error', 9000
        );
      }

      const dato = (fila, i) => (i === -1 ? '' : String(fila[i] || '').trim());
      const existentes = new Map(
        Store.bucket().alumnos.map((a) => [S.normalize(a.nombre), a])
      );
      const clasesPorNombre = new Map(
        Store.bucket().clases.map((c) => [S.normalize(c.nombre), c])
      );

      const nuevos = [];
      const repetidos = [];
      const clasesNuevas = new Set();
      for (const fila of hoja.filas) {
        const nombre = dato(fila, iNombre);
        if (!nombre) continue;
        if (existentes.has(S.normalize(nombre))) { repetidos.push(nombre); continue; }
        const clase = dato(fila, iClase);
        if (clase && !clasesPorNombre.has(S.normalize(clase))) clasesNuevas.add(clase);
        nuevos.push({
          nombre,
          clase,
          tutor: dato(fila, iTutor),
          tutorTelefono: dato(fila, iTel),
          tutorEmail: dato(fila, iEmail),
          cuota: S.numeroCsv(dato(fila, iCuota)),
          fechaNacimiento: dato(fila, iNac),
          notasMedicas: dato(fila, iMed),
        });
      }

      if (!nuevos.length) {
        return S.toast(
          repetidos.length
            ? `Ya estaban los ${repetidos.length} alumnos del archivo. No se ha creado ninguno.`
            : 'No he encontrado ningún alumno con nombre en el archivo.',
          'info', 7000
        );
      }

      // Antes de tocar nada se enseña lo que va a pasar: importar a ciegas una
      // lista de doscientos nombres y descubrir después que la columna estaba
      // mal es un desastre difícil de deshacer.
      const muestra = nuevos.slice(0, 5)
        .map((a) => `· ${a.nombre}${a.clase ? ` — ${a.clase}` : ''}${a.tutor ? ` — ${a.tutor}` : ''}`)
        .join('\n');
      const confirmed = await S.confirm({
        title: `Importar ${nuevos.length} ${nuevos.length === 1 ? 'alumno' : 'alumnos'}`,
        message:
          `${muestra}${nuevos.length > 5 ? `\n… y ${nuevos.length - 5} más` : ''}\n\n` +
          `${clasesNuevas.size
            ? `${clasesNuevas.size === 1 ? 'Se creará la clase' : `Se crearán ${clasesNuevas.size} clases:`} ${[...clasesNuevas].join(', ')}.\n`
            : ''}` +
          `${repetidos.length
            ? `${repetidos.length === 1 ? 'Uno ya estaba y no se toca.' : `${repetidos.length} ya estaban y no se tocan.`}\n`
            : ''}` +
          `Columna del nombre: «${hoja.cabeceras[iNombre]}».`,
        confirmLabel: 'Importar',
      });
      if (!confirmed) return;

      for (const nombre of clasesNuevas) {
        const clase = addTo('clases', {
          id: S.uid('cla'), nombre, curso: '', tutorId: null,
          asignaturas: [], createdAt: new Date().toISOString(),
        });
        clasesPorNombre.set(S.normalize(nombre), clase);
      }

      const porDefecto = Store.business?.config?.cuotaAlumno;
      for (const a of nuevos) {
        addTo('alumnos', {
          id: S.uid('alu'),
          nombre: a.nombre,
          claseId: a.clase ? clasesPorNombre.get(S.normalize(a.clase))?.id || null : null,
          fechaNacimiento: a.fechaNacimiento,
          tutor: a.tutor,
          tutorTelefono: a.tutorTelefono,
          tutorEmail: a.tutorEmail,
          /*
             `Number(porDefecto) ?? 0` no llega nunca al cero: `Number(undefined)`
             es NaN, y `??` deja pasar NaN tal cual. Como `cuotaAlumno` no lo
             escribe nadie en toda la aplicación, importar una matrícula sin
             columna de cuota dejaba a los 200 alumnos con `cuota: NaN`.

             Eso no se ve: el campo sale en blanco al abrir la ficha, y al
             emitir recibos el `Number(a.cuota) > 0` los salta a todos en
             silencio. El colegio se quedaba sin poder cobrar y sin saber por
             qué.
          */
          cuota: Number(a.cuota ?? porDefecto) || 0,
          notasMedicas: a.notasMedicas,
          estado: 'activo',
          createdAt: new Date().toISOString(),
        });
      }

      Store.logAction('alumnos_importados', `${nuevos.length} desde ${file.name}`);
      commit(
        `${nuevos.length} ${nuevos.length === 1 ? 'alumno importado' : 'alumnos importados'}` +
        `${clasesNuevas.size ? ` y ${clasesNuevas.size} ${clasesNuevas.size === 1 ? 'clase creada' : 'clases creadas'}` : ''}` +
        `${repetidos.length ? ` · ${repetidos.length} ya estaban` : ''}`
      );
    });

    S.action('alumnos:new', async () => {
      if (!clases().length) return S.toast('Crea antes una clase.', 'warning');

      const values = await S.formModal({
        title: 'Matricular alumno',
        fields: alumnoFields(),
        values: { claseId: claseActual()?.id },
        submitLabel: 'Matricular',
        size: 'lg',
      });
      if (!values) return;

      addTo('alumnos', {
        id: S.uid('alu'),
        ...values,
        cuota: Number(values.cuota) || 0,
        estado: 'activo',
        createdAt: new Date().toISOString(),
      });
      commit(`${values.nombre} matriculado`);
    });

    S.action('alumnos:edit', async ({ id }) => {
      const alumno = alumnos().find((a) => a.id === id);
      if (!alumno) return;

      const values = await S.formModal({
        title: `Editar ${alumno.nombre}`,
        fields: [
          ...alumnoFields(),
          {
            name: 'estado', label: 'Situación', type: 'select', width: 'half',
            options: [
              { value: 'activo', label: 'Matriculado' },
              { value: 'baja', label: 'Dado de baja' },
            ],
          },
        ],
        values: alumno,
        submitLabel: 'Guardar cambios',
        size: 'lg',
      });
      if (!values) return;

      editIn('alumnos', alumno, { ...values, cuota: Number(values.cuota) || 0 });
      commit('Ficha actualizada');
    });

    /**
     * Ficha del alumno: lo que se mira antes de llamar a una familia.
     * Asistencia, notas y recibos en una sola pantalla.
     */
    S.action('alumnos:ficha', ({ id }) => {
      const alumno = alumnos().find((a) => a.id === id);
      if (!alumno) return;
      const bucket = Store.bucket();

      const recuento = Store.asistenciaResumen(bucket).get(id) || Store.ASISTENCIA_CERO;
      const cuenta = (estado) => recuento[estado];
      const notas = bucket.calificaciones.filter((n) => n.alumnoId === id);
      const recibos = bucket.recibos.filter((r) => r.alumnoId === id);
      const debe = recibos.filter((r) => r.estado !== 'cobrado');

      const linea = (etiqueta, valor) =>
        `<div class="ficha__row"><dt>${esc(etiqueta)}</dt><dd>${valor}</dd></div>`;

      S.Modal.open({
        title: alumno.nombre,
        subtitle: `${Store.bucket().clases.find((c) => c.id === alumno.claseId)?.nombre || 'Sin clase'}${alumno.estado === 'baja' ? ' · dado de baja' : ''}`,
        size: 'lg',
        build: (api) => {
          const body = S.el('div', { class: 'modal__body' });
          body.innerHTML = `
            ${alumno.notasMedicas ? `<p class="note note--warn">⚕️ ${esc(alumno.notasMedicas)}</p>` : ''}
            <dl class="ficha">
              ${linea('Familia', esc(alumno.tutor || '—'))}
              ${linea('Teléfono', alumno.tutorTelefono ? `<a href="tel:${esc(alumno.tutorTelefono)}">${esc(alumno.tutorTelefono)}</a>` : '—')}
              ${linea('Correo', alumno.tutorEmail ? `<a href="mailto:${esc(alumno.tutorEmail)}">${esc(alumno.tutorEmail)}</a>` : '—')}
              ${linea('Cuota', alumno.cuota ? esc(S.money(alumno.cuota)) : '—')}
            </dl>

            <h4 class="panel__title" style="margin-top:18px">Asistencia</h4>
            <dl class="ficha">
              ${linea('Días registrados', String(recuento.dias))}
              ${linea('Faltas sin justificar', `<strong>${cuenta('falta')}</strong>`)}
              ${linea('Justificadas', String(cuenta('justificada')))}
              ${linea('Retrasos', String(cuenta('retraso')))}
            </dl>

            <h4 class="panel__title" style="margin-top:18px">Notas</h4>
            ${
              notas.length
                ? `<dl class="ficha">${notas
                    .map((n) => linea(`${esc(n.asignatura)} · ${esc(n.periodo)}.ª eval.`, `<strong>${esc(String(n.valor))}</strong>`))
                    .join('')}</dl>`
                : '<p class="note">Todavía no tiene notas puestas.</p>'
            }

            <h4 class="panel__title" style="margin-top:18px">Recibos</h4>
            <p class="note">${recibos.length} emitidos · ${debe.length ? `<strong>${debe.length} sin cobrar (${esc(S.money(debe.reduce((s, r) => s + Number(r.importe || 0), 0)))})</strong>` : 'todo al día'}</p>`;

          body.append(
            S.el('div', { class: 'modal__actions' }, [
              S.el('button', { class: 'btn btn--ghost', type: 'button', text: 'Cerrar', on: { click: () => api.close(null) } }),
            ])
          );
          return body;
        },
      });
    });

    S.action('alumnos:delete', async ({ id }) => {
      const alumno = alumnos().find((a) => a.id === id);
      if (!alumno) return;

      // Baja, no borrado: el histórico de asistencia y notas de un alumno que
      // se va del colegio sigue haciendo falta.
      const confirmed = await S.confirm({
        title: `Dar de baja a ${alumno.nombre}`,
        message: 'Deja de aparecer en las listas y en los recibos, pero se conserva su historial de asistencia y notas.',
        confirmLabel: 'Dar de baja',
        tone: 'danger',
      });
      if (!confirmed) return;

      editIn('alumnos', alumno, { estado: 'baja' });
      commit(`${alumno.nombre} dado de baja`);
    });

    S.action('alumnos:search', buscador('alumnos'));

    /* — Asistencia — */

    /** Anota o corrige el estado de un alumno en un día. Nunca duplica. */
    function marcar(alumnoId, estado, fecha = Views.ui.listaFecha) {
      return Store.marcarAsistencia(fecha, alumnoId, estado);
    }

    /**
     * Marcar a un alumno no repinta la pantalla: cambia los cuatro botones de
     * su fila y los cuatro contadores de arriba, y nada más.
     *
     * Es la acción más repetida de un colegio: trescientas sesenta veces al
     * día. Repintando entero costaba más de un segundo por toque en una tablet
     * barata, y encima el dedo perdía el sitio. Aquí no se construye HTML ni se
     * consulta el almacén: se tocan ocho elementos que ya están en pantalla.
     */
    S.action('asistencia:mark', ({ id, estado }, boton) => {
      marcar(id, estado);
      Store.save();

      const fila = boton.closest('.roll__row');
      if (!fila) return refresh(); // por si cambia el maquetado algún día

      for (const marca of fila.querySelectorAll('.mark')) {
        const puesta = marca.dataset.estado === estado;
        marca.classList.toggle('is-on', puesta);
        marca.setAttribute('aria-pressed', String(puesta));
      }
      recontarLista();
    });

    /** Rehace los cuatro contadores de la cabecera de asistencia. */
    function recontarLista() {
      const filas = [...document.querySelectorAll('.roll__row')];
      const cuenta = (clave) => filas.filter((f) => f.querySelector(`.mark[data-estado="${clave}"].is-on`)).length;
      const presentes = cuenta('presente') + cuenta('retraso');
      const faltas = cuenta('falta');
      const justificadas = cuenta('justificada');
      const sinPasar = filas.length - presentes - faltas - justificadas;

      const rejilla = $('#view .stat-grid');
      if (!rejilla) return;
      const tarjetas = rejilla.querySelectorAll('.stat');
      const valores = [presentes, faltas, justificadas, sinPasar];
      tarjetas.forEach((tarjeta, i) => {
        if (i >= valores.length) return;
        const hueco = tarjeta.querySelector('.stat__value');
        if (hueco) hueco.textContent = String(valores[i]);
        // El color de «Faltas» y «Sin pasar» tiene que seguir al número.
        if (i === 1) tarjeta.classList.toggle('stat--danger', faltas > 0);
        if (i === 3) {
          tarjeta.classList.toggle('stat--warn', sinPasar > 0);
          tarjeta.classList.toggle('stat--ok', sinPasar === 0);
        }
      });
    }

    S.action('asistencia:fecha', (_, input) => {
      Views.ui.listaFecha = input.value || S.today();
      refresh();
    });

    S.action('asistencia:todos', async () => {
      const clase = claseActual();
      if (!clase) return;
      const dela = alumnos().filter((a) => a.claseId === clase.id && a.estado !== 'baja');
      if (!dela.length) return S.toast('No hay alumnos en esta clase.', 'warning');

      const confirmed = await S.confirm({
        title: 'Marcar a todos como presentes',
        message: `Se pondrá "presente" a los ${dela.length} alumnos de ${clase.nombre}. Después puedes corregir los que falten.`,
        confirmLabel: 'Marcar',
      });
      if (!confirmed) return;

      for (const alumno of dela) marcar(alumno.id, 'presente');
      commit(`Lista pasada: ${dela.length} presentes`);
    });

    /* — Notas — */

    S.action('notas:set', async ({ id, asignatura }) => {
      const clase = claseActual();
      if (!clase) return;
      const alumno = alumnos().find((a) => a.id === id);
      if (!alumno) return;

      const existente = Store.bucket().calificaciones.find(
        (n) => n.alumnoId === id && n.asignatura === asignatura && n.periodo === Views.ui.periodo
      );

      const values = await S.formModal({
        title: alumno.nombre,
        subtitle: `${asignatura} · ${Views.ui.periodo}.ª evaluación`,
        size: 'sm',
        fields: [
          {
            name: 'valor', label: 'Nota (0 a 10)', type: 'number', required: true,
            min: 0, max: 10, step: '0.1',
          },
          { name: 'observaciones', label: 'Observaciones', type: 'textarea', rows: 2, placeholder: 'Sale en el boletín' },
        ],
        values: existente || {},
        submitLabel: 'Guardar nota',
      });
      if (!values) return;

      if (existente) {
        editIn('calificaciones', existente, values);
      } else {
        addTo('calificaciones', {
          id: S.uid('cal'),
          alumnoId: id,
          claseId: clase.id,
          asignatura,
          periodo: Views.ui.periodo,
          ...values,
          createdAt: new Date().toISOString(),
        });
      }
      commit('Nota guardada');
    });

    S.action('filter:periodo', ({ value }) => {
      Views.ui.periodo = value;
      refresh();
    });

    S.action('notas:boletin', () => {
      const clase = claseActual();
      if (!clase) return S.toast('Crea antes una clase.', 'warning');
      Reports.boletines(clase, Views.ui.periodo);
    });

    /* — Recibos — */

    S.action('recibos:mes', (_, input) => {
      Views.ui.recibosMes = input.value || new Date().toISOString().slice(0, 7);
      refresh();
    });

    S.action('recibos:emitir', async () => {
      const mes = Views.ui.recibosMes;
      const matriculados = alumnos().filter((a) => a.estado !== 'baja' && Number(a.cuota) > 0);
      if (!matriculados.length) {
        return S.toast('Ningún alumno tiene cuota puesta en su ficha.', 'warning', 6000);
      }

      // Solo los que faltan: volver a pulsar no cobra dos veces a nadie.
      const yaEmitidos = new Set(
        Store.bucket().recibos.filter((r) => r.mes === mes).map((r) => r.alumnoId)
      );
      const pendientes = matriculados.filter((a) => !yaEmitidos.has(a.id));

      if (!pendientes.length) {
        return S.toast('Ya están emitidos todos los recibos de este mes.', 'info', 5000);
      }

      const total = pendientes.reduce((s, a) => s + Number(a.cuota), 0);
      const confirmed = await S.confirm({
        title: 'Emitir recibos del mes',
        message: `Se ${pendientes.length === 1 ? 'creará 1 recibo' : `crearán ${pendientes.length} recibos`} por un total de ${S.money(total)}. Los que ya estaban emitidos no se tocan.`,
        confirmLabel: 'Emitir',
      });
      if (!confirmed) return;

      for (const alumno of pendientes) {
        addTo('recibos', {
          id: S.uid('rec'),
          alumnoId: alumno.id,
          mes,
          importe: Number(alumno.cuota),
          estado: 'pendiente',
          createdAt: new Date().toISOString(),
        });
      }
      Store.logAction('recibos_emitidos', `${pendientes.length} recibos de ${mes} · ${money(total)}`);
      commit(`${pendientes.length === 1 ? '1 recibo emitido' : `${pendientes.length} recibos emitidos`} · ${S.money(total)}`);
    });

    S.action('recibos:cobrar', async ({ id }) => {
      const recibo = Store.bucket().recibos.find((r) => r.id === id);
      if (!recibo) return;

      const values = await S.formModal({
        title: `Cobrar a ${Views.alumnoName(recibo.alumnoId)}`,
        size: 'sm',
        fields: [
          { name: 'importe', label: `Importe (${moneda()})`, type: 'number', required: true, min: 0, step: '0.01' },
          {
            name: 'metodo', label: 'Forma de pago', type: 'select',
            options: [
              { value: 'efectivo', label: 'Efectivo' },
              { value: 'transferencia', label: 'Transferencia' },
              { value: 'tarjeta', label: 'Tarjeta' },
            ],
          },
        ],
        values: { importe: recibo.importe, metodo: 'efectivo' },
        submitLabel: 'Marcar cobrado',
      });
      if (!values) return;

      editIn('recibos', recibo, {
        estado: 'cobrado',
        importe: values.importe,
        metodo: values.metodo,
        cobradoEl: S.today(),
      });
      // El dinero deja rastro: quién cobró, a quién, cuánto y cómo. Va al
      // registro encadenado, así que borrarlo después se nota.
      Store.logAction('recibo_cobrado', `${Views.alumnoName(recibo.alumnoId)} · ${money(values.importe)} · ${values.metodo}`);
      commit(`Cobrado ${S.money(values.importe)}`);
    });

    S.action('recibos:delete', async ({ id }) => {
      const recibo = Store.bucket().recibos.find((r) => r.id === id);
      if (!(await confirmDelete('este recibo'))) return;
      Store.logAction('recibo_borrado', recibo ? `${Views.alumnoName(recibo.alumnoId)} · ${money(recibo.importe)}${recibo.estado === 'cobrado' ? ' · estaba cobrado' : ''}` : id);
      removeFrom('recibos', id);
      commit('Recibo eliminado');
    });

    // El teléfono del tutor ya estaba en la ficha del alumno; el botón solo
    // faltaba. En un colegio de 200 alumnos, perseguir cuotas sin cobrar es
    // trabajo de todos los meses — que sea un toque en vez de copiar el
    // número a mano a otra aplicación es la diferencia entre hacerlo y no.
    S.action('recibos:reclamar-todos', async () => {
      const pendientes = Cobrar.recibosPorReclamar();
      if (!pendientes.length) {
        return S.toast('No hay recibos atrasados por reclamar. Los del mes en curso todavía están en plazo.', 'info', 6000);
      }

      await tandaDeAvisos({
        titulo: 'Reclamar recibos atrasados',
        explicacion:
          `Son ${S.money(Cobrar.dineroParado())} de meses anteriores. Se abre WhatsApp con el mensaje escrito ` +
          'y cada familia se marca sola al enviarlo, así que no se reclama dos veces lo mismo.',
        items: pendientes,
        nombreDe: (r) => Views.alumnoName(r.alumnoId),
        detalleDe: (r) => `${Cobrar.nombreDelMes(r.mes)} · ${S.money(r.importe)}`,
        alEnviar: (r) => Cobrar.reclamarRecibo(r.id),
      });
    });

    S.action('recibos:whatsapp', ({ id }) => {
      const recibo = Store.bucket().recibos.find((r) => r.id === id);
      if (!recibo) return;
      const alumno = Store.bucket().alumnos.find((a) => a.id === recibo.alumnoId);
      const telefono = alumno?.tutorTelefono;
      const mensaje = `Hola${alumno?.tutor ? ' ' + alumno.tutor : ''}, le escribimos de ${Store.business.name} para recordarle el recibo de ${Views.alumnoName(recibo.alumnoId)} (${nombreDelMes(recibo.mes)}) por ${money(recibo.importe)}, aún pendiente de cobro. Gracias.`;
      const url = S.waLink(telefono, mensaje);
      if (!url) return S.toast('Este alumno no tiene teléfono de contacto en su ficha.', 'warning', 5000);
      window.open(url, '_blank', 'noopener');
    });
  }

  /** '2026-08' → 'agosto de 2026', para meter el mes en un mensaje escrito. */
  function nombreDelMes(mesIso) {
    const [anio, m] = String(mesIso || '').split('-');
    if (!anio || !m) return mesIso || '';
    return new Date(Number(anio), Number(m) - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  }


  /* --- Sincronización ------------------------------------------------------- */

  function registerSyncActions() {
    S.action('sync:config', async () => {
      const actual = Sync.config();
      const values = await S.formModal({
        title: 'Servidor de sincronización',
        subtitle: 'Dónde se ponen de acuerdo los aparatos de este negocio',
        fields: [
          {
            name: 'destino', label: '¿Dónde está el servidor?', type: 'select', required: true,
            options: [
              { value: 'local', label: '🏠 En este local (NAS o mini-PC)' },
              { value: 'supabase', label: '☁️ En Supabase' },
            ],
            hint: 'Los dos funcionan igual. Se puede cambiar de uno a otro cuando se quiera sin perder nada: lo que no se haya subido todavía se sube al nuevo.',
          },
          {
            name: 'url', label: 'Dirección', required: true,
            placeholder: '192.168.1.50',
            hint: 'Del NAS: la dirección que sale al arrancarlo (sin puerto se usa el 8787). De Supabase: la del proyecto, https://loquesea.supabase.co',
          },
          {
            name: 'anon', label: 'Clave pública de Supabase', type: 'password',
            hint: 'Solo para Supabase. Está en Project Settings → API, como «anon public». Déjalo vacío si el servidor está en el local.',
          },
          {
            name: 'clave', label: 'Clave del negocio', type: 'password', required: true,
            hint: 'Es la que autoriza de verdad, con NAS y con Supabase. Sin ella no sincroniza: es lo que evita que otro pueda pedir los datos del negocio.',
          },
          {
            name: 'activo', label: 'Sincronizar automáticamente cada minuto', type: 'checkbox', value: true,
          },
        ],
        values: {
          destino: actual.destino || 'local',
          url: actual.url, clave: actual.clave, anon: actual.anon,
          activo: actual.activo || !actual.url,
        },
        submitLabel: 'Comprobar y guardar',
        onValidate: async (data) => {
          // Supabase enruta por la clave pública: sin ella la petición no
          // llega ni a la función, y el error que sale no lo explica.
          if (data.destino === 'supabase' && !String(data.anon || '').trim()) {
            return { anon: 'Con Supabase hace falta la clave pública del proyecto.' };
          }

          const extra = { destino: data.destino, anon: data.anon };

          // No se guarda una dirección sin comprobar antes que hay un servidor
          // al otro lado: si no, el fallo aparece días después y sin pistas.
          try {
            await Sync.probar(data.url, data.clave, extra);
          } catch (error) {
            return { url: error.message };
          }
          // La clave se comprueba de verdad, con una sincronización en seco:
          // una clave mal escrita habría pasado el formulario y roto la
          // sincronización horas después.
          try {
            await Sync.probarClave(data.url, data.clave, extra);
            return null;
          } catch (error) {
            return { clave: error.message };
          }
        },
      });
      if (!values) return;

      Sync.guardarConfig({
        destino: values.destino,
        url: Sync.normalizarUrl(values.url),
        clave: values.clave,
        anon: String(values.anon || '').trim(),
        activo: values.activo,
      });
      Sync.arrancar();
      Store.logAction('sync_config', Sync.normalizarUrl(values.url));
      commit('Servidor configurado. Se sincronizará en unos segundos.');
      if (values.activo) Sync.ahora({ silencioso: false });
    });

    S.action('sync:now', async () => {
      await Sync.ahora({ silencioso: false });
      refresh();
    });

    /* --- El servidor de los datos de Synkra, que es OTRO --- */

    S.action('sync:synkra-config', async () => {
      const actual = Sync.config();
      const values = await S.formModal({
        title: 'Servidor para tus datos de Synkra',
        subtitle: 'El CRM, las facturas, los contratos, la wiki y tu calendario',
        fields: [
          {
            name: 'synkraDestino', label: '¿Dónde está?', type: 'select', required: true,
            options: [
              { value: 'local', label: '🏠 Un servidor tuyo (NAS o mini-PC)' },
              { value: 'supabase', label: '☁️ En Supabase' },
            ],
            hint: 'Tiene que ser TUYO. Aquí van los datos de todos tus clientes juntos, así que no puede ser el servidor del local de ninguno de ellos: quien tenga la clave de ese local vería los leads y los precios de los demás.',
          },
          { name: 'synkraUrl', label: 'Dirección', required: true, placeholder: '192.168.1.60' },
          {
            name: 'synkraAnon', label: 'Clave pública de Supabase', type: 'password',
            hint: 'Solo para Supabase. Vacío si es un servidor del local.',
          },
          { name: 'synkraClave', label: 'Clave', type: 'password', required: true },
          { name: 'synkraActivo', label: 'Sincronizar automáticamente', type: 'checkbox', value: true },
        ],
        values: {
          synkraDestino: actual.synkraDestino || 'local',
          synkraUrl: actual.synkraUrl, synkraClave: actual.synkraClave,
          synkraAnon: actual.synkraAnon, synkraActivo: actual.synkraActivo || !actual.synkraUrl,
        },
        submitLabel: 'Comprobar y guardar',
        onValidate: async (data) => {
          if (data.synkraDestino === 'supabase' && !String(data.synkraAnon || '').trim()) {
            return { synkraAnon: 'Con Supabase hace falta la clave pública del proyecto.' };
          }
          // Que no sea, por error, el mismo servidor del negocio abierto: es
          // el fallo fácil de cometer y el que peor consecuencia tiene.
          if (actual.url && Sync.normalizarUrl(data.synkraUrl) === Sync.normalizarUrl(actual.url)) {
            return {
              synkraUrl: 'Ese es el servidor del negocio. Tus datos de Synkra no pueden ir ahí: quien tenga la clave de ese local los vería.',
            };
          }
          const extra = { destino: data.synkraDestino, anon: data.synkraAnon };
          try {
            await Sync.probar(data.synkraUrl, data.synkraClave, extra);
          } catch (error) {
            return { synkraUrl: error.message };
          }
          try {
            await Sync.probarClave(data.synkraUrl, data.synkraClave, extra);
            return null;
          } catch (error) {
            return { synkraClave: error.message };
          }
        },
      });
      if (!values) return;

      Sync.guardarConfig({
        synkraDestino: values.synkraDestino,
        synkraUrl: Sync.normalizarUrl(values.synkraUrl),
        synkraClave: values.synkraClave,
        synkraAnon: String(values.synkraAnon || '').trim(),
        synkraActivo: values.synkraActivo,
      });
      Sync.arrancar();
      commit('Servidor guardado. Tus datos de Synkra dejan de vivir en un solo aparato.');
      if (values.synkraActivo) Sync.ahoraSynkra({ silencioso: false });
    });

    S.action('sync:synkra-now', async () => {
      await Sync.ahoraSynkra({ silencioso: false });
      refresh();
    });

    S.action('sync:toggle', () => {
      const activo = !Sync.config().activo;
      Sync.guardarConfig({ activo });
      if (activo) Sync.arrancar();
      else Sync.parar();
      commit(activo ? 'Sincronización encendida' : 'Sincronización apagada');
    });
  }


  /* --- Permisos de acceso a datos ------------------------------------------ */

  /**
   * Flujo completo dentro del chat:
   *
   *   1. Synkra pide permiso indicando qué sección quiere abrir y para qué.
   *   2. Al dueño le llega como un mensaje con dos botones.
   *   3. Firma con el dedo desde la propia aplicación.
   *   4. La referencia firmada es la que se escribe en `restaurar.mjs`.
   *
   * Sustituye al papel: el cliente ya está en el chat contando su problema,
   * así que el permiso se pide donde ya está la conversación.
   */
  function registerPermisoActions() {
    const buscarMensaje = (id) => Store.bucket().chatMessages.find((m) => m.id === id);

    S.action('permiso:pedir', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');

      const values = await S.formModal({
        title: 'Pedir permiso para revisar datos',
        subtitle: 'Le llega al dueño por el chat y lo firma desde su tablet',
        fields: [
          { name: 'businessId', label: 'Cliente', type: 'select', required: true, options: businessOptions() },
          {
            name: 'seccion', label: 'Qué necesitas revisar', type: 'select', required: true,
            hint: 'Se abrirá solo esa parte; el resto sigue cifrado',
            options: [
              { value: 'agenda', label: 'Agenda, citas y servicios' },
              { value: 'ventas', label: 'Ventas' },
              { value: 'inventario', label: 'Inventario' },
              { value: 'cocina', label: 'Sala, cocina y delivery' },
              { value: 'taller', label: 'Vehículos y órdenes' },
              { value: 'colegio', label: 'Alumnos, asistencia, notas y recibos' },
              { value: 'equipo', label: 'Equipo, fichajes y nóminas' },
              { value: 'clientes', label: 'Fichas de cliente' },
            ],
          },
          {
            name: 'motivo', label: 'Para qué', required: true,
            placeholder: 'Recuperar las órdenes borradas al cambiar la tablet',
            hint: 'Lo lee el dueño antes de firmar: escríbelo en claro',
          },
          { name: 'dias', label: 'Días de validez', type: 'number', min: 1, max: 30, width: 'half' },
        ],
        values: { dias: 7 },
        submitLabel: 'Enviar al cliente',
      });
      if (!values) return;

      const business = Store.data.businesses.find((b) => b.id === values.businessId);
      const bucket = Store.ensureBusinessData(business.id);
      const referencia = `AUT-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

      const mensaje = {
        id: S.uid('msg'),
        fromUserId: 'synkra',
        fromUserName: 'Soporte Synkra',
        contenido: `Permiso solicitado · ${referencia}`,
        fecha: S.today(),
        hora: S.nowTime(),
        createdAt: new Date().toISOString(),
        permiso: {
          referencia,
          seccion: values.seccion,
          motivo: values.motivo,
          hasta: new Date(Date.now() + (values.dias || 7) * 86400000).toISOString(),
          estado: 'pendiente',
        },
      };
      addTo('chatMessages', mensaje);
      Store.touch('chatMessages', mensaje, business.id);
      Store.logAction('permiso_pedido', `${business.name} · ${values.seccion} · ${referencia}`);
      commit(`Permiso ${referencia} enviado a ${business.name}`);
    });

    S.action('permiso:firmar', async ({ id }) => {
      const mensaje = buscarMensaje(id);
      if (!mensaje?.permiso || mensaje.permiso.estado !== 'pendiente') return;

      const confirmado = await S.confirm({
        title: 'Autorizar a Synkra',
        message: `Vas a permitir que Synkra abra «${Views.SECCION_LABEL?.[mensaje.permiso.seccion] || mensaje.permiso.seccion}» para ${mensaje.permiso.motivo}. El resto de tus datos sigue cifrado. Puedes pedir en cualquier momento el registro de lo que han abierto.`,
        confirmLabel: 'Sí, autorizo',
      });
      if (!confirmado) return;

      const firma = await S.signatureModal({
        title: 'Firma para autorizar',
        subtitle: `${mensaje.permiso.referencia} · firma con el dedo`,
      });
      if (!firma) return;

      Object.assign(mensaje.permiso, {
        estado: 'firmado',
        firma,
        firmadoPor: Store.user.name,
        firmadoPorId: Store.user.id,
        firmadoEl: new Date().toISOString(),
      });
      Store.touch('chatMessages', mensaje);
      Store.logAction('permiso_firmado', `${mensaje.permiso.referencia} · ${mensaje.permiso.seccion}`);
      commit('Autorización firmada. Synkra ya puede revisar esa parte.');
    });

    S.action('permiso:rechazar', async ({ id }) => {
      const mensaje = buscarMensaje(id);
      if (!mensaje?.permiso || mensaje.permiso.estado !== 'pendiente') return;

      const confirmado = await S.confirm({
        title: 'No autorizar',
        message: 'Synkra no podrá abrir esa parte de tus datos. Puedes autorizarlo más adelante si cambias de opinión.',
        confirmLabel: 'No autorizo',
        tone: 'danger',
      });
      if (!confirmado) return;

      Object.assign(mensaje.permiso, {
        estado: 'rechazado',
        firmadoPor: Store.user.name,
        firmadoEl: new Date().toISOString(),
      });
      Store.touch('chatMessages', mensaje);
      commit('Permiso denegado');
    });
  }

  /* --- Panel Synkra --------------------------------------------------------- */

  /** Emite el JSON firmado y lo descarga listo para copiar en la tablet. */
  async function emitir(business, plan, { days, until, devices, notes, soporteMeses }) {
    const licencia = await License.issue({
      businessId: business.id,
      businessName: business.name,
      plan: plan.id,
      planLabel: plan.label,
      modules: plan.modules,
      days,
      until,
      devices,
      notes,
      // Los planes de pago llevan el soporte incluido que se anuncia en la web;
      // los gratuitos (prueba, beta) van con el suyo propio o sin ninguno.
      soporteMeses: soporteMeses ?? (plan.precio > 0 ? License.SOPORTE_INCLUIDO_MESES : null),
    });
    const registro = { id: S.uid('lic'), ...licencia };
    Store.data.licencias.push(registro);
    S.downloadFile(JSON.stringify(licencia, null, 2), `licencia_${business.code}.json`);
    Store.logAction(
      'license_issue',
      `${business.name} · ${plan.label} · ${licencia.expiresAt ? `hasta ${licencia.expiresAt.slice(0, 10)}` : 'perpetua'}` +
        (licencia.soporteHasta ? ` · soporte hasta ${licencia.soporteHasta.slice(0, 10)}` : '')
    );
    return registro;
  }

  function registerSynkraActions() {
    S.action('negocios:new', async () => {
      const values = await S.formModal({
        title: 'Crear negocio',
        subtitle: 'Se generará automáticamente su código y su cuenta de administración',
        fields: [
          { name: 'name', label: 'Nombre del negocio', type: 'text', required: true },
          {
            name: 'type', label: 'Sector', type: 'select', required: true,
            options: Object.entries(Store.BUSINESS_TYPES).map(([value, meta]) => ({ value, label: `${meta.icon} ${meta.label}` })),
          },
          { name: 'address', label: 'Dirección', type: 'text', required: true },
          { name: 'phone', label: 'Teléfono', type: 'tel', required: true, width: 'half' },
          { name: 'email', label: 'Email de contacto', type: 'email', required: true, width: 'half', hint: 'Será el usuario administrador' },
        ],
        values: { type: 'peluqueria' },
        submitLabel: 'Crear negocio',
        onValidate: (data) =>
          Store.data.users.some((u) => S.normalize(u.email) === S.normalize(data.email))
            ? { email: 'Ese email ya se usa en otro negocio' }
            : null,
      });
      if (!values) return;

      const modules = await pickModules(Store.BUSINESS_PRESETS[values.type] || []);
      if (!modules) return;

      const code = Store.nextBusinessCode(values.type);
      const business = Store.normalizeBusiness({
        id: code,
        code,
        ...values,
        modules,
        createdAt: new Date().toISOString(),
      });

      Store.data.businesses.push(business);
      Store.ensureBusinessData(code);
      const cuentaAdmin = {
        id: S.uid('usr'),
        businessId: code,
        name: `Administración · ${values.name}`,
        email: values.email,
        role: 'admin',
        position: 'Administrador',
        phone: values.phone,
        salary: 0,
        status: 'activo',
        mustSetPassword: true,
        createdAt: new Date().toISOString(),
      };
      Store.data.users.push(cuentaAdmin);
      Store.touch('users', cuentaAdmin, code);

      Store.logAction('business_create', `${values.name} (${code})`);

      /*
         La licencia sale sola al crear el negocio.

         Antes eran dos trabajos separados y era fácil olvidarse del segundo:
         negocio creado, tablet entregada, y el cliente sin licencia. Un negocio
         sin licencia no es un caso de uso, es un descuido. Así que aquí se
         elige el plan y se emite en el mismo gesto.
      */
      const planes = License.ladder(Store.data.planes || []);
      if (planes.length) {
        const eleccion = await S.formModal({
          title: `Licencia de ${values.name}`,
          subtitle: 'Se emite ahora y se descarga lista para instalar en su tablet',
          size: 'sm',
          fields: [
            {
              name: 'plan', label: 'Plan contratado', type: 'select', required: true,
              options: planes.map((p) => ({
                value: p.id,
                label: `${p.icon} ${p.label} · ${p.days > 0 ? `${p.days} días` : 'perpetua'} · ${p.devices} disp.${p.precio ? ` · ${S.money(p.precio)}` : ''}`,
              })),
            },
            {
              name: 'soporteMeses', label: 'Soporte y mantenimiento', type: 'select',
              hint: 'Arreglos, versiones nuevas y respaldo al NAS. Lo publicado en synkraos.es son tres años incluidos.',
              options: [
                { value: '36', label: '3 años (lo que promete la web)' },
                { value: '48', label: '4 años' },
                { value: '60', label: '5 años' },
                { value: '24', label: '2 años' },
                { value: '12', label: '1 año' },
                { value: '0', label: 'Sin mantenimiento' },
              ],
            },
            { name: 'notes', label: 'Nota interna', type: 'text', placeholder: 'Pagado por transferencia, cliente de Santi…' },
          ],
          values: {
            plan: planes.find((p) => p.precio > 0)?.id || planes[0].id,
            soporteMeses: String(License.SOPORTE_INCLUIDO_MESES),
          },
          submitLabel: 'Emitir licencia',
        });

        if (eleccion) {
          const plan = planes.find((p) => p.id === eleccion.plan);
          try {
            await emitir(business, plan, {
              days: plan.days,
              until: null,
              devices: plan.devices,
              notes: eleccion.notes || '',
              // `|| null` no vale aquí: «Sin mantenimiento» vale '0', y
              // `Number('0') || null` da null, que es exactamente lo que
              // `emitir` lee como «no me lo han dicho» y sustituye por los 36
              // meses de siempre. Se le estaban regalando tres años de soporte
              // a un cliente que había elegido no comprarlo.
              soporteMeses: eleccion.soporteMeses === '' || eleccion.soporteMeses === undefined
                ? null
                : Number(eleccion.soporteMeses),
            });
            S.toast(`Licencia ${plan.label} emitida y descargada.`, 'success', 6000);
          } catch (error) {
            S.toast(`Negocio creado, pero la licencia falló: ${error.message}`, 'warning', 9000);
          }
        } else {
          S.toast('Negocio creado SIN licencia. Emítela desde Licencias antes de entregar la tablet.', 'warning', 9000);
        }
      }

      commit(`Negocio creado con código ${code}. El administrador creará su contraseña al entrar con ${values.email}.`);
    });

    S.action('negocios:modules', async ({ id }) => {
      const business = Store.data.businesses.find((candidate) => candidate.id === id);
      if (!business) return;
      const modules = await pickModules(business.modules, business.name);
      if (!modules) return;
      business.modules = modules;
      Store.logAction('business_modules', `${business.name}: ${modules.length} módulos`);
      commit('Módulos actualizados');
    });

    S.action('negocios:impersonate', async ({ id }) => {
      const business = Store.data.businesses.find((candidate) => candidate.id === id);
      const admin = Store.data.users.find((u) => u.businessId === id && u.role === 'admin');
      if (!business) return;
      if (!admin) return S.toast('Este negocio no tiene cuenta de administración.', 'error');

      const confirmed = await S.confirm({
        title: `Entrar en ${business.name}`,
        message: `Accederás como ${admin.name}. Cierra sesión para volver al panel de Synkra.`,
        confirmLabel: 'Entrar',
      });
      if (!confirmed) return;

      Store.user = admin;
      Store.business = business;
      Store.ensureBusinessData(business.id);
      Store.saveSession();
      Store.logAction('impersonate', `Acceso administrativo a ${business.name}`);
      Store.guardarYa();
      enterApp();
    });

    S.action('negocios:delete', async ({ id }) => {
      const business = Store.data.businesses.find((candidate) => candidate.id === id);
      if (!business) return;
      const confirmed = await S.confirm({
        title: `Eliminar ${business.name}`,
        message: 'Se borrarán sus usuarios, ventas, citas y todo su historial. No se puede deshacer.',
        confirmLabel: 'Eliminar definitivamente',
        tone: 'danger',
      });
      if (!confirmed) return;

      Store.data.businesses = Store.data.businesses.filter((candidate) => candidate.id !== id);
      Store.data.users = Store.data.users.filter((user) => user.businessId !== id);
      delete Store.data.businessData[id];

      // Las licencias de un negocio que ya no existe no sirven para nada y
      // ensuciarían el centro de alertas para siempre.
      Store.data.licencias = Store.data.licencias.filter((licencia) => licencia.businessId !== id);

      // Las facturas y los contratos SÍ se conservan: son historial contable
      // y no deben desaparecer porque se dé de baja a un cliente.
      for (const contrato of Store.synkra.contratos) {
        if (contrato.businessId === id && contrato.estado === 'activo') {
          contrato.estado = 'terminado';
          contrato.fin = S.today();
        }
      }

      Store.logAction('business_delete', business.name);
      commit('Negocio eliminado');
    });

    S.action('synkra:new-user', async () => {
      // Dar de alta administradores es del propietario. Un administrador
      // gestiona clientes y licencias; quién manda lo decide el que fundó esto.
      if (!Store.esPropietario()) {
        return S.toast('Solo el propietario puede dar de alta administradores.', 'error', 6000);
      }
      const values = await S.formModal({
        title: 'Nuevo administrador Synkra',
        fields: [
          { name: 'name', label: 'Nombre completo', type: 'text', required: true },
          { name: 'email', label: 'Email', type: 'email', required: true },
        ],
        // No se le pone contraseña aquí: la estrena él la primera vez que entre,
        // igual que las cuentas de negocio. Así nadie tiene que pasarle una
        // contraseña por WhatsApp que luego se queda escrita en cualquier sitio.
        submitLabel: 'Crear administrador',
        onValidate: (data) => {
          const correo = S.normalize(data.email);
          if (Store.data.synkraUsers.some((u) => S.normalize(u.email) === correo)) {
            return { email: 'Ese email ya está registrado' };
          }
          // También contra las cuentas de NEGOCIO: el acceso mira primero a los
          // administradores de Synkra, así que un correo repetido dejaría al
          // empleado de ese negocio sin poder entrar en su cuenta —lo mandaría
          // al panel global— sin que nadie entienda por qué.
          if ((Store.data.users || []).some((u) => S.normalize(u.email) === correo)) {
            return { email: 'Ese email ya lo usa una cuenta de un negocio' };
          }
          return null;
        },
      });
      if (!values) return;

      Store.data.synkraUsers.push({
        id: S.uid('usr'),
        name: values.name,
        email: values.email,
        role: 'synkra_admin',
        // Estrena contraseña al primer acceso: sin huella y con la marca.
        mustSetPassword: true,
        createdAt: new Date().toISOString(),
      });
      Store.logAction('synkra_user_create', values.email);
      commit('Administrador creado. Estrenará su contraseña al entrar.');
    });

    S.action('synkra:delete-user', async ({ id }) => {
      if (!Store.esPropietario()) {
        return S.toast('Solo el propietario puede dar de baja administradores.', 'error', 6000);
      }
      if (id === Store.user.id) return S.toast('No puedes eliminar tu propia cuenta.', 'error');

      const usuario = Store.data.synkraUsers.find((u) => u.id === id);
      // La cuenta del propietario no la borra nadie, ni siquiera él desde otra
      // sesión: es la que garantiza que siempre queda alguien al mando.
      if (Store.cuentaPropietaria(usuario)) {
        return S.toast('La cuenta del propietario no se puede eliminar.', 'error', 6000);
      }
      if (Store.data.synkraUsers.length <= 1) return S.toast('Debe quedar al menos un administrador.', 'error');
      if (!(await confirmDelete('este administrador'))) return;

      Store.data.synkraUsers = Store.data.synkraUsers.filter((user) => user.id !== id);
      Store.logAction('synkra_user_delete', usuario ? usuario.email : id);
      commit('Administrador eliminado');
    });

    S.action('synkra:export-log', () => {
      S.downloadFile(JSON.stringify(Store.data.auditLog, null, 2), `synkraos_actividad_${S.today()}.json`);
      S.toast('Registro de actividad descargado', 'success');
    });
  }

  /** Selector de módulos reutilizable. Devuelve un array o `null` si se cancela. */
  function pickModules(selected, subject, { title = 'Módulos activos', verb = 'Configuración de' } = {}) {
    return S.Modal.open({
      title,
      subtitle: subject ? `${verb} ${subject}` : 'Elige qué verá este negocio',
      build: (api) => {
        const body = S.el('div', { class: 'modal__body' });
        const grid = S.el('div', { class: 'module-grid' });
        const chosen = new Set(selected);

        for (const [key, meta] of Object.entries(Store.MODULE_CATALOG)) {
          const input = S.el('input', { type: 'checkbox', value: key });
          input.checked = chosen.has(key);
          input.addEventListener('change', () => (input.checked ? chosen.add(key) : chosen.delete(key)));
          grid.append(
            S.el('label', { class: 'module-option' }, [
              input,
              S.el('span', { class: 'module-option__icon', text: meta.icon }),
              S.el('span', { class: 'module-option__name', text: meta.name }),
            ])
          );
        }

        body.append(
          grid,
          S.el('div', { class: 'modal__actions' }, [
            S.el('button', { class: 'btn btn--ghost', type: 'button', text: 'Cancelar', on: { click: () => api.close(null) } }),
            S.el('button', {
              class: 'btn btn--primary', type: 'button', text: 'Guardar módulos',
              on: {
                click: () => {
                  if (!chosen.size) return S.toast('Selecciona al menos un módulo.', 'warning');
                  api.close([...chosen]);
                },
              },
            }),
          ])
        );
        return body;
      },
    });
  }

  /* --- Licencias (solo Synkra) ---------------------------------------------- */

  function registerLicenseActions() {
    S.action('licencias:genkey', async () => {
      const negocios = Store.data.businesses.length;
      const confirmed = await S.confirm({
        title: 'Generar clave de firma',
        message: `Se creará la pareja de claves de Synkra y, a partir de ese momento, cada negocio necesitará licencia para entrar.${
          negocios ? ` Se emitirán automáticamente licencias de un año para los ${negocios} negocios que ya existen.` : ''
        } Si ya había licencias emitidas con otra clave, dejarán de validar.`,
        confirmLabel: 'Generar',
        tone: 'danger',
      });
      if (!confirmed) return;

      try {
        const { privateJwk, publicJwk } = await License.generateKeyPair();
        S.downloadFile(
          JSON.stringify({ privateJwk, publicJwk, creada: new Date().toISOString() }, null, 2),
          'synkra_clave_firma_PRIVADA.json'
        );

        // Sin esto, activar las licencias dejaría fuera de golpe a todos los
        // negocios ya dados de alta. Se emiten con el plan más generoso del
        // catálogo para no recortarle módulos a nadie sin avisar.
        const inicial =
          (Store.data.planes || []).find((p) => p.id === 'completo') ||
          (Store.data.planes || []).find((p) => p.modules === null) ||
          License.normalizePlan({ id: 'completo', label: 'Completo', days: 365, devices: 3 });

        for (const business of Store.data.businesses) {
          const licencia = await License.issue({
            businessId: business.id,
            businessName: business.name,
            plan: inicial.id,
            planLabel: inicial.label,
            modules: inicial.modules,
            days: 365,
            devices: inicial.devices,
          });
          Store.data.licencias.push({ id: S.uid('lic'), ...licencia });
        }

        Store.logAction('license_keygen', `Clave generada · ${negocios} licencias iniciales`);
        commit(`Clave creada y ${negocios} licencias emitidas. Guarda el archivo descargado en lugar seguro.`);
      } catch (error) {
        S.toast(error.message, 'error', 7000);
      }
    });

    S.action('licencias:importkey', () => {
      const input = S.el('input', { type: 'file', accept: '.json' });
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          const { privateJwk, publicJwk } = JSON.parse(await S.readFileAsText(file));
          if (!privateJwk || !publicJwk) throw new Error('Al archivo le faltan claves');
          License.installSigningKey(privateJwk, publicJwk);
          commit('Clave de firma instalada en este equipo');
        } catch (error) {
          S.toast(`No se pudo importar: ${error.message}`, 'error', 6000);
        }
      });
      input.click();
    });

    S.action('licencias:exportkey', async () => {
      const confirmed = await S.confirm({
        title: 'Exportar clave privada',
        message: 'Cualquiera con este archivo puede emitir licencias de SynkraOS. Compártelo solo por un canal seguro.',
        confirmLabel: 'Exportar',
        tone: 'danger',
      });
      if (!confirmed) return;
      S.downloadFile(
        JSON.stringify({ privateJwk: License.getSigningKey(), publicJwk: License.getPublicKey() }, null, 2),
        'synkra_clave_firma_PRIVADA.json'
      );
      S.toast('Clave exportada', 'success');
    });

    /* --- Catálogo de planes ------------------------------------------------- */

    const planById = (id) => (Store.data.planes || []).find((plan) => plan.id === id) || null;

    const TONOS = [
      { value: 'ok', label: 'Verde · plan de pago' },
      { value: 'info', label: 'Azul · plan estándar' },
      { value: 'warn', label: 'Ámbar · plan temporal' },
      { value: 'danger', label: 'Rojo · plan restringido' },
    ];

    /**
     * Alta y edición de un plan. El identificador es permanente: es lo que
     * viaja firmado dentro de las licencias ya emitidas, así que cambiarlo
     * dejaría huérfanas las que están instaladas en los clientes.
     */
    async function editarPlan(existente) {
      const nuevo = !existente;
      const base = existente || License.normalizePlan({ id: '', label: '', days: 365, devices: 3 });

      const identificador = nuevo
        ? {
            name: 'id', label: 'Identificador', required: true, width: 'half',
            placeholder: 'beta_hosteleria', minlength: 2,
            hint: 'Interno y permanente. Minúsculas, sin espacios.',
            validate: (value) => {
              if (!/^[a-z0-9_-]+$/.test(value)) return 'Solo minúsculas, números, guion y guion bajo';
              if (planById(value)) return 'Ya existe un plan con ese identificador';
              return null;
            },
          }
        : { type: 'static', label: `Identificador: ${base.id} · permanente, no se puede cambiar` };

      const values = await S.formModal({
        title: nuevo ? 'Nuevo plan' : `Editar plan ${base.label}`,
        subtitle: 'Define qué concede y cuánto dura por defecto',
        fields: [
          identificador,
          { name: 'label', label: 'Nombre visible', required: true, width: nuevo ? 'half' : 'full', placeholder: 'Beta hostelería' },
          { name: 'icon', label: 'Icono', width: 'half', placeholder: '🧪', hint: 'Un solo emoji' },
          { name: 'tone', label: 'Color', type: 'select', width: 'half', options: TONOS },
          {
            name: 'modalidad', label: 'Cómo se paga', type: 'select', width: 'half',
            options: [
              { value: 'compra', label: 'Compra · un solo pago, licencia perpetua' },
              { value: 'cuota', label: 'Suscripción · cuota mensual' },
            ],
          },
          {
            name: 'days', label: 'Duración de la licencia (días)', type: 'number', min: 0, max: 3650, width: 'half',
            hint: '0 = perpetua. Lo normal en un plan de compra.',
          },
          { name: 'devices', label: 'Dispositivos', type: 'number', min: 1, max: 100, width: 'half' },
          {
            name: 'precio', label: 'Precio (€)', type: 'number', min: 0, max: 99999, width: 'half',
            hint: 'Pago único en compra; importe mensual en suscripción',
          },
          {
            name: 'soporte', label: 'Mantenimiento anual (€)', type: 'number', min: 0, max: 99999, width: 'half',
            hint: 'Solo en compra. Opcional para el cliente.',
          },
          {
            name: 'alta', label: 'Alta e instalación (€)', type: 'number', min: 0, max: 99999, width: 'half',
            hint: 'Solo en suscripción',
          },
          {
            name: 'alcance', label: 'Módulos que incluye', type: 'select', width: 'half',
            options: [
              { value: 'todos', label: 'Todos los del negocio' },
              { value: 'elegir', label: 'Solo los que yo elija' },
            ],
          },
          {
            name: 'orden', label: 'Posición en la tarifa', type: 'number', min: 1, max: 99, width: 'half',
            hint: 'De menor a mayor. Ordena la comparativa impresa.',
          },
          { name: 'description', label: 'Qué es, en una línea', placeholder: 'Agenda, caja y control horario' },
          {
            name: 'pitch', label: 'Para quién es', type: 'textarea', rows: 2,
            placeholder: 'Negocio de una o dos personas, con mostrador y poco más',
            hint: 'Es la frase que sale en la tarifa y en la propuesta',
          },
        ],
        values: {
          id: base.id,
          label: base.label,
          icon: base.icon,
          tone: base.tone,
          modalidad: base.modalidad,
          days: base.days,
          devices: base.devices,
          precio: base.precio,
          soporte: base.soporte,
          alta: base.alta,
          orden: base.orden === 99 ? (Store.data.planes || []).length + 1 : base.orden,
          alcance: base.modules ? 'elegir' : 'todos',
          description: base.description,
          pitch: base.pitch,
        },
        submitLabel: nuevo ? 'Crear plan' : 'Guardar cambios',
      });
      if (!values) return null;

      let modules = null;
      if (values.alcance === 'elegir') {
        modules = await pickModules(base.modules || Object.keys(Store.MODULE_CATALOG), values.label, {
          title: 'Módulos del plan',
          verb: 'Qué incluye el plan',
        });
        if (!modules) return null; // se canceló la selección de módulos
      }

      return License.normalizePlan({
        id: nuevo ? values.id : base.id,
        label: values.label,
        icon: values.icon || '🔑',
        tone: values.tone,
        modalidad: values.modalidad,
        days: values.days,
        devices: values.devices,
        precio: values.precio,
        soporte: values.modalidad === 'compra' ? values.soporte : 0,
        alta: values.modalidad === 'cuota' ? values.alta : 0,
        orden: values.orden,
        modules,
        description: values.description,
        pitch: values.pitch,
      });
    }

    S.action('planes:new', async () => {
      const plan = await editarPlan(null);
      if (!plan) return;
      Store.data.planes.push(plan);
      Store.logAction('plan_create', `Plan ${plan.label} (${plan.id})`);
      commit(`Plan «${plan.label}» creado`);
    });

    S.action('planes:edit', async ({ id }) => {
      const actual = planById(id);
      if (!actual) return;
      const plan = await editarPlan(actual);
      if (!plan) return;
      Object.assign(actual, plan);
      Store.logAction('plan_update', `Plan ${plan.label} (${plan.id})`);
      // Aviso honesto: lo emitido lleva su propia copia firmada y no cambia.
      const emitidas = Store.data.licencias.filter((l) => l.plan === id).length;
      commit(
        emitidas
          ? `Plan actualizado. Las ${emitidas} licencias ya emitidas mantienen sus condiciones hasta que las renueves.`
          : 'Plan actualizado'
      );
    });

    S.action('planes:duplicate', async ({ id }) => {
      const actual = planById(id);
      if (!actual) return;
      let copia = `${actual.id}_copia`;
      let n = 2;
      while (planById(copia)) copia = `${actual.id}_copia${n++}`;
      Store.data.planes.push(License.normalizePlan({ ...actual, id: copia, label: `${actual.label} (copia)` }));
      commit('Plan duplicado. Edítalo para ajustarlo.');
    });

    S.action('planes:delete', async ({ id }) => {
      const plan = planById(id);
      if (!plan) return;
      const emitidas = Store.data.licencias.filter((l) => l.plan === id).length;
      const confirmed = await S.confirm({
        title: `Borrar plan ${plan.label}`,
        message: emitidas
          ? `Hay ${emitidas} licencias emitidas con este plan. Seguirán funcionando tal y como se firmaron, pero no podrás renovarlas con este plan.`
          : 'Se quita del catálogo. No afecta a ninguna licencia.',
        confirmLabel: 'Borrar',
        tone: 'danger',
      });
      if (!confirmed) return;
      Store.data.planes = Store.data.planes.filter((p) => p.id !== id);
      Store.logAction('plan_delete', `Plan ${plan.label}`);
      commit('Plan eliminado');
    });

    S.action('planes:reset', async () => {
      const confirmed = await S.confirm({
        title: 'Restaurar planes de fábrica',
        message: 'Se recupera el catálogo original (beta, prueba, esencial, completo, multi-local). Los planes que hayas creado tú se pierden.',
        confirmLabel: 'Restaurar',
        tone: 'danger',
      });
      if (!confirmed) return;
      Store.data.planes = License.PLAN_PRESETS.map(License.normalizePlan);
      commit('Catálogo de planes restaurado');
    });

    /* --- Emisión ------------------------------------------------------------ */


    /**
     * Segundo paso de la emisión: vigencia y dispositivos, ya con los valores
     * del plan puestos. Devuelve `null` si se cancela.
     */
    function vigenciaForm({ title, plan, devices, notes = '', submitLabel }) {
      const hoy = new Date();
      const sugerida = new Date(hoy.getTime() + (plan.days > 0 ? plan.days : 365) * 86400000);

      return S.formModal({
        title,
        subtitle: `Plan ${plan.label} · ${plan.modules ? `${plan.modules.length} módulos` : 'todos los módulos'}`,
        fields: [
          {
            name: 'modo', label: 'Cuándo caduca', type: 'select', required: true,
            options: [
              { value: 'dias', label: `Dentro de X días (el plan trae ${plan.days || 0})` },
              { value: 'fecha', label: 'Un día concreto que yo elija' },
              { value: 'perpetua', label: 'Nunca: licencia perpetua' },
            ],
          },
          {
            name: 'days', label: 'Días de vigencia', type: 'number', min: 1, max: 3650, width: 'half',
            hint: 'Solo se usa en el modo «dentro de X días»',
          },
          {
            name: 'until', label: 'Deja de funcionar después del', type: 'date', width: 'half',
            hint: 'Solo se usa en el modo «un día concreto»',
          },
          { name: 'devices', label: 'Dispositivos', type: 'number', required: true, min: 1, max: 100, width: 'half' },
          { name: 'notes', label: 'Nota interna', width: 'half', placeholder: 'Pagado por transferencia' },
        ],
        values: {
          modo: plan.days > 0 ? 'dias' : 'perpetua',
          days: plan.days > 0 ? plan.days : 365,
          until: sugerida.toISOString().slice(0, 10),
          devices,
          notes,
        },
        submitLabel,
        onValidate: (valores) => {
          if (valores.modo === 'fecha') {
            if (!valores.until) return { until: 'Elige el día en que dejará de funcionar' };
            if (new Date(`${valores.until}T23:59:59`) <= new Date()) {
              return { until: 'Esa fecha ya ha pasado: la licencia nacería caducada' };
            }
          }
          if (valores.modo === 'dias' && !valores.days) return { days: 'Indica cuántos días' };
          return null;
        },
      });
    }

    /** Traduce el modo elegido a los parámetros que entiende `License.issue`. */
    const vigenciaDe = (valores) => ({
      days: valores.modo === 'dias' ? valores.days : 0,
      until: valores.modo === 'fecha' ? valores.until : null,
      devices: valores.devices,
      notes: valores.notes,
    });

    S.action('licencias:issue', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');
      const planes = Store.data.planes || [];
      if (!planes.length) return S.toast('Crea antes un plan en el catálogo.', 'warning');

      const eleccion = await S.formModal({
        title: 'Emitir licencia',
        subtitle: 'Se descargará un archivo para instalar en el dispositivo del cliente',
        size: 'sm',
        fields: [
          {
            name: 'businessId', label: 'Negocio', type: 'select', required: true,
            options: Store.data.businesses.map((b) => ({ value: b.id, label: `${b.name} (${b.code})` })),
          },
          {
            name: 'plan', label: 'Plan', type: 'select', required: true,
            options: planes.map((p) => ({
              value: p.id,
              label: `${p.icon} ${p.label} · ${p.days > 0 ? `${p.days} días` : 'perpetua'} · ${p.devices} disp.`,
            })),
          },
        ],
        submitLabel: 'Siguiente',
      });
      if (!eleccion) return;

      const business = Store.data.businesses.find((b) => b.id === eleccion.businessId);
      const plan = planById(eleccion.plan);
      if (!business || !plan) return;

      const values = await vigenciaForm({
        title: `Licencia para ${business.name}`,
        plan,
        devices: plan.devices,
        submitLabel: 'Emitir y descargar',
      });
      if (!values) return;

      try {
        await emitir(business, plan, vigenciaDe(values));
        commit(`Licencia de ${business.name} emitida y descargada`);
      } catch (error) {
        S.toast(error.message, 'error', 7000);
      }
    });

    S.action('licencias:renew', async ({ id }) => {
      const previa = Store.data.licencias.find((l) => l.id === id);
      if (!previa) return;
      const business = Store.data.businesses.find((b) => b.id === previa.businessId);
      if (!business) return S.toast('El negocio de esa licencia ya no existe.', 'error');

      // Si el plan se borró del catálogo, se renueva con las condiciones que
      // llevaba firmada la licencia anterior en lugar de fallar.
      const plan =
        planById(previa.plan) ||
        License.normalizePlan({
          id: previa.plan,
          label: previa.planLabel || previa.plan,
          days: 365,
          devices: previa.devices,
          modules: Array.isArray(previa.modules) ? previa.modules : null,
        });

      const values = await vigenciaForm({
        title: `Renovar ${business.name}`,
        plan,
        devices: previa.devices,
        notes: previa.notes || '',
        submitLabel: 'Renovar y descargar',
      });
      if (!values) return;

      try {
        await emitir(business, plan, vigenciaDe(values));
        commit('Licencia renovada. Instala el archivo nuevo en el dispositivo.');
      } catch (error) {
        S.toast(error.message, 'error', 7000);
      }
    });

    /* --- Documentos comerciales --------------------------------------------- */

    S.action('tarifa:print', () => {
      Reports.planSheet(Store.data.planes);
    });

    /** El cartel de una hoja que se deja encima de la mesa al salir. */
    S.action('tarifa:cartel', () => {
      Reports.priceSheet();
    });

    /** Importes que no dependen del plan y que suman al precio final. */
    S.action('tarifa:edit', async () => {
      const t = Store.data.tarifa;
      const values = await S.formModal({
        title: 'Precios y condiciones',
        subtitle: 'Lo que sale en el cartel y lo que se suma cuando piden más',
        size: 'lg',
        fields: [
          // Las tres formas de contratar. Son las que salen en el cartel.
          { name: 'licenciaPermanente', label: 'Licencia permanente (€)', type: 'number', min: 0, max: 99999, width: 'half', hint: 'Pago único, suya para siempre' },
          { name: 'licenciaAnual', label: 'Licencia anual (€/año)', type: 'number', min: 0, max: 99999, width: 'half' },
          { name: 'soporteMensual', label: 'Soporte y garantía (€/mes)', type: 'number', min: 0, max: 9999, width: 'half', hint: 'Arreglos, versiones y respaldo en el NAS' },
          { name: 'dispositivoExtra', label: 'Dispositivo adicional (€)', type: 'number', min: 0, max: 9999, width: 'half' },
          { name: 'moduloExtra', label: 'Módulo suelto añadido (€)', type: 'number', min: 0, max: 9999, width: 'half' },
          { name: 'instalacion', label: 'Instalación en el local (€)', type: 'number', min: 0, max: 9999, width: 'half' },
          { name: 'formacionHora', label: 'Formación por hora (€)', type: 'number', min: 0, max: 9999, width: 'half' },
          {
            name: 'soporteIncluidoMeses', label: 'Soporte incluido (meses)', type: 'number', min: 0, max: 120, width: 'half',
            hint: 'Cuánto dura el soporte que va con la compra',
          },
          {
            name: 'descuentoAnualPct', label: 'Descuento por pago adelantado (%)', type: 'number', min: 0, max: 100, width: 'half',
            hint: 'Sobre el mantenimiento anual',
          },
        ],
        values: { ...t },
        submitLabel: 'Guardar',
      });
      if (!values) return;
      Object.assign(Store.data.tarifa, values);
      commit('Extras actualizados');
    });

    S.action('tarifa:reset', async () => {
      const confirmed = await S.confirm({
        title: 'Restaurar los extras',
        message: 'Vuelven los importes de fábrica para dispositivos, módulos, instalación y formación.',
        confirmLabel: 'Restaurar',
      });
      if (!confirmed) return;
      Store.data.tarifa = { ...Store.DEFAULT_TARIFA };
      commit('Extras restaurados');
    });

    /** Etiqueta corta de un plan para los desplegables. */
    const planLabel = (p) =>
      `${p.icon} ${p.label} · ${
        p.precio > 0 ? (License.esCompra(p) ? `${p.precio} €` : `${p.precio} €/mes`) : 'gratis'
      } · ${p.devices} disp.`;

    /**
     * Campos del configurador de precio. Son los que hacen que el importe
     * «dependa de lo que quieran»: se parte del plan y se suma lo que pidan.
     */
    const camposPresupuesto = (planes) => {
      const t = Store.data.tarifa;
      return [
        {
          name: 'plan', label: 'Plan', type: 'select', required: true,
          options: planes.map((p) => ({ value: p.id, label: planLabel(p) })),
        },
        {
          name: 'devices', label: 'Dispositivos en total', type: 'number', min: 1, max: 100, width: 'half',
          hint: `Cada uno de más: ${t.dispositivoExtra} €`,
        },
        {
          name: 'modulosExtra', label: 'Módulos sueltos añadidos', type: 'number', min: 0, max: 13, width: 'half',
          hint: `Cada uno: ${t.moduloExtra} €`,
        },
        {
          name: 'formacionHoras', label: 'Horas de formación extra', type: 'number', min: 0, max: 40, width: 'half',
          hint: `Cada hora: ${t.formacionHora} €`,
        },
        { name: 'descuento', label: 'Descuento comercial (€)', type: 'number', min: 0, step: '0.01', width: 'half' },
        { name: 'instalacion', label: `Incluir instalación en el local (${t.instalacion} €)`, type: 'checkbox', value: true },
        { name: 'soporte', label: 'Ofrecer el mantenimiento anual posterior', type: 'checkbox', value: true },
      ];
    };

    /** Traduce los valores del formulario en un presupuesto calculado. */
    const presupuestoDe = (plan, values) =>
      Store.quote({
        plan,
        devices: values.devices || plan.devices,
        modulosExtra: values.modulosExtra || 0,
        instalacion: values.instalacion,
        formacionHoras: values.formacionHoras || 0,
        descuento: values.descuento || 0,
        soporte: values.soporte,
      });

    S.action('propuesta:new', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');
      const planes = License.ladder(Store.data.planes || []);
      if (!planes.length) return S.toast('Crea antes un plan en el catálogo.', 'warning');

      const values = await S.formModal({
        title: 'Presupuesto para un negocio',
        subtitle: 'La hoja que le dejas encima de la mesa, con el total ya hecho',
        size: 'lg',
        fields: [
          { name: 'businessId', label: 'Negocio', type: 'select', required: true, options: businessOptions() },
          ...camposPresupuesto(planes),
          { name: 'validezDias', label: 'Validez (días)', type: 'number', min: 1, max: 180, width: 'half' },
          { name: 'notas', label: 'Notas para el cliente', type: 'textarea', rows: 2 },
        ],
        values: { validezDias: 15, instalacion: true, soporte: true, modulosExtra: 0, formacionHoras: 0 },
        submitLabel: 'Generar presupuesto',
      });
      if (!values) return;

      const business = Store.data.businesses.find((b) => b.id === values.businessId);
      const plan = planById(values.plan);
      if (!business || !plan) return;

      Reports.proposal({
        business,
        plan,
        presupuesto: presupuestoDe(plan, values),
        validezDias: values.validezDias || 15,
        notas: values.notas,
      });
    });

    S.action('autorizacion:print', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');
      const values = await S.formModal({
        title: 'Autorización de acceso a datos',
        subtitle: 'El papel que el dueño firma antes de que abras su copia de seguridad',
        fields: [
          { name: 'businessId', label: 'Cliente', type: 'select', required: true, options: businessOptions() },
          {
            name: 'seccion', label: 'Sección a abrir', type: 'select',
            hint: 'Se abre solo esa parte; el resto sigue cifrado',
            options: [
              { value: '', label: 'La rellenamos a mano' },
              { value: 'agenda', label: 'Agenda y servicios' },
              { value: 'ventas', label: 'Ventas' },
              { value: 'inventario', label: 'Inventario' },
              { value: 'cocina', label: 'Cocina, sala y delivery' },
              { value: 'taller', label: 'Vehículos y órdenes' },
              { value: 'colegio', label: 'Alumnos, asistencia, notas y recibos' },
              { value: 'equipo', label: 'Equipo, fichajes y nóminas' },
              { value: 'clientes', label: 'Clientes' },
            ],
          },
          { name: 'motivo', label: 'Qué se ha perdido', placeholder: 'Se borraron las órdenes de marzo al cambiar la tablet' },
          { name: 'dias', label: 'Días de validez', type: 'number', min: 1, max: 90, width: 'half' },
        ],
        values: { dias: 7 },
        submitLabel: 'Generar autorización',
      });
      if (!values) return;
      const business = Store.data.businesses.find((b) => b.id === values.businessId);
      Reports.accessAuth({ business, seccion: values.seccion, motivo: values.motivo, dias: values.dias });
    });

    S.action('contrato:print', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');
      const planes = License.ladder(Store.data.planes || []);

      const values = await S.formModal({
        title: 'Contrato para firmar',
        subtitle: 'Se abre listo para rellenar los huecos e imprimir',
        size: 'lg',
        fields: [
          { name: 'businessId', label: 'Cliente', type: 'select', required: true, options: businessOptions() },
          ...camposPresupuesto(planes),
          { name: 'inicio', label: 'Fecha de entrega', type: 'date', required: true, width: 'half' },
          { name: 'notas', label: 'Condiciones particulares', type: 'textarea', rows: 2 },
        ],
        values: { inicio: S.today(), instalacion: true, soporte: true, modulosExtra: 0, formacionHoras: 0 },
        submitLabel: 'Abrir contrato',
      });
      if (!values) return;

      const business = Store.data.businesses.find((b) => b.id === values.businessId);
      const plan = planById(values.plan);
      if (!business || !plan) return;

      Reports.contract({
        business,
        plan,
        presupuesto: presupuestoDe(plan, values),
        inicio: values.inicio,
        notas: values.notas,
      });
    });

    S.action('licencias:download', ({ id }) => {
      const licencia = Store.data.licencias.find((l) => l.id === id);
      if (!licencia) return;
      const { id: _omit, ...archivo } = licencia;
      S.downloadFile(JSON.stringify(archivo, null, 2), `licencia_${licencia.businessId}.json`);
      S.toast('Licencia descargada', 'success');
    });

    S.action('licencias:delete', async ({ id }) => {
      const confirmed = await S.confirm({
        title: 'Borrar del registro',
        message: 'Solo se borra de tu listado. La licencia ya instalada en el cliente seguirá funcionando hasta que caduque.',
        confirmLabel: 'Borrar',
        tone: 'danger',
      });
      if (!confirmed) return;
      Store.data.licencias = Store.data.licencias.filter((l) => l.id !== id);
      commit('Registro eliminado');
    });
  }

  /* --- Synkra por dentro: CRM, facturación, contratos, wiki ------------------ */

  const sk = () => Store.synkra;

  /** Añade a una colección interna de Synkra dejando rastro para sincronizar. */
  function addSynkra(collection, record) {
    sk()[collection].push(record);
    Store.touch(`synkra.${collection}`, record, null);
    return record;
  }

  function removeSynkra(collection, id) {
    sk()[collection] = sk()[collection].filter((item) => item.id !== id);
    Store.track(`synkra.${collection}`, id, 'delete', null);
  }

  const businessOptions = () =>
    Store.data.businesses.map((b) => ({ value: b.id, label: `${b.name} (${b.code})` }));

  function registerSynkraInternalActions() {
    /* — CRM — */
    const leadFields = () => [
      { name: 'nombre', label: 'Negocio o contacto', type: 'text', required: true },
      { name: 'contacto', label: 'Persona de contacto', type: 'text', width: 'half' },
      {
        name: 'sector', label: 'Sector', type: 'select', width: 'half',
        options: Object.entries(Store.BUSINESS_TYPES).map(([value, meta]) => ({ value, label: `${meta.icon} ${meta.label}` })),
      },
      { name: 'telefono', label: 'Teléfono', type: 'tel', width: 'half' },
      { name: 'email', label: 'Email', type: 'email', width: 'half' },
      { name: 'valor', label: 'Valor estimado (€/año)', type: 'number', min: 0, width: 'half' },
      {
        name: 'estado', label: 'Etapa', type: 'select', width: 'half',
        options: Views.LEAD_STAGES.map((s) => ({ value: s.value, label: s.label })),
      },
      { name: 'notas', label: 'Notas', type: 'textarea', rows: 2 },
    ];

    S.action('crm:new', async () => {
      const values = await S.formModal({
        title: 'Nueva oportunidad',
        fields: leadFields(),
        values: { estado: 'nuevo', sector: 'peluqueria', valor: 750 },
        submitLabel: 'Guardar',
      });
      if (!values) return;
      addSynkra('leads', {
        id: S.uid('lead'),
        ...values,
        timeline: [{ at: new Date().toISOString(), texto: 'Oportunidad creada', by: Store.user.name }],
        createdAt: new Date().toISOString(),
      });
      commit('Oportunidad registrada');
    });

    S.action('crm:edit', async ({ id }) => {
      const lead = sk().leads.find((l) => l.id === id);
      if (!lead) return;
      const antes = lead.estado;
      const values = await S.formModal({ title: 'Editar oportunidad', fields: leadFields(), values: lead, submitLabel: 'Guardar cambios' });
      if (!values) return;

      Object.assign(lead, values);
      // Un cambio de etapa se anota solo: el historial es lo que da valor al CRM.
      if (antes !== values.estado) {
        lead.timeline = lead.timeline || [];
        lead.timeline.push({
          at: new Date().toISOString(),
          texto: `Etapa: ${Views.LEAD_STAGES.find((s) => s.value === antes)?.label || antes} → ${Views.LEAD_STAGES.find((s) => s.value === values.estado)?.label || values.estado}`,
          by: Store.user.name,
        });
      }
      Store.touch('synkra.leads', lead, null);
      commit('Oportunidad actualizada');
    });

    S.action('crm:log', async ({ id }) => {
      const lead = sk().leads.find((l) => l.id === id);
      if (!lead) return;
      const values = await S.formModal({
        title: `Seguimiento · ${lead.nombre}`,
        size: 'sm',
        submitLabel: 'Anotar',
        fields: [
          {
            name: 'tipo', label: 'Tipo', type: 'select',
            options: [
              { value: 'Llamada', label: '📞 Llamada' },
              { value: 'Email', label: '✉️ Email' },
              { value: 'Visita', label: '🚶 Visita' },
              { value: 'Demo', label: '🖥️ Demo' },
              { value: 'Nota', label: '📝 Nota' },
            ],
          },
          { name: 'texto', label: '¿Qué ha pasado?', type: 'textarea', rows: 3, required: true },
          {
            name: 'estado', label: 'Mover a etapa', type: 'select',
            options: Views.LEAD_STAGES.map((s) => ({ value: s.value, label: s.label })),
          },
        ],
        values: { tipo: 'Llamada', estado: lead.estado },
      });
      if (!values) return;

      lead.timeline = lead.timeline || [];
      lead.timeline.push({ at: new Date().toISOString(), texto: `${values.tipo}: ${values.texto}`, by: Store.user.name });
      if (values.estado !== lead.estado) {
        lead.timeline.push({ at: new Date().toISOString(), texto: `Etapa → ${Views.LEAD_STAGES.find((s) => s.value === values.estado)?.label}`, by: Store.user.name });
        lead.estado = values.estado;
      }
      Store.touch('synkra.leads', lead, null);
      commit('Seguimiento anotado');
    });

    S.action('crm:timeline', ({ id }) => {
      const lead = sk().leads.find((l) => l.id === id);
      if (!lead) return;
      S.Modal.open({
        title: lead.nombre,
        subtitle: `${lead.contacto || 'Sin contacto'} · ${Views.LEAD_STAGES.find((s) => s.value === lead.estado)?.label || lead.estado}`,
        size: 'lg',
        build: () => {
          const body = S.el('div', { class: 'modal__body' });
          const eventos = [...(lead.timeline || [])].reverse();
          if (!eventos.length) {
            body.append(S.el('p', { class: 'field__static', text: 'Sin actividad registrada todavía.' }));
          }
          const line = S.el('div', { class: 'timeline' });
          for (const evento of eventos) {
            line.append(
              S.el('div', { class: 'timeline__item' }, [
                S.el('span', { class: 'timeline__dot' }),
                S.el('div', {}, [
                  S.el('p', { class: 'timeline__text', text: evento.texto }),
                  S.el('p', { class: 'timeline__meta', text: `${new Date(evento.at).toLocaleString('es-ES')} · ${evento.by || ''}` }),
                ]),
              ])
            );
          }
          body.append(line);
          return body;
        },
      });
    });

    S.action('crm:convert', async ({ id }) => {
      const lead = sk().leads.find((l) => l.id === id);
      if (!lead) return;
      const confirmed = await S.confirm({
        title: `Convertir ${lead.nombre} en negocio`,
        message: 'Se creará el negocio con los módulos de su sector y su cuenta de administración.',
        confirmLabel: 'Crear negocio',
      });
      if (!confirmed) return;
      if (!lead.email) return S.toast('El lead necesita un email para crear la cuenta de administración.', 'warning', 6000);

      const code = Store.nextBusinessCode(lead.sector);
      const business = Store.normalizeBusiness({
        id: code, code, name: lead.nombre, type: lead.sector,
        address: lead.notas || '', phone: lead.telefono || '', email: lead.email,
        modules: Store.BUSINESS_PRESETS[lead.sector] || [],
        createdAt: new Date().toISOString(),
      });
      Store.data.businesses.push(business);
      Store.ensureBusinessData(code);
      Store.data.users.push({
        id: S.uid('usr'), businessId: code, name: `Administración · ${lead.nombre}`,
        email: lead.email, role: 'admin', position: 'Administrador', phone: lead.telefono || '',
        salary: 0, status: 'activo', mustSetPassword: true, createdAt: new Date().toISOString(),
      });

      lead.estado = 'ganado';
      lead.businessId = code;
      lead.timeline = lead.timeline || [];
      lead.timeline.push({ at: new Date().toISOString(), texto: `Convertido en negocio ${code}`, by: Store.user.name });
      Store.touch('synkra.leads', lead, null);
      Store.logAction('lead_convert', `${lead.nombre} → ${code}`);
      commit(`Negocio ${code} creado a partir de la oportunidad`);
    });

    S.action('crm:delete', async ({ id }) => {
      if (!(await confirmDelete('esta oportunidad'))) return;
      removeSynkra('leads', id);
      commit('Oportunidad eliminada');
    });

    /* — Facturación — */
    function nextInvoiceNumber() {
      const year = new Date().getFullYear();
      /*
         El siguiente sale del número MÁS ALTO que ya se ha emitido, no de
         cuántas facturas hay.

         Contando, borrar una factura hacía que la siguiente repitiera un
         número ya enviado a un cliente: se emiten la 0001 y la 0002, se borra
         la 0001, y la siguiente vuelve a ser la 0002. Dos documentos distintos
         con el mismo número, en el módulo que factura lo nuestro.

         Es lo mismo que ya hace `nextOrderNumber` con los presupuestos.
      */
      const numeros = sk()
        .facturas.map((f) => String(f?.numero || ''))
        .filter((n) => n.startsWith(`F${year}-`))
        .map((n) => Number(n.split('-')[1]))
        .filter((n) => Number.isFinite(n));
      const siguiente = (numeros.length ? Math.max(...numeros) : 0) + 1;
      return `F${year}-${String(siguiente).padStart(4, '0')}`;
    }

    async function emitirFactura({ businessId, concepto, importe, dias = 15 }) {
      const vence = new Date();
      vence.setDate(vence.getDate() + Number(dias));
      return addSynkra('facturas', {
        id: S.uid('fac'),
        numero: nextInvoiceNumber(),
        businessId, concepto,
        importe: Number(importe) || 0,
        fecha: S.today(),
        vencimiento: vence.toISOString().slice(0, 10),
        estado: 'emitida',
        createdAt: new Date().toISOString(),
      });
    }

    S.action('facturacion:new', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');
      const values = await S.formModal({
        title: 'Emitir factura',
        fields: [
          { name: 'businessId', label: 'Cliente', type: 'select', required: true, options: businessOptions() },
          { name: 'concepto', label: 'Concepto', type: 'text', required: true, placeholder: 'Cuota mensual SynkraOS · julio 2026' },
          { name: 'importe', label: 'Importe sin IVA (€)', type: 'number', required: true, min: 0, step: '0.01', width: 'half' },
          { name: 'dias', label: 'Días de vencimiento', type: 'number', min: 0, max: 120, width: 'half', value: 15 },
        ],
        values: { importe: 49, dias: 15 },
        submitLabel: 'Emitir',
      });
      if (!values) return;
      const factura = await emitirFactura(values);
      commit(`Factura ${factura.numero} emitida`);
    });

    S.action('facturacion:paid', ({ id }) => {
      const factura = sk().facturas.find((f) => f.id === id);
      if (!factura) return;
      factura.estado = 'cobrada';
      factura.cobradaEl = S.today();
      Store.touch('synkra.facturas', factura, null);
      commit(`${factura.numero} marcada como cobrada`);
    });

    S.action('facturacion:print', ({ id }) => {
      const factura = sk().facturas.find((f) => f.id === id);
      if (factura) Reports.invoice(factura);
    });

    S.action('facturacion:delete', async ({ id }) => {
      if (!(await confirmDelete('esta factura'))) return;
      removeSynkra('facturas', id);
      commit('Factura eliminada');
    });

    /* — Contratos con clientes — */
    S.action('contratosSynkra:new', async () => {
      if (!Store.data.businesses.length) return S.toast('Crea antes un negocio.', 'warning');
      const planes = License.ladder(Store.data.planes || []);
      const values = await S.formModal({
        title: 'Registrar una venta',
        subtitle: 'El acuerdo con el cliente, para llevar el control y facturar',
        fields: [
          { name: 'businessId', label: 'Cliente', type: 'select', required: true, options: businessOptions() },
          {
            name: 'plan', label: 'Plan', type: 'select', width: 'half',
            // Del catálogo real, para que la venta y la licencia hablen del
            // mismo plan y los importes salgan ya puestos.
            options: planes.map((p) => ({
              value: p.id,
              label: `${p.icon} ${p.label} · ${p.precio} €${License.esCompra(p) ? '' : '/mes'}`,
            })),
          },
          { name: 'devices', label: 'Dispositivos', type: 'number', min: 1, max: 100, width: 'half' },
          {
            name: 'precio', label: 'Precio acordado (€)', type: 'number', required: true, min: 0, step: '0.01', width: 'half',
            hint: 'Pago único en los planes de compra',
          },
          {
            name: 'soporte', label: 'Mantenimiento anual (€)', type: 'number', min: 0, step: '0.01', width: 'half',
            hint: 'Desde el segundo año. 0 si no lo contrata',
          },
          { name: 'inicio', label: 'Fecha de entrega', type: 'date', required: true, width: 'half' },
          { name: 'fin', label: 'Fin del soporte', type: 'date', width: 'half', hint: 'Vacío si es indefinido' },
          { name: 'notas', label: 'Notas', type: 'textarea', rows: 2 },
          { name: 'facturarAlta', label: 'Emitir ya la factura de la venta', type: 'checkbox', value: true },
        ],
        values: {
          plan: planes.find((p) => p.precio > 0)?.id || planes[0]?.id,
          devices: planes.find((p) => p.precio > 0)?.devices || 3,
          precio: planes.find((p) => p.precio > 0)?.precio || 0,
          soporte: planes.find((p) => p.precio > 0)?.soporte || 0,
          inicio: S.today(),
        },
        submitLabel: 'Registrar',
        onValidate: (data) => (data.fin && data.fin < data.inicio ? { fin: 'La fecha de fin es anterior al inicio' } : null),
      });
      if (!values) return;

      const plan = (Store.data.planes || []).find((p) => p.id === values.plan);
      const compra = !plan || License.esCompra(plan);

      addSynkra('contratos', {
        id: S.uid('csk'),
        businessId: values.businessId,
        plan: values.plan,
        modalidad: compra ? 'compra' : 'cuota',
        devices: values.devices || plan?.devices || 3,
        precio: values.precio || 0,
        soporte: values.soporte || 0,
        // `cuota` solo tiene sentido en los planes de suscripción. En una venta
        // vale 0 para que no infle los ingresos recurrentes del panel.
        cuota: compra ? 0 : values.precio || 0,
        alta: compra ? values.precio || 0 : 0,
        inicio: values.inicio,
        fin: values.fin || null,
        notas: values.notas,
        estado: 'activo',
        createdAt: new Date().toISOString(),
      });

      if (values.facturarAlta && values.precio > 0) {
        await emitirFactura({
          businessId: values.businessId,
          concepto: compra
            ? `Licencia SynkraOS · plan ${plan?.label || values.plan}`
            : `Alta e instalación · plan ${plan?.label || values.plan}`,
          importe: values.precio,
        });
      }
      commit(values.facturarAlta && values.precio > 0 ? 'Venta registrada y factura emitida' : 'Venta registrada');
    });

    /** Contrato en papel a partir de un acuerdo ya registrado. */
    S.action('contratosSynkra:print', ({ id }) => {
      const contrato = sk().contratos.find((c) => c.id === id);
      if (!contrato) return;
      const business = Store.data.businesses.find((b) => b.id === contrato.businessId);
      if (!business) return S.toast('El negocio de ese contrato ya no existe.', 'error');

      const plan =
        (Store.data.planes || []).find((p) => p.id === contrato.plan) ||
        License.normalizePlan({ id: contrato.plan, label: contrato.plan, devices: contrato.devices || 5 });

      // El contrato guardado manda sobre el catálogo: si el precio se negoció,
      // el papel debe decir lo que se acordó, no la tarifa de hoy.
      const presupuesto = Store.quote({
        plan: { ...plan, precio: contrato.precio ?? plan.precio, soporte: contrato.soporte ?? plan.soporte },
        devices: contrato.devices || plan.devices,
        instalacion: false, // ya viene incluido en el importe acordado
        soporte: (contrato.soporte ?? plan.soporte) > 0,
      });

      Reports.contract({
        business,
        plan,
        presupuesto,
        inicio: contrato.inicio,
        notas: contrato.notas || '',
      });
    });

    S.action('contratosSynkra:invoice', async ({ id }) => {
      const contrato = sk().contratos.find((c) => c.id === id);
      if (!contrato) return;

      // En una venta lo que se factura después no es una cuota, sino el
      // mantenimiento anual, y solo si lo tiene contratado.
      const compra = contrato.modalidad !== 'cuota';
      if (compra && !contrato.soporte) {
        return S.toast('Esta venta no tiene mantenimiento anual contratado.', 'warning', 5000);
      }

      const periodo = compra
        ? String(new Date().getFullYear())
        : new Date().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
      const importe = compra ? contrato.soporte : contrato.cuota;

      const factura = await emitirFactura({
        businessId: contrato.businessId,
        concepto: compra
          ? `Mantenimiento anual SynkraOS · ${periodo}`
          : `Cuota SynkraOS · plan ${contrato.plan} · ${periodo}`,
        importe,
      });
      commit(`Factura ${factura.numero} emitida por ${money(importe)}`);
    });

    S.action('contratosSynkra:end', async ({ id }) => {
      const contrato = sk().contratos.find((c) => c.id === id);
      if (!contrato) return;
      const confirmed = await S.confirm({
        title: 'Dar de baja el contrato',
        message: 'Dejará de contar en los ingresos recurrentes. Los datos del cliente no se tocan.',
        confirmLabel: 'Dar de baja',
        tone: 'danger',
      });
      if (!confirmed) return;
      contrato.estado = 'terminado';
      contrato.fin = S.today();
      Store.touch('synkra.contratos', contrato, null);
      commit('Contrato dado de baja');
    });

    S.action('contratosSynkra:delete', async ({ id }) => {
      if (!(await confirmDelete('este contrato'))) return;
      removeSynkra('contratos', id);
      commit('Contrato eliminado');
    });

    /* — Nóminas del equipo Synkra — */
    S.action('nominasSynkra:new', async () => {
      const values = await S.formModal({
        title: 'Registrar nómina',
        fields: [
          {
            name: 'userId', label: 'Persona', type: 'select', required: true,
            options: Store.data.synkraUsers.map((u) => ({ value: u.id, label: u.name })),
          },
          { name: 'mes', label: 'Mes', type: 'text', required: true, width: 'half', placeholder: 'AAAA-MM', validate: (v) => (/^\d{4}-\d{2}$/.test(v) ? null : 'Formato AAAA-MM') },
          { name: 'base', label: 'Base (€)', type: 'number', required: true, min: 0, step: '0.01', width: 'half' },
          { name: 'variable', label: 'Variable (€)', type: 'number', min: 0, step: '0.01', width: 'half' },
          { name: 'notas', label: 'Notas', type: 'text' },
        ],
        values: { mes: S.today().slice(0, 7), base: 0, variable: 0 },
        submitLabel: 'Registrar',
      });
      if (!values) return;
      addSynkra('nominas', {
        id: S.uid('nsk'),
        ...values,
        total: (Number(values.base) || 0) + (Number(values.variable) || 0),
        pagada: false,
        createdAt: new Date().toISOString(),
      });
      commit('Nómina registrada');
    });

    S.action('nominasSynkra:paid', ({ id }) => {
      const nomina = sk().nominas.find((n) => n.id === id);
      if (!nomina) return;
      nomina.pagada = true;
      nomina.pagadaEl = S.today();
      Store.touch('synkra.nominas', nomina, null);
      commit('Nómina marcada como pagada');
    });

    S.action('nominasSynkra:delete', async ({ id }) => {
      if (!(await confirmDelete('esta nómina'))) return;
      removeSynkra('nominas', id);
      commit('Nómina eliminada');
    });

    /* — Referidos — */
    S.action('referidos:new', async () => {
      if (!Store.data.businesses.length) return S.toast('Necesitas al menos un cliente que recomiende.', 'warning');
      const values = await S.formModal({
        title: 'Registrar referido',
        fields: [
          { name: 'referidoPor', label: 'Quién recomienda', type: 'select', required: true, options: businessOptions() },
          { name: 'nombre', label: 'Negocio recomendado', type: 'text', required: true },
          { name: 'contacto', label: 'Contacto', type: 'text', width: 'half' },
          { name: 'recompensa', label: 'Recompensa (€)', type: 'number', min: 0, step: '0.01', width: 'half', value: 100 },
          { name: 'notas', label: 'Notas', type: 'textarea', rows: 2 },
        ],
        values: { recompensa: 49 },
        submitLabel: 'Registrar',
      });
      if (!values) return;
      addSynkra('referidos', {
        id: S.uid('ref'),
        ...values,
        estado: 'pendiente',
        recompensaPagada: false,
        fecha: S.today(),
        createdAt: new Date().toISOString(),
      });
      commit('Referido registrado');
    });

    S.action('referidos:convert', async ({ id }) => {
      const referido = sk().referidos.find((r) => r.id === id);
      if (!referido) return;
      referido.estado = 'convertido';
      Store.touch('synkra.referidos', referido, null);

      // El referido convertido entra en el CRM para seguirlo como cualquier otro.
      addSynkra('leads', {
        id: S.uid('lead'),
        nombre: referido.nombre,
        contacto: referido.contacto || '',
        sector: 'peluqueria',
        telefono: '', email: '',
        valor: 750,
        estado: 'contactado',
        notas: `Referido por ${Views.businessName(referido.referidoPor)}`,
        timeline: [{ at: new Date().toISOString(), texto: `Llega recomendado por ${Views.businessName(referido.referidoPor)}`, by: Store.user.name }],
        createdAt: new Date().toISOString(),
      });
      commit('Referido convertido y añadido al CRM');
    });

    S.action('referidos:reward', ({ id }) => {
      const referido = sk().referidos.find((r) => r.id === id);
      if (!referido) return;
      referido.recompensaPagada = true;
      Store.touch('synkra.referidos', referido, null);
      commit('Recompensa marcada como pagada');
    });

    S.action('referidos:delete', async ({ id }) => {
      if (!(await confirmDelete('este referido'))) return;
      removeSynkra('referidos', id);
      commit('Referido eliminado');
    });

    /* — Wiki — */
    const wikiFields = [
      { name: 'titulo', label: 'Título', type: 'text', required: true },
      { name: 'categoria', label: 'Categoría', type: 'text', placeholder: 'Ventas, Instalación, Soporte…' },
      { name: 'contenido', label: 'Contenido', type: 'textarea', rows: 8, required: true },
    ];

    /**
     * Reinstala las chuletas que vienen con la aplicación. Es idempotente: las
     * reconoce por su clave, así que actualiza en lugar de duplicar, y no toca
     * las notas escritas por el equipo.
     */
    S.action('wiki:chuletas', async () => {
      const confirmed = await S.confirm({
        title: 'Chuletas de Synkra',
        message: `Se instalan las ${Store.SALES_KIT.length} chuletas de venta, instalación, legal y soporte. Las que ya estén se sobrescriben con la versión de la aplicación, así que perderás los cambios que les hayas hecho. Las notas que hayas creado tú no se tocan.`,
        confirmLabel: 'Instalar',
      });
      if (!confirmed) return;
      const { nuevas, actualizadas } = Store.installSalesKit();
      Store.logAction('wiki_kit', `${nuevas} nuevas · ${actualizadas} actualizadas`);
      commit(
        nuevas && actualizadas
          ? `${nuevas} chuletas nuevas y ${actualizadas} actualizadas`
          : nuevas
          ? `${nuevas} chuletas instaladas`
          : `${actualizadas} chuletas actualizadas`
      );
    });

    S.action('wiki:new', async () => {
      const values = await S.formModal({ title: 'Nueva nota', fields: wikiFields, submitLabel: 'Guardar', size: 'lg' });
      if (!values) return;
      addSynkra('wiki', { id: S.uid('wik'), ...values, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      commit('Nota guardada');
    });

    S.action('wiki:edit', async ({ id }) => {
      const nota = sk().wiki.find((n) => n.id === id);
      if (!nota) return;
      const values = await S.formModal({ title: 'Editar nota', fields: wikiFields, values: nota, submitLabel: 'Guardar cambios', size: 'lg' });
      if (!values) return;
      Object.assign(nota, values);
      Store.touch('synkra.wiki', nota, null);
      commit('Nota actualizada');
    });

    S.action('wiki:delete', async ({ id }) => {
      if (!(await confirmDelete('esta nota'))) return;
      removeSynkra('wiki', id);
      commit('Nota eliminada');
    });

    S.action('wiki:search', buscador('wiki'));

    /* — Mi calendario — */

    const camposApunte = (valores = {}) => [
      { name: 'titulo', label: 'Qué', required: true, placeholder: 'Llamar a la clínica de Bata', value: valores.titulo || '' },
      {
        name: 'tipo', label: 'De qué va', type: 'select', value: valores.tipo || 'nota',
        options: Object.entries(Avisos.TIPOS).map(([v, t]) => ({ value: v, label: `${t.icono} ${t.label}` })),
        width: 'half',
      },
      { name: 'fecha', label: 'Qué día', type: 'date', required: true, value: valores.fecha || S.today(), width: 'half' },
      {
        name: 'hora', label: 'A qué hora', type: 'time', value: valores.hora || '', width: 'half',
        hint: 'Déjalo vacío si es para todo el día',
      },
      {
        name: 'avisar', label: 'Avisarme', type: 'select', value: String(valores.avisar ?? 0), width: 'half',
        options: [
          { value: '0', label: 'A la hora' },
          { value: '10', label: '10 minutos antes' },
          { value: '30', label: '30 minutos antes' },
          { value: '60', label: 'Una hora antes' },
          { value: '1440', label: 'El día antes' },
          { value: 'no', label: 'No me avises' },
        ],
      },
      {
        name: 'repite', label: 'Se repite', type: 'select', value: valores.repite || '', width: 'half',
        options: [
          { value: '', label: 'No se repite' },
          ...Object.entries(Avisos.REPETICIONES).map(([v, r]) => ({ value: v, label: r.label })),
        ],
      },
      {
        name: 'repiteHasta', label: 'Hasta', type: 'date', value: valores.repiteHasta || '', width: 'half',
        hint: 'Solo si se repite. Vacío = sin fin',
      },
      { name: 'notas', label: 'Notas', type: 'textarea', value: valores.notas || '' },
    ];

    // El desplegable devuelve texto, y `avisar` distingue tres cosas: un
    // número de minutos, «a la hora» (0) y «no me avises» (null). Sin esto,
    // «no me avises» llegaría como la cadena 'no' y `Number('no')` da NaN,
    // que acabaría en un aviso a una hora inventada.
    const minutosDeAviso = (valor) => (valor === 'no' ? null : Number(valor) || 0);

    S.action('agenda:nuevo', async () => {
      const valores = await S.formModal({
        title: 'Apuntar algo',
        fields: camposApunte({ fecha: Views.ui?.agenda?.dia || S.today() }),
        submitLabel: 'Apuntar',
      });
      if (!valores) return;
      try {
        Avisos.apuntar({ ...valores, avisar: minutosDeAviso(valores.avisar) });
        commit('Apuntado');
      } catch (e) {
        S.toast(e.message, 'error');
      }
    });

    S.action('agenda:editar', async ({ id }) => {
      // Puede llegar el identificador de un día suelto de una serie
      // (`apu_1@2026-08-11`); lo que se edita es la serie entera.
      const apunte = Store.synkra.apuntes.find((a) => a.id === Avisos.serieDe(id));
      if (!apunte) return;
      const valores = await S.formModal({
        title: 'Editar',
        fields: camposApunte({ ...apunte, avisar: apunte.avisar === null ? 'no' : apunte.avisar }),
        submitLabel: 'Guardar',
      });
      if (!valores) return;
      Avisos.editar(id, { ...valores, avisar: minutosDeAviso(valores.avisar) });
      commit('Cambiado');
    });

    S.action('agenda:borrar', async ({ id }) => {
      const apunte = Store.synkra.apuntes.find((a) => a.id === Avisos.serieDe(id));
      if (!apunte) return;

      // Borrar un día de una serie borra la serie entera, y eso hay que
      // decirlo antes: quien pulsa sobre el lunes está pensando en ese lunes.
      const ok = apunte.repite
        ? await S.confirm({
            title: 'Borrar la serie entera',
            message: `«${apunte.titulo}» se repite (${Avisos.REPETICIONES[apunte.repite]?.label.toLowerCase()}).\n\n` +
              'Se borran TODAS sus veces, no solo la de este día. Si solo quieres saltarte una, márcala como hecha.',
            confirmLabel: 'Borrar todas',
            tone: 'danger',
          })
        : await confirmDelete('este apunte');
      if (!ok) return;
      Avisos.borrar(id);
      commit(apunte.repite ? 'Serie borrada' : 'Borrado');
    });

    S.action('agenda:hecho', ({ id }) => {
      // El estado es del DÍA, no de la serie: «ya cobré la de enero» no
      // significa «ya no hay que cobrarla más».
      const dia = Avisos.diaDe(id);
      const apunte = Store.synkra.apuntes.find((a) => a.id === Avisos.serieDe(id));
      if (!apunte) return;
      const estaba = (apunte.hechos || []).includes(dia || apunte.fecha);
      Avisos.marcarHecho(id, !estaba);
      commit(estaba ? 'Vuelve a estar pendiente' : 'Hecho');
    });

    S.action('agenda:dia', ({ id }) => {
      Views.ui.agenda.dia = id;
      refresh();
    });

    S.action('agenda:hoy', () => {
      const hoy = new Date();
      Views.ui.agenda = { anio: hoy.getFullYear(), mes: hoy.getMonth(), dia: S.today() };
      refresh();
    });

    S.action('agenda:mes', ({ id }) => {
      const hoy = new Date();
      const anio = Views.ui.agenda.anio ?? hoy.getFullYear();
      const mes = (Views.ui.agenda.mes ?? hoy.getMonth()) + Number(id);
      // `new Date(2026, 12, 1)` es enero de 2027: se deja que la fecha haga el
      // cambio de año en vez de calcularlo a mano, que es donde se falla.
      const movido = new Date(anio, mes, 1);
      Views.ui.agenda.anio = movido.getFullYear();
      Views.ui.agenda.mes = movido.getMonth();
      refresh();
    });

    S.action('agenda:ical', () => {
      const cuantos = Avisos.mios().length;
      if (!cuantos) return S.toast('No hay nada apuntado que llevarse.', 'info');
      Avisos.descargarIcal();
      S.toast(
        'Descargado. Ábrelo en el móvil y se añade a tu calendario: a partir de ahí te avisa el teléfono, aunque SynkraOS esté cerrada.',
        'success', 9000
      );
    });

    S.action('agenda:permiso', async () => {
      const respuesta = await Avisos.pedirPermiso();
      if (respuesta === 'granted') {
        Avisos.repasar();
        S.toast('Avisos activados. Te sonarán a su hora mientras la app esté abierta.', 'success', 6000);
      } else if (respuesta === 'denied') {
        // Una vez denegado, el navegador ya no vuelve a preguntar: hay que
        // decirle dónde se cambia o se quedará esperando un cartel que no
        // va a salir.
        S.toast('Los avisos están bloqueados en este aparato. Se cambia en los ajustes del navegador, en los permisos de esta página.', 'warning', 9000);
      } else {
        S.toast('Este aparato no admite avisos del sistema.', 'info');
      }
      refresh();
    });
  }

  /* --- Informes -------------------------------------------------------------- */

  function registerReportActions() {
    S.action('informes:diario', () => Reports.daily());
    S.action('informes:mensual', () => Reports.monthly());
  }

  /* --- Ajustes -------------------------------------------------------------- */

  function registerConfigActions() {
    S.action('config:theme', ({ value }) => {
      Store.setPref('theme', value);
      applyTheme(value);
      refresh();
    });

    S.action('config:color', ({ value }) => {
      Store.setPref('color', value);
      aplicarColor(value);
      refresh();
    });

    S.action('config:business', async () => {
      const business = Store.business;
      const values = await S.formModal({
        title: 'Datos del negocio',
        fields: [
          { name: 'name', label: 'Nombre', type: 'text', required: true },
          { name: 'address', label: 'Dirección', type: 'text' },
          { name: 'phone', label: 'Teléfono', type: 'tel', width: 'half' },
          { name: 'email', label: 'Email de contacto', type: 'email', width: 'half' },
          {
            name: 'nif', label: 'NIF / CIF', type: 'text', width: 'half',
            placeholder: 'Ej. B12345678',
            hint: 'Va en cada ticket y en su registro de facturación. Sin él no se puede emitir ninguno.',
          },
          {
            name: 'moneda',
            label: 'Moneda',
            type: 'select',
            width: 'half',
            options: Object.values(S.MONEDAS).map((m) => ({ value: m.codigo, label: `${m.nombre} (${m.codigo})` })),
            hint: 'Con la que cobra el negocio a sus clientes.',
          },
        ],
        values: { ...business, moneda: business.config.moneda },
        submitLabel: 'Guardar',
      });
      if (!values) return;

      // La moneda vive en `config`, no suelta en la ficha: si se colara en el
      // objeto plano, la siguiente edición la guardaría dos veces y la de
      // `config` —la que se lee de verdad— se quedaría atrás.
      const { moneda, ...ficha } = values;
      Object.assign(business, ficha);
      business.config.moneda = moneda;
      S.usarMoneda(moneda);

      const stored = Store.data.businesses.find((candidate) => candidate.id === business.id);
      if (stored) {
        Object.assign(stored, ficha);
        stored.config = stored.config || {};
        stored.config.moneda = moneda;
      }
      $('#brand-name').textContent = business.name;
      // `commit` repinta, que es lo que hace falta para que los importes ya
      // dibujados dejen de llevar el símbolo viejo.
      commit('Datos actualizados');
    });

    /*
       Conectar la cuenta de cobro del negocio.

       Esto NO abre una sesión real todavía: sin el puente nativo (ver
       `js/pagos.js`), no hay nada de verdad con lo que conectar. Lo que hace
       es guardar que el negocio ya tiene su cuenta abierta con el proveedor,
       para que el panel deje de pedirlo. `Pagos.disponible()` sigue exigiendo
       el puente nativo antes de ofrecer cobrar por NFC en ningún sitio, así
       que marcar esto no puede hacer que se intente un cobro que no existe.
    */
    S.action('pagos:conectar', async () => {
      const opciones = Object.values(Pagos.PROVEEDORES).map((p) => ({ value: p.id, label: p.nombre }));
      const values = await S.formModal({
        title: 'Conectar cuenta de cobro',
        subtitle: 'El dinero irá directo a esta cuenta. Synkra no interviene ni cobra nada.',
        fields: [
          { name: 'proveedor', label: 'Proveedor', type: 'select', options: opciones, required: true },
          {
            name: 'referencia', label: 'Referencia (opcional)', type: 'text',
            placeholder: 'Ej. cuenta SumUp del restaurante',
            hint: 'Solo para que la reconozcáis vosotros en este panel. No es ninguna clave.',
          },
        ],
        submitLabel: 'Conectar',
      });
      if (!values) return;

      Pagos.conectar(Store.business, values.proveedor, values.referencia);
      // Los datos del negocio no viajan por el mismo registro de cambios que
      // las colecciones (ventas, productos…): se guardan en los dos sitios a
      // mano, igual que hace `config:business` con el nombre o el horario.
      const stored = Store.data.businesses.find((b) => b.id === Store.business.id);
      if (stored) stored.config.pagos = Store.business.config.pagos;

      Store.logAction('pagos_conectar', `Cuenta de cobro conectada: ${Pagos.PROVEEDORES[values.proveedor].nombre}`);
      commit(
        Pagos.aparatoCapaz()
          ? 'Cuenta conectada. Ya se puede cobrar por NFC desde este aparato.'
          : 'Cuenta conectada. En esta tablet en concreto no está disponible: hace falta la aplicación instalada en Android con NFC.'
      );
    });

    S.action('pagos:desconectar', async () => {
      if (!(await S.confirm({
        title: 'Desconectar cuenta de cobro',
        message: 'Se dejará de poder cobrar por NFC en todas las tablets de este negocio hasta que se vuelva a conectar.',
        confirmLabel: 'Desconectar',
        tone: 'danger',
      }))) return;

      Pagos.desconectar(Store.business);
      const stored = Store.data.businesses.find((b) => b.id === Store.business.id);
      if (stored?.config) delete stored.config.pagos;

      Store.logAction('pagos_desconectar', 'Cuenta de cobro desconectada');
      commit('Cuenta desconectada');
    });

    S.action('config:hours', async () => {
      const business = Store.business;
      const days = [
        ['mon', 'Lunes'], ['tue', 'Martes'], ['wed', 'Miércoles'], ['thu', 'Jueves'],
        ['fri', 'Viernes'], ['sat', 'Sábado'], ['sun', 'Domingo'],
      ];

      const values = await S.formModal({
        title: 'Horario de apertura',
        subtitle: 'Deja ambos campos vacíos para marcar el día como cerrado',
        fields: days.flatMap(([key, label]) => [
          { name: `${key}_open`, label: `${label} · apertura`, type: 'time', width: 'half' },
          { name: `${key}_close`, label: `${label} · cierre`, type: 'time', width: 'half' },
        ]),
        values: days.reduce((acc, [key]) => {
          acc[`${key}_open`] = business.config.hours[key]?.open || '';
          acc[`${key}_close`] = business.config.hours[key]?.close || '';
          return acc;
        }, {}),
        submitLabel: 'Guardar horario',
      });
      if (!values) return;

      // El esquema anterior comprobaba `hours.the` en lugar de `hours.thu`,
      // así que el jueves nunca se cargaba en pantalla.
      business.config.hours = days.reduce((acc, [key]) => {
        acc[key] = { open: values[`${key}_open`] || '', close: values[`${key}_close`] || '' };
        return acc;
      }, {});
      const stored = Store.data.businesses.find((candidate) => candidate.id === business.id);
      if (stored) stored.config.hours = business.config.hours;
      commit('Horario guardado');
    });

    S.action('config:notif', ({ key }, input) => {
      Store.business.config.notifications[key] = input.checked;
      const stored = Store.data.businesses.find((candidate) => candidate.id === Store.business.id);
      if (stored) stored.config.notifications = Store.business.config.notifications;
      Store.save();
      S.toast('Preferencia guardada', 'success', 1600);
    });

    S.action('config:export', () => {
      S.downloadFile(JSON.stringify(Store.data, null, 2), `synkraos_backup_${S.today()}.json`);
      S.toast('Copia de seguridad descargada', 'success');
    });

    S.action('config:import', () => {
      const input = S.el('input', { type: 'file', accept: '.json,application/json' });
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await S.readFileAsText(file));
          if (!parsed || typeof parsed !== 'object' || (!parsed.businesses && !parsed.synkraUsers)) {
            throw new Error('El archivo no parece una copia de SynkraOS');
          }
          const confirmed = await S.confirm({
            title: 'Restaurar copia',
            message: 'Se reemplazarán todos los datos actuales de este dispositivo.',
            confirmLabel: 'Restaurar',
            tone: 'danger',
          });
          if (!confirmed) return;

          Store.data = parsed; // el setter normaliza y migra el esquema
          Store.logAction('backup_restore', file.name);
          // Recargar corta cualquier escritura a medio camino, y aquí lo que
          // estaría a medias es la copia que se acaba de restaurar: se espera
          // a tenerla en el disco antes de irse, no un tiempo fijo a ver si
          // llega. Con 28 MB en una tablet lenta, «1,2 segundos» no llegaba.
          S.toast('Copia restaurada. Vuelve a iniciar sesión.', 'success');
          await Store.vaciarPendiente();
          Store.clearSession();
          window.location.reload();
        } catch (error) {
          S.toast(`No se pudo restaurar: ${error.message}`, 'error', 6000);
        }
      });
      input.click();
    });

    /* — Seguridad del aparato: huella, cara, PIN — */

    S.action('seguridad:anadir-huella', async () => {
      if (!(await Seguridad.biometriaDisponible())) {
        return S.toast('Este aparato no tiene lector de huella ni cámara compatible. Puedes poner un PIN de reserva.', 'warning', 7000);
      }
      const values = await S.formModal({
        title: 'Añadir huella o cara',
        size: 'sm',
        fields: [{ name: 'etiqueta', label: '¿De quién es?', type: 'text', required: true, placeholder: 'Ej. Esperanza (directora)' }],
        submitLabel: 'Registrar',
      });
      if (!values) return;
      try {
        S.toast('Acerca el dedo o mira a la cámara…', 'info', 4000);
        await Seguridad.registrarBiometria(values.etiqueta);
        S.toast('Huella o cara registrada. Esta tablet queda protegida.', 'success', 5000);
        commit('');
      } catch (error) {
        S.toast(error.message || 'No se pudo registrar.', 'error', 6000);
      }
    });

    S.action('seguridad:quitar-huella', async ({ id }) => {
      const creds = Seguridad.credenciales();
      // No dejar la tablet sin ninguna forma de abrirse por descuido.
      if (creds.length === 1 && !Seguridad.tienePin()) {
        const seguir = await S.confirm({
          title: 'Quitar la última huella',
          message: 'Es la única forma de desbloqueo de esta tablet. Si la quitas, el bloqueo se desactiva y cualquiera podrá entrar. ¿Seguro?',
          confirmLabel: 'Quitar de todas formas',
          tone: 'danger',
        });
        if (!seguir) return;
      }
      Seguridad.quitarBiometria(id);
      commit('Huella eliminada');
    });

    S.action('seguridad:pin', async () => {
      const values = await S.formModal({
        title: Seguridad.tienePin() ? 'Cambiar PIN' : 'PIN de reserva',
        size: 'sm',
        fields: [
          { name: 'pin', label: 'PIN (4 a 8 números)', type: 'password', required: true, placeholder: '••••' },
          { name: 'pin2', label: 'Repite el PIN', type: 'password', required: true, placeholder: '••••' },
        ],
        submitLabel: 'Guardar PIN',
      });
      if (!values) return;
      if (values.pin !== values.pin2) return S.toast('Los dos PIN no coinciden.', 'error');
      try {
        Seguridad.ponerPin(values.pin);
        S.toast('PIN guardado.', 'success');
        commit('');
      } catch (error) {
        S.toast(error.message, 'error', 5000);
      }
    });

    S.action('seguridad:quitar-pin', async () => {
      if (!(await S.confirm({ title: 'Quitar PIN', message: 'Se quitará el PIN de reserva.', confirmLabel: 'Quitar' }))) return;
      Seguridad.quitarPin();
      commit('PIN quitado');
    });

    /* ===================================================== MI CUENTA ===== */

    /**
     * Vuelve a pedir quién eres antes de tocar algo delicado.
     *
     * Una sesión abierta encima del mostrador es una cuenta abierta: quien
     * pase por delante podría cambiar el correo y quedarse con ella. Se pide
     * la huella o la cara si las hay —es más rápido y no se puede mirar por
     * encima del hombro— y si no, la contraseña.
     */
    async function confirmarQueEresTu(motivo) {
      const yo = Store.user;

      // Solo TUS huellas, no las del aparato. En una tablet de mostrador hay
      // varias registradas, y aceptar cualquiera convertía esto en un colador:
      // bastaba con la huella de un compañero para cambiarle el correo al
      // dueño aprovechando su sesión abierta.
      const misHuellas = Seguridad.credenciales().filter((c) => c.dueño === yo.id);
      if (misHuellas.length) {
        try {
          if (await Seguridad.abrirConBiometria(yo.id)) return true;
        } catch (_) {
          // Si falla o se cancela, queda la contraseña.
        }
      }

      // El mismo freno que la pantalla de acceso. Sin él, este cuadro era la
      // puerta de atrás: se podía probar contraseñas sin límite ni espera,
      // justo lo que allí está cuidado.
      const frenado = Store.loginBlockedMinutes(yo.email);
      if (frenado > 0) {
        S.toast(`Demasiados intentos. Prueba dentro de ${frenado} min.`, 'error', 6000);
        return false;
      }

      const valores = await S.formModal({
        title: 'Confirma que eres tú',
        subtitle: motivo,
        size: 'sm',
        submitLabel: 'Confirmar',
        fields: [{ name: 'clave', label: 'Tu contraseña', type: 'password', required: true, autofocus: true }],
      });
      if (!valores) return false;

      const vale = await Store.verifyPassword(valores.clave, yo.salt, yo.passwordHash);
      Store.recordLoginAttempt(yo.email, vale);
      if (!vale) {
        await new Promise((listo) => setTimeout(listo, 600));
        S.toast('La contraseña no es correcta.', 'error');
      }
      return vale;
    }

    /** Enseña los códigos de respaldo una sola vez, para copiarlos o imprimirlos. */
    async function enseñarRespaldos(codigos) {
      await S.formModal({
        title: 'Tus códigos de respaldo',
        subtitle: 'Guárdalos ahora. No se vuelven a enseñar.',
        size: 'md',
        submitLabel: 'Ya los he guardado',
        fields: [
          {
            name: 'aviso', type: 'html',
            html: `
              <p class="panel__text">
                Cada uno vale <b>una sola vez</b>, y sirve para entrar el día que no tengas
                el móvil a mano. Imprímelos o guárdalos donde guardas los papeles del
                negocio, no en el mismo móvil.
              </p>
              <div class="respaldos">
                ${codigos.map((c) => `<code class="respaldo">${S.esc(c)}</code>`).join('')}
              </div>`,
          },
        ],
      });
    }

    S.action('cuenta:dos-pasos', async () => {
      const usuario = Store.user;
      if (Dosfactores.estadoDe(usuario).activo) return S.toast('Ya la tienes activada.', 'info');

      // Confirmar identidad ANTES de activar, no solo al desactivar.
      //
      // Sin esto era la peor de las tres: quien pasara por delante de una
      // sesión abierta podía atar la verificación a SU móvil y cerrar el
      // cuadro de los códigos de respaldo sin apuntarlos. Como no hay
      // servidor, no hay a quién pedir que la quite: el dueño se quedaba
      // fuera de su cuenta para siempre. Desactivarla, que es menos grave,
      // sí lo pedía.
      if (!(await confirmarQueEresTu('Vas a activar la verificación en dos pasos.'))) return;

      /*
         El secreto se genera UNA vez y se conserva mientras dure el intento.

         Si al fallar el código se generase otro, el QR que el dueño acaba de
         escanear dejaría de valer: tendría que borrar la entrada del móvil y
         empezar de cero sin entender por qué. Fallar un código es normal —se
         teclea tarde, el móvil va desajustado—, así que se vuelve a preguntar
         sobre el MISMO secreto.
      */
      const secreto = Dosfactores.nuevoSecreto();
      const guia = `
        <div class="dosfactores">
          <div class="dosfactores__qr">${Dosfactores.qrSvg(secreto, usuario.email)}</div>
          <div class="dosfactores__ayuda">
            <p class="panel__text">
              Vale cualquier aplicación de autenticación: Google Authenticator,
              la de Microsoft, Authy, o la que ya lleva el iPhone.
            </p>
            <p class="panel__text panel__text--dim">Si la cámara no lee el código, escribe esta clave a mano:</p>
            <code class="dosfactores__secreto">${S.esc(Dosfactores.secretoLegible(secreto))}</code>
          </div>
        </div>`;

      // Se comprueba un código ANTES de dar por buena la configuración. Si se
      // guardara sin comprobar y el móvil hubiera leído mal el QR, la próxima
      // vez que entrase se quedaría fuera de su propia cuenta.
      let aviso = '';
      let confirmado = false;
      while (!confirmado) {
        const valores = await S.formModal({
          title: 'Verificación en dos pasos',
          subtitle: aviso || 'Escanea el código con tu aplicación de autenticación y escribe el número que te dé.',
          size: 'md',
          submitLabel: 'Comprobar y activar',
          fields: [
            { name: 'guia', type: 'html', html: guia },
            {
              name: 'codigo', label: 'Código de tu móvil', type: 'text', required: true,
              placeholder: '000000',
              validate: (valor) => (/^\d{6}$/.test(String(valor || '').replace(/\s/g, '')) ? null : 'Son seis cifras.'),
            },
          ],
        });
        if (!valores) return;

        confirmado = await Dosfactores.verificar(secreto, valores.codigo);
        if (!confirmado) {
          aviso = 'Ese código no coincide. Escribe el que salga AHORA en tu móvil; si sigue fallando, comprueba que la hora del teléfono sea la correcta.';
        }
      }

      const codigos = Dosfactores.nuevosCodigosRespaldo();
      const sal = Dosfactores.nuevaSal();
      usuario.dosFactores = {
        activo: true,
        secreto,
        sal,
        respaldos: await Dosfactores.huellasDe(codigos, sal),
        gastados: [],
        activadoEl: new Date().toISOString(),
      };
      Store.logAction('dos_pasos_activado', `${usuario.email} activó la verificación en dos pasos`);
      await Store.guardarYa();

      await enseñarRespaldos(codigos);
      commit('Verificación en dos pasos activada');
    });

    S.action('cuenta:dos-pasos-quitar', async () => {
      const ok = await S.confirm({
        title: 'Desactivar la verificación',
        message: 'Volverás a entrar solo con la contraseña. Si alguien la sabe, entrará.',
        confirmLabel: 'Desactivar',
        tone: 'danger',
      });
      if (!ok) return;
      if (!(await confirmarQueEresTu('Vas a desactivar la verificación en dos pasos.'))) return;

      delete Store.user.dosFactores;
      Store.logAction('dos_pasos_quitado', `${Store.user.email} desactivó la verificación en dos pasos`);
      await Store.guardarYa();
      commit('Verificación desactivada');
    });

    S.action('cuenta:respaldos-nuevos', async () => {
      if (!(await confirmarQueEresTu('Vas a generar códigos de respaldo nuevos.'))) return;

      // Los viejos dejan de valer en cuanto se generan otros. Si no, quien
      // tuviera una copia antigua seguiría pudiendo entrar para siempre.
      const codigos = Dosfactores.nuevosCodigosRespaldo();
      const sal = Dosfactores.nuevaSal();
      Store.user.dosFactores.sal = sal;
      Store.user.dosFactores.respaldos = await Dosfactores.huellasDe(codigos, sal);
      Store.user.dosFactores.gastados = [];
      Store.logAction('respaldos_nuevos', `${Store.user.email} generó códigos de respaldo nuevos`);
      await Store.guardarYa();

      await enseñarRespaldos(codigos);
      commit('Códigos de respaldo nuevos. Los anteriores ya no valen.');
    });

    S.action('cuenta:cambiar-correo', async () => {
      if (!(await confirmarQueEresTu('Vas a cambiar el correo con el que entras.'))) return;

      const valores = await S.formModal({
        title: 'Cambiar mi correo',
        subtitle: 'Con este correo entrarás a partir de ahora.',
        size: 'sm',
        submitLabel: 'Cambiar',
        fields: [
          {
            name: 'correo', label: 'Correo nuevo', type: 'email', required: true,
            value: Store.user.email,
            hint: 'Que sea uno al que entres de verdad: es tu forma de identificarte.',
          },
        ],
      });
      if (!valores) return;

      const nuevo = String(valores.correo).trim();
      const mismo = (u) => u.id !== Store.user.id && S.normalize(u.email) === S.normalize(nuevo);

      /*
         El choque se mira DENTRO del mismo negocio, no en toda la instalación.

         La app admite a propósito que un mismo correo esté en varios negocios
         —es lo que hace `Auth.findBusinessUsers`, y por eso pide el código de
         negocio cuando pasa—, y las altas de equipo lo comprueban así. Mirarlo
         aquí en global era más estricto que en el resto: a quien comparte
         correo con otro local se le impedía corregir el suyo.

         Las cuentas de Synkra sí son únicas en todas partes: no pertenecen a
         ningún negocio, así que no hay nada que las separe.
      */
      const yaEsta = Store.user.businessId
        ? Store.data.users.some((u) => mismo(u) && u.businessId === Store.user.businessId)
        : Store.data.synkraUsers.some(mismo);
      if (yaEsta) return S.toast('Ya hay una cuenta con ese correo.', 'error');

      const anterior = Store.user.email;
      Store.user.email = nuevo;
      Store.logAction('correo_cambiado', `${anterior} pasó a ser ${nuevo}`);
      await Store.guardarYa();
      commit('Correo cambiado');
    });

    S.action('cuenta:cambiar-clave', async () => {
      const valores = await S.formModal({
        title: 'Cambiar mi contraseña',
        size: 'sm',
        submitLabel: 'Cambiar',
        fields: [
          { name: 'actual', label: 'Contraseña actual', type: 'password', required: true, autofocus: true },
          {
            name: 'nueva', label: 'Contraseña nueva', type: 'password', required: true,
            validate: (valor) => {
              const texto = String(valor || '');
              if (texto.length < 8) return 'Al menos 8 caracteres.';
              if (!/[a-zA-Z]/.test(texto) || !/[0-9]/.test(texto)) return 'Combina letras y números.';
              return null;
            },
          },
          { name: 'repetir', label: 'Repite la nueva', type: 'password', required: true },
        ],
      });
      if (!valores) return;
      if (valores.nueva !== valores.repetir) return S.toast('Las contraseñas nuevas no coinciden.', 'error');

      const vale = await Store.verifyPassword(valores.actual, Store.user.salt, Store.user.passwordHash);
      if (!vale) return S.toast('La contraseña actual no es correcta.', 'error');

      const { salt, hash } = await Store.hashPassword(valores.nueva);
      Store.user.salt = salt;
      Store.user.passwordHash = hash;
      delete Store.user.mustSetPassword;
      if (Store.user.businessId) Store.touch('users', Store.user, Store.user.businessId);
      Store.logAction('clave_cambiada', `${Store.user.email} cambió su contraseña`);
      await Store.guardarYa();
      commit('Contraseña cambiada');
    });

    /*
       Cuándo se bloquea la tablet sola.

       Los tres ajustes se guardan al momento y repintan, para que se vea el
       efecto: marcar «al salir» hace aparecer el margen justo debajo.
    */
    S.action('seguridad:al-salir', (_datos, control) => {
      Seguridad.guardarConfig({ alSalir: Boolean(control.checked) });
      commit(control.checked ? 'Se bloqueará al salir de la aplicación' : 'Ya no se bloquea al salir');
    });

    S.action('seguridad:margen', (_datos, control) => {
      Seguridad.guardarConfig({ margenSegundos: Number(control.value) || 0 });
      Store.save();
      refresh();
    });

    S.action('seguridad:inactividad', (_datos, control) => {
      Seguridad.guardarConfig({ inactividadMin: Number(control.value) || 5 });
      Store.save();
      refresh();
    });

    /* — Calendario de fichajes — */

    S.action('fichajes:mes', ({ id }) => {
      const u = Views.ui.fichajes;
      const hoy = new Date();
      const base = new Date(u.anio ?? hoy.getFullYear(), (u.mes ?? hoy.getMonth()) + Number(id), 1);
      u.anio = base.getFullYear();
      u.mes = base.getMonth();
      refresh();
    });

    S.action('fichajes:quien', (_datos, control) => {
      Views.ui.fichajes.userId = control.value;
      refresh();
    });

    /**
     * El detalle de un día: de qué hora a qué hora, y el justificante.
     *
     * La firma es la razón de ser de todo esto. Un registro de jornada sin
     * ella es la palabra del negocio contra la del trabajador; con ella hay
     * constancia de que esa persona cerró esa jornada a esa hora.
     */
    S.action('fichajes:dia', ({ id }) => {
      const quienId = Views.ui.fichajes.userId || Store.user.id;
      const delDia = Store.bucket()
        .fichajes.filter((f) => f.userId === quienId && f.fecha === id)
        .sort((a, b) => String(a.horaEntrada).localeCompare(b.horaEntrada));
      if (!delDia.length) return;

      const total = delDia.reduce(
        (t, f) => t + (f.horaEntrada ? S.minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime()) : 0),
        0
      );

      const tramos = delDia
        .map((f) => {
          const minutos = f.horaEntrada ? S.minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime()) : 0;
          const firmas = [
            f.firmaEntrada ? `<div class="justif"><span>Firma de entrada</span>${S.signatureSvg(f.firmaEntrada, 46)}</div>` : '',
            f.firmaSalida ? `<div class="justif"><span>Firma de salida</span>${S.signatureSvg(f.firmaSalida, 46)}</div>` : '',
          ].join('');

          return `
            <div class="tramo">
              <div class="tramo__horas">
                <strong>${S.esc(f.horaEntrada)}</strong>
                <span>→</span>
                <strong>${f.horaSalida ? S.esc(f.horaSalida) : '<em>sin cerrar</em>'}</strong>
                <span class="tramo__total">${S.esc(S.formatDuration(minutos))}</span>
              </div>
              ${firmas || '<p class="field__hint">Esta jornada no tiene firma guardada.</p>'}
            </div>`;
        })
        .join('');

      S.Modal.open({
        title: S.capitalize(S.formatDateLong(id)),
        subtitle: `${S.formatDuration(total)} en total · ${delDia.length} ${delDia.length === 1 ? 'jornada' : 'jornadas'}`,
        size: 'sm',
        build: () => S.el('div', { class: 'modal__body tramos', html: tramos }),
      });
    });

    /**
     * El mes en CSV. Es lo que se le pasa a la gestoría o lo que se enseña si
     * alguien reclama: en España el registro de jornada hay que conservarlo
     * cuatro años y poder entregarlo.
     */
    S.action('fichajes:export', () => {
      const u = Views.ui.fichajes;
      const hoy = new Date();
      const anio = u.anio ?? hoy.getFullYear();
      const mes = u.mes ?? hoy.getMonth();
      const quienId = u.userId || Store.user.id;
      const quien = Store.staff().find((x) => x.id === quienId) || Store.user;

      const filas = Store.bucket()
        .fichajes.filter((f) => {
          if (f.userId !== quienId || !f.fecha) return false;
          const [a, m] = f.fecha.split('-').map(Number);
          return a === anio && m === mes + 1;
        })
        .sort((a, b) => `${a.fecha}${a.horaEntrada}`.localeCompare(`${b.fecha}${b.horaEntrada}`))
        .map((f) => [
          f.fecha,
          f.horaEntrada || '',
          f.horaSalida || '',
          S.formatDuration(f.horaEntrada ? S.minutesBetween(f.horaEntrada, f.horaSalida || S.nowTime()) : 0),
          f.firmaEntrada ? 'sí' : 'no',
          f.firmaSalida ? 'sí' : 'no',
        ]);

      if (!filas.length) return S.toast('No hay fichajes ese mes.', 'info');

      const nombreMes = new Date(anio, mes, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
      // Contenido primero y nombre después, que es como los espera
      // `downloadFile`. Estaban al revés: el archivo que se descargaba tenía
      // como CONTENIDO su propio nombre, y como NOMBRE el CSV entero con las
      // comillas y los saltos de línea convertidos en guiones bajos. O sea que
      // el registro de jornada —que es obligatorio y es el motivo de este
      // botón— no se exportaba nunca.
      //
      // La marca del principio le dice a Excel que el archivo va en UTF-8;
      // sin ella, los acentos de los nombres salen rotos.
      S.downloadFile(
        `\ufeff${S.filasCsv(
          [['Fecha', 'Entrada', 'Salida', 'Trabajado', 'Firma entrada', 'Firma salida'], ...filas],
          ','
        )}`,
        `fichajes_${quien.name}_${nombreMes}.csv`,
        'text/csv;charset=utf-8'
      );
      Store.logAction('fichajes_export', `Registro de jornada de ${quien.name} · ${nombreMes}`);
    });

    /* — Dispositivos y localización — */

    /**
     * Ficha de ESTA tablet: nombre y número de serie.
     *
     * El de serie no lo puede leer el navegador (ninguno lo da, por
     * privacidad), así que se teclea una vez al instalar mirando la pegatina
     * de detrás. Es lo que se apunta para la garantía del fabricante.
     */
    S.action('dispositivos:ficha', async () => {
      const ficha = Geo.fichaTecnica();
      const values = await S.formModal({
        title: 'Datos de esta tablet',
        subtitle: [ficha.modelo, ficha.sistema, ficha.pantalla].filter(Boolean).join(' · '),
        size: 'sm',
        fields: [
          { name: 'nombre', label: 'Nombre', type: 'text', required: true, placeholder: 'Ej. Tablet de secretaría' },
          {
            name: 'serie', label: 'Número de serie', type: 'text',
            placeholder: 'Mira la pegatina de detrás',
            hint: 'Se apunta para la garantía del fabricante',
          },
        ],
        values: { nombre: Geo.nombreDispositivo(), serie: Geo.numeroSerie() },
        submitLabel: 'Guardar',
      });
      if (!values) return;
      Geo.ponerNombre(values.nombre);
      Geo.ponerSerie(values.serie);
      Geo.registrarme();
      commit('Datos de la tablet guardados');
    });

    /** Editar el nombre o la serie de cualquier tablet desde el listado. */
    S.action('dispositivos:editar', async ({ id }) => {
      const aparato = Geo.dispositivos().find((d) => d.id === id);
      if (!aparato) return;
      const esEsta = id === Geo.idDispositivo();

      const values = await S.formModal({
        title: `Tablet · ${aparato.nombre || 'sin nombre'}`,
        subtitle: [aparato.modelo, aparato.sistema].filter(Boolean).join(' · ') || undefined,
        size: 'sm',
        fields: [
          { name: 'nombre', label: 'Nombre', type: 'text', required: true },
          { name: 'serie', label: 'Número de serie', type: 'text', hint: 'Para la garantía del fabricante' },
        ],
        values: { nombre: aparato.nombre || '', serie: aparato.serie || '' },
        submitLabel: 'Guardar',
      });
      if (!values) return;

      aparato.nombre = values.nombre;
      aparato.serie = String(values.serie || '').trim();
      Store.touch('dispositivos', aparato);
      // Si es esta misma tablet, que el cambio también quede en el aparato.
      if (esEsta) {
        Geo.ponerNombre(values.nombre);
        Geo.ponerSerie(values.serie);
      }
      commit('Tablet actualizada');
    });

    /** Abre la última posición conocida de una tablet en el mapa. */
    /*
       Las órdenes a distancia.

       Ninguna actúa aquí: se escriben en la ficha del aparato y viajan por la
       sincronización. El que obedece es el aparato al que van dirigidas, en
       cuanto le llegan — y si está apagado, cuando vuelva. Por eso el panel
       distingue entre «orden dada» y «orden cumplida».
    */
    const pedirAparato = (id) => Geo.dispositivos().find((d) => d.id === id);

    S.action('parque:bloquear', async ({ id }) => {
      const aparato = pedirAparato(id);
      if (!aparato) return;
      const ok = await S.confirm({
        title: 'Bloquear el aparato',
        message: `${aparato.nombre || 'Esta tablet'} dejará de poder usarse hasta que la desbloquees. ` +
          'No se pierde nada: los datos siguen dentro y vuelven al desbloquearla.',
        confirmLabel: 'Bloquear',
        tone: 'danger',
      });
      if (!ok) return;
      Geo.ordenar(id, 'bloquear');
      commit('Aparato bloqueado. Obedecerá en cuanto tenga línea.');
    });

    S.action('parque:desbloquear', ({ id }) => {
      Geo.ordenar(id, null);
      commit('Aparato desbloqueado');
    });

    S.action('parque:cerrar-sesion', async ({ id }) => {
      const aparato = pedirAparato(id);
      const ok = await S.confirm({
        title: 'Cerrar la sesión',
        message: `Se cerrará la sesión abierta en ${aparato?.nombre || 'esa tablet'}. ` +
          'Quien la use tendrá que volver a entrar con su contraseña.',
        confirmLabel: 'Cerrar sesión',
      });
      if (!ok) return;
      Geo.ordenar(id, 'cerrar-sesion');
      commit('Se cerrará la sesión en cuanto el aparato tenga línea.');
    });

    S.action('parque:borrar', async ({ id }) => {
      const aparato = pedirAparato(id);
      const ok = await S.confirm({
        title: 'Borrar los datos del aparato',
        message: `Se borrará TODO lo que haya en ${aparato?.nombre || 'esa tablet'}: datos, sesión y ajustes. ` +
          'Esto no se puede deshacer y es para una tablet perdida o robada. ' +
          'Lo que ya se hubiera sincronizado sigue en los demás aparatos.',
        confirmLabel: 'Borrar el aparato',
        tone: 'danger',
      });
      if (!ok) return;
      Geo.ordenar(id, 'borrar-datos');
      commit('Se borrará en cuanto el aparato tenga línea.');
    });

    S.action('parque:perdido', ({ id }) => {
      const aparato = pedirAparato(id);
      if (!aparato) return;
      Geo.marcarPerdido(id, !aparato.perdido);
      commit(aparato.perdido ? 'Marcada como recuperada' : 'Marcada como perdida: dará su posición cada minuto');
    });

    /* --------------------------------- AYUDAR A DISTANCIA --------------- */

    /*
       Las tres de abajo NO se cumplen solas: llegan al aparato, sale un cartel
       explicando qué se va a hacer, y hasta que alguien de allí no toca
       «Permitir» no pasa nada. Por eso el aviso dice «se le pedirá permiso» y
       no «hecho»: prometer lo segundo sería mentir sobre algo que el cliente
       puede rechazar.
    */
    const pedirSoporte = (id, orden, aviso) => {
      const aparato = pedirAparato(id);
      if (!aparato) return;
      Geo.ordenar(id, orden);
      commit(`${aviso} Se le pedirá permiso en ${aparato.nombre || 'la tablet'}.`);
    };

    S.action('parque:diagnostico', ({ id }) => pedirSoporte(id, 'diagnostico', 'Parte de estado pedido.'));
    S.action('parque:resincronizar', ({ id }) => pedirSoporte(id, 'resincronizar', 'Sincronización pedida.'));
    S.action('parque:vaciar-cache', ({ id }) => pedirSoporte(id, 'vaciar-cache', 'Recarga pedida.'));

    S.action('parque:ver-parte', ({ id }) => {
      const aparato = pedirAparato(id);
      const parte = aparato?.ordenResultado;
      if (!parte) return S.toast('Ese aparato todavía no ha contestado.', 'info');

      const linea = (etiqueta, valor) =>
        `<div class="cuenta__linea"><span>${esc(etiqueta)}</span><span></span><strong>${esc(String(valor))}</strong></div>`;

      const mb = (bytes) => (Number(bytes) ? `${(bytes / 1048576).toFixed(0)} MB` : '—');
      const s = parte.sincronizacion || {};

      S.Modal.open({
        title: `Parte de ${aparato.nombre || 'la tablet'}`,
        size: 'sm',
        build: () =>
          S.el('div', { class: 'modal__body' }, [
            Object.assign(document.createElement('div'), {
              className: 'cuenta__lineas',
              innerHTML: parte.error
                ? linea('No se pudo completar', parte.error)
                : [
                    linea('Hecho el', new Date(parte.hechoEl).toLocaleString('es-ES')),
                    linea('Versión', parte.version || '—'),
                    linea('Aparato', [parte.modelo, parte.sistema].filter(Boolean).join(' · ') || '—'),
                    linea('Pantalla', parte.pantalla || '—'),
                    linea('Instalada como', parte.envoltorio || '—'),
                    linea('Tiene línea', parte.enLinea ? 'sí' : 'no'),
                    linea('Sincroniza con', s.destino || '—'),
                    // Lo primero que hay que mirar cuando alguien dice que «no
                    // le aparecen» las cosas: si esto no baja, ese aparato
                    // lleva días trabajando a solas.
                    linea('Cambios sin enviar', s.pendientes ?? '—'),
                    linea('Espacio usado', mb(parte.almacen?.usado)),
                    linea('Fallos sin resolver', parte.incidenciasAbiertas ?? '—'),
                  ].join(''),
            }),
          ]),
      });
    });

    S.action('parque:incidencia-ok', ({ id }) => {
      // Se busca en TODOS los negocios: esta lista los junta, y el negocio
      // abierto ahora mismo no tiene por qué ser el de la incidencia.
      for (const negocio of Store.data.businesses) {
        const lista = Store.data.businessData[negocio.id]?.incidencias || [];
        const incidencia = lista.find((i) => i.id === id);
        if (!incidencia) continue;
        incidencia.resuelta = true;
        incidencia.resueltaEl = new Date().toISOString();
        Store.touch('incidencias', incidencia, negocio.id);
        break;
      }
      commit('Dado por arreglado');
    });

    S.action('app:actualizar', async () => {
      const r = await Actualizar.aplicar();
      if (r.motivo === 'descarga-manual') {
        S.toast('Descargando el instalador. Ábrelo cuando termine para actualizar.', 'info', 8000);
      } else if (r.motivo === 'sin-enlace') {
        S.toast('Hay una versión nueva pero no se ha publicado el archivo para este tipo de aparato.', 'warning', 8000);
      }
    });

    S.action('parque:mapa', ({ id }) => {
      for (const negocio of Store.data.businesses) {
        const aparato = (Store.data.businessData[negocio.id]?.dispositivos || []).find((d) => d && d.id === id);
        const u = aparato && aparato.ultima;
        if (u) {
          window.open(`https://www.openstreetmap.org/?mlat=${u.lat}&mlon=${u.lon}#map=17/${u.lat}/${u.lon}`, '_blank', 'noopener');
          return;
        }
      }
      S.toast('Esa tablet no ha dado ninguna posición todavía.', 'warning');
    });

    S.action('dispositivos:ubicar', async () => {
      S.toast('Pidiendo ubicación…', 'info', 3000);
      const pos = await Geo.registrarUbicacion('revision');
      if (pos) {
        S.toast('Ubicación actualizada.', 'success');
        commit('');
      } else {
        S.toast('No se pudo obtener la ubicación. Da permiso de ubicación al navegador.', 'warning', 6000);
      }
    });

    S.action('dispositivos:perdido', async ({ id, perdido }) => {
      const marcar = perdido === '1';
      if (marcar) {
        const seguir = await S.confirm({
          title: 'Marcar tablet como perdida',
          message: 'La tablet intentará dar su posición en cuanto tenga wifi. Avisa a la policía antes de ir a por ella.',
          confirmLabel: 'Marcar perdida',
          tone: 'danger',
        });
        if (!seguir) return;
      }
      Geo.marcarPerdido(id, marcar);
      commit(marcar ? 'Tablet marcada como perdida' : 'Tablet recuperada');
    });

    S.action('config:reset', async () => {
      const first = await S.confirm({
        title: 'Borrar todos los datos',
        message: 'Se eliminarán negocios, usuarios, ventas y fichajes de este dispositivo.',
        confirmLabel: 'Continuar',
        tone: 'danger',
      });
      if (!first) return;

      const second = await S.confirm({
        title: '¿Seguro del todo?',
        message: 'Esta acción es irreversible. Te recomendamos exportar antes una copia de seguridad.',
        confirmLabel: 'Sí, borrar todo',
        tone: 'danger',
      });
      if (!second) return;

      await Store.borrarTodo();
      window.location.reload();
    });
  }
})();
