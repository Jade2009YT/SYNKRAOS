# Cómo se firma la aplicación

Firmar es poner tu sello en el archivo instalable. El aparato mira ese sello y
comprueba dos cosas: que la app la hiciste tú, y que nadie la ha tocado por el
camino.

Lo importante no es el aviso de seguridad al instalar. Es esto:

> **El aparato solo deja instalar una actualización encima si viene firmada con
> la misma clave que la versión anterior.** Si la clave cambia, la tablet
> rechaza el archivo y el cliente tiene que desinstalar la app, perdiendo lo que
> tenga guardado en ella.

Por eso la clave de Android se crea **una vez** y se guarda **para siempre**.

Resumen de los tres sistemas:

| | ¿Hace falta firmar? | Coste | Si no firmas |
|---|---|---|---|
| **Android** | **Sí, obligatorio** | 0 € | No podrás publicar actualizaciones |
| **Windows** | Opcional | ~300 €/año | Sale «editor desconocido», pero instala |
| **iPad** | **Sí, obligatorio** | 99 €/año | El archivo no se puede instalar |

Empieza por Android. Es gratis, son diez minutos y es el que te va a doler si lo
dejas para después.

---

## 1. Android — gratis, hazlo hoy

### Crear la clave

En tu ordenador, dentro de la carpeta del proyecto:

```bash
bash crear-clave-android.sh
```

Te pide una contraseña (mínimo 8 caracteres) y crea el archivo
`synkra-firma.jks`.

**Nada más terminar, haz dos copias**: una en el NAS y otra en un pendrive o en
tu gestor de contraseñas. La contraseña, guardada aparte del archivo. Ese `.jks`
no se puede regenerar: si lo pierdes, pierdes la capacidad de actualizar la app
en todas las tablets donde esté instalada.

El archivo **no se sube al repositorio**. Ya está en `.gitignore`.

### Meter la clave en GitHub

El script termina imprimiendo un texto largo. Ve a tu repositorio:

**Settings → Secrets and variables → Actions → New repository secret**

Y crea cuatro secretos:

| Nombre | Valor |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | el texto largo que imprimió el script |
| `ANDROID_KEYSTORE_PASSWORD` | la contraseña que pusiste |
| `ANDROID_KEY_ALIAS` | `synkra` |
| `ANDROID_KEY_PASSWORD` | la misma contraseña |

Un secreto de GitHub se escribe una vez y ya no se puede volver a leer, ni tú
ni nadie. Solo se usa dentro de la compilación. Por eso hace falta la copia
aparte.

### Ya está

Al siguiente push, el `.apk` sale firmado con tu clave. Lo verás en el paso
**«Comprobar la firma»** del registro de Actions, que imprime la huella. Esa
huella tiene que ser siempre la misma; si algún día cambia, algo va mal y no
hay que repartir ese archivo.

Mientras no pongas los secretos, la compilación no falla: firma con una clave
de pruebas y deja un aviso en amarillo. Sirve para probar en tu tablet, pero
**ninguna de esas versiones vale para un cliente**, porque la clave de pruebas
cambia sola y luego no habrá forma de actualizar.

### La versión tiene que subir

Android exige que cada actualización lleve un número mayor que la anterior. Ese
número sale solo de `package.json`, así que para publicar una versión nueva:

```bash
npm version 2.5.0 --no-git-tag-version
git commit -am "Versión 2.5.0"
git push
```

`2.4.0` → 20400, `2.5.0` → 20500. Si te olvidas de subirlo, la tablet dirá que
la app ya está instalada y no hará nada.

---

## 2. Windows — opcional

Sin certificado el instalador funciona igual. Solo sale una pantalla azul de
«Windows protegió tu PC» y hay que pulsar **Más información → Ejecutar de todas
formas**. En tu ordenador y en el de un cliente que se fía de ti, no es un
problema real.

Quitar ese aviso cuesta unos 300 €/año: hay que comprar un certificado de
firma de código (Sectigo, DigiCert, GlobalSign…) a nombre de tu empresa, que
verifican con papeles. Desde 2023 la mayoría exige que la clave viva en un
token físico o en un HSM en la nube, así que un certificado barato de los de
descargar un `.pfx` ya casi no existe.

Cuando lo tengas, dos secretos y listo:

| Nombre | Valor |
|---|---|
| `WINDOWS_CERT_PFX_BASE64` | el `.pfx` convertido a base64 |
| `WINDOWS_CERT_PASSWORD` | su contraseña |

```bash
base64 -w0 certificado.pfx        # Linux
certutil -encode certificado.pfx salida.txt   # Windows
```

El flujo detecta el secreto y firma solo. Si no está, compila igual sin firmar.

**Mi consejo:** déjalo para cuando la app dé dinero. Ahora mismo esos 300 €
solo compran una pantalla azul menos.

---

## 3. iPhone y iPad — 99 €/año, y hoy no hace falta

> **Esta sección está en pausa.** El trabajo que compilaba el `.ipa` se ha
> quitado del flujo de GitHub, así que los secretos de esta sección **no los
> lee nadie ahora mismo**: ponerlos no hace nada.
>
> En iPhone y iPad la aplicación se instala desde Safari, gratis y en dos
> toques, y por ese camino además se actualiza sola por la red — cosa que con
> un `.ipa` no pasaría. Está explicado en
> **[INSTALAR-APP.md](INSTALAR-APP.md)**.
>
> Lo que sigue se conserva para el día que un cliente pida un `.ipa` de verdad
> y pague la cuenta. Entonces hay que recuperar el trabajo `ios` del historial
> de git (`.github/workflows/app.yml`, commit `3059446`) **y además** seguir
> estos pasos: solo con los secretos no basta.

Sin firma, el `.ipa` no entra en el iPad de ninguna manera.

### Lo que hay que sacar

1. **Cuenta de desarrollador de Apple** — 99 €/año en
   [developer.apple.com](https://developer.apple.com/programs/). Puede ir a
   nombre de persona física o de empresa. Con empresa piden el número DUNS y
   tarda más.

2. **Un certificado de distribución.** En el portal de Apple:
   Certificates, Identifiers & Profiles → Certificates → **+** → *Apple
   Distribution*. Te pide un fichero de petición (CSR) que se genera desde el
   Mac (Acceso a Llaveros → Asistente de certificados) o con OpenSSL. Al
   terminar, descargas el `.cer`, lo instalas en el llavero y lo exportas como
   **`.p12` con contraseña**. Ese `.p12` es lo que hace falta.

3. **Un identificador de app.** Identifiers → **+** → App IDs, con el
   identificador `es.synkra.os` (el mismo que usa el proyecto).

4. **Un perfil de aprovisionamiento.** Profiles → **+**. Aquí eliges cómo vas
   a repartir la app:

   - **Ad Hoc** — instalas en hasta 100 aparatos, pero tienes que apuntar el
     UDID de cada uno en el portal. Va bien para tus primeros clientes.
   - **App Store Connect** — para TestFlight, que permite hasta 10.000
     probadores por invitación y es la vía más cómoda para repartir sin
     publicar en la tienda. La app pasa una revisión ligera de Apple.
   - **Distribución web** — descargar el `.ipa` desde synkraos.es. Solo funciona
     en la Unión Europea y exige que Apple te apruebe como distribuidor.

   Descargas el `.mobileprovision`.

### Meterlo en GitHub

| Nombre | Valor |
|---|---|
| `APPLE_CERT_P12_BASE64` | el `.p12` en base64 |
| `APPLE_CERT_PASSWORD` | la contraseña del `.p12` |
| `APPLE_PROVISIONING_PROFILE_BASE64` | el `.mobileprovision` en base64 |
| `APPLE_TEAM_ID` | tu Team ID (10 caracteres, sale en Membership) |
| `APPLE_EXPORT_METHOD` | `ad-hoc`, `app-store` o `development` |

```bash
base64 -w0 certificado.p12
base64 -w0 SynkraOS.mobileprovision
```

Con los secretos puestos, el flujo monta un llavero temporal en la máquina de
Apple, firma, exporta el `.ipa` y lo borra todo al terminar. Sin ellos, sigue
generando el `.ipa` sin firmar, que sirve para comprobar que el proyecto
compila.

### Antes de gastarte los 99 €

Recuerda que Guinea Ecuatorial está fuera de la Unión Europea: allí no valen ni
la distribución web ni las tiendas alternativas. Para un iPad en Malabo la vía
realista es **TestFlight** o **Ad Hoc con los UDID apuntados**.

Y hoy, sin pagar nada, un iPad puede abrir synkraos.es y añadirla a la pantalla
de inicio: sale con su icono, a pantalla completa y funciona sin conexión. Para
empezar con el colegio y la clínica, eso llega.

---

## Qué hacer ahora

1. **Hoy:** crea la clave de Android y sube los cuatro secretos. Gratis y es el
   único paso que, si lo saltas, no tiene arreglo después.
2. **Guarda la copia** del `.jks` y su contraseña fuera del ordenador.
3. **Windows y iPad:** cuando haya ingresos. La app funciona sin ellos.
