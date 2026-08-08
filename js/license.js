/* ==========================================================================
   SynkraOS · license.js
   Licencias firmadas por dispositivo.

   El problema: la app corre entera en el navegador, así que cualquiera puede
   copiar los archivos. Eso no se puede evitar. Lo que sí se puede evitar es
   que alguien **se fabrique una licencia** o **se amplíe la caducidad**, que
   es el escenario realista.

   La solución: firma ECDSA P-256.
   - Synkra guarda la clave privada (solo Álvaro y Santiago).
   - La app lleva incrustada la clave pública, que no sirve para firmar.
   - Cada licencia es un JSON firmado que se copia en la tablet al instalar.
   - El dispositivo verifica la firma al arrancar. Sin firma válida, no entra.

   Un JSON manipulado (fecha cambiada, otro negocio) deja de validar.

   Los planes (beta, prueba, esencial…) no viajan como una etiqueta suelta:
   la licencia lleva **firmado** lo que ese plan concede (módulos y número de
   dispositivos). Así el plan no es un adorno, sino el límite real, y editar el
   catálogo en la tablet del cliente no amplía nada.
   ========================================================================== */

const License = (() => {
  'use strict';

  const STORE_KEY = 'synkraos_license';
  const KEYPAIR_KEY = 'synkraos_signing_key'; // solo en el equipo de Synkra
  const ALGO = { name: 'ECDSA', namedCurve: 'P-256' };
  const SIGN_ALGO = { name: 'ECDSA', hash: 'SHA-256' };

  /**
   * Versión del formato de licencia.
   *   1 · solo etiqueta de plan (no limitaba nada)
   *   2 · el plan lleva firmados sus módulos y sus dispositivos
   * Las del formato 1 se siguen verificando para no invalidar lo ya emitido.
   */
/*
   Formato 3: la licencia y el soporte son dos cosas distintas.

   La licencia se compra una vez y es del cliente para siempre. El soporte
   —arreglos, versiones nuevas y el respaldo al NAS— es un servicio que se paga
   por años. Antes iban pegados: si la licencia era perpetua, no había forma de
   decir «este dejó de pagar el mantenimiento». Ahora `soporteHasta` va DENTRO
   de lo firmado, así que no se puede alargar editando el archivo.

   Las licencias del formato 2 siguen valiendo tal cual: se leen como
   «perpetua, sin soporte declarado», que es lo que eran.
*/
  const FORMAT = 3;

  /*
     Soporte incluido con la compra, en meses.

     Son tres años porque es lo que Synkra publica en synkraos.es, y lo
     publicado es lo que un cliente puede exigir: «tres años de soporte
     incluidos» aparece en la ficha de producto y en las preguntas frecuentes.
     La aplicación venía dando uno, de modo que a los doce meses le habría
     cortado el soporte a alguien que había leído tres. Esa discusión se pierde
     siempre, y con razón.

     Si algún día cambia la oferta, se cambia aquí Y en la web a la vez. Que
     este número esté en una constante con nombre, y no repartido por el
     código, es justamente para que ese cambio no se quede a medias.
  */
  const SOPORTE_INCLUIDO_MESES = 36;

  /**
   * Catálogo de planes que se instala la primera vez. A partir de ahí es
   * editable desde Licencias → Planes: se pueden crear tipos nuevos (beta de
   * un cliente concreto, plan de un sector…) sin tocar código.
   *
   * `modules: null` significa «todos los que tenga contratados el negocio»,
   * incluidos los que se añadan en el futuro.
   */
  /**
   * El modelo de negocio es **venta**, no suscripción: el cliente compra la
   * licencia una vez y es suya. Por eso los planes de pago nacen perpetuos
   * (`days: 0`) y su precio es un importe único.
   *
   * `modalidad: 'cuota'` sigue existiendo por si algún cliente prefiere pagar
   * al mes, pero no es lo normal ni lo que se ofrece de entrada.
   */
  const PLAN_PRESETS = [
    {
      id: 'prueba', label: 'Prueba', icon: '⏳', tone: 'warn',
      modalidad: 'compra', days: 15, devices: 1, precio: 0, soporte: 0, orden: 1,
      modules: ['appointments', 'sales', 'employees', 'chat', 'students', 'attendance'],
      description: 'Quince días en un solo dispositivo para que lo toquen ellos.',
      pitch: 'Para el que dice «déjame verlo con calma antes de decidir».',
    },
    {
      id: 'beta', label: 'Beta', icon: '🧪', tone: 'info',
      modalidad: 'compra', days: 90, devices: 5, modules: null, precio: 0, soporte: 0, orden: 2,
      description: 'Todo abierto tres meses a cambio de que nos cuenten qué falla.',
      pitch: 'Para los primeros clientes: gratis a cambio de opinión y de poder usarlos como referencia.',
    },
    {
      id: 'basico', label: 'Básico', icon: '▫️', tone: 'info',
      modalidad: 'compra', days: 0, devices: 3, precio: 500, soporte: 120, orden: 3,
      modules: ['appointments', 'sales', 'pos', 'inventory', 'employees', 'shifts', 'chat', 'students', 'attendance'],
      description: 'Agenda, caja, inventario y control horario. El día a día.',
      pitch: 'Negocio pequeño, de una o dos personas, con mostrador y poco más.',
    },
    {
      id: 'completo', label: 'Completo', icon: '★', tone: 'ok',
      modalidad: 'compra', days: 0, devices: 6, modules: null, precio: 750, soporte: 150, orden: 4,
      description: 'Todos los módulos de su sector, sin recortes.',
      pitch: 'El plan normal: negocio con equipo, que necesita contratos, fidelización y lo propio de su sector.',
    },
    {
      id: 'multi', label: 'Multi-local', icon: '🏢', tone: 'ok',
      modalidad: 'compra', days: 0, devices: 15, modules: null, precio: 1000, soporte: 200, orden: 5,
      description: 'Lo mismo que Completo con dispositivos para varios locales.',
      pitch: 'Cadenas y negocios grandes: dos salas, varios turnos, quince dispositivos.',
    },
  ];

  /** Rellena los huecos de un plan venido del almacén. */
  function normalizePlan(plan) {
    // Catálogos anteriores guardaban `price` como cuota mensual y `alta` como
    // pago inicial. Se conservan como plan de cuota para no cambiarle a nadie
    // el precio por sorpresa; el catálogo de venta se recupera con
    // «Restaurar los de fábrica».
    const legacy = plan.precio === undefined && plan.price !== undefined;
    const modalidad = plan.modalidad || (legacy && Number(plan.price) > 0 ? 'cuota' : 'compra');

    return {
      id: String(plan.id || '').trim(),
      label: plan.label || plan.id,
      icon: plan.icon || '🔑',
      tone: plan.tone || 'info',
      modalidad,
      days: Number.isFinite(Number(plan.days)) ? Number(plan.days) : 0,
      devices: Math.max(1, Number(plan.devices) || 1),
      modules: Array.isArray(plan.modules) ? [...plan.modules] : null,
      // En modalidad `compra` es el importe único; en `cuota`, el importe mensual.
      precio: Number(plan.precio ?? plan.price) || 0,
      // Solo en compra: cuota anual de mantenimiento, una vez agotado el
      // soporte incluido (ver SOPORTE_INCLUIDO_MESES).
      soporte: Number(plan.soporte) || 0,
      // Solo en cuota: pago inicial de alta e instalación.
      alta: Number(plan.alta) || 0,
      // Posición en la escalera comercial. Ordena la tarifa y permite calcular
      // qué añade cada plan respecto al anterior.
      orden: Number.isFinite(Number(plan.orden)) ? Number(plan.orden) : 99,
      description: plan.description || '',
      pitch: plan.pitch || '',
    };
  }

  const esCompra = (plan) => plan.modalidad !== 'cuota';

  /**
   * Planes ordenados como se enseñan al cliente: de menor a mayor.
   *
   * Nada de esto se da por hecho. Un plan al que le falte el nombre —editado a
   * mano, traído de una versión anterior— hacía reventar la pantalla de planes
   * entera, que es justo la que se enseña delante de un cliente.
   */
  const ladder = (planes) =>
    [...(Array.isArray(planes) ? planes : [])]
      .filter((plan) => plan && typeof plan === 'object')
      .sort(
        (a, b) =>
          (Number(a.orden) || 0) - (Number(b.orden) || 0) ||
          (Number(a.precio) || 0) - (Number(b.precio) || 0) ||
          S.compararTexto(a.label, b.label)
      );

  const subtle = window.crypto && window.crypto.subtle;
  const encoder = new TextEncoder();

  /* ------------------------------------------------------------ BASE64 --- */

  const toB64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
  const fromB64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

  /* ------------------------------------------------- CLAVE PÚBLICA APP --- */

  /**
   * Clave pública de Synkra en formato JWK. Se reemplaza al generar el par de
   * claves desde el panel de administración (Licencias → Clave de firma).
   *
   * Mientras esté vacía, la verificación queda desactivada: permite trabajar
   * en desarrollo y no bloquea las instalaciones existentes.
   */
  let PUBLIC_JWK = null;
  try {
    PUBLIC_JWK = JSON.parse(S.storage.get('synkraos_pubkey') || 'null');
  } catch (_) {
    PUBLIC_JWK = null;
  }

  async function importPublicKey(jwk) {
    return subtle.importKey('jwk', jwk, ALGO, true, ['verify']);
  }

  async function importPrivateKey(jwk) {
    return subtle.importKey('jwk', jwk, ALGO, true, ['sign']);
  }

  /* ------------------------------------------------------- PAR DE CLAVES -- */

  /** Genera el par de claves de Synkra. Se hace una sola vez. */
  async function generateKeyPair() {
    if (!subtle) throw new Error('Se necesita HTTPS (o localhost) para generar claves.');
    const pair = await subtle.generateKey(ALGO, true, ['sign', 'verify']);
    const privateJwk = await subtle.exportKey('jwk', pair.privateKey);
    const publicJwk = await subtle.exportKey('jwk', pair.publicKey);

    S.storage.set(KEYPAIR_KEY, JSON.stringify(privateJwk));
    S.storage.set('synkraos_pubkey', JSON.stringify(publicJwk));
    PUBLIC_JWK = publicJwk;

    return { privateJwk, publicJwk };
  }

  function hasSigningKey() {
    return Boolean(S.storage.get(KEYPAIR_KEY));
  }

  function getSigningKey() {
    try {
      return JSON.parse(S.storage.get(KEYPAIR_KEY));
    } catch (_) {
      return null;
    }
  }

  /** Importa la clave privada en otro equipo de Synkra (Álvaro ↔ Santiago). */
  function installSigningKey(privateJwk, publicJwk) {
    S.storage.set(KEYPAIR_KEY, JSON.stringify(privateJwk));
    S.storage.set('synkraos_pubkey', JSON.stringify(publicJwk));
    PUBLIC_JWK = publicJwk;
  }

  const getPublicKey = () => PUBLIC_JWK;

  /* --------------------------------------------------------------- EMITIR */

  /**
   * Datos que se firman. El orden importa: debe ser idéntico al verificar.
   *
   * El formato 1 se conserva tal cual para que las licencias emitidas antes
   * del catálogo de planes sigan validando. Las nuevas incluyen los módulos y
   * los dispositivos concedidos, que es lo que convierte el plan en un límite
   * y no en una etiqueta.
   */
  function payloadOf(license) {
    if (Number(license.format) < 2 || !license.format) {
      return JSON.stringify({
        businessId: license.businessId,
        businessName: license.businessName,
        plan: license.plan,
        devices: license.devices,
        issuedAt: license.issuedAt,
        expiresAt: license.expiresAt,
      });
    }
    if (Number(license.format) === 2) {
      return JSON.stringify({
        format: 2,
        businessId: license.businessId,
        businessName: license.businessName,
        plan: license.plan,
        planLabel: license.planLabel,
        // Ordenados: así el mismo conjunto de módulos produce siempre la misma
        // firma, sin depender de en qué orden se marcaron las casillas.
        modules: license.modules === null ? null : [...license.modules].sort(),
        devices: license.devices,
        issuedAt: license.issuedAt,
        expiresAt: license.expiresAt,
      });
    }
    return JSON.stringify({
      format: 3,
      businessId: license.businessId,
      businessName: license.businessName,
      plan: license.plan,
      planLabel: license.planLabel,
      modules: license.modules === null ? null : [...license.modules].sort(),
      devices: license.devices,
      issuedAt: license.issuedAt,
      expiresAt: license.expiresAt,
      // Hasta cuándo tiene pagado el mantenimiento. Va firmado para que no se
      // pueda alargar a mano.
      soporteHasta: license.soporteHasta || null,
    });
  }

  /**
   * Calcula la fecha de caducidad.
   *   until · fecha concreta 'YYYY-MM-DD' (deja de funcionar al día siguiente)
   *   days  · número de días desde hoy; 0 o menos = perpetua
   * La fecha manda sobre los días cuando llegan las dos.
   */
  /** Fecha dentro de N meses, al final del día. Para el mantenimiento anual. */
  function mesesDesdeHoy(meses) {
    const fin = new Date();
    fin.setMonth(fin.getMonth() + Number(meses));
    fin.setHours(23, 59, 59, 999);
    return fin.toISOString();
  }

  /**
   * Estado del mantenimiento de una licencia.
   *
   * Tres respuestas posibles, y las tres se enseñan distinto:
   *   'sin_declarar' · licencia antigua (formato 2). No se molesta a nadie.
   *   'al_dia'       · pagado. `dias` dice cuántos quedan.
   *   'caducado'     · dejó de pagar: sin versiones nuevas ni respaldo al NAS.
   */
  function estadoSoporte(license) {
    if (!license || !license.soporteHasta) return { estado: 'sin_declarar', dias: null, hasta: null };
    const fin = Date.parse(license.soporteHasta);
    if (!Number.isFinite(fin)) return { estado: 'sin_declarar', dias: null, hasta: null };
    // Mismo cuidado que en `status`: el estado sale del instante, no de los
    // días redondeados, porque `Math.ceil` de una fracción negativa da -0.
    const restanteMs = fin - Date.now();
    const dias = Math.ceil(restanteMs / 86400000);
    return { estado: restanteMs < 0 ? 'caducado' : 'al_dia', dias, hasta: license.soporteHasta };
  }

  function expiryFrom({ days = 365, until = null } = {}) {
    if (until) {
      const end = new Date(`${until}T23:59:59`);
      if (Number.isNaN(end.getTime())) throw new Error('La fecha de caducidad no es válida.');
      return end.toISOString();
    }
    if (Number(days) > 0) {
      const end = new Date();
      end.setDate(end.getDate() + Number(days));
      end.setHours(23, 59, 59, 999);
      return end.toISOString();
    }
    return null;
  }

  /**
   * Emite una licencia firmada para un negocio.
   * `days = 0` sin fecha significa perpetua (sin caducidad).
   */
  async function issue({
    businessId, businessName,
    plan = 'completo', planLabel = null, modules = null,
    days = 365, until = null, devices = 3, notes = '',
    soporteMeses = null, soporteHasta = null,
  }) {
    if (!subtle) throw new Error('Se necesita HTTPS (o localhost) para firmar licencias.');
    const privateJwk = getSigningKey();
    if (!privateJwk) throw new Error('No hay clave de firma en este equipo. Genérala primero.');

    const license = {
      format: FORMAT,
      businessId,
      businessName,
      plan,
      planLabel: planLabel || plan,
      modules: Array.isArray(modules) ? [...modules].sort() : null,
      devices: Math.max(1, Number(devices) || 1),
      issuedAt: new Date().toISOString(),
      expiresAt: expiryFrom({ days, until }),
      soporteHasta: soporteHasta || (soporteMeses ? mesesDesdeHoy(soporteMeses) : null),
    };

    const key = await importPrivateKey(privateJwk);
    const signature = await subtle.sign(SIGN_ALGO, key, encoder.encode(payloadOf(license)));

    // `notes` va fuera de la firma a propósito: es una nota interna de Synkra
    // ("cliente de Santi", "pagado por transferencia") y no concede nada.
    return { ...license, notes, signature: toB64(signature), emisor: 'SynkraOS' };
  }

  /* ------------------------------------------------------------- VERIFICAR */

  /**
   * Comprueba una licencia. Devuelve { valid, reason, license, daysLeft }.
   * `reason` es un código estable para que la interfaz decida qué mostrar.
   */
  async function verify(license, businessId) {
    // Esta comprobación va la primera a propósito: mientras Synkra no haya
    // generado su clave, el sistema de licencias no está en uso y no debe
    // bloquear a nadie. Si se comprueba antes la ausencia de licencia, una
    // instalación recién hecha deja fuera a todos los usuarios.
    if (!PUBLIC_JWK) return { valid: true, reason: 'unenforced', license };

    if (!license) return { valid: false, reason: 'missing' };
    if (!license.signature) return { valid: false, reason: 'unsigned', license };
    if (businessId && license.businessId !== businessId) {
      return { valid: false, reason: 'other_business', license };
    }

    try {
      const key = await importPublicKey(PUBLIC_JWK);
      const ok = await subtle.verify(
        SIGN_ALGO,
        key,
        fromB64(license.signature),
        encoder.encode(payloadOf(license))
      );
      if (!ok) return { valid: false, reason: 'tampered', license };
    } catch (_) {
      return { valid: false, reason: 'tampered', license };
    }

    if (license.expiresAt) {
      // Se compara el instante, no los días redondeados. `Math.ceil` de una
      // fracción negativa pequeña da -0, y `-0 < 0` es falso: una licencia
      // caducada esta madrugada seguía valiendo el día entero.
      //
      // El redondeo hacia arriba se conserva para ENSEÑAR los días, que ahí
      // sí es lo correcto: si quedan doce horas, al usuario se le dice «1
      // día», no «0 días».
      const restanteMs = new Date(license.expiresAt) - Date.now();
      const daysLeft = Math.ceil(restanteMs / 86400000);
      if (restanteMs < 0) return { valid: false, reason: 'expired', license, daysLeft };
      return { valid: true, reason: 'ok', license, daysLeft };
    }

    return { valid: true, reason: 'perpetual', license, daysLeft: null };
  }

  /**
   * Lo que la licencia concede de verdad. Se lee solo de datos firmados.
   *
   * `modules: null` = sin recorte, el negocio ve todos sus módulos. Es lo que
   * devuelven las licencias del formato 1 y los planes sin lista, así que
   * activar el catálogo de planes no quita nada a nadie por sorpresa.
   */
  function grantOf(license) {
    if (!license) return { plan: null, planLabel: null, modules: null, devices: 1 };
    const conLimite = Number(license.format) >= 2 && Array.isArray(license.modules);
    return {
      plan: license.plan || null,
      planLabel: license.planLabel || license.plan || null,
      modules: conLimite ? [...license.modules] : null,
      devices: Math.max(1, Number(license.devices) || 1),
      soporte: estadoSoporte(license),
    };
  }

  /* ------------------------------------------------- ALMACÉN EN EL EQUIPO */

  function getInstalled() {
    try {
      return JSON.parse(S.storage.get(STORE_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  function install(license) {
    S.storage.set(STORE_KEY, JSON.stringify(license));
  }

  function uninstall() {
    S.storage.remove(STORE_KEY);
  }

  /** Estado de la licencia instalada en este dispositivo. */
  async function status(businessId) {
    return verify(getInstalled(), businessId);
  }

  const REASONS = {
    missing: 'Este dispositivo no tiene ninguna licencia instalada.',
    unsigned: 'La licencia no está firmada por Synkra.',
    tampered: 'La licencia ha sido modificada y ya no es válida.',
    other_business: 'La licencia pertenece a otro negocio.',
    expired: 'La licencia ha caducado.',
  };

  return {
    FORMAT, SOPORTE_INCLUIDO_MESES, PLAN_PRESETS, normalizePlan, ladder, esCompra, expiryFrom,
    mesesDesdeHoy, estadoSoporte,
    generateKeyPair, hasSigningKey, getSigningKey, installSigningKey, getPublicKey,
    issue, verify, status, grantOf,
    getInstalled, install, uninstall,
    REASONS,
  };
})();
