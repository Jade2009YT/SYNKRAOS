# Las pruebas

```bash
npm test                  # todas
npm test restaurante      # solo las que llevan «restaurante» en el nombre
node pruebas/servidor.mjs # una suelta
```

Se ejecutan solas en cada push (`.github/workflows/pruebas.yml`). El resultado
está en la pestaña **Actions** del repositorio.

---

## Qué hay

| Archivo | Qué defiende | Tarda |
|---|---|---|
| `arranque.mjs` | Que las catorce cuentas entren y que ninguna de las ~150 pantallas se quede en blanco ni suelte un error | ~2½ min |
| `asistencia.mjs` | El día a día del colegio: que actualizar una tablet no pierda listas ya pasadas, que pasar lista entera no llene el registro de sincronización y que dos maestros el mismo día no se pisen | ~20 s |
| `prevision.mjs` | Que las previsiones no mientan: compra por ritmo real y no por el mínimo escrito a mano, mediana en vez de media, y que no se opine sin muestras suficientes | ~25 s |
| `restaurante.mjs` | Que el dinero cuadre: cuentas de mesa, reparto, propinas, alérgenos y pases | ~5 s |
| `restaurante-sala.mjs` | Lo mismo, pero pulsando los botones de verdad | ~1 min |
| `movil.mjs` | Que quepa en un teléfono: recorre todas las pantallas de los seis tipos de negocio a 390 y a 320 px y avisa de lo que se sale y no se puede alcanzar | ~1½ min |
| `estres.mjs` | Hasta dónde aguanta: N tablets sincronizando a la vez contra el servidor de un local, y N clientes en el panel de Synkra. Encuentra el techo en vez de confirmar que un caso pequeño va bien | ~30 s |
| `tabletlenta.mjs` | Que aguante una tablet de 80 €: llena un colegio de 400 alumnos con un curso entero de listas, frena la CPU 6 veces y mide cada pantalla. Si algo pasa de 1,5 s, salta | ~10 s |
| `citas.mjs` | Que no se pierdan citas: recordar a los de mañana en tanda sin avisar dos veces (el fallo que arruinaría la función), y avisar de quien ha faltado antes de darle hora | ~4 s |
| `cobrar.mjs` | Que no se quede dinero sin cobrar: reclamar recibos atrasados del colegio sin agobiar a quien está en plazo, y avisar de las ITV que vencen en el taller sin repetirse | ~8 s |
| `calendario.mjs` | La agenda personal de Synkra: que sea de cada uno y no se vea la del compañero, que dar por hecho un mes de una serie no apague los demás, que un aviso suene una vez, y que el archivo para el calendario del móvil no se rompa con una coma | ~6 s |
| `supabase.mjs` | Que la app y la función de Supabase se entiendan: la ruta, las tres cabeceras, el CORS, y que la función no use tablas ni columnas que el esquema no cree. Aquí salió que la app llamaba a una función que no existe | ~8 s |
| `cuentas.mjs` | Que el personal llegue a todas las tablets: altas, bajas y la contraseña estrenada. Y que el canal de un negocio no pueda borrar cuentas de otro | ~8 s |
| `synkrasync.mjs` | Que el CRM, las facturas y la agenda de Synkra viajen entre TUS aparatos — y que no acaben en el servidor del local de un cliente, que es lo que de verdad se vigila | ~7 s |
| `soporte.mjs` | Ayudar a distancia sin colarse: que el permiso del cliente sea de verdad (se prueba el «no» tanto como el «sí»), que no valga para siempre, y que el parte de estado no lleve ni un dato del negocio | ~15 s |
| `recolector.mjs` | Que la copia de Supabase al NAS llegue **entera**: se le plantan 4.500 cambios contra el tope de 2.000 por llamada y se exige que estén los 4.500. El sobre se abre después con las dos mitades de llave. Y el modo carpeta (para un NAS de gama J que no ejecuta Node): que escriba el árbol donde restaurar lo busca y que sin el marcador del NAS montado pare en vez de escribir a ciegas | ~8 s |
| `propietario.mjs` | Que la versión que se entrega pueda llevar TU contraseña de dueño y no la del repositorio: empaqueta con un `propietario.json` propio y exige que la cuenta de por defecto —y su huella— desaparezcan del paquete | ~8 s |
| `servidor.mjs` | El servidor de respaldos en las condiciones del contenedor | ~5 s |

`ayuda.mjs` no es una prueba: es el andamio que comparten todas.

---

## Escribir una nueva

Cinco líneas. El arnés se encarga del servidor estático, del navegador, de
limpiar el almacén y de recoger los errores de JavaScript.

```js
import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');   // sin nombre, se queda en el acceso
await ir(p, 'ventas');

paso('el total del día sale bien',
  await p.evaluate(() => Store.bucket().ventas.length > 0));

sinErrores();
await cerrar();
fin();
```

El archivo se recoge solo: cualquier `.mjs` en esta carpeta que no sea
`ayuda.mjs` ni `ejecutar.mjs` entra en `npm test`.

### Dos costumbres que merecen la pena

**Pon el dato en el detalle.** Cuando algo falla en CI, ese texto es lo único
que se ve.

```js
paso('la caja cuadra', Math.abs(caja - 32.5) < 0.02, `${caja} € de 32,50 €`);
```

**Comprueba lo que le pasaría a un cliente, no lo que hace el código.** «La
mesa no se libera con deuda» dice para qué sirve la prueba; «cuentaMesa
devuelve pendiente > 0» solo dice qué hace la función, y el día que se
refactorice nadie sabrá si se puede borrar.

---

## Sobre el navegador

Se usa **Chromium**, que es lo que llevan las tablets. En este contenedor está
preinstalado; en CI lo pone `npx playwright install chromium`. Si lo tienes en
otro sitio:

```bash
CHROMIUM_PATH=/ruta/a/chrome npm test
```

Los service workers van **bloqueados** en las pruebas a propósito: si no,
servirían archivos en caché de una versión anterior y la prueba pasaría sobre
código que ya no existe.
