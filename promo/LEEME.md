# Los vídeos

Tres archivos, listos para usar. Están grabados conduciendo la aplicación de
verdad en un navegador, no montados a mano.

| Archivo | Para qué | Duración |
|---|---|---|
| `synkraos-promo-vertical.mp4` | Móvil: estados, reels, mensajes | 37 s |
| `synkraos-corto-vertical.mp4` | El corte breve, solo el golpe del apagón | 20 s |
| `synkraos-promo-horizontal.mp4` | La portada de synkraos.es | 36 s |

Todos en MP4 (H.264), que es el que traga cualquier móvil, WhatsApp, Instagram
y navegador.

---

## Lo importante: el apagón no está trucado

En el segundo 11 se le corta la conexión al navegador **de verdad**. Lo que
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
node promo/grabar.mjs vertical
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
