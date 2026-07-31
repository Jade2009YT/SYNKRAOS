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
   - `SynkraOS-iOS` → el `.ipa`

> **Antes de repartir nada a un cliente**, crea la clave de firma de Android:
> **[FIRMAR-APP.md](FIRMAR-APP.md)**. Es gratis y sin ella no podrás publicar
> actualizaciones.

Si publicas una etiqueta (`git tag v2.5.0 && git push --tags`), además se
adjuntan a la **Release**, que es un enlace público y estable: se lo mandas al
cliente por WhatsApp y se lo descarga él.

### Ojo: qué versión sale en cada caso

Esto es lo que más confunde, así que va en grande:

| Lo que subes | Lo que sale |
|---|---|
| Un commit normal (rama) | **Demo**: con el colegio de ejemplo y las 14 cuentas de prueba |
| Una etiqueta `v...` | **Producción**: limpia, sin datos ni cuentas, con el asistente |

Para probar tú, vale el de la rama. **Para entregar a un cliente, etiqueta:**

```bash
git tag v2.5.0
git push origin v2.5.0
```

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
> **misma clave** que el anterior y llevar un número de versión mayor. Ambas
> cosas las hace solo el flujo de GitHub, pero antes hay que crear la clave una
> vez: **[FIRMAR-APP.md](FIRMAR-APP.md)**. Es gratis y son diez minutos. Si lo
> dejas para después, las tablets donde ya esté instalada no aceptarán ninguna
> actualización.

---

## Windows 11 · tu centro de mandos

1. Descarga el `.msi`.
2. Doble clic → siguiente → instalar.
3. Queda en el menú Inicio, con su icono, como cualquier programa.

Windows avisará de que el editor no está verificado, porque el instalador no
está firmado con un certificado de empresa (cuestan unos 300 €/año). Se pulsa
**Más información → Ejecutar de todas formas**. Cuando tengas ingresos, comprar
el certificado quita ese aviso: los pasos están en
**[FIRMAR-APP.md](FIRMAR-APP.md)** y el flujo ya lo firma solo en cuanto añadas
el certificado a los secretos.

---

## iPad y iPhone

**Sí se puede instalar sin App Store**, aunque con más condiciones que en
Android. El archivo se llama `.ipa`, y el proyecto de iOS ya está montado: en
cada push, GitHub genera un `.ipa` **sin firmar**.

Sin firmar no se puede instalar. Para firmarlo hace falta una **cuenta de
desarrollador de Apple (99 €/año)**. Cuando la tengas, se añaden los
certificados como secretos del repositorio y el mismo flujo lo firma solo, sin
tocar nada más: el paso a paso está en **[FIRMAR-APP.md](FIRMAR-APP.md)**.

### Las vías que existen

| Vía | Qué hace falta | Para quién |
|---|---|---|
| **Distribución web** | Cuenta de desarrollador + entidad en la UE + cumplir los requisitos de Apple | Descargar el `.ipa` desde tu web |
| **Tiendas alternativas** (AltStore PAL, Epic…) | Publicar en una de ellas | Instalación como en una tienda normal |
| **Apple Developer Enterprise** | 299 €/año + ser una empresa aprobada | Reparto interno, no para clientes |
| **App Store** | Cuenta de 99 €/año + revisión de Apple | Lo estándar |

Las dos primeras salieron de la normativa europea (DMA) y **solo funcionan
dentro de la Unión Europea**.

### El problema con Guinea Ecuatorial

Guinea Ecuatorial **no está en la Unión Europea**, así que ahí no aplican ni la
distribución web ni las tiendas alternativas. Para un iPad en Malabo las
opciones reales son la App Store o nada.

Como el colegio y la clínica van a trabajar con **tablets Android**, esto no
bloquea nada. Pero conviene saberlo antes de prometerle un iPad a alguien allí.

### Mientras tanto

En cualquier iPad, hoy y sin pagar nada:

1. Abre la dirección de la app en **Safari**.
2. Compartir → **Añadir a pantalla de inicio**.

Queda con su icono, a pantalla completa y funcionando sin conexión. Para el
usuario es indistinguible de una app instalada.

### Qué recomiendo

Deja el iPad para cuando haya clientes que lo pidan. Los 99 €/año se pagan
solos con una venta, pero pagarlos antes de tener a quién vendérselo es dinero
parado. El proyecto ya está montado: el día que quieras, es sacar la cuenta y
añadir los certificados.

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

**iOS** — solo desde un Mac con Xcode:

```bash
npm install
node build.mjs
npx cap sync ios
npx cap open ios      # abre Xcode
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
