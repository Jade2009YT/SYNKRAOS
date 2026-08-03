# El NAS Asustor, paso a paso

Tu NAS lleva **ADM** (Asustor Data Master), no DSM. Los menús se llaman
distinto a los de Synology, así que esta es la versión buena para ti.

> **Antes de nada, lee esto:** el NAS **no debe tener ningún puerto abierto en
> el router**. Un NAS asomado a internet lo encuentra un escáner automático en
> horas, y hay campañas de ransomware dedicadas exactamente a eso. Cómo
> conectarlo sin abrir nada: **[CONECTAR-NAS.md](CONECTAR-NAS.md)**.

---

## Qué papel juega el NAS

No sirve el día a día de ningún cliente. Eso lo hace el mini-PC que está en su
local. El NAS **solo recibe copias cifradas** y las guarda con su histórico.

```
  Tablets del colegio  →  mini-PC del colegio  →  ·····  →  TU NAS
     (wifi del local)      (el que trabaja)      (VPN)     (el que guarda)
```

Si el colegio se inunda, le roban el equipo o alguien borra media base de
datos, lo que te salva está aquí.

Y una consecuencia importante: **el NAS no puede leer lo que guarda**. Las
copias van cifradas con dos mitades de llave, y la del cliente no la tienes.
Eso no es un defecto, es la razón por la que puedes mirar a un cliente a la
cara y decirle que no puedes abrir sus datos.

---

## Por qué con Docker y no instalando Node a pelo

En ADM puedes instalar Node desde App Central, pero:

- **El arranque automático es frágil.** ADM no tiene un gestor de servicios en
  el que apoyarse como el `systemd` de un Linux normal, así que hay que
  inventarse un script de arranque que se rompe en cada actualización.
- **Una actualización de ADM puede cambiarte la versión de Node** y dejarte el
  servidor tirado sin avisar.

Con Docker, el contenedor se levanta solo al encender el NAS (incluso después
de un corte de luz), y lleva su Node dentro. Es menos trabajo y aguanta más.

---

## Paso 1 · Crear la carpeta

En ADM: **Access Control → Shared Folders → Create**.

- Nombre: `synkra`
- **Encrypt this shared folder**: **no**. Déjalo sin marcar.

> **Por qué no, aunque suene raro viniendo de mí.** Las carpetas cifradas de
> ADM **no se montan solas al arrancar**: hay que ir a meter la clave a mano
> después de cada reinicio. Y eso choca de frente con el Paso 7, que es el que
> de verdad importa: tras un corte de luz el contenedor arrancaría solo,
> apuntando a una carpeta que todavía no existe, y se pondría a recibir copias
> en el sitio equivocado. Sin avisar. Te enterarías el día que necesitaras
> restaurar.
>
> Y no pierdes nada, porque **las copias ya llegan cifradas de extremo a
> extremo** con las dos mitades de llave. Quien te robe el NAS físicamente se
> lleva un disco lleno de ruido igual. El cifrado de ADM aquí no añade
> protección real: solo añade una forma de que el respaldo falle en silencio.
>
> Si aun así la quieres cifrada, es tu decisión, pero entonces **el Paso 7 deja
> de ser opcional en el sentido de «ya lo haré»**: tienes que montar la carpeta
> a mano cada vez que el NAS se reinicie, y comprobarlo.

> **Que sea una carpeta compartida, no una dentro de «User Homes».** Es fácil
> equivocarse porque desde el File Explorer las dos se ven igual, pero una
> carpeta personal está cerrada a su dueño — el contenedor corre con un usuario
> sin privilegios y no podría escribir — y además desaparece contigo el día que
> renombres o borres la cuenta. Los respaldos del colegio y de la clínica no
> pueden colgar de un usuario.

**Confirma la ruta real antes de seguir**, porque el stack la lleva escrita.
Click derecho sobre la carpeta → **Propiedades**, o mira la barra de ruta:

```
/volume1/synkra
```

Si el NAS tiene más de un volumen puede salir `/volume2/synkra`. Sea cual sea,
esa es la que va en las dos líneas de `volumes:` del stack.

Dentro se creará sola esta estructura, no la hagas tú:

```
/volume1/synkra/
└── datos/
    └── respaldos/
        └── colegio-santa-isabel/
            └── COLE-001/
                ├── colegio.json     ← la copia MÁS NUEVA
                ├── equipo.json
                └── historico/       ← todas las anteriores, por fecha
                    └── colegio/
                        ├── 2026-08-01T02-00-00-000Z.json
                        └── 2026-08-02T02-00-00-000Z.json
```

**[ ] Hecho** · Ruta real: `/volume1/synkra` ☐ o `_______________`

---

## Paso 2 · Instalar Docker

**App Central** → busca **«Docker Engine»** → Instalar.

Instala también **Portainer** si quieres verlo todo con ratón en vez de por
consola. No es obligatorio, pero ayuda a saber si el servidor está vivo.

**[ ] Docker Engine instalado**

---

## Paso 3 · Tu usuario y el acceso por consola

Esto va **antes** de tocar nada más, y en este orden exacto. La cuenta `admin`
que trae el NAS de fábrica es la primera que prueban los ataques automáticos,
así que hay que jubilarla — pero solo **después** de tener otra que funcione.

### 3a · Crear tu usuario

> **¿Ya tienes un usuario tuyo en el NAS?** Entonces úsalo, no crees otro.
> Sáltate este apartado y ve directo al **3c**: `sudo whoami` te dirá en un
> segundo si sirve. Solo hay una excepción — si tu usuario se llama
> literalmente `admin`, ese es el de fábrica y no vale: crea uno con otro
> nombre siguiendo lo de abajo.

**Access Control → Local Users → Add**

- **Nombre:** `alvaro` (cualquiera menos `admin`, `root` o `nas`)
- **Contraseña:** larga, del gestor de contraseñas
- **Grupos:** marca **`administrators`** ← sin esto no podrás entrar por SSH
- **Carpetas compartidas:** a `synkra` dale **Read & Write**

### 3b · Encender SSH

**Services → Terminal** → marca **Enable SSH service**. Puerto 22.

### 3c · Comprobar que tu usuario sirve

Desde tu ordenador:

```bash
ssh alvaro@192.168.1.XX     # la IP local de tu NAS
sudo whoami                 # tiene que responder exactamente: root
```

Si `sudo whoami` dice `root`, tu usuario vale para todo lo que viene. Si dice
otra cosa o pide una contraseña que no acepta, **no sigas**: falta el grupo
`administrators`. Vuelve a 3a.

### 3d · Qué hacer con `admin`

Aquí hay una trampa de ADM que conviene conocer antes de tocar nada.

**En muchas versiones de ADM, SSH solo lo admite la cuenta `admin` de
fábrica.** Puedes tener todos los poderes de administrador en el panel web y
aun así, al intentar entrar por SSH con tu usuario, ver esto:

```
Connection closed by 192.168.1.XX port 22
```

Fíjate en que **te cierra antes de pedirte la contraseña**: no es que la clave
esté mal, es que la cuenta no está admitida. No se arregla con grupos ni con
permisos de carpetas; es una decisión de Asustor.

**Compruébalo antes de decidir nada:**

```bash
ssh admin@192.168.1.XX      # ¿te pide contraseña?
```

| Resultado | Qué hacer |
|---|---|
| `admin` entra y tu usuario no | **Deja `admin` activa.** Es tu única consola |
| Tu usuario también entra | Puedes desactivar `admin` sin perder nada |

> **Si tienes que dejarla activa, no pasa nada — pero entonces protégela:**
> contraseña larga y única del gestor, **2FA**, ADM Defender encendido, y sobre
> todo **SSH apagado salvo cuando lo necesites** (`Services → Terminal`). Una
> cuenta `admin` con contraseña fuerte y sin SSH abierto es un objetivo mucho
> peor que una `admin` desactivada con la puerta puesta.

Tu usuario sigue siendo el que usas para el día a día en el panel web. `admin`
queda como llave de emergencia, guardada y con la puerta cerrada.

> Cuando termines de montarlo todo, **vuelve al 3b y desactiva SSH**. Vuelves a
> encenderlo el día que lo necesites, que son cinco segundos.

**[ ] Sé cuál de mis cuentas entra por SSH** · **[ ] `admin` con 2FA y clave fuerte**
**[ ] SSH apagado cuando no lo uso**

---

## Paso 4 · Copiar el servidor al NAS

Desde tu ordenador, en la carpeta del proyecto:

```bash
scp -r servidor alvaro@192.168.1.XX:/volume1/synkra/
```

Si no tienes `scp` a mano, sirve igual copiar la carpeta `servidor/` a la
carpeta compartida por red (File Explorer → `\\192.168.1.XX\synkra`).

**[ ] La carpeta `servidor` está en el NAS**

---

## Paso 5 · Generar la clave de Synkra

Esta clave la comparten el NAS y el servidor de cada local. Es la que
autentica y cifra las copias.

En tu ordenador (o por SSH en el NAS):

```bash
openssl rand -base64 24
```

Sale algo como `k9Xr2mQvT8pLwN4eZs7Bj1Yh`. **Esa clave:**

- Va en tu gestor de contraseñas.
- Va **también en papel**, en un sobre, en tu casa. Si pierdes el gestor y el
  NAS a la vez, sin ese papel las copias son ruido.
- **No** se manda por WhatsApp ni por correo.

**[ ] Generada** · **[ ] En el gestor** · **[ ] En papel**

---

## Paso 6 · Configurar y arrancar

Por SSH, en el NAS:

```bash
cd /volume1/synkra/servidor
cp ejemplo.env .env
vi .env          # o nano, si lo tienes
```

Rellena `.env`:

```
RESPALDO_CLAVE=k9Xr2mQvT8pLwN4eZs7Bj1Yh     ← la que acabas de generar
CARPETA_DATOS=/volume1/synkra/datos
PUERTO=8787
RESPALDO_GUARDAR_DIAS=0
MAX_CUERPO_MB=64
```

Y lo levantas:

```bash
docker compose up -d
```

La primera vez tarda un par de minutos en descargar Node. Después:

```bash
docker compose logs -f
```

Tienes que ver el banner de SynkraOS y **«Modo receptor de respaldos: activo»**.

También verás un aviso enmarcado diciendo que falta `CLAVE_LOCAL`. **Es
correcto y esperado**: esa clave es para que las tablets sincronicen, y contra
el NAS no sincroniza ninguna tablet. El NAS solo recibe copias.

**[ ] Arranca** · **[ ] Dice «receptor de respaldos: activo»**

---

## Pasos 4 a 6, con el ratón (alternativa a la consola)

Si prefieres no pelearte con la consola, los pasos 4, 5 y 6 se pueden hacer
enteros desde la interfaz. Es la misma configuración; cambia solo cómo se la
das al NAS.

### A · Subir el servidor

**ADM → File Explorer** → entra en `synkra` → arrastra ahí la carpeta
`servidor/` de tu ordenador. Sustituye al `scp` del Paso 4.

### B · Generar la clave sin consola

En **PowerShell** de Windows:

```powershell
$b = New-Object byte[] 24
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
[Convert]::ToBase64String($b)
```

> No uses un generador de contraseñas cualquiera de internet ni te la inventes
> de cabeza: esta clave es lo único que separa tus copias de las de un
> desconocido. Esa orden usa el generador criptográfico de Windows.

Al gestor de contraseñas **y en papel**, como en el Paso 5.

### C · Levantar el contenedor

**Portainer → Stacks → Add stack → Web editor**

- Nombre: `synkra`
- Pega el contenido de **[portainer-stack.yml](portainer-stack.yml)**
- Abajo, en **Environment variables → Add an environment variable**:
  `RESPALDO_CLAVE` = la clave que acabas de generar
- **Deploy the stack**

> **Por qué un archivo distinto del `docker-compose.yml`:** el editor de
> Portainer no puede construir imágenes, porque no ve los archivos del NAS. El
> `portainer-stack.yml` no construye nada — usa la imagen oficial de Node y le
> monta el servidor desde la carpeta. Como el servidor no usa ninguna librería
> externa, no hay nada que instalar, y actualizarlo es reemplazar el `.mjs` y
> reiniciar.

Luego, en el contenedor, pestaña **Logs**: tienes que ver el banner de SynkraOS
y **«Modo receptor de respaldos: activo»**.

### Si se queja de permisos

Es lo único que no tiene botón. Si en los registros ves un error de escritura
sobre `/datos`, por SSH:

```bash
sudo chown -R 1000:1000 /volume1/synkra/datos
```

`1000` es el usuario sin privilegios con el que corre el contenedor. Después,
en Portainer, **Restart**.

**[ ] Archivos subidos** · **[ ] Clave generada** · **[ ] Stack desplegado**

---

## Paso 7 · Comprobar que sobrevive a un reinicio

Esto no te lo saltes. Es la diferencia entre un respaldo y una ilusión.

```bash
sudo reboot
```

Espera a que vuelva, entra por SSH y:

```bash
docker ps
```

Tiene que salir `synkra-nas` con estado `Up`. Si no sale, el `restart:
unless-stopped` no se aplicó: revisa que arrancaste con `docker compose up -d`
y no con `docker run` a pelo.

Si lo montaste con Portainer, vale igual con mirar el contenedor en la lista:
tiene que poner **running** sin que tú hayas tocado nada.

**[ ] Sobrevive al reinicio** ← comprobado de verdad, no supuesto

---

## Paso 8 · Cerrar el NAS al mundo

En ADM:

- **Settings → EZ Connect** → **desactivado**. Es el acceso remoto de Asustor
  y es justo lo que no queremos.
- **Settings → Network → UPnP/Port forwarding** → que no haya nada apuntando
  al NAS. Y en tu router, **UPnP desactivado**: si no, los aparatos se abren
  puertos solos sin que te enteres.
- **La cuenta `admin`**, según lo que decidieras en el Paso 3d: desactivada, o
  activa pero con contraseña fuerte, 2FA y SSH apagado.
- **SSH** (`Services → Terminal`) → **apagado**, salvo que lo estés usando.
- **ADM Defender** → activa el bloqueo automático de IP tras varios intentos
  fallidos.
- **2FA** en tu cuenta.
- **Settings → ADM Update** → actualizaciones automáticas activadas. La mayoría
  de los desastres son por fallos parcheados hace meses.

**[ ] EZ Connect apagado** · **[ ] UPnP limpio** · **[ ] ADM Defender**
**[ ] 2FA** · **[ ] Actualizaciones automáticas**

---

## Paso 9 · Que el respaldo tenga su propio respaldo

Si tu modelo lleva **Btrfs**, instala **Snapshot Center** desde App Central y
programa instantáneas diarias de `synkra`, con retención de **30 días**.

Es lo que te salva de un ransomware: vuelves al día anterior y ya está.

> **RAID no es una copia de seguridad.** Protege de que se rompa un disco, no
> de un borrado ni de un cifrado malicioso. Si puedes, ten además un disco
> externo que conectas una vez al mes y **desconectas**: lo que no está
> enchufado no lo cifra nadie.

**[ ] Instantáneas diarias, 30 días** · **[ ] Copia externa mensual**

---

## Paso 10 · Conectarlo con los locales

Ahora sí, la parte de la VPN: **[CONECTAR-NAS.md](CONECTAR-NAS.md)**.

Resumen de lo que harás allí: Tailscale en el NAS y en el mini-PC de cada
cliente, y `RESPALDO_URL` apuntando a la dirección `100.x.y.z` del NAS. Cero
puertos abiertos.

**[ ] Colegio Santa Isabel** · **[ ] Clínica Bata**

---

## Comprobación final

Cuando lleve un día funcionando:

```bash
find /volume1/synkra/datos/respaldos -name '*.json' | head -20
ls -lh /volume1/synkra/datos/respaldos/*/*/
```

Tienes que ver los `.json` de cada sección con **fecha de hoy o de ayer**, y la
carpeta `historico/` llenándose.

Y una vez al mes, cinco minutos: **restaura una sección de prueba** a una
carpeta aparte.

```bash
node restaurar.mjs --listar /volume1/synkra/datos/respaldos
```

Una copia que nunca has probado a restaurar no es una copia: es una suposición.

**[ ] Veo copias con fecha de hoy** · **[ ] He restaurado una de prueba**

---

## Lo que NO hay que hacer

- **Abrir el puerto 8787 en el router.** Nunca. Para eso está la VPN.
- **Encender EZ Connect** «para poder entrar desde fuera». Para eso está la VPN.
- **Guardar la clave del cliente** (`CLAVE_CLIENTE`) en tu NAS o en tu gestor.
  Esa la tiene él. Si la tienes tú, se acabó el argumento de que no puedes
  leer sus datos.
- **Servir el día a día de un cliente desde tu NAS.** Si la línea de Guinea se
  cae, el colegio se queda sin sistema. El servidor va en su local, siempre.
- **Dar por bueno un respaldo que no has restaurado nunca.**

---

## Si Windows deja de ver el NAS

Pasa después de actualizar a Windows 11, y asusta más de lo que es: el NAS
desaparece de «Red» en el Explorador y parece que se ha quedado incomunicado.

**No lo está.** Lo que Windows rompió es el *descubrimiento*, no la conexión:
quitó SMB1 (y con él el servicio que rellenaba esa lista), apagó los servicios
`FDResPub` y `FDPHost`, y al actualizar suele dejar la red marcada como
**Pública**, perfil en el que el descubrimiento está bloqueado a propósito.

El NAS sigue escuchando en su IP de siempre. Por IP se llega a todo:

| Para qué | Cómo | Dónde se escribe |
|---|---|---|
| Administrar ADM | `http://192.168.1.XX:8000` | Navegador |
| Ver las carpetas | `\\192.168.1.XX` | **Explorador de archivos**, no el navegador |
| Consola | `ssh usuario@192.168.1.XX` | Terminal / PowerShell |

> Las dos barras `\\` solo funcionan en el Explorador. Si metes la IP a secas
> en el navegador acabas en el servidor web del NAS, que es otra cosa.

**Que no se repita:**

1. **Fija la IP** — reserva por MAC en el router, o `Settings → Network → LAN →
   Manual`. Si el router se la cambia cada semana, vuelves al mismo sitio.
2. **Monta una unidad de red** — `Este equipo → Conectar a unidad de red` →
   `\\192.168.1.XX\synkra` → `Z:` → «Conectar de nuevo al iniciar sesión».
   Así aparece siempre, tenga Windows el descubrimiento como lo tenga.
3. **Asustor Control Center** en el PC: encuentra el NAS escaneando la red, sin
   depender de Windows.
4. Si quieres el icono de vuelta: perfil de red a **Privada**, «Detección de
   redes» activada, y en `services.msc` poner en **Automático** *Publicación de
   recurso de detección de función* y *Host de proveedor de detección de
   función*.

**Lo que NO es la solución: encender EZ Connect.** Es el fallo natural cuando
el NAS «desaparece», pero EZ Connect expone el NAS a través de internet para
resolver un problema que era solo un icono que falta. Para administrar en local
está el `:8000`, y para entrar desde fuera de casa está Tailscale (Paso 10),
que hace lo mismo sin asomar el NAS a la red.

---

## Servicios que conviene apagar

Cuantas menos cosas escuchando, menos hay que vigilar. En ADM, revisa:

- **Web Server** — si al meter `http://192.168.1.XX` en el navegador te sale una
  página de bienvenida de Asustor, lo tienes encendido. No hace falta para nada:
  SynkraOS va por el 8787 en su contenedor. `App Central → Web Server →
  desactivar`.
- **FTP**, **Rsync**, **NFS**, **WebDAV** — si no los usas, fuera.
- **UPnP / DLNA (media server)** — el NAS no es un reproductor de películas.

---

## Comandos que vas a necesitar

```bash
docker compose logs -f          # ver qué está pasando
docker compose restart          # reiniciarlo
docker compose down             # pararlo
docker compose up -d            # levantarlo
docker compose up -d --build    # tras actualizar el código del servidor
docker ps                       # ¿está vivo?
```
