# ===========================================================================
#  SynkraOS · servidor en contenedor
#
#  Para qué: en un NAS (Asustor, QNAP, Synology) no hay systemd al que
#  engancharse ni permiso para instalar Node por tu cuenta. Con Docker:
#
#    - Arranca solo al encender el NAS, sin scripts de arranque.
#    - Lleva su propia versión de Node dentro, así que una actualización del
#      sistema del NAS no puede dejarlo tirado.
#    - Los datos viven FUERA del contenedor, en una carpeta del NAS. Se puede
#      borrar y recrear el contenedor entero sin perder nada.
#
#  Construir:  docker build -t synkraos-servidor .
#  Ver la guía del NAS para el resto.
# ===========================================================================

FROM node:22-alpine

# El servidor no usa ninguna librería externa: solo lo que trae Node. Por eso
# no hay npm install ni package.json que copiar, y la imagen queda mínima.
WORKDIR /app
COPY synkra-server.mjs restaurar.mjs ./

# Los datos van en un volumen. Si esto se quedara dentro del contenedor, se
# perderían al actualizar la imagen, que es justo lo que no puede pasar.
RUN mkdir -p /datos && chown -R node:node /datos /app
VOLUME ["/datos"]

# No corre como root. Si alguien encontrara un fallo en el servidor, se
# encuentra con un usuario sin permisos en vez de con la llave de la casa.
USER node

ENV DATOS=/datos \
    PUERTO=8787

EXPOSE 8787

# El NAS reinicia el contenedor si deja de responder. `/salud` no necesita
# clave a propósito: es el latido, no una puerta a los datos.
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PUERTO||8787)+'/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "synkra-server.mjs"]
