# Distribución de SynkraOS

Cómo llevar la app a una tablet y dejarla lista para usar en mostrador.

---

## 0. Probarlo en tu ordenador

**Windows:** doble clic en `abrir.bat`
**macOS o Linux:** `./abrir.sh`

Levanta un servidor local y abre el navegador. Deja la ventana abierta mientras
uses la aplicación; para pararlo, ciérrala o pulsa Ctrl+C.

> **¿Por qué un servidor y no abrir el archivo directamente?**
> El navegador solo trata como «contexto seguro» a `localhost` y a `https`.
> Fuera de ahí no funcionan el cifrado fuerte de contraseñas, el modo offline
> ni la instalación como aplicación. Con doble clic en `dist/synkraos.html`
> también arranca, pero con contraseñas cifradas de forma degradada: sirve para
> enseñarla, no para usarla de verdad.

Si no tienes Python ni Node instalados, el script te lo dice y te ofrece la
alternativa.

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

### GitHub Pages (ya configurado)

El repositorio trae un flujo de trabajo en `.github/workflows/pages.yml` que
publica solo en cada push. Para activarlo, una sola vez:

**Settings → Pages → Source: «GitHub Actions»**

A partir de ahí, cada vez que subas cambios se publica en:

```
https://<usuario>.github.io/<repositorio>/              ← la app
https://<usuario>.github.io/<repositorio>/dist/synkraos.html  ← archivo único
```

El flujo comprueba antes que el código no tenga errores de sintaxis y genera la
versión de un solo archivo. Si algo falla, no publica.

La URL incluye el nombre del repositorio, pero todas las rutas del proyecto son
relativas, así que funciona sin tocar nada.

> ⚠️ **GitHub Pages gratuito exige repositorio público.** Cualquiera podrá leer
> todo tu código. Si quieres mantenerlo privado, mira la sección siguiente.

### Repositorio privado con despliegue automático

Si prefieres no enseñar el código, hay dos caminos:

| Opción | Coste | Repositorio |
|---|---|---|
| **GitHub Pages** | Gratis | Debe ser **público** |
| GitHub Pages con GitHub Pro | ~4 €/mes | Puede ser privado |
| **Cloudflare Pages** o **Netlify** | Gratis | Puede ser **privado** |

**Cloudflare Pages es la mejor combinación para este proyecto**: gratis,
repositorio privado, HTTPS y dominio propio. Conectas el repositorio, dejas el
comando de compilación vacío y el directorio de salida en `/`, y listo. Con tu
dominio puedes servirlo en `app.synkraos.es`.

> **Aviso honesto:** un repositorio privado protege el *proyecto*, no el
> *código publicado*. En cuanto la app está en una URL, cualquiera que la abra
> puede descargar el JavaScript desde el navegador. Eso no tiene solución
> técnica en una aplicación de cliente. Lo que sí te protege es el sistema de
> licencias firmadas (sección 4) y el contrato con el cliente.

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

## 2. Instalar en la tablet o en el móvil

1. Abre la URL en **Chrome** (Android) o en **Safari** (iPhone y iPad). En
   iPhone tiene que ser Safari: desde Chrome o Firefox la opción no sale,
   porque Apple solo se lo permite a su navegador.
2. Menú ⋮ (o el botón de Compartir en iPhone y iPad) → **Añadir a pantalla
   principal** / **Añadir a pantalla de inicio**.
3. Se instala como app nativa, sin barra de navegador.

Funciona igual en un teléfono que en una tablet: la aplicación se adapta al
ancho de la pantalla, y lo que no cabe abajo en la barra queda detrás del
botón **Más**. Lo comprueba `pruebas/movil.mjs` en cada cambio, a 390 y a
320 px.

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

### Planes: tus tipos de licencia

Un plan es la **plantilla** con la que emites: qué módulos concede, cuántos
dispositivos y cuánto dura por defecto. Vienen cinco de fábrica y puedes crear
los tuyos en **Licencias → Planes → Nuevo plan**.

**El modelo es de venta, no de suscripción.** El cliente compra la licencia una
vez y es suya para siempre: los planes de pago nacen perpetuos (`0` días) y su
precio es un importe único.

| Plan | Vigencia | Disp. | Módulos | Precio | Soporte/año |
|---|---|---|---|---|---|
| ⏳ Prueba | 15 días | 1 | Agenda, ventas, equipo y soporte | Gratis | — |
| 🧪 Beta | 90 días | 5 | Todos | Gratis | — |
| ▫️ Básico | Para siempre | 3 | Agenda, ventas, TPV, inventario, equipo, turnos, soporte, alumnos y asistencia | 500 € | 120 € |
| ★ Completo | Para siempre | 6 | Todos | 750 € | 150 € |
| 🏢 Multi-local | Para siempre | 15 | Todos | 1.000 € | 200 € |

Lo que separa **Básico** de **Completo** son ocho módulos: contratos y
documentos, fidelización, cocina y mesas, delivery, vehículos, presupuestos y
órdenes, notas y recibos escolares. Es decir: Básico lleva el día a día genérico y Completo añade lo
propio del sector. **Multi-local** es Completo con más dispositivos.

El **mantenimiento anual es opcional** y los **tres primeros años van
incluidos**. Si el cliente no lo renueva después, la aplicación sigue
funcionando exactamente igual: lo que pierde es el soporte y las versiones
nuevas. Conviene decirlo claro, está escrito así en el contrato y en la
chuleta de precios.

Son tres años y no uno porque es lo que synkraos.es publica en la ficha de
producto y en las preguntas frecuentes, y lo publicado es lo que un cliente
puede exigir. La aplicación venía dando uno: a los doce meses le habría
cortado el soporte a alguien que había leído tres. Si algún día cambia la
oferta, hay que cambiarla en los dos sitios a la vez — en la web y en
`SOPORTE_INCLUIDO_MESES` (`js/license.js`).

### Extras: por qué el precio «depende de lo que quieran»

Se parte del precio del plan y se suma lo que pidan de más. Los importes se
editan en **Licencias → Extras**.

| Concepto | Precio |
|---|---|
| Dispositivo adicional | 40 € |
| Módulo suelto añadido | 90 € |
| Instalación y puesta en marcha | 120 € |
| Formación adicional (hora) | 35 € |
| Pago adelantado del mantenimiento | −15 % |

Un Completo con 10 dispositivos, instalación y 3 horas de formación sale a
750 + 160 + 120 + 105 = **1.135 €**. El presupuesto lo calcula solo.

Al crear un plan eliges:

- **Identificador** — interno y permanente (`beta_taller`). No se puede cambiar
  después porque es lo que llevan firmado las licencias ya emitidas.
- **Nombre visible, icono y color** — lo que ves tú en el panel.
- **Duración por defecto y dispositivos** — se pueden ajustar al emitir.
- **Módulos** — «todos los del negocio» o solo los que marques.
- **Cómo se paga** — compra (un pago, licencia perpetua) o suscripción (cuota
  mensual). Lo normal es compra.
- **Precio y mantenimiento anual** — salen en la tarifa, en el presupuesto y en
  el contrato.
- **Posición en la tarifa** — ordena la comparativa impresa, de menor a mayor.
- **Para quién es** — la frase que aparece en la tarifa y en la propuesta.
  Escríbela pensando en el cliente, no en el producto.

**Duplicar** copia un plan para partir de él, y **Restaurar los de fábrica**
recupera el catálogo original.

> Editar un plan **no cambia las licencias ya emitidas**: cada una lleva
> firmada su propia copia de las condiciones. El plan nuevo se aplica cuando
> renuevas. Es a propósito: nadie se queda sin módulos de un día para otro
> porque hayas tocado una plantilla.

### El plan es un límite real, no una etiqueta

Los módulos y los dispositivos van **dentro de la firma**. En la tablet del
cliente, la app enseña únicamente lo que cruza dos filtros: lo que el negocio
tiene contratado y lo que su licencia concede.

Eso significa que un cliente con plan Esencial no ve Contratos ni
Fidelización aunque su negocio los tenga activados, y que editar el catálogo
de planes en su propio dispositivo no le sirve de nada: el límite se lee de la
licencia firmada, no del catálogo local.

### Emitir una licencia

1. **Licencias → Emitir licencia**.
2. Elige **negocio** y **plan**.
3. Decide cuándo caduca:
   - **Dentro de X días** — parte de la duración del plan.
   - **Un día concreto que yo elija** — deja de funcionar al terminar ese día.
     Es lo que quieres cuando el cliente paga hasta una fecha fija.
   - **Nunca** — licencia perpetua.
4. Ajusta los dispositivos y, si quieres, añade una **nota interna**
   («pagado por transferencia»). La nota es solo para ti: viaja fuera de la
   firma y no concede nada.
5. Se descarga `licencia_CODIGO.json`.

### Instalar en el dispositivo del cliente

1. Copia el JSON a la tablet (cable, USB o correo).
2. Abre la app e intenta entrar: aparecerá la pantalla de licencia.
3. **Instalar licencia** y selecciona el archivo.

Se guarda en el dispositivo, así que **el proceso se hace una vez por
dispositivo**. Si el cliente tiene tablet, dos móviles y una tele, son cuatro
instalaciones del mismo archivo.

### Renovaciones

Las licencias **compradas no caducan**, así que aquí no hay nada que renovar:
lo que se ofrece al año es el mantenimiento, y es opcional.

Lo de abajo aplica solo a las licencias con fecha (prueba, beta o cualquier
plan al que le pongas caducidad). Cuando quedan **15 días o menos**, el cliente
ve un aviso al entrar. Desde **Licencias → Renovar** emites una nueva —con el
mismo plan o con la vigencia que decidas— y se la instalas igual que la
primera. La caducada deja de dar acceso, pero **los datos del negocio no se
tocan**: al instalar la nueva vuelve todo tal y como estaba.

La caducidad se comprueba **cada vez que se abre la app**, no solo al iniciar
sesión. Una licencia que vence a mitad de jornada corta el acceso en cuanto se
vuelve a abrir; no basta con dejar la sesión abierta.

Si quieres cortar en una fecha exacta, emite con el modo **«un día concreto»**:
la licencia funciona hasta el final de ese día y deja de validar al siguiente.

---

## 5. Vender: chuletas y documentos

### Chuletas en la wiki

**Wiki → Chuletas de Synkra** instala ocho fichas: diferencias entre planes,
objeciones y respuestas, guion de la demo de 20 minutos, precios y hasta dónde
bajar, registro de jornada (qué se puede decir y qué no), pasos de instalación,
preguntas técnicas frecuentes y cómo llevar las renovaciones.

Se pueden reinstalar cuando quieras: se reconocen por una clave interna, así
que se **actualizan en lugar de duplicarse**. Ojo: si has editado una chuleta a
mano, reinstalar la sobrescribe. Las notas que hayas creado tú no se tocan.

El buscador de la wiki mira también dentro del texto, así que buscar
«esencial» o «permanencia» te lleva a la ficha correcta.

### Documentos imprimibles

Desde **Licencias → Documentos para vender**. Se abren en una ventana aparte;
el botón lanza el diálogo del sistema, donde «Guardar como PDF» está a un clic.
Funcionan sin conexión y sin ninguna librería de PDF.

| Documento | Para qué |
|---|---|
| **Tarifa y comparativa** | La hoja que dejas encima de la mesa: precios, matriz de módulos plan por plan y para quién es cada uno |
| **Presupuesto** | Personalizado para un negocio: plan, extras desglosados línea a línea, descuento y total del pago único |
| **Contrato de compra** | El que se firma. Se rellena en la propia ventana y luego se imprime |

La tarifa y la propuesta se generan **desde el catálogo de planes**. Si creas o
editas un plan, la hoja impresa lo refleja sin tocar nada.

### El contrato editable

No es un PDF con formulario, es algo más práctico: el documento se abre y los
huecos en amarillo (NIF, domicilio, representante, IBAN, localidad, plazos y
condiciones particulares) se rellenan **haciendo clic encima y escribiendo**.
Al imprimir, los recuadros desaparecen y sale un documento limpio.

Lo que ya sabemos viene puesto: nombre del cliente, dirección, plan,
dispositivos, precio total con sus extras, fecha de entrega, hasta cuándo llega
el soporte incluido y la lista de módulos.

El texto **cambia según la modalidad del plan**. En un plan de compra dice que
la licencia es perpetua, que el mantenimiento posterior es opcional y que si no
se contrata la aplicación sigue funcionando igual, y lleva una cláusula de
garantía y revocación en lugar de una de terminación. En un plan de
suscripción vuelven la duración, la renovación y la suspensión por impago.

Desde **Contratos**, el botón 🖨️ de cada fila genera el contrato con los datos
de ese acuerdo ya registrado.

> ⚠️ **Es una plantilla de trabajo, no un documento revisado por un abogado.**
> Antes de firmarlo con el primer cliente, que lo repase un profesional. Las
> cláusulas de protección de datos y de responsabilidad son las que más
> conviene ajustar a vuestro caso.

---

## 6. Puesta en marcha de un negocio

1. Entra como **Synkra Admin**.
2. **Negocios → Crear negocio**: rellena los datos y elige el sector.
3. Ajusta los módulos (vienen preseleccionados según el sector).
4. Al guardar se genera el código (`PELU-001`, `REST-002`…) y la cuenta de
   administración con el email que indicaste.
5. Pasa ese email al cliente: en su primer acceso crea su propia contraseña.
6. Desde su panel, en **Equipo**, da de alta al resto de personas. Cada una
   crea su contraseña la primera vez que entra.

---

## 7. Copias de seguridad

Los datos viven **solo en el dispositivo**. Si se borran los datos del navegador,
se desinstala la app o se restablece la tablet, se pierden.

**Ajustes → Copia de seguridad → Exportar copia** descarga un JSON con todo el
sistema. Recomendación: hacerlo semanalmente y guardarlo fuera de la tablet.

Para restaurar, **Restaurar copia** y selecciona el archivo. Reemplaza todos los
datos actuales del dispositivo, así que pide confirmación antes.

---

## 8. Publicar una versión nueva

1. Sube los archivos modificados al hosting.
2. Sube el número de `VERSION` en `sw.js` (por ejemplo `synkraos-v2.0.1`).

Ese cambio es lo que invalida la caché anterior. Sin él, las tablets seguirán
usando la versión antigua indefinidamente.

Las tablets recogerán la actualización la próxima vez que abran la app con
conexión. Los datos de negocio no se tocan: el modelo aplica migraciones
automáticas cuando cambia el esquema.

---

## 9. Problemas frecuentes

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

---

## 10. Instalar fuera de España (Guinea Ecuatorial)

Los dos primeros clientes están en Malabo y en Bata. Esto es lo que cambia.

### Lo que juega a favor

**El español es lengua oficial**, así que la aplicación ya está en su idioma sin
traducir nada. Y sobre todo: **el modo sin conexión deja de ser un extra y pasa
a ser la razón de compra.** Donde la línea es cara e irregular y hay cortes de
luz, un programa que vive en la tablet y no en una web vale mucho más que aquí.

Empieza la demo por ahí: quita el wifi y sigue trabajando delante de ellos.

### El NAS: no lo pongas en España

Un NAS en tu casa sirviendo a dispositivos en Guinea es mala idea. Cada consulta
cruzaría un enlace intercontinental, con la latencia y los cortes que eso trae,
y el día que se caiga la línea el cliente se queda sin nada.

**No hace falta.** La aplicación está construida para funcionar sola en cada
dispositivo: no necesita el NAS para nada del día a día. Si más adelante quieres
sincronizar los dispositivos entre sí, la caja tiene que estar **en el local del
cliente**, en su propia red, no a 5.000 km.

### Lo que sí hay que llevar

- Un **SAI** (batería) para el router y la tablet de mostrador. Las tablets y
  los móviles ya llevan batería propia, y aquí eso es una ventaja enorme: un
  corte de luz no para el negocio.
- Los **dispositivos desde España** salen mejor de precio, pero pasan aduana.
  Pregunta antes qué se paga y **déjalo escrito en el contrato**, o lo pagas tú.

### Dinero

La moneda es el **franco CFA de África Central (XAF)**, con cambio fijo:
**1 € = 655,957 XAF**. Al no fluctuar, puedes dar el precio en euros y convertir;
pon las dos cifras en el presupuesto.

Las transferencias internacionales son lentas y llevan comisión: **acuerda el
medio de pago antes de viajar**, no cuando ya estás allí.

### Legal: la chuleta de España NO vale

El registro de jornada del RD-ley 8/2019 y el RGPD son normativa española y
europea. En Guinea Ecuatorial rige su propia legislación laboral.

**Nunca vendas el fichaje diciendo «es obligatorio por ley».** Véndelo por lo
que hace: saber quién entra, a qué hora y cuántas horas lleva cada uno al mes.
Si preguntan por su obligación legal, que lo consulten con su asesor allí.

### Soporte a distancia

No vas a poder pasarte por el local, así que la instalación cambia:

- Deja **más formación hecha** y un manual impreso en el sitio.
- Enseña la copia de seguridad a **dos personas**, no a una.
- Nombra **un responsable en el cliente** que sea tu contacto único.
- Emite la licencia **con mucho margen**. Quedarte sin licencia a 5.000 km y sin
  buena conexión es el peor escenario posible.
- No prometas soporte presencial ni sustituir un aparato roto en 48 horas.
