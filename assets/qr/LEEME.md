# assets/qr/

Generador de códigos QR en JavaScript puro, sin dependencias.

- **Librería:** [`qrcode-generator`](https://github.com/kazuhikoarase/qrcode-generator)
- **Autor:** Kazuhiko Arase
- **Versión vendorizada:** 2.0.4
- **Licencia:** MIT
- **Archivo:** `qrcode.js` — la compilación `dist/qrcode.js` del paquete, sin tocar.

## Por qué está aquí y no en un CDN

SynkraOS tiene que funcionar sin conexión, y sin depender de que un servidor
ajeno siga existiendo dentro de cinco años. Un `<script src="https://...">`
apuntando a un CDN rompe las dos cosas. Se copia el archivo entero al
repositorio, igual que se hizo con el motor de lectura de albaranes en
`assets/ocr/`.

## Para qué se usa

Genera el código QR de verificación que exige VeriFactu en cada ticket
impreso (ver `js/facturacion.js`). Es una librería madura y muy usada —lleva
más de una década en producción en miles de proyectos—, así que se vendoriza
tal cual en vez de escribir un codificador QR propio: un QR mal generado
parece correcto en pantalla y falla al escanearlo, que es el peor sitio
posible para tener un fallo silencioso.

## Actualizarla

```bash
npm pack qrcode-generator
tar xzf qrcode-generator-*.tgz
cp package/dist/qrcode.js assets/qr/qrcode.js
```

Y actualizar el número de versión en este archivo.
