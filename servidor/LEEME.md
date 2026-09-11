# Servidor de sincronización

Lo que hace que las tablets de un mismo negocio se pongan de acuerdo.

## Dónde va

**En el local del cliente**, enchufado a su router. Un mini-PC, un NAS o una
Raspberry Pi valen de sobra.

**No en internet y no en tu casa.** Tres razones:

1. Sigue funcionando aunque el local se quede sin línea exterior: la wifi
   interna no depende de internet. En Guinea Ecuatorial eso no es un detalle.
2. No cuesta una cuota mensual. Vendes la licencia una vez; un servidor en la
   nube habría que pagarlo todos los meses durante años.
3. Los datos del negocio no salen del negocio.

## Ponerlo en marcha

Hace falta Node 18 o superior, y **una clave para el local**.

```bash
CLAVE_LOCAL="la-clave-de-este-negocio" node synkra-server.mjs
```

Sin `CLAVE_LOCAL` el servidor arranca pero **no sincroniza**, y avisa por
pantalla. Es a propósito: sin clave, cualquiera conectado a la wifi del negocio
podría pedir «dame todo lo que tengas» y llevarse los nombres de los alumnos,
los teléfonos de las familias, las notas médicas y las nóminas. La wifi de un
colegio la conoce medio barrio.

Genera una así y guárdala con las del negocio:

```bash
node -e "console.log(require('crypto').randomBytes(12).toString('base64url'))"
```

Esa misma clave se pone en cada tablet: **Ajustes → Sincronización**. Es
distinta de la de los respaldos a propósito: la del local la conoce el cliente,
la de los respaldos es solo de Synkra. Si un empleado se lleva la del local, no
se lleva las copias.

Tras diez intentos con clave equivocada, esa dirección queda bloqueada quince
minutos, para que no se pueda ir probando.

Al arrancar imprime las direcciones que hay que poner en las tablets:

```
  Direcciones para poner en las tablets:
    http://192.168.1.50:8787   (eth0)
```

Opciones:

```bash
PUERTO=9000 node synkra-server.mjs           # otro puerto
DATOS=/mnt/usb/synkra node synkra-server.mjs # datos en un disco externo
```

## Que arranque solo al encender

En un Linux con systemd, `/etc/systemd/system/synkra.service`:

```ini
[Unit]
Description=SynkraOS · sincronización
After=network.target

[Service]
ExecStart=/usr/bin/node /opt/synkra/synkra-server.mjs
Environment=DATOS=/opt/synkra/datos
Restart=always
User=synkra

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now synkra
```

**Ponle IP fija al equipo** desde el router. Si cambia de dirección, las
tablets dejan de encontrarlo y hay que reconfigurarlas una a una.

## Configurar las tablets

En cada dispositivo: **Ajustes → Sincronizar con las demás tablets →
Configurar servidor**, y escribe la dirección. Comprueba la conexión antes de
guardar, así que si te equivocas te lo dice en el momento.

A partir de ahí sincroniza sola cada 45 segundos y en cuanto vuelve la
conexión. También hay un botón para forzarlo.

## Qué pasa si se cae

Nada grave, y esto es lo importante:

- Cada tablet **sigue funcionando** con sus datos.
- Los cambios se quedan **en cola** y suben solos cuando el servidor vuelve.
- En Ajustes se ve cuántos cambios hay sin subir.

## Cómo resuelve los conflictos

Si dos dispositivos tocan lo mismo, **gana el cambio más reciente**. Para casi
todo lo que hace un negocio es lo correcto: si alguien corrige el teléfono de
un cliente por segunda vez, vale la corrección buena.

Un borrado deja una **lápida**, no desaparece sin más. Sin eso, la siguiente
tablet que sincronizara devolvería a la vida lo que alguien acaba de borrar.

Dos casos NO se resuelven así, porque «gana el último» perdía datos de verdad:

- **El stock.** Dos aparatos vendiendo a la vez se pisaban: A vendía 2 y
  escribía 38, B vendía 3 y escribía 37, y el almacén perdía una de las dos
  ventas. Ahora las existencias son la **suma de los movimientos**, así que dan
  igual el orden de llegada y los relojes. Lo defiende `pruebas/stock.mjs`.
- **La asistencia.** La hoja del día la comparten todas las clases, así que la
  lista de un maestro borraba la del otro. Ahora las dos versiones **se unen**
  en vez de elegir una. Lo defiende `pruebas/asistencia.mjs`.

> **Limitación conocida.** El resto de colecciones sigue con «gana el más
> reciente» a nivel de registro entero. Dos personas editando **campos
> distintos** de la misma ficha sin cobertura pierden uno de los dos cambios,
> sin que nadie vea un error. Está analizado, con plan y con condición de
> cuándo abordarlo, en `ARQUITECTURA-REGISTRO.md`.

## Copias de seguridad

Los datos son un archivo JSON por negocio dentro de `datos/`. Cópialos donde
quieras: no hay base de datos ni nada que exportar.

Se escriben de forma atómica (a un temporal y luego se renombra), así que un
corte de luz a mitad de una escritura no deja el archivo a medias.

## Respaldo automático al NAS de Synkra

> **Si el cliente sincroniza contra Supabase, esto no le aplica** y hace falta
> otra pieza. Lo que manda las copias es este servidor, y cuando las tablets
> van contra Supabase no hay ningún servidor en el local que las mande: el NAS
> se queda vacío sin dar un solo error.
> Ahí entra [COPIA-DESDE-SUPABASE.md](COPIA-DESDE-SUPABASE.md), que hace el
> mismo envío leyendo de Supabase en vez de disco.

**Aquí es donde el NAS sí encaja.** No sirviendo el día a día del cliente, sino
guardando copias fuera del local. Si al colegio le entran a robar o se le quema
el equipo, los datos siguen vivos.

### Una sola clave, y el permiso en papel

Los jefes **no tocan el NAS**. Su único acceso a sus datos es la aplicación, y
así debe seguir: dar cuentas del NAS a cada cliente es abrir una puerta por
cliente, y cualquiera de ellas puede acabar mal.

Y una clave distinta por dueño tampoco funciona: con cuarenta clientes, cuarenta
llamadas para cuarenta claves que la mitad habrá perdido.

Entonces, ¿qué impide que abras los datos de alguien cuando te apetezca?

**Una autorización firmada.** El dueño te firma un papel que dice qué sección
autoriza, para qué y hasta cuándo. La herramienta de restauración **te obliga a
escribir su referencia** antes de abrir nada, y la deja anotada junto a la
apertura. Papel y hecho quedan enlazados.

Eso no lo comprueba un ordenador, lo comprueba un juez. Y es exactamente lo que
te cubre legalmente: si alguna vez hay que demostrar que tenías permiso, está el
papel firmado y está el registro que lo cita.

> La clave doble (`CLAVE_CLIENTE`) sigue existiendo para un cliente que la pida
> expresamente, pero **no es lo normal**. Déjala vacía salvo que un cliente
> grande quiera esa garantía extra y acepte custodiar su mitad.

### Los respaldos van troceados por secciones

No se guarda un bloque con todo, sino una carpeta por negocio y un archivo por
sección, igual que está organizada la aplicación:

```
datos/respaldos/
  taller-sevilla/
    TALL-001/
      taller.json      ← vehículos y órdenes (la copia MÁS NUEVA)
      ventas.json
      equipo.json      ← fichajes, turnos, nóminas
      clientes.json
      historico/
        taller/
          2026-07-28T02-00-00-000Z.json   ← todas las copias anteriores
          2026-07-29T02-00-00-000Z.json
          2026-07-30T02-00-00-000Z.json
        ventas/
          ...
  colegio-malabo/
    COLE-001/
      colegio.json     ← alumnos, asistencia, notas, recibos
      equipo.json
      historico/
        ...
```

El archivo suelto de cada sección es siempre **la copia más nueva**: para
restaurar «lo de ayer» no hay que buscar nada. Debajo, en `historico/`, están
todas las anteriores con la fecha en el nombre.

Ese histórico es el que salva el caso que de verdad da miedo, que no es perder
el aparato (para eso basta la última copia) sino que **alguien borre doscientos
alumnos y nadie lo note hasta la semana siguiente**. Sin histórico, para
entonces la copia buena ya estaría pisada.

Dos detalles:

- **Si una sección no ha cambiado, no se guarda otra copia.** El local manda la
  huella del contenido y el NAS la compara con la de la última: en vacaciones,
  los datos de un colegio no cambian y no tiene sentido guardar treinta copias
  idénticas.
- **Por defecto no se borra nada.** Un colegio de 500 alumnos son unos 38 MB por
  copia, así que cinco años de copias diarias son 69 GB: en un NAS de 16 TB, el
  0,4 % del disco. Si aun así hiciera falta recortar, `RESPALDO_GUARDAR_DIAS=730`
  tira las copias de más de dos años.

| Sección | Qué guarda |
|---|---|
| `agenda` | Citas, reservas y servicios |
| `ventas` | Ventas |
| `inventario` | Productos |
| `cocina` | Mesas, comandas y delivery |
| `taller` | Vehículos y órdenes |
| `colegio` | Alumnos, clases, asistencia, notas y recibos |
| `equipo` | Fichajes, turnos, ausencias, nóminas, tareas y contratos |
| `clientes` | Fichas de cliente |
| `mensajes` | Conversaciones |

**Por qué importa:** si a un taller se le pierden las órdenes, abres su archivo
`taller.json` y punto. No tocas sus ventas, ni sus nóminas, ni los datos de su
personal. Cuanto menos abres, menos riesgo corres y menos tiene que autorizarte
el cliente.

### Preparar el NAS (recibe)

```bash
RESPALDO_CLAVE="la-clave-de-synkra" node synkra-server.mjs
```

### En cada local (envía)

```bash
RESPALDO_URL="https://nas.synkra.es:8787" \
RESPALDO_CLAVE="la-clave-de-synkra" \
RESPALDO_CADA=360 \
ORIGEN="taller-sevilla" \
node synkra-server.mjs
```

### Ver qué hay respaldado

```bash
node restaurar.mjs --listar datos/respaldos
```

Sale el árbol completo con la fecha y cuántos registros tiene cada sección. No
descifra nada: solo enseña el inventario.

### Pedir el permiso por el chat (lo normal)

El cliente ya está escribiéndote por el chat para contarte su problema. Ahí
mismo le pides el permiso:

1. **Licencias → Pedir permiso por el chat.** Eliges cliente, sección y para
   qué. Se genera una referencia (`AUT-2026-400403`).
2. Al dueño le llega **en su chat**, con lo que vas a abrir escrito en claro y
   dos botones: *Autorizar y firmar* o *No autorizo*.
3. Si autoriza, **firma con el dedo** en su propia tablet. La firma queda
   guardada con su nombre y la fecha.
4. Esa referencia es la que escribes en `restaurar.mjs`.

Solo puede firmarlo la administración del negocio: un empleado ni siquiera ve
la pantalla de soporte.

Si prefieres papel (un cliente que quiere el documento físico), sigue estando
en **Licencias → Autorización en papel**.

### Abrir una sección

Con la referencia ya firmada:

```bash
node restaurar.mjs datos/respaldos/taller-sevilla/TALL-001/taller.json \
  --salida rescate.json
```

Te pedirá la referencia de la autorización, el motivo y tu clave. **Sin
referencia no abre.** Todo queda en `aperturas.log`, al lado del respaldo:

```
2026-07-28T21:03:09Z  TALL-001  taller  autorizacion:AUT-2026-004521
  Se borraron las ordenes de marzo  alvaro@portatil  2 registros
```

Borra el archivo de salida en cuanto entregues la recuperación: es el único
sitio donde los datos quedan sin cifrar.

### Lo que está comprobado

- Una copia sin clave o con clave equivocada se rechaza (401).
- Un servidor normal, sin modo receptor, no acepta copias de nadie (403).
- Una copia con la firma rota **no se guarda** (400).
- **Sin referencia de autorización, la herramienta no abre nada.**
- Al abrir una sección **solo sale esa sección**: se comprobó que el rescate
  del taller no traía ni clientes ni fichajes.
- El registro de aperturas guarda la referencia del papel y el motivo.
- Un archivo manipulado se detecta antes de intentar descifrarlo.
- Con la clave doble activada, ninguna de las dos mitades abre por separado.
- Con el NAS caído, el local **sigue funcionando** y reintenta luego.

---

## Asegurar el NAS

Dijiste que tu NAS «puede llegar a todo el mundo». Si eso es literal, es lo
primero que hay que cambiar.

### 1. Comprueba si de verdad está expuesto

Busca en tu NAS estas tres cosas y apágalas si no las necesitas:

- **QuickConnect** (Synology) o **myQNAPcloud**: publican tu NAS en internet a
  través del fabricante. Cómodo y muy expuesto.
- **UPnP** en el router: abre puertos solo, sin que te enteres.
- **Redirección de puertos** hacia el NAS, sobre todo 5000/5001 o 8080.

Para saberlo de verdad, desde fuera de tu casa (con datos del móvil) prueba a
entrar en la administración del NAS. Si entras, está expuesto.

### 2. Usa la VPN, que dices que ya tienes

Es la respuesta correcta. Con VPN, **el NAS deja de estar en internet**: solo lo
ven los dispositivos que has autorizado. Tres opciones, de más fácil a más:

| Opción | Cómo va |
|---|---|
| **Tailscale** | Se instala en el NAS y en tu portátil. No hay que tocar el router. Lo más simple con diferencia |
| **WireGuard** | Rápido y ligero, pero hay que abrir un puerto y generar claves |
| **VPN del propio NAS** | Synology y QNAP la traen. Funciona, y es la que ya tienes |

**Los servidores de los locales sí necesitan llegar al NAS** para respaldar. Con
Tailscale es trivial: metes cada mini-PC en tu red privada y ya se ven entre
ellos sin abrir un solo puerto.

### 3. Si tienes que abrir algo, abre solo esto

Si no quieres VPN, abre **únicamente** el puerto del respaldo (8787) y **jamás**
la administración del NAS. Y ponle HTTPS con un certificado, no HTTP pelado.

### 4. Cuenta de servicio con permisos mínimos

Esto sí es un buen uso de los usuarios del NAS. Crea uno **solo para el
respaldo**:

- Sin permiso de administración.
- Acceso **únicamente** a la carpeta de respaldos.
- **Sin permiso de borrado** si tu NAS lo permite.

Así, si alguien reventara el servidor de un local, no podría leer ni destruir
los respaldos de los demás clientes.

### 5. Lo demás, en diez minutos

- **Desactiva la cuenta `admin`** por defecto y usa una con otro nombre.
- **Verificación en dos pasos** en tu cuenta de administración.
- **Bloqueo automático de IP** tras varios intentos fallidos.
- **Actualizaciones automáticas** del sistema del NAS.
- **Instantáneas (snapshots)** de la carpeta de respaldos. Es lo que te salva de
  un ransomware: aunque te cifren los archivos, recuperas la foto de ayer.
- **Una copia más fuera del NAS.** Un disco USB que conectas una vez al mes y
  guardas en otro sitio. Un NAS es un solo aparato, y los aparatos se rompen.

### 6. Lo que NO debes hacer

- **Dar cuentas del NAS a los clientes.** Su acceso a sus datos es la
  aplicación, y solo la aplicación. Cada cuenta que crees es una puerta más.
- **Abrir una copia sin la autorización firmada.** Aunque sea urgente, aunque
  te lo pidan por teléfono. Que te manden el papel; tarda dos minutos.
- Usar la misma clave de Synkra para todos los clientes **y** dejarla en un
  chat. Si se filtra, con las copias en el NAS solo falta la mitad del dueño.
- Meter en el NAS la clave privada de firma de licencias. Esa no sale de tu
  ordenador y de su copia en frío.

