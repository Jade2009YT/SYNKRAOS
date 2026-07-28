#!/usr/bin/env bash
# ============================================================================
#  SynkraOS · arranque en macOS y Linux
#
#  Levanta un servidor local y abre la aplicación en el navegador.
#
#  Se sirve por http://localhost en lugar de abrir el archivo directamente
#  porque el navegador solo considera «contexto seguro» a localhost y a https.
#  Sin eso no funcionan ni el cifrado de contraseñas ni la instalación como
#  aplicación.
#
#  Uso:  ./abrir.sh
# ============================================================================

set -euo pipefail
cd "$(dirname "$0")"

PUERTO="${1:-8080}"

echo
echo "  SynkraOS"
echo "  ========"
echo

# Servidor, por orden de preferencia.
if command -v python3 >/dev/null 2>&1;   then SERVIDOR=(python3 -m http.server "$PUERTO")
elif command -v python >/dev/null 2>&1;  then SERVIDOR=(python -m http.server "$PUERTO")
elif command -v node >/dev/null 2>&1;    then SERVIDOR=(npx --yes serve -l "$PUERTO" .)
else
  echo "  No se ha encontrado ni Python ni Node en este equipo."
  echo
  echo "  Alternativa: abre directamente dist/synkraos.html"
  echo "  Funciona, pero sin cifrado fuerte de contraseñas."
  echo
  exit 1
fi

echo "  Servidor: http://localhost:$PUERTO"
echo
echo "  Deja esta ventana abierta mientras uses la aplicación."
echo "  Para cerrar el servidor: Ctrl+C"
echo

# El navegador se abre en segundo plano, tras dar tiempo a que el servidor
# esté escuchando.
( sleep 2
  if   command -v xdg-open >/dev/null 2>&1; then xdg-open "http://localhost:$PUERTO" >/dev/null 2>&1
  elif command -v open >/dev/null 2>&1;     then open "http://localhost:$PUERTO"
  fi ) &

exec "${SERVIDOR[@]}"
