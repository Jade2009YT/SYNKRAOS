# Probar SynkraOS en tu iPhone o iPad con Xcode

Para **probar en tus propios aparatos no hacen falta los 99 €/año**. Apple deja
instalar en los tuyos con una cuenta gratuita. Lo que cuesta dinero es
repartirla a otras personas.

| | Cuenta gratuita | De pago (99 €/año) |
|---|---|---|
| Instalar en TUS aparatos | sí | sí |
| Cuánto dura instalada | **7 días** | un año |
| Cuántas apps a la vez | 3 | sin límite |
| Dársela a un cliente | no | sí |

Los siete días son lo que más molesta: pasada esa semana la app deja de abrir
y hay que volver a instalarla desde Xcode. Para probar está bien; para dejarle
la tablet a un cliente, no.

---

## Lo que necesitas

- **Un Mac.** Xcode solo existe para macOS y no hay forma de saltárselo. Si no
  tienes, salta al final de este documento: hay otro camino sin Mac ni Xcode.
- **Xcode**, gratis en la App Store del Mac (son unos 7 GB).
- **Un Apple ID.** El tuyo de siempre vale.
- **El cable** para conectar el iPhone al Mac la primera vez.

---

## Lo más cómodo: el simulador, sin cable y sin caducidad

Antes de enredar con el iPhone físico: **Xcode trae un iPhone y un iPad de
mentira dentro**. Para eso no hace falta ni Apple ID, ni cable, ni firmar
nada — y **no caduca a los siete días**.

```bash
npm install
npm run ios
```

En Xcode, arriba, donde se elige el aparato, escoge cualquier **iPhone 15** o
**iPad Pro** de la lista de simuladores. Play. Se abre una ventana con un
iPhone dentro y la aplicación funcionando.

Para el 90 % de lo que hay que mirar —que las pantallas quepan, que los
botones se alcancen con el pulgar, que la letra se lea, que el teclado no
tape el campo— el simulador vale igual y se tiene en un minuto.

**Lo que el simulador NO puede enseñarte**, y por lo que en algún momento hay
que pasar al aparato de verdad:

- **Face ID y Touch ID** reales. El simulador los finge desde *Features →
  Face ID*: sirve para ver la pantalla, no para probar el chip.
- **La cámara**: el simulador no tiene, así que escanear un albarán no se
  puede probar ahí.
- **El GPS** de verdad (se puede fingir una posición fija, nada más).
- **Cómo va de rápido.** El simulador usa el procesador del Mac, que es mucho
  mejor que el de cualquier tablet: ahí todo va suave aunque no lo esté.

O sea: el simulador para el día a día, y el iPhone conectado cuando toque
probar cámara, huella o velocidad.

---

## Paso a paso

### 1. Preparar el proyecto

Desde la carpeta del proyecto, en el Mac:

```bash
npm install
npm run ios
```

Eso hace tres cosas: construye la aplicación, la copia dentro del proyecto de
iOS y abre Xcode. **Construye siempre antes de copiar**, así que lo que acabas
de tocar es lo que vas a ver en el móvil — y no una versión de hace tres
semanas, que es el error clásico.

### 2. Poner tu cuenta (solo la primera vez)

En Xcode, en la columna de la izquierda, pulsa **App** (lo de arriba del todo,
con el icono azul) → pestaña **Signing & Capabilities**.

1. Marca **Automatically manage signing**.
2. En **Team**, despliega → **Add an Account…** → entra con tu Apple ID.
3. Vuelve a **Team** y elige el que aparece como *(Personal Team)*.

Si sale un error rojo diciendo que el identificador ya está cogido, cambia
**Bundle Identifier** de `es.synkra.os` a `es.synkra.os.tuNombre`. Ese
identificador tiene que ser único en todo el mundo y alguien puede haber
registrado el mismo.

### 3. Elegir el aparato y darle al play

1. Conecta el iPhone al Mac con el cable. Desbloquéalo y acepta **Confiar en
   este ordenador**.
2. Arriba, donde pone el nombre del simulador, elige tu iPhone.
3. Pulsa el botón de **play** (▶).

### 4. El paso que no viene en ningún sitio

La primera vez la app se instala pero **no abre**, y Xcode dice algo de
*untrusted developer*. Es normal y se arregla en el propio iPhone:

**Ajustes → General → VPN y gestión de dispositivos → tu Apple ID → Confiar.**

Ahora sí abre.

---

## Qué probar cuando la tengas dentro

Estas cuatro son las que solo se pueden comprobar en un aparato de verdad, y
son justo las que **acaban de arreglarse**: al proyecto le faltaban los cuatro
permisos del sistema, y sin ellos iOS no da error — **cierra la aplicación en
el acto**, sin dejar rastro de por qué.

1. **Ubicación** · Ajustes → Dispositivos → ver un aparato en el mapa. Tiene
   que salir el aviso de «SynkraOS quiere usar tu ubicación».
2. **Cámara** · Inventario → escanear un albarán.
3. **Face ID** · Ajustes → Bloqueo del aparato → registrar.
4. **Sin conexión** · pon el móvil en modo avión y cobra una venta. Tiene que
   funcionar igual: es el argumento de venta entero.

Si alguna cierra la aplicación de golpe, es que falta un permiso en
`ios/App/App/Info.plist`. Ahí están los cuatro, con el texto que ve la persona.

---

## Cuando cambies algo del código

```bash
npm run ios
```

Y al play otra vez en Xcode. No hace falta volver a configurar nada.

---

## Y en el propio Mac, sin iPhone de por medio

Tres formas, de menos a más:

**1. En el navegador, que es como se trabaja día a día:**

```bash
./abrir.sh
```

Levanta un servidor local y abre el navegador. Dos segundos. Se sirve por
`localhost` y no como archivo suelto a propósito: el navegador solo considera
«contexto seguro» a localhost y a https, y sin eso no funcionan ni el cifrado
de las contraseñas ni la instalación como aplicación.

**2. Como aplicación de escritorio del Mac**, con su icono en el Dock:

```bash
npm install
node build.mjs
npx tauri build --bundles dmg
```

Sale un `.dmg` en `src-tauri/target/release/bundle/`. El flujo de GitHub solo
genera el de Windows, así que este hay que pedirlo a mano con `--bundles`.
macOS avisará de que el desarrollador no está identificado: se abre con clic
derecho → Abrir.

**3. Editando el código.** Vale cualquier editor —VS Code va perfecto— porque
esto es JavaScript, HTML y CSS sin compilar nada. Guardas, recargas el
navegador, y ya está: no hay ningún paso de compilación que esperar.

Para tocar la parte de iOS (permisos, iconos, pantalla de arranque) sí hace
falta Xcode, porque son archivos suyos.

---

## Si no tienes Mac

Entonces Xcode no es una opción — no la hay, ni de pago.

Pero para **probar** no lo necesitas: abre la aplicación en **Safari** desde el
iPhone y añádela a la pantalla de inicio (Compartir → Añadir a pantalla de
inicio). Sale a pantalla completa, con su icono, funciona sin conexión y
**no caduca a los siete días**.

Lo único que pierdes por ese camino es el depurador de Xcode. Para ver si algo
se rompe en un iPhone, Safari te vale igual — y encima es como lo van a usar
tus clientes de verdad. Está explicado en **[INSTALAR-APP.md](INSTALAR-APP.md)**.
