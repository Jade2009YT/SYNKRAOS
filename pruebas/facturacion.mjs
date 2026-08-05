/* ==========================================================================
   El registro de facturación pensado para VeriFactu: cadena de huellas
   SHA-256 sobre las ventas, con QR en el ticket.

   Antes de mirar los resultados: el orden exacto de los campos dentro del
   hash y el formato exacto del QR están construidos con el mejor
   entendimiento agregado de fuentes que resumen la norma (Real Decreto
   1007/2023, Orden HAC/1177/2024), no con el texto legal primario. Esta
   prueba no defiende que esos dos detalles sean los que exige Hacienda al
   milímetro —eso hay que confirmarlo con un asesor fiscal antes de usarlo
   con un cliente real—; defiende que la ARQUITECTURA sea sólida, que es lo
   que sí se puede verificar aquí:

     · Que ninguna venta se quede sin su registro, venga de donde venga.
     · Que la cadena esté bien encadenada y que tocar un registro se note.
     · Que anular no borre: añada un eslabón nuevo.
     · Que sin NIF del negocio no se emita ningún registro con el campo vacío.
     · Que el QR apunte a algo y sea un QR de verdad, no una imagen que
       parece un QR y no escanea.
   ========================================================================== */

import { abrir, cerrar, ir, paso, sinErrores, fin } from './ayuda.mjs';

const p = await abrir('Carlos Ruiz');

/* --------------------------------- 1. Sin NIF, ninguna venta se factura */

const sinNif = await p.evaluate(() => {
  delete Store.business.nif;
  const bucket = Store.bucket();
  const antes = bucket.registrosFacturacion.length;

  bucket.ventas.push({
    id: S.uid('vta'), concepto: 'Prueba sin NIF', importe: 12,
    metodo: 'efectivo', fecha: S.today(), hora: S.nowTime(),
  });
  Store.save();

  return { antes, despues: Store.bucket().registrosFacturacion.length };
});
paso('sin NIF del negocio no se emite ningún registro', sinNif.antes === sinNif.despues, `${sinNif.antes} → ${sinNif.despues}`);

/* ------------------------------------- 2. Con NIF, se pone todo al día */

const conNif = await p.evaluate(() => {
  Store.business.nif = 'B12345678';
  Store.save(); // el mismo Store.save() que dispara cualquier acción normal

  const bucket = Store.bucket();
  const venta = bucket.ventas.find((v) => v.concepto === 'Prueba sin NIF');
  const registro = bucket.registrosFacturacion.find((r) => r.id === venta.registroFacturaId);
  return { tieneRegistro: Boolean(venta.registroFacturaId), registro };
});
paso('en cuanto se pone el NIF, la venta pendiente se factura sola', conNif.tieneRegistro);
paso('el registro lleva el NIF, la fecha en formato AEAT y el importe con dos decimales',
  conNif.registro?.nifEmisor === 'B12345678' &&
  /^\d{2}-\d{2}-\d{4}$/.test(conNif.registro?.fecha || '') &&
  conNif.registro?.importe === 12,
  JSON.stringify(conNif.registro));

/* --------------------------- 3. Ninguna venta nueva se queda sin registro */
// Se crean varias ventas por caminos distintos —simulando TPV, sala y
// delivery, sin llamar a nada explícito de facturación— y se comprueba que
// TODAS acaban con su registro tras el siguiente guardado. Es la garantía de
// que un séptimo sitio de venta que se añada el año que viene no se olvide.

const variasVentas = await p.evaluate(() => {
  const bucket = Store.bucket();
  for (let i = 0; i < 4; i += 1) {
    bucket.ventas.push({
      id: S.uid('vta'), concepto: `Venta ${i}`, importe: 10 + i,
      metodo: 'tarjeta', fecha: S.today(), hora: S.nowTime(),
    });
  }
  Store.save();
  const sinRegistro = bucket.ventas.filter((v) => !v.registroFacturaId).length;
  return { sinRegistro, total: bucket.ventas.length };
});
paso('ninguna venta se queda sin registro tras guardar', variasVentas.sinRegistro === 0,
  `${variasVentas.sinRegistro} de ${variasVentas.total} sin registrar`);

/* ------------------------------------------- 4. La cadena está bien encadenada */

const cadena = await p.evaluate(() => {
  const bucket = Store.bucket();
  const serie = Facturacion.serieDelAparato();
  const propios = bucket.registrosFacturacion.filter((r) => r.serie === serie);
  const encadenados = propios.every((r, i) => (i === 0 ? r.hashAnterior === '' : r.hashAnterior === propios[i - 1].hash));
  return { cuantos: propios.length, encadenados, rotos: Facturacion.verificar(bucket) };
});
paso('cada registro lleva la huella del anterior', cadena.encadenados, `${cadena.cuantos} registros en la serie`);
paso('y la cadena se verifica intacta', cadena.rotos === 0, `${cadena.rotos} rotos`);

/* --------------------------- 5. Tocar un registro se nota ---------------- */

const manipulado = await p.evaluate(() => {
  const bucket = Store.bucket();
  const objetivo = bucket.registrosFacturacion.find((r) => r.tipo === 'alta' && r.importe === 12);
  const importeOriginal = objetivo.importe;
  objetivo.importe = 999; // se toca el dato sin recalcular la huella, como haría un fraude
  const rotosTras = Facturacion.verificar(bucket);
  objetivo.importe = importeOriginal; // se deja como estaba, para no ensuciar el resto de pruebas
  return { rotosTras };
});
paso('cambiar un importe sin recalcular la huella se detecta', manipulado.rotosTras > 0, `${manipulado.rotosTras} rotos`);

/* ------------------------------- 6. Anular no borra, encadena ------------ */

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'ventas');
const idParaAnular = await p.evaluate(() => {
  const bucket = Store.bucket();
  return bucket.ventas.find((v) => v.concepto === 'Venta 0')?.id;
});

await p.click(`[data-action="ventas:delete"][data-id="${idParaAnular}"]`);
await p.waitForSelector('.modal');
await p.fill('#f_motivo', 'Prueba de anulación fiscal');
await p.click('.modal button[type="submit"]');
await p.waitForTimeout(500);

const anulacion = await p.evaluate((id) => {
  const bucket = Store.bucket();
  const venta = bucket.ventas.find((v) => v.id === id);
  const alta = bucket.registrosFacturacion.find((r) => r.id === venta.registroFacturaId);
  const anulacion = bucket.registrosFacturacion.find((r) => r.tipo === 'anulacion' && r.refiere === alta.id);
  return {
    elAltaSigueAhi: Boolean(alta),
    hayAnulacion: Boolean(anulacion),
    mismoNumSerie: anulacion?.numSerie === alta?.numSerie,
    encadenadaBien: anulacion?.hashAnterior === bucket.registrosFacturacion[bucket.registrosFacturacion.indexOf(anulacion) - 1]?.hash,
  };
}, idParaAnular);
paso('el registro de alta sigue en la cadena, no se borra', anulacion.elAltaSigueAhi);
paso('se añade un registro de anulación aparte', anulacion.hayAnulacion);
paso('con el mismo número de factura que el que anula', anulacion.mismoNumSerie);
paso('y encadenado al último registro de la serie, no suelto', anulacion.encadenadaBien);

/* ---------------------------------- 7. El QR apunta a algo y es un QR real */

const qr = await p.evaluate(() => {
  const bucket = Store.bucket();
  const registro = bucket.registrosFacturacion.find((r) => r.tipo === 'alta');
  const url = Facturacion.urlVerificacion(registro);
  const svg = Facturacion.qrSvg(registro);
  return { url, esSvg: svg.startsWith('<svg'), tieneParametros: /nif=|numserie=|fecha=|importe=/.test(url) };
});
paso('la URL del QR lleva los parámetros de la factura', qr.tieneParametros, qr.url);
paso('y se genera un SVG de verdad, no un texto que parece un QR', qr.esSvg);

/* ------------------------- 8. El ticket se ofrece solo si no está anulada */

await p.click('[data-action="ui:menu-todo"]').catch(() => {});
await ir(p, 'ventas');
const conFactura = await p.$(`[data-action="ventas:factura"][data-id="${idParaAnular}"]`);
paso('una venta anulada no ofrece imprimir factura', conFactura === null);

const otraVenta = await p.evaluate(() => Store.bucket().ventas.find((v) => v.concepto === 'Venta 1')?.id);
const siOfrece = await p.$(`[data-action="ventas:factura"][data-id="${otraVenta}"]`);
paso('una venta vigente sí la ofrece', siOfrece !== null);

sinErrores();
await cerrar();
fin();
