# Distribución de SynkraOS

Cómo llevar la app a una tablet y dejarla lista para usar en mostrador.

---

## 1. Publicar la app

SynkraOS son archivos estáticos: no hay proceso de compilación ni servidor
propio. Sube la carpeta completa a cualquier hosting.

**Debe servirse por HTTPS.** Sin contexto seguro no funcionan el service worker
(modo offline) ni la Web Crypto API (cifrado de contraseñas): la app arranca,
pero avisará y usará un cifrado degradado.

### Netlify (lo más rápido)

1. Entra en [app.netlify.com/drop](https://app.netlify.com/drop).
2. Arrastra la carpeta del proyecto.
3. Copia la URL que te da.

### Vercel

```bash
npm i -g vercel
vercel --prod
```

### GitHub Pages

En **Settings → Pages**, elige la rama y la carpeta raíz. Ojo: la URL incluye el
nombre del repositorio (`usuario.github.io/synkraos/`). Como todas las rutas del
proyecto son relativas, funciona sin cambios.

### Servidor propio

Copia los archivos al directorio público (`/var/www/html/synkraos/`) y asegúrate
de tener certificado TLS. Cabeceras recomendadas:

```nginx
location / {
  add_header Cache-Control "no-cache" always;
}
location ~* \.(css|js|png|svg)$ {
  add_header Cache-Control "public, max-age=31536000, immutable";
}
```

El service worker ya gestiona su propia caché, así que `index.html` no debe
cachearse de forma agresiva.

---

## 2. Instalar en la tablet

1. Abre la URL en **Chrome** (Android) o **Safari** (iPad).
2. Menú ⋮ (o el botón compartir en iPad) → **Añadir a pantalla principal**.
3. Se instala como app nativa, sin barra de navegador.

A partir de ahí funciona sin conexión: el service worker guarda el shell de la
app y los datos viven en el propio dispositivo.

---

## 3. Modo kiosco

Para que la tablet no salga de la app.

### Android · Fijar pantalla (nativo, sin instalar nada)

1. **Ajustes → Seguridad → Avanzado → Fijar aplicación** (o *Fijado de pantalla*), actívalo.
2. Abre SynkraOS, pulsa el botón de aplicaciones recientes.
3. Toca el icono de la app → **Fijar**.

Para salir: mantén **Atrás + Aplicaciones recientes** unos segundos. Si activas
"Pedir PIN al dejar de fijar", nadie sale sin la clave.

### Android · Kiosco completo

Para varios dispositivos, un launcher dedicado da más control (bloqueo de
barras, arranque automático, reinicio programado). Busca en Play Store
"kiosk browser" o "kiosk launcher" y configúralo con la URL de la app.

### Ajustes recomendados de la tablet

- **Pantalla → Tiempo de espera:** 30 minutos o *Nunca* (con la tablet enchufada).
- **Pantalla → Rotación:** bloqueada en la orientación de uso.
- **Sonido:** notificaciones silenciadas.
- **Batería:** desactiva la optimización para Chrome, para que no cierre la app.
- **Actualizaciones automáticas del sistema:** desactívalas si la tablet está en producción.

---

## 4. Licencias

El acceso de cada negocio se controla con un archivo de licencia firmado.

### Cómo funciona

La app corre entera en el navegador, así que **los archivos siempre se pueden
copiar**: eso no tiene solución técnica. Lo que sí se evita es que alguien se
fabrique una licencia o se amplíe la caducidad.

Synkra tiene una **pareja de claves**. La privada se queda en vuestro equipo y
firma las licencias; la pública viaja dentro de la app y solo sirve para
comprobarlas. Una licencia con la fecha retocada, o copiada a otro negocio,
deja de validar en cuanto se toca un solo carácter.

### Preparación (una sola vez)

1. Entra como administrador de Synkra → **Licencias**.
2. **Generar clave de firma**. Se descarga `synkra_clave_firma_PRIVADA.json`.
3. Guarda ese archivo en lugar seguro y **haz una copia**. Si lo pierdes no
   podrás emitir ni renovar licencias, y habrá que reinstalar la clave pública
   en todos los dispositivos.
4. Para que Santiago también pueda emitir: pásale el archivo por un canal
   seguro y que use **Importar clave existente**.

> Cualquiera con la clave privada puede emitir licencias de SynkraOS. No la
> envíes por email ni por WhatsApp.

### Emitir una licencia

1. **Licencias → Emitir licencia**.
2. Elige negocio, plan, número de dispositivos y días de vigencia
   (**0 = perpetua**).
3. Se descarga `licencia_CODIGO.json`.

### Instalar en el dispositivo del cliente

1. Copia el JSON a la tablet (cable, USB o correo).
2. Abre la app e intenta entrar: aparecerá la pantalla de licencia.
3. **Instalar licencia** y selecciona el archivo.

Se guarda en el dispositivo, así que **el proceso se hace una vez por
dispositivo**. Si el cliente tiene tablet, dos móviles y una tele, son cuatro
instalaciones del mismo archivo.

### Renovaciones

Cuando quedan **15 días o menos**, el cliente ve un aviso al entrar. Desde
**Licencias → Renovar** emites una nueva y se la instalas igual que la primera.
La caducada deja de dar acceso, pero **los datos del negocio no se tocan**:
al instalar la nueva vuelve todo tal y como estaba.

---

## 5. Puesta en marcha de un negocio

1. Entra como **Synkra Admin**.
2. **Negocios → Crear negocio**: rellena los datos y elige el sector.
3. Ajusta los módulos (vienen preseleccionados según el sector).
4. Al guardar se genera el código (`PELU-001`, `REST-002`…) y la cuenta de
   administración con el email que indicaste.
5. Pasa ese email al cliente: en su primer acceso crea su propia contraseña.
6. Desde su panel, en **Equipo**, da de alta al resto de personas. Cada una
   crea su contraseña la primera vez que entra.

---

## 6. Copias de seguridad

Los datos viven **solo en el dispositivo**. Si se borran los datos del navegador,
se desinstala la app o se restablece la tablet, se pierden.

**Ajustes → Copia de seguridad → Exportar copia** descarga un JSON con todo el
sistema. Recomendación: hacerlo semanalmente y guardarlo fuera de la tablet.

Para restaurar, **Restaurar copia** y selecciona el archivo. Reemplaza todos los
datos actuales del dispositivo, así que pide confirmación antes.

---

## 7. Publicar una versión nueva

1. Sube los archivos modificados al hosting.
2. Sube el número de `VERSION` en `sw.js` (por ejemplo `synkraos-v2.0.1`).

Ese cambio es lo que invalida la caché anterior. Sin él, las tablets seguirán
usando la versión antigua indefinidamente.

Las tablets recogerán la actualización la próxima vez que abran la app con
conexión. Los datos de negocio no se tocan: el modelo aplica migraciones
automáticas cuando cambia el esquema.

---

## 8. Problemas frecuentes

**No aparece "Añadir a pantalla principal"**
Comprueba que estás en HTTPS y que `manifest.json` carga (mira la pestaña Red de
las herramientas de desarrollo).

**Los datos desaparecen al cerrar**
Chrome en modo incógnito no conserva `localStorage`. Usa una ventana normal y
verifica que el almacenamiento del sitio no esté bloqueado.

**Sigo viendo la versión antigua tras actualizar**
No se subió `VERSION` en `sw.js`. Cámbialo y vuelve a publicar; como parche
inmediato, en la tablet: Ajustes de Chrome → Configuración de sitios →
Datos almacenados → borrar los de ese dominio (⚠️ esto borra también los datos
del negocio: exporta antes una copia).

**Aviso de cifrado degradado**
La app se está sirviendo por HTTP. Configura HTTPS.

**La app se ve pequeña o descuadrada**
Comprueba que el zoom del navegador está al 100 %. El diseño se adapta desde
360 px hasta pantallas grandes.
