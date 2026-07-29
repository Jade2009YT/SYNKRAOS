# Los vídeos

Quince archivos, listos para usar. Están grabados conduciendo la aplicación de
verdad en un navegador, no montados a mano.

### La presentación · el bueno

| Archivo | Para qué | Duración |
|---|---|---|
| `synkraos-presentacion-1min-horizontal.mp4` | **El de un minuto**, para ponerle voz | 1:03 |
| `synkraos-presentacion-1min-vertical.mp4` | El mismo, vertical | 1:03 |
| `synkraos-presentacion-horizontal.mp4` | La versión completa | 1:37 |
| `synkraos-presentacion-vertical.mp4` | Completa, vertical | 1:37 |

El guion de voz con los tiempos exactos y las recomendaciones de música están
en [GUION-VOZ.md](GUION-VOZ.md).

Hecho con el lenguaje de las presentaciones de producto, a partir de la
referencia del concepto de Windows 12:

- **La aplicación no ocupa la pantalla.** Flota reducida, opaca y con sus
  colores de siempre, con esquinas redondeadas y sombra, sobre un degradado
  grande de la marca.
- **El fondo cambia de color por capítulos**, para avisar de que empieza otra
  idea: verde al abrir, jade en la caja, verde hondo en los sectores y casi
  negro cuando se va la luz.
- **Tipografía fina y con aire**, en la banda de arriba, fuera de la ventana.
  Nada de negrita.
- **Las frases se encadenan y se parten entre planos**: «Cobrar» … (se toca en
  el TPV) … «en dos toques».
- **Fundidos lentos, ni un destello.** La elegancia está en que no pasa nada
  brusco.

Es el que yo mandaría a un cliente y el que pondría en la portada de la web.

### Por sector · explicativo

| Archivo | Para qué | Duración |
|---|---|---|
| `synkraos-colegio-explicativo-vertical.mp4` | Para mandar a un colegio: solo sus pantallas | 52 s |

Los de restaurante, taller y peluquería se generan con un comando (abajo).

### La campaña · cuatro anuncios

Un mensaje por pieza y el mismo cierre en las cuatro, para que se reconozcan
como una familia. La tipografía entra palabra a palabra, hay destellos verdes
entre planos y la imagen se acerca despacio: un explicativo se ve tranquilo, un
anuncio tiene pulso.

| Archivo | El mensaje | Duración |
|---|---|---|
| `synkraos-anuncio-a-vertical.mp4` | **Se va la luz. La app sigue.** El más fuerte | 23 s |
| `synkraos-anuncio-a-horizontal.mp4` | El mismo, apaisado | 20 s |
| `synkraos-anuncio-b-vertical.mp4` | **Dos toques.** Cobrar, pasar lista, emitir recibos | 24 s |
| `synkraos-anuncio-c-vertical.mp4` | **Cada uno ve lo suyo.** Dirección y profesor | 21 s |
| `synkraos-anuncio-d-vertical.mp4` | **Un programa. Tu sector.** Los cuatro sectores | 33 s |

Los cortes van a intervalos regulares para que la música caiga en su sitio. Si
solo vas a usar uno, usa el **A**.

### Los largos · para explicar el producto

| Archivo | Para qué | Duración |
|---|---|---|
| `synkraos-largo-vertical.mp4` | El principal. Móvil, reuniones, mensajes | 2:00 |
| `synkraos-largo-horizontal.mp4` | El mismo, para la web y el ordenador | 2:00 |

Estructura de anuncio de producto, con capítulos rotulados:

1. **Un negocio son mil cosas** — entrada en frío, la agenda del día
2. **SynkraOS** — la marca
3. **Al abrir, lo de hoy** — el panel y la agenda
4. **Cobrar en dos toques** — un cobro de verdad en el TPV, con su ticket
5. **El stock avisa solo**
6. **Cada sector, lo suyo** — restaurante (sala y cocina), taller (órdenes y
   vehículos), colegio (alumnos, notas, recibos)
7. **Sin internet. Sin luz.** — pasar lista, corte de red, y la vuelta
8. **Cada uno ve lo suyo** — la pantalla de un empleado
9. **Tus datos** — copias cifradas y firma
10. **Tablet, móvil y ordenador** — cierre y `synkraos.es`

Están pensados para que les pongas voz encima: los rótulos dicen lo justo y
hay silencios donde encaja la locución.

### Los cortos · para enganchar

| Archivo | Para qué | Duración |
|---|---|---|
| `synkraos-promo-vertical.mp4` | Estados, reels | 37 s |
| `synkraos-corto-vertical.mp4` | Envío en frío a quien no te conoce | 20 s |
| `synkraos-promo-horizontal.mp4` | Bucle en la portada de synkraos.es | 36 s |

Todos en MP4 (H.264), que es el que traga cualquier móvil, WhatsApp, Instagram
y navegador.

---

## Lo importante: el apagón no está trucado

En los cortos (segundo 11) y en el capítulo 7 de los largos se le corta la
conexión al navegador **de verdad**. Lo que
pasa después es la aplicación reaccionando sola:

- El aviso de arriba pasa a rojo: **«Sin conexión · 5»**
- Se siguen marcando alumnos con normalidad, porque cada tablet guarda en sí
  misma
- Al devolver la conexión, el aviso vuelve a **«Al día»** él solo, después de
  sincronizar contra un servidor Synkra que está corriendo de verdad durante
  la grabación

No hay ni un fotograma retocado. Si un cliente te pregunta «¿esto es real?»,
puedes contestar que sí sin que te tiemble la voz. Es más: enséñaselo en
directo con el modo avión, que es lo mismo y en su cara.

---

## Cómo usarlos

**En la web.** El horizontal, en la portada, en bucle y sin sonido:

```html
<video src="promo.mp4" autoplay muted loop playsinline></video>
```

Los cuatro atributos hacen falta. Sin `muted` no arranca solo, y sin
`playsinline` el iPhone lo abre a pantalla completa.

**Por mensaje.** El vertical. Y si vas a mandarlo en frío a alguien que no te
conoce, mejor el corto: veinte segundos se ven enteros, treinta y siete no.

**En redes.** El vertical va bien tal cual. Si quieres ponerle música, que sea
tranquila y de fondo: el vídeo está pensado para verse **sin sonido**, todo el
mensaje va escrito en pantalla.

---

## Lo que estos vídeos no son

Son la aplicación en pantalla. No hay aula, ni manos, ni un router de verdad
apagándose. Para lo que necesitas ahora —enseñar qué hace y que aguanta sin
luz— sobra con esto.

Cuando el colegio lleve un mes funcionando, **regrábalo allí**: la tablet
colgada en la pared, una mano de verdad pasando lista, niños de fondo. Con esa
grabación y estos planos de pantalla intercalados tendrás algo que no puede
copiarte nadie, porque nadie más tiene tu colegio.

El guion completo, con los planos que faltan por rodar, está en
[VIDEO-PROMOCIONAL.md](../VIDEO-PROMOCIONAL.md).

---

## Regenerarlos

`grabar.mjs` es el guion ejecutable. Si cambias la aplicación y quieres el
vídeo al día:

```bash
node promo/grabar-presentacion.mjs horizontal   # la presentación
node promo/grabar-presentacion.mjs vertical
node promo/grabar-sector.mjs colegio           # explicativo de un sector
node promo/grabar-sector.mjs restaurante
node promo/grabar-sector.mjs taller
node promo/grabar-sector.mjs peluqueria
node promo/grabar-sector.mjs colegio --rapido   # gancho de 14 s
node promo/grabar-anuncios.mjs a          # los anuncios: a, b, c, d
node promo/grabar-anuncios.mjs a horizontal
node promo/grabar-largo.mjs vertical      # el de dos minutos
node promo/grabar-largo.mjs horizontal
node promo/grabar.mjs vertical            # los cortos
node promo/grabar.mjs vertical --corto
node promo/grabar.mjs horizontal
```

Necesita Playwright y un ffmpeg con H.264. Levanta él solo el servidor de
sincronización, así que no hay que preparar nada.

Dentro del archivo están los tiempos de cada plano por si quieres alargar
alguno o cambiar los textos.

---

## Detalles que no se ven pero están cuidados

- **Las fechas salen en español** (29/07/2026). El navegador las pinta con el
  idioma de su propia interfaz, así que hubo que arrancarlo en español; si no,
  un producto español enseñaba fechas americanas en su propio anuncio.
- **La hora es la de Malabo**, no la de Madrid.
- **El círculo del dedo** se mueve hasta el botón y lo pulsa de verdad: no es
  una animación por encima.
- **No sale ningún dato real.** Los alumnos son los de la demostración.
- **No sale el panel de Synkra**, ni precios, ni tus otros clientes.
