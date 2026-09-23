/* ==========================================================================
   SynkraOS · store.js
   Modelo de datos, persistencia y migraciones.

   Decisión de diseño clave: las personas del negocio viven en UNA sola lista
   (`data.users`). Antes existían `businessUsers` (login) y `empleados` (RRHH)
   con identificadores independientes que nunca casaban, así que nóminas,
   contratos y fichajes jamás encontraban a su empleado.
   ========================================================================== */

const Store = (() => {
  'use strict';

  const DATA_KEY = 'synkraos_data';
  const SESSION_KEY = 'synkraos_session';
  const PREFS_KEY = 'synkraos_prefs';

  const SCHEMA_VERSION = 3;
  const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 h
  const MAX_USERS_PER_BUSINESS = 150;
  const STORAGE_WARN_MB = 4; // solo cuando se guarda en localStorage

  /**
   * Cuántas líneas de histórico se conservan.
   *
   * Estaba en 500 porque cada línea competía por los 5 MB de localStorage.
   * Guardando en IndexedDB caben decenas de miles y no llegan al mega, así que
   * el histórico deja de ser una ventana de unos días y pasa a ser el registro
   * completo: quién cobró qué recibo hace ocho meses es exactamente lo que se
   * consulta cuando una familia reclama.
   */
  const AUDIT_LOG_LIMIT = 20000;
  const AUDIT_LOG_LIMIT_PEQUEÑO = 500;

  /** Colecciones que todo negocio debe tener siempre inicializadas. */
  const COLLECTIONS = [
    'citas', 'reservas', 'productos', 'servicios', 'ventas', 'fichajes',
    'descansos', 'vacaciones', 'tareas', 'contratos', 'turnos', 'nominas',
    'mesas', 'pedidos', 'deliveryOrders', 'chatMessages', 'mensajes', 'clientes',
    'vehiculos', 'ordenes',
    'alumnos', 'clases', 'asistencias', 'calificaciones', 'recibos',
    'dispositivos',
    // El libro de entradas y salidas de almacén. Nació para poder calcular la
    // merma —qué desapareció sin venderse— y ahora además es de donde sale el
    // stock: ver `moverStock`.
    'movimientos',
    // La cadena de facturación (VeriFactu). Ver `js/facturacion.js`: se
    // rellena sola, no hace falta tocarla desde aquí.
    'registrosFacturacion',
    // Quien espera un hueco. Va con la agenda: cuando se cancela una cita,
    // ese hueco tiene quien lo quiera y perderlo es perder dinero.
    'esperas',
    // Lo que le ha fallado a cada aparato. Va aquí, y no en un sitio aparte,
    // porque tiene que VIAJAR: una avería que se queda dentro de la tablet
    // que la sufrió es una avería de la que nadie se entera hasta que el
    // cliente llama. Ver `js/diagnostico.js`.
    'incidencias',
  ];

  /**
   * Tamaño máximo de un adjunto incrustado.
   *
   * Con localStorage no podía pasar de 0,8 MB: había 5 MB para todo y base64
   * infla un 33 %, así que un solo justificante escaneado se llevaba una
   * quinta parte del almacén. En IndexedDB caben gigas, y entonces adjuntar de
   * verdad el justificante de una falta, el contrato firmado o la ficha médica
   * escaneada pasa a ser posible. 25 MB cubre un PDF escaneado de varias
   * páginas; el tope existe solo para que un vídeo pegado por error no se
   * cuele en la sincronización, que sí va por la wifi de Guinea.
   */
  const MAX_ATTACHMENT_MB = 25;
  const MAX_ATTACHMENT_MB_PEQUEÑO = 0.8;

  const MODULE_CATALOG = {
    appointments: { name: 'Citas y reservas', icon: '📅' },
    sales: { name: 'Ventas', icon: '💰' },
    pos: { name: 'Caja / TPV', icon: '🖥️' },
    inventory: { name: 'Inventario', icon: '📦' },
    employees: { name: 'Equipo y fichajes', icon: '👥' },
    shifts: { name: 'Turnos', icon: '🗓️' },
    documents: { name: 'Contratos y documentos', icon: '📄' },
    kitchen: { name: 'Cocina y mesas', icon: '🍳' },
    delivery: { name: 'Delivery', icon: '🚴' },
    loyalty: { name: 'Fidelización', icon: '⭐' },
    vehicles: { name: 'Vehículos', icon: '🚗' },
    workorders: { name: 'Presupuestos y órdenes', icon: '🧾' },
    students: { name: 'Alumnos y familias', icon: '🎓' },
    attendance: { name: 'Asistencia', icon: '📋' },
    grades: { name: 'Notas y boletines', icon: '📊' },
    tuition: { name: 'Recibos escolares', icon: '🧮' },
    chat: { name: 'Soporte Synkra', icon: '💬' },
  };

  /* ------------------------------------------------------------- ALÉRGENOS */

  /**
   * Los catorce alérgenos de declaración obligatoria.
   *
   * No es una función bonita: es el Reglamento (UE) 1169/2011. Un local que
   * sirve comida está obligado a poder informar de estos catorce, y un sistema
   * que no los guarda deja al dueño incumpliendo sin saberlo. Por eso la lista
   * está cerrada y en el código, no en una configuración que alguien pueda
   * dejar a medias.
   *
   * La clave es estable (se guarda en cada producto); el nombre y el icono son
   * solo presentación.
   */
  const ALERGENOS = {
    gluten: { nombre: 'Gluten', icono: '🌾' },
    crustaceos: { nombre: 'Crustáceos', icono: '🦐' },
    huevos: { nombre: 'Huevos', icono: '🥚' },
    pescado: { nombre: 'Pescado', icono: '🐟' },
    cacahuetes: { nombre: 'Cacahuetes', icono: '🥜' },
    soja: { nombre: 'Soja', icono: '🫘' },
    lacteos: { nombre: 'Lácteos', icono: '🥛' },
    frutosCascara: { nombre: 'Frutos de cáscara', icono: '🌰' },
    apio: { nombre: 'Apio', icono: '🥬' },
    mostaza: { nombre: 'Mostaza', icono: '🌭' },
    sesamo: { nombre: 'Sésamo', icono: '🫓' },
    sulfitos: { nombre: 'Sulfitos', icono: '🍷' },
    altramuces: { nombre: 'Altramuces', icono: '🫛' },
    moluscos: { nombre: 'Moluscos', icono: '🦪' },
  };

  /** Los alérgenos de un producto, ya resueltos a nombre e icono. */
  const alergenosDe = (producto) =>
    (producto?.alergenos || [])
      .filter((clave) => ALERGENOS[clave])
      .map((clave) => ({ clave, ...ALERGENOS[clave] }));

  /* --------------------------------------------------------------- TIEMPOS */

  /**
   * Los pases de una comanda.
   *
   * Una cocina no cocina por orden de llegada: saca primero los entrantes de
   * todas las mesas, luego los principales. Sin esto, el postre de la mesa 3
   * salía antes que el segundo de la mesa 1 solo porque se apuntó antes, y la
   * pantalla de cocina no servía para organizar el pase.
   *
   * El orden del objeto es el orden de salida.
   */
  const TIEMPOS = {
    bebida: { nombre: 'Bebidas', icono: '🥤', orden: 0 },
    primero: { nombre: '1er tiempo', icono: '🥗', orden: 1 },
    segundo: { nombre: '2º tiempo', icono: '🍖', orden: 2 },
    postre: { nombre: 'Postres', icono: '🍰', orden: 3 },
  };

  const TIEMPO_POR_DEFECTO = 'segundo';

  /** Datos del pase de una línea, tolerando líneas antiguas sin tiempo. */
  const tiempoDe = (item) => TIEMPOS[item?.tiempo] || TIEMPOS[TIEMPO_POR_DEFECTO];

  const BUSINESS_TYPES = {
    peluqueria: { label: 'Peluquería', icon: '💇' },
    restaurante: { label: 'Restaurante', icon: '🍽️' },
    tienda: { label: 'Tienda', icon: '🛍️' },
    clinica: { label: 'Clínica', icon: '🩺' },
    taller: { label: 'Taller', icon: '🔧' },
    colegio: { label: 'Colegio', icon: '🎓' },
  };

  const BUSINESS_PRESETS = {
    peluqueria: ['appointments', 'sales', 'pos', 'inventory', 'employees', 'shifts', 'documents', 'loyalty', 'chat'],
    restaurante: ['kitchen', 'appointments', 'sales', 'pos', 'inventory', 'employees', 'shifts', 'delivery', 'documents', 'chat'],
    tienda: ['sales', 'pos', 'inventory', 'employees', 'shifts', 'delivery', 'documents', 'loyalty', 'chat'],
    clinica: ['appointments', 'sales', 'pos', 'inventory', 'employees', 'shifts', 'documents', 'loyalty', 'chat'],
    taller: ['vehicles', 'workorders', 'appointments', 'sales', 'pos', 'inventory', 'employees', 'shifts', 'documents', 'loyalty', 'chat'],
    colegio: ['students', 'attendance', 'grades', 'tuition', 'employees', 'shifts', 'documents', 'chat'],
  };

  /**
   * Los importes que no dependen del plan. Es lo que hace que el precio final
   * «dependa de lo que quieran»: se parte del plan y se suman los extras.
   */
  /*
     Tarifa vigente, decidida por dirección.

       Licencia permanente · 3.500 € una vez. Es del cliente para siempre.
       Licencia anual      ·   750 €/año.

     El soporte NO es opcional: sin él no hay respaldo en el servidor, ni
     versiones nuevas, ni nadie a quien llamar, y el sistema se queda solo en
     la tablet del cliente. Va obligatorio mientras dure la licencia; con la
     permanente, un mínimo de tres años.

       Soporte obligatorio ·    50 €/mes los primeros 3 años. Incluye la
                                 garantía, que en esos tres años no se cobra
                                 aparte.
       Ampliación          ·    75 €/mes a partir del cuarto año, para quien
                                 quiera seguir cubierto.

     Se puede pagar al mes, al año, o junto con la licencia de una vez.
  */
  const DEFAULT_TARIFA = {
    licenciaPermanente: 3500,
    licenciaAnual: 750,
    soporteMensual: 50,
    soporteAmpliadoMensual: 75,
    soporteObligatorioAnios: 3,
    dispositivoExtra: 40, // por cada dispositivo por encima de los del plan
    moduloExtra: 90, // añadir un módulo suelto a un plan que no lo trae
    instalacion: 120, // desplazamiento y puesta en marcha en el local
    formacionHora: 35, // formación adicional al equipo
    soporteIncluidoMeses: 12, // mantenimiento incluido con la compra
    descuentoAnualPct: 15, // descuento si pagan el mantenimiento por adelantado
  };

  /**
   * Chuletas de venta e instalación. Viven en el código, no solo en los datos
   * de demostración, para poder reinstalarlas en cualquier momento desde
   * Wiki → Chuletas de Synkra sin perder las notas propias.
   *
   * Se identifican por `clave`: al reinstalar se sobrescribe la que ya existe
   * con esa clave en lugar de duplicarla.
   */
  const SALES_KIT = [
    {
      clave: 'planes',
      titulo: 'Qué diferencia a cada plan (y cómo contarlo)',
      categoria: 'Ventas',
      contenido: [
        'LO PRIMERO, Y SIEMPRE: esto SE COMPRA, no se alquila.',
        'Un solo pago y la licencia es suya para siempre. Ni cuotas ni caducidad.',
        'Es el mejor argumento que tienes: dilo en la primera frase.',
        '',
        'La escalera va de menos a más. Nunca empieces por el precio: empieza por el',
        'problema que tiene delante.',
        '',
        'PRUEBA · 15 días · 1 dispositivo · gratis',
        '  Agenda, ventas, equipo y soporte. Es para que lo toquen, no para trabajar.',
        '  Frase: «Te lo dejo 15 días en tu tablet. Si no te ha ahorrado tiempo, no me llames.»',
        '',
        'BETA · 90 días · 5 dispositivos · gratis',
        '  Todo abierto. Se da a los primeros clientes a cambio de opinión y de poder nombrarlos.',
        '  Frase: «Te lo doy tres meses completo. Lo único que te pido es que me digas qué te falta.»',
        '',
        'BÁSICO · 500 € · 3 dispositivos · para siempre',
        '  Agenda, ventas, TPV, inventario, equipo y fichajes, turnos y soporte.',
        '  NO lleva: contratos y documentos, fidelización, ni lo específico del sector',
        '  (cocina y mesas, delivery, vehículos, órdenes de taller).',
        '  Frase: «Si sois tú y una persona más, con esto vas sobrado.»',
        '',
        'COMPLETO · 750 € · 6 dispositivos · para siempre',
        '  Todos los módulos de su sector. Es el que deberías cerrar casi siempre.',
        '  Lo que añade sobre Básico es lo que más se nota: contratos del personal,',
        '  fidelización de clientes y el módulo propio de su negocio.',
        '  Frase: «Por 250 € más lo tienes todo, y es una vez en la vida.»',
        '',
        'MULTI-LOCAL · 1.000 € · 15 dispositivos · para siempre',
        '  Lo mismo que Completo con dispositivos para varios locales o turnos.',
        '  Frase: «Si tienes dos sitios, esto sale más barato que dos licencias sueltas.»',
        '',
        'LO QUE SE SUMA SI PIDEN MÁS',
        '  Dispositivo adicional        40 €',
        '  Módulo suelto añadido        90 €',
        '  Instalación en el local     120 €',
        '  Formación extra (hora)       35 €',
        '  Mantenimiento anual     120-200 € · TRES primeros años incluidos · OPCIONAL',
        '',
        'REGLA: entre Básico y Completo hay 250 € una sola vez. Si dudan, que se lleven',
        'Completo: subir después cuesta otra conversación y otra visita.',
        '',
        'EL MANTENIMIENTO ES OPCIONAL Y HAY QUE DECIRLO',
        '  Si no lo pagan, el programa sigue funcionando exactamente igual para siempre.',
        '  Lo que dejan de tener es soporte y versiones nuevas. Decirlo claro genera',
        '  más confianza que esconderlo, y casi todos acaban pagándolo.',
      ].join('\n'),
    },
    {
      clave: 'objeciones',
      titulo: 'Objeciones: qué te van a decir y qué responder',
      categoria: 'Ventas',
      contenido: [
        '«Es caro.»',
        '  → ¿Comparado con qué? Suma lo que pagarías al mes en TPV, agenda online y',
        '    control de fichajes: rondan los 60 €. En un año son 720 €, y al año',
        '    siguiente otros 720. Esto se paga UNA VEZ y es tuyo. En diez meses',
        '    ya te ha salido más barato, y de ahí en adelante es gratis.',
        '    Esta cuenta es tu mejor argumento: hazla delante de él, en papel.',
        '',
        '«¿Y esto es una cuota mensual?»',
        '  → No. Se compra una vez y es tuyo para siempre. Sin caducidad y sin recibos.',
        '    Lo único opcional es el mantenimiento anual, y si no lo pagas el',
        '    programa sigue funcionando igual.',
        '',
        '«Ya tengo un programa.»',
        '  → Perfecto, ¿y los fichajes? ¿Y las citas? Casi nadie lo tiene todo en uno.',
        '    No vengo a cambiarte el TPV, vengo a que dejes de tener cuatro cosas.',
        '',
        '«Mi gente no sabe de ordenadores.»',
        '  → Por eso hay una tablet fija en barra y un móvil por persona. Fichar son dos toques.',
        '    Lo instalo yo, lo dejo funcionando y el primer día fichamos juntos.',
        '',
        '«¿Y si se cae internet?»',
        '  → Sigue funcionando. Los datos están en el propio dispositivo, no en una web.',
        '    Esto es de lo que más convence: enséñalo quitando el wifi delante de ellos.',
        '',
        '«¿Y si me quedo sin el programa?»',
        '  → Los datos son tuyos y se exportan a un archivo cuando quieras.',
        '    Ajustes → Copia de seguridad → Exportar. Enséñaselo.',
        '',
        '«Déjame pensarlo.»',
        '  → No insistas. Ofrece la Prueba de 15 días y ponle fecha de vuelta en el calendario',
        '    delante de él. Sin fecha, «me lo pienso» es un no.',
        '',
        '«¿Me lo dejas más barato?»',
        '  → Margen: puedes quitar la instalación (120 €) y bajar hasta un 10 % del plan.',
        '    Por debajo de 450 € en Básico y 650 € en Completo, NO. Cuenta las horas:',
        '    la visita, la instalación, la formación y el primer mes de llamadas.',
        '  → Mejor que bajar el precio: regala un dispositivo extra o dos horas de',
        '    formación. Le suena igual de bien y a ti te cuesta mucho menos.',
        '',
        '«¿Puedo pagarlo a plazos?»',
        '  → Sí: mitad a la firma y mitad al mes de estar funcionando. Nunca entregues',
        '    la licencia sin haber cobrado al menos la mitad.',
      ].join('\n'),
    },
    {
      clave: 'demo',
      titulo: 'La demo de 20 minutos, paso a paso',
      categoria: 'Ventas',
      contenido: [
        'Vas con la tablet ya cargada y con datos de un negocio parecido al suyo.',
        'No abras Ajustes. No enseñes el panel de Synkra. Enseña SU día.',
        '',
        'MIN 0-2 · «Enséñame cómo llevas hoy los horarios.»',
        '  Que hable él. Toma nota de la palabra exacta que use para su problema.',
        '',
        'MIN 2-6 · Fichaje',
        '  Fichas tú de entrada, firmas con el dedo, sale la hora. Dos toques.',
        '  Di: «esto es lo que te pediría Inspección».',
        '',
        'MIN 6-11 · Su módulo',
        '  Restaurante → mesas y comandas a cocina.',
        '  Taller → ficha del coche, presupuesto, orden.',
        '  Peluquería o clínica → agenda del día y la ficha del cliente.',
        '',
        'MIN 11-14 · Cobro',
        '  Una venta en el TPV, de principio a fin.',
        '',
        'MIN 14-16 · El truco',
        '  Quita el wifi y sigue usándola. Silencio. Que lo vea.',
        '',
        'MIN 16-20 · Cierre',
        '  Imprime el cierre del día delante de él y déjaselo en la mano.',
        '  «Esto lo tendrías cada noche sin hacer nada.»',
        '  Y entonces, solo entonces, el precio.',
      ].join('\n'),
    },
    {
      clave: 'precios',
      titulo: 'Precios, descuentos y hasta dónde puedes bajar',
      categoria: 'Ventas',
      contenido: [
        'TARIFA · pago único, licencia para siempre',
        '  Básico        500 €    3 dispositivos',
        '  Completo      750 €    6 dispositivos   ← el objetivo',
        '  Multi-local  1.000 €  15 dispositivos',
        '',
        'EXTRAS',
        '  Dispositivo adicional     40 €',
        '  Módulo suelto             90 €',
        '  Instalación en el local  120 €',
        '  Formación (hora)          35 €',
        '',
        'DESPUÉS DE LA VENTA',
        '  Mantenimiento anual: 120 € (Básico), 150 € (Completo), 200 € (Multi).',
        '  Los tres primeros años van incluidos, que es lo que promete synkraos.es.',
        '  A partir de ahí es OPCIONAL: sin él la app sigue funcionando,',
        '  pero no hay soporte ni versiones nuevas.',
        '  Pagándolo por adelantado, 15 % de descuento.',
        '',
        'SUELO DE PRECIO · no bajes de aquí',
        '  Básico 450 € · Completo 650 € · Multi 900 €.',
        '  Antes de bajar el precio, quita la instalación o regala un dispositivo:',
        '  suena igual de bien y te cuesta mucho menos.',
        '',
        'FORMA DE COBRO',
        '  Mitad a la firma, mitad al mes de estar funcionando.',
        '  NUNCA entregues la licencia sin haber cobrado al menos la mitad.',
        '',
        'REFERIDOS',
        '  Cliente que trae cliente: 100 € para él (en metálico o en mantenimiento),',
        '  cuando el nuevo haya pagado. No antes.',
        '',
        'LO QUE NO ESTÁ INCLUIDO',
        '  Los dispositivos. La tablet, los móviles y la tele los pone el cliente,',
        '  o se los compras tú y se los facturas aparte. Nunca los metas en el precio',
        '  de la licencia: te comen el margen y encima cargas con la garantía.',
        '',
        'LA CUENTA QUE CONVENCE',
        '  Un TPV + agenda online + fichajes por suscripción: ~60 €/mes = 720 €/año.',
        '  SynkraOS Completo: 750 € UNA VEZ. Al mes 11 ya está amortizado.',
        '  Hazla en papel delante de él.',
      ].join('\n'),
    },
    {
      clave: 'legal',
      titulo: 'Registro de jornada en ESPAÑA: lo que puedes y no puedes decir',
      categoria: 'Legal',
      contenido: [
        'LO QUE ES CIERTO Y PUEDES DECIR',
        '  El registro diario de jornada es obligatorio en España para todas las',
        '  empresas con personal por cuenta ajena (RD-ley 8/2019).',
        '  Hay que anotar hora de inicio y de fin de cada trabajador, cada día.',
        '  El registro se conserva cuatro años y debe estar a disposición de la',
        '  Inspección de Trabajo, del trabajador y de sus representantes.',
        '',
        'CÓMO AYUDA SYNKRAOS',
        '  Registra entrada y salida con hora, y guarda una firma del trabajador',
        '  como prueba de que ese fichaje lo hizo él.',
        '  El cierre diario y el balance mensual se imprimen o se guardan en PDF.',
        '',
        'LO QUE NO DEBES DECIR NUNCA',
        '  No prometas que la app «cumple la ley» ni que «te libra de una sanción».',
        '  Quien cumple es la empresa; la app es la herramienta. Si te preguntan por',
        '  su caso concreto, que lo consulten con su gestoría.',
        '  No inventes importes de multas.',
        '',
        'PROTECCIÓN DE DATOS',
        '  Los datos del personal son datos personales. Vive todo en el dispositivo',
        '  del cliente, y él es el responsable del tratamiento. Que lo hable con su',
        '  gestoría igual que hace con las nóminas.',
      ].join('\n'),
    },
    {
      clave: 'guinea',
      titulo: 'Guinea Ecuatorial: lo que cambia respecto a España',
      categoria: 'Legal',
      contenido: [
        'LO PRIMERO: la chuleta del registro de jornada NO vale aquí.',
        '  El RD-ley 8/2019 y el RGPD son normativa española y europea. En Guinea',
        '  Ecuatorial rige su propia Ley General del Trabajo. NUNCA vendas el',
        '  fichaje diciendo «es obligatorio por ley»: no sabes si lo es y te van a',
        '  pillar. Véndelo por lo que hace: saber quién entra, a qué hora y cuánto',
        '  trabaja cada mes para pagar bien las nóminas.',
        '  Si el cliente pregunta por su obligación legal, que lo consulte con su',
        '  asesor allí. Punto.',
        '',
        'LO QUE JUEGA A FAVOR',
        '  El español es lengua oficial: la app ya está en su idioma, sin traducir.',
        '  La conexión es peor y más cara que aquí, y hay cortes de luz. Que la app',
        '  funcione sin internet deja de ser un extra y pasa a ser LA razón de',
        '  compra. Empieza la demo por ahí.',
        '',
        'DINERO',
        '  La moneda es el franco CFA de África Central (XAF), con cambio fijo:',
        '  1 € = 655,957 XAF. No fluctúa, así que puedes dar precios en euros y',
        '  convertir. Deja el importe en las dos monedas en el presupuesto.',
        '  Cobrar por transferencia internacional es lento y con comisiones:',
        '  acuerda el medio de pago ANTES de viajar, no cuando ya estás allí.',
        '',
        'DISPOSITIVOS',
        '  Comprarlos allí sale caro y la variedad es escasa. Llevarlos desde',
        '  España significa aduana: pregunta antes qué se paga y quién lo paga.',
        '  Ponlo en el contrato o te lo comes tú.',
        '  Añade SIEMPRE un SAI (batería) para el router y la tablet de mostrador.',
        '  Las tablets y los móviles ya llevan batería, y eso aquí es una ventaja',
        '  enorme: un corte de luz no para el negocio.',
        '',
        'SOPORTE A DISTANCIA',
        '  No vas a poder pasarte por allí. Eso cambia la instalación:',
        '  · Deja MÁS formación hecha y un manual impreso en el local.',
        '  · Enseña la copia de seguridad a dos personas, no a una.',
        '  · Nombra un responsable en el cliente que sea tu contacto único.',
        '  · Emite la licencia con margen de sobra: quedarte sin licencia a 5.000 km',
        '    y sin conexión es el peor escenario posible.',
        '',
        'LO QUE NO DEBES PROMETER',
        '  Ni soporte presencial, ni tiempos de respuesta de un día, ni sustituir',
        '  un aparato roto en 48 horas. No puedes cumplirlo y lo sabes.',
      ].join('\n'),
    },
    {
      clave: 'colegios',
      titulo: 'Vender a un colegio: qué les duele de verdad',
      categoria: 'Ventas',
      contenido: [
        'UN COLEGIO NO COMPRA UN «PROGRAMA DE GESTIÓN». Compra dejar de perder',
        'tiempo en tres cosas concretas. Habla de esas tres.',
        '',
        '1 · PASAR LISTA Y QUE QUEDE REGISTRADO',
        '  Hoy va en papel y se pierde. Con la app son dos toques por alumno y',
        '  queda el histórico. Cuando una familia dice «mi hijo sí fue», hay dato.',
        '  Enseña el aviso médico saltando al lado del nombre: eso lo venden solo.',
        '',
        '2 · LOS RECIBOS DE LAS FAMILIAS',
        '  Es lo que más duele. Saber quién ha pagado y quién no, sin cuadernos.',
        '  Se emiten todos los del mes de una vez y se ve la lista de morosos.',
        '  Aquí está el dinero de la venta: un colegio de 200 alumnos que no sabe',
        '  quién debe está perdiendo mucho más de 750 € al año.',
        '',
        '3 · LOS BOLETINES DE NOTAS',
        '  Se rellenan a mano tres veces al año. Con la app se pone la nota en la',
        '  cuadrícula y salen todos los boletines de la clase impresos de golpe.',
        '  Haz esto en la demo, delante del director. Es el momento que cierra.',
        '',
        'CON QUIÉN HABLAR',
        '  Con la dirección o la administración, NUNCA solo con un profesor.',
        '  Quien firma es quien lleva las cuotas. Al profesorado enséñaselo después',
        '  y con calma: si el claustro se pone en contra, la venta se cae.',
        '',
        'PLAN QUE LES ENCAJA',
        '  Básico (500 €) lleva alumnos y asistencia: sirve a un colegio pequeño.',
        '  Completo (750 €) añade notas y recibos, que es lo que de verdad quieren.',
        '  Frase: «Con Básico dejas de pasar lista en papel. Con Completo dejas',
        '   también de perseguir los recibos y de rellenar boletines a mano.»',
        '',
        'CUÁNDO LLAMAR',
        '  Antes de que empiece el curso, no a mitad. En junio y en septiembre',
        '  tienen la cabeza en organizarse; en febrero, en sobrevivir.',
      ].join('\n'),
    },
    {
      clave: 'instalacion',
      titulo: 'Instalación en el cliente, paso a paso',
      categoria: 'Instalación',
      contenido: [
        'ANTES DE SALIR DE CASA',
        '  Negocio creado en el panel, con su sector y sus módulos.',
        '  Licencia emitida y el JSON descargado.',
        '  Tablet cargada, cable, regleta y el contrato impreso.',
        '',
        'EN EL LOCAL (1 hora larga)',
        '  1. Abrir la URL en Chrome (Android) o Safari (iPad).',
        '  2. Añadir a pantalla de inicio, en todos los dispositivos.',
        '  3. Instalar la licencia en cada uno: un archivo, una vez por aparato.',
        '  4. Tablet de barra: fijado de pantalla con PIN, pantalla que no se apague,',
        '     rotación bloqueada y optimización de batería desactivada para Chrome.',
        '  5. Dar de alta al equipo. Cada uno crea su contraseña delante de ti.',
        '  6. Hacer el primer fichaje con ellos, uno por uno.',
        '  7. Enseñar al dueño dónde está la copia de seguridad y hacer una juntos.',
        '',
        'ANTES DE IRTE',
        '  Deja el móvil de soporte apuntado en la tablet.',
        '  Avisa de que la licencia caduca y de que le llegará un aviso 15 días antes.',
        '  Queda para llamar a la semana. Esa llamada evita la mitad de las bajas.',
      ].join('\n'),
    },
    {
      clave: 'soporte',
      titulo: 'Las preguntas técnicas que te van a hacer',
      categoria: 'Soporte',
      contenido: [
        '«¿Dónde están mis datos?»',
        '  En el propio dispositivo, no en internet. Por eso funciona sin conexión.',
        '  Contrapartida honesta: si se borran los datos del navegador o se',
        '  restablece la tablet, se pierden. Por eso las copias son importantes.',
        '',
        '«¿Se ve lo mismo en la tablet y en el móvil?»',
        '  Cada dispositivo guarda lo suyo. Hoy no se sincronizan entre ellos.',
        '  Dilo claro. Es lo siguiente que estamos montando; no lo vendas como hecho.',
        '',
        '«Se me ha quedado la versión antigua.»',
        '  Se sube VERSION en sw.js al publicar. Si no, la tablet sigue con la vieja.',
        '',
        '«No me deja entrar, dice que la licencia caducó.»',
        '  Emitir una nueva desde Licencias → Renovar, pasarle el archivo e instalarla.',
        '  Los datos del negocio NO se tocan: al instalarla vuelve todo como estaba.',
        '',
        '«Me he quedado sin la contraseña.»',
        '  Desde Equipo, el administrador del negocio la puede resetear.',
        '  Si es el propio administrador, se hace desde el panel de Synkra.',
        '',
        '«¿Puedo usarlo en casa también?»',
        '  Cada licencia lleva un número de dispositivos. Si necesita más, son 40 €',
        '  por dispositivo: se emite una licencia nueva con el número ampliado y se',
        '  instala en todos. No cuesta más trabajo que la primera vez.',
      ].join('\n'),
    },
    {
      clave: 'renovaciones',
      titulo: 'Mantenimiento anual: cuándo llamar y qué decir',
      categoria: 'Soporte',
      contenido: [
        'OJO: la licencia comprada NO caduca. Aquí no se renueva nada obligatorio.',
        'Lo que se ofrece al año es el mantenimiento, y es opcional.',
        '',
        'CUÁNDO LLAMAR',
        '  Un mes antes de que se cumpla el año de la entrega.',
        '  Llama tú. Si esperas a que llamen ellos, no llaman.',
        '',
        'QUÉ DECIR',
        '  «Se cumple el año. Tu programa sigue funcionando igual, eso no cambia.',
        '   Lo que se acaba es el soporte y las versiones nuevas. ¿Te lo renuevo?»',
        '  Di primero lo que NO pierde. Genera confianza y venden más así.',
        '',
        'CÓMO SUBIR LA VENTA',
        '  Es el momento natural de preguntar si han crecido: más dispositivos,',
        '  otro local, el módulo que no compraron. Ahí está el dinero de verdad,',
        '  no en los 150 € del mantenimiento.',
        '',
        'SI NO LO QUIERE',
        '  Perfecto, y que se note que no pasa nada. Sigue funcionando todo.',
        '  Apunta la fecha y vuelve a llamar al año siguiente: muchos lo contratan',
        '  la segunda vez, cuando echan de menos una versión nueva.',
        '',
        'LICENCIAS CON FECHA (prueba y beta)',
        '  Esas sí caducan. A los 15 días el cliente ve el aviso al entrar y a los',
        '  30 aparece en Alertas. Cuando caduca, la app deja de dar acceso pero',
        '  los datos siguen intactos: al instalar la licencia comprada vuelve',
        '  todo con su histórico donde lo dejó. Díselo, quita mucho miedo.',
      ].join('\n'),
    },
  ];

  const DEFAULT_HOURS = {
    mon: { open: '09:00', close: '20:00' },
    tue: { open: '09:00', close: '20:00' },
    wed: { open: '09:00', close: '20:00' },
    thu: { open: '09:00', close: '20:00' },
    fri: { open: '09:00', close: '20:00' },
    sat: { open: '10:00', close: '14:00' },
    sun: { open: '', close: '' },
  };

  /* -------------------------------------------------------------- ESTADO -- */

  let data = emptyData();
  let currentUser = null;
  let currentBusiness = null;

  /** Lo que concede la licencia con la que se ha entrado. Ver `hasModule`. */
  let licenseGrant = null;

  /** Colecciones internas de Synkra: la empresa gestionada con su propio producto. */
  /* `apuntes` es la agenda personal de cada admin de Synkra: «el martes llamar
     a la clínica», «el 12 viaje a Malabo». Va aquí y no en el bucket de un
     negocio porque no es de ningún negocio — es de la persona. Ver
     `js/avisos.js` y la vista Calendario. */
  const SYNKRA_COLLECTIONS = ['leads', 'facturas', 'contratos', 'nominas', 'referidos', 'wiki', 'apuntes'];

  function emptyData() {
    return {
      schemaVersion: SCHEMA_VERSION,
      synkraUsers: [],
      businesses: [],
      users: [],
      businessData: {},
      // Catálogo de planes de licencia (beta, prueba, completo…), editable
      // desde Licencias → Planes. Arranca con los de fábrica; si Álvaro los
      // edita o borra, `normalizeData` respeta lo guardado.
      planes: License.PLAN_PRESETS.map(License.normalizePlan),
      tarifa: { ...DEFAULT_TARIFA },
      licencias: [],
      synkra: { leads: [], facturas: [], contratos: [], nominas: [], referidos: [], wiki: [], apuntes: [] },
      auditLog: [],
      // Registro de cambios pendientes de subir al servidor. Ver `track()`.
      outbox: [],
      security: { loginAttempts: {} },
    };
  }

  /* ---------------------------------------------------- CONTRASEÑAS (hash) */

  const subtle = window.crypto && window.crypto.subtle;

  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  function randomSalt() {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return toHex(bytes);
  }

  /**
   * Deriva la contraseña con PBKDF2-SHA256 cuando hay contexto seguro.
   *
   * Aviso honesto: esto protege frente a la lectura casual del localStorage,
   * pero una app 100 % cliente NUNCA es un control de acceso real. Para
   * producción, la validación debe ocurrir en un servidor.
   */
  async function hashPassword(password, salt = randomSalt()) {
    if (!subtle) {
      // Contexto no seguro (http:// sin localhost): degradamos, avisando.
      let hash = 0;
      const input = `${salt}:${password}`;
      for (let i = 0; i < input.length; i += 1) {
        hash = (hash << 5) - hash + input.charCodeAt(i);
        hash |= 0;
      }
      return { salt, hash: `weak$${(hash >>> 0).toString(16)}` };
    }

    const encoder = new TextEncoder();
    const key = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 120000, hash: 'SHA-256' },
      key,
      256
    );
    return { salt, hash: toHex(bits) };
  }

  /** Compara dos cadenas sin filtrar por dónde difieren (tiempo constante). */
  function tiempoConstanteIguales(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  async function verifyPassword(password, salt, expectedHash) {
    if (!expectedHash) return false;
    const { hash } = await hashPassword(password, salt);
    // Comparación de tiempo constante sobre cadenas de longitud conocida.
    if (hash.length !== expectedHash.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i += 1) diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    return diff === 0;
  }

  /* --------------------------------------------------------- PERSISTENCIA -- */

  /** Garantiza que un negocio tiene todas sus colecciones creadas. */
  function ensureBusinessData(businessId) {
    if (!businessId) return null;
    const bucket = data.businessData[businessId] || (data.businessData[businessId] = {});
    for (const key of COLLECTIONS) {
      if (!Array.isArray(bucket[key])) bucket[key] = [];
    }
    // Los productos que vengan de una versión anterior estrenan libro aquí:
    // es el único sitio por el que pasan todos los negocios al abrirse.
    estrenarLibroDeStock(bucket, businessId);
    return bucket;
  }

  /**
   * Pasa a ser el negocio abierto.
   *
   * Va por aquí y no dentro de `normalizeBusiness` porque esa se usa también
   * para dar de alta negocios y para fabricar los de ejemplo: si la moneda se
   * aplicara ahí, la última ficha tocada le cambiaría los precios al negocio
   * que está abierto en pantalla.
   */
  function abrirNegocio(business) {
    currentBusiness = business ? normalizeBusiness(business) : null;
    S.usarMoneda(currentBusiness?.config?.moneda || 'EUR');
    return currentBusiness;
  }

  function normalizeBusiness(business) {
    business.modules = Array.isArray(business.modules) ? business.modules : BUSINESS_PRESETS[business.type] || [];
    business.config = business.config || {};
    business.config.hours = { ...DEFAULT_HOURS, ...(business.config.hours || {}) };
    business.config.notifications = {
      stock: true,
      citas: true,
      ventas: true,
      ...(business.config.notifications || {}),
    };
    // Los negocios dados de alta antes de que existiera este ajuste se quedan
    // en euros, que es lo que llevaban viendo: cambiarles la moneda por sorpresa
    // sería peor que no tener el ajuste.
    if (!S.MONEDAS[business.config.moneda]) business.config.moneda = 'EUR';
    return business;
  }

  /** Repara el objeto cargado: rellena huecos y aplica migraciones. */
  function normalizeData(raw) {
    const next = { ...emptyData(), ...(raw || {}) };
    next.synkraUsers = Array.isArray(next.synkraUsers) ? next.synkraUsers : [];
    next.businesses = Array.isArray(next.businesses) ? next.businesses : [];
    next.users = Array.isArray(next.users) ? next.users : [];
    next.auditLog = Array.isArray(next.auditLog) ? next.auditLog : [];
    next.licencias = Array.isArray(next.licencias) ? next.licencias : [];

    // Si en el almacén hay catálogo, manda ese: los planes editados o
    // borrados no vuelven a aparecer en cada arranque. Si no lo hay (datos de
    // una versión anterior), se queda el de fábrica que puso `emptyData`.
    if (Array.isArray(raw?.planes)) next.planes = raw.planes.map(License.normalizePlan);
    else next.planes = next.planes.map(License.normalizePlan);

    next.tarifa = { ...DEFAULT_TARIFA, ...(next.tarifa && typeof next.tarifa === 'object' ? next.tarifa : {}) };
    next.outbox = Array.isArray(next.outbox) ? next.outbox : [];
    next.synkra = next.synkra && typeof next.synkra === 'object' ? next.synkra : {};
    for (const key of SYNKRA_COLLECTIONS) {
      if (!Array.isArray(next.synkra[key])) next.synkra[key] = [];
    }
    next.businessData = next.businessData && typeof next.businessData === 'object' ? next.businessData : {};
    next.security = next.security && typeof next.security === 'object' ? next.security : { loginAttempts: {} };
    next.security.loginAttempts = next.security.loginAttempts || {};

    // v1 → v2: fusiona `businessUsers` + `empleados` en una única lista `users`.
    if (Array.isArray(raw?.businessUsers) && !raw?.users) {
      next.users = raw.businessUsers.map((user) => ({
        id: String(user.id),
        businessId: user.businessId,
        name: user.name,
        email: user.email,
        role: user.role === 'admin' ? 'admin' : 'empleado',
        position: user.position || '',
        phone: user.phone || '',
        salary: Number(user.salary) || 0,
        status: user.estado === 'inactivo' ? 'inactivo' : 'activo',
        mustSetPassword: !user.password,
        legacyPassword: user.password || '',
        createdAt: user.createdAt || new Date().toISOString(),
      }));

      // Los antiguos `empleados` solo aportan datos de RRHH: los volcamos
      // sobre el usuario que coincida por nombre y descartamos el resto.
      for (const [businessId, bucket] of Object.entries(raw.businessData || {})) {
        for (const employee of bucket.empleados || []) {
          const match = next.users.find(
            (user) => user.businessId === businessId && S.normalize(user.name) === S.normalize(employee.nombre)
          );
          if (match) {
            match.position = match.position || employee.rol || '';
            match.phone = match.phone || employee.telefono || '';
            match.salary = match.salary || Number(employee.salario) || 0;
          }
        }
      }
    }

    next.businesses.forEach(normalizeBusiness);
    next.users.forEach((user) => {
      user.id = String(user.id);
      user.salary = Number(user.salary) || 0;
      user.status = user.status === 'inactivo' ? 'inactivo' : 'activo';
    });
    next.synkraUsers.forEach((user) => {
      user.id = String(user.id);
    });

    /*
       v3 → v4: la figura de propietario.

       Una instalación anterior no tiene a nadie marcado. Si se dejara así,
       NADIE podría dar de alta ni de baja administradores y el panel quedaría
       congelado. Se marca al más antiguo, que es quien montó la instalación.
    */
    if (next.synkraUsers.length && !next.synkraUsers.some((u) => u.propietario === true)) {
      const fundador = [...next.synkraUsers].sort((a, b) =>
        String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      )[0];
      if (fundador) fundador.propietario = true;
    }

    // Todo negocio debe tener su bucket, aunque nunca se haya usado.
    const previous = data;
    data = next;
    for (const business of next.businesses) ensureBusinessData(business.id);
    for (const bucket of Object.values(next.businessData)) {
      delete bucket.empleados;
      migrarAsistencias(bucket);
    }
    data = previous;

    next.schemaVersion = SCHEMA_VERSION;
    olvidarResumen();
    return next;
  }

  /**
   * Dónde viven los datos: en IndexedDB si el navegador lo permite (gigas), y
   * si no en `localStorage` (unos 5 MB). Se decide una vez al arrancar y no
   * vuelve a cambiar durante la sesión.
   */
  let enAlmacenGrande = false;

  function datosDeTexto(texto, origen) {
    if (!texto) return null;
    try {
      return JSON.parse(texto);
    } catch (error) {
      console.error(`[SynkraOS] Datos corruptos en ${origen}:`, error);
      // El original no se tira: se aparta con la fecha para poder rescatarlo a
      // mano. Antes esta copia iba a localStorage, donde no cabía justo
      // cuando más falta hacía.
      try {
        if (enAlmacenGrande) S.almacen.escribir(`${DATA_KEY}_corrupto_${Date.now()}`, texto);
        else S.storage.set(`${DATA_KEY}_corrupto_${Date.now()}`, texto);
      } catch (_) {
        /* sin sitio para la copia: seguimos igualmente */
      }
      S.toast('Los datos guardados estaban dañados. Se ha restaurado la demo.', 'warning', 6000);
      return null;
    }
  }

  /**
   * Carga los datos y, la primera vez, los muda de `localStorage` a IndexedDB.
   *
   * La mudanza tiene que dejar los datos escritos en el sitio nuevo **antes**
   * de borrarlos del viejo. Si se corta la luz por medio, en el peor caso
   * quedan las dos copias y la siguiente carga se queda con la nueva.
   */
  async function cargar() {
    enAlmacenGrande = await S.almacen.comprobar();

    let texto = null;
    if (enAlmacenGrande) {
      texto = await S.almacen.leer(DATA_KEY);
      if (!texto) {
        const viejo = S.storage.get(DATA_KEY);
        if (viejo) {
          if (await S.almacen.escribir(DATA_KEY, viejo)) {
            texto = viejo;
            S.storage.remove(DATA_KEY); // libera los 5 MB de antes
          } else {
            // No se pudo escribir en el sitio nuevo: se sigue con el viejo,
            // que es lo único que hay.
            enAlmacenGrande = false;
            texto = viejo;
          }
        }
      }
    } else {
      texto = S.storage.get(DATA_KEY);
    }

    data = normalizeData(datosDeTexto(texto, enAlmacenGrande ? 'IndexedDB' : 'localStorage'));
    return data;
  }

  /*
     Guardar de verdad cuesta caro, y se llamaba en cada toque.

     `JSON.stringify` del almacén entero de un colegio de 360 alumnos son
     104 ms medidos en una tablet barata, y `save()` completo 141. Pasar lista
     son 360 toques: 50 segundos de tablet parada solo reescribiendo cosas que
     no habían cambiado, y con la pantalla bloqueada mientras tanto, porque
     `stringify` es síncrono.

     Ahora `save()` apunta que hay que guardar y devuelve. El guardado real
     ocurre una vez, cuando la mano deja de tocar. Diez marcas seguidas
     escriben una vez, no diez.

     Lo que NO se toca: si el aparato se apaga entre el toque y el guardado se
     perdería ese último cambio. Por eso el retraso es de 400 ms (menos que lo
     que se tarda en levantar el dedo y mirar la pantalla), se fuerza el
     guardado al ocultarse la pestaña y `guardarYa()` sigue existiendo para lo
     que no puede esperar: cerrar sesión, exportar, cobrar.
  */
  const RETRASO_GUARDADO_MS = 400;
  let guardadoPendiente = null;
  let ultimoResultado = true;

  /*
     Dos ventanas de la app abiertas a la vez se pisaban los datos.

     Cada una tiene el almacén entero en memoria y lo escribe entero al
     guardar. La ventana A matricula a Ana; la ventana B, que cargó antes y no
     sabe nada de Ana, matricula a Luis y escribe SU copia encima: Ana
     desaparece sin un mensaje, sin un error, sin nada.

     No se arregla mezclando: mezclar dos copias completas del negocio a ciegas
     es peor que el problema. Se arregla no dejando que pase. La ventana que
     llega segunda se declara de solo lectura y lo dice claramente, que es lo
     que hace cualquier programa que abre un archivo ya abierto.

     El turno se apunta en `localStorage` con la hora, y se refresca cada pocos
     segundos. Si una ventana se cierra de golpe (o se va la luz), su turno
     caduca solo y la siguiente lo coge sin que nadie tenga que hacer nada.
  */
  const TURNO_KEY = 'synkraos_turno';
  const TURNO_LATIDO_MS = 3000;
  const TURNO_CADUCA_MS = 10000;

  const miTurno = `t_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  let tengoElTurno = true;
  let latido = null;

  const turnoGuardado = () => {
    const crudo = S.storage.json(TURNO_KEY, null);
    if (!crudo || typeof crudo !== 'object') return null;
    if (!Number.isFinite(crudo.at) || Date.now() - crudo.at > TURNO_CADUCA_MS) return null;
    return crudo;
  };

  /**
   * Pide el turno de escritura. Devuelve true si es nuestro.
   *
   * `forzar` es para cuando el usuario decide, sabiendo lo que hace, que la
   * ventana buena es esta: la otra se dará cuenta en su siguiente latido.
   */
  function pedirTurno({ forzar = false } = {}) {
    const ajeno = turnoGuardado();
    tengoElTurno = forzar || !ajeno || ajeno.id === miTurno;
    if (tengoElTurno) {
      S.storage.set(TURNO_KEY, JSON.stringify({ id: miTurno, at: Date.now() }));
      clearInterval(latido);
      latido = setInterval(() => {
        const actual = turnoGuardado();
        // Otra ventana ha forzado el turno: esta se calla y deja de escribir.
        if (actual && actual.id !== miTurno) {
          tengoElTurno = false;
          clearInterval(latido);
          avisarDelTurno();
          return;
        }
        S.storage.set(TURNO_KEY, JSON.stringify({ id: miTurno, at: Date.now() }));
      }, TURNO_LATIDO_MS);
    }
    return tengoElTurno;
  }

  const tieneTurno = () => tengoElTurno;

  const oyentesTurno = new Set();
  const alPerderTurno = (fn) => oyentesTurno.add(fn);
  function avisarDelTurno() {
    for (const fn of oyentesTurno) {
      try {
        fn();
      } catch (_) {
        /* un oyente roto no puede tumbar el almacén */
      }
    }
  }

  /** Suelta el turno al cerrar, para que la siguiente ventana no espere. */
  function soltarTurno() {
    clearInterval(latido);
    if (tengoElTurno) S.storage.remove(TURNO_KEY);
  }

  function save() {
    reconciliarFacturacion();
    clearTimeout(guardadoPendiente);
    guardadoPendiente = setTimeout(() => {
      guardadoPendiente = null;
      guardarYa();
    }, RETRASO_GUARDADO_MS);
    // Lo que devuelve es si el guardado anterior fue bien. Quien necesite la
    // respuesta de verdad tiene que llamar a `guardarYa()`.
    return ultimoResultado;
  }

  /*
     Antes de cada guardado, toda venta nueva de cualquier negocio cargado en
     este aparato pasa a tener su registro de facturación.

     Va aquí y no en cada sitio donde se crea una venta a propósito: con
     media docena de puntos de creación distintos (TPV, sala, delivery,
     altas manuales…) hacerlo a mano es fácil de olvidar en el séptimo sitio
     que se añada dentro de un año. `save()` es el único paso por el que
     tiene que cruzar cualquier cambio antes de persistirse — así que es el
     único sitio donde esto no se puede olvidar.

     El coste es prácticamente nulo cuando no hay nada nuevo: cada negocio
     lleva su propio cursor, y sin ventas nuevas la vuelta no hace más que
     comprobarlo.
  */
  function reconciliarFacturacion() {
    for (const businessId of Object.keys(data.businessData || {})) {
      const bucket = data.businessData[businessId];
      if (!bucket || !Array.isArray(bucket.ventas) || !bucket.ventas.length) continue;
      const business = data.businesses.find((b) => b.id === businessId);
      Facturacion.reconciliar(bucket, business);
    }
  }

  function guardarYa() {
    clearTimeout(guardadoPendiente);
    guardadoPendiente = null;
    ultimoResultado = escribirAhora();
    return ultimoResultado;
  }

  function escribirAhora() {
    // Sin el turno no se escribe. Es lo único que separa «esta ventana no
    // guarda» de «esta ventana ha borrado el trabajo de la otra».
    if (!tengoElTurno) return false;

    try {
      const payload = JSON.stringify(data);

      if (enAlmacenGrande) {
        // IndexedDB no bloquea la interfaz mientras escribe, así que aquí no
        // se espera: se encola. Un fallo se cuenta cuando ocurre, no ahora.
        S.almacen.programar(DATA_KEY, payload, (error) => {
          S.toast(
            `ATENCIÓN: no se han podido guardar los datos (${error.name || error.message}). Avisa a Synkra antes de seguir.`,
            'error',
            12000
          );
        });
        return true;
      }

      const sizeMB = new Blob([payload]).size / (1024 * 1024);
      if (sizeMB > STORAGE_WARN_MB) {
        S.toast('Almacenamiento casi lleno. Exporta un backup y archiva datos antiguos.', 'warning', 6000);
      }
      // Si el almacenamiento del aparato no está disponible, `set` no lanza
      // error: se queda con el dato en memoria y devuelve false. Sin esta
      // comprobación la aplicación daba por guardado lo que en realidad se
      // iba a perder al cerrar, y el usuario no se enteraba hasta el día
      // siguiente. Vale más un aviso pesado que un día de trabajo perdido.
      if (S.storage.set(DATA_KEY, payload) === false) {
        S.toast(
          'ATENCIÓN: este aparato no está guardando nada. Lo que hagas se perderá al cerrar. Avisa a Synkra antes de seguir.',
          'error',
          12000
        );
        return false;
      }
      return true;
    } catch (error) {
      const isQuota = error && (error.name === 'QuotaExceededError' || error.code === 22);
      S.toast(
        isQuota
          ? 'No queda espacio en el dispositivo. Exporta un backup y borra datos antiguos.'
          : `No se pudieron guardar los datos: ${error.message}`,
        'error',
        7000
      );
      return false;
    }
  }

  /**
   * Deja escrito todo: lo que estaba esperando su turno y lo que ya iba camino
   * del disco. Se llama al ocultarse la pestaña y antes de cualquier cosa que
   * no admita perder el último cambio.
   */
  async function vaciarPendiente() {
    if (guardadoPendiente) guardarYa();
    await S.almacen.vaciado();
  }

  /**
   * Borra los datos de SynkraOS de los dos almacenes. Solo las claves de la
   * aplicación: en un navegador puede haber otras cosas del mismo dominio.
   */
  async function borrarTodo() {
    // Si quedaba un guardado esperando su turno, saltaría después de borrar y
    // devolvería a la vida justo lo que se acaba de tirar.
    clearTimeout(guardadoPendiente);
    guardadoPendiente = null;

    for (const clave of ['synkraos_data', 'synkraos_session', 'synkraos_prefs']) {
      S.storage.remove(clave);
    }
    if (await S.almacen.comprobar()) await S.almacen.borrar(DATA_KEY);
  }

  /* -------------------------------------------------------------- SESIÓN -- */

  /*
     La sesión va firmada con la semilla del aparato.

     La sesión es un papelito que dice «soy el usuario X con el rol Y». Antes
     era un JSON a pelo: cualquiera escribía `{scope:'synkra'}` en el
     almacenamiento y al recargar entraba como administrador de Synkra sin la
     contraseña de nadie. Ahora lleva una firma hecha con la semilla del
     aparato (la misma del registro encadenado), que no viaja en la propia
     sesión. Sin conocer la semilla no se puede fabricar una sesión válida, así
     que inventarse un acceso deja de ser copiar y pegar.

     Honesto hasta el final: la semilla está en este aparato. Quien pueda leer
     el almacenamiento entero puede leerla y firmar. Por eso esto se combina
     con el bloqueo por huella o cara: en una tablet bloqueada, al almacenamiento
     no se llega. La frontera de verdad, cuando exista servidor, es que el rol
     lo diga el servidor y no un papel guardado en la tablet.
  */
  function firmaSesion(datos) {
    return S.sha256Hex(`sesion|${semillaAuditoria()}|${datos.userId}|${datos.scope}|${datos.businessId || ''}|${datos.timestamp}`);
  }

  function saveSession() {
    if (!currentUser) return;
    try {
      const datos = {
        userId: currentUser.id,
        scope: currentUser.role === 'synkra_admin' ? 'synkra' : 'business',
        businessId: currentBusiness ? currentBusiness.id : null,
        timestamp: Date.now(),
      };
      datos.firma = firmaSesion(datos);
      S.storage.set(SESSION_KEY, JSON.stringify(datos));
    } catch (error) {
      console.warn('[SynkraOS] No se pudo guardar la sesión:', error);
    }
  }

  /**
   * Restaura la sesión guardando solo identificadores: nunca el objeto de
   * usuario completo (antes se serializaba también la contraseña).
   */
  function restoreSession() {
    let session = null;
    try {
      const stored = S.storage.get(SESSION_KEY);
      session = stored ? JSON.parse(stored) : null;
    } catch (_) {
      session = null;
    }
    if (!session || !session.userId) return clearSession();

    if (!session.timestamp || Date.now() - session.timestamp > SESSION_MAX_AGE_MS) return clearSession();

    // La firma tiene que cuadrar con la semilla de este aparato. Una sesión
    // fabricada a mano (o copiada de otra tablet) no la lleva bien y no entra.
    // Comparación de tiempo constante para no filtrar la firma byte a byte.
    const esperada = firmaSesion(session);
    if (!session.firma || !tiempoConstanteIguales(String(session.firma), esperada)) {
      return clearSession();
    }

    if (session.scope === 'synkra') {
      const user = data.synkraUsers.find((candidate) => candidate.id === session.userId);
      if (!user) return clearSession();
      currentUser = user;
      abrirNegocio(null);
      return true;
    }

    const user = data.users.find((candidate) => candidate.id === session.userId);
    const business = data.businesses.find((candidate) => candidate.id === session.businessId);
    if (!user || !business || user.status === 'inactivo') return clearSession();

    currentUser = user;
    abrirNegocio(business);
    ensureBusinessData(business.id);
    return true;
  }

  function clearSession() {
    currentUser = null;
    abrirNegocio(null);
    licenseGrant = null;
    S.storage.remove(SESSION_KEY);
    return false;
  }

  /* ------------------------------------------------- INTENTOS DE ACCESO -- */

  /*
     Frenar a quien prueba contraseñas a mano.

     Antes esto contaba por email: cinco fallos y diez minutos de espera. El
     agujero era rotar el correo. Se prueban cinco contraseñas contra
     ana@negocio.com, cinco contra luis@negocio.com, y así: la espera no llega
     nunca porque cada cuenta tiene su contador propio. En un negocio con ocho
     empleados eso son cuarenta intentos seguidos sin frenar una sola vez.

     Ahora hay dos contadores y basta con que salte uno:

       · Por cuenta, que protege a la persona a la que van dirigidos los
         intentos.
       · Por aparato, que protege al negocio entero de quien va probando
         nombres. Rotar el correo ya no sirve de nada.

     Y la espera crece: a la quinta, un minuto; a la décima, cinco; a la
     decimoquinta, media hora; y así hasta un tope de dos horas. Una persona
     que se equivoca de contraseña dos veces ni se entera; alguien probando
     mil pasa de mil intentos por día a menos de cien.

     Honesto hasta el final: los contadores viven en este aparato. Quien pueda
     abrir las herramientas de desarrollo puede borrarlos. Eso no tiene arreglo
     en una aplicación que corre entera en el navegador — el freno de verdad
     contra alguien así es que la tablet esté en modo kiosco y bloqueada, y que
     las contraseñas no sean de cuatro dígitos. Esto para lo que sirve, y sirve,
     es para el caso real: alguien con la tablet en la mano probando lo que se
     le ocurre.
  */

  const MAX_LOGIN_ATTEMPTS = 5;

  /** Cuánto se espera según los fallos acumulados. En minutos. */
  const ESCALERA_ESPERA = [
    { desde: 20, minutos: 120 },
    { desde: 15, minutos: 30 },
    { desde: 10, minutos: 5 },
    { desde: 5, minutos: 1 },
  ];

  const esperaPorFallos = (fallos) =>
    (ESCALERA_ESPERA.find((tramo) => fallos >= tramo.desde)?.minutos || 0) * 60000;

  /** Todos los intentos de este aparato, sin mirar contra qué cuenta. */
  const CLAVE_APARATO = '__aparato__';

  /**
   * La clave del contador, siempre normalizada.
   *
   * Se hace aquí dentro y no en quien llama, para que no se pueda olvidar.
   * El buscador de usuarios ya compara con `S.normalize`, pero el contador
   * de intentos guardaba el email tal cual: `Ana@x.es` y `ana@x.es` eran dos
   * cuentas distintas a efectos del freno, así que cambiando una mayúscula
   * se conseguían cinco intentos nuevos, y otros cinco, y otros cinco.
   *
   * Las claves que no son un email (la del aparato, la del PIN) pasan por
   * aquí sin cambiar: ya vienen en minúsculas y sin acentos.
   */
  const claveIntentos = (clave) => S.normalize(String(clave || ''));

  function registroIntentos(clave) {
    return data.security.loginAttempts[claveIntentos(clave)] || { count: 0, lastAttempt: 0 };
  }

  /**
   * Minutos que faltan para poder volver a probar. Cero si se puede ya.
   *
   * Devuelve el mayor de los dos frenos: si la cuenta está libre pero el
   * aparato lleva veinte fallos, se espera igual.
   */
  function loginBlockedMinutes(email) {
    let masLargo = 0;
    let limpiado = false;

    for (const clave of [email, CLAVE_APARATO]) {
      const registro = registroIntentos(clave);
      if (registro.count < MAX_LOGIN_ATTEMPTS) continue;

      const espera = esperaPorFallos(registro.count);
      const pasado = Date.now() - registro.lastAttempt;

      if (pasado >= espera) {
        // Cumplida la espera se perdona, pero no del todo: se deja el contador
        // en el escalón anterior. Si no, bastaría con esperar el primer minuto
        // para volver a tener cinco intentos gratis una y otra vez.
        registro.count = Math.max(0, registro.count - 1);
        registro.lastAttempt = 0;
        data.security.loginAttempts[claveIntentos(clave)] = registro;
        limpiado = true;
        continue;
      }
      masLargo = Math.max(masLargo, Math.ceil((espera - pasado) / 60000));
    }

    if (limpiado) save();
    return masLargo;
  }

  function recordLoginAttempt(email, success) {
    if (success) {
      // Acertar limpia la cuenta, pero no el contador del aparato: si no,
      // bastaría con entrar en la cuenta propia para desbloquear los intentos
      // contra las demás.
      delete data.security.loginAttempts[claveIntentos(email)];
      save();
      return;
    }

    for (const clave of [email, CLAVE_APARATO]) {
      const registro = registroIntentos(clave);
      registro.count += 1;
      registro.lastAttempt = Date.now();
      data.security.loginAttempts[claveIntentos(clave)] = registro;
    }
    save();
  }

  /** Cuántos fallos seguidos lleva este aparato. Para avisar en pantalla. */
  const fallosDelAparato = () => registroIntentos(CLAVE_APARATO).count;

  /* ------------------------------------------------- BASE DE SINCRONIZACIÓN */

  /**
   * Con 5.000 entradas el registro de cambios se comía unos 750 KB de los
   * 5 MB de localStorage: un 15 % del espacio del negocio gastado en un log.
   * Se limita a 2.000 y, cuando se llena, se descartan primero los cambios
   * que el servidor ya confirmó.
   */
  /**
   * Cuántos cambios sin enviar se aguantan.
   *
   * Este número es cuánto tiempo puede estar el colegio sin internet antes de
   * empezar a perder cambios de verdad. Con 2.000 y los 5 MB de localStorage
   * eran unos días. En IndexedDB no cuesta nada guardar cien mil anotaciones
   * (unos 14 MB), y eso son meses: en Guinea, donde la wifi se cae semanas,
   * la diferencia es entre recuperar el trabajo y no recuperarlo.
   */
  const OUTBOX_LIMIT = 100000;
  const OUTBOX_LIMIT_PEQUEÑO = 2000;
  const topeSalida = () => (enAlmacenGrande ? OUTBOX_LIMIT : OUTBOX_LIMIT_PEQUEÑO);

  /**
   * Anota un cambio para poder subirlo después al servidor.
   *
   * Un borrado no puede limitarse a quitar el registro del array: si no queda
   * constancia, el siguiente dispositivo que sincronice lo devolvería a la
   * vida. Por eso los borrados dejan una lápida en el registro de cambios.
   */
  function track(collection, id, op = 'upsert', businessId = currentBusiness?.id || null) {
    // Pasar lista escribe doscientas veces sobre la misma hoja del día.
    // Anotar doscientos cambios del mismo registro no aporta nada (al enviar
    // solo cuenta su último estado) y llena el registro, que tiene tope: un
    // colegio varios días sin internet acabaría perdiendo cambios de verdad
    // por culpa de repetidos. Si la última anotación de ese registro sigue
    // sin enviar, se reaprovecha en lugar de añadir otra.
    if (op === 'upsert') {
      for (let i = data.outbox.length - 1; i >= 0; i -= 1) {
        const anotacion = data.outbox[i];
        if (anotacion.id !== id || anotacion.collection !== collection || anotacion.businessId !== businessId) continue;
        // Ya enviada, o por medio hubo un borrado: hace falta una nueva.
        if (anotacion.syncedAt || anotacion.op !== 'upsert') break;
        anotacion.at = new Date().toISOString();
        anotacion.by = currentUser ? currentUser.id : null;
        return;
      }
    }

    data.outbox.push({
      seq: data.outbox.length ? data.outbox[data.outbox.length - 1].seq + 1 : 1,
      businessId,
      collection,
      id,
      op,
      at: new Date().toISOString(),
      by: currentUser ? currentUser.id : null,
    });
    const tope = topeSalida();
    if (data.outbox.length > tope) {
      // Primero se tiran los cambios ya confirmados por el servidor; solo si
      // aun así no cabe, se descartan los más antiguos sin sincronizar.
      const pendientes = data.outbox.filter((entry) => !entry.syncedAt);
      data.outbox = pendientes.length > tope ? pendientes.slice(-tope) : pendientes;
    }
  }

  /**
   * Marca un registro como modificado y lo anota. Todo lo que se cree o edite
   * debe pasar por aquí para que la sincronización sepa qué enviar.
   */
  function touch(collection, record, businessId) {
    if (!record) return record;
    record.updatedAt = new Date().toISOString();
    if (currentUser) record.updatedBy = currentUser.id;
    track(collection, record.id, 'upsert', businessId);
    return record;
  }

  /** Cambios aún no confirmados por el servidor. */
  const pendingChanges = () => data.outbox.filter((entry) => !entry.syncedAt);

  /** Marca como sincronizados los cambios hasta un número de secuencia. */
  /**
   * Marca como enviados los cambios de UN negocio hasta cierto número.
   *
   * El negocio no es opcional aunque lo parezca. El outbox es uno solo para
   * todos los negocios del aparato, y los números corren seguidos entre
   * ellos: si el negocio A anota el 10 y el 12, y el B anota el 11 en medio,
   * al sincronizar A —que sube hasta el 12— se marcaba también el 11 del B.
   * Ese cambio quedaba dado por enviado sin haber salido nunca, y como al
   * podar el outbox se tiran primero los confirmados, acababa borrado.
   *
   * Una cuenta con varios negocios perdía datos en silencio, que es la peor
   * forma de perderlos.
   */
  function markSynced(untilSeq, businessId) {
    const at = new Date().toISOString();
    for (const entry of data.outbox) {
      if (entry.seq > untilSeq || entry.syncedAt) continue;
      if (businessId !== undefined && entry.businessId !== businessId) continue;
      entry.syncedAt = at;
    }
    save();
  }

  /* ------------------------------------------------------------- ESPACIO -- */

  /**
   * Cuánto ocupan los datos y cuánto sitio queda de verdad.
   *
   * El tope depende de dónde estén guardados. En IndexedDB el navegador lo
   * calcula sobre el disco libre y se cuenta en gigas: en una tablet de 64 GB
   * son decenas de miles de megas, así que no hay nada que archivar. En
   * `localStorage` son los 5 MB de siempre, y entonces sí hay que avisar.
   *
   * `medirCapacidad` se llama al arrancar porque preguntarlo es asíncrono y
   * las pantallas se dibujan de golpe.
   */
  const LIMITE_MB = 5;
  let capacidad = null; // { cuota, usado } del navegador
  let permanente = null; // true si el navegador se compromete a no borrarlo

  async function medirCapacidad() {
    permanente = await S.pedirEspacioPermanente();
    capacidad = await S.medirEspacio();
    return { capacidad, permanente };
  }

  function pesoEnBytes(valor) {
    try {
      return new Blob([JSON.stringify(valor)]).size;
    } catch (_) {
      return 0;
    }
  }

  function espacio() {
    const bytes = pesoEnBytes(data);
    const mb = bytes / (1024 * 1024);

    const porColeccion = new Map();
    for (const bucket of Object.values(data.businessData || {})) {
      for (const [nombre, lista] of Object.entries(bucket)) {
        if (!Array.isArray(lista) || !lista.length) continue;
        const previo = porColeccion.get(nombre) || { nombre, bytes: 0, registros: 0 };
        previo.bytes += pesoEnBytes(lista);
        previo.registros += lista.length;
        porColeccion.set(nombre, previo);
      }
    }

    // Sin IndexedDB manda el tope pequeño aunque el navegador diga otra cosa:
    // `estimate()` informa del origen entero, no de los 5 MB de localStorage.
    const limiteMB = enAlmacenGrande && capacidad ? capacidad.cuota / (1024 * 1024) : LIMITE_MB;

    return {
      bytes,
      mb,
      limiteMB,
      // En IndexedDB no hay una cifra fija de aviso: se avisa al 80 % de lo
      // que dé el aparato, que es cuando el navegador empieza a apretar.
      avisoMB: enAlmacenGrande ? limiteMB * 0.8 : STORAGE_WARN_MB,
      grande: enAlmacenGrande,
      permanente,
      usadoTodoMB: capacidad ? capacidad.usado / (1024 * 1024) : null,
      porcentaje: Math.min(100, Math.round((mb / limiteMB) * 100)),
      mayores: [...porColeccion.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 4),
    };
  }

  /* --------------------------------------------------------- ASISTENCIA -- */

  /*
     La asistencia se guarda como una hoja por día, no como un registro por
     alumno y día.

     Un colegio de 200 alumnos pasa lista unos 180 días: eso son 36.000
     registros en un curso, y cada uno repetía la fecha, el identificador del
     alumno, la hora de la anotación y quién la puso. Medido, ocupaba 6,2 MB,
     más de lo que el navegador deja guardar (unos 5 MB), así que el colegio
     se quedaba sin sitio antes de acabar el curso. Con una hoja por día que
     lleva un mapa `{alumno: estado}` el mismo curso ocupa unas ocho veces
     menos y caben varios cursos seguidos.

     El estado va en una letra por el mismo motivo. Las letras no salen de
     aquí: estas funciones aceptan y devuelven siempre los nombres largos.
  */
  const ASISTENCIA_CODIGOS = { P: 'presente', R: 'retraso', J: 'justificada', F: 'falta' };
  const ASISTENCIA_LETRAS = { presente: 'P', retraso: 'R', justificada: 'J', falta: 'F' };

  /**
   * El identificador sale de la fecha. Dos tablets que pasen lista el mismo
   * día escriben sobre la misma hoja en lugar de crear una cada una.
   */
  const idHojaAsistencia = (fecha) => `asi_${fecha}`;

  /** Hoja de un día, o null. Ignora registros del modelo antiguo. */
  function hojaAsistencia(bucket, fecha) {
    const lista = Array.isArray(bucket?.asistencias) ? bucket.asistencias : [];
    return lista.find((hoja) => hoja && hoja.fecha === fecha && !hoja.alumnoId) || null;
  }

  /** Anota o corrige el estado de un alumno. Devuelve la hoja del día. */
  function marcarAsistencia(fecha, alumnoId, estado) {
    const letra = ASISTENCIA_LETRAS[estado];
    if (!letra || !fecha || !alumnoId) return null;

    const actual = bucket();
    if (!Array.isArray(actual.asistencias)) actual.asistencias = [];

    let hoja = hojaAsistencia(actual, fecha);
    if (!hoja) {
      hoja = { id: idHojaAsistencia(fecha), fecha, estados: {}, createdAt: new Date().toISOString() };
      actual.asistencias.push(hoja);
    }
    if (!hoja.estados || typeof hoja.estados !== 'object') hoja.estados = {};

    hoja.estados[alumnoId] = letra;
    hoja.at = new Date().toISOString();
    hoja.by = currentUser ? currentUser.id : null;
    touch('asistencias', hoja);
    olvidarResumen();
    return hoja;
  }

  /** Lo anotado un día: [{ alumnoId, estado }] con el nombre largo. */
  function asistenciaDelDia(bucket, fecha) {
    const hoja = hojaAsistencia(bucket, fecha);
    if (!hoja) return [];
    return Object.entries(hoja.estados || {})
      .map(([alumnoId, letra]) => ({ alumnoId, estado: ASISTENCIA_CODIGOS[letra] }))
      .filter((marca) => marca.estado);
  }

  /** Todo el curso de un alumno: [{ fecha, estado }] en orden. */
  function asistenciaDeAlumno(bucket, alumnoId) {
    const lista = Array.isArray(bucket?.asistencias) ? bucket.asistencias : [];
    const salida = [];
    for (const hoja of lista) {
      if (!hoja || hoja.alumnoId) continue;
      const estado = ASISTENCIA_CODIGOS[hoja.estados?.[alumnoId]];
      if (estado) salida.push({ fecha: hoja.fecha, estado });
    }
    return salida.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  }

  /**
   * Recuento por alumno de todo el curso, en una sola pasada.
   *
   * La lista de alumnos y los boletines lo necesitan para todos a la vez.
   * Pedirlo alumno por alumno recorría el curso completo una vez por cada
   * uno, y con 200 alumnos eso se nota al desplazar la lista.
   */
  /*
     El resultado se guarda hasta que la asistencia cambie.

     Recorrer un curso entero son 180 hojas × 360 alumnos = 64.800 entradas, y
     medido en una tablet barata eran 50 ms. La lista de alumnos lo pedía en
     cada repintado, y repintar pasa en cada toque. Como la asistencia solo
     cambia cuando alguien marca, con recalcular entonces basta.
  */
  let resumenGuardado = null;
  let resumenDe = null;

  const olvidarResumen = () => {
    resumenGuardado = null;
    resumenDe = null;
  };

  function asistenciaResumen(bucket) {
    if (resumenGuardado && resumenDe === bucket) return resumenGuardado;

    const lista = Array.isArray(bucket?.asistencias) ? bucket.asistencias : [];
    const mapa = new Map();
    for (const hoja of lista) {
      if (!hoja || hoja.alumnoId) continue;
      for (const [alumnoId, letra] of Object.entries(hoja.estados || {})) {
        const estado = ASISTENCIA_CODIGOS[letra];
        if (!estado) continue;
        let cuenta = mapa.get(alumnoId);
        if (!cuenta) {
          cuenta = { presente: 0, retraso: 0, justificada: 0, falta: 0, dias: 0 };
          mapa.set(alumnoId, cuenta);
        }
        cuenta[estado] += 1;
        cuenta.dias += 1;
      }
    }
    resumenGuardado = mapa;
    resumenDe = bucket;
    return mapa;
  }

  /* ------------------------------------------------------ STOCK POR LIBRO -- */

  /*
     El stock no se puede guardar como un número y ya está.

     Con dos camareros cobrando a la vez pasa esto: la tablet A vende 2
     croquetas y escribe 38; la tablet B vende 3 y escribe 37. Las dos dicen la
     verdad sobre lo que vieron. Al sincronizar, «gana el más reciente» se
     queda con 37 o con 38, cuando la verdad son 35. Cada servicio pierde
     existencias en silencio y el inventario deja de cuadrar con el almacén sin
     que nadie sepa por qué.

     La solución no es elegir mejor al ganador: es no tener que elegir. Cada
     cambio de existencias se apunta como un movimiento con su propio
     identificador, y el stock es la SUMA de los movimientos. Dos aparatos que
     apuntan cosas distintas no se pisan: se juntan los dos apuntes y salen 35.
     Sumar no depende del orden en que lleguen ni de qué reloj vaya adelantado.

     Es el mismo camino que ya siguió la asistencia por la misma razón, y es
     como funciona cualquier almacén de verdad: un libro de entradas y salidas,
     no una cifra que se sobrescribe.

     `producto.stock` sigue existiendo, pero pasa a ser una copia calculada
     para poder pintar listas sin sumar el libro entero en cada fila.
  */

  const MOTIVOS_MOVIMIENTO = {
    inicial: 'Existencias iniciales',
    alta: 'Alta de producto',
    venta: 'Venta',
    anulacion: 'Anulación de venta',
    compra: 'Entrada de mercancía',
    ajuste: 'Ajuste manual',
    merma: 'Merma o rotura',
  };

  /**
   * Apunta un movimiento y deja el stock al día.
   *
   * `delta` en positivo entra y en negativo sale. No se comprueba aquí que no
   * quede negativo a propósito: si el almacén dice -2, eso es justamente lo
   * que hay que enseñarle al encargado, no esconderlo tras un cero.
   */
  function moverStock(productoId, delta, motivo = 'ajuste', referencia = null) {
    const cantidad = Number(delta) || 0;
    if (!productoId || !cantidad) return null;

    const bucket = ensureBusinessData(currentBusiness?.id);
    if (!bucket) return null;

    const ficha = bucket.productos.find((p) => p.id === productoId);

    const movimiento = {
      id: S.uid('mov'),
      productoId: String(productoId),
      delta: cantidad,
      // El nombre y el coste se copian tal como estaban al apuntar, no se
      // consultan luego. Son dos cosas distintas:
      //
      //   · El coste, porque una merma vale lo que costaba ENTONCES. Si el
      //     proveedor sube el marisco, la rotura del mes pasado no puede
      //     encarecerse sola: se falsearían las cuentas hacia atrás.
      //   · El nombre, para que el libro siga siendo legible aunque el
      //     producto se renombre o se borre de la carta.
      //
      // Es el mismo criterio que ya siguen las líneas de una comanda.
      nombre: ficha?.nombre || '',
      // Si el producto no tiene coste puesto, el campo NO se escribe. Un cero
      // aquí sería mentira —«esto no costó nada»— y además dejaría muerto el
      // respaldo de `analisis.js`, que ante un apunte sin coste tira de la
      // ficha del producto: con un 0 escrito, esa merma valdría 0 € para
      // siempre aunque mañana se rellene el coste.
      ...(Number(ficha?.coste) > 0 ? { coste: Number(ficha.coste) } : {}),
      motivo: MOTIVOS_MOVIMIENTO[motivo] ? motivo : 'ajuste',
      referencia: referencia ? String(referencia) : null,
      at: new Date().toISOString(),
      // Día y hora sueltos además del sello completo: los informes agrupan por
      // día, y `at` en UTC parte mal las jornadas que cruzan la medianoche.
      fecha: S.today(),
      hora: S.nowTime(),
      por: currentUser?.id || null,
    };
    bucket.movimientos.push(movimiento);
    touch('movimientos', movimiento);

    const producto = bucket.productos.find((p) => p.id === productoId);
    if (producto) {
      producto.stock = (Number(producto.stock) || 0) + cantidad;
      touch('productos', producto);
    }
    return movimiento;
  }

  /** Deja las existencias en un número concreto, apuntando la diferencia. */
  function ajustarStock(productoId, destino, motivo = 'ajuste', referencia = null) {
    const bucket = ensureBusinessData(currentBusiness?.id);
    const producto = bucket?.productos.find((p) => p.id === productoId);
    if (!producto) return null;
    return moverStock(productoId, (Number(destino) || 0) - (Number(producto.stock) || 0), motivo, referencia);
  }

  /**
   * Vuelve a calcular el stock de todos los productos sumando su libro.
   *
   * La llama la sincronización después de juntar lo que llega. Cada producto
   * arranca de su apunte inicial, que se crea una sola vez y con identificador
   * fijo (`mov_ini_<producto>`) precisamente para que dos aparatos que migren
   * a la vez no lo apunten dos veces: al juntarse, el mismo identificador es
   * el mismo apunte.
   */
  function recalcularStock(bucket) {
    if (!bucket || !Array.isArray(bucket.productos)) return;
    if (!Array.isArray(bucket.movimientos)) bucket.movimientos = [];

    const sumas = new Map();
    for (const movimiento of bucket.movimientos) {
      if (!movimiento || !movimiento.productoId) continue;
      sumas.set(movimiento.productoId, (sumas.get(movimiento.productoId) || 0) + (Number(movimiento.delta) || 0));
    }
    for (const producto of bucket.productos) {
      if (!sumas.has(producto.id)) continue;
      producto.stock = sumas.get(producto.id);
    }
  }

  /**
   * Da libro a los productos que aún no lo tienen.
   *
   * Los negocios dados de alta antes de esto llevan su stock como número
   * suelto. Se convierte en el primer apunte del libro, con identificador
   * deducido del producto para que la conversión sea la misma en todos los
   * aparatos y no se duplique al sincronizar.
   */
  function estrenarLibroDeStock(bucket, businessId) {
    if (!bucket || !Array.isArray(bucket.productos)) return 0;
    if (!Array.isArray(bucket.movimientos)) bucket.movimientos = [];

    const conLibro = new Set(bucket.movimientos.map((m) => m?.productoId));
    let creados = 0;

    for (const producto of bucket.productos) {
      if (conLibro.has(producto.id)) continue;
      const existencias = Number(producto.stock) || 0;
      const inicial = {
        id: `mov_ini_${producto.id}`,
        productoId: producto.id,
        nombre: producto.nombre || '',
        coste: Number(producto.coste) > 0 ? Number(producto.coste) : undefined,
        delta: existencias,
        motivo: 'inicial',
        referencia: null,
        at: producto.updatedAt || new Date().toISOString(),
        fecha: String(producto.updatedAt || S.today()).slice(0, 10),
        hora: '00:00',
        por: null,
      };
      bucket.movimientos.push(inicial);
      /*
         El apunte inicial se sincroniza como cualquier otro, y esto NO es un
         detalle: es el saldo de partida del producto.

         Sin `touch` se quedaba dentro del aparato donde nació. Como el stock
         es la SUMA del libro, en cualquier otro aparato ese producto valía la
         suma de los movimientos que sí habían llegado — sin el saldo inicial.
         Un plato dado de alta con 20 unidades del que se venden 2 salía a −2
         en la tablet de al lado, y de ahí a la pantalla de compras diciendo
         que hay que pedir urgentemente algo que está lleno.
      */
      touch('movimientos', inicial, businessId);
      creados += 1;
    }

    /*
       Y los que ya estaban antes de este arreglo: se apuntan una vez para que
       suban. Se reconocen porque nunca han pasado por `touch`, así que no
       tienen `updatedAt`. Después de la primera vez ya lo tienen y esto no
       vuelve a hacer nada.
    */
    for (const mov of bucket.movimientos) {
      if (mov && mov.motivo === 'inicial' && !mov.updatedAt) touch('movimientos', mov, businessId);
    }

    return creados;
  }

  /**
   * ¿Esta venta cuenta para la caja?
   *
   * Una venta anulada sigue en la lista —se corrige con un apunte, no
   * borrándola— pero no puede sumar en ningún total, ni en la caja del día, ni
   * en el informe del mes, ni en la previsión. Está en un solo sitio para que
   * no haya un total por ahí que se olvide de mirarlo.
   */
  const cuentaEnCaja = (venta) => Boolean(venta) && !venta.anulada;

  /** Recuento de un alumno con ceros, para no comprobar el null en cada uso. */
  const ASISTENCIA_CERO = { presente: 0, retraso: 0, justificada: 0, falta: 0, dias: 0 };

  /**
   * Une dos versiones de la misma hoja. Manda la más reciente, pero los
   * alumnos que solo constan en la otra se conservan: dos maestros pasando
   * lista de sus clases el mismo día escriben en la misma hoja, y quedarse
   * solo con la última sería perder la mañana de uno de los dos.
   *
   * El precio es que quitar una marca no viaja: si un aparato la borra y otro
   * todavía la tiene, vuelve. En la aplicación no hay forma de quitar una
   * marca (solo de cambiarla), así que no llega a pasar.
   */
  function fusionarAsistencia(mia, suya) {
    const miaManda = String(mia.updatedAt || mia.at || '') >= String(suya.updatedAt || suya.at || '');
    const nueva = miaManda ? mia : suya;
    const vieja = miaManda ? suya : mia;
    return { ...nueva, estados: { ...(vieja.estados || {}), ...(nueva.estados || {}) } };
  }

  /**
   * Mete en el bucket lo que llega de otro dispositivo, venga en el modelo
   * nuevo o en el antiguo. Lo usa la sincronización: un aparato que todavía
   * no se haya actualizado sigue enviando un registro por alumno, y esos no
   * se pueden tirar.
   */
  function absorberAsistencia(bucket, entrante) {
    if (!entrante || !entrante.fecha) return false;
    if (!Array.isArray(bucket.asistencias)) bucket.asistencias = [];

    let suya = entrante;
    if (entrante.alumnoId) {
      const letra = ASISTENCIA_LETRAS[entrante.estado];
      if (!letra) return false;
      suya = {
        id: idHojaAsistencia(entrante.fecha),
        fecha: entrante.fecha,
        estados: { [entrante.alumnoId]: letra },
        at: entrante.at || entrante.updatedAt || '',
        by: entrante.by ?? null,
        updatedAt: entrante.updatedAt || entrante.at || '',
      };
    }

    const indice = bucket.asistencias.findIndex((hoja) => hoja && hoja.fecha === suya.fecha && !hoja.alumnoId);
    if (indice < 0) bucket.asistencias.push(suya);
    else bucket.asistencias[indice] = fusionarAsistencia(bucket.asistencias[indice], suya);
    olvidarResumen();
    return true;
  }

  /** v2 → v3: de un registro por alumno y día a una hoja por día. */
  function migrarAsistencias(bucket) {
    const lista = Array.isArray(bucket.asistencias) ? bucket.asistencias : [];
    if (!lista.some((registro) => registro && registro.alumnoId)) return;

    const hojas = new Map();
    const hojaDe = (fecha) => {
      let hoja = hojas.get(fecha);
      if (!hoja) {
        hoja = { id: idHojaAsistencia(fecha), fecha, estados: {}, at: '', by: null };
        hojas.set(fecha, hoja);
      }
      return hoja;
    };

    for (const registro of lista) {
      if (!registro || !registro.fecha) continue;
      const hoja = hojaDe(registro.fecha);

      if (registro.alumnoId) {
        const letra = ASISTENCIA_LETRAS[registro.estado];
        if (!letra) continue;
        hoja.estados[registro.alumnoId] = letra;
      } else {
        Object.assign(hoja.estados, registro.estados || {});
      }

      // De quién queda la hoja: del último que anotó algo ese día.
      const cuando = String(registro.at || registro.updatedAt || '');
      if (cuando > hoja.at) {
        hoja.at = cuando;
        hoja.by = registro.by ?? null;
      }
    }

    // Sin `updatedAt` la sincronización daría por más reciente cualquier cosa
    // que llegue de fuera, incluido lo que esta misma hoja acaba de sustituir.
    for (const hoja of hojas.values()) hoja.updatedAt = hoja.at || new Date().toISOString();

    bucket.asistencias = [...hojas.values()].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  }

  /* -------------------------------------------------------------- AUDIT -- */

  /*
     El registro va encadenado con hash, como la contabilidad de un banco.

     Cada línea lleva el hash de la anterior más su propio contenido. Cambiar o
     borrar una línea de en medio rompe la cadena a partir de ahí, y eso se
     nota: `auditoríaIntacta()` lo detecta. Es la única defensa honesta que
     tiene una app que vive en la tablet del cliente. No impide que alguien con
     el aparato edite el disco —eso no lo impide nada que corra en el aparato—,
     pero sí que lo haga sin dejar rastro: si toca el dinero y no rehace toda
     la cadena (que exige conocer el esquema y la semilla del aparato), salta.

     La semilla es propia de cada instalación. Sin ella, dos tablets
     calcularían los mismos hashes y se podría copiar un tramo de cadena de una
     a otra.
  */
  const SEMILLA_KEY = 'synkraos_semilla';

  function semillaAuditoria() {
    let semilla = S.storage.get(SEMILLA_KEY);
    if (!semilla) {
      const bytes = new Uint8Array(16);
      (window.crypto || window.msCrypto).getRandomValues(bytes);
      semilla = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      S.storage.set(SEMILLA_KEY, semilla);
    }
    return semilla;
  }

  /** El contenido que entra en el hash. El propio hash queda fuera. */
  const cuerpoAuditoria = (entrada) =>
    `${entrada.prev || ''}|${entrada.id}|${entrada.action}|${entrada.details}|${entrada.userId || ''}|${entrada.businessId || ''}|${entrada.timestamp}`;

  const hashAuditoria = (entrada) => S.sha256Hex(`${semillaAuditoria()}|${cuerpoAuditoria(entrada)}`);

  function logAction(action, details = '') {
    // La cadena crece por el principio (unshift): la línea 0 es la más nueva,
    // así que su «anterior» es la que hoy está en la 0.
    const prev = data.auditLog[0] ? data.auditLog[0].hash : '';
    const entrada = {
      id: S.uid('log'),
      action,
      details,
      userId: currentUser ? currentUser.id : null,
      userName: currentUser ? currentUser.name : 'Sistema',
      businessId: currentBusiness ? currentBusiness.id : null,
      timestamp: new Date().toISOString(),
      prev,
    };
    entrada.hash = hashAuditoria(entrada);
    data.auditLog.unshift(entrada);

    const topeHistorico = enAlmacenGrande ? AUDIT_LOG_LIMIT : AUDIT_LOG_LIMIT_PEQUEÑO;
    if (data.auditLog.length > topeHistorico) data.auditLog.length = topeHistorico;
  }

  /**
   * Recorre la cadena y dice hasta dónde está intacta.
   *
   * Devuelve el número de líneas que han cambiado o desaparecido. Cero es que
   * nadie ha tocado el histórico por debajo. Cualquier otra cosa es que
   * alguien editó el disco a mano: es lo que Synkra mira si un cuadre no sale.
   */
  function auditoriaIntacta(registro = data.auditLog) {
    let rotas = 0;
    let verificadas = 0;
    for (let i = 0; i < registro.length; i += 1) {
      const entrada = registro[i];
      if (!entrada || typeof entrada !== 'object') {
        rotas += 1;
        continue;
      }
      // Las líneas de antes de que existiera la cadena no llevan hash: no se
      // pueden verificar, pero tampoco son un fallo. La protección empieza en
      // la primera línea firmada.
      if (!entrada.hash) continue;
      verificadas += 1;

      // El propio hash tiene que cuadrar con el contenido. Esto ya detecta
      // cualquier edición de la línea.
      if (entrada.hash !== hashAuditoria(entrada)) {
        rotas += 1;
        continue;
      }
      // Y el enlace con la anterior, salvo en la más vieja firmada: su anterior
      // pudo recortarse por antigüedad, o ser una línea heredada sin hash.
      const siguiente = registro[i + 1];
      if (siguiente && siguiente.hash && (entrada.prev || '') !== siguiente.hash) rotas += 1;
    }
    return { intacta: rotas === 0, rotas, total: registro.length, verificadas };
  }

  /* ------------------------------------------------------------ CONSULTAS */

  /**
   * Instala o refresca las chuletas en la wiki.
   *
   * Se busca por `clave`, no por título: así se puede renombrar una chuleta en
   * el código sin que aparezca duplicada, y las notas escritas a mano por el
   * equipo (que no tienen clave) nunca se tocan.
   */
  function installSalesKit() {
    const ahora = new Date().toISOString();
    let nuevas = 0;
    let actualizadas = 0;

    for (const chuleta of SALES_KIT) {
      const existente = data.synkra.wiki.find((nota) => nota.clave === chuleta.clave);
      if (existente) {
        Object.assign(existente, chuleta, { updatedAt: ahora });
        actualizadas += 1;
      } else {
        data.synkra.wiki.push({ id: S.uid('wik'), ...chuleta, createdAt: ahora, updatedAt: ahora });
        nuevas += 1;
      }
    }
    return { nuevas, actualizadas };
  }

  /**
   * Presupuesto de una venta. Devuelve las líneas y los dos importes que le
   * importan al cliente: lo que paga hoy y lo que pagará cada año.
   *
   * Es lo que responde a «depende de lo que quieran»: se parte del precio del
   * plan y se suma lo que pida de más.
   */
  function quote({
    plan,
    devices = plan.devices,
    modulosExtra = 0,
    instalacion = true,
    formacionHoras = 0,
    descuento = 0,
    soporte = true,
  }) {
    const t = data.tarifa;
    const lineas = [];
    const add = (concepto, importe, detalle = '') => {
      if (importe) lineas.push({ concepto, importe, detalle });
    };

    if (License.esCompra(plan)) {
      add(`Licencia ${plan.label}`, plan.precio, `${plan.devices} dispositivos incluidos`);
      const extra = Math.max(0, Number(devices) - plan.devices);
      add('Dispositivos adicionales', extra * t.dispositivoExtra, `${extra} × ${t.dispositivoExtra} €`);
      add('Módulos adicionales', modulosExtra * t.moduloExtra, `${modulosExtra} × ${t.moduloExtra} €`);
    } else {
      add('Alta e instalación', plan.alta);
    }

    if (instalacion && License.esCompra(plan)) {
      add('Instalación y puesta en marcha', t.instalacion, 'Desplazamiento incluido');
    }
    add('Formación adicional', formacionHoras * t.formacionHora, `${formacionHoras} h × ${t.formacionHora} €`);
    add('Descuento comercial', -Math.abs(Number(descuento) || 0));

    const total = lineas.reduce((suma, linea) => suma + linea.importe, 0);

    // Lo que se cobra después de la venta: mantenimiento anual (con el primer
    // periodo incluido) o la cuota mensual, según la modalidad del plan.
    const recurrente = License.esCompra(plan)
      ? {
          tipo: 'anual',
          importe: soporte ? plan.soporte : 0,
          desde: t.soporteIncluidoMeses,
          anticipado: soporte ? Math.round(plan.soporte * (1 - t.descuentoAnualPct / 100)) : 0,
        }
      : { tipo: 'mensual', importe: plan.precio, desde: 0, anticipado: 0 };

    return { lineas, total: Math.max(0, total), recurrente, devices: Number(devices) || plan.devices };
  }

  /** Colecciones del negocio activo, siempre con forma válida. */
  function bucket() {
    return currentBusiness ? ensureBusinessData(currentBusiness.id) : ensureBusinessData('__none__');
  }

  /** Personas del negocio (admins + empleados). */
  function staff(businessId = currentBusiness?.id) {
    return data.users.filter((user) => user.businessId === businessId);
  }

  /**
   * ¿Está disponible este módulo ahora mismo?
   *
   * Dos filtros encadenados: lo que el negocio tiene contratado y lo que su
   * licencia permite. El segundo viene de datos firmados por Synkra, así que
   * un plan «esencial» no ve el TPV aunque alguien toque el localStorage.
   */
  function hasModule(moduleName) {
    if (!currentBusiness || !currentBusiness.modules.includes(moduleName)) return false;
    if (licenseGrant && Array.isArray(licenseGrant.modules)) {
      return licenseGrant.modules.includes(moduleName);
    }
    return true;
  }

  /** Plan y límites de la licencia activa. `null` mientras no se ha entrado. */
  function getGrant() {
    return licenseGrant;
  }

  function setGrant(grant) {
    licenseGrant = grant || null;
  }

  function isSynkraAdmin() {
    return Boolean(currentUser && currentUser.role === 'synkra_admin');
  }

  /**
   * El propietario: quien fundó todo esto.
   *
   * Por encima de los administradores de Synkra hay una sola persona. La
   * diferencia práctica es quién puede tocar el control: dar de alta o de baja
   * administradores. Un administrador gestiona clientes, licencias y soporte;
   * el propietario, además, decide quién es administrador.
   *
   * Está así y no como «el primero de la lista» porque el primero de la lista
   * cambia: se borra una cuenta, se restaura una copia y de repente manda otro.
   */
  function esPropietario() {
    return Boolean(currentUser && currentUser.role === 'synkra_admin' && currentUser.propietario === true);
  }

  /** ¿Es la cuenta del propietario? Esa no se toca. */
  const cuentaPropietaria = (usuario) => Boolean(usuario && usuario.propietario === true);

  function isBusinessAdmin() {
    return Boolean(currentUser && currentUser.role === 'admin');
  }

  /** Código de negocio único a partir del tipo (PELU-001, PELU-002…). */
  function nextBusinessCode(type) {
    const prefix = String(type || 'NEGO').slice(0, 4).toUpperCase();
    let index = 1;
    let code = `${prefix}-${String(index).padStart(3, '0')}`;
    const taken = new Set(data.businesses.map((business) => business.code));
    while (taken.has(code)) {
      index += 1;
      code = `${prefix}-${String(index).padStart(3, '0')}`;
    }
    return code;
  }

  /* --------------------------------------------------- CUENTAS DE LA SALA */

  /**
   * El cobro de una mesa.
   *
   * Hasta ahora una comanda se marcaba «servida» y la mesa se liberaba, pero
   * el dinero no aparecía por ninguna parte: un restaurante que trabajase por
   * mesas tenía el registro de ventas a cero y el cierre del día no cuadraba
   * con la caja. Servir y cobrar son cosas distintas y ahora se tratan como
   * tales: la comanda avanza por la cocina, y la cuenta se cobra aparte.
   *
   * Una mesa abre una `cuentaId` al sentarse el primer cliente. Todas las
   * comandas y todos los cobros de esa sentada la llevan, así se puede pedir
   * tres veces y pagar en cinco veces sin que nada se mezcle con la siguiente
   * mesa que ocupe el sitio.
   */

  /** Abre la cuenta de una mesa si no la tenía. Devuelve su identificador. */
  function abrirCuenta(mesa) {
    if (!mesa.cuentaId) {
      mesa.cuentaId = S.uid('cta');
      mesa.abiertaAt = new Date().toISOString();
    }
    return mesa.cuentaId;
  }

  /**
   * Estado de la cuenta de una mesa: qué se ha pedido, qué se ha pagado ya y
   * cuánto queda. `lineas` viene desglosada por unidad pendiente para que la
   * pantalla pueda repartir platos entre comensales.
   */
  function cuentaMesa(mesaId) {
    const datos = bucket();
    const mesa = (datos.mesas || []).find((m) => m.id === mesaId);
    const vacia = { mesa: mesa || null, cuentaId: null, lineas: [], total: 0, pagado: 0, pendiente: 0, pedidos: [] };
    if (!mesa || !mesa.cuentaId) return vacia;

    const pedidos = (datos.pedidos || []).filter((p) => p.cuentaId === mesa.cuentaId);
    const lineas = [];
    let total = 0;

    for (const pedido of pedidos) {
      (pedido.items || []).forEach((item, indice) => {
        const cantidad = Number(item.cantidad ?? item.quantity ?? 1) || 0;
        const precio = Number(item.precio) || 0;
        const pagadas = Number(item.pagadas) || 0;
        total += precio * cantidad;
        lineas.push({
          clave: `${pedido.id}:${indice}`,
          pedidoId: pedido.id,
          indice,
          nombre: item.nombre,
          precio,
          cantidad,
          pagadas,
          // Lo que aún se puede asignar a alguien al repartir la cuenta.
          libres: Math.max(0, cantidad - pagadas),
          nota: item.nota || '',
          tiempo: item.tiempo || TIEMPO_POR_DEFECTO,
        });
      });
    }

    const pagado = (datos.ventas || [])
      .filter((v) => v && v.cuentaId === mesa.cuentaId)
      .reduce((suma, v) => suma + (Number(v.base ?? v.importe) || 0), 0);

    // El redondeo a céntimos evita que un reparto entre 3 deje 0,004 € vivos
    // y la mesa no se libere nunca.
    const pendiente = Math.max(0, Math.round((total - pagado) * 100) / 100);
    return { mesa, cuentaId: mesa.cuentaId, lineas, total, pagado, pendiente, pedidos };
  }

  /**
   * Registra un cobro contra la cuenta de una mesa.
   *
   * `lineas` es opcional: solo viene cuando se reparte por productos, y sirve
   * para marcar qué unidades quedan pagadas. Un reparto a partes iguales mueve
   * dinero sin señalar platos, y eso también es válido — lo que cierra la
   * cuenta es que el pendiente llegue a cero, no que se marquen las líneas.
   *
   * La propina se guarda aparte del importe: `base` es lo que factura el
   * negocio y cuenta para la cuenta, `propina` es del personal. Sumarlas en
   * un solo número descuadraría el cierre del día e inflaría el IVA.
   */
  function cobrarCuenta(mesaId, { importe, metodo, propina = 0, lineas = null, concepto = '' } = {}) {
    const datos = bucket();
    const mesa = (datos.mesas || []).find((m) => m.id === mesaId);
    if (!mesa || !mesa.cuentaId) return null;

    const base = Math.round((Number(importe) || 0) * 100) / 100;
    const extra = Math.round((Number(propina) || 0) * 100) / 100;
    if (base <= 0 && extra <= 0) return null;

    /*
       Todo lo que se toca aquí pasa por `touch`, y no es un detalle: el
       outbox de sincronización SOLO se llena desde ahí. `save()` guarda en
       este aparato, pero no apunta nada para los demás.

       Sin esto, cobrar una mesa se quedaba dentro de la tablet que cobró. En
       la otra la mesa seguía ocupada y debiendo, así que el siguiente
       camarero la volvía a cobrar. En un local con dos tablets, eso es
       cobrarle dos veces al cliente.
    */
    const pedidosTocados = new Set();

    if (Array.isArray(lineas)) {
      for (const { pedidoId, indice, unidades } of lineas) {
        const pedido = (datos.pedidos || []).find((p) => p.id === pedidoId);
        const item = pedido?.items?.[indice];
        if (!item) continue;
        const cantidad = Number(item.cantidad ?? item.quantity ?? 1) || 0;
        item.pagadas = Math.min(cantidad, (Number(item.pagadas) || 0) + (Number(unidades) || 0));
        pedidosTocados.add(pedido);
      }
    }

    const venta = {
      id: S.uid('vta'),
      concepto: concepto || `Mesa ${mesa.numero}`,
      importe: base + extra,
      base,
      propina: extra,
      metodo,
      cuentaId: mesa.cuentaId,
      mesaId: mesa.id,
      mesaNumero: mesa.numero,
      fecha: S.today(),
      hora: S.nowTime(),
      createdBy: currentUser?.id,
      createdAt: new Date().toISOString(),
    };
    datos.ventas.push(venta);
    touch('ventas', venta);

    // ¿Queda algo por cobrar? Se recalcula después de apuntar la venta.
    const estado = cuentaMesa(mesaId);
    if (estado.pendiente <= 0) {
      for (const pedido of estado.pedidos) {
        pedido.pagado = true;
        pedidosTocados.add(pedido);
      }
      mesa.estado = 'libre';
      mesa.cuentaId = null;
      mesa.abiertaAt = null;
    }

    // La mesa siempre: aunque siga abierta, sus líneas pagadas cambiaron.
    touch('mesas', mesa);
    for (const pedido of pedidosTocados) touch('pedidos', pedido);

    return { venta, cuenta: cuentaMesa(mesaId), cerrada: estado.pendiente <= 0 };
  }

  /* -------------------------------------------------------- RENTABILIDAD */

  /**
   * Cuántas unidades de cada producto se han vendido desde una fecha.
   *
   * El dinero entra por dos sitios y hay que mirar los dos: las ventas de
   * mostrador, que guardan sus líneas, y las comandas de mesa **ya cobradas**.
   * Una comanda sin cobrar no ha vendido nada todavía.
   *
   * La clave es el identificador del producto cuando lo hay y su nombre cuando
   * no: las comandas anteriores a la versión 2.6 se guardaban sin `productId`
   * y tienen que seguir contando.
   */
  function unidadesVendidas(datos, desde) {
    const vendido = new Map();
    const sumar = (clave, unidades) => {
      if (!clave || !(unidades > 0)) return;
      vendido.set(clave, (vendido.get(clave) || 0) + unidades);
    };

    for (const venta of datos?.ventas || []) {
      if (!venta || !Array.isArray(venta.items) || String(venta.fecha || '') < desde) continue;
      for (const item of venta.items) sumar(item.productId || item.nombre, Number(item.quantity ?? item.cantidad ?? 0));
    }

    for (const pedido of datos?.pedidos || []) {
      if (!pedido?.pagado || String(pedido.fecha || '') < desde) continue;
      for (const item of pedido.items || []) sumar(item.productId || item.nombre, Number(item.cantidad ?? item.quantity ?? 0));
    }

    return vendido;
  }

  /**
   * Qué gana el negocio con cada producto.
   *
   * Un dueño sabe lo que factura. Casi nunca sabe con qué gana dinero, y son
   * dos preguntas distintas: el plato más vendido de la carta puede ser el que
   * menos aporta. Con el coste ya en la ficha, esto lo responde.
   *
   * Se cruzan dos fuentes porque el dinero entra por dos sitios: las ventas de
   * mostrador, que guardan sus líneas, y las comandas de mesa **ya cobradas**.
   * Una comanda sin cobrar no ha ganado nada todavía y no cuenta.
   */
  function rentabilidad(datos = bucket(), { dias = 30 } = {}) {
    if (!datos) return { productos: [], desde: null, hayCostes: false };

    const corte = new Date();
    corte.setDate(corte.getDate() - dias);
    const desde = corte.toISOString().slice(0, 10);

    const vendido = unidadesVendidas(datos, desde);

    const productos = (datos.productos || []).map((p) => {
      const precio = Number(p.precio) || 0;
      const coste = Number(p.coste) || 0;
      const unidades = vendido.get(p.id) ?? vendido.get(p.nombre) ?? 0;
      const beneficio = precio - coste;

      return {
        id: p.id,
        nombre: p.nombre,
        categoria: p.categoria || '',
        precio,
        coste,
        // Sin coste declarado no se puede afirmar nada: se marca y se deja
        // fuera de las medias, en vez de inventarse un margen del 100 %.
        sinCoste: !coste,
        beneficio,
        margen: precio ? (beneficio / precio) * 100 : 0,
        // Lo que en hostelería se llama «food cost»: qué parte del precio se
        // va en materia prima. Por debajo del 30 % suele considerarse sano.
        costeSobrePrecio: precio ? (coste / precio) * 100 : 0,
        unidades,
        aporta: beneficio * unidades,
      };
    });

    const conDatos = productos.filter((p) => !p.sinCoste && p.unidades > 0);
    const unidadesTotales = conDatos.reduce((s, p) => s + p.unidades, 0);
    const beneficioConDatos = conDatos.reduce((s, p) => s + p.aporta, 0);

    /*
     * Los dos umbrales de la clasificación, con el método que se usa en
     * hostelería. Ninguno de los dos es una media a secas, y por buenas
     * razones:
     *
     * · El margen se compara en EUROS por unidad, no en porcentaje. Una
     *   cerveza al 66 % deja 2,30 €; un filete al 56 % deja 12,70 €. Comparar
     *   porcentajes diría que la cerveza es mejor negocio, y es al revés.
     *   Se pondera por unidades vendidas: lo que de verdad ha entrado en caja.
     *
     * · La salida se compara contra el 70 % del reparto equitativo. Con la
     *   media simple, un solo superventas la dispara y deja a media carta
     *   marcada como floja sin serlo.
     */
    const margenReferencia = unidadesTotales ? beneficioConDatos / unidadesTotales : 0;
    const salidaReferencia = conDatos.length ? (unidadesTotales / conDatos.length) * 0.7 : 0;

    for (const p of productos) {
      // Dos motivos muy distintos para no poder clasificar, y hay que
      // separarlos: al que no ha declarado el coste se le pide el coste; al
      // que sí lo ha declarado pero aún no ha vendido nada, decirle que
      // rellene el coste es mandarle a hacer algo que ya ha hecho.
      if (p.sinCoste) { p.tipo = 'sinDatos'; continue; }
      if (!conDatos.length || !p.unidades) { p.tipo = 'sinVentas'; continue; }
      const dejaMas = p.beneficio >= margenReferencia;
      const seVendeMas = p.unidades >= salidaReferencia;
      p.tipo = dejaMas && seVendeMas ? 'estrella'
        : dejaMas ? 'enigma'
        : seVendeMas ? 'caballo'
        : 'peso';
    }

    // El margen medio que se enseña arriba sí es el porcentual ponderado: es
    // el número que un dueño reconoce cuando lo ve.
    const facturadoConDatos = conDatos.reduce((s, p) => s + p.precio * p.unidades, 0);
    const margenMedio = facturadoConDatos ? (beneficioConDatos / facturadoConDatos) * 100 : 0;

    productos.sort((a, b) => b.aporta - a.aporta);

    return {
      productos,
      desde,
      dias,
      hayCostes: productos.some((p) => !p.sinCoste),
      sinCoste: productos.filter((p) => p.sinCoste).length,
      margenMedio,
      margenReferencia,
      salidaReferencia,
      beneficioTotal: productos.reduce((s, p) => s + p.aporta, 0),
      facturado: productos.reduce((s, p) => s + p.precio * p.unidades, 0),
    };
  }

  /** Qué significa cada clasificación y qué conviene hacer con ella. */
  const TIPOS_RENTABILIDAD = {
    estrella: { nombre: 'Estrella', icono: '⭐', consejo: 'Se pide mucho y deja dinero. Cuídalo y ponlo donde se vea.' },
    enigma: { nombre: 'Enigma', icono: '🧩', consejo: 'Deja dinero pero se pide poco. Recomiéndalo o cámbialo de sitio en la carta.' },
    caballo: { nombre: 'Caballo de batalla', icono: '🐴', consejo: 'Se pide mucho y deja poco. Sube el precio o baja el coste.' },
    peso: { nombre: 'Peso muerto', icono: '🪨', consejo: 'Ni se pide ni deja. Replantéalo o quítalo de la carta.' },
    sinDatos: { nombre: 'Sin coste', icono: '❓', consejo: 'Rellena el coste en la ficha del producto para saber qué deja.' },
    sinVentas: { nombre: 'Sin ventas', icono: '💤', consejo: 'Tiene coste puesto, pero no se ha vendido en este periodo. Prueba con un plazo más largo.' },
  };

  /* --------------------------------------------------------- PREFERENCIAS */

  function getPrefs() {
    try {
      return JSON.parse(S.storage.get(PREFS_KEY)) || {};
    } catch (_) {
      return {};
    }
  }

  function setPref(key, value) {
    const prefs = getPrefs();
    prefs[key] = value;
    try {
      S.storage.set(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {
      /* preferencia no crítica */
    }
  }

  /* ----------------------------------------------------------- DEMO SEED -- */

  /**
   * Arranque de una instalación de verdad: solo la cuenta del propietario.
   *
   * Ni negocios, ni clientes, ni datos de ejemplo. Se entra con este email y
   * desde el panel global se dan de alta los negocios, cada uno con su cuenta
   * de administración.
   *
   * ------------------------------------------------------------------
   * SIN contraseña de fábrica: la estrena el dueño al primer acceso.
   *
   * `salt` y `hash` van VACÍOS a propósito. Una cuenta sin huella entra por el
   * mismo camino que las de los empleados: la primera vez que alguien pone
   * este correo, la app no le pide una contraseña que adivinar, le pide que
   * CREE la suya. Así no hay ninguna contraseña de dueño escrita en el código
   * —que además sería la misma en todas las copias y se podría leer abriendo
   * el archivo— y cada instalación acaba con la contraseña que puso su dueño.
   *
   * Es el mismo trato que ya tienen todas las cuentas de negocio
   * (`mustSetPassword`), ahora también para el propietario.
   *
   * Si en algún caso se quiere entregar con la contraseña YA puesta, se puede:
   * `crear-propietario.mjs` genera su huella en `propietario.json` (fuera del
   * repositorio) y `build.mjs --produccion` la mete en el paquete rellenando
   * este `hash`. Sin ese archivo, se estrena al primer acceso, que es lo
   * normal. Lo defiende `pruebas/propietario.mjs`.
   * ------------------------------------------------------------------
   */
  const PROPIETARIO = {
    nombre: 'Rodrigo Álvaro',
    email: 'rodrigorodrigoalvaro723@gmail.com',
    salt: '',
    hash: '',
  };

  async function sembrarPropietario(quien = {}) {
    const { nombre, email, salt, hash } = { ...PROPIETARIO, ...quien };
    data = emptyData();
    // Sin huella (lo normal), la cuenta estrena contraseña al primer acceso,
    // igual que las de los empleados: la app pide crearla en vez de una que
    // adivinar. Con huella —si se horneó una con crear-propietario.mjs— entra
    // con esa contraseña ya puesta.
    const tieneHuella = Boolean(salt && hash);
    data.synkraUsers = [
      {
        id: S.uid('usr'),
        name: nombre,
        email,
        role: 'synkra_admin',
        propietario: true,
        ...(tieneHuella
          ? { salt, passwordHash: hash }
          : { mustSetPassword: true }),
        // Marca de «esta cuenta la puso la instalación, nadie la ha usado
        // todavía». Se quita en cuanto se entra con ella. Ver `sembradoCaduco`.
        sembradoAuto: true,
        createdAt: new Date().toISOString(),
      },
    ];
    await guardarYa();
    return data.synkraUsers[0];
  }

  /**
   * ¿La cuenta sembrada es de una versión anterior y nadie la ha estrenado?
   *
   * Pasa al actualizar la app sobre un aparato donde ya se instaló pero aún no
   * se hizo nada: la tablet que se preparó, se dejó en un cajón y se actualizó
   * antes de entregarla. Como ya había una cuenta, no se volvía a sembrar y se
   * quedaba la vieja para siempre — con lo cual el correo nuevo no entraba y
   * parecía que la app estaba rota.
   *
   * Las condiciones son deliberadamente estrictas: ningún negocio dado de
   * alta, ninguna cuenta de negocio, una sola cuenta de Synkra, y que siga
   * marcada como recién sembrada. Si alguien ha entrado alguna vez o ha
   * empezado a montar algo, aquí no se toca nada.
   */
  function sembradoCaduco() {
    // Sin un solo negocio ni una sola cuenta de negocio no hay NADA montado:
    // pase lo que pase aquí, no se pierde trabajo de nadie. Es la condición
    // que hace que el resto se pueda permitir.
    if (data.businesses.length || data.users.length) return false;
    if (data.synkraUsers.length !== 1) return false;

    const unico = data.synkraUsers[0];

    /*
       La cuenta sembrada y sin estrenar caduca cuando su correo ya no es el
       del propietario de esta versión: esa cuenta no sirve para entrar y el
       aparato estaría muerto —que es exactamente lo que pasaba al actualizar
       una tablet preparada y guardada en un cajón—.

       Se mira SOLO el correo, y da igual que la marca `sembradoAuto` esté o no
       (los aparatos instalados antes de que la marca existiera no la tienen).
       No se mira la huella: ahora la cuenta se siembra sin contraseña, se
       estrena al primer acceso, así que comparar huellas no diría nada. Y si
       el correo coincide no se toca, aunque haya contraseña puesta: eso es
       alguien que ya la usó, y su instalación es buena.

       El guardia de arriba (ni un negocio ni una cuenta de negocio) es lo que
       hace esto seguro: sin nada montado, resembrar no le quita el trabajo a
       nadie.
    */
    return unico.email !== PROPIETARIO.email;
  }

  /** Se llama al entrar: a partir de aquí la cuenta ya es del dueño, no del instalador. */
  function estrenarCuentaSembrada(usuario) {
    if (!usuario || !usuario.sembradoAuto) return false;
    delete usuario.sembradoAuto;
    save();
    return true;
  }

  async function seedDemoData() {
    const make = async (name, email, password, role, extra = {}) => {
      const { salt, hash } = await hashPassword(password);
      return { id: S.uid('usr'), name, email, salt, passwordHash: hash, role, createdAt: new Date().toISOString(), ...extra };
    };

    data = emptyData();

    // La demo lleva su propio correo de dueño (fijo, con `admin123`) para poder
    // enseñarla y probarla. No usa PROPIETARIO.email a propósito: ese es el de
    // producción, que ahora se estrena al primer acceso y no tiene contraseña
    // que enseñar en una tarjeta de demostración.
    data.synkraUsers = [
      { ...(await make('Álvaro Rodrigo', 'synkraos@gmail.com', 'admin123', 'synkra_admin')), propietario: true },
      await make('Santiago López', 'santiago@synkra.es', 'santiago123', 'synkra_admin'),
      await make('Nerea Ortiz', 'nerea@synkra.es', 'nerea123', 'synkra_admin'),
    ];

    const peluqueria = normalizeBusiness({
      id: 'PELU-001', code: 'PELU-001', name: 'Peluquería Estilo Madrid', type: 'peluqueria',
      address: 'Calle Mayor 15, Madrid', phone: '+34 600 111 222', email: 'info@estilomadrid.com',
      createdAt: new Date().toISOString(), modules: BUSINESS_PRESETS.peluqueria,
    });
    const restaurante = normalizeBusiness({
      id: 'REST-001', code: 'REST-001', name: 'Restaurante La Cocina', type: 'restaurante',
      address: 'Plaza Mayor 8, Madrid', phone: '+34 600 333 444', email: 'info@lacocina.com',
      createdAt: new Date().toISOString(), modules: BUSINESS_PRESETS.restaurante,
      config: { hours: { ...DEFAULT_HOURS, mon: { open: '12:00', close: '23:30' } } },
    });
    const tienda = normalizeBusiness({
      id: 'TIEN-001', code: 'TIEN-001', name: 'Tienda ElectroMadrid', type: 'tienda',
      address: 'Calle Preciados 25, Madrid', phone: '+34 600 555 666', email: 'info@electromadrid.com',
      createdAt: new Date().toISOString(), modules: BUSINESS_PRESETS.tienda,
    });

    const taller = normalizeBusiness({
      id: 'TALL-001', code: 'TALL-001', name: 'Talleres Nervión', type: 'taller',
      address: 'Polígono Store 12, Madrid', phone: '+34 600 777 888', email: 'info@talleresnervion.com',
      createdAt: new Date().toISOString(), modules: BUSINESS_PRESETS.taller,
      config: { hours: { ...DEFAULT_HOURS, sat: { open: '', close: '' } } },
    });

    const colegio = normalizeBusiness({
      id: 'COLE-001', code: 'COLE-001', name: 'Colegio Santa Isabel', type: 'colegio',
      address: 'Malabo, Guinea Ecuatorial', phone: '+240 222 100 200', email: 'direccion@colegiosantaisabel.gq',
      createdAt: new Date().toISOString(), modules: BUSINESS_PRESETS.colegio,
      config: {
        hours: {
          ...DEFAULT_HOURS,
          mon: { open: '07:30', close: '14:30' }, tue: { open: '07:30', close: '14:30' },
          wed: { open: '07:30', close: '14:30' }, thu: { open: '07:30', close: '14:30' },
          fri: { open: '07:30', close: '14:30' }, sat: { open: '', close: '' },
        },
      },
    });

    const clinica = normalizeBusiness({
      id: 'CLIN-001', code: 'CLIN-001', name: 'Clínica Bata Salud', type: 'clinica',
      address: 'Bata, Guinea Ecuatorial', phone: '+240 222 300 400', email: 'recepcion@batasalud.gq',
      createdAt: new Date().toISOString(), modules: BUSINESS_PRESETS.clinica,
      config: { hours: { ...DEFAULT_HOURS, sat: { open: '09:00', close: '13:00' } } },
    });

    data.businesses = [peluqueria, restaurante, tienda, taller, colegio, clinica];

    data.users = [
      await make('María García', 'maria@estilomadrid.com', 'maria123', 'admin',
        { businessId: 'PELU-001', position: 'Directora', phone: '+34 600 123 456', salary: 2100, status: 'activo' }),
      await make('Juan López', 'juan@estilomadrid.com', 'juan123', 'empleado',
        { businessId: 'PELU-001', position: 'Estilista', phone: '+34 600 789 012', salary: 1500, status: 'activo' }),
      await make('Carlos Ruiz', 'carlos@lacocina.com', 'carlos123', 'admin',
        { businessId: 'REST-001', position: 'Gerente', phone: '+34 600 333 444', salary: 2400, status: 'activo' }),
      await make('Ana Martínez', 'ana@lacocina.com', 'ana123', 'empleado',
        { businessId: 'REST-001', position: 'Jefa de sala', phone: '+34 600 444 555', salary: 1600, status: 'activo' }),
      await make('Pedro Sánchez', 'pedro@electromadrid.com', 'pedro123', 'admin',
        { businessId: 'TIEN-001', position: 'Encargado', phone: '+34 600 555 666', salary: 2000, status: 'activo' }),
      await make('Laura Díaz', 'laura@electromadrid.com', 'laura123', 'empleado',
        { businessId: 'TIEN-001', position: 'Dependienta', phone: '+34 600 666 777', salary: 1450, status: 'activo' }),
      await make('Miguel Torres', 'miguel@talleresnervion.com', 'miguel123', 'admin',
        { businessId: 'TALL-001', position: 'Jefe de taller', phone: '+34 600 777 888', salary: 2300, status: 'activo' }),
      await make('Iván Prieto', 'ivan@talleresnervion.com', 'ivan123', 'empleado',
        { businessId: 'TALL-001', position: 'Mecánico', phone: '+34 600 888 999', salary: 1700, status: 'activo' }),
      await make('Esperanza Nsue', 'direccion@colegiosantaisabel.gq', 'esperanza123', 'admin',
        { businessId: 'COLE-001', position: 'Directora', phone: '+240 222 100 200', salary: 900, status: 'activo' }),
      await make('Tomás Obiang', 'tomas@colegiosantaisabel.gq', 'tomas123', 'empleado',
        { businessId: 'COLE-001', position: 'Tutor de 3.º', phone: '+240 222 100 201', salary: 620, status: 'activo' }),
      await make('Dra. Pilar Mba', 'recepcion@batasalud.gq', 'pilar123', 'admin',
        { businessId: 'CLIN-001', position: 'Directora médica', phone: '+240 222 300 400', salary: 1400, status: 'activo' }),
    ];

    const hoy = S.today();
    const userId = (email) => data.users.find((user) => user.email === email).id;

    const pelu = ensureBusinessData('PELU-001');
    pelu.citas = [
      { id: S.uid('cita'), cliente: 'Laura Martínez', fecha: hoy, hora: '10:30', servicio: 'Corte de cabello', estado: 'confirmada', createdAt: new Date().toISOString() },
      { id: S.uid('cita'), cliente: 'Carlos Rodríguez', fecha: hoy, hora: '12:00', servicio: 'Tinte completo', estado: 'pendiente', createdAt: new Date().toISOString() },
      { id: S.uid('cita'), cliente: 'Sofía Vidal', fecha: hoy, hora: '17:15', servicio: 'Mechas', estado: 'pendiente', createdAt: new Date().toISOString() },
    ];
    pelu.productos = [
      { id: S.uid('prd'), nombre: 'Champú profesional', categoria: 'Capilar', stock: 42, min: 10, precio: 15.99, showInPos: true },
      { id: S.uid('prd'), nombre: 'Mascarilla hidratante', categoria: 'Capilar', stock: 6, min: 8, precio: 22.5, showInPos: true },
      { id: S.uid('prd'), nombre: 'Tijeras premium', categoria: 'Herramientas', stock: 5, min: 2, precio: 45, showInPos: false },
    ];
    pelu.servicios = [
      { id: S.uid('srv'), nombre: 'Corte de cabello', descripcion: 'Corte personalizado según estilo', precio: 25, duracion: 30, activo: true },
      { id: S.uid('srv'), nombre: 'Tinte completo', descripcion: 'Coloración completa', precio: 45, duracion: 90, activo: true },
      { id: S.uid('srv'), nombre: 'Mechas', descripcion: 'Balayage o tradicionales', precio: 60, duracion: 120, activo: true },
      { id: S.uid('srv'), nombre: 'Barba', descripcion: 'Recorte y perfilado', precio: 15, duracion: 20, activo: true },
    ];
    pelu.ventas = [
      { id: S.uid('vta'), concepto: 'Corte de cabello', importe: 25, metodo: 'tarjeta', fecha: hoy, hora: '09:15', createdBy: userId('maria@estilomadrid.com') },
      { id: S.uid('vta'), concepto: 'Champú profesional', importe: 15.99, metodo: 'efectivo', fecha: hoy, hora: '11:40', createdBy: userId('juan@estilomadrid.com') },
    ];
    pelu.tareas = [
      { id: S.uid('tsk'), userId: userId('juan@estilomadrid.com'), titulo: 'Reponer expositor de producto', descripcion: 'Revisar caducidades', prioridad: 'media', estado: 'pendiente', fecha: hoy, assignedBy: userId('maria@estilomadrid.com') },
    ];
    pelu.clientes = [
      { id: S.uid('cli'), nombre: 'Laura Martínez', telefono: '+34 611 222 333', email: 'laura@ejemplo.com', puntos: 145, visitas: 9, gastado: 245, notas: 'Prefiere cita por la tarde', ultimaVisita: hoy },
      { id: S.uid('cli'), nombre: 'Carlos Rodríguez', telefono: '+34 622 333 444', email: '', puntos: 60, visitas: 3, gastado: 60, notas: '' },
      { id: S.uid('cli'), nombre: 'Sofía Vidal', telefono: '+34 633 444 555', email: 'sofia@ejemplo.com', puntos: 20, visitas: 1, gastado: 20, notas: 'Alergia a tintes con amoniaco' },
    ];
    // Una solicitud pendiente para que la bandeja de ausencias no nazca vacía.
    pelu.vacaciones = [
      {
        id: S.uid('vac'), userId: userId('juan@estilomadrid.com'),
        fechaInicio: '2026-08-10', fechaFin: '2026-08-16', dias: 7,
        motivo: 'Vacaciones de verano', justificante: null, justificanteDatos: null,
        estado: 'pendiente', respuesta: '', fechaSolicitud: hoy, createdAt: new Date().toISOString(),
      },
    ];

    const rest = ensureBusinessData('REST-001');
    rest.reservas = [
      { id: S.uid('rsv'), cliente: 'Pedro Sánchez', fecha: hoy, hora: '14:00', personas: 4, estado: 'confirmada' },
      { id: S.uid('rsv'), cliente: 'Lucía Fernández', fecha: hoy, hora: '21:00', personas: 2, estado: 'pendiente' },
    ];
    rest.productos = [
      { id: S.uid('prd'), nombre: 'Vino tinto Rioja', categoria: 'Bebidas', stock: 24, min: 10, precio: 18, coste: 6.5, tiempo: 'bebida', alergenos: ['sulfitos'], showInPos: true },
      { id: S.uid('prd'), nombre: 'Cerveza artesana', categoria: 'Bebidas', stock: 4, min: 12, precio: 3.5, coste: 1.2, tiempo: 'bebida', alergenos: ['gluten'], showInPos: true },
      { id: S.uid('prd'), nombre: 'Croquetas caseras', categoria: 'Entrantes', stock: 30, min: 10, precio: 9.5, coste: 2.4, tiempo: 'primero', alergenos: ['gluten', 'lacteos', 'huevos'], showInPos: true },
      { id: S.uid('prd'), nombre: 'Filete de ternera', categoria: 'Carnes', stock: 8, min: 5, precio: 22.5, coste: 9.8, tiempo: 'segundo', alergenos: [], showInPos: true },
      { id: S.uid('prd'), nombre: 'Menú del día', categoria: 'Menús', stock: 40, min: 5, precio: 14.5, coste: 5.2, tiempo: 'segundo', alergenos: ['gluten'], showInPos: true },
      { id: S.uid('prd'), nombre: 'Tarta de queso', categoria: 'Postres', stock: 18, min: 6, precio: 6.5, coste: 1.9, tiempo: 'postre', alergenos: ['lacteos', 'huevos', 'gluten'], showInPos: true },
    ];
    // Colocadas como estarían en un local de verdad, no en rejilla: el plano
    // de la demostración tiene que parecerse a una sala, que es justo lo que
    // se enseña al cliente.
    const SALA = [
      { numero: 1, capacidad: 2, x: 8, y: 10, forma: 'cuadrada', zona: 'interior' },
      { numero: 2, capacidad: 4, x: 30, y: 10, forma: 'cuadrada', zona: 'interior' },
      { numero: 3, capacidad: 4, x: 52, y: 10, forma: 'cuadrada', zona: 'interior' },
      { numero: 4, capacidad: 6, x: 8, y: 44, forma: 'alargada', zona: 'interior' },
      { numero: 5, capacidad: 2, x: 52, y: 44, forma: 'redonda', zona: 'interior' },
      { numero: 6, capacidad: 8, x: 8, y: 74, forma: 'alargada', zona: 'privado' },
      { numero: 7, capacidad: 4, x: 74, y: 44, forma: 'redonda', zona: 'terraza' },
      { numero: 8, capacidad: 2, x: 74, y: 74, forma: 'cuadrada', zona: 'terraza' },
    ];
    rest.mesas = SALA.map((mesa, index) => ({
      id: S.uid('msa'),
      ...mesa,
      estado: index === 2 ? 'ocupada' : index === 5 ? 'reservada' : 'libre',
    }));
    /*
       Un mes de servicio, no una venta suelta.

       Antes aquí había una sola línea y sin productos dentro. La consecuencia
       era que Rentabilidad y Previsión —las dos pantallas que de verdad
       diferencian a SynkraOS— salían a cero en la demostración: cero
       facturado, cero margen, ningún plato clasificado. Justo lo que hay que
       enseñar a un cliente, en blanco.

       Se generan treinta días de ventas con estas reglas, para que lo que se
       ve tenga sentido y no sea ruido:

         · Cada plato tiene su propia salida diaria, elegida para que la
           clasificación diga algo. El menú del día se vende mucho y deja poco
           (caballo de batalla); el filete se vende poco y deja mucho
           (enigma); las croquetas van bien en las dos cosas (estrella); la
           tarta de queso ni una cosa ni la otra (peso muerto).
         · Fin de semana con más gente: viernes y sábado suben la mitad.
         · Una variación diaria estable —no aleatoria— para que la demo
           enseñe siempre lo mismo. Un ejemplo que cambia cada vez que se
           abre no se puede enseñar dos veces igual.
    */
    const ANCLA = [
      ['Menú del día', 14, '13:30'],
      ['Croquetas caseras', 9, '13:45'],
      ['Cerveza artesana', 11, '20:15'],
      ['Filete de ternera', 3, '21:30'],
      ['Vino tinto Rioja', 4, '21:00'],
      ['Tarta de queso', 2, '22:00'],
    ];

    rest.ventas = [];
    for (let atras = 29; atras >= 0; atras--) {
      const dia = new Date();
      dia.setDate(dia.getDate() - atras);
      const fecha = new Date(dia.getTime() - dia.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const finde = dia.getDay() === 5 || dia.getDay() === 6;

      for (const [nombre, base, hora] of ANCLA) {
        const producto = rest.productos.find((x) => x.nombre === nombre);
        // Onda suave por día en lugar de azar: repetible entre aperturas.
        const vaiven = 1 + 0.18 * Math.sin((atras + nombre.length) / 2.6);
        const unidades = Math.max(1, Math.round(base * vaiven * (finde ? 1.5 : 1)));

        rest.ventas.push({
          id: S.uid('vta'),
          concepto: `${nombre} · ${unidades} uds.`,
          importe: Math.round(unidades * producto.precio * 100) / 100,
          metodo: unidades % 3 === 0 ? 'efectivo' : 'tarjeta',
          fecha,
          hora,
          items: [{ productId: producto.id, nombre, quantity: unidades, price: producto.precio }],
          createdBy: userId('carlos@lacocina.com'),
        });
      }
    }

    const tien = ensureBusinessData('TIEN-001');
    tien.productos = [
      { id: S.uid('prd'), nombre: 'Auriculares Bluetooth', categoria: 'Audio', stock: 18, min: 5, precio: 49.9, showInPos: true },
      { id: S.uid('prd'), nombre: 'Cargador USB-C 65W', categoria: 'Accesorios', stock: 3, min: 6, precio: 24.9, showInPos: true },
      { id: S.uid('prd'), nombre: 'Altavoz portátil', categoria: 'Audio', stock: 0, min: 4, precio: 79.9, showInPos: true },
    ];
    tien.ventas = [
      { id: S.uid('vta'), concepto: 'Auriculares Bluetooth', importe: 49.9, metodo: 'tarjeta', fecha: hoy, hora: '10:05', createdBy: userId('pedro@electromadrid.com') },
    ];

    /* --- Taller: vehículos, mano de obra, recambios y órdenes ------------- */
    const tall = ensureBusinessData('TALL-001');
    const enDias = (dias) => {
      const date = new Date();
      date.setDate(date.getDate() + dias);
      return date.toISOString().slice(0, 10);
    };

    tall.clientes = [
      { id: S.uid('cli'), nombre: 'Ana Belén Ruiz', telefono: '+34 655 111 222', email: 'anabelen@ejemplo.com', puntos: 0, visitas: 4, gastado: 820, notas: '' },
      { id: S.uid('cli'), nombre: 'Transportes Gómez S.L.', telefono: '+34 655 333 444', email: 'flota@gomez.es', puntos: 0, visitas: 12, gastado: 4310, notas: 'Flota de 3 furgonetas · factura a 30 días' },
    ];
    const clienteTaller = (index) => tall.clientes[index].id;

    tall.vehiculos = [
      {
        id: S.uid('veh'), clienteId: clienteTaller(0), matricula: '4521 KDR', marca: 'Seat', modelo: 'León 1.5 TSI',
        anio: 2019, km: 87400, bastidor: 'VSSZZZ5FZK1234567', combustible: 'gasolina',
        proximaItv: enDias(24), proximaRevision: enDias(120), notas: 'Cliente pide siempre recambio original.',
        createdAt: new Date().toISOString(),
      },
      {
        id: S.uid('veh'), clienteId: clienteTaller(1), matricula: '7788 LMN', marca: 'Renault', modelo: 'Kangoo Furgón',
        anio: 2021, km: 142300, bastidor: 'VF1FW51J1MY123456', combustible: 'diesel',
        proximaItv: enDias(-6), proximaRevision: enDias(15), notas: 'Vehículo de flota. Avisar al gestor antes de reparar.',
        createdAt: new Date().toISOString(),
      },
      {
        id: S.uid('veh'), clienteId: clienteTaller(1), matricula: '1234 BCD', marca: 'Citroën', modelo: 'Berlingo',
        anio: 2018, km: 198750, bastidor: 'VF7ABCDEF12345678', combustible: 'diesel',
        proximaItv: enDias(210), proximaRevision: enDias(4), notas: '',
        createdAt: new Date().toISOString(),
      },
    ];

    // La mano de obra reutiliza `servicios`: precio = tarifa por unidad de trabajo.
    tall.servicios = [
      { id: S.uid('srv'), nombre: 'Hora de taller', descripcion: 'Mano de obra general', precio: 45, duracion: 60, activo: true },
      { id: S.uid('srv'), nombre: 'Cambio de ruedas', descripcion: 'Desmontaje, montaje y equilibrado (juego de 4)', precio: 60, duracion: 60, activo: true },
      { id: S.uid('srv'), nombre: 'Cambio de aceite y filtros', descripcion: 'Incluye revisión de niveles', precio: 55, duracion: 45, activo: true },
      { id: S.uid('srv'), nombre: 'Pastillas de freno (eje)', descripcion: 'Sustitución por eje', precio: 70, duracion: 90, activo: true },
      { id: S.uid('srv'), nombre: 'Diagnosis electrónica', descripcion: 'Lectura de centralita e informe', precio: 40, duracion: 30, activo: true },
      { id: S.uid('srv'), nombre: 'Pre-ITV', descripcion: 'Revisión completa antes de pasar la ITV', precio: 35, duracion: 40, activo: true },
    ];

    tall.productos = [
      { id: S.uid('prd'), nombre: 'Neumático 205/55 R16', categoria: 'Neumáticos', stock: 12, min: 4, precio: 78.5, showInPos: true },
      { id: S.uid('prd'), nombre: 'Neumático 225/65 R16C', categoria: 'Neumáticos', stock: 2, min: 4, precio: 96, showInPos: true },
      { id: S.uid('prd'), nombre: 'Aceite 5W30 (litro)', categoria: 'Lubricantes', stock: 48, min: 20, precio: 9.9, showInPos: true },
      { id: S.uid('prd'), nombre: 'Filtro de aceite', categoria: 'Filtros', stock: 15, min: 6, precio: 12.4, showInPos: true },
      { id: S.uid('prd'), nombre: 'Filtro de aire', categoria: 'Filtros', stock: 3, min: 6, precio: 18.75, showInPos: true },
      { id: S.uid('prd'), nombre: 'Juego pastillas freno delantero', categoria: 'Frenos', stock: 7, min: 3, precio: 46.2, showInPos: true },
      { id: S.uid('prd'), nombre: 'Batería 70Ah', categoria: 'Eléctrico', stock: 0, min: 2, precio: 89.9, showInPos: true },
    ];

    const lineas = [
      { tipo: 'obra', nombre: 'Cambio de ruedas', cantidad: 1, precio: 60, subtotal: 60 },
      { tipo: 'pieza', nombre: 'Neumático 205/55 R16', cantidad: 4, precio: 78.5, subtotal: 314 },
    ];
    tall.ordenes = [
      {
        id: S.uid('ord'), numero: 'OR-0001', vehiculoId: tall.vehiculos[0].id, clienteId: clienteTaller(0),
        kmEntrada: 87400, lineas, total: 374, estado: 'pendiente', notas: 'Cliente avisa de vibración a partir de 110 km/h.',
        fecha: hoy, createdAt: new Date().toISOString(),
      },
      {
        id: S.uid('ord'), numero: 'OR-0002', vehiculoId: tall.vehiculos[1].id, clienteId: clienteTaller(1),
        kmEntrada: 142300,
        lineas: [
          { tipo: 'obra', nombre: 'Cambio de aceite y filtros', cantidad: 1, precio: 55, subtotal: 55 },
          { tipo: 'pieza', nombre: 'Aceite 5W30 (litro)', cantidad: 5, precio: 9.9, subtotal: 49.5 },
          { tipo: 'pieza', nombre: 'Filtro de aceite', cantidad: 1, precio: 12.4, subtotal: 12.4 },
        ],
        total: 116.9, estado: 'en_reparacion', notas: 'Urgente, la furgoneta entra en ruta el jueves.',
        fecha: hoy, createdAt: new Date().toISOString(),
      },
    ];

    tall.citas = [
      { id: S.uid('cita'), cliente: 'Ana Belén Ruiz', vehiculoId: tall.vehiculos[0].id, fecha: hoy, hora: '09:30', servicio: 'Cambio de ruedas', estado: 'confirmada', createdAt: new Date().toISOString() },
      { id: S.uid('cita'), cliente: 'Transportes Gómez S.L.', vehiculoId: tall.vehiculos[2].id, fecha: hoy, hora: '16:00', servicio: 'Pre-ITV', estado: 'pendiente', createdAt: new Date().toISOString() },
    ];

    tall.ventas = [
      { id: S.uid('vta'), concepto: 'OR-0000 · Diagnosis electrónica', importe: 40, metodo: 'tarjeta', fecha: hoy, hora: '11:20', createdBy: userId('miguel@talleresnervion.com') },
    ];

    /* --- Synkra por dentro ------------------------------------------------ */
    const hace = (dias) => {
      const date = new Date();
      date.setDate(date.getDate() - dias);
      return date.toISOString().slice(0, 10);
    };
    const enDiasIso = (dias) => {
      const date = new Date();
      date.setDate(date.getDate() + dias);
      return date.toISOString().slice(0, 10);
    };
    const iso = (dias) => {
      const date = new Date();
      date.setDate(date.getDate() - dias);
      return date.toISOString();
    };


    /* --- Colegio Santa Isabel (Malabo) --- */

    const cole = ensureBusinessData('COLE-001');
    const claseA = { id: S.uid('cla'), nombre: '3.º A', curso: 'Primaria', tutorId: userId('tomas@colegiosantaisabel.gq'), asignaturas: ['Lengua', 'Matemáticas', 'Ciencias', 'Inglés'], createdAt: iso(200) };
    const claseB = { id: S.uid('cla'), nombre: '4.º A', curso: 'Primaria', tutorId: null, asignaturas: ['Lengua', 'Matemáticas', 'Ciencias', 'Inglés', 'Francés'], createdAt: iso(200) };
    cole.clases = [claseA, claseB];

    // Las cuotas van en francos CFA convertidos a euro al cambio fijo del BEAC
    // (655,957 XAF = 1 €), que es como se factura de verdad en Guinea.
    cole.alumnos = [
      { id: S.uid('alu'), nombre: 'Lucía Nchama', claseId: claseA.id, fechaNacimiento: '2017-03-14', tutor: 'Rosa Nchama', tutorTelefono: '+240 555 100 111', tutorEmail: '', cuota: 38, notasMedicas: '', estado: 'activo', createdAt: iso(180) },
      { id: S.uid('alu'), nombre: 'Daniel Ondo', claseId: claseA.id, fechaNacimiento: '2017-07-02', tutor: 'Marcos Ondo', tutorTelefono: '+240 555 100 222', tutorEmail: '', cuota: 38, notasMedicas: 'Asma · inhalador en secretaría', estado: 'activo', createdAt: iso(180) },
      { id: S.uid('alu'), nombre: 'Sofía Abeso', claseId: claseA.id, fechaNacimiento: '2017-11-25', tutor: 'Ana Abeso', tutorTelefono: '+240 555 100 333', tutorEmail: '', cuota: 38, notasMedicas: '', estado: 'activo', createdAt: iso(180) },
      { id: S.uid('alu'), nombre: 'Mateo Esono', claseId: claseB.id, fechaNacimiento: '2016-05-09', tutor: 'Julia Esono', tutorTelefono: '+240 555 100 444', tutorEmail: '', cuota: 42, notasMedicas: 'Alergia a los frutos secos', estado: 'activo', createdAt: iso(180) },
      { id: S.uid('alu'), nombre: 'Carmen Mangue', claseId: claseB.id, fechaNacimiento: '2016-09-30', tutor: 'Pedro Mangue', tutorTelefono: '+240 555 100 555', tutorEmail: '', cuota: 42, notasMedicas: '', estado: 'activo', createdAt: iso(180) },
    ];

    const ayer = enDiasIso(-1);
    cole.asistencias = [
      {
        id: `asi_${ayer}`,
        fecha: ayer,
        estados: {
          [cole.alumnos[0].id]: 'P',
          [cole.alumnos[1].id]: 'F',
          [cole.alumnos[2].id]: 'R',
        },
        at: iso(1),
        by: userId('tomas@colegiosantaisabel.gq'),
        updatedAt: iso(1),
      },
    ];

    cole.calificaciones = [
      { id: S.uid('cal'), alumnoId: cole.alumnos[0].id, claseId: claseA.id, asignatura: 'Lengua', periodo: '1', valor: 8, observaciones: 'Lee muy bien en voz alta.', createdAt: iso(30) },
      { id: S.uid('cal'), alumnoId: cole.alumnos[0].id, claseId: claseA.id, asignatura: 'Matemáticas', periodo: '1', valor: 7, observaciones: '', createdAt: iso(30) },
      { id: S.uid('cal'), alumnoId: cole.alumnos[1].id, claseId: claseA.id, asignatura: 'Lengua', periodo: '1', valor: 4, observaciones: 'Necesita repasar en casa.', createdAt: iso(30) },
      { id: S.uid('cal'), alumnoId: cole.alumnos[2].id, claseId: claseA.id, asignatura: 'Lengua', periodo: '1', valor: 9, observaciones: '', createdAt: iso(30) },
    ];

    const mesActual = new Date().toISOString().slice(0, 7);
    cole.recibos = cole.alumnos.map((alumno, i) => ({
      id: S.uid('rec'),
      alumnoId: alumno.id,
      mes: mesActual,
      importe: alumno.cuota,
      estado: i < 3 ? 'cobrado' : 'pendiente',
      metodo: i < 3 ? 'efectivo' : undefined,
      cobradoEl: i < 3 ? hace(4) : undefined,
      createdAt: iso(8),
    }));

    cole.tareas = [
      { id: S.uid('tsk'), userId: userId('tomas@colegiosantaisabel.gq'), titulo: 'Entregar las actas del primer trimestre', descripcion: 'Firmadas por el tutor y la dirección', prioridad: 'alta', estado: 'pendiente', fecha: hoy, assignedBy: userId('direccion@colegiosantaisabel.gq') },
    ];

    // Una conversación ya empezada: en la demo el chat de soporte no debe
    // aparecer vacío, porque es justo por donde se pide el permiso de acceso.
    cole.chatMessages = [
      { id: S.uid('msg'), fromUserId: userId('direccion@colegiosantaisabel.gq'), fromUserName: 'Esperanza Nsue', contenido: '¿La lista de clase se puede pasar sin internet? Aquí se va la línea a menudo.', fecha: enDiasIso(-2), hora: '08:12', createdAt: iso(2) },
      { id: S.uid('msg'), fromUserId: 'synkra', fromUserName: 'Soporte Synkra', contenido: 'Sí. La tablet guarda todo en el aparato y se pone al día con las demás cuando vuelve la wifi del colegio. No hace falta internet, solo la red interna.', fecha: enDiasIso(-2), hora: '08:40', leido: true, createdAt: iso(2) },
    ];

    /* --- Clínica Bata Salud --- */

    const clin = ensureBusinessData('CLIN-001');
    clin.citas = [
      { id: S.uid('cita'), cliente: 'Ana Nvé', fecha: hoy, hora: '09:00', servicio: 'Revisión general', estado: 'confirmada', createdAt: new Date().toISOString() },
      { id: S.uid('cita'), cliente: 'José Nguema', fecha: hoy, hora: '11:30', servicio: 'Analítica', estado: 'pendiente', createdAt: new Date().toISOString() },
    ];
    clin.clientes = [
      { id: S.uid('cli'), nombre: 'Ana Nvé', telefono: '+240 555 200 111', email: '', puntos: 0, notas: 'Hipertensión. Revisión cada 3 meses.', createdAt: iso(120) },
      { id: S.uid('cli'), nombre: 'José Nguema', telefono: '+240 555 200 222', email: '', puntos: 0, notas: 'Alergia a la penicilina.', createdAt: iso(90) },
    ];
    clin.servicios = [
      { id: S.uid('srv'), nombre: 'Revisión general', precio: 25, duracion: 30, createdAt: iso(120) },
      { id: S.uid('srv'), nombre: 'Analítica', precio: 18, duracion: 15, createdAt: iso(120) },
    ];

    data.synkra.leads = [
      {
        id: S.uid('lead'), nombre: 'Bar La Esquina', contacto: 'Rosa Iglesias', sector: 'restaurante',
        telefono: '+34 611 900 100', email: 'rosa@barlaesquina.es', valor: 700, estado: 'propuesta',
        notas: 'Quiere sustituir el TPV antiguo. Le preocupa el traspaso de datos.',
        timeline: [
          { at: iso(12), texto: 'Oportunidad creada', by: 'Álvaro Rodrigo' },
          { at: iso(9), texto: 'Llamada: le interesa sobre todo el control horario', by: 'Álvaro Rodrigo' },
          { at: iso(4), texto: 'Demo: enseñada la sala y la cocina en tablet', by: 'Santiago López' },
          { at: iso(2), texto: 'Etapa → Propuesta enviada', by: 'Santiago López' },
        ],
        createdAt: iso(12),
      },
      {
        id: S.uid('lead'), nombre: 'Clínica Dental Sonrisa', contacto: 'Dr. Ferrán', sector: 'clinica',
        telefono: '+34 611 900 200', email: 'info@clinicasonrisa.es', valor: 900, estado: 'demo',
        notas: 'Tres sillones. Necesita agenda con recordatorios.',
        timeline: [
          { at: iso(6), texto: 'Oportunidad creada', by: 'Nerea Ortiz' },
          { at: iso(3), texto: 'Demo: muy buena acogida de la agenda', by: 'Nerea Ortiz' },
        ],
        createdAt: iso(6),
      },
      {
        id: S.uid('lead'), nombre: 'Peluquería Nova', contacto: 'Marta', sector: 'peluqueria',
        telefono: '+34 611 900 300', email: '', valor: 750, estado: 'nuevo', notas: 'Contacto en frío desde Instagram.',
        timeline: [{ at: iso(1), texto: 'Oportunidad creada', by: 'Álvaro Rodrigo' }],
        createdAt: iso(1),
      },
    ];

    // Ventas de licencia: pago único y `fin` marca hasta cuándo llega el
    // mantenimiento incluido, no una caducidad de la licencia.
    data.synkra.contratos = [
      { id: S.uid('csk'), businessId: 'PELU-001', plan: 'completo', modalidad: 'compra', devices: 6, precio: 750, soporte: 150, cuota: 0, alta: 750, inicio: hace(120), fin: enDiasIso(245), estado: 'activo', notas: '', createdAt: iso(120) },
      { id: S.uid('csk'), businessId: 'REST-001', plan: 'multi', modalidad: 'compra', devices: 15, precio: 1000, soporte: 200, cuota: 0, alta: 1000, inicio: hace(80), fin: enDiasIso(30), estado: 'activo', notas: 'Dos salas.', createdAt: iso(80) },
      { id: S.uid('csk'), businessId: 'TALL-001', plan: 'completo', modalidad: 'compra', devices: 8, precio: 830, soporte: 0, cuota: 0, alta: 830, inicio: hace(35), fin: null, estado: 'activo', notas: 'Dos dispositivos de más.', createdAt: iso(35) },
    ];

    const year = new Date().getFullYear();
    data.synkra.facturas = [
      { id: S.uid('fac'), numero: `F${year}-0001`, businessId: 'PELU-001', concepto: 'Licencia SynkraOS · plan Completo', importe: 750, fecha: hace(120), vencimiento: hace(105), estado: 'cobrada', cobradaEl: hace(112) },
      { id: S.uid('fac'), numero: `F${year}-0002`, businessId: 'REST-001', concepto: 'Licencia SynkraOS · plan Multi-local', importe: 1000, fecha: hace(80), vencimiento: hace(65), estado: 'cobrada', cobradaEl: hace(72) },
      { id: S.uid('fac'), numero: `F${year}-0003`, businessId: 'TALL-001', concepto: 'Licencia SynkraOS · plan Completo + 2 dispositivos', importe: 830, fecha: hace(35), vencimiento: hace(20), estado: 'cobrada', cobradaEl: hace(30) },
      // Vencida a propósito: así la demo enseña las alertas de impago.
      { id: S.uid('fac'), numero: `F${year}-0004`, businessId: 'REST-001', concepto: 'Mantenimiento anual SynkraOS', importe: 200, fecha: hace(20), vencimiento: hace(5), estado: 'emitida' },
      { id: S.uid('fac'), numero: `F${year}-0005`, businessId: 'TIEN-001', concepto: 'Licencia SynkraOS · plan Básico', importe: 500, fecha: hace(6), vencimiento: enDiasIso(9), estado: 'emitida' },
    ];

    data.synkra.referidos = [
      { id: S.uid('ref'), referidoPor: 'PELU-001', nombre: 'Barbería Central', contacto: 'Diego', recompensa: 100, estado: 'convertido', recompensaPagada: false, notas: 'María se lo comentó a un amigo.', fecha: hace(14) },
      { id: S.uid('ref'), referidoPor: 'REST-001', nombre: 'Cafetería Mónaco', contacto: '', recompensa: 100, estado: 'pendiente', recompensaPagada: false, notas: '', fecha: hace(3) },
    ];

    data.synkra.wiki = [
      {
        id: S.uid('wik'), titulo: 'Guion de la primera llamada', categoria: 'Ventas',
        contenido: 'Objetivo: conseguir una demo de 20 minutos en su local, no vender por teléfono.\n\n1. ¿Cómo lleváis hoy el control horario? (casi todos dicen papel o Excel)\n2. Recordar que el registro de jornada es obligatorio y que Inspección lo puede pedir.\n3. Ofrecer pasar 20 minutos a enseñarlo en su propia tablet.\n\nSi objetan el precio: comparar con lo que ya pagan en herramientas sueltas.',
        createdAt: iso(40), updatedAt: iso(10),
      },
    ];
    installSalesKit();

    logAction('seed', 'Datos de demostración generados');
    save();
    return data;
  }

  /* ------------------------------------------------------------- PÚBLICO -- */

  return {
    // Constantes
    MODULE_CATALOG, BUSINESS_TYPES, BUSINESS_PRESETS, DEFAULT_HOURS, SALES_KIT, DEFAULT_TARIFA,
    ALERGENOS, alergenosDe, TIEMPOS, TIEMPO_POR_DEFECTO, tiempoDe,
    abrirCuenta, cuentaMesa, cobrarCuenta,
    rentabilidad, TIPOS_RENTABILIDAD, unidadesVendidas,
    MAX_USERS_PER_BUSINESS, MAX_LOGIN_ATTEMPTS,

    // Los topes dependen de dónde se guarde: en IndexedDB son de verdad, y con
    // los 5 MB de localStorage hay que seguir siendo tacaño.
    get MAX_ATTACHMENT_MB() { return enAlmacenGrande ? MAX_ATTACHMENT_MB : MAX_ATTACHMENT_MB_PEQUEÑO; },
    get almacenGrande() { return enAlmacenGrande; },

    // Acceso al estado
    get data() { return data; },
    set data(value) { data = normalizeData(value); },
    get user() { return currentUser; },
    set user(value) { currentUser = value; },
    get business() { return currentBusiness; },
    set business(value) { abrirNegocio(value); },
    get grant() { return getGrant(); },
    set grant(value) { setGrant(value); },
    get planes() { return data.planes; },
    get tarifa() { return data.tarifa; },

    // Ciclo de vida
    cargar, save, guardarYa, seedDemoData, sembrarPropietario, sembradoCaduco, estrenarCuentaSembrada,
    pedirTurno, tieneTurno, alPerderTurno, soltarTurno, normalizeData, normalizeBusiness, ensureBusinessData,
    vaciarPendiente, medirCapacidad, borrarTodo,
    installSalesKit,

    // Sesión y seguridad
    saveSession, restoreSession, clearSession,
    hashPassword, verifyPassword,
    loginBlockedMinutes, recordLoginAttempt, fallosDelAparato, MAX_LOGIN_ATTEMPTS,

    // Consultas
    bucket, staff, hasModule, isSynkraAdmin, isBusinessAdmin, esPropietario, cuentaPropietaria, nextBusinessCode,
    getGrant, setGrant, quote,

    // Espacio ocupado
    espacio,

    // Asistencia (una hoja por día; ver el bloque ASISTENCIA)
    marcarAsistencia, hojaAsistencia, asistenciaDelDia, asistenciaDeAlumno,
    asistenciaResumen, absorberAsistencia, ASISTENCIA_CERO,
    moverStock, ajustarStock, recalcularStock, estrenarLibroDeStock, MOTIVOS_MOVIMIENTO,
    cuentaEnCaja,

    // Sincronización
    track, touch, pendingChanges, markSynced,
    get synkra() { return data.synkra; },

    // Auditoría y preferencias
    logAction, auditoriaIntacta, getPrefs, setPref,
    semilla: semillaAuditoria,
  };
})();
