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
   ========================================================================== */

const License = (() => {
  'use strict';

  const STORE_KEY = 'synkraos_license';
  const KEYPAIR_KEY = 'synkraos_signing_key'; // solo en el equipo de Synkra
  const ALGO = { name: 'ECDSA', namedCurve: 'P-256' };
  const SIGN_ALGO = { name: 'ECDSA', hash: 'SHA-256' };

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
    PUBLIC_JWK = JSON.parse(localStorage.getItem('synkraos_pubkey') || 'null');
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

    localStorage.setItem(KEYPAIR_KEY, JSON.stringify(privateJwk));
    localStorage.setItem('synkraos_pubkey', JSON.stringify(publicJwk));
    PUBLIC_JWK = publicJwk;

    return { privateJwk, publicJwk };
  }

  function hasSigningKey() {
    return Boolean(localStorage.getItem(KEYPAIR_KEY));
  }

  function getSigningKey() {
    try {
      return JSON.parse(localStorage.getItem(KEYPAIR_KEY));
    } catch (_) {
      return null;
    }
  }

  /** Importa la clave privada en otro equipo de Synkra (Álvaro ↔ Santiago). */
  function installSigningKey(privateJwk, publicJwk) {
    localStorage.setItem(KEYPAIR_KEY, JSON.stringify(privateJwk));
    localStorage.setItem('synkraos_pubkey', JSON.stringify(publicJwk));
    PUBLIC_JWK = publicJwk;
  }

  const getPublicKey = () => PUBLIC_JWK;

  /* --------------------------------------------------------------- EMITIR */

  /** Datos que se firman. El orden importa: debe ser idéntico al verificar. */
  const payloadOf = (license) =>
    JSON.stringify({
      businessId: license.businessId,
      businessName: license.businessName,
      plan: license.plan,
      devices: license.devices,
      issuedAt: license.issuedAt,
      expiresAt: license.expiresAt,
    });

  /**
   * Emite una licencia firmada para un negocio.
   * `days = 0` significa perpetua (sin caducidad).
   */
  async function issue({ businessId, businessName, plan = 'completo', days = 365, devices = 3 }) {
    if (!subtle) throw new Error('Se necesita HTTPS (o localhost) para firmar licencias.');
    const privateJwk = getSigningKey();
    if (!privateJwk) throw new Error('No hay clave de firma en este equipo. Genérala primero.');

    const issuedAt = new Date().toISOString();
    let expiresAt = null;
    if (Number(days) > 0) {
      const end = new Date();
      end.setDate(end.getDate() + Number(days));
      end.setHours(23, 59, 59, 999);
      expiresAt = end.toISOString();
    }

    const license = { businessId, businessName, plan, devices: Number(devices) || 1, issuedAt, expiresAt };
    const key = await importPrivateKey(privateJwk);
    const signature = await subtle.sign(SIGN_ALGO, key, encoder.encode(payloadOf(license)));

    return { ...license, signature: toB64(signature), emisor: 'SynkraOS' };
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
      const daysLeft = Math.ceil((new Date(license.expiresAt) - Date.now()) / 86400000);
      if (daysLeft < 0) return { valid: false, reason: 'expired', license, daysLeft };
      return { valid: true, reason: 'ok', license, daysLeft };
    }

    return { valid: true, reason: 'perpetual', license, daysLeft: null };
  }

  /* ------------------------------------------------- ALMACÉN EN EL EQUIPO */

  function getInstalled() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  function install(license) {
    localStorage.setItem(STORE_KEY, JSON.stringify(license));
  }

  function uninstall() {
    localStorage.removeItem(STORE_KEY);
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
    generateKeyPair, hasSigningKey, getSigningKey, installSigningKey, getPublicKey,
    issue, verify, status,
    getInstalled, install, uninstall,
    REASONS,
  };
})();
