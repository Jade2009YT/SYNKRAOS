# Instalar SynkraOS como aplicación

Sí, es una aplicación de verdad: con su icono, sin barra de navegador y
funcionando sin conexión. No hace falta Play Store ni App Store.

---

## Cómo se generan

**No compilas nada en tu ordenador.** Cada vez que subes cambios a GitHub, se
generan solos los instaladores.

Para recogerlos:

1. Entra en tu repositorio → pestaña **Actions**.
2. Abre la ejecución más reciente de «Aplicaciones instalables».
3. Abajo, en **Artifacts**, están:
   - `SynkraOS-Android` → el archivo `.apk`
   - `SynkraOS-Windows` → el instalador `.msi`

Si publicas una etiqueta (`git tag v2.4.0 && git push --tags`), además se
adjuntan a la **Release**, que es un enlace público y estable: se lo mandas al
cliente por WhatsApp y se lo descarga él.

---

## Android · tablets y móviles

1. Copia el `.apk` a la tablet: por cable, por WhatsApp o desde el enlace de
   la Release.
2. Ábrelo desde el gestor de archivos.
3. Android avisará de que viene «de una fuente desconocida». Es normal: no
   pasa por Play Store. Toca **Ajustes → Permitir de esta fuente**.
4. Instalar. Aparece el icono de SynkraOS en el escritorio.

Se instala como cualquier aplicación: se abre a pantalla completa, sale en la
lista de aplicaciones y se puede fijar con el modo kiosco.

> **Para actualizar** basta con instalar el `.apk` nuevo encima. Los datos del
> negocio se conservan. Eso sí: el `.apk` nuevo tiene que estar firmado con la
> misma clave que el anterior, cosa que el flujo de GitHub ya hace.

---

## Windows 11 · tu centro de mandos

1. Descarga el `.msi`.
2. Doble clic → siguiente → instalar.
3. Queda en el menú Inicio, con su icono, como cualquier programa.

Windows avisará de que el editor no está verificado, porque el instalador no
está firmado con un certificado de empresa (cuestan unos 300 €/año). Se pulsa
**Más información → Ejecutar de todas formas**. Cuando tengas ingresos, comprar
el certificado quita ese aviso.

---

## iPad

Aquí Apple no deja lo mismo: **no se puede instalar un archivo sin pasar por la
App Store** salvo con una cuenta de empresa (99 €/año) o de desarrollador.

Lo que sí funciona hoy, y funciona bien:

1. Abre la dirección de la app en **Safari**.
2. Botón compartir → **Añadir a pantalla de inicio**.
3. Queda con su icono, sin barra de navegador y funcionando sin conexión.

Para el usuario es indistinguible de una aplicación instalada. Si más adelante
hay muchos clientes con iPad, se valora la cuenta de desarrollador.

---

## Compilarlo en tu ordenador (si alguna vez lo necesitas)

Solo hace falta si quieres probar cambios sin esperar a GitHub.

**Android** — necesita Android Studio instalado:

```bash
npm install
node build.mjs
npx cap sync android
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

**Windows** — necesita Rust y las herramientas de compilación de Visual Studio:

```bash
npm install
node build.mjs
npx tauri build
# → src-tauri/target/release/bundle/msi/
```

---

## Por qué así y no una app «nativa» de cero

Dentro del `.apk` y del `.msi` va **la misma aplicación**. Eso significa:

- Un solo código que mantener. Arreglas algo una vez y sale en Android, en
  Windows y en la web.
- Lo que ya funciona sigue funcionando: el modo sin conexión, la firma con el
  dedo, la sincronización con el servidor del local.
- Sacar una versión nueva es subir un cambio, no rehacer tres programas.

Hacer tres aplicaciones nativas distintas significaría escribir el programa
tres veces y mantenerlo tres veces. Con un equipo de tres personas y clientes
que atender, eso no sale.
