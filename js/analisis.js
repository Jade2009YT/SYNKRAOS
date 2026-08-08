/* ==========================================================================
   SynkraOS · analisis.js
   Previsiones y avisos.

   Esto es lo que la competencia vende como «inteligencia artificial» y casi
   nunca lo es: medias, tendencias y umbrales sobre los datos que el negocio ya
   tiene. Aquí se hace igual pero sin disimularlo, y con tres ventajas que un
   modelo en la nube no puede dar:

     · Funciona con la línea caída, que en Guinea es la mitad del tiempo.
     · No cuesta nada por uso. Se vende licencia permanente: una función que
       cobra por consulta sería una pérdida creciente por cada cliente.
     · Se puede explicar. Cuando el sistema avisa de que la caja de un día no
       cuadra, hay que poder decir exactamente de dónde sale ese número. Por
       eso cada resultado lleva su `porque`.

   Nada de aquí escribe: solo lee el almacén y devuelve conclusiones.
   ========================================================================== */

const Analisis = (() => {
  'use strict';

  /** Fecha de hace N días, en el formato que guarda el almacén. */
  function haceDias(dias) {
    const d = new Date();
    d.setDate(d.getDate() - dias);
    return d.toISOString().slice(0, 10);
  }

  const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const diaDeLaSemana = (fecha) => new Date(`${fecha}T12:00:00`).getDay();

  /**
   * El plural de un día de la semana.
   *
   * De lunes a viernes no cambian: «ocho lunes», no «ocho luness». Solo sábado
   * y domingo llevan ese. Parece una tontería hasta que el aviso de que la
   * caja va mal aparece escrito como si lo hubiera redactado una máquina, y
   * entonces nadie se lo cree.
   */
  const enPlural = (dia) => (dia.endsWith('s') ? dia : `${dia}s`);

  const redondear = (n, decimales = 2) => {
    const factor = 10 ** decimales;
    return Math.round(n * factor) / factor;
  };

  const mediana = (numeros) => {
    if (!numeros.length) return 0;
    const orden = [...numeros].sort((a, b) => a - b);
    const medio = Math.floor(orden.length / 2);
    return orden.length % 2 ? orden[medio] : (orden[medio - 1] + orden[medio]) / 2;
  };

  /* ------------------------------------------------------------- COMPRAS -- */

  /**
   * Qué hay que comprar y cuándo.
   *
   * El aviso de «stock bajo mínimos» que ya existía tiene un problema: el
   * mínimo lo puso alguien a ojo el día del alta y no se ha vuelto a tocar.
   * Diez unidades de un producto que se vende una vez al mes sobran; de uno
   * que sale veinte veces al día no llegan a mañana.
   *
   * Aquí el aviso sale del ritmo real de venta: cuántos días de existencias
   * quedan de verdad.
   *
   * @param {object} datos    el bucket del negocio
   * @param {number} observar días de historial que se miran para la media
   * @param {number} cubrir   días que se quiere tener cubiertos al pedir
   */
  function compras(datos, { observar = 30, cubrir = 14 } = {}) {
    if (!datos) return { lineas: [], hayHistorial: false };

    const desde = haceDias(observar);
    const vendido = Store.unidadesVendidas(datos, desde);

    // Días con actividad, no días del calendario: un local que cierra los
    // lunes no vende menos por eso, y dividir entre 30 lo haría parecer.
    const diasConVenta = new Set();
    for (const venta of datos.ventas || []) {
      if (venta && String(venta.fecha || '') >= desde) diasConVenta.add(venta.fecha);
    }
    for (const pedido of datos.pedidos || []) {
      if (pedido?.pagado && String(pedido.fecha || '') >= desde) diasConVenta.add(pedido.fecha);
    }
    const dias = Math.max(1, diasConVenta.size);

    const lineas = (datos.productos || [])
      .map((p) => {
        const unidades = vendido.get(p.id) ?? vendido.get(p.nombre) ?? 0;
        const porDia = unidades / dias;
        const stock = Number(p.stock) || 0;
        // Sin ventas no hay ritmo del que deducir nada: se cae al mínimo de
        // toda la vida en vez de inventarse una previsión.
        const diasRestantes = porDia > 0 ? stock / porDia : Infinity;

        let urgencia = 'ok';
        let porque = '';
        if (stock === 0) {
          urgencia = 'agotado';
          porque = 'No queda ninguna unidad.';
        } else if (porDia > 0 && diasRestantes < 3) {
          urgencia = 'critico';
          const enteros = Math.floor(diasRestantes);
          const cuando = enteros < 1 ? 'se acaba hoy mismo' : `queda para ${enteros} día${enteros === 1 ? '' : 's'}`;
          // `S.number` y no el número pelado: en español el decimal es la coma,
          // y «12.6 al día» delata que el texto no está pensado para leerse aquí.
          porque = `Salen ${S.number(redondear(porDia, 1), 1)} al día y quedan ${stock}: ${cuando}.`;
        } else if (porDia > 0 && diasRestantes < 7) {
          urgencia = 'pronto';
          porque = `Al ritmo de ${S.number(redondear(porDia, 1), 1)} al día, quedan para ${Math.floor(diasRestantes)} días.`;
        } else if (porDia === 0 && stock > 0 && stock <= Number(p.min || 0)) {
          urgencia = 'pronto';
          porque = 'Está bajo mínimos, aunque no se ha vendido este mes.';
        }

        // Lo que hay que pedir para llegar a los días que se quieren cubrir,
        // redondeado hacia arriba: nadie compra 3,4 unidades.
        const objetivo = Math.ceil(porDia * cubrir);
        const pedir = Math.max(0, objetivo - stock);

        return {
          id: p.id,
          nombre: p.nombre,
          categoria: p.categoria || '',
          stock,
          porDia: redondear(porDia, 2),
          diasRestantes: Number.isFinite(diasRestantes) ? redondear(diasRestantes, 1) : null,
          urgencia,
          porque,
          pedir,
          coste: redondear(pedir * (Number(p.coste) || 0)),
        };
      })
      .filter((l) => l.urgencia !== 'ok')
      .sort((a, b) => {
        const orden = { agotado: 0, critico: 1, pronto: 2 };
        return orden[a.urgencia] - orden[b.urgencia] || (a.diasRestantes ?? 99) - (b.diasRestantes ?? 99);
      });

    return {
      lineas,
      dias,
      hayHistorial: dias > 1,
      totalPedido: redondear(lineas.reduce((s, l) => s + l.coste, 0)),
    };
  }

  /* ---------------------------------------------------------------- CAJA -- */

  /**
   * Cuánto se suele hacer cada día de la semana, y cómo va hoy.
   *
   * Sirve para dos cosas muy concretas: saber cuánta gente poner el sábado, y
   * enterarse el mismo día de que la caja va muy por debajo de lo normal en
   * vez de descubrirlo al cierre del mes.
   *
   * Se usa la mediana y no la media: una comunión de doscientos euros un
   * martes no puede convertirse en «lo normal un martes».
   */
  function caja(datos, { observar = 84 } = {}) {
    if (!datos) return { dias: [], hayHistorial: false };

    const desde = haceDias(observar);
    const porFecha = new Map();

    for (const venta of datos.ventas || []) {
      if (!venta || String(venta.fecha || '') < desde) continue;
      // Una venta anulada no entró en caja, así que tampoco puede subir la
      // previsión. Los informes ya la descartan con este mismo filtro; sin
      // él aquí, una devolución seguía contando durante las doce semanas que
      // mira la mediana.
      if (!Store.cuentaEnCaja(venta)) continue;
      // `base` cuando existe: la propina es del personal, no facturación.
      const importe = Number(venta.base ?? venta.importe) || 0;
      porFecha.set(venta.fecha, (porFecha.get(venta.fecha) || 0) + importe);
    }

    const hoy = S.today();
    const historicos = [...porFecha.entries()].filter(([fecha]) => fecha !== hoy);

    const dias = DIAS_SEMANA.map((nombre, indice) => {
      const suyos = historicos.filter(([fecha]) => diaDeLaSemana(fecha) === indice).map(([, importe]) => importe);
      return {
        indice,
        nombre,
        muestras: suyos.length,
        tipico: redondear(mediana(suyos)),
        mejor: redondear(Math.max(0, ...suyos)),
      };
    });

    const hoyIndice = diaDeLaSemana(hoy);
    const referencia = dias[hoyIndice];
    const llevaHoy = redondear(porFecha.get(hoy) || 0);

    // Solo se compara si hay con qué: con dos martes medidos, decir que hoy va
    // mal es una opinión, no un dato.
    const comparable = referencia.muestras >= 3;
    const desvio = comparable && referencia.tipico > 0
      ? redondear(((llevaHoy - referencia.tipico) / referencia.tipico) * 100, 0)
      : null;

    return {
      dias,
      hoy: {
        nombre: DIAS_SEMANA[hoyIndice],
        llevaHoy,
        tipico: referencia.tipico,
        muestras: referencia.muestras,
        comparable,
        desvio,
      },
      hayHistorial: historicos.length >= 7,
      diasMedidos: historicos.length,
    };
  }

  /* -------------------------------------------------------------- AVISOS -- */

  /**
   * Lo que merece que alguien lo mire hoy.
   *
   * Cada aviso lleva su explicación: un sistema que dice «algo va mal» sin
   * decir por qué no se usa dos semanas seguidas, y si además señala a una
   * persona sin poder justificarlo, hace daño.
   */
  function avisos(datos, { observar = 30 } = {}) {
    if (!datos) return [];
    const lista = [];
    const desde = haceDias(observar);

    /* — Mermas: stock que baja sin haberse vendido — */
    // Hay que mirar el motivo, no solo el signo. Desde que el stock sale del
    // libro de movimientos, las ventas también son apuntes negativos, y contar
    // una venta como merma convertiría un buen servicio en una alarma.
    const SIN_VENTA = new Set(['ajuste', 'merma']);
    const mermas = (datos.movimientos || []).filter(
      (m) => m && m.delta < 0 && SIN_VENTA.has(m.motivo || 'ajuste') && String(m.fecha || '') >= desde
    );
    if (mermas.length) {
      // El apunte trae su propio coste y su propio nombre, copiados al
      // hacerlo: una merma vale lo que costaba entonces, no lo que cueste
      // hoy. La ficha del producto solo se mira para los apuntes viejos,
      // anteriores a que el libro guardara esos dos campos.
      const fichaDe = new Map((datos.productos || []).map((p) => [p.id, p]));
      const costeDe = (m) => Number(m.coste ?? fichaDe.get(m.productoId)?.coste) || 0;
      const nombreDe = (m) => m.nombre || fichaDe.get(m.productoId)?.nombre || 'Producto borrado';

      const valor = redondear(mermas.reduce((s, m) => s + Math.abs(m.delta) * costeDe(m), 0));
      const unidades = mermas.reduce((s, m) => s + Math.abs(m.delta), 0);
      const porProducto = new Map();
      for (const m of mermas) {
        const nombre = nombreDe(m);
        porProducto.set(nombre, (porProducto.get(nombre) || 0) + Math.abs(m.delta));
      }
      const peor = [...porProducto.entries()].sort((a, b) => b[1] - a[1])[0];

      lista.push({
        tipo: valor > 0 ? 'aviso' : 'info',
        icono: '📉',
        titulo: `${unidades} unidades dadas de baja a mano`,
        detalle: valor > 0 ? `Te han costado ${S.money(valor)}.` : 'Sin coste declarado, no se puede valorar.',
        porque: `Son ajustes de stock hechos con los botones, sin venta que los justifique. El que más: ${peor[0]} (${peor[1]}).`,
      });
    }

    /* — Un día de caja muy por debajo de lo normal para ese día — */
    const c = caja(datos);
    if (c.hoy.comparable && c.hoy.llevaHoy > 0 && c.hoy.desvio !== null && c.hoy.desvio <= -35) {
      lista.push({
        tipo: 'aviso',
        icono: '💸',
        titulo: `Hoy la caja va un ${Math.abs(c.hoy.desvio)} % por debajo`,
        detalle: `Llevas ${S.money(c.hoy.llevaHoy)} y un ${c.hoy.nombre} normal son ${S.money(c.hoy.tipico)}.`,
        porque: `Comparado con la mediana de ${c.hoy.muestras} ${enPlural(c.hoy.nombre)} anteriores.`,
      });
    }

    /* — Compras urgentes — */
    const compra = compras(datos);
    const urgentes = compra.lineas.filter((l) => l.urgencia === 'agotado' || l.urgencia === 'critico');
    // Con un solo día de ventas no se opina: el ritmo de consumo calculado
    // sobre una jornada suelta manda comprar por lo que pasó un martes raro.
    // La pantalla de compras ya se calla en ese caso; este aviso no lo hacía,
    // y quedaba gritando «urgente» justo encima del texto que dice que aún no
    // hay datos suficientes.
    if (urgentes.length && compra.hayHistorial) {
      lista.push({
        tipo: 'urgente',
        icono: '📦',
        titulo: `${urgentes.length} producto${urgentes.length === 1 ? '' : 's'} se agota${urgentes.length === 1 ? '' : 'n'} en días`,
        detalle: urgentes.slice(0, 3).map((l) => l.nombre).join(', ') + (urgentes.length > 3 ? '…' : ''),
        porque: 'Calculado con el ritmo de venta real de cada uno, no con el mínimo fijo de la ficha.',
      });
    }

    /* — Mesas abiertas desde hace demasiado — */
    const abiertas = (datos.mesas || []).filter((m) => m.cuentaId && m.abiertaAt);
    const olvidadas = abiertas.filter((m) => Date.now() - new Date(m.abiertaAt).getTime() > 3 * 3600 * 1000);
    if (olvidadas.length) {
      lista.push({
        tipo: 'aviso',
        icono: '🍽️',
        titulo: `${olvidadas.length} mesa${olvidadas.length === 1 ? '' : 's'} lleva${olvidadas.length === 1 ? '' : 'n'} más de tres horas abierta${olvidadas.length === 1 ? '' : 's'}`,
        detalle: `Mesa${olvidadas.length === 1 ? '' : 's'} ${olvidadas.map((m) => m.numero).join(', ')}.`,
        porque: 'Suele significar que se cobró sin cerrar la cuenta, y esas ventas no cuadran al cierre.',
      });
    }

    /* — Alumnos cuyas faltas se están disparando — */
    if (datos.alumnos?.length && datos.asistencias?.length) {
      const resumen = Store.asistenciaResumen(datos);
      for (const alumno of datos.alumnos) {
        const r = resumen.get(alumno.id);
        if (!r || r.dias < 8) continue;
        const porcentaje = (r.falta / r.dias) * 100;
        if (porcentaje >= 20) {
          lista.push({
            tipo: 'aviso',
            icono: '🎓',
            titulo: `${alumno.nombre} falta al ${Math.round(porcentaje)} % de las clases`,
            detalle: `${r.falta} faltas sin justificar de ${r.dias} días.`,
            porque: 'A partir de una de cada cinco clases conviene hablar con la familia antes de que sea tarde.',
          });
        }
      }
    }

    const orden = { urgente: 0, aviso: 1, info: 2 };
    return lista.sort((a, b) => orden[a.tipo] - orden[b.tipo]);
  }

  return { compras, caja, avisos, haceDias, enPlural };
})();
