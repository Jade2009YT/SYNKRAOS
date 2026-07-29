#!/usr/bin/env bash
# ============================================================================
# Crea la clave con la que se firman los APK de Android.
#
# Se ejecuta UNA SOLA VEZ en la vida de la aplicación. El archivo que sale es
# insustituible: si se pierde, ninguna tablet podrá volver a actualizar la app
# nunca más y habría que desinstalarla y reinstalarla en cada cliente.
#
#   bash crear-clave-android.sh
#
# Al terminar imprime lo que hay que pegar en los secretos de GitHub.
# ============================================================================

set -euo pipefail

SALIDA="${1:-synkra-firma.jks}"
ALIAS="synkra"

if [ -e "$SALIDA" ]; then
  echo "Ya existe $SALIDA. No lo sobrescribo: sería tirar la clave buena."
  echo "Si de verdad quieres una nueva, muévela a otro sitio primero."
  exit 1
fi

if ! command -v keytool >/dev/null 2>&1; then
  echo "Falta keytool. Viene con Java: instala el JDK 21 y vuelve a intentarlo."
  exit 1
fi

echo
echo "Vas a crear la clave de firma de SynkraOS."
echo "Te va a pedir una contraseña. Apúntala donde apuntas las importantes:"
echo "sin ella la clave no sirve de nada."
echo

read -r -s -p "Contraseña para la clave: " PASE; echo
read -r -s -p "Repítela: " PASE2; echo

if [ "$PASE" != "$PASE2" ]; then
  echo "No coinciden. No he creado nada."
  exit 1
fi
if [ "${#PASE}" -lt 8 ]; then
  echo "Mínimo 8 caracteres (lo exige Java). No he creado nada."
  exit 1
fi

# 10000 días ≈ 27 años. Google exige que la validez pase de 2033 y, en la
# práctica, esta clave tiene que durar lo que dure la aplicación.
keytool -genkeypair \
  -alias "$ALIAS" \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -keystore "$SALIDA" \
  -storetype PKCS12 \
  -storepass "$PASE" -keypass "$PASE" \
  -dname "CN=SynkraOS, O=Synkra, L=Madrid, C=ES"

chmod 600 "$SALIDA"

echo
echo "Listo: $SALIDA"
echo
echo "----------------------------------------------------------------------"
echo "1) GUARDA UNA COPIA FUERA DE ESTE ORDENADOR"
echo "   En el NAS, en un pendrive, donde quieras, pero fuera. Y la"
echo "   contraseña aparte. Este archivo NO va al repositorio jamás."
echo
echo "2) SECRETOS DE GITHUB"
echo "   Repositorio -> Settings -> Secrets and variables -> Actions"
echo "   -> New repository secret. Crea estos tres:"
echo
echo "   ANDROID_KEYSTORE_PASSWORD  = la contraseña que acabas de poner"
echo "   ANDROID_KEY_ALIAS          = $ALIAS"
echo "   ANDROID_KEY_PASSWORD       = la misma contraseña"
echo
echo "   Y un cuarto, ANDROID_KEYSTORE_BASE64, con este texto entero:"
echo "----------------------------------------------------------------------"
echo
base64 -w0 "$SALIDA" 2>/dev/null || base64 "$SALIDA" | tr -d '\n'
echo
echo
echo "----------------------------------------------------------------------"
echo "Huella de la clave (para comprobar más adelante que no ha cambiado):"
keytool -list -v -keystore "$SALIDA" -storepass "$PASE" 2>/dev/null \
  | grep -i 'SHA256:' | head -1
echo "----------------------------------------------------------------------"
