# synkraos.es

Tu página web, revisada. Misma estructura y mismo aspecto: `index.html`,
`css/style.css`, `js/main.js`. Se sube igual que la tenías.

---

## Antes de subirla, tres cosas

1. **Copia tu carpeta `assets/`** aquí dentro. No la tengo, así que el
   logotipo saldrá roto hasta que la pongas. Hacen falta
   `synkra-horizontal.png` y `logo-square.png`, los mismos de siempre.

2. **Pon tu número de WhatsApp** en `js/main.js`, primera línea:

   ```js
   const WHATSAPP = '34600111222';   // prefijo + número, sin espacios ni signos
   ```

   Mientras esté vacío, el botón de WhatsApp no aparece. Es a propósito:
   prefiero que no salga a que salga y no le escriba a nadie.

3. **Haz una imagen `assets/og.png`** de 1200 × 630 px con el logotipo y la
   frase de la portada. Es la que se ve cuando alguien manda synkraos.es por
   WhatsApp. Sin ella sale un enlace pelado, y así es como te van a reenviar
   la web tus clientes.

---

## Qué he cambiado

### Los precios, fuera

Ya no aparece ninguno: ni «Desde 650 €», ni «Desde 400 €», ni «Web 100 € ·
Soporte 30 €/mes», ni el «30 €/mes» que se te había quedado escondido en una
respuesta de la FAQ.

En su lugar, la sección se llama **«Lo que te llevas»** y explica qué entra sin
decir cuánto cuesta. Y he añadido una pregunta nueva a la FAQ —*¿cuánto
cuesta?*— que responde por qué no hay tarifas, en vez de dejar al visitante con
la duda. Eso es mejor que quitar los precios y callar: la pregunta se la va a
hacer igual.

### Los tres cuadros

La sección son ahora tres bloques, en este orden:

1. **SynkraOS** — qué es el sistema: agenda, caja, inventario, personal y
   documentación en una sola aplicación, configurada por sector y funcionando
   sin conexión a internet.
2. **Dispositivos** — el cliente elige marca y modelo, y sobre el equipo no se
   aplica ningún margen comercial: se repercute el precio de compra. Lo que se
   cobra es configurarlo, bloquearlo y dejarlo funcionando.
3. **Soporte y garantía** — tres años incluidos desde la entrega. Synkra asume
   la gestión y la resolución de todo lo que sea del sistema; los equipos van
   por la garantía de su fabricante, y la incidencia con la marca la tramita
   Synkra en nombre del cliente.

La FAQ va en la misma línea: he actualizado la respuesta de «¿qué pasa si algo
falla?» con los tres años y añadido «¿me obligáis a comprar un dispositivo
concreto?».

> **Un aviso sobre la garantía del hardware.** En España, desde 2022, la
> garantía legal de un producto es de tres años y responde **quien lo vende**,
> no el fabricante. Si tú le compras la tablet al cliente y se la facturas,
> ante la ley el vendedor eres tú, aunque luego lo tramites con la marca. La
> web está redactada para no prometer de menos —dice que tramitas tú la
> incidencia—, pero si vas a facturar equipos, pregúntale a un asesor cómo
> quieres que aparezca en el contrato. Es la única frase de toda la página con
> consecuencias legales.

También he borrado del `main.js` la calculadora de precios entera (`PRICES`,
`qty`, `chgQty`, `updateTotal`, `buildEstimateMessage`…). Ya no estaba en la
página, pero el código seguía ahí y con los precios dentro: cualquiera que
abriera el archivo los veía.

### Errores que tenía

- **Dos iconos rotos.** En «Sistema de autenticación» y «Control de stock»
  había un carácter corrupto (`�`) en vez del emoji. Se veía un rombo negro.
- **`scrollTo` pisaba una función del navegador.** El `main.js` definía una
  función global llamada `scrollTo`, que es el nombre de la de mover la página
  que trae el navegador. A partir de ahí, cualquier cosa que llamara a la
  original dejaba de funcionar. Ahora los enlaces son enlaces de verdad
  (`href="#seccion"`) y el desplazamiento suave lo hace el CSS.
- **Los enlaces del menú no eran enlaces.** Eran `<a onclick>` sin `href`: no
  se podían abrir en pestaña nueva, no llegabas a ellos con el tabulador y
  Google no los seguía.
- **Las respuestas largas de la FAQ se cortaban.** Estaban limitadas a 200 px
  de alto. La FAQ es ahora `<details>`, que se abre sola sin JavaScript, la
  entiende el teclado y no corta nada.
- **Sin JavaScript, media web era invisible.** Los bloques `.reveal` empiezan
  en opacidad 0 y solo el script los enseñaba. Si fallaba, quedaban en negro
  para siempre. Ahora solo se ocultan si hay JavaScript para volver a
  enseñarlos.
- **Contraste por debajo del mínimo legible.** El gris `#555` sobre el negro
  daba 2,7 de contraste, cuando el mínimo es 4,5. Lo usabas en el titular de
  portada, en el pie y en la barra de sectores. Subidos: ahora 4,7 y 5,8.
- **El menú del móvil** no se cerraba al elegir una sección, no se cerraba con
  Escape, dejaba la página de detrás moviéndose y se quedaba colgado si girabas
  la tablet.

### Cosas que faltaban

- **Etiquetas para compartir** (Open Graph). Ahora synkraos.es mandado por
  WhatsApp sale con título, descripción e imagen.
- **Botón de WhatsApp** en el formulario. El de correo abre el programa de
  email del visitante, y en un móvil sin cuenta configurada no pasa nada de
  nada: se quedaba mirando la pantalla. Y el mensaje de «enviado» salía
  siempre, aunque no se hubiera enviado nada. Ahora dice la verdad: «se abrirá
  tu programa de correo».
- **Colegios** en los sectores y en el desplegable del formulario. Es tu primer
  cliente y no estaba.
- **Fuentes servidas desde tu propio dominio** en vez de desde Google. Carga
  antes y no se manda la IP de cada visitante a un tercero, que en Europa es
  un asunto de protección de datos.
- Enlace para saltar al contenido, marcas de foco visibles, `aria-expanded` en
  el menú y respeto por «reducir movimiento» del sistema.

### Lo que he quitado del pie

Decía: *«Proyecto personal en desarrollo. Se buscan personas interesadas.»*

Eso te está costando ventas. Una directora de colegio que lee «proyecto
personal en desarrollo» justo antes de firmar, no firma. Si quieres decir que
sois pequeños, dilo como una ventaja —«Equipo pequeño, trato directo»— pero no
en el pie de página y no con esas palabras.

---

## Lo que yo haría después

1. **Un formulario que llegue de verdad.** `mailto:` depende de que el
   visitante tenga correo configurado. Con [Formspree](https://formspree.io) o
   Netlify Forms tienes un formulario real, gratis hasta 50 mensajes al mes, y
   te llega a tu bandeja sin depender del ordenador de nadie.
2. **Enseña la aplicación.** Ahora mismo la maqueta del panel es un dibujo en
   HTML. Tres capturas reales de SynkraOS, o el vídeo del colegio, convencen
   más que cualquier texto.
3. **Un cliente contando su caso.** Cuando el colegio lleve un mes, dos frases
   suyas con nombre valen más que toda la sección de características.
4. **Aviso legal y política de privacidad.** El formulario recoge nombre,
   correo y teléfono: en España eso obliga a tener las dos páginas y una
   casilla de consentimiento. Es lo único de esta lista que además es
   obligatorio.

---

## Ojo: tienes dos webs en el repositorio

- **`sitio/`** — esta. Es la de Synkra como empresa: hardware, software, web y
  soporte, con formulario de presupuesto.
- **`web/`** — una página sola, más corta, centrada en vender SynkraOS como
  producto que se compra una vez.

Las dos funcionan, pero **publica una**. Tener dos webs distintas contando
cosas distintas confunde al que llega. Si vendes el ecosistema completo, esta;
si vendes el programa, la otra.
