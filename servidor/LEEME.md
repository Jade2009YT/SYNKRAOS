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
