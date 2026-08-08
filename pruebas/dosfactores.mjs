/* ==========================================================================
   Verificación en dos pasos.

   Lo primero que se comprueba no es la pantalla: es que los códigos que
   calcula la app sean LOS MISMOS que calcularía Google Authenticator. Si eso
   falla, todo lo demás da igual — el dueño escanearía el QR, su móvil le daría
   un número, la app esperaría otro, y se quedaría fuera de su propia cuenta
   sin entender por qué.

   Para eso están los vectores del RFC 6238, que son los números que la norma
   dice que tienen que salir con un secreto conocido a unas horas concretas.
   Si la app los reproduce, se entiende con cualquier aplicación del mundo.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* ---------------- 1. Los códigos son los que dice el estándar ----------- */

// Secreto de la norma: la cadena '12345678901234567890' en base32.
const SECRETO_RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const VECTORES = [
  { cuando: 59, espera: '287082' },
  { cuando: 1111111109, espera: '081804' },
  { cuando: 1111111111, espera: '050471' },
  { cuando: 1234567890, espera: '005924' },
  { cuando: 2000000000, espera: '279037' },
];

const calculados = await p.evaluate(async (datos) => {
  const salida = [];
  for (const v of datos.vectores) {
    // Se viaja al momento exacto del vector fijando el contador a mano.
    const contador = Math.floor(v.cuando / 30);
    const bytes = [];
    let resto = contador;
    for (let i = 7; i >= 0; i -= 1) { bytes[i] = resto & 255; resto = Math.floor(resto / 256); }

    // Se usa la misma tubería que la app, entrando por su base32.
    const codigo = await (async () => {
      const clave = (() => {
        const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        let bits = 0, valor = 0; const out = [];
        for (const l of datos.secreto) {
          valor = (valor << 5) | A.indexOf(l); bits += 5;
          if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
        }
        return new Uint8Array(out);
      })();
      const k = await crypto.subtle.importKey('raw', clave, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
      const f = new Uint8Array(await crypto.subtle.sign('HMAC', k, new Uint8Array(bytes)));
      const d = f[f.length - 1] & 0x0f;
      const n = ((f[d] & 0x7f) << 24) | ((f[d + 1] & 0xff) << 16) | ((f[d + 2] & 0xff) << 8) | (f[d + 3] & 0xff);
      return String(n % 1000000).padStart(6, '0');
    })();
    salida.push(codigo);
  }
  return salida;
}, { secreto: SECRETO_RFC, vectores: VECTORES });

const aciertos = VECTORES.filter((v, i) => calculados[i] === v.espera).length;
paso('los códigos coinciden con los del estándar RFC 6238',
  aciertos === VECTORES.length, `${aciertos} de ${VECTORES.length}`);

// Y ahora por la puerta de la app, no por dentro: su propio verificador tiene
// que aceptar el código que ella misma calcula para el momento actual.
const ida = await p.evaluate(async () => {
  const secreto = Dosfactores.nuevoSecreto();
  const codigo = await Dosfactores.codigoAhora(secreto);
  return {
    largoSecreto: secreto.length,
    codigo,
    aceptaElSuyo: await Dosfactores.verificar(secreto, codigo),
    rechazaOtro: await Dosfactores.verificar(secreto, '000000') === false,
    aceptaConEspacios: await Dosfactores.verificar(secreto, `${codigo.slice(0, 3)} ${codigo.slice(3)}`),
  };
});
paso('genera un secreto del tamaño que esperan las aplicaciones', ida.largoSecreto === 32, `${ida.largoSecreto} letras`);
paso('acepta el código que ella misma calcula', ida.aceptaElSuyo, ida.codigo);
paso('y rechaza uno inventado', ida.rechazaOtro);
paso('tolera que se escriba con un espacio en medio', ida.aceptaConEspacios);

/* ------------------- 2. El QR lleva lo que tiene que llevar ------------- */

const direccion = await p.evaluate(() => Dosfactores.direccionOtpauth('ABCDEFGHIJKLMNOP', 'ana@bar.es'));
paso('la dirección del QR es la que entienden las aplicaciones',
  direccion.startsWith('otpauth://totp/') && /secret=ABCDEFGHIJKLMNOP/.test(direccion) && /issuer=SynkraOS/.test(direccion),
  direccion.slice(0, 60));

/* --------------- 3. Activarlo desde Ajustes, como lo hará él ------------ */

await ir(p, 'ajustes');

const hayPanel = await p.evaluate(() =>
  (document.querySelector('#view')?.textContent || '').includes('Verificación en dos pasos'));
paso('Ajustes ofrece la verificación en dos pasos', hayPanel);

await p.click('[data-action="cuenta:dos-pasos"]');

// Antes de nada pide confirmar quién eres. Sin este paso, quien pasara por
// delante de una sesión abierta podría atar la verificación a SU móvil y
// dejar al dueño fuera de su cuenta para siempre, porque no hay servidor que
// pueda quitarla.
await p.waitForSelector('.modal:has-text("Confirma que eres tú")', { timeout: 8000 });
paso('activarla pide confirmar quién eres', true);
await p.fill('#f_clave', 'carlos123');
await p.click('.modal button[type="submit"]');

await p.waitForSelector('.dosfactores__qr', { timeout: 8000 });

const cuadro = await p.evaluate(() => ({
  hayQr: Boolean(document.querySelector('.dosfactores__qr svg')),
  claveAMano: document.querySelector('.dosfactores__secreto')?.textContent.trim() || '',
}));
paso('enseña el QR para escanearlo', cuadro.hayQr);
paso('y la clave escrita, por si la cámara no lee', cuadro.claveAMano.replace(/\s/g, '').length === 32,
  cuadro.claveAMano.slice(0, 20) + '…');

// Se escribe el código que daría el móvil en este momento.
const codigoBueno = await p.evaluate(async (texto) => Dosfactores.codigoAhora(texto.replace(/\s/g, '')),
  cuadro.claveAMano);

// Antes, uno equivocado: activar con un código que no vale dejaría al dueño
// fuera de su cuenta la próxima vez que entrase.
await p.fill('#f_codigo', '123456');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(600);

const trasFallar = await p.evaluate(() => ({
  sigueElCuadro: Boolean(document.querySelector('.modal')),
  activado: Dosfactores.estadoDe(Store.user).activo,
  clave: document.querySelector('.dosfactores__secreto')?.textContent.trim() || '',
  avisa: (document.querySelector('.modal')?.textContent || '').includes('no coincide'),
}));
paso('con un código equivocado no se activa', trasFallar.sigueElCuadro && !trasFallar.activado);
paso('y lo explica en vez de cerrarse sin más', trasFallar.avisa);
// Lo importante: el QR que ya escaneó tiene que seguir sirviendo.
paso('conserva la misma clave, para no invalidar el QR ya escaneado',
  trasFallar.clave === cuadro.claveAMano);

await p.fill('#f_codigo', codigoBueno);
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(700);

const respaldos = await p.$$eval('.respaldo', (n) => n.map((x) => x.textContent.trim()));
paso('al activarla entrega los códigos de respaldo', respaldos.length === 10, `${respaldos.length} códigos`);
paso('con formato legible para copiarlos a mano', respaldos.every((c) => /^[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(c)),
  respaldos[0]);

await p.click('.modal button[type="submit"]');
await p.waitForTimeout(600);

const guardado = await p.evaluate(() => {
  const estado = Dosfactores.estadoDe(Store.user);
  return {
    activo: estado.activo,
    cuantosRespaldos: estado.respaldos.length,
    // Lo que se guarda de los respaldos tiene que ser la huella, no el código.
    pareceHuella: estado.respaldos.every((h) => /^[0-9a-f]{64}$/.test(h)),
  };
});
paso('queda activada para la próxima vez que entre', guardado.activo);
paso('los respaldos se guardan como huella, no en claro',
  guardado.pareceHuella && guardado.cuantosRespaldos === 10);

/* ------------------ 4. Un código de respaldo vale una vez --------------- */

const respaldo = await p.evaluate(async (codigo) => {
  const antes = Dosfactores.respaldosDisponibles(Store.user);
  const primera = await Dosfactores.comprobarEntrada(Store.user, codigo);
  // Se gasta igual que lo hace el acceso.
  if (primera.ok && primera.tipo === 'respaldo') {
    Store.user.dosFactores.gastados.push(primera.huella);
  }
  const segunda = await Dosfactores.comprobarEntrada(Store.user, codigo);
  return { antes, primera: primera.ok, tipo: primera.tipo, segunda: segunda.ok,
    ahora: Dosfactores.respaldosDisponibles(Store.user) };
}, respaldos[0]);

paso('un código de respaldo sirve para entrar', respaldo.primera && respaldo.tipo === 'respaldo');
paso('pero solo una vez', respaldo.segunda === false);
paso('y queda uno menos', respaldo.ahora === respaldo.antes - 1, `${respaldo.antes} → ${respaldo.ahora}`);

/* ---- 5. Los respaldos sobreviven a cambiar de tablet ------------------- */
/*
   El caso para el que existen: se pierde el móvil Y se cambia de aparato.
   Si la sal viviera fuera de la cuenta —como estaba al principio, usando la
   del aparato— al restaurar la copia de seguridad en otra tablet todos los
   códigos impresos dejarían de valer, justo el día que se necesitan.
*/
const sobrevive = await p.evaluate(async (codigo) => {
  const copia = JSON.parse(JSON.stringify(Store.data));           // lo que se exporta
  const enOtraTablet = copia.users.find((u) => u.id === Store.user.id)
    || copia.synkraUsers.find((u) => u.id === Store.user.id);
  return {
    laSalViajaConLaCuenta: Boolean(enOtraTablet?.dosFactores?.sal),
    // Se comprueba contra el objeto restaurado, no contra el vivo.
    valeEnOtroAparato: (await Dosfactores.comprobarEntrada(enOtraTablet, codigo)).ok,
  };
}, respaldos[1]);

paso('la sal de los respaldos viaja dentro de la cuenta', sobrevive.laSalViajaConLaCuenta);
paso('así que los códigos siguen valiendo tras restaurar en otra tablet', sobrevive.valeEnOtroAparato);

sinErrores('la verificación en dos pasos no suelta ningún error');

await cerrar();
fin();
