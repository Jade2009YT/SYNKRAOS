# synkraos.es

Tu página web, revisada. Misma estructura y mismo aspecto: `index.html`,
`css/style.css`, `js/main.js`. Se sube igual que la tenías.

---

## Cómo subirla

Son archivos sueltos, sin nada que compilar. Se suben tal cual al alojamiento,
a la raíz del dominio, respetando las carpetas:

```
index.html
aviso-legal.html
privacidad.html
cookies.html
robots.txt
sitemap.xml
_headers            ← cabeceras de seguridad (Netlify, Cloudflare Pages)
.htaccess           ← las mismas, para Apache/Hostinger
assets/    css/    fonts/    js/
```

`.htaccess` empieza por punto, así que en algunos gestores de archivos hay que
activar «mostrar archivos ocultos» para verlo. Si no lo subes, la web funciona
igual pero sin las cabeceras de seguridad.

Vale cualquier alojamiento estático: Netlify o Cloudflare Pages (gratis,
arrastrando la carpeta), Hostinger, o el propio NAS cuando lo tengas montado.

### Dos cosas que tienes que rellenar tú

**1. Los datos del titular — ya están.** El aviso legal identifica a Álvaro
Rodrigo como responsable, con su correo de contacto. No hace falta NIF ni
domicilio: mientras el proyecto no cobre no hay actividad económica, y la LSSI
no lo exige. **El día que se empiece a cobrar sí habrá que ampliarlo**, y la
propia página lo dice.

Queda un solo hueco marcado en rojo, en `privacidad.html`: el nombre del
servicio al que se manda el formulario. Se rellena al hacer el paso 2.

**2. La dirección del formulario.** Abre `js/main.js` y busca `const ENVIO`.
Está vacío. Para que el formulario envíe de verdad:

1. Entra en [formspree.io](https://formspree.io) y crea una cuenta gratis
   (50 mensajes al mes, de sobra para empezar).
2. Crea un formulario nuevo apuntando a tu correo.
3. Copia la dirección que te da (algo como
   `https://formspree.io/f/xxxxxxxx`) y pégala entre las comillas.

Mientras esté vacío la web funciona igual, pero abriendo el programa de correo
del visitante — que es lo de antes, con el problema de antes.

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

- **Etiquetas para compartir** (Open Graph). Ahora el enlace de synkraos.es
  sale con título, descripción e imagen en vez de pelado.
- **El formulario ya no miente.** El mensaje de «enviado» salía siempre,
  aunque `mailto:` no hubiera abierto nada. Ahora dice lo que de verdad pasa:
  «se abrirá tu programa de correo», y deja el correo a la vista para
  escribir directamente.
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

## Lo que ya no hace falta hacer

De la lista que había aquí antes, dos están hechas:

- **El formulario llega de verdad** — envía a un servicio real y solo cae en el
  correo si falla la red. Falta que pegues la dirección (arriba).
- **Aviso legal, privacidad y cookies** — hechas, con la casilla de
  consentimiento. Faltan tus datos fiscales (arriba).

Y hay tres cosas nuevas:

- **Sección «No solo apunta. Se da cuenta.»** — cuenta por fin lo que te
  diferencia: el lector de albaranes por foto, la rentabilidad por plato, la
  previsión y el plano de sala. Nada de eso salía antes en la web, y es lo más
  difícil de copiar que tienes.
- **Datos estructurados** — tus nueve preguntas frecuentes etiquetadas para que
  Google pueda enseñarlas desplegadas en los resultados, más la ficha de empresa
  y la del programa. No es contenido nuevo: es el que ya había, entendible por
  el buscador.
- **`sitemap.xml`, `robots.txt` y dirección canónica** — para que el buscador
  encuentre también las páginas legales, a las que no llega ningún enlace
  destacado.

### Lo que yo haría ahora

1. **Enseña la aplicación.** La maqueta del panel sigue siendo un dibujo en
   HTML. Tres capturas reales de SynkraOS —el plano de sala, la pantalla de
   rentabilidad y el lector de albaranes leyendo un papel de verdad— convencen
   más que cualquier texto que yo escriba.
2. **Un cliente contando su caso.** Cuando el colegio lleve un mes, dos frases
   suyas con nombre valen más que toda la sección de características.
3. **Un correo con tu dominio.** `synkraos@gmail.com` en una web que vende
   imagen profesional resta. `hola@synkraos.es` no cuesta casi nada y cambia
   cómo te lee un cliente.

### Seguridad

Lo primero, porque suele preocupar más de lo que toca: **esta web no guarda
ningún dato de ningún cliente.** No pone cookies, no usa el almacenamiento del
navegador, no carga nada de servidores ajenos y no mete texto del visitante
dentro del HTML. Lo único personal que pasa por aquí es lo que alguien escribe
en el formulario, y va directo por HTTPS al servicio de formularios.

Los datos de los negocios —sus clientes, sus ventas, su personal— **no están
aquí**. Viven dentro de SynkraOS, en los dispositivos del local. Esta web ni los
toca ni los ve.

Aun así se añaden `_headers` (Netlify, Cloudflare Pages) y `.htaccess` (Apache,
Hostinger) con las cabeceras que cierran los ataques que no dependen de lo que
guarde el sitio:

| Cabecera | Para qué |
|---|---|
| `Content-Security-Policy` | El navegador solo ejecuta lo que viene de tu dominio. Si algún día se cuela un script ajeno, se niega a ejecutarlo. |
| `Strict-Transport-Security` | Obliga a HTTPS durante un año. Sin esto, la primera visita puede ir en claro. |
| `X-Frame-Options: DENY` | Que nadie meta tu web dentro de un marco para poner botones falsos encima. |
| `X-Content-Type-Options` | El navegador no adivina tipos de archivo. |
| `Referrer-Policy` | Al salir de la web solo se manda el dominio, no la página concreta. |
| `Permissions-Policy` | Cámara, micrófono y ubicación apagados. |

Sube **los dos archivos**: cada alojamiento usa el suyo e ignora el otro. Si al
subir `.htaccess` la web da error 500, ese alojamiento no tiene los módulos de
Apache activados — bórralo y quédate con `_headers`, o pega las cabeceras en el
panel.

> **Ojo con una cosa.** Si cambias de servicio de formularios, hay que cambiar
> `formspree.io` por el nuevo en `connect-src` y `form-action` de los dos
> archivos. Si no, el formulario dejará de enviar y no dirá por qué.

**Dónde está el riesgo de verdad**, ya que preguntas: no en la web, sino en tu
bandeja de correo —ahí sí llegan nombres y teléfonos de gente que te ha
escrito— y en las tablets de los clientes. Para lo primero, verificación en dos
pasos en la cuenta. Para lo segundo, lo que ya hay: contraseñas cifradas, copias
cifradas y el registro encadenado.

### Las capturas

En `assets/capturas/` hay capturas **reales** de SynkraOS: no son montajes ni
maquetas. Se generan con `node promo/capturas.mjs`, que abre la aplicación de
verdad con los datos de ejemplo y la fotografía. Si algún día cambia el diseño
de la app, vuelve a ejecutarlo y se actualizan solas.

Van en WebP a 1880 px de ancho: pesan **257 KB entre las cuatro** en vez de los
1,4 MB que ocupaban en PNG. Importa más de lo que parece — el argumento de
venta es que esto funciona con mala conexión, y llegar con dos megas de
imágenes lo desmiente antes de que nadie lea nada.

### Una nota sobre las cookies

Comprobado: esta web **no pone ni una cookie** y no carga nada de servidores
ajenos (las tipografías van en tu propia carpeta). Por eso la política de
cookies dice exactamente eso y **no lleva banner**. No es un olvido: pedir
consentimiento donde no hay nada que consentir es un trámite decorativo. Si
algún día añades analítica, un chat o un vídeo incrustado, habrá que poner el
aviso y actualizar esa página.

## Ojo: tienes dos webs en el repositorio

- **`sitio/`** — esta. Es la de Synkra como empresa: hardware, software, web y
  soporte, con formulario de presupuesto.
- **`web/`** — una página sola, más corta, centrada en vender SynkraOS como
  producto que se compra una vez.

Las dos funcionan, pero **publica una**. Tener dos webs distintas contando
cosas distintas confunde al que llega. Si vendes el ecosistema completo, esta;
si vendes el programa, la otra.
