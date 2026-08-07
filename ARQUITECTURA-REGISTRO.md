# El registro de operaciones

> Documento de diseño. **No está implementado.** Es el plan para cuando el
> colegio y la clínica lleven un mes estables en producción.

---

## El patrón ya se ha descubierto dos veces

Esto no es una idea nueva traída de fuera. Es algo a lo que el código ya ha
llegado solo, dos veces, cada una a base de un incendio.

**La primera fue la asistencia.** «Gana el más reciente» borraba la lista que
otro maestro acababa de pasar, porque la hoja del día la comparten todas las
clases. Hubo que escribir `absorberAsistencia` (`js/store.js:1785`) para unir
las dos versiones en vez de elegir una.

**La segunda fue el stock.** Dos aparatos descontando existencias se pisaban:
en vez de restar los dos descuentos, ganaba uno. La solución está escrita en
`js/store.js:1628`, y merece leerse entera porque es exactamente la tesis de
este documento:

> *«La solución no es elegir mejor al ganador: es no tener que elegir. Cada
> cambio de existencias se apunta como un movimiento con su propio
> identificador, y el stock es la SUMA de los movimientos. Sumar no depende
> del orden en que lleguen ni de qué reloj vaya adelantado.»*

Dos problemas distintos, en meses distintos, y **la misma solución las dos
veces**: dejar de guardar el valor y guardar los hechos que lo producen.

Este documento propone dejar de descubrirlo una vez por crisis.

---

## Lo que sigue roto

Todo lo demás. En `js/sync.js:400`, al fusionar un cambio que llega de otra
tablet:

```js
lista[indice] = registro;   // se reemplaza el REGISTRO ENTERO
```

El stock se salvó de esta línea con un parche a medida (dos líneas antes se
rescata `registro.stock` del local y luego se recalcula sumando el libro).
Nada más está a salvo.

**Se pierden ediciones de campos distintos.** Ana cambia el precio de un plato,
Juan cambia el nombre del mismo plato, los dos sin cobertura. Al volver, uno
de los dos cambios desaparece. Nadie ve un error. Simplemente no está. Es el
mismo fallo que tenía el stock, en otra colección.

**Los alérgenos dependen del orden de llegada.** Si un aparato añade «gluten»
mientras otro lo quita, el resultado depende de cuál sincronice después. Ese
es el peor sitio posible para tener una carrera: quitar de menos molesta,
quitar de más manda a alguien al hospital.

Y detrás vienen clientes, mesas, citas, vehículos, órdenes: veintitantas
colecciones con el mismo modelo que ya ha fallado dos veces.

---

## La idea

Generalizar lo que ya funciona en dos sitios: dejar de guardar **el estado** y
guardar **lo que pasó**.

`moverStock` ya lo hace para las existencias. La propuesta es que sea así para
todo, con una sola pieza en vez de un parche por colección.

---

## Los cuatro tipos de dato

La clave del diseño es clasificar cada colección en uno de estos cuatro
cajones, y no inventar un quinto.

### 1. Contador — existencias, caja

La operación lleva un **incremento**, no un valor final. El estado es la suma.
Dos tablets restando 2 dejan −4. Los duplicados se descartan por `id`, así que
reenviar por una línea mala es inofensivo.

**Esto ya está hecho** para el stock (`moverStock`, `recalcularStock`, y el
apunte inicial con identificador fijo `mov_ini_<producto>` para que dos
aparatos que migren a la vez no lo cuenten dos veces). Es la prueba de que el
modelo funciona en este código, no en un artículo.

Queda por hacer para los apuntes de caja.

### 2. Campo con último-gana — `nombre`, `precio`, `teléfono`

```js
{ tipo: 'producto:campos', datos: { precio: 18.9 } }
```

Gana el reloj más alto, pero **campo a campo**, no registro a registro. El
caso de Ana y Juan sobrevive entero: uno toca `precio`, otro `nombre`, no
compiten.

**Este es el que más veces está mordiendo hoy sin que nadie se entere.**

### 3. Conjunto observado — alérgenos, zonas de sala

Un alta lleva una etiqueta única; una baja lleva las etiquetas que vio.

Con esto, **ante un alta y una baja simultáneas gana el alta**. Para alérgenos
esa es exactamente la política que quieres: ante la duda, declarar de más.

### 4. Solo añadir — `ventas`, `pedidos`, facturas, `movimientos`

Nunca se modifican. Anular no borra: se añade un apunte que compensa (ya es
así, con el motivo `anulacion`). No hay conflicto posible porque no hay nada
que pisar.

Y resulta que es literalmente lo que exige VeriFactu. El cumplimiento fiscal
deja de ser un módulo aparte y pasa a ser cómo funciona el sistema.

---

## La forma de una operación

```js
{
  id:      'op_01J8F…',        // único global, sirve para descartar duplicados
  aparato: 'tablet-sala-02',
  reloj:   [1754563380000, 7, 'tablet-sala-02'],
  negocio: 'rest_01',
  entidad: 'prd_filete',
  tipo:    'producto:campos',
  datos:   { precio: 18.9 },
  previo:  'a91c…',            // hash de la operación anterior de ESTE aparato
  hash:    '3f7d…'
}
```

`previo` + `hash` encadenan las operaciones de cada aparato. Es **la misma
estructura que ya tiene el registro de auditoría** (`semillaAuditoria`,
`hashAuditoria`, `js/store.js:1871`). No hay que inventarla: hay que
generalizarla.

---

## El reloj

Las tablets tienen la hora mal. Ya lo sabes: `js/sync.js` tiene
`fechaImposible`, `avisarDeRelojRoto` y `desfaseServidor` justamente por eso.

El reloj de una operación es un trío: `[hora corregida, contador, aparato]`.

- **Hora corregida** = hora local − `desfaseServidor` (la pieza que ya existe,
  `ahoraDeVerdad()` en `js/sync.js:89`)
- **Contador** sube cuando dos cosas caen en el mismo milisegundo
- **Aparato** desempata, para que dos dispositivos ordenen igual siempre

Al recibir una operación, el reloj local salta hacia delante si hace falta.
Así el orden respeta la causalidad aunque los relojes de pared mientan.

**Cuarentena:** una operación con hora de dentro de tres días no se aplica; se
aparta para revisar. Es extender `fechaImposible`, pero sin tirar el dato.

---

## Que no se vuelva lento

Doblar las operaciones al pintar cada pantalla sería inaceptable: pasar lista
tarda hoy 156 ms y no puede empeorar.

**Vistas materializadas.** El estado de cada entidad se guarda ya calculado,
con la marca de hasta qué operación se dobló. Las operaciones nuevas se
aplican encima. Si algo llega desordenado se recalcula **esa entidad**, no la
base entera.

Es lo que ya hace `recalcularStock`, pero sin rehacer todos los productos en
cada sincronización.

---

## Que no crezca sin fin

- Cada N operaciones se escribe una foto del estado de la entidad.
- Lo anterior a una foto se **archiva** en un almacén frío. No se borra.
- **Nunca se archiva** lo fiscal: ventas, facturas, caja, auditoría.
  Hay obligación legal de conservar la cadena durante años.
- Lo operativo (ajustes de stock viejos, estado de mesas) se archiva a los
  90 días.

El almacén aguantó 71.400 registros en las pruebas de carga. Las operaciones
tendrán más volumen: por eso la foto se decide el primer día, no cuando duela.

---

## Sincronizar por una línea mala

Cada aparato lleva la cuenta de qué ha visto de cada otro:

```js
{ 'tablet-sala-02': 1523, 'tablet-cocina-01': 891 }
```

Sincronizar es «mando mi cuenta, dame lo que me falta». Se transmiten
operaciones de unos cientos de bytes, no documentos enteros. Se corta a medias
y se reanuda. Se reenvía dos veces y no pasa nada.

Sobre la conexión que hay en Malabo, eso no es una optimización: es la
diferencia entre que sincronice o no.

---

## Cómo se llega desde lo que hay

Cuatro fases. Se puede parar en cualquiera.

### Fase 0 · Génesis y doble escritura

Por cada entidad existente se emite una operación `snapshot:inicial` con su
estado actual, anclada a la cabeza de la cadena de auditoría de hoy. Ese es el
puente entre los datos viejos y el registro.

A partir de ahí cada cambio escribe **las dos cosas**: el estado como hoy, y
una operación. Nadie lee el registro todavía.

Riesgo para el cliente: cero. Reversible borrando una tabla.

### Fase 1 · Modo sombra, para medir

Se marca cada vez que la fusión **descarta** un registro cuyo `updatedAt` está
a menos de unos minutos del que entra: eso es, casi seguro, una edición
concurrente que se está perdiendo hoy en silencio.

No se cambia nada. Solo se cuenta.

Esta fase es la que nadie tiene paciencia para hacer y la más valiosa: durante
unas semanas te dice **con datos del colegio y la clínica** cuántos cambios se
pierden de verdad. Ahora mismo eso lo estoy suponiendo yo, y ya me he
equivocado una vez en este documento dando el stock por roto cuando ya estaba
arreglado.

### Fase 2 · Productos y clientes, campo a campo. Alérgenos, como conjunto

Lo que más muerde y lo más grave, por ese orden. Con bandera para volver atrás.

### Fase 3 · El resto, colección a colección

`asistencias` y `movimientos` salen casi gratis: ya están en el modelo bueno,
solo hay que reexpresarlos con la pieza común y retirar los dos parches a
medida.

---

## Lo que esto NO arregla

**1. Una tablet que miente.** La cadena de hashes detecta que alguien
*modificó el pasado*. No que un aparato *invente el presente*. Arreglarlo pide
firmas por dispositivo y una raíz de confianza. Para tu escenario real —un
empleado tocando la caja, no un adversario con recursos— probablemente no
compensa.

**2. Un reloj muy desviado.** El reloj híbrido conserva la causalidad, pero
para los campos de último-gana una tablet tres días adelantada sigue ganando
cuando no debe. La cuarentena lo reduce; no lo elimina.

**3. Los conflictos de criterio.** Dos camareros cobrando la misma mesa
converge a «existen los dos cobros». Técnicamente correcto, comercialmente un
desastre. **Converger no es decidir.** Sigue haciendo falta una pantalla que
avise «esta mesa la cobró Ana hace 30 segundos». Eso es trabajo de producto y
no lo regala ninguna arquitectura.

**4. Es invisible.** Durante semanas el cliente no ve una función nueva.

---

## Cómo se prueba

Las 16 baterías actuales son la red que hace esto asumible. Falta una prueba
de un tipo que no hay:

**Prueba de convergencia por generación.** Se generan operaciones al azar, se
aplican **en órdenes distintos** en varias réplicas simuladas, y se exige que
todas acaben en el mismo estado exacto. Cientos de veces, con semillas
distintas.

Esa es *la* prueba de un sistema así. Si converge en mil órdenes aleatorios,
converge en el servicio del sábado.

---

## Cuánto cuesta

Menos de lo que costaba hace un mes, porque el stock y la asistencia ya están
hechos: son dos de los cuatro cajones, resueltos y en producción.

Queda la pieza común, el reloj, las vistas, la compactación, el protocolo, y
migrar las colecciones que siguen con el modelo viejo. **Del orden de cuatro a
siete semanas**, y la mitad es retirar parches a medida, no escribir cosas
nuevas.

---

## Por qué Last.app no puede copiarlo

No es que no sepan. Es que su arquitectura asume que **el servidor arbitra**.
Con 1.500 clientes en producción, pasarse a local-first no es una función que
priorizan: es rehacer el producto.

Tú puedes porque tienes 11.000 líneas y dos clientes. Es la única ventana en
que algo así se puede hacer, y se está cerrando.

---

## Cuándo

**No ahora.** El colegio y la clínica arrancan. Tocar el almacén justo antes
del primer despliegue real es la forma clásica de arruinar los dos.

Cuando lleven un mes estables. Ese mes, además, la Fase 1 te dará números
reales en vez de suposiciones.
