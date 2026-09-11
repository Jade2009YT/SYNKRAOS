# Sincronizar con Supabase

Para que las tablets y el ordenador se pongan de acuerdo **sin montar nada en
el local**. Sirve desde el primer día y desde cualquier sitio: la tablet en el
negocio y el ordenador en casa se ven igual.

El día que el NAS esté montado, **pasarse a él es cambiar un ajuste**. La app
habla exactamente igual con los dos, y lo que esté sin subir se sube al nuevo.
Eso no es una promesa: lo comprueba `pruebas/destinos.mjs` en cada push.

---

## Montarlo (una vez)

### 1. Crear el proyecto

En [supabase.com](https://supabase.com), proyecto nuevo. **Elige región
europea** (Frankfurt): los datos de un colegio español —notas médicas,
teléfonos de familias— no deberían salir de la UE.

> El plan gratuito **se apaga solo** si el proyecto pasa unos días sin
> actividad. Para un cliente de verdad hace falta el de pago. Míralo antes de
> prometer nada.

### 2. Crear las tablas

SQL Editor → pegar entero `esquema.sql` → **Run**.

Deja las tablas cerradas por fuera: ni la clave pública ni una sesión de
usuario llegan a ellas. Solo la función de sincronizar.

### 3. Subir la función

Hay dos caminos. **El primero no necesita instalar nada.**

#### Camino A · Desde la web de Supabase (más fácil)

1. En el panel, **Edge Functions** → **Deploy a new function** → crearla desde
   el editor.
2. Ponle de nombre exactamente **`sincronizar`**. El nombre importa: es lo que
   la app busca.
3. Borra el ejemplo que trae y pega entero el contenido de
   `supabase/functions/sincronizar/index.ts`.
4. Busca la opción de **verificar JWT** y **desactívala**. Si no la ves al
   crearla, está después en los ajustes de la función.
5. Deploy.

#### Camino B · Desde tu ordenador

Desde la carpeta del proyecto (donde está `package.json`):

```bash
npx supabase login
npx supabase link --project-ref TU-REF
npx supabase functions deploy sincronizar
```

`TU-REF` sale en Project Settings → General, como *Reference ID*.

No hace falta añadir `--no-verify-jwt`: ya está puesto en `supabase/config.toml`.

#### Por qué se desactiva la verificación de JWT

Porque **aquí no autoriza Supabase: autoriza la clave del negocio**, que la
función comprueba por su cuenta. Es el mismo modelo que el servidor del NAS, y
es justo lo que permite que la app hable igual con los dos y que mudarse sea
cambiar un ajuste.

#### Las claves de la función

No hay que configurar ninguna. Supabase le pasa sola `SUPABASE_URL` y
`SUPABASE_SERVICE_ROLE_KEY`, que es lo que usa para entrar a las tablas.

### 4. Dar de alta cada negocio

Una vez por cliente. La clave que se le pone es la que luego va en sus
aparatos — que sea larga y al azar, no el nombre del bar:

```sql
select alta_negocio('REST-001', 'Restaurante El Puerto', 'aqui-una-clave-larga-y-al-azar');
```

### 5. Configurar los aparatos

En cada tablet y en el ordenador: **Ajustes → Servidor de sincronización**.

| Campo | Qué poner |
|---|---|
| ¿Dónde está el servidor? | ☁️ En Supabase |
| Dirección | `https://TU-REF.supabase.co` |
| Clave pública | La `anon public` de Project Settings → API |
| Clave del negocio | La del paso 4 |

Al guardar se comprueba de verdad contra el servidor. Si algo está mal, se
dice en ese momento y no dos días después.

---

## Comprobar que ha quedado bien

Cuando termines los cinco pasos, no te fíes: pregúntaselo. Desde la carpeta
del proyecto, en tu ordenador:

```bash
node comprobar-supabase.mjs https://TU-REF.supabase.co LA-ANON LA-CLAVE-DEL-NEGOCIO REST-001
```

Hace de tablet: llama a la función igual que lo haría la aplicación, sube un
dato de prueba, comprueba que otro aparato lo ve y lo borra al terminar. No
deja basura.

Si todo está bien, lo dice y ya puedes configurar las tablets. Si algo falla,
te dice **cuál de los cinco pasos** te falta y qué tocar:

| Lo que sale | Lo que falta |
|---|---|
| «La función `sincronizar` no está desplegada» | El paso 3, o le pusiste otro nombre |
| «La función exige un JWT de Supabase» | Desactivar *Verify JWT* en la función |
| «Faltan las tablas» | El paso 2: pegar `esquema.sql` |
| «La clave del negocio no vale» | El paso 4: `alta_negocio(...)` |
| «No se llega al proyecto» | La dirección está mal escrita |

Cuando cambies algo, vuelve a ejecutarlo. Tarda dos segundos.

---

## Las dos claves, que no son lo mismo

**La pública** (`anon`) va dentro de la app, así que la tiene cualquiera que
abra el archivo. **No abre nada**: solo sirve para que Supabase sepa a qué
proyecto va la petición. Por eso las tablas están cerradas con RLS.

**La del negocio** es la que autoriza. Cada local la suya. Con la de uno no se
ven los datos de otro, y se guarda cifrada: si alguien llegara a leer la tabla
de negocios, no se lleva las llaves de todos los locales.

---

## Mudarse al NAS

Cuando el NAS esté montado:

1. Arrancarlo con su clave (ver `servidor/LEEME.md`).
2. En cada aparato, Ajustes → Servidor → **🏠 En este local**, con su
   dirección y su clave.

Ya está. Lo que estuviera sin subir se sube al NAS, porque la cola de cambios
es de la app y no del destino.

**Antes de apagar Supabase**, deja los dos funcionando unos días y comprueba
que en el NAS está todo. Migrar y cortar el mismo día no deja margen si algo
sale mal.

---

## Copias de seguridad

Supabase hace las suyas, pero **no dependas solo de eso**: si un día decides
no pagar el proyecto, esas copias se van con él.

La app trae la suya, que no depende de nadie: **Ajustes → Exportar copia**,
que descarga un archivo con todo. Es la que de verdad te pertenece. Pero es
manual, y una copia que hay que acordarse de hacer acaba teniendo meses.

**Para que se hagan solas contra tu NAS:**
[servidor/COPIA-DESDE-SUPABASE.md](../servidor/COPIA-DESDE-SUPABASE.md).

Ojo con esto, porque es lo que más se confunde: `servidor/synkra-server.mjs`
manda sus copias solo, pero **solo si hay un mini-PC en el local del cliente**.
Sincronizando contra Supabase no lo hay, así que no hay nadie que mande nada
y el NAS se queda vacío sin avisar. Esa es la pieza que pone `recolector.mjs`.

---

## Lo que esto NO arregla

Sigue en pie el reparto de conflictos: **si dos personas tocan la misma ficha a
la vez sin cobertura, uno de los dos cambios se pierde** sin avisar. El stock y
la asistencia ya están resueltos; el resto no.

Cambiar de NAS a Supabase no cambia eso, porque el fallo está en cómo se
mezclan los cambios, no en dónde se guardan. Está explicado con plan en
`ARQUITECTURA-REGISTRO.md`.
