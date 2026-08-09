/* ==========================================================================
   SynkraOS · diagnostico.js
   Enterarse de que algo va mal en una tablet que está a 4.000 km.

   ------------------------------------------------------------------------
   EL PROBLEMA QUE RESUELVE

   Hasta ahora, cuando a la clínica de Bata le fallaba algo, pasaba esto:
   nadie se enteraba. El error salía por la consola del navegador —que nadie
   mira— y la pantalla se quedaba a medias. La recepcionista lo intentaba otra
   vez, le volvía a fallar, y al cabo de tres días llamaba diciendo «la app no
   va». Sin saber qué pantalla, qué hizo, ni qué versión tenía.

   Esto le da la vuelta: el aparato apunta lo que le pasa, y eso viaja con la
   sincronización como cualquier otro dato. Tú lo ves en el parque de aparatos
   antes de que nadie llame.

   ------------------------------------------------------------------------
   QUÉ SE MANDA Y QUÉ NO

   Se manda: el mensaje del error, dónde saltó, en qué pantalla estaba, qué
   versión corre, qué aparato es y cuántas veces ha pasado.

   NO se manda, nunca: nada del negocio. Ni un nombre de paciente, ni una
   nota de un alumno, ni un importe. Un parte de error tiene que poder verlo
   Synkra sin estar leyendo la historia clínica de nadie, y `limpiar()` de
   más abajo es lo que lo garantiza — recorta cualquier cosa con pinta de
   dato personal antes de guardarla.

   Esto no es escrúpulo de más: el colegio maneja datos de menores y la
   clínica de pacientes. El día que un cliente pregunte «¿y vosotros qué
   veis?», la respuesta tiene que ser corta y comprobable.

   ------------------------------------------------------------------------
   EL PERMISO

   Los errores se apuntan solos: preguntar cada vez sería absurdo, y no
   llevan datos. Se puede desactivar desde Ajustes.

   Lo que SÍ pide permiso, cada vez y en la pantalla del cliente, es que
   Synkra pida un parte de estado o mande una orden de reparación. Sale un
   cartel, y hasta que alguien no toca «Permitir», no pasa nada.

   Las órdenes de seguridad que ya existían —bloquear, cerrar sesión, borrar
   una tablet perdida— NO pasan por aquí y siguen sin pedir permiso. Es a
   propósito: van contra un ladrón, y un ladrón no va a darte permiso.
   ========================================================================== */

const Diagnostico = (() => {
  'use strict';

  const COLECCION = 'incidencias';

  /* Cuántas incidencias distintas se guardan por negocio. Pasado ese número
     se tira la más vieja. No es por espacio —ocupan nada— sino porque una
     lista de trescientas es una lista que nadie mira. */
  const MAX_INCIDENCIAS = 60;

  /* Un error que se repite no se guarda otra vez: se le suma uno al contador.
     Sin esto, un fallo dentro de un bucle de dibujado llena la lista con la
     misma línea doscientas veces y esconde los otros cinco errores que sí
     importan. */
  const MAX_TEXTO = 400;

  const APAGADO_KEY = 'synkraos_diagnostico_apagado';
  const activo = () => S.storage.get(APAGADO_KEY) !== 'si';
  const activar = (si) => S.storage.set(APAGADO_KEY, si ? 'no' : 'si');

  /* --------------------------------------------------------- LIMPIEZA --- */

  /**
   * Quita de un texto cualquier cosa que pueda ser un dato de alguien.
   *
   * Un mensaje de error arrastra a menudo el valor que lo provocó, y ese
   * valor puede ser el teléfono de una familia o el nombre de un paciente.
   * Aquí se sustituye por una etiqueta: se pierde detalle para depurar, y se
   * gana poder mirar la lista sin invadir a nadie. Ese cambio compensa.
   */
  function limpiar(texto) {
    /* Las fechas se apartan ANTES de tocar nada y se devuelven al final.

       Sin esto, «2026-08-09» se comía la regla de los teléfonos —tiene la
       misma pinta: dígitos con guiones— y un error se quedaba en «falló el
       cierre de ‹teléfono›». La fecha es justo el dato que hace falta para
       entender un fallo, y no identifica a nadie.

       El hueco se marca con caracteres de control, que no aparecen en un
       mensaje de error ni escrito por una persona ni soltado por el navegador.
       Con un marcador de aspecto normal —« 0 », por ejemplo— un texto que ya
       llevara un número suelto se lo habría comido al devolver las fechas a
       su sitio: el arreglo habría salido peor que el fallo. */
    const fechas = [];
    const conFechas = String(texto || '').replace(
      /\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?/g,
      (f) => `\u0000${fechas.push(f) - 1}\u0000`
    );

    return conFechas
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '‹correo›')
      .replace(/\+?\d[\d\s().-]{7,}\d/g, '‹teléfono›')
      // Cadenas largas de dígitos: DNI, cuentas, números de tarjeta.
      .replace(/\b\d{6,}\b/g, '‹número›')
      .replace(/\u0000(\d+)\u0000/g, (_, i) => fechas[Number(i)] ?? '')
      .slice(0, MAX_TEXTO);
  }

  /** Huella de un error, para reconocer que es «el mismo de antes». */
  const huella = (mensaje, donde) => `${limpiar(mensaje)}@@${donde || ''}`.slice(0, 200);

  /* ------------------------------------------------------- LAS APUNTA --- */

  /* Un fallo DENTRO de esta función no se puede volver a capturar: sería una
     pescadilla que se muerde la cola y acabaría colgando la aplicación. Por
     eso todo lo de dentro va en `try` mudo y este cerrojo evita la reentrada. */
  let apuntando = false;

  /**
   * Apunta que algo ha fallado.
   *
   * Nunca lanza y nunca molesta al usuario. Si la persona está cobrando una
   * mesa, un error de fondo no puede robarle la pantalla: para eso está el
   * panel de Synkra, que lo verá luego.
   */
  function apuntar(mensaje, { donde = '', pila = '', tipo = 'error' } = {}) {
    if (!activo() || apuntando) return null;
    apuntando = true;
    try {
      if (!Store.business) return null;
      const bucket = Store.bucket();
      if (!Array.isArray(bucket[COLECCION])) bucket[COLECCION] = [];

      const marca = huella(mensaje, donde);
      const ahora = new Date().toISOString();
      const aparato = Geo && typeof Geo.idDispositivo === 'function' ? Geo.idDispositivo() : '';

      const repetida = bucket[COLECCION].find((i) => i.huella === marca && i.aparato === aparato);
      if (repetida) {
        repetida.veces = (Number(repetida.veces) || 1) + 1;
        repetida.ultimaEl = ahora;
        // Sin `resuelta = false` a propósito: si alguien la dio por arreglada
        // y vuelve a pasar, quiere saberlo. Reabrirla es lo correcto.
        repetida.resuelta = false;
        Store.touch(COLECCION, repetida);
        Store.save();
        return repetida;
      }

      const incidencia = {
        id: S.uid(),
        huella: marca,
        tipo,
        mensaje: limpiar(mensaje),
        donde: limpiar(donde),
        // La pila se recorta: las tres primeras líneas dicen dónde saltó, y
        // el resto son las tripas del navegador, que no ayudan a nadie.
        pila: limpiar(String(pila || '').split('\n').slice(0, 3).join('\n')),
        pantalla: (location.hash || '').replace('#', '') || 'inicio',
        version: (window.SYNKRA_CONFIG && window.SYNKRA_CONFIG.version) || '',
        aparato,
        aparatoNombre: Geo && typeof Geo.nombreDispositivo === 'function' ? Geo.nombreDispositivo() : '',
        veces: 1,
        resuelta: false,
        primeraEl: ahora,
        ultimaEl: ahora,
      };

      bucket[COLECCION].push(incidencia);
      Store.touch(COLECCION, incidencia);

      // Se tiran las más viejas YA RESUELTAS antes que las abiertas: una
      // incidencia sin resolver es la que hace falta, por antigua que sea.
      if (bucket[COLECCION].length > MAX_INCIDENCIAS) {
        const porFecha = (a, b) => String(a.ultimaEl).localeCompare(String(b.ultimaEl));
        const sobran = bucket[COLECCION].length - MAX_INCIDENCIAS;
        const candidatas = bucket[COLECCION]
          .slice()
          .sort((a, b) => Number(a.resuelta) - Number(b.resuelta) || porFecha(a, b))
          .slice(-sobran);
        bucket[COLECCION] = bucket[COLECCION].filter((i) => !candidatas.includes(i));
      }

      Store.save();
      return incidencia;
    } catch (_) {
      return null;
    } finally {
      apuntando = false;
    }
  }

  /** Las incidencias del negocio, de la más reciente a la más vieja. */
  function incidencias({ soloAbiertas = false } = {}) {
    const bucket = Store.bucket();
    const lista = Array.isArray(bucket[COLECCION]) ? bucket[COLECCION] : [];
    return lista
      .filter((i) => !soloAbiertas || !i.resuelta)
      .slice()
      .sort((a, b) => String(b.ultimaEl).localeCompare(String(a.ultimaEl)));
  }

  /** Dar una incidencia por arreglada (o reabrirla). */
  function marcarResuelta(id, resuelta = true) {
    const incidencia = incidencias().find((i) => i.id === id);
    if (!incidencia) return null;
    incidencia.resuelta = Boolean(resuelta);
    incidencia.resueltaEl = resuelta ? new Date().toISOString() : null;
    Store.touch(COLECCION, incidencia);
    Store.save();
    return incidencia;
  }

  /* ------------------------------------------------- PARTE DE ESTADO --- */

  /**
   * Cómo está este aparato ahora mismo.
   *
   * Es lo que contesta a un «mándame el estado» desde el panel, y lo que
   * resuelve el 80% de los «no me va» sin que nadie tenga que ver la pantalla
   * de nadie. Todo son números y fechas: ni un dato de cliente.
   */
  async function parteDeEstado() {
    const bucket = Store.bucket();
    const cuenta = (col) => (Array.isArray(bucket[col]) ? bucket[col].length : 0);
    const ficha = Geo.fichaTecnica();
    const sync = typeof Sync?.estado === 'function' ? Sync.estado() : {};

    // Medir el espacio pregunta al navegador y tarda, por eso todo el parte es
    // asíncrono. Si el navegador no lo soporta o falla, se queda en null: un
    // parte incompleto sigue valiendo, uno que revienta no.
    let almacen = null;
    try {
      if (typeof S.medirEspacio === 'function') almacen = await S.medirEspacio();
    } catch (_) {
      almacen = null;
    }

    return {
      hechoEl: new Date().toISOString(),
      aparato: Geo.idDispositivo(),
      nombre: Geo.nombreDispositivo(),
      version: (window.SYNKRA_CONFIG && window.SYNKRA_CONFIG.version) || '',
      modelo: ficha.modelo,
      sistema: ficha.sistema,
      envoltorio: ficha.envoltorio,
      pantalla: ficha.pantalla,
      // Lo que más falla de verdad en Guinea: la línea.
      enLinea: navigator.onLine !== false,
      sincronizacion: {
        destino: sync.destino || 'local',
        activa: Boolean(sync.activo),
        // Lo más revelador del parte. Un número que sube y no baja significa
        // que ese aparato lleva días trabajando contra su propia copia y que
        // nadie más está viendo lo que hace.
        pendientes: Number(sync.pendientes) || 0,
        ultimo: sync.ultimo || null,
      },
      registros: {
        ventas: cuenta('ventas'),
        clientes: cuenta('clientes'),
        productos: cuenta('productos'),
        alumnos: cuenta('alumnos'),
        fichajes: cuenta('fichajes'),
      },
      incidenciasAbiertas: incidencias({ soloAbiertas: true }).length,
      usuarios: Array.isArray(Store.data?.users) ? Store.data.users.length : null,
      almacen,
    };
  }

  /* ------------------------------------------------------- ENGANCHES --- */

  let enganchado = false;

  /**
   * Engancha la captura de errores del navegador.
   *
   * Se llama una vez al arrancar. `error` coge las excepciones que nadie
   * atrapó, y `unhandledrejection` las promesas que fallan sin `catch` — que
   * en esta aplicación, llena de operaciones asíncronas contra IndexedDB y
   * contra el servidor, son la mitad de los fallos reales.
   */
  function arrancar() {
    if (enganchado) return;
    enganchado = true;

    window.addEventListener('error', (e) => {
      // Un `<img>` que no carga también dispara «error», y eso no es un fallo
      // del programa: se distingue en que no trae objeto de error.
      if (!e || (!e.error && !e.message)) return;
      apuntar(e.message || 'Error sin mensaje', {
        donde: `${e.filename || ''}:${e.lineno || 0}`,
        pila: e.error?.stack || '',
      });
    });

    window.addEventListener('unhandledrejection', (e) => {
      const motivo = e?.reason;
      apuntar(motivo?.message || String(motivo || 'Promesa rechazada'), {
        donde: 'promesa sin catch',
        pila: motivo?.stack || '',
        tipo: 'promesa',
      });
    });
  }

  return {
    apuntar,
    incidencias,
    marcarResuelta,
    parteDeEstado,
    limpiar,
    activo,
    activar,
    arrancar,
    COLECCION,
  };
})();

window.Diagnostico = Diagnostico;
