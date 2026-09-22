# Instalar SynkraOS como aplicación

Sí, es una aplicación de verdad: con su icono, sin barra de navegador y
funcionando sin conexión. No hace falta Play Store ni App Store.

---

## Cómo se generan

**No compilas nada en tu ordenador.** Cada vez que subes cambios a GitHub, se
generan solos los instaladores.

Para recogerlos:

1. Entra en tu repositorio → pestaña **Actions**.
2. Abre la ejecución más reciente de «Aplicaciones instalables».
3. Abajo, en **Artifacts**, están:
   - `SynkraOS-Android` → el archivo `.apk`
   - `SynkraOS-Windows` → el instalador `.msi`

En iPhone y iPad no hay archivo que descargar: se instala desde Safari en dos
toques. Está más abajo.

> **Antes de repartir nada a un cliente**, crea la clave de firma de Android:
> **[FIRMAR-APP.md](FIRMAR-APP.md)**. Es gratis y sin ella no podrás publicar
> actualizaciones.

Si publicas una etiqueta (`git tag v2.5.0 && git push --tags`), además se
adjuntan a la **Release**, que es un enlace público y estable: se lo mandas al
cliente por WhatsApp y se lo descarga él.

### Ojo: qué versión sale en cada caso

Esto es lo que más confunde, así que va en grande:

| Lo que subes | Lo que sale |
|---|---|
| Un commit normal (rama) | **Demo**: con el colegio de ejemplo y las 14 cuentas de prueba |
| Una etiqueta `v...` | **Producción**: limpia, sin datos ni cuentas, con el asistente |

Para probar tú, vale el de la rama. **Para entregar a un cliente, etiqueta:**

```bash
git tag v2.5.0
git push origin v2.5.0
```

> **Tu contraseña de dueño la eliges al primer acceso.** La versión de
> producción trae la cuenta con la que entras al panel global
> (`rodrigorodrigoalvaro723@gmail.com`) **sin contraseña puesta**: la primera
> vez que entres con ese correo, la app te pide crearla, no adivinarla. No hay
> ninguna contraseña de dueño escrita en el código, así que no hay nada que se
> pueda leer ni que sea igual en todas las copias. Es el mismo trato que tienen
> las cuentas de los empleados.
>
> **Solo si quieres entregar una tablet con la contraseña YA puesta** (por
> ejemplo, preparada entera antes de dársela a alguien), puedes hornearla:
>
> ```bash
> node crear-propietario.mjs      # no se ve lo que escribes; guarda solo la huella
> ```
>
> Se guarda en `propietario.json`, que **no** sube al repositorio, y
> `build.mjs --produccion` la mete en el paquete. Sin ese archivo se estrena al
> primer acceso, que es lo normal.

---

## Android · tablets y móviles

1. Copia el `.apk` a la tablet: por cable, por WhatsApp o desde el enlace de
   la Release.
2. Ábrelo desde el gestor de archivos.
3. Android avisará de que viene «de una fuente desconocida». Es normal: no
   pasa por Play Store. Toca **Ajustes → Permitir de esta fuente**.
4. Instalar. Aparece el icono de SynkraOS en el escritorio.

Se instala como cualquier aplicación: se abre a pantalla completa, sale en la
lista de aplicaciones y se puede fijar con el modo kiosco.

> **Para actualizar** basta con instalar el `.apk` nuevo encima. Los datos del
> negocio se conservan. Eso sí: el `.apk` nuevo tiene que estar firmado con la
> **misma clave** que el anterior y llevar un número de versión mayor. Ambas
> cosas las hace solo el flujo de GitHub, pero antes hay que crear la clave una
> vez: **[FIRMAR-APP.md](FIRMAR-APP.md)**. Es gratis y son diez minutos. Si lo
> dejas para después, las tablets donde ya esté instalada no aceptarán ninguna
> actualización.

---

## Windows 11 · tu centro de mandos

1. Descarga el `.msi`.
2. Doble clic → siguiente → instalar.
3. Queda en el menú Inicio, con su icono, como cualquier programa.

Windows avisará de que el editor no está verificado, porque el instalador no
está firmado con un certificado de empresa (cuestan unos 300 €/año). Se pulsa
**Más información → Ejecutar de todas formas**. Cuando tengas ingresos, comprar
el certificado quita ese aviso: los pasos están en
**[FIRMAR-APP.md](FIRMAR-APP.md)** y el flujo ya lo firma solo en cuanto añadas
el certificado a los secretos.

---

## iPhone y iPad

Sin App Store, sin pagarle nada a Apple y sin descargar ningún archivo. Son
dos toques desde Safari.

### Cómo se instala

1. Abre la dirección de la aplicación **en Safari**. Tiene que ser Safari:
   desde Chrome o desde Firefox en un iPhone **no aparece** la opción, porque
   Apple solo se lo permite a su navegador.
2. Toca el botón de **Compartir** (el cuadrado con la flecha hacia arriba, abajo
   en el centro).
3. Baja en la lista y toca **Añadir a pantalla de inicio**.
4. Ponle el nombre que quieras y toca **Añadir**.

Ya está. Queda un icono en la pantalla de inicio como cualquier otra
aplicación. Al abrirlo:

- Sale **a pantalla completa**, sin la barra de direcciones de Safari.
- Aparece en el selector de aplicaciones (deslizando hacia arriba).
- **Funciona sin cobertura**: los datos están dentro del teléfono, no en la
  red. Es exactamente lo mismo que en la tablet.
- Se actualiza **sola**, sin volver a instalar nada.

Esto último es lo que la gente no espera y merece un párrafo aparte.

### Aquí las actualizaciones sí llegan solas

Con el `.apk` de Android y con el `.msi` de Windows, cuando sale una versión
nueva hay que descargar el archivo e instalarlo encima a mano.

Por este camino no. La aplicación pregunta al servidor cada seis horas si hay
algo nuevo, y si lo hay se pone al día sola al abrirla. El aviso de versión va
firmado con la clave de Synkra y se comprueba en el aparato antes de hacerle
caso, así que nadie puede colar una versión que no sea nuestra
(**[js/actualizar.js](js/actualizar.js)**).

Dicho de otra forma: **el iPhone es el aparato que menos mantenimiento pide**
de los tres, no el que más.

### Qué NO se puede hacer en un iPhone

Conviene saberlo antes de prometerle nada a un cliente:

| | Android (`.apk`) | iPhone / iPad (Safari) |
|---|---|---|
| Icono, pantalla completa, sin conexión | sí | sí |
| Actualizaciones automáticas | no, a mano | **sí** |
| Huella / cara para entrar | sí | sí (Face ID y Touch ID) |
| Imprimir tickets por Bluetooth | sí | no |
| Leer etiquetas NFC | sí | no |
| Modo kiosco (bloquear la tablet en la app) | sí | limitado (Acceso Guiado) |

Para un **puesto de cobro fijo**, la tablet Android sigue siendo lo suyo: la
impresora de tickets y el cajón se manejan desde ahí. El iPhone es para
**mirar el negocio desde fuera** —cuánto se ha vendido hoy, quién ha fichado,
qué falta de stock— y para cobrar de vez en cuando.

### Lo que había antes aquí, y por qué se ha quitado

Hasta ahora GitHub compilaba también un archivo `.ipa` en cada push. Se ha
quitado del flujo, y no por dejadez: **ese archivo no se podía instalar en
ningún iPhone**. Firmarlo exige una cuenta de desarrollador de Apple de pago
(99 €/año, todos los años), y sin firma iOS lo rechaza sin más.

O sea que cada push gastaba minutos de compilación en un runner de macOS —los
más caros de GitHub, del orden de diez veces el de Linux— para producir algo
que no servía para nada. El proyecto de Xcode sigue en `ios/` y el trabajo
está en el historial de git: el día que un cliente pague la cuenta de Apple,
se recupera tal cual.

### Probarla en TU iPhone con Xcode

Para probar en tus propios aparatos **no hacen falta los 99 €**: con un Apple
ID normal, Xcode instala en los tuyos. Dura siete días y luego hay que
reinstalar, pero para ver cómo se comporta en un iPhone de verdad vale.

El paso a paso está en **[PROBAR-EN-IPHONE.md](PROBAR-EN-IPHONE.md)**, con el
detalle que no aparece en ninguna documentación: la primera vez la aplicación
se instala pero **no abre** hasta que la autorizas desde Ajustes.

### Y las vías «sin App Store» de las que se habla

Por la normativa europea (DMA) Apple tuvo que abrir dos caminos nuevos:
distribución desde tu propia web, y tiendas alternativas tipo AltStore PAL.

Ninguna de las dos sirve aquí, por tres razones a la vez: **siguen exigiendo la
cuenta de pago**, exigen una entidad constituida en la Unión Europea, y solo
funcionan **dentro de la UE** — Guinea Ecuatorial no lo está, así que en Malabo
y en Bata no aplican de ninguna forma.

Esto lo escribo con la información que tengo y las condiciones de Apple cambian
a menudo; si algún día importa de verdad, hay que mirarlo en su web antes de
decidir nada. Pero el resumen práctico no cambia: **para iPhone, Safari.**

## ¿Y por MEGA, MediaFire o WhatsApp?

Sí, con un matiz que decide bastante. Hay dos cosas distintas:

### El archivo suelto: SÍ funciona, y mejor de lo que parece

`dist/synkraos.html` es la aplicación entera en un archivo. Se puede subir a
MEGA, mandar por WhatsApp o llevar en un pendrive. Se descarga, doble clic, y
va. Está comprobado, no supuesto:

| | |
|---|---|
| Se abre con doble clic | sí |
| Entrar con usuario y contraseña | sí (el cifrado funciona) |
| Guardar datos | sí, y sobreviven a cerrar y abrir |
| Funcionar sin internet | sí, todo está dentro del archivo |
| Sincronizar con otras tablets | sí, contra el servidor del local |

Para **enseñar la aplicación** o para un negocio de un solo aparato, esta vía
sirve perfectamente y no cuesta nada.

### Lo que esa vía NO da

1. **No se instala como aplicación.** No hay icono en el escritorio ni
   pantalla completa: se abre como una pestaña del navegador.
2. **No se actualiza sola.** Cada versión nueva hay que volver a mandarla y
   que la descarguen. Es justo lo que se quería evitar al dejar el `.apk`.
3. **En iPhone y iPad no vale.** Safari no abre archivos HTML del sistema de
   ficheros de forma útil. Ahí hace falta una dirección web sí o sí.
4. **Cuidado con tener dos copias en el mismo ordenador.** Todos los archivos
   abiertos como `file://` comparten el mismo almacén: si abres la demo y
   luego la de producción en el mismo portátil, la segunda ve los datos de la
   primera. Para hacer demostraciones, usa un navegador distinto o la ventana
   de incógnito.

### Por qué MEGA no puede servir la aplicación instalable

MEGA y MediaFire guardan archivos, no sirven páginas web: entregan el archivo
para descargar, no lo publican en una dirección. Y sin dirección con HTTPS no
hay *service worker*, que es la pieza que da el icono, la pantalla completa y
las actualizaciones automáticas.

### La alternativa que sí, y es igual de fácil

Si lo que buscabas era «subirlo a un sitio sin complicaciones», eso existe y
es gratis:

- **Netlify Drop** ([app.netlify.com/drop](https://app.netlify.com/drop)) —
  arrastras la carpeta `www-produccion` a la página y te da una dirección
  HTTPS al momento. Sin cuenta, sin tarjeta, sin configurar nada.
- **Cloudflare Pages** — lo mismo, con cuenta gratuita.

Desde ahí sí se instala como aplicación, con su icono, y se actualiza sola.
Es literalmente lo que buscabas de MEGA, pero sirviendo web de verdad.

---

## Compilarlo en tu ordenador (si alguna vez lo necesitas)

Solo hace falta si quieres probar cambios sin esperar a GitHub.

**Android** — necesita Android Studio instalado:

```bash
npm install
node build.mjs
npx cap sync android
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

**Windows** — necesita Rust y las herramientas de compilación de Visual Studio:

```bash
npm install
node build.mjs
npx tauri build
# → src-tauri/target/release/bundle/msi/
```

**iOS** — solo desde un Mac con Xcode:

```bash
npm install
node build.mjs
npx cap sync ios
npx cap open ios      # abre Xcode
```

---

## Por qué así y no una app «nativa» de cero

Dentro del `.apk` y del `.msi` va **la misma aplicación**. Eso significa:

- Un solo código que mantener. Arreglas algo una vez y sale en Android, en
  Windows y en la web.
- Lo que ya funciona sigue funcionando: el modo sin conexión, la firma con el
  dedo, la sincronización con el servidor del local.
- Sacar una versión nueva es subir un cambio, no rehacer tres programas.

Hacer tres aplicaciones nativas distintas significaría escribir el programa
tres veces y mantenerlo tres veces. Con un equipo de tres personas y clientes
que atender, eso no sale.
