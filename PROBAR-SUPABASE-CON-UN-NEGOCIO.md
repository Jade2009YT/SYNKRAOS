# Probar Supabase de verdad: un negocio, un jefe y un empleado

Lo primero, porque es lo que más confunde:

> **En Supabase solo se da de alta el NEGOCIO. Las cuentas de las personas no.**

Supabase no sabe quién es el jefe ni quién el camarero. Solo guarda los cambios
que las tablets se pasan entre ellas, y para eso le basta con saber que existe
un negocio llamado `REST-001` y cuál es su clave.

**El jefe y el empleado se crean dentro de la aplicación**, como se harán en un
cliente de verdad. Y desde que se arregló la sincronización de cuentas, esas
altas viajan solas al resto de aparatos.

---

## 1. El negocio, en la aplicación

Entra como Synkra Admin (Álvaro) → **Negocios** → **Crear negocio**.

Pon el nombre, el sector y el correo del jefe. Al guardar pasan dos cosas:

- se genera el **código** del negocio (`REST-001`, `COLE-001`… según el sector);
- se crea **la cuenta del jefe** con ese correo, marcada para que estrene
  contraseña la primera vez que entre.

**Apunta el código.** Es el dato que tiene que coincidir con Supabase, y
equivocarse ahí es el error número uno: la sincronización no da error, sencilla-
mente no llega nada y no hay forma de saber por qué.

## 2. El mismo negocio, en Supabase

SQL Editor → Run, con **el código exacto** del paso anterior:

```sql
select alta_negocio('REST-001', 'Restaurante El Puerto', 'una-clave-larga-y-al-azar');
```

Esa clave no es la contraseña de nadie: es la del **local**. La misma para
todas las tablets de ese negocio, y distinta para cada cliente.

## 3. Comprobar antes de seguir

```bash
node comprobar-supabase.mjs https://TU-REF.supabase.co LA-ANON la-clave-larga-y-al-azar REST-001
```

Si algo falta, te dice qué. **No sigas hasta que salga todo en verde**: los
pasos siguientes fallarían sin decirte que la causa está aquí.

## 4. Conectar la primera tablet

En la aplicación, entrando como el jefe: **Ajustes → Servidor de
sincronización**.

| Campo | Qué poner |
|---|---|
| ¿Dónde está el servidor? | ☁️ En Supabase |
| Dirección | `https://TU-REF.supabase.co` |
| Clave pública | la `anon public` de Project Settings → API |
| Clave del negocio | la del paso 2 |

Al guardar se comprueba contra el servidor. Si la clave está mal, lo dice ahí
mismo y no dos días después.

## 5. El empleado

Con el jefe dentro: **Equipo → Añadir persona**. Nombre, correo, puesto y rol
**empleado**. No se le pone contraseña: la estrena él la primera vez que entra.

## 6. La prueba de verdad: el segundo aparato

Esto es lo que de verdad querías comprobar.

1. Abre la aplicación en **otro navegador** (o en otro ordenador, o en modo
   incógnito — que no comparta datos con el primero).
2. Configura **el mismo servidor** del paso 4.
3. Espera un minuto, o pulsa **Sincronizar ahora**.

Y ahora:

- **El empleado que creaste en la primera tablet aparece en la segunda.** Si no
  aparece, la sincronización no está funcionando: vuelve al paso 3.
- **Entra como el empleado** en la segunda: pone su contraseña, y esa
  contraseña le vale también en la primera.
- **Cobra una venta** en una y mírala aparecer en la otra.
- **Da de baja al empleado** en una: en la otra deja de poder entrar.

Si esas cuatro salen, Supabase está funcionando de verdad, no solo respondiendo.

---

## Lo que NO va a pasar, para que no lo busques

- **En Supabase no verás usuarios ni contraseñas** en ninguna tabla propia. Las
  cuentas viajan dentro de los cambios cifrados como cualquier otro dato, y lo
  que se guarda de una contraseña no es la contraseña: es su hash.
- **No hay pantalla de «usuarios» en el panel de Supabase.** La gestión de
  personal está en la aplicación, en Equipo. Supabase es un almacén, no un
  sistema de cuentas.
- **La clave del negocio y la contraseña del jefe son cosas distintas.** La
  primera la escribes tú una vez por local; la segunda se la crea él.
