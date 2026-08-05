/* ==========================================================================
   SynkraOS · facturacion.js
   Registro de facturación encadenado, pensado para VeriFactu.

   ⚠️ AVISO QUE HAY QUE LEER ANTES DE TOCAR ESTE ARCHIVO ⚠️

   VeriFactu es la norma de Hacienda (Real Decreto 1007/2023, desarrollado por
   la Orden HAC/1177/2024) que obliga, desde el 1 de enero de 2027 a las
   sociedades y el 1 de julio de 2027 al resto, a que el software de
   facturación registre cada venta de forma que no se pueda alterar ni borrar
   sin que se note.

   La ARQUITECTURA de este archivo —la cadena de huellas SHA-256, que las
   anulaciones no borren sino que se encadenen, la verificación de que nadie
   ha tocado el histórico— está bien fundada: es el mismo patrón que ya
   llevaba meses funcionando en `Store.logAction` para el registro de
   auditoría general, aplicado aquí a las ventas en concreto.

   Lo que NO está verificado contra el texto legal primario, y hay que
   confirmar con un asesor fiscal o contra la especificación técnica oficial
   antes de que esto facture para un cliente real:

     · El orden EXACTO de los campos dentro de la huella (aquí: NIF emisor,
       serie y número, fecha, importe, huella anterior — es lo que coinciden
       varias fuentes que resumen la norma, pero no es el texto oficial).
     · El formato EXACTO del código QR (aquí: una URL a
       prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR con los parámetros nif,
       numserie, fecha e importe — de nuevo, mejor entendimiento agregado,
       no el texto primario).

   Un campo mal puesto no se nota en pantalla. Se nota el día de una
   inspección. Por eso este archivo no se activa solo ni se anuncia como
   «ya cumplimos VeriFactu»: deja el terreno construido para cuando llegue el
   momento de validarlo de verdad.
   ========================================================================== */

const Facturacion = (() => {
  'use strict';

  /*
     Por qué cada aparato lleva su propia serie de facturación.

     Dos tablets del mismo restaurante pueden vender sin conexión a la vez.
     Si las dos tuvieran que repartirse un único número correlativo, harían
     falta coordinarse en tiempo real — justo lo que una app offline-first no
     puede prometer. La solución no es original: es la misma que usa
     cualquier negocio con varias cajas registradoras, que llevan cada una su
     propia serie («Caja 1: F1-2026/000042», «Caja 2: F2-2026/000017»). No es
     una vuelta de tuerca nuestra, es como se hace de toda la vida cuando hay
     más de un punto de venta.
  */
  function serieDelAparato() {
    try {
      return String(Geo.idDispositivo() || 'local').slice(0, 8);
    } catch (_) {
      return 'local';
    }
  }

  /** 'YYYY-MM-DD' → 'DD-MM-YYYY', que es el formato que usa la AEAT en el QR. */
  function fechaAeat(iso) {
    const [y, m, d] = String(iso || '').split('-');
    return y && m && d ? `${d}-${m}-${y}` : '';
  }

  /**
   * La huella de un registro.
   *
   * Concatena los campos en el orden documentado arriba, con `|` de
   * separador (no forma parte de la norma en sí, es una elección nuestra
   * para que el cálculo sea reproducible; lo que importa a la AEAT es que
   * el resultado sea consistente, no el separador). SHA-256, en mayúsculas.
   */
  function huellaDe(registro) {
    const importe = (Number(registro.importe) || 0).toFixed(2);
    const cuerpo = [
      registro.nifEmisor || '',
      registro.numSerie || '',
      registro.fecha || '',
      importe,
      registro.hashAnterior || '',
    ].join('|');
    return S.sha256Hex(cuerpo).toUpperCase();
  }

  /** El último registro de esta serie, sea alta o anulación: la cadena es una sola por serie. */
  function ultimoDeLaSerie(bucket, serie) {
    const propios = (bucket.registrosFacturacion || []).filter((r) => r.serie === serie);
    return propios.length ? propios[propios.length - 1] : null;
  }

  /**
   * Da de alta el registro de facturación de una venta.
   *
   * No se llama a mano en cada sitio donde se crea una venta — eso, con seis
   * puntos distintos de creación (TPV, mesas, delivery, altas manuales…),
   * sería fácil de olvidar en el séptimo que se añada dentro de un año. Se
   * llama desde `reconciliar()`, un único punto de paso por el que tienen que
   * cruzar todas las ventas antes de guardarse. Ver el comentario allí.
   */
  function altaDe(bucket, venta, business) {
    const serie = serieDelAparato();
    const anterior = ultimoDeLaSerie(bucket, serie);
    const numero = (bucket.registrosFacturacion || []).filter((r) => r.serie === serie && r.tipo === 'alta').length + 1;
    const anio = String(venta.fecha || S.today()).slice(0, 4);

    const registro = {
      id: S.uid('rf'),
      ventaId: venta.id,
      tipo: 'alta',
      serie,
      numSerie: `${serie}-${anio}/${String(numero).padStart(6, '0')}`,
      nifEmisor: business?.nif || '',
      fecha: fechaAeat(venta.fecha || S.today()),
      importe: Number(venta.total ?? venta.importe) || 0,
      hashAnterior: anterior ? anterior.hash : '',
      at: new Date().toISOString(),
    };
    registro.hash = huellaDe(registro);

    bucket.registrosFacturacion.push(registro);
    venta.registroFacturaId = registro.id;
    return registro;
  }

  /**
   * Anula un registro sin borrarlo: se añade uno nuevo de tipo 'anulacion'
   * que apunta al original y entra en la misma cadena. El número de
   * factura anulado no se reutiliza ni desaparece — sigue estando, solo que
   * marcado.
   */
  function anular(bucket, venta, business, motivo = '') {
    if (!Array.isArray(bucket.registrosFacturacion)) bucket.registrosFacturacion = [];
    const original = bucket.registrosFacturacion.find((r) => r.id === venta.registroFacturaId);
    const serie = original?.serie || serieDelAparato();
    const anterior = ultimoDeLaSerie(bucket, serie);

    const registro = {
      id: S.uid('rf'),
      ventaId: venta.id,
      tipo: 'anulacion',
      refiere: original?.id || null,
      serie,
      numSerie: original?.numSerie || '',
      nifEmisor: business?.nif || '',
      fecha: fechaAeat(S.today()),
      importe: original ? original.importe : Number(venta.total ?? venta.importe) || 0,
      motivo,
      hashAnterior: anterior ? anterior.hash : '',
      at: new Date().toISOString(),
    };
    registro.hash = huellaDe(registro);
    bucket.registrosFacturacion.push(registro);
    return registro;
  }

  /**
   * El paso de reconciliación: mete en la cadena las ventas que todavía no
   * tengan registro. Se llama desde `Store.save()`, así que cruza por aquí
   * cualquier venta, la haya creado el TPV, la sala, el delivery o lo que se
   * añada el año que viene — no hay que acordarse de llamar a nada en cada
   * sitio nuevo.
   *
   * El cursor evita repasar ventas ya registradas en cada guardado: sin él,
   * un negocio con diez mil ventas recorrería las diez mil en cada tecla.
   */
  function reconciliar(bucket, business) {
    if (!bucket || !Array.isArray(bucket.ventas)) return;
    if (!Array.isArray(bucket.registrosFacturacion)) bucket.registrosFacturacion = [];

    // Sin NIF no hay registro válido que emitir: se queda pendiente, sin
    // avanzar el cursor, y en cuanto alguien rellene el NIF del negocio el
    // siguiente guardado pone al día TODAS las ventas que se acumularon
    // mientras tanto. Mejor tarde que con el campo vacío para siempre.
    if (!business?.nif) return;

    const cursor = Number(bucket._facturaCursor) || 0;
    for (let i = cursor; i < bucket.ventas.length; i += 1) {
      const venta = bucket.ventas[i];
      if (venta && !venta.registroFacturaId) altaDe(bucket, venta, business);
    }
    bucket._facturaCursor = bucket.ventas.length;
  }

  /**
   * Recorre la cadena de una serie y dice cuántos eslabones están rotos.
   * Cero es que nadie ha tocado el histórico. Cualquier otra cosa es que se
   * ha editado a mano un registro o se ha borrado uno de en medio.
   */
  function verificar(bucket) {
    const porSerie = new Map();
    for (const r of bucket.registrosFacturacion || []) {
      if (!porSerie.has(r.serie)) porSerie.set(r.serie, []);
      porSerie.get(r.serie).push(r);
    }
    let rotos = 0;
    for (const registros of porSerie.values()) {
      let anterior = '';
      for (const r of registros) {
        if ((r.hashAnterior || '') !== anterior || huellaDe(r) !== r.hash) rotos += 1;
        anterior = r.hash;
      }
    }
    return rotos;
  }

  /* --------------------------------------------------------------- QR --- */

  /**
   * La URL que llevaría el QR. Formato de mejor entendimiento agregado —
   * ver el aviso al principio del archivo—, pendiente de confirmar contra
   * la especificación oficial.
   */
  function urlVerificacion(registro) {
    const base = 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR';
    const parametros = new URLSearchParams({
      nif: registro.nifEmisor || '',
      numserie: registro.numSerie || '',
      fecha: registro.fecha || '',
      importe: (Number(registro.importe) || 0).toFixed(2),
    });
    return `${base}?${parametros.toString()}`;
  }

  /**
   * El QR como SVG, listo para meter en un ticket impreso.
   *
   * Se usa `qrcode-generator` (vendorizado en `assets/qr/`, ver su LEEME):
   * un codificador QR es fácil de escribir mal de forma que el resultado
   * *parezca* un QR y no escanee, y eso es peor que no tener QR — se nota
   * tarde y en el peor sitio. Mejor una librería con más de una década de
   * uso real que una versión propia sin probar contra lectores de verdad.
   */
  function qrSvg(registro, tamano = 120) {
    if (typeof qrcode === 'undefined') return '';
    const qr = qrcode(0, 'M'); // 0 = ajusta el tamaño solo; M = corrección media
    qr.addData(urlVerificacion(registro));
    qr.make();
    const celda = Math.max(1, Math.floor(tamano / qr.getModuleCount()));
    return qr.createSvgTag({ cellSize: celda, margin: 4 });
  }

  return {
    reconciliar,
    anular,
    verificar,
    urlVerificacion,
    qrSvg,
    serieDelAparato,
    huellaDe,
    fechaAeat,
  };
})();
