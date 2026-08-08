/* ==========================================================================
   SynkraOS · albaran.js
   Leer albaranes de proveedor con la cámara.

   Todo ocurre dentro del aparato. No hay servidor, ni cola, ni clave de API,
   ni proveedor: el motor de reconocimiento (Tesseract compilado a WebAssembly)
   va empaquetado con la aplicación, unos 6 MB. Consecuencias:

     · Funciona con la línea caída, que es la mitad del tiempo en Guinea.
     · No cuesta nada por uso, ni hoy ni dentro de diez años. Se venden
       licencias permanentes: una función que cobrara por foto sería una
       pérdida creciente por cada cliente.
     · La foto del albarán de un proveedor —con sus precios de compra, que son
       el margen del cliente— no sale del local. Eso mantiene intacto el único
       argumento que no puede copiarnos nadie.

   Para qué sirve: la pantalla de Rentabilidad no vale nada si nadie mete los
   costes, y nadie los mete a mano. Esto los rellena desde una foto.
   ========================================================================== */

const Albaran = (() => {
  'use strict';

  const RUTA = 'assets/ocr/';

  /* ------------------------------------------------------- PREPARAR LA FOTO */

  /**
   * Deja la foto en condiciones de ser leída.
   *
   * Medido con una foto degradada a propósito (torcida 2,4°, con sombra
   * diagonal, ruido y desenfoque): sin este tratamiento el reconocimiento
   * falla precios sueltos; con él, sale el albarán entero sin un error. No es
   * un adorno, es la diferencia entre que funcione y que no.
   */
  async function preparar(fuente, alProgreso = () => {}) {
    const bitmap = await crearBitmap(fuente);
    alProgreso('preparando', 0.1);

    // Trabajar por encima de ~1600 px de ancho no mejora el reconocimiento y
    // multiplica el tiempo en una tablet modesta.
    const escala = Math.min(1, 1600 / bitmap.width);
    const ancho = Math.round(bitmap.width * escala);
    const alto = Math.round(bitmap.height * escala);

    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, ancho, alto);

    let datos = ctx.getImageData(0, 0, ancho, alto);
    const gris = aGrises(datos);
    alProgreso('preparando', 0.25);

    // Iluminación desigual: se estima el fondo con un desenfoque muy grande y
    // se divide. Es lo que corrige la sombra de la propia mano al hacer la
    // foto, que es el defecto más común y el que más se come el texto.
    const fondo = desenfoqueCaja(gris, ancho, alto, Math.max(12, Math.round(ancho / 45)));
    for (let i = 0; i < gris.length; i++) {
      const f = fondo[i] || 1;
      gris[i] = Math.min(255, Math.round((gris[i] / f) * 200));
    }
    alProgreso('preparando', 0.45);

    const angulo = estimarInclinacion(gris, ancho, alto);
    alProgreso('preparando', 0.6);

    // Binarizar con umbral global sobre la imagen ya igualada.
    const umbral = umbralOtsu(gris);
    const salida = ctx.createImageData(ancho, alto);
    for (let i = 0; i < gris.length; i++) {
      const v = gris[i] > umbral ? 255 : 0;
      salida.data[i * 4] = salida.data[i * 4 + 1] = salida.data[i * 4 + 2] = v;
      salida.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(salida, 0, 0);
    alProgreso('preparando', 0.8);

    // Enderezar y ampliar al doble: el reconocimiento acierta bastante más
    // con letra grande, y a estas alturas la imagen ya es blanco y negro, así
    // que ampliar no inventa nada.
    // PENDIENTE: el lienzo se dimensiona a la foto sin girar, así que al
    // enderezar se recortan las esquinas. En teoría, a los 6º del tope se
    // pierde una banda por cada lado, justo donde caen el concepto y el
    // importe.
    //
    // Se probó a dimensionarlo a la caja ya girada y la única foto real que
    // hay de muestra salió PEOR: pasó de cuadrar seis cuentas a cuadrar
    // cinco. Con una sola muestra no se puede saber si el cambio es malo o
    // si esa foto es un caso particular, así que se deja como estaba: tocar
    // el preprocesado a ciegas es empeorar la lectura de todos los clientes
    // para arreglar un caso que nadie ha visto todavía.
    //
    // Para retomarlo hacen falta varias fotos de albarán torcidas de verdad
    // en `pruebas/muestras/`, y decidir con los números delante.
    const final = document.createElement('canvas');
    final.width = ancho * 2;
    final.height = alto * 2;
    const fctx = final.getContext('2d');
    fctx.fillStyle = '#fff';
    fctx.fillRect(0, 0, final.width, final.height);
    fctx.translate(final.width / 2, final.height / 2);
    fctx.rotate((-angulo * Math.PI) / 180);
    fctx.scale(2, 2);
    fctx.drawImage(lienzo, -ancho / 2, -alto / 2);

    alProgreso('preparando', 1);
    return { lienzo: final, angulo };
  }

  async function crearBitmap(fuente) {
    if (fuente instanceof Blob) return createImageBitmap(fuente);
    if (typeof fuente === 'string') {
      const respuesta = await fetch(fuente);
      return createImageBitmap(await respuesta.blob());
    }
    return createImageBitmap(fuente);
  }

  function aGrises({ data, width, height }) {
    const gris = new Float32Array(width * height);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      // Coeficientes de luminancia: el ojo (y el reconocimiento) responden
      // mucho más al verde que al azul.
      gris[p] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    }
    return gris;
  }

  /** Desenfoque de caja separable: dos pasadas de una dimensión, no una de dos. */
  function desenfoqueCaja(gris, ancho, alto, radio) {
    const paso1 = new Float32Array(gris.length);
    const paso2 = new Float32Array(gris.length);

    for (let y = 0; y < alto; y++) {
      let suma = 0;
      const fila = y * ancho;
      for (let x = -radio; x <= radio; x++) suma += gris[fila + Math.min(ancho - 1, Math.max(0, x))];
      for (let x = 0; x < ancho; x++) {
        paso1[fila + x] = suma / (radio * 2 + 1);
        suma -= gris[fila + Math.min(ancho - 1, Math.max(0, x - radio))];
        suma += gris[fila + Math.min(ancho - 1, Math.max(0, x + radio + 1))];
      }
    }

    for (let x = 0; x < ancho; x++) {
      let suma = 0;
      for (let y = -radio; y <= radio; y++) suma += paso1[Math.min(alto - 1, Math.max(0, y)) * ancho + x];
      for (let y = 0; y < alto; y++) {
        paso2[y * ancho + x] = suma / (radio * 2 + 1);
        suma -= paso1[Math.min(alto - 1, Math.max(0, y - radio)) * ancho + x];
        suma += paso1[Math.min(alto - 1, Math.max(0, y + radio + 1)) * ancho + x];
      }
    }
    return paso2;
  }

  /**
   * Cuánto está torcido el papel, por perfil de proyección.
   *
   * Se prueban varios ángulos y se queda con el que produce las franjas
   * horizontales más marcadas: cuando las líneas de texto están rectas, las
   * filas alternan mucha tinta y ninguna, y esa varianza se dispara.
   */
  function estimarInclinacion(gris, ancho, alto) {
    const umbral = umbralOtsu(gris);
    let mejorAngulo = 0;
    let mejorPuntuacion = -1;

    for (let angulo = -6; angulo <= 6; angulo += 0.5) {
      const radianes = (angulo * Math.PI) / 180;
      const tang = Math.tan(radianes);
      const filas = new Float32Array(alto);

      // Se muestrea 1 de cada 3 píxeles: con esto basta para el perfil y
      // divide el trabajo entre nueve.
      for (let y = 0; y < alto; y += 3) {
        for (let x = 0; x < ancho; x += 3) {
          const yy = Math.round(y + (x - ancho / 2) * tang);
          if (yy < 0 || yy >= alto) continue;
          if (gris[yy * ancho + x] < umbral) filas[y] += 1;
        }
      }

      let media = 0;
      for (let i = 0; i < alto; i += 3) media += filas[i];
      media /= alto / 3;
      let varianza = 0;
      for (let i = 0; i < alto; i += 3) varianza += (filas[i] - media) ** 2;

      if (varianza > mejorPuntuacion) {
        mejorPuntuacion = varianza;
        mejorAngulo = angulo;
      }
    }
    return mejorAngulo;
  }

  /** Umbral automático de Otsu: separa tinta y papel maximizando la varianza. */
  function umbralOtsu(gris) {
    const histograma = new Int32Array(256);
    for (let i = 0; i < gris.length; i++) histograma[Math.max(0, Math.min(255, Math.round(gris[i])))]++;

    const total = gris.length;
    let suma = 0;
    for (let i = 0; i < 256; i++) suma += i * histograma[i];

    let sumaFondo = 0;
    let pesoFondo = 0;
    let mejorVarianza = 0;
    let umbral = 128;

    for (let i = 0; i < 256; i++) {
      pesoFondo += histograma[i];
      if (!pesoFondo) continue;
      const pesoFrente = total - pesoFondo;
      if (!pesoFrente) break;

      sumaFondo += i * histograma[i];
      const mediaFondo = sumaFondo / pesoFondo;
      const mediaFrente = (suma - sumaFondo) / pesoFrente;
      const entre = pesoFondo * pesoFrente * (mediaFondo - mediaFrente) ** 2;

      if (entre > mejorVarianza) {
        mejorVarianza = entre;
        umbral = i;
      }
    }
    return umbral;
  }

  /* ------------------------------------------------------------ RECONOCER */

  let trabajador = null;

  /** Arranca el motor una sola vez: cargarlo cuesta varios segundos. */
  async function motor(alProgreso = () => {}) {
    if (trabajador) return trabajador;
    if (typeof Tesseract === 'undefined') await cargarGuion(`${RUTA}tesseract.min.js`);

    trabajador = await Tesseract.createWorker('spa', 1, {
      workerPath: `${RUTA}worker.min.js`,
      corePath: `${RUTA}tesseract-core-lstm.wasm.js`,
      langPath: RUTA,
      gzip: true,
      logger: (m) => {
        if (m.status === 'recognizing text') alProgreso('leyendo', m.progress);
        else alProgreso('cargando el motor', m.progress);
      },
    });
    return trabajador;
  }

  const cargarGuion = (src) =>
    new Promise((listo, fallo) => {
      const etiqueta = document.createElement('script');
      etiqueta.src = src;
      etiqueta.onload = listo;
      etiqueta.onerror = () => fallo(new Error(`No se pudo cargar ${src}`));
      document.head.append(etiqueta);
    });

  /** Libera la memoria del motor. En una tablet de 4 GB no es opcional. */
  async function soltar() {
    if (!trabajador) return;
    await trabajador.terminate();
    trabajador = null;
  }

  /* -------------------------------------------------------- SIN CONEXIÓN */

  /*
     Los seis megas del motor no van en el arranque de la aplicación.

     Meterlos ahí obligaría a descargarlos a todos los clientes, incluido un
     colegio que no va a fotografiar un albarán en su vida. Pero dejarlos solo
     al primer uso tiene un problema peor: si ese primer uso cae sin cobertura,
     el lector no funciona. Y funcionar con la línea caída es justamente lo que
     este módulo dice que resuelve; presumir de ello y luego fallar la primera
     vez sería el peor sitio donde tener este fallo.

     Así que se descargan a petición, con un botón, y desde ese momento quedan
     guardados. El service worker los conserva porque su regla es guardar todo
     lo que se pide del propio origen.
  */
  const PIEZAS = ['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'spa.traineddata.gz'];

  /** Si el motor ya está guardado y el lector funcionaría sin conexión. */
  async function estaListoSinConexion() {
    if (!('caches' in window)) return false;
    try {
      for (const pieza of PIEZAS) {
        if (!(await caches.match(`${RUTA}${pieza}`))) return false;
      }
      return true;
    } catch (_) {
      // Un navegador que no deja mirar la caché no es motivo para bloquear
      // nada: se dice que no consta y el botón sigue disponible.
      return false;
    }
  }

  /**
   * Descarga el motor y lo deja guardado para cuando no haya línea.
   * `alProgreso(hechas, total)` sirve para que la pantalla no quede muda:
   * son seis megas y en la wifi de un local eso se nota.
   */
  async function prepararSinConexion(alProgreso = () => {}) {
    if (!('caches' in window)) throw new Error('Este navegador no puede guardar el lector.');
    const cache = await caches.open('synkraos-ocr');
    let hechas = 0;
    for (const pieza of PIEZAS) {
      const url = `${RUTA}${pieza}`;
      const respuesta = await fetch(url);
      if (!respuesta.ok) throw new Error(`No se pudo descargar ${pieza}`);
      await cache.put(url, respuesta.clone());
      alProgreso((hechas += 1), PIEZAS.length);
    }
    return true;
  }

  /* ------------------------------------------------------------ INTERPRETAR */

  const aNumero = (texto) => {
    if (texto === null || texto === undefined) return null;
    // Formato español: el punto separa millares y la coma, decimales.
    const limpio = String(texto).replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
    const n = Number(limpio);
    return Number.isFinite(n) ? n : null;
  };

  // Un número entero, con sus millares y sus decimales. La rama de los millares
  // exige al menos un grupo de tres (`+`, no `*`): con `*` un precio al que el
  // reconocimiento le comió la coma —«3150»— se partía en «315» y «0», y la
  // línea se leía con precio cero en vez de repararse.
  const NUMERO = /\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?/g;

  /**
   * Saca las líneas de producto del texto reconocido.
   *
   * La clave no es adivinar columnas: es que **las cuentas tienen que
   * cuadrar**. En un albarán, unidades × precio = importe, y esa igualdad es
   * un detector de errores gratis. Una línea que no cuadra se marca como
   * dudosa en vez de colarse como buena, y algunos fallos típicos del
   * reconocimiento se corrigen solos con ella (ver `recolocarComa`).
   */
  function interpretar(texto) {
    const lineas = [];

    for (const cruda of String(texto || '').split('\n')) {
      const linea = cruda.trim();
      if (linea.length < 8) continue;
      // Ni cabeceras ni pies son líneas de producto. Se busca en toda la línea
      // y no solo al principio porque el membrete del proveedor y el número de
      // albarán suelen salir reconocidos en el mismo renglón, y ese número
      // («2026/4471») imita perfectamente a unidades, precio e importe.
      if (/^(c[oó]digo|descripci[oó]n|base|total|iva|subtotal)\b/i.test(linea)) continue;
      if (/\b(albar[aá]n|factura|n\.?i\.?f|c\.?i\.?f|tel[eé]?f?o?n?o?|fecha|cliente|direcci[oó]n)\b/i.test(linea)) continue;

      // Se guardan las posiciones, no solo los textos: cortar la descripción
      // buscando el número por contenido falla cuando ese mismo número ya
      // aparecía antes («Harina fuerza 25kg 2 18,20» cortaba por el 2 de 25kg).
      const encontrados = [...linea.matchAll(NUMERO)];
      if (encontrados.length < 3) continue;

      const [mUnidades, mPrecio, mImporte] = encontrados.slice(-3);
      let unidades = aNumero(mUnidades[0]);
      let precio = aNumero(mPrecio[0]);
      const importe = aNumero(mImporte[0]);
      if (precio === null || importe === null) continue;

      let corregido = false;
      if (!cuadra(unidades, precio, importe)) {
        // 1º: reponer una coma decimal comida al reconocer («3150» → 31,50).
        const conComa = recolocarComa(unidades, mPrecio[0], importe);
        if (conComa !== null) {
          precio = conComa;
          corregido = true;
        } else {
          // 2º: si el número de unidades es el que salió mal —pasa cuando un
          // «8» se lee como «B» y se coge un número de la descripción—, se
          // deduce del importe. Solo se acepta si sale un entero limpio.
          const deducidas = precio > 0 ? importe / precio : NaN;
          if (Number.isFinite(deducidas) && deducidas > 0 && Math.abs(deducidas - Math.round(deducidas)) < 0.01) {
            unidades = Math.round(deducidas);
            corregido = true;
          }
        }
      }
      if (!(unidades > 0)) continue;

      const descripcion = linea
        .slice(0, mUnidades.index)
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (!descripcion || descripcion.length < 3) continue;

      // Muchos albaranes abren la línea con un código de referencia. Es útil
      // enseñarlo, pero no se usa para casar con el catálogo: el nombre es
      // mucho más estable entre proveedores.
      const codigo = (descripcion.match(/^([A-ZÑ]{2,5}[- ]?\d{2,6})\b/i) || [])[1] || '';
      const nombre = codigo ? descripcion.slice(codigo.length).replace(/^[\s.\-—:]+/, '') : descripcion;

      lineas.push({
        codigo,
        nombre: nombre || descripcion,
        unidades,
        precio,
        importe,
        corregido,
        // Una línea que no cuadra no se descarta: se enseña marcada, porque
        // puede ser un descuento o un portes y quien decide es la persona.
        fiable: cuadra(unidades, precio, importe),
      });
    }

    return lineas;
  }

  const cuadra = (unidades, precio, importe) => Math.abs(unidades * precio - importe) <= 0.02;

  /**
   * Repone la coma decimal que se perdió al reconocer.
   *
   * Es el fallo más habitual con una foto: `31,50` sale como `3150`. Como
   * sabemos el importe y las unidades, se prueban las posiciones posibles y se
   * acepta la única que hace cuadrar la línea. No se adivina nada: o cuadra o
   * se deja como estaba.
   */
  function recolocarComa(unidades, precioTexto, importe) {
    const digitos = String(precioTexto).replace(/[^\d]/g, '');
    if (digitos.length < 2) return null;
    for (let corte = digitos.length - 1; corte >= 1; corte--) {
      const candidato = Number(`${digitos.slice(0, corte)}.${digitos.slice(corte)}`);
      if (Number.isFinite(candidato) && cuadra(unidades, candidato, importe)) return candidato;
    }
    return null;
  }

  /** Datos de cabecera: quién lo manda y de qué día es. */
  function cabecera(texto) {
    const lineas = String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const fecha = (String(texto).match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/) || [])[1] || '';
    const numero = (String(texto).match(/albar[aá]n\s*:?\s*([\w/-]+)/i) || [])[1] || '';
    // El proveedor suele ser lo primero y en mayúsculas.
    const proveedor = (lineas.find((l) => /^[A-ZÑÁÉÍÓÚ0-9 .,&-]{8,}$/.test(l)) || lineas[0] || '').trim();
    return { proveedor, fecha, numero };
  }

  /* ----------------------------------------------------------- EMPAREJAR */

  /** Palabras útiles de un nombre, sin tildes, plurales ni relleno. */
  function fichas(texto) {
    return String(texto || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter((p) => p.length > 2 && !['del', 'las', 'los', 'con', 'para', 'caja'].includes(p))
      .map((p) => p.replace(/e?s$/, ''));
  }

  /**
   * Con qué producto del catálogo se corresponde cada línea del albarán.
   *
   * Se compara por nombre y no por código de proveedor a propósito: el mismo
   * queso lleva una referencia distinta en cada distribuidor, pero se sigue
   * llamando queso. Y se casa por palabras sueltas, no por la frase entera,
   * porque el albarán dice «Solomillo ternera 1a» donde la carta dice «Filete
   * de ternera».
   *
   * Nada se aplica solo: esto propone, y la persona confirma.
   */
  function casar(lineas, productos = []) {
    const catalogo = productos.map((p) => ({ producto: p, fichas: new Set(fichas(p.nombre)) }));

    return lineas.map((linea) => {
      const suyas = fichas(linea.nombre);
      let mejor = null;
      let mejorPuntuacion = 0;

      for (const entrada of catalogo) {
        if (!entrada.fichas.size || !suyas.length) continue;
        const comunes = suyas.filter((f) => entrada.fichas.has(f)).length;
        if (!comunes) continue;
        // Se divide por el mayor de los dos: así «queso» no casa con todo lo
        // que lleve la palabra queso solo por ser corto.
        const puntuacion = comunes / Math.max(suyas.length, entrada.fichas.size);
        if (puntuacion > mejorPuntuacion) {
          mejorPuntuacion = puntuacion;
          mejor = entrada.producto;
        }
      }

      // Por debajo de la mitad de las palabras, la propuesta estorba más que
      // ayuda: es más rápido elegir a mano que corregir un acierto falso.
      const seguro = mejorPuntuacion >= 0.5;
      return {
        ...linea,
        productoId: seguro ? mejor.id : null,
        productoNombre: seguro ? mejor.nombre : '',
        costeActual: seguro ? Number(mejor.coste) || 0 : null,
        parecido: Math.round(mejorPuntuacion * 100),
      };
    });
  }

  /* --------------------------------------------------------------- PÚBLICO */

  /**
   * De una foto a las líneas del albarán.
   * `alProgreso(fase, 0..1)` sirve para no dejar la pantalla muda: en una
   * tablet modesta esto tarda entre cinco y quince segundos.
   */
  async function procesar(fuente, alProgreso = () => {}) {
    const { lienzo, angulo } = await preparar(fuente, alProgreso);
    const worker = await motor(alProgreso);
    const { data } = await worker.recognize(lienzo);
    const texto = data.text || '';

    return {
      texto,
      angulo,
      confianza: data.confidence ?? null,
      ...cabecera(texto),
      lineas: interpretar(texto),
    };
  }

  return {
    procesar, preparar, interpretar, cabecera, casar, fichas, soltar, aNumero, recolocarComa,
    estaListoSinConexion, prepararSinConexion,
  };
})();
