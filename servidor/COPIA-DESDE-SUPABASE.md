# La copia de seguridad cuando se sincroniza con Supabase

> Para el montaje: **Supabase pone de acuerdo las tablets, tu Synology guarda
> el paracaídas.** Si tus clientes tienen un mini-PC en el local, esto no te
> hace falta: ese servidor ya manda sus copias solo. Ver
> [NAS-PASO-A-PASO.md](NAS-PASO-A-PASO.md).

---

## El problema que resuelve

El circuito de copias estaba escrito suponiendo que en el local del cliente
hay un mini-PC con `synkra-server.mjs`: él tiene los datos en disco, los cifra
y los empuja a tu NAS una vez al día.

**Cuando las tablets sincronizan contra Supabase, ese mini-PC no existe.** Y
entonces no hay nadie que mande nada: el NAS se queda encendido y vacío,
dando una sensación de seguridad que no es cierta.

`recolector.mjs` es esa pieza que faltaba:

```
  Tablets  →  Supabase  →  recolector.mjs  →  Tu Synology
  (el día a día)            (una vez al día)   (el paracaídas)
```

Hace de tablet contra Supabase —se baja todo lo que hay de cada negocio— y de
local contra el NAS —lo cifra y lo manda en el mismo sobre de siempre—. No
inventa formato: usa la misma pieza (`respaldo.mjs`) que abre `restaurar.mjs`,
así que una copia hecha por aquí se restaura igual que cualquier otra.

**Dónde va:** en tu ordenador o en el propio Synology. No en el local de
ningún cliente: aquí no hace falta estar cerca de nadie, solo llegar a
Supabase y al NAS.

---

## Lo que hay que saber antes

**La función de Supabase devuelve como mucho 2.000 cambios por llamada.** Un
colegio de 400 alumnos con un curso de listas pasadas tiene muchísimos más.

Por eso el recolector **pagina** hasta el final, y al terminar comprueba que
lo recogido llega hasta el contador del negocio. Si no llega, lo dice en rojo
y en mayúsculas:

```
  COLE-001     INCOMPLETO · recogido hasta 4000 de 12500
```

Y **termina con error**, sin escribir «Todo copiado». Eso importa más que el
aviso en pantalla: un cron no lee la pantalla de nadie, mira el código de
salida. Si una copia coja saliera con éxito, el registro diría que todo va
bien durante meses.

Ese aviso es el motivo de que este programa exista y no sea un `curl` en un
cron. Una copia incompleta que se cree completa es peor que no tener copia,
porque encima da tranquilidad. `pruebas/recolector.mjs` le planta 4.500
cambios en cada push y exige que estén los 4.500.

---

## Montarlo

### 1. La lista de negocios

Cada negocio tiene **su** clave, así que van en un archivo y no en variables
de entorno. Desde `servidor/`:

```bash
cp negocios.ejemplo.json negocios.json
```

Y lo rellenas con los tuyos:

```json
[
  { "id": "COLE-001", "clave": "la-del-alta_negocio", "claveCliente": "la-mitad-del-cliente" },
  { "id": "REST-001", "clave": "otra-clave-larga-y-al-azar" }
]
```

| Campo | Qué es |
|---|---|
| `id` | El código del negocio. **El mismo** que pusiste en `alta_negocio(...)` en Supabase y que la app generó al crearlo |
| `clave` | La clave del local, la del tercer argumento de `alta_negocio(...)` |
| `claveCliente` | *Opcional.* La mitad de llave que solo tiene el dueño. Si la pones, **tú solo no puedes abrir esa copia** |

> ⚠️ **Ese archivo es el más peligroso del proyecto**: con él se leen los datos
> de todos tus clientes a la vez. Está en `.gitignore` y no debe salir de tu
> ordenador. La plantilla vacía (`negocios.ejemplo.json`) sí se sube.

### 2. Probar sin mandar nada

Antes de tocar el NAS, comprueba que se baja lo que esperas:

```bash
SUPABASE_URL=https://TU-REF.supabase.co \
SUPABASE_ANON=eyJhbGci... \
node recolector.mjs --prueba
```

Te dice cuántos registros hay en cada negocio y en qué secciones, sin enviar
ni escribir nada. Si aquí sale «INCOMPLETO» o «sin datos», **no sigas**: el
problema está en Supabase, no en el NAS.

### 3. La copia de verdad

```bash
SUPABASE_URL=https://TU-REF.supabase.co \
SUPABASE_ANON=eyJhbGci... \
RESPALDO_URL=http://100.x.x.x:8787 \
RESPALDO_CLAVE=la-mitad-de-synkra \
ORIGEN=recolector-casa \
node recolector.mjs
```

| Variable | Qué es |
|---|---|
| `SUPABASE_URL` | `https://TU-REF.supabase.co` |
| `SUPABASE_ANON` | La clave `anon public` de Project Settings → API |
| `RESPALDO_URL` | La dirección de tu Synology **por la VPN**, sin abrir puertos |
| `RESPALDO_CLAVE` | La mitad de Synkra. La misma que tiene el NAS en su `.env` |
| `ORIGEN` | Un nombre para saber de dónde vino la copia. Opcional |
| `NEGOCIOS` | Ruta de la lista. Por defecto `./negocios.json` |

El NAS tiene que estar arrancado como receptor, con esa misma
`RESPALDO_CLAVE`. Eso es el paso que ya cuenta
[NAS-PASO-A-PASO.md](NAS-PASO-A-PASO.md), y no cambia.

### 4. Una vez al día, solo

En tu Mac, `crontab -e`:

```
0 3 * * *  cd /ruta/a/SYNKRAOS/servidor && /usr/local/bin/node recolector.mjs >> ~/synkra-copias.log 2>&1
```

Sale con código distinto de cero si algún negocio falló **o si alguna copia
salió incompleta**, así que si algún día quieres que te avise, el cron ya
tiene de dónde agarrarse. Si una sección concreta no entra pero las demás sí,
lo dice («a medias · 3 de 4 secciones») y cuenta el negocio como fallado: las
otras secciones se mandan igual en vez de perderse por culpa de una.

> Las claves en el `crontab` se ven con `crontab -l`. Si prefieres, ponlas en
> un `.env` junto al programa y cárgalo antes: `set -a; . ./.env; set +a`.

---

## Restaurar

Igual que cualquier otra copia, porque el sobre es el mismo:

```bash
node restaurar.mjs /volume1/synkra/datos/COLE-001/colegio/2026-09-11....json
```

Te pedirá la clave de Synkra y, si la copia se hizo con `claveCliente`,
también la del cliente. **Sin las dos no se abre**, y eso es a propósito:
convierte «solo entro si el jefe me da permiso» en una imposibilidad
matemática en vez de una promesa.

---

## Lo que esto NO resuelve

**No es una segunda sincronización.** Si Supabase se cae, las tablets siguen
trabajando cada una por su cuenta, pero no se ven entre ellas hasta que
vuelva. El NAS no las sustituye — y no debería: está a 5.000 km del colegio.

**No protege de un borrado que se sincroniza.** Si alguien borra media base
de datos en una tablet, ese borrado viaja a Supabase, y la siguiente copia
recogerá el estado ya borrado. Lo que te salva es el **histórico**: el NAS
guarda las copias fechadas (`RESPALDO_GUARDAR_DIAS=0` las guarda todas), así
que se restaura la de antes del desastre. Por eso el valor por defecto es
guardarlas todas y por eso conviene dejarlo así.

**No sabe de qué aparato salió cada cambio.** Supabase no lo devuelve, así
que en la copia ese campo va vacío en vez de inventado. Para restaurar da
igual; para investigar quién hizo qué, la pista está en el registro de
auditoría, no aquí.
