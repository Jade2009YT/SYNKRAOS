# Las pruebas

No hay ningún framework de pruebas de por medio (Jest, Vitest, lo que sea).
Son scripts de Node que abren un Chromium de verdad con
[Playwright](https://playwright.dev/), tocan la aplicación como la tocaría una
persona y comprueban que los números salen bien. Nada de eso es simulado: si
una prueba dice que la cuenta de una mesa cuadra, es porque `Store.cuentaMesa`
se ejecutó de verdad dentro del navegador.

## Correrlas

```bash
npm test                              # todas
node pruebas/ejecutar.mjs             # lo mismo
node pruebas/ejecutar.mjs restaurante # solo las que casan con ese trozo del nombre
node pruebas/restaurante.mjs          # una suelta, directamente
```

La primera vez hace falta el navegador:

```bash
npx playwright install chromium
```

## Qué hay

- **`ayuda.mjs`** — no es una prueba, es el andamio que usan las demás: levanta
  un servidor con el proyecto, abre el navegador, entra con una cuenta de
  demostración y da las funciones (`paso`, `sinErrores`, `fin`) para reportar
  resultados. Una prueba nueva no debería reinventar nada de esto.
- **`arranque.mjs`** — la red de seguridad. Entra con las catorce cuentas de
  demostración, recorre cada sección de su menú y exige que nada se quede en
  blanco ni suelte un error de JavaScript. No comprueba ninguna regla de
  negocio; comprueba que la aplicación entera siga en pie.
- **`restaurante.mjs`** / **`restaurante-sala.mjs`** — el módulo de
  restauración: alérgenos, pases de cocina, dividir la cuenta, impresión.
  Comprueban que el dinero cuadre — que no se pueda cobrar dos veces el mismo
  plato, que la propina no se cuele en la facturación, que una mesa no se
  libere con deuda.

## Escribir una nueva

```js
import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz'); // el nombre de la tarjeta de demo
await ir(p, 'inventario');

paso('descripción de lo que se comprueba', condicion === esperado, `detalle: ${condicion}`);

sinErrores();
await cerrar();
fin();
```

`paso` no corta la ejecución si falla — sigue con las siguientes comprobaciones
y solo al final (`fin`) decide el código de salida. Eso importa: una prueba que
para en el primer fallo esconde los tres siguientes, y en CI eso son tres
rondas más para enterarse de todo lo que hay roto.

## Por qué existen

La aplicación cobra dinero de verdad en el módulo de restauración: dividir una
cuenta, no cobrar dos veces el mismo plato, no perder la propina. Un fallo ahí
no se nota en una demo de diez minutos — lo nota el dueño el día que la caja
no cuadra, que es el peor momento posible para perder su confianza.

`.github/workflows/app.yml` y `.github/workflows/pages.yml` corren esta
carpeta entera en cada push, antes de compilar nada. Si las pruebas fallan, no
se genera el APK, ni el instalador de Windows, ni el IPA, ni se publica la
demo. Ver el job **Pruebas** en la pestaña *Actions*.
