/* ==========================================================================
   SynkraOS · sw.js
   Service worker: precarga el shell de la app para que funcione sin conexión.

   Estrategia:
   - Navegaciones → red primero, con index.html cacheado como respaldo.
     Así una tablet sin cobertura sigue abriendo la app.
   - Recursos estáticos → caché primero y actualización en segundo plano.
   ========================================================================== */

/* La versión de la caché. Este valor es el de trabajo: al empaquetar,
   `build.mjs` lo sustituye por el de package.json.

   Importa más de lo que parece. Mientras esta cadena no cambie, una tablet ya
   instalada da por bueno el service worker que tiene y no vuelve a pedir ni un
   archivo: se publica una versión nueva y no la recibe nadie, sin ningún error
   por ningún lado. Por eso ya no se escribe a mano. */
const VERSION = 'synkraos-v2.7.0';

/*
   Todo lo que hace falta para arrancar sin conexión.

   La lista tiene que llevar TODOS los módulos, y en su día se quedó corta:
   faltaban sync.js, config.js, seguridad.js y geo.js. Una tablet recién
   instalada que se quedaba sin cobertura antes de haberlos pedido alguna vez
   no arrancaba, que es exactamente el caso de Guinea. Ahora `build.mjs`
   compara esta lista con los módulos que empaqueta y no deja construir si
   falta alguno.
*/
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/config.js',
  './js/core.js',
  './js/license.js',
  './js/store.js',
  './js/auth.js',
  './js/views.js',
  './js/analisis.js',
  './js/albaran.js',
  './js/pagos.js',
  './assets/qr/qrcode.js',
  './js/facturacion.js',
  './js/reports.js',
  './js/seguridad.js',
  './js/dosfactores.js',
  './js/actualizar.js',
  './js/geo.js',
  './js/diagnostico.js',
  './js/avisos.js',
  './js/citas.js',
  './js/cobrar.js',
  './js/sync.js',
  './js/app.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/fonts/syne-latin.woff2',
  './assets/fonts/syne-latin-ext.woff2',
  './assets/fonts/dmsans-latin.woff2',
  './assets/fonts/dmsans-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      // addAll falla entero si un recurso da error; los añadimos uno a uno
      // para que un 404 aislado no impida instalar el service worker.
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

/*
   El motor de lectura de albaranes vive en su propia caché y NO se borra al
   actualizar.

   Son seis megas que el cliente descargó a propósito, con un botón, para poder
   leer albaranes sin cobertura. Tirarlos en cada actualización dejaría la
   tablet sin lector justo cuando no hay línea para recuperarlo, que es el único
   momento en que esto importa. Son archivos con nombre de versión: si algún día
   cambian, cambia el nombre y el viejo deja de pedirse.
*/
const CACHE_OCR = 'synkraos-ocr';

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION && key !== CACHE_OCR).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || Response.error()))
    );
    return;
  }

  // El motor de lectura tiene su propia caché y se sirve solo desde ahí. Si se
  // guardara además en la de la versión, esos seis megas se duplicarían en cada
  // actualización de la aplicación.
  const esDelLector = url.pathname.includes('/assets/ocr/');

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached && esDelLector) return cached;

      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(esDelLector ? CACHE_OCR : VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// Permite que la app fuerce la activación de una versión nueva sin recargar dos veces.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

/* ==========================================================================
   AVISOS

   Tocar un aviso tiene que llevar a la aplicación, y a la aplicación que ya
   está abierta si la hay. Sin esto, cada aviso abría una pestaña nueva y al
   cabo de una mañana había seis SynkraOS abiertos, cada uno con su copia de
   los datos en memoria.
   ========================================================================== */

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const ventana of ventanas) {
        if ('focus' in ventana) {
          // Se le dice cuál era el apunte para que pueda abrirlo, si quiere.
          ventana.postMessage({ tipo: 'aviso-tocado', datos: event.notification.data || null });
          return ventana.focus();
        }
      }
      return self.clients.openWindow('./');
    })
  );
});

/*
   EL PUSH DE VERDAD, EL QUE LLEGA CON LA APLICACIÓN CERRADA.

   Esto está escrito y NO se usa todavía: para que llegue un push hace falta
   un servidor que lo empuje, con sus claves VAPID, y ese servidor —Supabase—
   está sin montar. El día que lo esté, esta parte ya está.

   `showNotification` es obligatorio dentro de este manejador: los navegadores
   exigen que todo push acabe enseñando algo. Un push silencioso repetido hace
   que dejen de entregarte los siguientes.
*/
self.addEventListener('push', (event) => {
  let aviso = {};
  try {
    aviso = event.data ? event.data.json() : {};
  } catch (_) {
    aviso = { titulo: 'SynkraOS', cuerpo: event.data ? event.data.text() : '' };
  }

  event.waitUntil(
    self.registration.showNotification(aviso.titulo || 'SynkraOS', {
      body: aviso.cuerpo || '',
      icon: './assets/icon-192.png',
      badge: './assets/icon-192.png',
      tag: aviso.tag || 'synkraos',
      data: aviso.datos || null,
    })
  );
});
