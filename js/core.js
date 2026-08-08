/* ==========================================================================
   SynkraOS · core.js
   Utilidades base: DOM, formato, toasts, modales, formularios y confirmaciones.
   Se carga antes que el resto y expone todo bajo el namespace global `S`.
   ========================================================================== */

const S = (() => {
  'use strict';

  /* ---------------------------------------------------------------- DOM -- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /**
   * Crea un elemento. `attrs.class`, `attrs.dataset` y `attrs.on` reciben
   * tratamiento especial; el resto se asigna como atributo.
   */
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'on') for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
      else if (key in node && typeof node[key] === 'boolean') node[key] = Boolean(value);
      else node.setAttribute(key, value);
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  /** Escapa texto para interpolarlo con seguridad dentro de HTML. */
  function esc(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** Sustituye el contenido de un contenedor por HTML ya escapado. */
  function render(target, html) {
    const node = typeof target === 'string' ? $(target) : target;
    if (node) node.innerHTML = html;
    return node;
  }

  /* ------------------------------------------------------------ FORMATO -- */

  const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

  /** Identificador único y estable, siempre string. */
  function uid(prefix = 'id') {
    const bytes = new Uint8Array(8);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    let out = '';
    for (const byte of bytes) out += ID_ALPHABET[byte % ID_ALPHABET.length];
    return `${prefix}_${Date.now().toString(36)}${out}`;
  }

  /*
     Los formateadores se construyen una vez y se reutilizan.

     Construir un `Intl.NumberFormat` cuesta bastante más que usarlo, y estas
     funciones se llaman una vez por fila: en una lista de 360 alumnos eran
     41 ms de los 120 que tardaba en dibujarse, solo en fabricar y tirar 360
     formateadores idénticos.
  */
  const formateadores = new Map();
  function formateador(tipo, opciones) {
    const clave = `${tipo}|${JSON.stringify(opciones)}`;
    let f = formateadores.get(clave);
    if (!f) {
      f = tipo === 'fecha' ? new Intl.DateTimeFormat('es-ES', opciones) : new Intl.NumberFormat('es-ES', opciones);
      formateadores.set(clave, f);
    }
    return f;
  }

  /*
     La moneda no puede ir fija.

     Los dos primeros clientes están en Guinea Ecuatorial, que cobra en francos
     CFA de África Central. Una caja registradora que enseña «22,87 €» donde la
     cajera espera «15.000 FCFA» no se puede usar, por muy bien que calcule.

     Y no es solo cambiar el símbolo: el franco CFA **no tiene decimales**. Un
     céntimo de franco no existe, así que redondear a dos decimales inventa una
     precisión que no está en la caja. `decimales` va por moneda, no por gusto.

     El cambio con el euro es fijo por ley (1 € = 655,957 XAF), de modo que un
     presupuesto se puede dar en las dos sin riesgo de tipo de cambio. Eso es
     cosa del presupuesto; aquí dentro se trabaja en una sola moneda, la del
     negocio.
  */
  const MONEDAS = {
    EUR: { codigo: 'EUR', nombre: 'Euro', decimales: 2 },
    XAF: { codigo: 'XAF', nombre: 'Franco CFA (África Central)', decimales: 0 },
    USD: { codigo: 'USD', nombre: 'Dólar estadounidense', decimales: 2 },
    GBP: { codigo: 'GBP', nombre: 'Libra esterlina', decimales: 2 },
    MAD: { codigo: 'MAD', nombre: 'Dírham marroquí', decimales: 2 },
  };

  const MONEDA_POR_DEFECTO = 'EUR';
  let monedaActual = MONEDAS[MONEDA_POR_DEFECTO];

  /**
   * Fija la moneda del negocio. La llama `Store` al abrir un negocio.
   * Un código que no conocemos no rompe nada: se queda el anterior.
   */
  function usarMoneda(codigo) {
    const elegida = MONEDAS[String(codigo || '').toUpperCase()];
    if (elegida) monedaActual = elegida;
    return monedaActual.codigo;
  }

  const monedaDelNegocio = () => monedaActual;

  const money = (amount) =>
    formateador('numero', {
      style: 'currency',
      currency: monedaActual.codigo,
      minimumFractionDigits: monedaActual.decimales,
      maximumFractionDigits: monedaActual.decimales,
    }).format(Number(amount) || 0);

  /**
   * Redondea a la precisión real de la moneda.
   *
   * Hace falta al repartir: dividir una cuenta de 15.001 francos entre tres no
   * puede dar 5.000,33 francos, porque esa moneda no llega ahí. Sin esto, las
   * divisiones de cuenta cuadran en pantalla y no cuadran en el cajón.
   */
  const redondearMoneda = (amount) => {
    const factor = 10 ** monedaActual.decimales;
    return Math.round((Number(amount) || 0) * factor) / factor;
  };

  /**
   * Redondea hacia arriba a la precisión de la moneda.
   *
   * Al repartir una cuenta hay que subir, no bajar: 30 € entre 7 son 4,285…, y
   * cobrando 4,28 a cada uno la mesa nunca termina de pagarse. Se cobra 4,29 y
   * el último paga lo que quede, que es menos.
   */
  const techoMoneda = (amount) => {
    const factor = 10 ** monedaActual.decimales;
    return Math.ceil((Number(amount) || 0) * factor) / factor;
  };

  const number = (value, digits = 0) =>
    formateador('numero', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value) || 0);

  /** Fecha de hoy en formato ISO corto (YYYY-MM-DD), en hora local. */
  function today() {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 10);
  }

  /** Hora actual en formato HH:MM (24h). */
  function nowTime() {
    return new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  /** Convierte "YYYY-MM-DD" en Date local sin desplazamiento de zona horaria. */
  function parseDate(iso) {
    if (!iso) return null;
    const [y, m, d] = String(iso).split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  const FECHA_CORTA = { day: 'numeric', month: 'short' };

  function formatDate(iso, opts = FECHA_CORTA) {
    const date = parseDate(iso);
    return date ? formateador('fecha', opts).format(date) : '—';
  }

  function formatDateLong(iso) {
    return formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  /** Diferencia en minutos entre dos horas "HH:MM". Soporta cruce de medianoche. */
  function minutesBetween(from, to) {
    const toMinutes = (hhmm) => {
      const [h, m] = String(hhmm || '').split(':').map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
    };
    const start = toMinutes(from);
    const end = toMinutes(to);
    if (start === null || end === null) return 0;
    return end >= start ? end - start : end + 24 * 60 - start;
  }

  /** Formatea una cantidad de minutos como "7h 30m". */
  function formatDuration(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes));
    const hours = Math.floor(mins / 60);
    return hours ? `${hours}h ${mins % 60}m` : `${mins}m`;
  }

  /** Capitaliza la primera letra. */
  const capitalize = (text) => (text ? String(text).charAt(0).toUpperCase() + String(text).slice(1) : '');

  /** Elimina acentos y pasa a minúsculas, para búsquedas tolerantes. */
  const normalize = (text) =>
    String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  /**
   * Ordena textos sin dar por hecho que lo son.
   *
   * `a.nombre.localeCompare(...)` revienta la pantalla entera si `nombre` no
   * es una cadena, y eso pasa de verdad: un registro incompleto de una versión
   * anterior, o algo raro llegado por la sincronización. Una lista que no se
   * puede ordenar no debería ser una lista que no se puede ver.
   *
   * Y va en español a propósito: sin decirlo, la ñ y los acentos se ordenan
   * como al navegador le parezca, que no es como los ordena un colegio.
   */
  const compararTexto = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'es', { sensitivity: 'base' });

  /*
     SHA-256 síncrono.

     El registro de acciones se encadena con hash para que tocar el dinero
     deje rastro, y logAction se llama en todas partes de forma síncrona; el
     SHA-256 del navegador (`crypto.subtle`) es asíncrono y obligaría a volver
     asíncrono medio programa. Esta es la implementación estándar del
     algoritmo, la misma que describe el FIPS 180-4: entra un texto, sale su
     huella de 64 caracteres. No hay nada que ajustar aquí.
  */
  const sha256Hex = (() => {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));

    return function sha256(mensaje) {
      const bytes = new TextEncoder().encode(String(mensaje));
      const bitLen = bytes.length * 8;
      // Relleno: 0x80, ceros, y la longitud en 64 bits al final.
      const conRelleno = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
      conRelleno.set(bytes);
      conRelleno[bytes.length] = 0x80;
      const dv = new DataView(conRelleno.buffer);
      dv.setUint32(conRelleno.length - 4, bitLen >>> 0, false);
      dv.setUint32(conRelleno.length - 8, Math.floor(bitLen / 0x100000000), false);

      let [h0, h1, h2, h3, h4, h5, h6, h7] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
      ];
      const w = new Uint32Array(64);
      for (let bloque = 0; bloque < conRelleno.length; bloque += 64) {
        for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(bloque + i * 4, false);
        for (let i = 16; i < 64; i += 1) {
          const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
          const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
          w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        let [a, b, c, d, e, f, g, h] = [h0, h1, h2, h3, h4, h5, h6, h7];
        for (let i = 0; i < 64; i += 1) {
          const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
          const ch = (e & f) ^ (~e & g);
          const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
          const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
          const maj = (a & b) ^ (a & c) ^ (b & c);
          const t2 = (S0 + maj) | 0;
          h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
        h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
      }
      return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
    };
  })();

  function debounce(fn, wait = 200) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  /* ---------------------------------------------------------- ALMACÉN --- */

  /**
   * Acceso a `localStorage` que nunca lanza una excepción.
   *
   * Hay entornos donde el almacenamiento no solo está vacío, sino **prohibido**:
   * navegación privada estricta, cookies bloqueadas o un iframe con origen
   * opaco. Ahí, `localStorage` lanza SecurityError incluso al leer, y un solo
   * acceso sin proteger tumbaba el arranque entero dejando la pantalla de
   * carga para siempre.
   *
   * Cuando no está disponible se usa una copia en memoria: la aplicación
   * funciona igual durante la sesión, pero se avisa de que no se guardará.
   */
  const storage = (() => {
    let disponible = null;
    const memoria = new Map();

    function comprobar() {
      if (disponible !== null) return disponible;
      try {
        const clave = '__synkra_test__';
        window.localStorage.setItem(clave, '1');
        window.localStorage.removeItem(clave);
        disponible = true;
      } catch (_) {
        disponible = false;
      }
      return disponible;
    }

    return {
      get available() { return comprobar(); },

      get(clave) {
        if (!comprobar()) return memoria.has(clave) ? memoria.get(clave) : null;
        try {
          return window.localStorage.getItem(clave);
        } catch (_) {
          return null;
        }
      },

      /** Devuelve `false` si no se pudo guardar, para poder avisar. */
      set(clave, valor) {
        if (!comprobar()) {
          memoria.set(clave, String(valor));
          return false;
        }
        try {
          window.localStorage.setItem(clave, valor);
          return true;
        } catch (error) {
          memoria.set(clave, String(valor));
          throw error; // cuota llena: quien llama decide qué decir
        }
      },

      remove(clave) {
        memoria.delete(clave);
        if (!comprobar()) return;
        try {
          window.localStorage.removeItem(clave);
        } catch (_) {
          /* nada que hacer */
        }
      },

      /** Lee y convierte de JSON, con valor por defecto si algo falla. */
      json(clave, porDefecto = null) {
        try {
          const bruto = this.get(clave);
          return bruto ? JSON.parse(bruto) : porDefecto;
        } catch (_) {
          return porDefecto;
        }
      },
    };
  })();

  /* ------------------------------------------------------- ALMACÉN GRANDE -- */

  /**
   * Almacén para los datos del negocio, en IndexedDB.
   *
   * `localStorage` da unos 5 MB y no hay manera de pedir más: es un tope del
   * navegador, no del aparato. En una tablet de 64 GB sobra sitio, así que lo
   * gordo (alumnos, asistencia, notas, recibos, adjuntos) vive aquí, donde el
   * navegador reparte según el disco libre y se cuenta en gigas. En
   * `localStorage` se quedan solo las cosas pequeñas: la sesión, las
   * preferencias y la configuración del servidor.
   *
   * Por fuera parece síncrono aunque no lo sea. `programar` no se espera:
   * empieza a escribir y, si llega otro guardado mientras esa escritura está
   * en marcha, se queda solo con el último. Pasar lista guarda el almacén
   * entero una vez por alumno y solo la última cuenta.
   *
   * Cuando IndexedDB no está (un `.html` abierto con doble clic en Chrome, o
   * navegación privada de Firefox) `disponible` se queda en false y quien
   * llama vuelve a `localStorage` con sus 5 MB. Por eso la app tiene que
   * seguir sabiendo funcionar con el tope pequeño.
   */
  const almacen = (() => {
    const BASE = 'synkraos';
    const TIENDA = 'datos';

    let conexion = null; // Promise<IDBDatabase|null>
    let listo = null; // true / false una vez comprobado
    const pendiente = new Map();
    let escribiendo = null;

    function abrir() {
      if (conexion) return conexion;
      conexion = new Promise((resolver) => {
        let peticion;
        try {
          if (!window.indexedDB) return resolver(null);
          peticion = window.indexedDB.open(BASE, 1);
        } catch (_) {
          // Firefox en privado lanza aquí mismo.
          return resolver(null);
        }
        // Si la base no responde (otra pestaña bloqueándola, o el navegador
        // pidiendo permiso), no se espera para siempre: se sigue con
        // localStorage y la app arranca.
        const plazo = setTimeout(() => resolver(null), 3000);
        const acabar = (valor) => {
          clearTimeout(plazo);
          resolver(valor);
        };
        peticion.onupgradeneeded = () => {
          const db = peticion.result;
          if (!db.objectStoreNames.contains(TIENDA)) db.createObjectStore(TIENDA);
        };
        peticion.onsuccess = () => acabar(peticion.result);
        peticion.onerror = () => acabar(null);
        peticion.onblocked = () => acabar(null);
      }).then((db) => {
        listo = !!db;
        return db;
      });
      return conexion;
    }

    function operar(modo, trabajo) {
      return abrir().then(
        (db) =>
          new Promise((resolver, rechazar) => {
            if (!db) return resolver(undefined);
            let tx;
            try {
              tx = db.transaction(TIENDA, modo);
            } catch (error) {
              return rechazar(error);
            }
            const peticion = trabajo(tx.objectStore(TIENDA));
            tx.onabort = () => rechazar(tx.error || new Error('transacción abortada'));
            tx.oncomplete = () => resolver(peticion ? peticion.result : undefined);
            if (peticion) peticion.onerror = () => rechazar(peticion.error);
          })
      );
    }

    /** Vacía la cola. Solo hay una en marcha; los repetidos se juntan. */
    async function vaciar(alFallar) {
      while (pendiente.size) {
        const [clave, valor] = pendiente.entries().next().value;
        pendiente.delete(clave);
        try {
          await operar('readwrite', (tienda) => tienda.put(valor, clave));
        } catch (error) {
          if (alFallar) alFallar(error);
          else console.error('[SynkraOS] No se pudo guardar:', error);
        }
      }
      escribiendo = null;
    }

    return {
      /** Si IndexedDB sirve en este navegador. Hay que `comprobar()` antes. */
      get disponible() {
        return listo === true;
      },

      /** Abre la base para saber si se puede usar. Devuelve true/false. */
      async comprobar() {
        await abrir();
        return listo === true;
      },

      async leer(clave) {
        try {
          const valor = await operar('readonly', (tienda) => tienda.get(clave));
          return valor === undefined ? null : valor;
        } catch (_) {
          return null;
        }
      },

      /** Escribe y espera. Devuelve true si quedó guardado. */
      async escribir(clave, valor) {
        try {
          await operar('readwrite', (tienda) => tienda.put(valor, clave));
          return listo === true;
        } catch (_) {
          return false;
        }
      },

      async borrar(clave) {
        try {
          await operar('readwrite', (tienda) => tienda.delete(clave));
        } catch (_) {
          /* si no se pudo borrar, tampoco pasa nada */
        }
      },

      /** Encola una escritura sin esperarla. */
      programar(clave, valor, alFallar) {
        pendiente.set(clave, valor);
        if (!escribiendo) escribiendo = vaciar(alFallar);
        return escribiendo;
      },

      /** Espera a que no quede nada por escribir. */
      async vaciado() {
        while (escribiendo) await escribiendo;
      },
    };
  })();

  /**
   * Cuánto sitio da de verdad este aparato, y si el navegador se ha
   * comprometido a no borrarlo.
   *
   * Sin `persist()` el navegador puede tirar los datos cuando el disco vaya
   * justo, y en la tablet de un colegio eso es el curso entero. Se pide una
   * sola vez; en una aplicación instalada se concede sin preguntar.
   */
  async function pedirEspacioPermanente() {
    if (!navigator.storage || !navigator.storage.persist) return null;
    try {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (_) {
      return null;
    }
  }

  async function medirEspacio() {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    try {
      const { quota, usage } = await navigator.storage.estimate();
      if (!quota) return null;
      return { cuota: quota, usado: usage || 0 };
    } catch (_) {
      return null;
    }
  }

  /* ------------------------------------------------------------- TOASTS -- */

  const TOAST_ICONS = { success: '✅', error: '⛔', warning: '⚠️', info: '💡' };

  function toast(message, type = 'info', duration = 3200) {
    const stack = $('#toast-stack') || document.body.appendChild(el('div', { id: 'toast-stack', class: 'toast-stack' }));
    const node = el('div', { class: `toast toast--${type}`, role: 'status' }, [
      el('span', { class: 'toast__icon', text: TOAST_ICONS[type] || TOAST_ICONS.info }),
      el('span', { class: 'toast__message', text: message }),
      el('button', {
        class: 'toast__close',
        type: 'button',
        'aria-label': 'Cerrar aviso',
        text: '✕',
        on: { click: () => dismiss() },
      }),
    ]);

    let timer;
    function dismiss() {
      clearTimeout(timer);
      node.classList.add('is-leaving');
      node.addEventListener('animationend', () => node.remove(), { once: true });
      setTimeout(() => node.remove(), 400);
    }

    stack.append(node);
    requestAnimationFrame(() => node.classList.add('is-visible'));
    timer = setTimeout(dismiss, duration);
    return dismiss;
  }

  /* ------------------------------------------------------------- MODALES -- */

  const Modal = (() => {
    let host = null;
    let closer = null;
    let lastFocused = null;

    function ensureHost() {
      if (!host) {
        host = $('#modal-host') || document.body.appendChild(el('div', { id: 'modal-host' }));
      }
      return host;
    }

    function close(result) {
      if (!closer) return;
      const finish = closer;
      closer = null;
      finish(result);
    }

    function onKeydown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(null);
      }
    }

    /** Atrapa el foco dentro del diálogo mientras esté abierto. */
    function trapFocus(dialog, event) {
      if (event.key !== 'Tab') return;
      const focusables = $$(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        dialog
      ).filter((node) => node.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    /**
     * Abre un diálogo genérico. `build(api)` debe devolver el nodo del cuerpo.
     * Resuelve con el valor pasado a `api.close(valor)` o `null` si se cancela.
     */
    function open({ title, subtitle, size = 'md', build, dismissible = true }) {
      close(null);
      lastFocused = document.activeElement;

      return new Promise((resolve) => {
        const root = ensureHost();
        const overlay = el('div', { class: 'modal-overlay' });
        const dialog = el('div', {
          class: `modal modal--${size}`,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title || 'Diálogo',
        });

        const api = { close: (value) => close(value) };

        const header = el('header', { class: 'modal__header' }, [
          el('div', { class: 'modal__titles' }, [
            el('h3', { class: 'modal__title', text: title || '' }),
            subtitle ? el('p', { class: 'modal__subtitle', text: subtitle }) : null,
          ]),
          dismissible
            ? el('button', {
                class: 'modal__close',
                type: 'button',
                'aria-label': 'Cerrar',
                text: '✕',
                on: { click: () => close(null) },
              })
            : null,
        ]);

        dialog.append(header, build(api));
        overlay.append(dialog);
        root.append(overlay);
        document.body.classList.add('has-modal');

        const keyHandler = (event) => {
          if (dismissible) onKeydown(event);
          trapFocus(dialog, event);
        };
        document.addEventListener('keydown', keyHandler);
        if (dismissible) {
          overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close(null);
          });
        }

        requestAnimationFrame(() => {
          overlay.classList.add('is-open');
          const target = $('[autofocus]', dialog) || $('input, select, textarea, button', dialog);
          if (target) target.focus();
        });

        closer = (value) => {
          document.removeEventListener('keydown', keyHandler);
          overlay.classList.remove('is-open');
          document.body.classList.remove('has-modal');
          setTimeout(() => overlay.remove(), 200);
          if (lastFocused && lastFocused.focus) lastFocused.focus();
          resolve(value);
        };
      });
    }

    return { open, close };
  })();

  /** Diálogo de confirmación. Devuelve `true` si el usuario acepta. */
  function confirmDialog({
    title = '¿Confirmar acción?',
    message = '',
    confirmLabel = 'Confirmar',
    cancelLabel = 'Cancelar',
    tone = 'default',
  }) {
    return Modal.open({
      title,
      size: 'sm',
      build: (api) =>
        el('div', { class: 'modal__body modal__body--confirm' }, [
          message ? el('p', { class: 'modal__message', text: message }) : null,
          el('div', { class: 'modal__actions' }, [
            el('button', {
              class: 'btn btn--ghost',
              type: 'button',
              text: cancelLabel,
              on: { click: () => api.close(false) },
            }),
            el('button', {
              class: `btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`,
              type: 'button',
              text: confirmLabel,
              autofocus: true,
              on: { click: () => api.close(true) },
            }),
          ]),
        ]),
    }).then((value) => value === true);
  }

  /* --------------------------------------------------------- FORMULARIOS -- */

  /**
   * Construye el control de un campo a partir de su descriptor.
   * Tipos: text, email, tel, password, number, date, time, textarea,
   *        select, checkbox, file, static, html.
   */
  function buildControl(field, value) {
    const common = {
      id: `f_${field.name}`,
      name: field.name,
      class: 'field__control',
      required: field.required,
      placeholder: field.placeholder,
      autocomplete: field.autocomplete || 'off',
    };

    // Prioridad: el valor recibido en `values` gana al `value` por defecto del
    // descriptor del campo. Antes solo las casillas miraban `field.value`, así
    // que preseleccionar una opción de un desplegable no tenía ningún efecto.
    const initial = value ?? field.value;

    if (field.type === 'textarea') {
      const node = el('textarea', { ...common, rows: field.rows || 3 });
      node.value = initial ?? '';
      return node;
    }

    if (field.type === 'select') {
      const node = el('select', common);
      for (const option of field.options || []) {
        const { value: optValue, label } = typeof option === 'string' ? { value: option, label: option } : option;
        node.append(el('option', { value: optValue, text: label }));
      }
      const fallback = field.options?.[0]?.value ?? field.options?.[0] ?? '';
      node.value = initial ?? fallback;
      // Un valor que no corresponde a ninguna opción deja el select vacío.
      if (node.selectedIndex === -1) node.value = fallback;
      return node;
    }

    if (field.type === 'checkbox') {
      const node = el('input', { ...common, type: 'checkbox', class: 'field__checkbox' });
      node.checked = Boolean(initial);
      return node;
    }

    /**
     * Selección múltiple en botones, no en catorce casillas.
     *
     * Nació para los alérgenos: la lista legal son catorce, y catorce casillas
     * apiladas convierten «dar de alta un plato» en un trámite que nadie hace.
     * En botones se marcan los dos o tres de siempre de un vistazo.
     *
     * El valor es un array de strings. El estado vive en el propio nodo porque
     * `readControl` solo recibe el control, no el formulario.
     */
    if (field.type === 'chips') {
      // `tabindex` para que `showErrors` pueda enfocarlo: un div no lo es.
      const node = el('div', { ...common, class: 'chips', role: 'group', tabindex: '-1' });
      const seleccion = new Set(Array.isArray(initial) ? initial : []);

      for (const option of field.options || []) {
        const { value: valor, label } = typeof option === 'string' ? { value: option, label: option } : option;
        // `chips__opcion` y no `chip`: esa clase ya la usan los filtros de
        // media aplicación, y compartirla hacía que los estilos de uno
        // repintaran los del otro.
        const chip = el('button', {
          type: 'button',
          class: 'chips__opcion',
          text: label,
          'aria-pressed': seleccion.has(valor) ? 'true' : 'false',
        });
        chip.addEventListener('click', () => {
          if (seleccion.has(valor)) seleccion.delete(valor);
          else seleccion.add(valor);
          chip.setAttribute('aria-pressed', seleccion.has(valor) ? 'true' : 'false');
          // Para que el borrador se entere: no emite `change` por su cuenta.
          node.dispatchEvent(new Event('change', { bubbles: true }));
        });
        node.append(chip);
      }

      node.seleccionChips = seleccion;
      return node;
    }

    const node = el('input', {
      ...common,
      type: field.type || 'text',
      min: field.min,
      max: field.max,
      step: field.step,
      accept: field.accept,
      minlength: field.minlength,
      inputmode: field.inputmode,
    });
    node.value = initial ?? '';
    return node;
  }

  function readControl(control, field) {
    if (field.type === 'checkbox') return control.checked;
    if (field.type === 'chips') return [...(control.seleccionChips || [])];
    if (field.type === 'number') {
      if (control.value === '') return null;
      const parsed = Number(control.value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (field.type === 'file') return control.files?.[0] || null;
    return typeof control.value === 'string' ? control.value.trim() : control.value;
  }

  /**
   * Modal con formulario declarativo.
   *
   * fields: [{ name, label, type, required, placeholder, hint, options,
   *            min, max, step, width: 'full'|'half', validate(value, all) }]
   *
   * Resuelve con un objeto de valores, o `null` si se cancela.
   */
  /* ------------------------------------------------------------ BORRADORES */

  const BORRADOR_PREFIX = 'synkraos_borrador_';
  const BORRADOR_HORAS = 24;

  /**
   * Huella del formulario: su título y con qué datos se abrió. Así el
   * borrador de "Nuevo alumno" no se cuela en "Editar alumno", ni el de un
   * alumno en la ficha de otro.
   */
  function claveBorrador(title, values) {
    const base = `${title}|${JSON.stringify(values)}`;
    let h = 0;
    for (let i = 0; i < base.length; i += 1) {
      h = (h << 5) - h + base.charCodeAt(i);
      h |= 0;
    }
    return `${BORRADOR_PREFIX}${(h >>> 0).toString(36)}`;
  }

  function leerBorrador(clave) {
    try {
      const crudo = storage.get(clave);
      if (!crudo) return null;
      const { at, valores } = JSON.parse(crudo);
      if (!at || Date.now() - at > BORRADOR_HORAS * 3600_000) {
        storage.remove(clave);
        return null;
      }
      return valores;
    } catch (_) {
      return null;
    }
  }

  function guardarBorrador(clave, valores) {
    try {
      storage.set(clave, JSON.stringify({ at: Date.now(), valores }));
    } catch (_) {
      /* si no cabe el borrador, no se puede hacer más: lo importante ya está guardado */
    }
  }

  /**
   * Formulario en ventana.
   *
   * Lo que se va escribiendo se guarda en el aparato mientras se escribe. Si
   * la tablet se queda sin batería, la aplicación se cierra sola o alguien le
   * da a atrás sin querer, al volver a abrir el mismo formulario está todo
   * como se dejó. Se borra al guardar o al cancelar, y caduca en un día.
   */
  function formModal({ title, subtitle, fields, values = {}, submitLabel = 'Guardar', size = 'md', onValidate, borrador = true, dismissable = true }) {
    const clave = borrador ? claveBorrador(title, values) : null;
    const guardado = clave ? leerBorrador(clave) : null;
    const inicio = guardado ? { ...values, ...guardado } : values;

    return Modal.open({
      title,
      subtitle,
      size,
      // El asistente de primera vez no se puede cerrar sin rellenarlo: sin
      // negocio no hay nada detrás.
      dismissible: dismissable,
      build: (api) => {
        const form = el('form', { class: 'modal__body form', novalidate: 'novalidate' });
        const controls = new Map();

        // Al cerrar hay que dejar de anotar además de borrar: cerrar el
        // formulario dispara un último `change` en el campo que tenía el
        // cursor, y ese apunte llegaba después del borrado y resucitaba el
        // borrador de algo ya guardado.
        let pendienteBorrador = null;
        let anotando = Boolean(clave);
        const olvidarBorrador = () => {
          anotando = false;
          clearTimeout(pendienteBorrador);
          if (clave) storage.remove(clave);
        };

        for (const field of fields) {
          if (field.type === 'static') {
            form.append(el('p', { class: 'field__static', text: field.label }));
            continue;
          }

          /*
             Un bloque de marcado dentro del formulario, sin control asociado.

             Hace falta cuando el cuadro tiene que ENSEÑAR algo además de
             pedirlo: el QR de la verificación en dos pasos, la lista de
             códigos de respaldo. Con `static` no vale, porque eso es texto
             plano y aquí hay dibujo.

             El marcado lo pone quien llama, nunca el usuario: es plantilla
             del propio código, no un dato que venga de fuera. Lo que se
             intercale dentro tiene que venir ya escapado por quien lo monta.
          */
          if (field.type === 'html') {
            const bloque = el('div', { class: 'field__bloque' });
            bloque.innerHTML = field.html || '';
            form.append(bloque);
            continue;
          }

          const control = buildControl(field, inicio[field.name]);
          controls.set(field.name, control);

          const errorNode = el('p', { class: 'field__error', id: `e_${field.name}` });
          const label = el('label', { class: 'field__label', for: `f_${field.name}` }, [
            field.label,
            field.required ? el('span', { class: 'field__required', text: '*', 'aria-hidden': 'true' }) : null,
          ]);

          const wrapper = el('div', { class: `field field--${field.width || 'full'}` });
          if (field.type === 'checkbox') {
            wrapper.classList.add('field--inline');
            wrapper.append(el('label', { class: 'field__toggle', for: `f_${field.name}` }, [control, el('span', { text: field.label })]));
          } else {
            wrapper.append(label, control);
          }
          if (field.hint) wrapper.append(el('p', { class: 'field__hint', text: field.hint }));
          wrapper.append(errorNode);
          form.append(wrapper);
        }

        const actions = el('div', { class: 'modal__actions' }, [
          el('button', {
            class: 'btn btn--ghost',
            type: 'button',
            text: 'Cancelar',
            on: {
              click: () => {
                olvidarBorrador();
                api.close(null);
              },
            },
          }),
          el('button', { class: 'btn btn--primary', type: 'submit', text: submitLabel }),
        ]);
        form.append(actions);

        function collect() {
          const result = {};
          for (const field of fields) {
            if (field.type === 'static' || field.type === 'html') continue;
            result[field.name] = readControl(controls.get(field.name), field);
          }
          return result;
        }

        function showErrors(errors) {
          for (const field of fields) {
            if (field.type === 'static' || field.type === 'html') continue;
            const wrapper = controls.get(field.name).closest('.field');
            const errorNode = $(`#e_${field.name}`, form);
            const message = errors[field.name];
            wrapper.classList.toggle('has-error', Boolean(message));
            errorNode.textContent = message || '';
          }
          const firstInvalid = fields.find((f) => errors[f.name]);
          if (firstInvalid) controls.get(firstInvalid.name).focus();
        }

        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const data = collect();
          const errors = {};

          for (const field of fields) {
            if (field.type === 'static' || field.type === 'html') continue;
            const value = data[field.name];
            const isEmpty = value === '' || value === null || value === undefined;

            if (field.required && field.type !== 'checkbox' && isEmpty) {
              errors[field.name] = 'Este campo es obligatorio';
              continue;
            }
            if (isEmpty) continue;
            if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
              errors[field.name] = 'Introduce un email válido';
              continue;
            }
            if (field.type === 'number') {
              if (field.min !== undefined && value < field.min) errors[field.name] = `Mínimo ${field.min}`;
              if (field.max !== undefined && value > field.max) errors[field.name] = `Máximo ${field.max}`;
              if (errors[field.name]) continue;
            }
            if (field.minlength && String(value).length < field.minlength) {
              errors[field.name] = `Mínimo ${field.minlength} caracteres`;
              continue;
            }
            if (typeof field.validate === 'function') {
              const message = field.validate(value, data);
              if (message) errors[field.name] = message;
            }
          }

          if (!Object.keys(errors).length && typeof onValidate === 'function') {
            Object.assign(errors, (await onValidate(data)) || {});
          }

          if (Object.keys(errors).length) {
            showErrors(errors);
            return;
          }
          showErrors({});
          olvidarBorrador();
          api.close(data);
        });

        // Se anota lo escrito con un respiro entre pulsaciones: guardar en
        // cada tecla haría trabajar al aparato sin necesidad.
        if (clave) {
          // Las contraseñas nunca van al borrador: se quedarían escritas en
          // claro en el aparato hasta que caducase.
          const secretos = new Set(fields.filter((f) => f.type === 'password').map((f) => f.name));
          const anotar = () => {
            if (!anotando) return;
            clearTimeout(pendienteBorrador);
            pendienteBorrador = setTimeout(() => {
              if (!anotando) return;
              const valores = collect();
              for (const nombre of secretos) delete valores[nombre];
              guardarBorrador(clave, valores);
            }, 400);
          };
          form.addEventListener('input', anotar);
          form.addEventListener('change', anotar);
        }

        if (guardado) {
          toast('Recuperado lo que estabas escribiendo.', 'info', 4000);
        }

        return form;
      },
    });
  }

  /* --------------------------------------------------------------- AVISO */

  /**
   * Pitido de aviso sintetizado. Se genera con Web Audio en lugar de cargar
   * un archivo: así funciona sin conexión y no añade peso.
   *
   * Los navegadores bloquean el audio hasta que el usuario interactúa con la
   * página, así que el primer intento puede quedar en silencio.
   */
  let audioCtx = null;
  function beep({ times = 1, frequency = 880, duration = 0.16, gap = 0.22 } = {}) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      for (let i = 0; i < times; i += 1) {
        const start = audioCtx.currentTime + i * gap;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        // Rampa suave: un corte brusco produce un chasquido desagradable.
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.22, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      }
    } catch (_) {
      /* el aviso sonoro nunca debe romper la app */
    }
  }

  /* ----------------------------------------------------- FIRMA MANUSCRITA */

  /**
   * Convierte una firma guardada en un SVG listo para mostrar.
   * Devuelve cadena vacía si la firma no es válida.
   */
  function signatureSvg(signature, height = 34) {
    if (!signature || !Array.isArray(signature.strokes)) return '';

    /*
       Todo lo que sale de aquí se fuerza a número antes de entrar en el SVG,
       y esto no es celo de más: el resultado se pinta con `innerHTML`, y una
       firma no siempre la ha dibujado quien la mira. Puede llegar de otra
       tablet por la sincronización, que comprueba el sobre del cambio pero
       no los campos de dentro.

       Con los valores puestos tal cual, un `w` que fuera texto podía cerrar
       el atributo y colar sus propias etiquetas en la pantalla de otro. Un
       número no puede: si no lo es, sale el valor por defecto.
    */
    const num = (valor, porDefecto) => (Number.isFinite(Number(valor)) ? Number(valor) : porDefecto);
    const w = num(signature.w, 600);
    const h = num(signature.h, 260);

    const d = signature.strokes
      .filter((stroke) => Array.isArray(stroke) && stroke.length)
      .map((stroke) => `M${stroke.map(([x, y]) => `${num(x, 0)} ${num(y, 0)}`).join('L')}`)
      .join('');
    return `<svg class="sig-thumb" viewBox="0 0 ${w} ${h}" height="${num(height, 34)}" role="img" aria-label="Firma"
      xmlns="http://www.w3.org/2000/svg"><path d="${d}" fill="none" stroke="currentColor"
      stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  /**
   * Pide una firma dibujada a mano. Funciona con dedo, ratón y lápiz.
   *
   * Devuelve los trazos como vector (`{ w, h, strokes }`), no un PNG: una
   * firma en PNG ocupa unos 18 KB y con dos marcajes diarios llenaría el
   * localStorage en meses. En vector son unos cientos de bytes y además se
   * puede mostrar a cualquier tamaño sin pixelarse.
   */
  function signatureModal({ title = 'Firma', subtitle = '' } = {}) {
    return Modal.open({
      title,
      subtitle,
      size: 'sm',
      dismissible: false,
      build: (api) => {
        const canvas = el('canvas', { class: 'signature__canvas', width: 600, height: 260 });
        const hint = el('p', { class: 'signature__hint', text: 'Firma dentro del recuadro con el dedo o el ratón' });
        const ctx = canvas.getContext('2d');

        // El lienzo se dibuja a 600×260 pero se muestra escalado: hay que
        // convertir las coordenadas del puntero al espacio del lienzo.
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#111';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const strokes = [];
        let current = null;
        let last = null;

        const pointOf = (event) => {
          const rect = canvas.getBoundingClientRect();
          return [
            Math.round(((event.clientX - rect.left) / rect.width) * canvas.width),
            Math.round(((event.clientY - rect.top) / rect.height) * canvas.height),
          ];
        };

        const start = (event) => {
          event.preventDefault();
          current = [];
          last = pointOf(event);
          current.push(last);
          strokes.push(current);
          canvas.setPointerCapture(event.pointerId);
        };

        const move = (event) => {
          if (!current) return;
          event.preventDefault();
          const point = pointOf(event);
          // Se descartan los puntos casi pegados: recorta el tamaño del trazo
          // a la mitad sin que se note en el dibujo.
          if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 3) return;

          ctx.beginPath();
          ctx.moveTo(last[0], last[1]);
          ctx.lineTo(point[0], point[1]);
          ctx.stroke();

          current.push(point);
          last = point;
          hint.textContent = 'Firma dentro del recuadro con el dedo o el ratón';
          hint.classList.remove('is-error');
        };

        const end = () => {
          current = null;
          last = null;
        };

        canvas.addEventListener('pointerdown', start);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('pointerleave', end);

        const hasInk = () => strokes.some((stroke) => stroke.length > 1);

        const clear = () => {
          strokes.length = 0;
          current = null;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.strokeStyle = '#111';
        };

        const body = el('div', { class: 'modal__body signature' }, [
          canvas,
          hint,
          el('div', { class: 'modal__actions' }, [
            el('button', { class: 'btn btn--ghost', type: 'button', text: 'Borrar', on: { click: clear } }),
            el('button', { class: 'btn btn--ghost', type: 'button', text: 'Cancelar', on: { click: () => api.close(null) } }),
            el('button', {
              class: 'btn btn--primary', type: 'button', text: 'Firmar',
              on: {
                click: () => {
                  if (!hasInk()) {
                    hint.textContent = 'Dibuja tu firma antes de continuar';
                    hint.classList.add('is-error');
                    return;
                  }
                  api.close({ w: canvas.width, h: canvas.height, strokes });
                },
              },
            }),
          ]),
        ]);
        return body;
      },
    });
  }

  /* --------------------------------------------------------- DELEGACIÓN -- */

  const actions = new Map();

  /** Registra un manejador para `data-action="nombre"`. */
  function action(name, handler) {
    actions.set(name, handler);
  }

  /**
   * Un único listener global resuelve todos los clics con `data-action`.
   * Evita `onclick` inline: los IDs viajan en `data-id`, nunca interpolados
   * dentro de una cadena de código.
   */
  function bindDelegation() {
    // Ningún formulario de la app usa envío nativo. Sin esto, pulsar Intro
    // antes de que se enganchen los manejadores recarga la página y se pierde
    // lo escrito: pasaba al enviar el acceso mientras aún se cargaban datos.
    document.addEventListener('submit', (event) => event.preventDefault(), true);

    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-action]');
      if (!trigger || trigger.disabled) return;
      const handler = actions.get(trigger.dataset.action);
      if (!handler) return;
      event.preventDefault();
      handler(trigger.dataset, trigger, event);
    });

    document.addEventListener('change', (event) => {
      const trigger = event.target.closest('[data-change]');
      if (!trigger) return;
      const handler = actions.get(trigger.dataset.change);
      if (handler) handler(trigger.dataset, trigger, event);
    });

    document.addEventListener(
      'input',
      debounce((event) => {
        const trigger = event.target.closest('[data-input]');
        if (!trigger) return;
        const handler = actions.get(trigger.dataset.input);
        if (handler) handler(trigger.dataset, trigger, event);
      }, 180)
    );
  }

  /* ------------------------------------------------------------ ARCHIVOS -- */

  /**
   * Nombre de archivo seguro: los acentos y símbolos hacen que el navegador
   * ignore el atributo `download` y guarde el fichero como "download".
   */
  function safeFilename(name) {
    return String(name)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w.\-]+/g, '_')
      .replace(/_+/g, '_');
  }

  /**
   * Una celda de CSV, lista para Excel.
   *
   * Además de las comillas, desactiva las fórmulas. Excel evalúa el contenido
   * de una celda que empiece por `=`, `+`, `-` o `@` AUNQUE venga entrecomillada,
   * así que un producto llamado `=HYPERLINK(...)` se ejecuta al abrir el
   * archivo — y no en la tablet, sino en el ordenador de quien lleva las
   * cuentas.
   *
   * Los nombres de productos y de personas los escribe cualquiera y llegan
   * también por sincronización desde otro aparato, así que no son texto de
   * fiar. El apóstrofo delante hace que Excel lo trate como texto y no se ve
   * al abrirlo.
   */
  function celdaCsv(valor) {
    const texto = String(valor ?? '');
    const seguro = /^[=+\-@]/.test(texto) ? `'${texto}` : texto;
    return `"${seguro.replace(/"/g, '""')}"`;
  }

  /** Una tabla entera en CSV, con sus celdas ya a salvo. */
  const filasCsv = (filas, separador = ';') =>
    filas.map((fila) => fila.map(celdaCsv).join(separador)).join('\n');

  function downloadFile(content, filename, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = el('a', { href: url, download: safeFilename(filename) });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Lee un fichero como Data URL, con límite de tamaño en MB. */
  function readFileAsDataURL(file, maxMB = 2) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No hay archivo'));
      if (file.size > maxMB * 1024 * 1024) return reject(new Error(`El archivo supera ${maxMB} MB`));
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.readAsDataURL(file);
    });
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.readAsText(file);
    });
  }

  /* ---------------------------------------------------------------- CSV -- */

  /**
   * Lee un archivo de texto adivinando la codificación.
   *
   * Excel en Windows y en español guarda los CSV en Windows-1252, no en UTF-8.
   * Si se lee como UTF-8, «José Nchama» llega como «JosÃ© Nchama» y el cliente
   * se encuentra la lista entera con la ñ y los acentos destrozados. Se lee en
   * UTF-8 y, si aparece el carácter de sustitución, se vuelve a leer en
   * Windows-1252, que es de donde venía.
   */
  async function readFileSmart(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const utf8 = new TextDecoder('utf-8').decode(bytes);
    // \uFFFD escrito con su código y no con el carácter: el carácter literal
    // atraviesa varias tuberías (empaquetado, minificado, subida) y en alguna
    // se recodifica y deja de coincidir. Aquí lo que se compara es exactamente
    // lo que el decodificador pone cuando no entiende un byte.
    if (!utf8.includes('\uFFFD')) return utf8;
    try {
      return new TextDecoder('windows-1252').decode(bytes);
    } catch (_) {
      return utf8;
    }
  }

  /**
   * Convierte un CSV en cabeceras y filas.
   *
   * Adivina el separador porque no hay uno solo: Excel en español usa punto y
   * coma, Excel en inglés la coma, y a veces llega con tabuladores desde una
   * hoja de cálculo pegada a mano. Y respeta las comillas, porque un nombre
   * como «Nchama, Lucía» lleva coma dentro.
   */
  function parseCsv(texto) {
    let t = String(texto || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (!t.trim()) return { cabeceras: [], filas: [] };

    // El separador se decide en la primera línea, contando solo lo que está
    // fuera de comillas.
    const primera = t.slice(0, t.indexOf('\n') === -1 ? undefined : t.indexOf('\n'));
    const contar = (sep) => {
      let n = 0;
      let dentro = false;
      for (let i = 0; i < primera.length; i += 1) {
        if (primera[i] === '"') dentro = !dentro;
        else if (!dentro && primera[i] === sep) n += 1;
      }
      return n;
    };
    const sep = [';', ',', '\t'].reduce((mejor, s) => (contar(s) > contar(mejor) ? s : mejor), ';');

    const filas = [];
    let campo = '';
    let fila = [];
    let dentro = false;
    for (let i = 0; i < t.length; i += 1) {
      const c = t[i];
      if (dentro) {
        if (c === '"' && t[i + 1] === '"') { campo += '"'; i += 1; }
        else if (c === '"') dentro = false;
        else campo += c;
        continue;
      }
      if (c === '"') dentro = true;
      else if (c === sep) { fila.push(campo); campo = ''; }
      else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
      else campo += c;
    }
    if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }

    const limpiar = (v) => String(v ?? '').trim();
    const cabeceras = (filas.shift() || []).map(limpiar);
    return {
      separador: sep,
      cabeceras,
      filas: filas
        .map((f) => f.map(limpiar))
        .filter((f) => f.some((v) => v !== '')),
    };
  }

  /**
   * Busca una columna por varios nombres posibles.
   * Compara sin acentos ni mayúsculas: «Teléfono», «TELEFONO» y «telefono» son
   * la misma columna, y nadie va a escribir la cabecera como la esperamos.
   */
  function columnaCsv(cabeceras, nombres) {
    const limpio = (s) => normalize(String(s || '')).replace(/[^a-z0-9]/g, '');
    const buscadas = nombres.map(limpio);
    for (let i = 0; i < cabeceras.length; i += 1) {
      const c = limpio(cabeceras[i]);
      if (buscadas.some((b) => c === b)) return i;
    }
    // Segunda pasada, más blanda: que la cabecera contenga el nombre.
    for (let i = 0; i < cabeceras.length; i += 1) {
      const c = limpio(cabeceras[i]);
      if (buscadas.some((b) => b && c.includes(b))) return i;
    }
    return -1;
  }

  /** Número escrito a la española: «38,50 €» → 38.5 */
  function numeroCsv(valor) {
    const t = String(valor || '').replace(/[^\d,.-]/g, '').trim();
    if (!t) return null;
    // Si hay coma y punto, el último que aparece es el decimal.
    const coma = t.lastIndexOf(',');
    const punto = t.lastIndexOf('.');
    let n;
    if (coma > punto) n = Number(t.replace(/\./g, '').replace(',', '.'));
    else n = Number(t.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  /** Pide un archivo al usuario sin dejar un input colgado en el documento. */
  function pickFile(accept = '.csv,.txt') {
    return new Promise((resolve) => {
      const input = el('input', { type: 'file', accept, style: 'position:fixed;left:-9999px' });
      document.body.append(input);
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.remove();
        resolve(file || null);
      });
      // Si se cancela, el evento `change` no llega nunca. `cancel` sí, en los
      // navegadores que lo traen; en los que no, el input se queda pero está
      // fuera de pantalla y no molesta.
      input.addEventListener('cancel', () => { input.remove(); resolve(null); });
      input.click();
    });
  }

  /**
   * Un código QR, como SVG, a partir de cualquier texto o URL.
   *
   * Usa `qrcode-generator` (vendorizado en `assets/qr/`, ver su LEEME): un
   * codificador QR es fácil de escribir mal de forma que el resultado
   * *parezca* un QR y no escanee al probarlo de verdad, y eso es peor que no
   * tener QR — se nota tarde y en el peor sitio, con el cliente delante.
   * Mejor una librería con más de una década de uso real que una versión
   * propia sin probar contra lectores de verdad.
   *
   * Devuelve cadena vacía si la librería no ha cargado (no debería pasar,
   * pero un QR que falta se nota; uno que revienta la pantalla, no).
   */
  function qrSvg(texto, tamano = 120) {
    if (typeof qrcode === 'undefined' || !texto) return '';
    const qr = qrcode(0, 'M'); // 0 = ajusta el tamaño solo; M = corrección media
    qr.addData(String(texto));
    qr.make();
    const celda = Math.max(1, Math.floor(tamano / qr.getModuleCount()));
    return qr.createSvgTag({ cellSize: celda, margin: 4 });
  }

  /**
   * Enlace para abrir WhatsApp con un número y un mensaje ya escritos.
   *
   * WhatsApp exige el número en formato internacional sin espacios ni
   * signos, así que se quita todo lo que no sea un dígito (el `+`, los
   * espacios, los guiones). Los teléfonos de la app siempre se guardan con
   * prefijo de país (+34, +240…), así que basta con eso.
   *
   * Menos de 9 dígitos no es un teléfono real — es una ficha sin rellenar o
   * un número a medias — así que se devuelve cadena vacía en vez de un
   * enlace que WhatsApp va a rechazar. Quien llama debe comprobar el
   * resultado antes de mostrar el botón.
   */
  function waLink(telefono, mensaje) {
    const digitos = String(telefono || '').replace(/\D/g, '');
    if (digitos.length < 9) return '';
    return `https://wa.me/${digitos}?text=${encodeURIComponent(mensaje || '')}`;
  }

  /* ------------------------------------------------------------- PÚBLICO -- */

  return {
    $, $$, el, esc, render,
    parseCsv, columnaCsv, numeroCsv, readFileSmart, pickFile,
    uid, money, number, today, nowTime, parseDate, formatDate, formatDateLong,
    MONEDAS, usarMoneda, monedaDelNegocio, redondearMoneda, techoMoneda,
    minutesBetween, formatDuration, capitalize, normalize, compararTexto, sha256Hex, debounce,
    storage, almacen, pedirEspacioPermanente, medirEspacio,
    celdaCsv, filasCsv,
    toast, beep, Modal, confirm: confirmDialog, formModal, signatureModal, signatureSvg, qrSvg,
    action, bindDelegation,
    downloadFile, safeFilename, readFileAsDataURL, readFileAsText, waLink,
  };
})();
