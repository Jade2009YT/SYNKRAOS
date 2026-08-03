# El NAS, paso a paso

> **Antes de conectar el NAS a internet, lee `CONECTAR-NAS.md`.**
> Explica por qué NO hay que abrir puertos en el router, cómo montar la VPN
> (5 minutos, gratis) y qué IP va en cada sitio. Abrir un puerto al NAS es la
> forma más rápida de acabar con los 16 TB cifrados por un ransomware.

Esto es la lista de la compra: lo que tienes que hacer tú en el NAS, en orden,
para que el día que un cliente pierda datos yo pueda devolvérselos.

Son unas dos horas la primera vez. Está escrito para **Synology (DSM 7)**, que
es lo más común; si el tuyo es QNAP o Asustor, los menús se llaman parecido y
te digo el equivalente donde cambia.

Al final de cada paso hay un **[ ]**. Ve marcándolos.

---

## Antes de nada: qué papel juega el NAS

Que quede claro, porque es lo que más se confunde:

| Dónde | Qué hace |
|---|---|
| **En el local del cliente** (mini-PC, Raspberry, portátil viejo) | Pone de acuerdo a sus tablets entre ellas. Funciona sin internet. |
| **Tu NAS, en tu casa** | Recibe una copia cifrada, una vez al día, de cada local. Es el paracaídas. |

Tu NAS **no** hace funcionar la app de nadie. Si tu NAS se apaga, en Malabo
siguen pasando lista igual. Tu NAS solo existe para el día que a alguien se le
borre algo.

Por eso da igual que Guinea esté a 5.000 km: no hace falta que la conexión sea
buena ni rápida, solo que una vez al día consiga subir un archivo pequeño. Y si
un día no lo consigue, lo reintenta al siguiente.

---

## Paso 1 · Crear la carpeta

En DSM: **Panel de control → Carpeta compartida → Crear**

- Nombre: `synkra`
- Descripción: *Respaldos cifrados de clientes*
- **Ocultar en Entorno de red**: sí
- **Cifrar esta carpeta compartida**: sí, y guarda la clave de cifrado que te da
  en tu gestor de contraseñas. Esto protege el disco si te roban el NAS físico.

Dentro se van a crear solas estas carpetas, no las hagas tú:

```
synkra/
└── datos/
    └── respaldos/
        ├── colegio-malabo/
        │   └── COLE-001/
        │       ├── colegio.json      ← alumnos, notas, asistencia, recibos
        │       ├── equipo.json       ← fichajes, turnos, nóminas
        │       ├── mensajes.json
        │       └── historico/        ← todas las copias anteriores, por fecha
        │           ├── colegio/
        │           │   ├── 2026-07-29T02-00-00-000Z.json
        │           │   └── 2026-07-30T02-00-00-000Z.json
        │           └── equipo/
        └── clinica-bata/
            └── CLIN-001/
                └── ...
```

Los archivos sueltos (`colegio.json`, `equipo.json`) son siempre **la copia más
nueva**: para restaurar lo normal no hay que buscar cuál es. La carpeta
`historico/` guarda todas las anteriores con la fecha en el nombre, y es la que
te salva si alguien borra medio colegio y no se nota hasta la semana siguiente.

No se borra ninguna copia por su cuenta: con 16 TB, cinco años de copias
diarias de un colegio de 500 alumnos son unos 69 GB, el 0,4 % del disco.

**[ ] Hecho**

---

## Paso 2 · Un usuario solo para esto

No uses tu usuario de administrador. Si algún día se filtra la contraseña del
servicio, que no se lleve por delante todo el NAS.

**Panel de control → Usuario y grupo → Crear**

- Nombre: `synkra-svc`
- Contraseña: larga y generada, guárdala en el gestor
- **Permisos:** solo *Lectura/Escritura* sobre `synkra`. **Ninguno** sobre el
  resto de carpetas compartidas.
- **Aplicaciones:** deniégale todo menos lo imprescindible. No necesita
  DSM, ni File Station, ni Photos, ni nada.
- **NO** lo metas en el grupo `administrators`.

**[ ] Hecho**

---

## Paso 3 · Instalar Node

**Centro de paquetes → busca «Node.js v20» → Instalar**

> **Si tienes un modelo de la gama J (DS223j, DS220j, DS120j…), este es tu
> único camino, y está bien que lo sea.** Esos modelos **no tienen Container
> Manager**: Synology no habilita Docker en la gama J, aunque el procesador
> sea el mismo que el del modelo sin la «j». Si buscas «Docker» o «Container
> Manager» en el Centro de Paquetes no aparecerá, y no es que esté mal
> instalado.
>
> No pierdes nada. El servidor de SynkraOS **no usa ninguna librería externa**:
> son dos archivos que solo necesitan Node. Y a diferencia de ADM, el
> **Programador de tareas de DSM sí es un gestor de arranque de verdad**
> (Paso 6), así que el servidor se levanta solo al encender igual que lo haría
> un contenedor.
>
> Tampoco te preocupe la RAM. Un DS223j trae 1 GB y este servidor se mueve en
> decenas de megas: solo recibe archivos JSON y los guarda.

Si tu modelo **sí** admite Docker y lo prefieres, tienes el
`docker-compose.yml` y el `Dockerfile` en esta misma carpeta.

Para comprobar que quedó bien, por SSH:

```bash
node --version     # tiene que decir v18 o más
```

**[ ] Hecho** · Node versión: ____________

---

## Paso 4 · Copiar el servidor

Copia la carpeta `servidor/` del proyecto a `synkra/servidor/`. Por File Station
arrastrando vale.

Tienen que quedar estos tres archivos:

```
synkra/servidor/synkra-server.mjs
synkra/servidor/restaurar.mjs
synkra/servidor/LEEME.md
```

**[ ] Hecho**

---

## Paso 5 · La clave de Synkra

Esta es **la** clave. Con ella se cifran todos los respaldos de todos los
clientes. Sin ella, esos archivos son ruido y no hay forma humana de abrirlos.

Genérala así (por SSH, o en tu ordenador):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Sale algo como `k9Lm2P...=`. Ahora:

1. **Gestor de contraseñas** (Bitwarden, 1Password, el que uses) → entrada
   nueva llamada «Clave respaldos Synkra».
2. **Una copia en papel**, en un sobre, en tu casa. Sí, en papel. Si pierdes el
   móvil y el ordenador el mismo día, esa clave es lo único que separa a tus
   clientes de perder sus datos para siempre.
3. **Nunca** en el repositorio, en WhatsApp, ni en un correo.

Si la pierdes, todos los respaldos guardados hasta ese momento quedan
inservibles. No hay recuperación, no hay soporte al que llamar. Es así a
propósito: es lo mismo que impide que nadie más los abra.

**[ ] Generada** · **[ ] En el gestor** · **[ ] En papel**

---

## Paso 6 · Arrancarlo, y que arranque solo

**Panel de control → Programador de tareas → Crear → Tarea activada**

- Tarea: `Synkra · receptor de respaldos`
- Usuario: `synkra-svc`
- Evento: **Arranque**
- Comando:

```bash
cd /volume1/synkra/servidor && \
RESPALDO_CLAVE="aquí-la-clave-del-paso-5" \
DATOS=/volume1/synkra/datos \
PUERTO=8787 \
/usr/local/bin/node synkra-server.mjs >> /volume1/synkra/servidor.log 2>&1
```

Ojo a dos cosas:

- `/volume1/` puede ser `/volume2/` en tu NAS. Míralo en File Station.
- La ruta de node la sacas con `which node` por SSH.

Dale a **Ejecutar** para arrancarlo ahora sin reiniciar. Luego mira el log:

```
Servidor Synkra escuchando en el puerto 8787
  Datos en: /volume1/synkra/datos
```

**[ ] Arranca** · **[ ] Sobrevive a un reinicio** (reinicia el NAS y compruébalo)

---

## Paso 7 · Que el NAS no esté abierto al mundo

Dijiste que tu NAS «puede llegar a todo el mundo». Eso hoy es el mayor riesgo
que tienes, más que cualquier cosa del código.

**Apaga esto:**

- **Panel de control → Acceso externo → QuickConnect** → desactivar
- **Panel de control → Acceso externo → Router** → quita todas las reglas UPnP
- En tu **router**: quita cualquier redirección de puertos al NAS que no
  reconozcas. Especialmente 5000, 5001, 22 y 445.

**Enciende esto:**

- **Panel de control → Seguridad → Cuenta** → bloqueo automático tras 5 intentos
- **Panel de control → Seguridad → Cuenta** → verificación en dos pasos para tu
  usuario de administrador
- **Centro de paquetes → VPN Server** → WireGuard o OpenVPN. Es como entras tú
  desde fuera, y no hace falta abrir nada más.

**Para que Malabo pueda enviar los respaldos**, tienes dos opciones:

| Opción | Cómo | Cuándo |
|---|---|---|
| **VPN** (recomendada) | El mini-PC del local se conecta a tu VPN y envía por dentro | Lo más seguro. Requiere que el mini-PC mantenga la VPN |
| **Proxy inverso** | DSM → Portal de aplicaciones → Proxy inverso: `respaldos.synkra.es` → `localhost:8787`, con certificado Let's Encrypt | Más simple de mantener a distancia |

El servidor habla HTTP a secas, así que si lo expones **tiene que ir detrás del
proxy inverso con certificado**, no directamente. Los datos ya van cifrados
dentro del sobre, pero el certificado evita que nadie vea siquiera quién está
respaldando qué.

Abre **un solo puerto**, el 443 del proxy inverso. Nada más.

**[ ] QuickConnect apagado** · **[ ] UPnP limpio** · **[ ] 2FA puesto**
**[ ] VPN o proxy inverso decidido**

---

## Paso 8 · Que el respaldo tenga su propio respaldo

Un respaldo que vive en un solo sitio no es un respaldo.

- **Instantáneas:** Centro de paquetes → **Snapshot Replication**. Programa una
  instantánea diaria de la carpeta `synkra`, guardando 30. Ocupan casi nada y te
  salvan de un borrado accidental o de un ransomware.
- **Copia fuera:** **Hyper Backup** a un disco USB que tengas enchufado, o a
  otro sitio. Semanal basta.

**[ ] Instantáneas diarias** · **[ ] Copia externa semanal**

---

## Paso 9 · En cada local del cliente

Esto ya no es tu NAS, es el mini-PC que dejas instalado allí. Se arranca así:

```bash
RESPALDO_URL="https://respaldos.synkra.es" \
RESPALDO_CLAVE="la-misma-clave-del-paso-5" \
ORIGEN="colegio-malabo" \
RESPALDO_CADA=1440 \
node synkra-server.mjs
```

- `ORIGEN` es la etiqueta de la carpeta en tu NAS. Ponle algo que reconozcas de
  un vistazo: `colegio-malabo`, `clinica-bata`.
- `RESPALDO_CADA=1440` son 24 horas, que es lo que pediste.
- Cada envío **sustituye** el archivo anterior de esa sección. No se acumulan
  veinte copias.

**[ ] Colegio Santa Isabel** · **[ ] Clínica Bata Salud**

---

## Comprobación final

Con todo montado, en tu NAS:

```bash
node restaurar.mjs --listar /volume1/synkra/datos/respaldos
```

Tiene que salir el árbol con las secciones, la fecha y cuántos registros trae
cada una. Si sale vacío, es que todavía no ha llegado ningún envío: espera al
primer ciclo o baja `RESPALDO_CADA` a `5` un rato para probar y luego devuélvelo
a `1440`.

**[ ] Sale el árbol con datos reales**

---

## El día que pase de verdad

Te escriben del colegio: «se han borrado las notas del primer trimestre».

**1. El permiso, por el chat.** No abras nada todavía.

En tu panel: **Licencias → Pedir permiso por el chat**. Eliges el colegio, la
sección `colegio` y escribes para qué. Sale una referencia tipo
`AUT-2026-004521`.

A la directora le llega en su chat, ve escrito exactamente qué vas a abrir, y
**firma con el dedo** en su tablet. Esa firma queda guardada con su nombre y la
fecha.

**2. Abrir solo esa sección.**

```bash
cd /volume1/synkra/servidor
node restaurar.mjs /volume1/synkra/datos/respaldos/colegio-malabo/COLE-001/colegio.json \
  --salida /volume1/synkra/rescate.json
```

Te va a pedir tres cosas: la referencia de la autorización, el motivo y la
clave. **Sin la referencia no abre.** No es que esté mal visto: la herramienta
se niega.

**3. Devolverlo.** Le pasas el archivo por el canal que uséis y lo importa
desde la app.

**4. Borrarlo.**

```bash
rm /volume1/synkra/rescate.json
```

Ese archivo es el único sitio del mundo donde esos datos están sin cifrar. En
cuanto el cliente confirme que ya los tiene, fuera.

**5. Queda registrado solo.** En `aperturas.log`, al lado del respaldo:

```
2026-07-29T21:03:09Z  COLE-001  colegio  autorizacion:AUT-2026-004521
  Se borraron las notas del 1er trimestre  alvaro@nas  47 registros
```

Ese archivo es tu cobertura legal. Si alguna vez alguien te acusa de haber
mirado donde no debías, ahí está: qué abriste, cuándo, por qué y con qué
autorización firmada. Y lo que **no** aparece ahí, no lo abriste.

---

## Lo que NO hay que hacer

- **No des acceso al NAS a ningún cliente.** Ni de solo lectura, ni «un momento
  para que vea una cosa». Su único acceso es la app. Si empiezas a abrir
  usuarios, un día uno se lleva la carpeta de otro y eso ya no tiene arreglo.
- **No guardes la clave en el propio NAS.** Es como dejar la llave puesta.
- **No abras el puerto 8787 directamente.** Proxy inverso con certificado, o
  VPN.
- **No uses tu usuario de administrador** para el servicio.
- **No abras un respaldo «para mirar»** sin permiso firmado. Aunque no vayas a
  hacer nada malo, el registro dice que lo abriste y no tendrás con qué
  justificarlo.

---

## Qué necesito de ti

Cuando termines, mándame esto y lo dejo cerrado:

1. Marca de tu NAS y modelo, y qué versión de Node te ha dejado instalar.
2. Si vas a ir por **VPN** o por **proxy inverso**.
3. El nombre que le quieres dar a cada `ORIGEN` (yo pondría `colegio-malabo` y
   `clinica-bata`).
4. Si `/volume1/` es correcto o el tuyo es otro.
5. Qué te ha dado guerra. Esta guía la escribí sin ver tu NAS, y seguro que hay
   algún menú que en tu modelo se llama distinto.

La clave del paso 5 **no me la mandes**. Ni a mí ni a nadie. Esa es tuya.
