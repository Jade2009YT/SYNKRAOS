# Seguridad de SynkraOS

Este documento dice, sin adornos, **qué está protegido, qué no, y por qué**.
Está escrito para que sepas exactamente dónde estás parado antes de vender la
app a un cliente.

## La frontera que hay que entender

SynkraOS, hoy, es una aplicación que corre **entera en la tablet**: los datos y
la lógica están en el aparato. Eso tiene una consecuencia que ningún código
puede cambiar:

> **Quien controla una tablet desbloqueada controla los datos que hay en ella.**

Si un empleado abre las herramientas de desarrollo del navegador y se pone a
editar el almacenamiento, puede cambiar su rol, marcar un recibo como cobrado o
tocar una nota. Ninguna comprobación escrita en JavaScript lo impide, porque el
mismo que edita los datos puede borrar la comprobación. Prometer lo contrario
sería mentir.

**La defensa real contra eso es que la autoridad esté en un servidor**, no en la
tablet: que el rol, el dinero y los permisos los decida un servidor que la
tablet no puede editar. Eso es lo que toca construir cuando montes el servidor
(lo que ya tienes previsto). Este documento marca esa línea para que no se te
olvide dónde está.

Mientras tanto, se ha blindado todo lo que **sí** se puede blindar de verdad, y
se ha subido el listón para lo demás.

---

## Lo que SÍ está protegido de verdad

### 1. Robo de la tablet → bloqueo por huella o cara

Esto **no lo puede saltar** quien tenga el aparato, porque no lo hace el código
de la app: lo hace el chip seguro del propio aparato (el mismo que guarda tu
huella o tu cara). Al navegador y al disco no llega.

- Cada empleado registra su huella o su cara. Caben varias, una por persona,
  como los varios Face ID de un iPhone.
- Al abrir la app, o tras unos minutos sin tocarla, pide desbloqueo.
- La app **verifica la firma** de la respuesta con la llave pública guardada al
  registrar, comprueba que el reto es el que se acaba de generar y que el chip
  confirmó a la persona. Un «di que sí» falso no cuela.
- Si el aparato no tiene lector, cae a un PIN de 4-8 cifras (se guarda solo su
  SHA-256 con la semilla del aparato), avisando de que es menos seguro.

Configúralo en **Ajustes → Bloqueo del aparato**.

### 2. Tablet perdida o robada → localización

- La tablet apunta dónde está al desbloquearse y cuando la dirección lo pide.
- «Marcar como perdida»: la tablet, en cuanto se encienda con wifi, deja su
  posición cada minuto, y se ve desde otra tablet con un enlace al mapa.
- Sirve para **recuperar** el aparato. De que no lean los datos se encarga el
  bloqueo por huella. Las dos cosas juntas: quien la roba no puede leer los
  datos ni quitar el rastreo sin desbloquearla.

### 3. Tocar el dinero → registro a prueba de manipulación

- El registro de acciones va **encadenado con hash**, como la contabilidad de
  un banco: cada línea lleva el hash de la anterior.
- Cobrar, emitir o borrar un recibo deja quién, a quién y cuánto.
- Editar o borrar una línea para tapar algo **rompe la cadena y se detecta**.
  La dirección lo ve en **Ajustes → Registro de actividad**: «intacto» o
  «manipulado».
- Límite honesto: esto no impide editar el disco; hace que no se pueda hacer
  **sin dejar rastro**. La detección es la defensa.

### 4. Falsificar la sesión del jefe → sesión firmada

- La sesión va firmada con una semilla propia del aparato que no viaja dentro
  de la sesión. Una sesión inventada, con firma falsa o copiada de otra tablet,
  se rechaza.

### 5. Entrar por el servidor de sincronización → clave obligatoria

- El servidor del local no sincroniza sin la clave (`CLAVE_LOCAL`). Sin ella
  responde 503; con clave equivocada, 401; y bloquea la IP tras 10 fallos.
- **Un negocio por servidor**: con la clave, cualquier tablet de ESE local ve
  ese negocio. No mezcles negocios en un mismo servidor.

### 6. Copias de seguridad → cifradas con dos llaves

- El NAS recibe las copias cifradas con AES-256-GCM y **no puede abrirlas**:
  le falta la mitad de la llave, que solo tiene el local del cliente. Para
  restaurar hacen falta las dos.
- El NAS guarda el histórico completo de copias fechadas: si alguien borra
  datos, la copia de antes sigue ahí.

### 7. Fuerza bruta a las contraseñas → cortada

- Cinco intentos fallidos y la cuenta se bloquea diez minutos. El contador se
  guarda, así que recargar la página no lo reinicia.
- Las contraseñas se guardan con PBKDF2-SHA256 (120.000 vueltas), nunca en
  claro.

### 8. Licencias → firmadas, imposibles de falsificar

- Cada licencia va firmada con ECDSA P-256. La app lleva la llave pública, que
  no sirve para firmar. Una licencia inventada o modificada se rechaza.
- (Se activa cuando generas tu clave de Synkra en el panel de administración.)

### 9. Que Synkra pueda mirar en casa del cliente → hace falta que él diga que sí

Esta es la única de la lista que **no protege al cliente de un extraño, sino
de nosotros**. Y por eso importa: el colegio maneja datos de menores y la
clínica de pacientes, y antes o después alguien preguntará qué vemos desde
aquí.

La respuesta tiene que ser corta y comprobable:

- Desde el panel se puede **pedir** un parte de estado, una sincronización o
  una recarga. Pedir, no hacer.
- En la tablet sale un cartel que dice **exactamente** qué se va a hacer y qué
  no se envía. Hasta que alguien de allí no toca «Permitir», no pasa nada.
- Rechazar es tan fácil como aceptar, y el rechazo se ve en el panel. Un
  permiso que cuesta rechazar no es un permiso.
- Un «sí» vale **para esa petición y para ninguna más**. La siguiente vuelve a
  preguntar.
- El parte lleva números y fechas: versión, espacio, cuántos cambios sin
  enviar, cuántos registros. **Ni un nombre, ni un correo, ni un importe.**
  `Diagnostico.limpiar()` recorta lo que huela a dato personal antes incluso
  de guardarlo, y `pruebas/soporte.mjs` lo comprueba contra los clientes de
  verdad del negocio de ejemplo.
- Los fallos que se apuntan solos siguen la misma regla, y se pueden apagar
  desde Ajustes.

**Lo que NO pide permiso, a propósito:** bloquear, cerrar sesión y borrar una
tablet perdida. Van contra alguien que tiene el aparato en la mano y que no te
va a dar permiso. Esa diferencia está escrita en `Geo.PIDEN_PERMISO` y la
defiende una comprobación de la batería, para que nadie la borre por
descuido un martes.

### 10. Los datos de Synkra no acaban en el servidor de un cliente

El CRM, las facturas, los contratos y la wiki son de la empresa, y ahí dentro
está lo de **todos** los clientes a la vez: quién es lead de quién, a qué
precio se le vendió a cada uno, qué factura está sin cobrar.

El servidor de sincronización, en cambio, es el del **local del cliente**: el
NAS del colegio, el mini-PC del restaurante. Subir ahí los datos de Synkra
se los regalaría a cualquiera con la clave de ese local.

Por eso van por un **destino propio**, configurado aparte en
Ajustes → *Tus datos de Synkra*. Y el formulario **rechaza** la dirección si
coincide con la del negocio abierto: es el error fácil de cometer con prisa y
el que peor consecuencia tiene. `pruebas/synkrasync.mjs` pregunta al servidor
del cliente por todo lo que tiene y comprueba que no hay ni un registro de
Synkra dentro.

Mientras no configures ese servidor, esos datos **no salen del aparato** —y
la pantalla lo dice con esas palabras, en vez de dar a entender que están a
salvo.

---

## Lo que NO está protegido (y su plan)

| Riesgo | Estado hoy | La solución de verdad |
|---|---|---|
| Un empleado se hace admin editando el disco | Se detecta si toca el registro, pero no se impide | El rol lo decide el servidor, no la tablet |
| Un empleado marca dinero editando el disco | Deja hueco en la cadena (detectable), pero no se impide | El cobro lo confirma y lo guarda el servidor |
| Datos leídos en una tablet **desbloqueada** y sin bloqueo puesto | Sin protección | Poner el bloqueo por huella (punto 1) |

**El patrón es siempre el mismo:** lo que vive solo en la tablet, la tablet lo
puede cambiar. La pieza que falta es el servidor con autoridad, y es lo primero
que conviene montar cuando crezcas.

---

## Checklist antes de entregar una tablet a un cliente

- [ ] Instalar la versión de **producción** (`node build.mjs --produccion`), no
      la demo. La demo trae el colegio de ejemplo y 14 cuentas de prueba.
- [ ] Registrar la huella o la cara del dueño y de cada empleado
      (Ajustes → Bloqueo del aparato).
- [ ] Poner un PIN de reserva por si falla el lector.
- [ ] Nombrar la tablet (Ajustes → Dispositivos) para reconocerla si se pierde.
- [ ] Dar permiso de ubicación al abrir, para que la localización funcione.
- [ ] Arrancar el servidor del local **con `CLAVE_LOCAL`** y poner esa clave en
      cada tablet (Ajustes → Sincronización).
- [ ] Un solo negocio por servidor del local.
- [ ] Configurar el respaldo al NAS con las dos claves.
