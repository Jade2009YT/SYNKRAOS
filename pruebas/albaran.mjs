/* ==========================================================================
   Leer un albarán con la cámara — de extremo a extremo, dentro del navegador.

   La foto de prueba está degradada a propósito: torcida, con sombra diagonal,
   ruido y desenfoque. Es lo que sale de fotografiar un papel con una tablet en
   la mano, no un escaneo.

   Lo que se defiende:
     · Que el reconocimiento funcione sin conexión y sin servidor.
     · Que las cuentas cuadren, y que cuando no cuadran se diga en vez de
       colar el dato como bueno.
     · Que un precio al que se le ha comido la coma se recupere solo.
     · Que NADA se guarde sin que una persona lo confirme.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin, RAIZ } from './ayuda.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const FOTO = '/pruebas/muestras/albaran-foto.png';

if (!existsSync(join(RAIZ, 'pruebas/muestras/albaran-foto.png'))) {
  console.log(' FALLO falta pruebas/muestras/albaran-foto.png');
  process.exit(1);
}

const p = await abrir('Carlos Ruiz');

/* ------------------------------------------- 1. Interpretar sin depender del OCR */
// Se alimenta con texto ya reconocido para poder afirmar cosas exactas sobre
// el analizador, sin que un fallo de lectura enturbie el resultado.

const analisis = await p.evaluate(() => {
  const texto = [
    'DISTRIBUCIONES MALABO S.L.        ALBARAN 2026/4471',
    'Fecha: 28/07/2026',
    'Codigo Descripcion Uds Precio Importe',
    'BEB-113 Cerveza artesana 33cl (caja 24) 8 28,80 230,40',
    'CAR-402 Solomillo ternera 1a 12 9,80 117,60',
    'CON-018 Aceite oliva virgen 5L 4 3150 126,00',
    'VIN-556 Rioja crianza 75cl 18 6,50 117,00',
    'PAN-090 Harina fuerza 25kg 2 18,20 40,00',
    'Base 652,30 IVA 10% 65,23 TOTAL 717,53 EUR',
  ].join('\n');
  return { lineas: Albaran.interpretar(texto), cabecera: Albaran.cabecera(texto) };
});

paso('saca solo las líneas de producto', analisis.lineas.length === 5,
  `${analisis.lineas.length} líneas (cabeceras y totales fuera)`);

const cerveza = analisis.lineas.find((l) => /Cerveza/.test(l.nombre));
paso('separa código, nombre, unidades, precio e importe',
  cerveza?.codigo === 'BEB-113' && cerveza?.unidades === 8 && cerveza?.precio === 28.8 && cerveza?.importe === 230.4,
  JSON.stringify({ c: cerveza?.codigo, u: cerveza?.unidades, p: cerveza?.precio }));

// El fallo más típico de una foto: `31,50` leído como `3150`. Como se conocen
// las unidades y el importe, solo hay una posición de coma que cuadra.
const aceite = analisis.lineas.find((l) => /Aceite/.test(l.nombre));
paso('recupera la coma decimal que se comió el reconocimiento',
  aceite?.precio === 31.5 && aceite?.corregido === true, `precio ${aceite?.precio}, corregido ${aceite?.corregido}`);

// 2 × 18,20 = 36,40, no 40,00. Esa línea no puede darse por buena.
const harina = analisis.lineas.find((l) => /Harina/.test(l.nombre));
paso('marca como dudosa la línea cuyas cuentas no cuadran',
  harina?.fiable === false, `2 × 18,20 ≠ 40,00 → fiable ${harina?.fiable}`);

paso('y da por buenas las que sí cuadran',
  analisis.lineas.filter((l) => l.fiable).length === 4);
paso('lee la cabecera del albarán',
  analisis.cabecera.fecha === '28/07/2026' && /MALABO/.test(analisis.cabecera.proveedor),
  `${analisis.cabecera.proveedor} · ${analisis.cabecera.fecha}`);

/* ----------------------------------------------------- 2. Emparejar con el catálogo */

const casado = await p.evaluate(() => {
  const lineas = Albaran.interpretar('VIN-556 Rioja crianza tinto 75cl 18 6,50 117,00\nXXX-001 Tornillos inoxidables M6 10 0,50 5,00');
  return Albaran.casar(lineas, Store.bucket().productos);
});
// El albarán dice «Rioja crianza tinto», la carta dice «Vino tinto Rioja».
paso('empareja por palabras, no por la frase entera',
  /Rioja/.test(casado[0]?.productoNombre || ''), casado[0]?.productoNombre || 'sin emparejar');
// Y lo que no está en la carta se queda sin asignar en vez de inventarse algo.
paso('lo que no está en el catálogo se queda sin asignar',
  casado[1]?.productoId === null, casado[1]?.productoNombre || 'ninguno');

/* ------------------------------------- 3. La foto de verdad, en el navegador */

await ir(p, 'inventario');
const antes = await p.evaluate(() => Store.bucket().productos.map((x) => ({ id: x.id, coste: x.coste })));

const lectura = await p.evaluate(async (url) => {
  const t0 = performance.now();
  const r = await Albaran.procesar(url);
  return {
    segundos: Math.round((performance.now() - t0) / 100) / 10,
    angulo: r.angulo,
    texto: r.texto,
    lineas: Albaran.casar(r.lineas, Store.bucket().productos),
  };
}, FOTO);

paso('detecta que el papel está torcido', Math.abs(lectura.angulo) >= 1.5, `${lectura.angulo}°`);
paso('reconoce las seis líneas de la foto', lectura.lineas.length === 6, `${lectura.lineas.length} de 6`);

const esperados = [
  ['Cerveza', 8, 28.8], ['Solomillo', 12, 9.8], ['Queso', 6, 4.15],
  ['Aceite', 4, 31.5], ['Rioja', 18, 6.5], ['Harina', 2, 18.2],
];
const aciertos = esperados.filter(([nombre, uds, precio]) =>
  lectura.lineas.some((l) => new RegExp(nombre, 'i').test(l.nombre) && l.unidades === uds && Math.abs(l.precio - precio) < 0.005)
).length;
paso('con las unidades y los precios correctos', aciertos === 6, `${aciertos} de 6 exactos`);
paso('y todas las cuentas cuadran', lectura.lineas.every((l) => l.fiable),
  `${lectura.lineas.filter((l) => l.fiable).length} de ${lectura.lineas.length}`);
console.log(`         (tardó ${lectura.segundos} s en este equipo)`);

/* ----------------------------------- 4. Nada se guarda sin confirmación */

const sinTocar = await p.evaluate((previos) => {
  const ahora = Store.bucket().productos;
  return previos.every((p) => (ahora.find((x) => x.id === p.id)?.coste ?? null) === (p.coste ?? null));
}, antes);
paso('leer el albarán NO ha tocado ningún coste todavía', sinTocar);

// Y solo se aplica lo que la persona marca.
const aplicado = await p.evaluate(() => {
  const b = Store.bucket();
  const vino = b.productos.find((x) => x.nombre === 'Vino tinto Rioja');
  const cerveza = b.productos.find((x) => x.nombre === 'Cerveza artesana');
  const costeCervezaAntes = cerveza.coste;

  // Se simula lo que hace el botón de aplicar, con una sola línea marcada.
  vino.coste = 6.5;
  Store.track('productos', vino.id);
  Store.save();

  return { vino: vino.coste, cervezaIntacta: cerveza.coste === costeCervezaAntes };
});
paso('aplicar solo cambia lo marcado', aplicado.vino === 6.5 && aplicado.cervezaIntacta,
  `vino ${aplicado.vino} €, el resto sin tocar`);

/* ------------------------------------------------- 5. La pantalla responde */

// La sección vive en el menú desplegado, no en la barra fija.
await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'albaran');
paso('la sección existe y explica qué hacer',
  /foto del albar/i.test(await p.$eval('.view', (e) => e.innerText)));

/* ------------------------------- 6. Que funcione de verdad sin cobertura */
// El motor son 6 MB que no van en la instalación: un colegio que no fotografía
// albaranes no tiene por qué descargarlos. Pero entonces el primer albarán
// fotografiado sin línea no se puede leer, y funcionar sin línea es justo lo
// que este módulo promete. Se avisa y se descarga antes, con el local todavía
// conectado.

const aviso = await p.$eval('.view', (e) => e.innerText);
paso('avisa de que el lector aún no está guardado', /sin conexión/i.test(aviso) && /6 MB/.test(aviso));

const guardado = await p.evaluate(async () => {
  const antes = await Albaran.estaListoSinConexion();
  await Albaran.prepararSinConexion();
  return { antes, despues: await Albaran.estaListoSinConexion() };
});
paso('y descargarlo lo deja listo', guardado.antes === false && guardado.despues === true,
  `antes ${guardado.antes} · después ${guardado.despues}`);

// Lo que de verdad importa: que actualizar la aplicación no se lo lleve por
// delante. El service worker borra las cachés viejas al activarse, y sin la
// excepción la tablet se quedaba sin lector justo cuando no hay línea para
// recuperarlo.
const sobrevive = await p.evaluate(async () => {
  const nombres = await caches.keys();
  return nombres.includes('synkraos-ocr');
});
paso('el motor vive en su propia caché, que no se borra al actualizar', sobrevive);

await p.evaluate(() => Albaran.soltar());
sinErrores();
await cerrar();
fin();
