# SynkraOS

Aplicación web (PWA) de gestión para pequeños negocios, pensada para funcionar
en una tablet Android en modo kiosco. No necesita servidor, ni compilación, ni
dependencias: se abre `index.html` y funciona.

---

## Qué hace

Un mismo sistema sirve a tres perfiles distintos, y cada uno ve solo lo suyo:

| Perfil | Qué ve |
|---|---|
| **Synkra Admin** | Panel de la empresa, negocios, CRM, facturación, ventas, licencias, referidos, nóminas propias, alertas, wiki y actividad |
| **Administración del negocio** | Agenda, TPV, ventas, cocina, sala, delivery, inventario, clientes, servicios, equipo, turnos, tareas, ausencias, nóminas, mensajes, contratos, soporte |
| **Empleado** | Su espacio, fichaje, tareas, vacaciones, nóminas, documentos, mensajes, y los módulos operativos que le correspondan |

Cada negocio activa solo los **módulos** que necesita (citas, TPV, cocina,
delivery, inventario…). El menú se genera a partir de esos módulos, así que una
peluquería nunca ve la pantalla de mesas y un restaurante sí.

## Módulos disponibles

| Módulo | Qué añade |
|---|---|
| `appointments` | Citas (o reservas en restaurantes) y catálogo de servicios |
| `sales` | Registro de ventas y cierre diario en CSV |
| `pos` | Caja / TPV con cobro en efectivo, tarjeta y Bizum |
| `inventory` | Inventario con avisos de stock bajo |
| `employees` | Equipo, fichajes, tareas, ausencias, nóminas y mensajes |
| `shifts` | Planificación de turnos |
| `documents` | Contratos con documento adjunto |
| `kitchen` | Mapa de sala y pantalla de cocina |
| `delivery` | Pedidos a domicilio |
| `loyalty` | Fichas de cliente y programa de puntos |
| `vehicles` | Fichas de vehículo con avisos de ITV y revisión |
| `workorders` | Presupuestos que se convierten en órdenes de reparación |
| `students` | Alumnos, clases y familias |
| `attendance` | Pasar lista día a día |
| `grades` | Notas por evaluación y boletines imprimibles |
| `tuition` | Recibos escolares por mes |
| `chat` | Soporte con el equipo de Synkra |

Al crear un negocio se preseleccionan los módulos habituales de su sector
(peluquería, restaurante, tienda, clínica, taller o colegio), y se pueden
ajustar uno a uno.

### Circuitos que atraviesan dos perfiles

Estas funciones solo tienen sentido completas, así que ambos extremos existen:

- **Vacaciones** — el empleado solicita → la administración aprueba o deniega en
  *Ausencias* → la respuesta le llega al empleado como mensaje.
- **Nóminas** — la administración las calcula a partir de los fichajes y las
  publica → el empleado las ve y descarga en *Nóminas* y *Documentos*.
- **Mensajes** — cualquiera de los dos lados puede iniciar la conversación.
  Cada persona ve únicamente sus propios hilos.
- **Tareas** — la administración reparte trabajo y sigue su avance; el empleado
  ve lo asignado y lo suyo propio.
- **Comandas** — se toman en *Sala* o en *Cocina*, avanzan de pendiente a
  preparación y a servida, y al servir la última la mesa se libera sola.
- **Órdenes de taller** — un presupuesto se aprueba, entra en taller
  (descontando recambios del stock), se termina y se factura. Al facturar se
  registra la venta, se anota la próxima revisión y el titular suma puntos.

### Verticales

Un módulo aporta una función; un **vertical** aporta el vocabulario y las
entidades propias de un sector. El de taller (`vehicles` + `workorders`) es la
referencia de cómo se construyen:

- La ficha es del **vehículo**, no del cliente: el historial sobrevive al cambio
  de dueño, y un cliente de flota puede tener varios coches.
- La **matrícula** es la identidad. No se puede repetir, y es por donde se busca.
- La **mano de obra** reutiliza `servicios` (precio = tarifa) y los **recambios**
  reutilizan `productos`. No hay colecciones nuevas para lo que ya existía.
- Los avisos de **ITV y revisión** se calculan solos y son el motivo por el que
  un taller vuelve a llamar al cliente.
- Un vehículo con órdenes en su historial **no se puede borrar**.

El de colegio (`students` + `attendance` + `grades` + `tuition`) sigue el mismo
patrón:

- La ficha es del **alumno**, no de la clase: al pasar de curso cambia de clase
  pero conserva su historial de asistencia y notas.
- Pasar lista guarda **un registro por alumno y día**, así que volver a pulsar
  corrige en lugar de duplicar. Es lo que pasa de verdad cuando alguien llega
  tarde después de que le hayan puesto falta.
- Los **profesores son `users`**, igual que cualquier empleado: fichan, tienen
  turnos y nóminas sin colecciones nuevas.
- El **aviso médico** del alumno sale al pasar lista, que es donde hace falta.
- Un alumno que se va se da de **baja, no se borra**: el histórico sigue siendo
  necesario.

Para añadir otro vertical se repite el patrón: entidades propias, reutilizar lo
genérico, y registrar las vistas con su `module`.

---

## Cómo se usa

### En tu ordenador

**Windows:** doble clic en `abrir.bat` · **macOS o Linux:** `./abrir.sh`

Levanta un servidor local y abre el navegador. Hace falta servirlo por
`localhost` (no `file://`) para que funcionen el service worker y el cifrado de
contraseñas, que requieren un contexto seguro.

También vale a mano:

```bash
python3 -m http.server 8000   # → http://localhost:8000
```

### Archivo único, para enseñarla

```bash
node build.mjs        # → dist/synkraos.html
```

Empaqueta estilos, tipografías y código en **un solo HTML** que se abre con
doble clic, sin servidor y sin conexión. Útil para una demostración en un
portátil o para llevarla en un USB. Genera además `dist/embed.html`, sin las
etiquetas envolventes, para publicadores que aportan su propio esqueleto.

### Como aplicación instalable

En cada push, GitHub genera los instaladores solo (`.github/workflows/app.yml`):

| Plataforma | Qué sale | Cómo se instala |
|---|---|---|
| **Android** | `SynkraOS.apk` | Se copia a la tablet y se abre. Sin Play Store |
| **Windows 11** | `SynkraOS.msi` | Doble clic. Queda en el menú Inicio |
| **iPhone / iPad** | nada que descargar | Safari → Compartir → Añadir a pantalla de inicio |

Dentro de los tres va **la misma aplicación**: Capacitor la envuelve para
Android, Tauri para Windows, y en iOS se instala tal cual desde Safari, así que
hay un solo código que mantener.

En iPhone no se genera ningún `.ipa` a propósito: instalarlo exigiría una
cuenta de desarrollador de Apple de pago y, por Safari, además, **las
actualizaciones llegan solas por la red**, cosa que con un `.ipa` no pasaría.
El porqué, con lo que se gana y lo que se pierde, en
[INSTALAR-APP.md](INSTALAR-APP.md).

El paso a paso está en [INSTALAR-APP.md](INSTALAR-APP.md), y la firma de cada
plataforma en [FIRMAR-APP.md](FIRMAR-APP.md). La de Android es gratuita y hay
que hacerla **antes** de entregar la app a nadie: sin ella no se pueden
publicar actualizaciones.

### Desde el navegador

1. Publica la carpeta en cualquier hosting con HTTPS (Netlify, Vercel, GitHub Pages…).
2. Abre la URL en Chrome desde la tablet.
3. Menú ⋮ → **Añadir a pantalla principal**.

Los detalles de despliegue y modo kiosco están en [DISTRIBUCION.md](DISTRIBUCION.md).

### Cuentas de demostración

La primera vez, la app genera datos de ejemplo. En la pantalla de acceso hay
botones que rellenan las credenciales directamente:

| Cuenta | Contraseña | Perfil |
|---|---|---|
| `alvaro@synkra.es` | `admin123` | Synkra Admin |
| `maria@estilomadrid.com` | `maria123` | Peluquería · Administración |
| `carlos@lacocina.com` | `carlos123` | Restaurante · Administración |
| `ana@lacocina.com` | `ana123` | Restaurante · Empleada |
| `miguel@talleresnervion.com` | `miguel123` | Taller · Administración |
| `ivan@talleresnervion.com` | `ivan123` | Taller · Mecánico |
| `direccion@colegiosantaisabel.gq` | `esperanza123` | Colegio · Dirección |
| `tomas@colegiosantaisabel.gq` | `tomas123` | Colegio · Tutor |
| `recepcion@batasalud.gq` | `pilar123` | Clínica · Dirección |

No hace falta introducir el código de negocio: se deduce del email. Solo se pide
si ese email existe en varios negocios a la vez.

---

## Cómo está organizado

```
index.html          Esqueleto: splash, acceso y contenedor de la app
manifest.json       Metadatos de la PWA
sw.js               Service worker (funcionamiento sin conexión)
css/style.css       Sistema de diseño: tokens, primitivas y componentes
js/core.js          Utilidades: DOM, formato, toasts, modales, formularios, firma
js/license.js       Licencias firmadas (ECDSA P-256)
js/store.js         Modelo de datos, persistencia y migraciones
js/auth.js          Acceso, verificación de credenciales y primer inicio
js/views.js         Registro de vistas: cada pantalla y su HTML
js/reports.js       Informes imprimibles (cierre diario, balance, facturas)
js/sync.js          Sincronización entre los dispositivos del negocio
servidor/           Servidor de sincronización, para el local del cliente,
                    y el recolector que copia de Supabase al NAS
android/            Proyecto de la app de Android (Capacitor)
ios/                Proyecto de la app de iOS (Capacitor)
src-tauri/          Proyecto de la app de Windows (Tauri)
www/                Copia de la app que se empaqueta (la genera build.mjs)
js/app.js           Arranque, navegación y manejadores de acciones
assets/             Iconos y tipografías de marca
```

### Dos decisiones que conviene conocer

**1. Nada de `onclick` en el HTML.** Todas las interacciones se declaran con
`data-action="nombre"` y se resuelven en un único listener delegado
(`S.action()`). Los identificadores viajan como datos en `data-id`, nunca
interpolados dentro de una cadena de código. Esto elimina de raíz una familia
entera de fallos y reduce la superficie de XSS.

**2. Las personas del negocio viven en una sola lista.** `data.users` contiene a
administradores y empleados, con sus datos de acceso y de RRHH juntos. Fichajes,
turnos, contratos y nóminas apuntan todos al mismo `userId`.

### Sincronización entre dispositivos

Cada dispositivo trabaja contra sus propios datos y anota los cambios
(`Store.track`). Cada 45 segundos los envía al servidor y se trae los de los
demás.

Hay **dos destinos posibles**, y la app habla igual con los dos:

| Destino | Cuándo | Dónde se documenta |
|---|---|---|
| ☁️ **Supabase** | Desde el primer día, sin montar nada en el local. La tablet en el negocio y el ordenador en casa se ven igual | [supabase/LEEME.md](supabase/LEEME.md) |
| 🏠 **Servidor del local** (`servidor/synkra-server.mjs`) | Cuando el cliente tenga NAS o mini-PC: sigue funcionando con la línea exterior caída, no cuesta cuota mensual y los datos no salen del negocio | [servidor/LEEME.md](servidor/LEEME.md) |

**Mudarse de uno a otro es cambiar un ajuste**, y lo que estuviera sin subir se
sube al nuevo, porque la cola de cambios es de la app y no del destino. Eso no
es una promesa: lo comprueba `pruebas/destinos.mjs` en cada push.

**Las copias de seguridad fuera del negocio sí cambian según el destino**, y
es la diferencia que más fácil se pasa por alto: el servidor del local manda
las suyas al NAS por su cuenta, pero con Supabase no hay servidor en el local
que las mande y el NAS se queda vacío sin dar ningún error. Esa pieza es
`servidor/recolector.mjs` —
[COPIA-DESDE-SUPABASE.md](servidor/COPIA-DESDE-SUPABASE.md).

Tres decisiones que conviene conocer:

- **Los borrados dejan una lápida.** Sin ella, el siguiente dispositivo que
  sincronizara devolvería a la vida lo que alguien acaba de borrar.
- **Lo recibido no se vuelve a anotar** en el registro de cambios. Si se
  anotara, cada dispositivo devolvería lo que acaba de recibir y la
  sincronización no pararía nunca.
- **Gana el cambio más reciente**, salvo donde eso pierde datos. Para casi
  todo es lo correcto: si dos profesores corrigen la misma ficha, vale la
  última. Dos sitios demostraron que no: el **stock**, donde dos tablets
  vendiendo a la vez se pisaban y ahora las existencias son la SUMA de los
  movimientos (`Store.moverStock`), y la **asistencia**, donde la hoja del día
  la comparten todas las clases y ahora las dos versiones se unen en vez de
  elegir una (`Store.absorberAsistencia`). Las defienden `pruebas/stock.mjs` y
  `pruebas/asistencia.mjs`.

Sin servidor configurado la aplicación funciona igual, con cada dispositivo
guardando lo suyo.

### Formularios

Los formularios no se escriben en HTML: se declaran y `S.formModal()` los
construye, valida y devuelve los valores.

```js
const values = await S.formModal({
  title: 'Nuevo producto',
  fields: [
    { name: 'nombre', label: 'Nombre', type: 'text', required: true },
    { name: 'precio', label: 'Precio (€)', type: 'number', min: 0, width: 'half' },
  ],
  submitLabel: 'Guardar',
});
if (!values) return; // el usuario canceló
```

### Añadir una pantalla nueva

1. Escribe la función que devuelve su HTML en `js/views.js`.
2. Regístrala en `registry` indicando `roles` y, si aplica, `module`.
3. Colócala en `MENU_ORDER` en la posición que quieras dentro del menú.

La navegación se genera sola a partir del registro, así que el menú nunca puede
enlazar a una pantalla que no exista.

---

## Synkra por dentro

El panel de administración no gestiona solo a los clientes: **Synkra se gestiona
con su propio producto**.

| Sección | Para qué |
|---|---|
| **Panel** | Vendido en el año, mantenimiento contratado, avisos y embudo comercial |
| **CRM** | Oportunidades con etapa e historial. Un lead ganado se convierte en negocio con un clic |
| **Facturación** | Facturas a los clientes, control de vencidas y factura imprimible con IVA |
| **Licencias** | Catálogo de planes, extras, emisión, renovación y clave de firma |
| **Ventas** | Licencias vendidas a cada cliente, mantenimiento anual y facturación |
| **Referidos** | Quién recomienda a quién y qué recompensa queda por pagar |
| **Nóminas** | Retribución del equipo de Synkra |
| **Alertas** | Licencias por vencer, facturas impagadas, clientes inactivos |
| **Wiki** | Guion de venta, objeciones, demo, precios, legal, instalación y soporte. Las chuletas se reinstalan con un botón y se actualizan sin duplicarse |

Las alertas **se calculan al vuelo**, no se almacenan: un aviso guardado se queda
obsoleto en cuanto cambia el dato que lo provocó.

## Informes

`js/reports.js` genera **cierre diario**, **balance mensual** y **facturas** como
documento imprimible, y abre el diálogo del sistema — donde "Guardar como PDF"
está a un clic, tanto en Android como en escritorio.

Para vender hay tres documentos más: **tarifa y comparativa** (matriz de módulos
plan por plan), **presupuesto** para un negocio concreto y **contrato de
compra**. Los tres se generan desde el catálogo de planes y la tabla de extras,
así que cambiar un precio cambia lo impreso sin tocar código.

El contrato es **editable antes de imprimir**: los huecos que no podemos saber
(NIF, domicilio, representante, IBAN, localidad) son regiones `contenteditable`
que se rellenan haciendo clic. Al imprimir, los recuadros desaparecen. Es un
sustituto práctico de un PDF con formulario, sin depender de ninguna librería.

No se usa ninguna librería de PDF. El código antiguo llamaba a jsPDF sin cargarla
nunca, así que fallaba siempre; incrustarla habrían sido 350 KB. Con HTML y
estilos de impresión el resultado es igual de bueno, funciona sin conexión y no
añade peso.

---

## Las piezas de la sincronización

El montaje de tablet en barra + móviles + pantalla de cocina necesita que los
dispositivos compartan datos. Estas son las piezas que lo sostienen:

- Cada registro que se crea o edita pasa por `Store.touch()`, que sella
  `updatedAt` y `updatedBy`.
- Todo cambio se anota en un **registro de salida** (`data.outbox`) con número de
  secuencia, colección, identificador y operación.
- **Los borrados dejan lápida.** Si un borrado solo quitara el registro del array,
  el siguiente dispositivo que sincronizara lo devolvería a la vida.
- `Store.pendingChanges()` da lo que falta por subir y `Store.markSynced(seq)`
  confirma hasta dónde aceptó el servidor.

Lo que queda abierto es la **política de conflictos por entidad**. Hoy hay dos
resueltas de verdad —el stock sumando movimientos y la asistencia uniendo las
dos versiones— y el resto va por «gana el más reciente» a nivel de registro
entero. Eso significa que dos personas editando campos distintos de la misma
ficha sin cobertura pierden uno de los dos cambios, sin avisar.

Generalizar la solución que ya funciona en esos dos sitios es lo que plantea
[ARQUITECTURA-REGISTRO.md](ARQUITECTURA-REGISTRO.md), con una condición escrita
en el propio documento: **no antes** de que el colegio y la clínica lleven un
mes estables.

---

## Datos y seguridad

Todo se guarda en el `localStorage` del navegador, bajo tres claves:
`synkraos_data`, `synkraos_session` y `synkraos_prefs`.

Los adjuntos (contratos, justificantes) se incrustan en los datos si pesan menos
de 0,8 MB; por encima se guarda solo el nombre y se avisa. El límite existe
porque `localStorage` ronda los 5 MB por dominio y base64 infla un 33 %.

- Las contraseñas se guardan derivadas con **PBKDF2-SHA256** (120.000
  iteraciones, sal única por usuario). Nunca en texto plano.
- La sesión guarda solo identificadores y caduca a las 12 horas.
- Los intentos de acceso fallidos se persisten: 5 fallos bloquean el email 10 minutos.
- Todo el texto se escapa al pintarlo.
- Los fichajes llevan **firma manuscrita** como prueba de presencia, guardada
  como vector (unos cientos de bytes) en lugar de imagen (18 KB).
- El acceso de cada negocio requiere una **licencia firmada** por Synkra. La
  licencia lleva dentro de la firma su plan, sus módulos, sus dispositivos y su
  caducidad, así que el plan es un límite real: la app solo enseña lo que cruza
  el filtro del negocio **y** el de la licencia. Retocar el archivo o el
  catálogo local de planes no amplía nada. El detalle operativo está en
  [DISTRIBUCION.md](DISTRIBUCION.md).

> **Aviso importante.** Una aplicación que corre entera en el navegador **no es
> un control de acceso real**: cualquiera con acceso al dispositivo y a las
> herramientas de desarrollo puede leer y modificar los datos. Las medidas
> anteriores protegen frente a la curiosidad casual, no frente a un atacante.
> Si vas a manejar datos personales de empleados o clientes en producción,
> la autenticación y el almacenamiento deben moverse a un servidor.

### Copias de seguridad

**Ajustes → Copia de seguridad → Exportar copia** descarga un JSON con todo.
Restaurarlo reemplaza los datos del dispositivo. Conviene hacerlo con
regularidad: si se borran los datos del navegador, se pierde todo.

---

## Compatibilidad

Chrome, Edge, Safari y Firefox recientes (2023 en adelante). Usa
`color-mix()`, `:has()` y `structuredClone`-free APIs modernas. En navegadores
antiguos, la app carga pero algunos colores pierden matiz.

## Soporte

rodri@synkra.es
