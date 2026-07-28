#!/usr/bin/env bash
# ===========================================================================
#  SynkraOS · instalar el servidor en un mini-PC, NAS o Raspberry Pi
#
#  Deja el servicio arrancando solo al encender el equipo. Se ejecuta una vez.
#
#  Uso:  sudo ./instalar.sh
# ===========================================================================
set -euo pipefail

DESTINO=${DESTINO:-/opt/synkra}
USUARIO=${USUARIO:-synkra}
PUERTO=${PUERTO:-8787}

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecútalo con sudo: sudo ./instalar.sh"
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Falta Node. Instálalo primero:"
  echo "  Debian/Ubuntu/Raspberry:  sudo apt install -y nodejs"
  exit 1
fi

VERSION=$(node -p "process.versions.node.split('.')[0]")
if [ "$VERSION" -lt 18 ]; then
  echo "Node $VERSION es demasiado antiguo. Hace falta 18 o superior."
  exit 1
fi

echo "  Instalando SynkraOS en $DESTINO…"

id -u "$USUARIO" >/dev/null 2>&1 || useradd --system --home "$DESTINO" --shell /usr/sbin/nologin "$USUARIO"
mkdir -p "$DESTINO/datos"
cp "$(dirname "$0")/synkra-server.mjs" "$DESTINO/"
cp "$(dirname "$0")/restaurar.mjs" "$DESTINO/" 2>/dev/null || true

# La configuración va aparte para poder cambiarla sin tocar el servicio.
if [ ! -f "$DESTINO/config" ]; then
  cat > "$DESTINO/config" <<CONF
# Configuración del servidor. Reinicia el servicio tras cambiarla:
#   sudo systemctl restart synkra
PUERTO=$PUERTO
DATOS=$DESTINO/datos

# --- Respaldo al NAS de Synkra (opcional) ---
# Descomenta y rellena para enviar una copia diaria.
#RESPALDO_URL=https://nas.synkra.es:8787
#RESPALDO_CLAVE=pon-aqui-la-clave-de-synkra
#ORIGEN=nombre-del-local
#RESPALDO_CADA=1440
CONF
  chmod 600 "$DESTINO/config"
fi

chown -R "$USUARIO:$USUARIO" "$DESTINO"

cat > /etc/systemd/system/synkra.service <<UNIT
[Unit]
Description=SynkraOS · sincronización
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$USUARIO
WorkingDirectory=$DESTINO
EnvironmentFile=$DESTINO/config
ExecStart=/usr/bin/env node $DESTINO/synkra-server.mjs
Restart=always
RestartSec=5
# El servicio solo necesita su carpeta: nada más del sistema.
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=$DESTINO/datos

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now synkra

sleep 2
echo ""
if systemctl is-active --quiet synkra; then
  echo "  ✓ Servicio arrancado y activado al encender."
else
  echo "  ✕ No arrancó. Mira el detalle con:  journalctl -u synkra -n 30"
  exit 1
fi

echo ""
echo "  Direcciones para poner en las tablets:"
hostname -I | tr ' ' '\n' | grep -E '^[0-9]' | while read -r ip; do
  echo "    http://$ip:$PUERTO"
done

cat <<FIN

  Siguiente paso: ponle IP FIJA a este equipo desde el router.
  Si cambia de dirección, las tablets dejan de encontrarlo.

  Configuración:  $DESTINO/config
  Ver el registro: journalctl -u synkra -f
  Reiniciar:       sudo systemctl restart synkra

FIN
