# Conectar el NAS · guía completa

Cómo conectar el NAS de tu casa con los locales de los clientes, sin abrir la
puerta a medio mundo. Léelo entero antes de tocar el router.

---

## Lo primero: NO abras puertos en el router

Es la tentación evidente («tengo la IP pública, redirijo el puerto y ya»), y es
justo lo que **no** hay que hacer.

Un NAS con un puerto abierto a internet lo encuentra un escáner automático en
cuestión de horas. No es una posibilidad teórica: hay campañas de ransomware
que se dedican exactamente a eso, entran, cifran los 16 TB y piden rescate. Si
además dentro hay datos de menores de un colegio, el problema deja de ser
técnico.

**Regla:** el NAS no debe tener ningún puerto abierto desde fuera. Ni el 8787,
ni el 5000 del panel, ni el 22. Ninguno.

Lo que sigue consigue lo mismo que abrir puertos, pero sin abrirlos.

---

## Entender las tres direcciones que tienes

Es la parte que suele liar. Hay **tres** cosas distintas:

| Dirección | Ejemplo | Para qué sirve | Quién la usa |
|---|---|---|---|
| **IP local del PC del cliente** (en Guinea) | `192.168.1.50` | Que las tablets del colegio hablen con su servidor | Las tablets, en Ajustes → Sincronización |
| **IP local de tu NAS** (en tu casa) | `192.168.1.20` | Llegar al NAS estando en tu casa | Tú, desde tu casa |
| **IP pública de tu casa** | `88.12.x.x` | Lo que ve internet de tu casa | **Nadie. No la vas a usar.** |

Dos avisos sobre la IP pública:

1. **Casi seguro que cambia.** Los routers domésticos reciben una IP dinámica:
   hoy es una y en un reinicio es otra. Si la pones fija en la configuración,
   un día deja de funcionar y no sabrás por qué.
2. **Puede que ni sea tuya.** Muchos operadores usan CGNAT: tu «IP pública» la
   compartes con otros clientes y no puedes recibir conexiones aunque quieras.

Por eso la solución no pasa por la IP pública.

---

## La solución: una VPN entre los locales y tu NAS

Una VPN crea una **red privada propia** entre tus aparatos, por encima de
internet. Cada uno recibe una dirección fija que solo existe dentro de esa red,
y todo lo que viaja va cifrado. Para el servidor de SynkraOS es como si el NAS
estuviera en la habitación de al lado.

Ventajas para tu caso concreto:

- **Cero puertos abiertos.** Ni en tu router ni en el del cliente.
- **Da igual la IP pública**, que cambie, y funciona con CGNAT.
- **Direcciones fijas** que nunca cambian, así que la configuración no se rompe.
- **Cifrado** de extremo a extremo, así que la clave del respaldo deja de viajar
  en claro.
- Si te roban el PC del colegio, **echas ese aparato de la red** desde el móvil
  y deja de tener acceso al NAS al instante.

### Cuál usar: Tailscale

Recomiendo **Tailscale** (es WireGuard por debajo, que es el estándar moderno):
es gratis hasta 100 dispositivos, se instala en 5 minutos y no hay que
configurar nada del router.

Alternativa si prefieres no depender de nadie: **WireGuard** a pelo. Más
control, bastante más trabajo, y sigue necesitando un puerto abierto o un
servidor con IP fija. Para tres locales, Tailscale es la elección sensata.

---

## Montarlo, paso a paso

### 1 · Crear la cuenta

En [tailscale.com](https://tailscale.com), cuenta gratuita. Usa un correo de
Synkra, no personal, y **activa la verificación en dos pasos**: esa cuenta es la
llave de toda tu red.

- [ ] Hecho

### 2 · Instalar en el NAS

Synology y QNAP lo tienen en su tienda de aplicaciones («Tailscale»). Se instala,
se abre y se inicia sesión con tu cuenta.

Al terminar, el NAS aparece en tu panel de Tailscale con una dirección tipo
`100.x.y.z`. **Apunta esa dirección**: es la que usarás en la configuración.

- [ ] Hecho · dirección del NAS: `100.___.___.___`

### 3 · Fijar la dirección del NAS

En el panel de Tailscale, entra en el NAS → **Disable key expiry**. Sin esto, la
sesión caduca a los meses y el respaldo deja de funcionar un día cualquiera sin
avisar.

- [ ] Hecho

### 4 · Instalar en el PC de cada cliente

En el mini-PC de Guinea que hace de servidor, instala Tailscale y entra con la
misma cuenta. Desactívale también la caducidad.

Truco: para no compartir tu contraseña, en el panel genera una **auth key**
(Settings → Keys) y úsala para dar de alta el equipo. Así el cliente nunca
toca tu cuenta.

- [ ] Hecho en el colegio
- [ ] Hecho en la clínica

### 5 · Comprobar que se ven

Desde el PC del cliente:

```bash
ping 100.x.y.z          # la dirección del NAS
```

Si responde, ya está: los dos están en la misma red privada.

- [ ] Hecho

### 6 · Cerrar el NAS a todo lo demás

En Tailscale, panel → **Access controls**. Deja que los servidores de los
clientes puedan hablar **solo** con el puerto del respaldo del NAS, y nada más.
Así, aunque alguien se lleve el PC del colegio, desde ahí no se llega al panel
del NAS ni a tus carpetas.

- [ ] Hecho

---

## Configurar SynkraOS con eso

### En el NAS (recibe las copias)

```bash
DATOS=/volume1/synkra/datos \
RESPALDO_CLAVE="la-clave-larga-de-synkra" \
node synkra-server.mjs
```

El NAS **solo recibe**: no lleva `CLAVE_LOCAL` porque ninguna tablet se
sincroniza contra él.

### En el PC de cada cliente (manda las copias)

```bash
DATOS=/home/synkra/datos \
CLAVE_LOCAL="la-clave-de-las-tablets-de-este-local" \
RESPALDO_URL="http://100.x.y.z:8787" \
RESPALDO_CLAVE="la-clave-larga-de-synkra" \
CLAVE_CLIENTE="la-mitad-del-cliente" \
ORIGEN="colegio-santa-isabel" \
RESPALDO_CADA=1440 \
node synkra-server.mjs
```

Fíjate en `RESPALDO_URL`: apunta a la **dirección de Tailscale** del NAS, no a
tu IP pública. Si te equivocas y pones una IP pública por `http://`, el servidor
te lo dice al arrancar con un aviso enmarcado en rojo. No lo ignores.

### Las cuatro claves, y por qué son distintas

| Clave | Quién la tiene | Para qué |
|---|---|---|
| `CLAVE_LOCAL` | El cliente y sus tablets | Que solo sus tablets sincronicen. **Una distinta por local.** |
| `RESPALDO_CLAVE` | Solo Synkra (tú) | Autentica y cifra las copias hacia el NAS |
| `CLAVE_CLIENTE` | El cliente, en papel | La otra mitad del cifrado. Sin ella **ni tú** puedes abrir sus copias |
| Cuenta de Tailscale | Solo tú, con 2FA | La llave de toda la red |

Genera cada una así, y **nunca reutilices una entre clientes**:

```bash
openssl rand -base64 24
```

La razón de que `CLAVE_CLIENTE` exista: convierte «solo entro en los datos del
cliente si me da permiso» de una promesa a una imposibilidad matemática. Si un
día un cliente te pregunta si puedes leer sus datos, la respuesta es no, y es
verdad.

---

## Seguridad del NAS en sí

El NAS es donde acaba todo, así que merece su propio repaso.

- [ ] **Ningún puerto abierto** en el router hacia el NAS. Comprueba también que
      **UPnP está desactivado** en el router: si no, los aparatos se abren
      puertos solos sin que te enteres.
- [ ] **Desactiva la cuenta `admin`** por defecto y crea la tuya con otro nombre.
      Los ataques automáticos prueban `admin` primero.
- [ ] **Verificación en dos pasos** en la cuenta del NAS.
- [ ] **Bloqueo automático de IP** tras varios intentos fallidos (Synology:
      Panel de control → Seguridad → Cuenta).
- [ ] **Actualizaciones automáticas** del sistema del NAS activadas. La mayoría
      de los desastres son por fallos ya parcheados hace meses.
- [ ] **Carpeta compartida cifrada** para `synkra/`, y guarda esa clave en tu
      gestor de contraseñas. Protege el disco si te roban el NAS físicamente.
- [ ] **Instantáneas (snapshots)** de esa carpeta, con retención de al menos 30
      días. Es lo que te salva de un ransomware: vuelves al día anterior.
- [ ] **RAID no es una copia de seguridad.** Protege de que se rompa un disco,
      no de un borrado ni de un cifrado malicioso. Para eso están las
      instantáneas y, si puedes, un disco externo que conectas una vez al mes y
      desconectas (lo que no está enchufado no lo cifra nadie).

---

## Conectividad, pensando en Guinea

La línea allí se va, y eso ya está contemplado, pero conviene que sepas cómo:

- **Las tablets nunca dependen del NAS.** Hablan con el PC del local por la wifi
  interna. Aunque el colegio se quede sin internet una semana, siguen
  sincronizando entre ellas. El NAS solo recibe copias.
- **Si falla un envío al NAS, se reintenta a los 30 minutos**, no al día
  siguiente. Con una línea que va y viene, esperar 24 h significaba quedarse sin
  copia de ese día.
- **Solo se manda lo que cambió.** Si una sección no ha cambiado desde la última
  copia, no se reenvía. En vacaciones no gasta datos.
- **Sube `RESPALDO_CADA` si la línea es mala.** Por defecto es una vez al día
  (`1440` minutos). Si el colegio tiene buena línea de madrugada, prográmalo a
  esa hora en vez de dejarlo al azar del arranque.
- **Un SAI (batería) en el PC del local** vale más que cualquier ajuste. Un
  corte de luz a media escritura es el único caso que el software no puede
  arreglar solo.
- **Pon el PC del local con IP fija** en su red (reserva por DHCP en el router),
  para que las tablets no pierdan de vista el servidor cuando se reinicie el
  router.

---

## Cómo comprobar que todo va bien

Una vez al mes, cinco minutos:

1. En el NAS, mira que hay copias recientes:
   ```
   datos/respaldos/<origen>/<negocio>/     ← los .json de cada sección
   datos/respaldos/<origen>/<negocio>/historico/   ← el histórico fechado
   ```
   La fecha del archivo suelto debe ser de ayer o de hoy.

2. Haz una restauración de prueba **de una sección**, a una carpeta aparte:
   ```bash
   node restaurar.mjs --listar /volume1/synkra/datos/respaldos
   ```
   Una copia que nunca has probado a restaurar no es una copia: es una
   suposición.

3. Mira el registro del servidor del cliente. Debe decir `[respaldo] N secciones
   copiadas`. Si dice `sin cambios desde la última copia`, también está bien:
   significa que no había nada nuevo.

---

## Resumen en cuatro líneas

1. **No abras puertos.** Nunca.
2. **Tailscale** entre el NAS y cada PC de cliente. Gratis, 5 minutos.
3. `RESPALDO_URL` apunta a la **dirección `100.x.y.z`** del NAS, no a tu IP pública.
4. **Claves distintas por cliente**, la del cliente en papel, y snapshots en el NAS.
