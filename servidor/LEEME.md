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

Hace falta Node 18 o superior.

```bash
node synkra-server.mjs
```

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

Si dos dispositivos tocan lo mismo, **gana el cambio más reciente**. Para lo
que hace un negocio es lo correcto: si dos profesores marcan al mismo alumno,
vale la última marca.

Un borrado deja una **lápida**, no desaparece sin más. Sin eso, la siguiente
tablet que sincronizara devolvería a la vida lo que alguien acaba de borrar.

> **Limitación conocida.** El stock de un producto se resuelve también por
> «gana el último», no sumando. Si dos dispositivos venden la misma unidad a la
> vez, el recuento puede quedar corto. Para un colegio o una clínica no aplica;
> en una tienda con dos cajas a la vez, sí. Está pendiente de resolver sumando
> los descuentos en lugar de sustituir el valor.

## Copias de seguridad

Los datos son un archivo JSON por negocio dentro de `datos/`. Cópialos donde
quieras: no hay base de datos ni nada que exportar.

Se escriben de forma atómica (a un temporal y luego se renombra), así que un
corte de luz a mitad de una escritura no deja el archivo a medias.

## Respaldo automático al NAS de Synkra

**Aquí es donde el NAS sí encaja.** No sirviendo el día a día del cliente, sino
guardando copias fuera del local. Si al colegio le entran a robar o se le quema
el equipo, los datos siguen vivos.

### La idea: la clave va partida en dos

Tú querías «un usuario que solo pueda entrar si el jefe me da permiso». Eso, en
un NAS, es un permiso que puedes quitarte tú mismo cuando quieras. No sirve.

Lo que sí sirve es partir la clave:

| Mitad | Quién la tiene |
|---|---|
| **Clave de Synkra** | Tú, y el servidor de cada local |
| **Clave del cliente** | El dueño del negocio, en papel |

El NAS **solo tiene la de Synkra**, así que guarda las copias sin poder
abrirlas. Y tú, solo con la tuya, tampoco puedes.

Para leer los datos de un cliente tienes que llamarle y pedirle su mitad. No
porque lo diga una norma: porque **matemáticamente no hay otra forma**. Puedes
decírselo tal cual y es verdad, y eso vende una confianza que un competidor con
la nube no puede ofrecer.

### Preparar un cliente nuevo

```bash
node restaurar.mjs --nueva-clave
```

Genera algo como `HKMQ2-PR7TZ-49XVB-NDS5W`, sin caracteres que se confundan al
copiarlos a mano. Después:

1. Ponla en el servidor del local, en `CLAVE_CLIENTE`.
2. **Imprímela y dásela al dueño.** Que la guarde con los papeles importantes.
3. **No te la quedes tú.** Si la tienes, todo esto no sirve de nada.

### En el NAS (recibe)

```bash
RESPALDO_CLAVE="la-clave-de-synkra" node synkra-server.mjs
```

Con `RESPALDO_CLAVE` y sin `RESPALDO_URL` entra en **modo receptor**: acepta
copias y las guarda en `datos/respaldos/<origen>/`.

### En cada local (envía)

```bash
RESPALDO_URL="https://nas.synkra.es:8787" \
RESPALDO_CLAVE="la-clave-de-synkra" \
CLAVE_CLIENTE="HKMQ2-PR7TZ-49XVB-NDS5W" \
RESPALDO_CADA=360 \
ORIGEN="colegio-malabo" \
node synkra-server.mjs
```

### Abrir una copia (cuando el dueño te lo pida)

```bash
node restaurar.mjs datos/respaldos/colegio-malabo/COLE-001.json --salida rescate.json
```

Pide las dos claves. Cada apertura queda anotada en `aperturas.log`, al lado del
respaldo: si algún día un cliente pregunta quién ha mirado sus datos, la
respuesta está escrita.

Borra el archivo de salida en cuanto termines: es el único sitio donde los datos
quedan sin cifrar.

### Lo que está comprobado

- Una copia sin clave o con clave equivocada se rechaza (401).
- Un servidor normal, sin modo receptor, no acepta copias de nadie (403).
- Una copia con la firma rota **no se guarda** (400).
- **Con la clave de Synkra sola, el archivo no se abre.**
- **Con la del cliente sola, tampoco.**
- Un archivo manipulado se detecta antes de intentar descifrarlo.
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

- Guardar la clave del cliente «por si acaso». Rompe todo el diseño.
- Usar la misma clave de Synkra para todos los clientes **y** dejarla en un
  chat. Si se filtra, con las copias en el NAS solo falta la mitad del dueño.
- Meter en el NAS la clave privada de firma de licencias. Esa no sale de tu
  ordenador y de su copia en frío.

