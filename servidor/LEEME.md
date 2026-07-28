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

### En el NAS (recibe)

```bash
RESPALDO_CLAVE="una-clave-larga-y-secreta" node synkra-server.mjs
```

Con `RESPALDO_CLAVE` puesta y sin `RESPALDO_URL`, el servidor entra en **modo
receptor**: acepta copias y las guarda en `datos/respaldos/<origen>/`.

### En cada local (envía)

```bash
RESPALDO_URL="https://nas.synkra.es:8787" \
RESPALDO_CLAVE="una-clave-larga-y-secreta" \
RESPALDO_CADA=360 \
ORIGEN="colegio-malabo" \
node synkra-server.mjs
```

Manda una copia cada `RESPALDO_CADA` minutos (6 horas por defecto).

### Va cifrado, y eso importa

Las copias viajan y se guardan cifradas con **AES-256-GCM**, con una clave
derivada del secreto compartido. El NAS **almacena sin poder leer**.

No es paranoia: ahí dentro hay teléfonos de familias y datos de menores. Si
alguien entrara en el NAS, se llevaría archivos que no puede abrir. Y a ti te
quita de encima ser el custodio de los datos personales de tus clientes.

> **Guarda la clave donde guardas la de firma de licencias.** Sin ella, las
> copias no sirven para nada. Es el mismo tipo de secreto y merece el mismo
> cuidado.

### Lo que está comprobado

- Una copia sin clave o con clave equivocada se rechaza (401).
- Un servidor normal, sin modo receptor, no acepta copias de nadie (403).
- Una copia que no se puede descifrar **no se guarda** (400): un respaldo
  ilegible es peor que ninguno, porque te crees cubierto y no lo estás.
- Con el NAS caído, el local **sigue funcionando** y reintenta luego.

### Si expones el NAS a internet

- Ponlo detrás de **HTTPS**, no HTTP pelado.
- Mejor aún: usa una **VPN** (Tailscale, WireGuard o la del propio NAS) en
  lugar de abrir el puerto al mundo. Un NAS expuesto es un objetivo, y el que
  responde de los parches eres tú.
- Abre **solo** el puerto del respaldo, nunca la administración del NAS.
