/* ==========================================================================
   SynkraOS · config.js
   Modo de la instalación. Es lo PRIMERO que se carga.

   - 'demo'       → sistema de pruebas. Trae el colegio de ejemplo y las 14
                    cuentas de demostración en la pantalla de acceso. Es lo que
                    se usa para probar, enseñar y grabar vídeos.
   - 'produccion' → lo que se instala en el negocio del cliente. Arranca
                    limpio, sin datos ni cuentas de ejemplo, y guía al dueño
                    para crear su negocio la primera vez.

   `build.mjs --produccion` deja este archivo en modo producción al empaquetar,
   y en los dos casos inyecta la versión que diga package.json. El valor que hay
   escrito aquí es el que se ve al abrir el proyecto sin empaquetar.
   ========================================================================== */

window.SYNKRA_CONFIG = Object.assign(
  { modo: 'demo', version: '2.5.0' },
  window.SYNKRA_CONFIG || {}
);
