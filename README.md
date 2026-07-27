# SynkraOS

Aplicación web (PWA) de gestión para pequeños negocios, pensada para funcionar
en una tablet Android en modo kiosco. No necesita servidor, ni compilación, ni
dependencias: se abre `index.html` y funciona.

---

## Qué hace

Un mismo sistema sirve a tres perfiles distintos, y cada uno ve solo lo suyo:

| Perfil | Qué ve |
|---|---|
| **Synkra Admin** | Alta y baja de negocios, activación de módulos, registro de actividad, copias de seguridad |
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
| `chat` | Soporte con el equipo de Synkra |

Al crear un negocio se preseleccionan los módulos habituales de su sector
(peluquería, restaurante, tienda, clínica o taller), y se pueden ajustar uno a uno.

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

Para añadir otro vertical se repite el patrón: entidades propias, reutilizar lo
genérico, y registrar las vistas con su `module`.

---

## Cómo se usa

### En local

```bash
python3 -m http.server 8000
# abre http://localhost:8000
```

Hace falta servirlo por HTTP (no `file://`) para que funcionen el service worker
y el cifrado de contraseñas, que requieren un contexto seguro.

### En la tablet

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
- El acceso de cada negocio requiere una **licencia firmada** por Synkra. El
  detalle operativo está en [DISTRIBUCION.md](DISTRIBUCION.md).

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
