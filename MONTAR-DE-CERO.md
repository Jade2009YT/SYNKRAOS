# Montar todo de cero: Supabase + el NAS

La chuleta para el día que lo montes, en orden. El detalle largo de cada bloque
está en [supabase/LEEME.md](supabase/LEEME.md) y en
[servidor/COPIA-DESDE-SUPABASE.md](servidor/COPIA-DESDE-SUPABASE.md); esto es el
hilo para no perderte. Todo se hace en **tu Mac**, con la carpeta del proyecto
abierta.

---

## 0 · Antes de nada: apunta 3 secretos en papel

Si los pierdes, pierdes el acceso o las copias. No los dejes solo en el Mac.

- **Contraseña de la base de datos** de Supabase.
- **`RESPALDO_CLAVE`** — la mitad de Synkra que cifra las copias.
- **`claveCliente`** de cada negocio, si decides usarla — la otra mitad; sin
  ella tú solo no puedes abrir esas copias.

---

## 1 · Supabase (sincroniza las tablets)

1. Cuenta en **supabase.com** → **New project** → región **Frankfurt
   (eu-central)**. Apunta la contraseña de la BD.
   > El plan gratis **se apaga solo** tras unos días sin actividad. Para un
   > cliente de verdad, plan de pago.
2. **SQL Editor** → pega entero `supabase/esquema.sql` → **Run**.
3. **Edge Functions** → **Deploy a new function** → nómbrala **exactamente**
   `sincronizar` → borra el ejemplo y pega
   `supabase/functions/sincronizar/index.ts` → **desactiva “Verify JWT”** →
   **Deploy**.
4. **Project Settings → API**: copia la **Project URL**
   (`https://TU-REF.supabase.co`) y la clave **`anon public`**.

## 2 · Crea el negocio (primero en la app, luego en Supabase)

El **código** lo genera la app y tiene que coincidir en los dos sitios.

5. Arranca la app de producción en el Mac:
   ```bash
   node crear-propietario.mjs      # opcional; si no, la creas al primer acceso
   node build.mjs --produccion && rm -rf www && mv www-produccion www
   python3 -m http.server 8000     # abre http://localhost:8000
   ```
   Entra con `rodrigorodrigoalvaro723@gmail.com` (creas la contraseña en el
   momento) → **Negocios → Crear negocio**. Apunta el **código** (p. ej.
   `COLE-001`).
6. En Supabase, **SQL Editor**, con ese código exacto:
   ```sql
   select alta_negocio('COLE-001', 'Colegio Santa Isabel', 'una-clave-larga-al-azar');
   ```
7. **Compruébalo antes de seguir:**
   ```bash
   node comprobar-supabase.mjs https://TU-REF.supabase.co LA-ANON la-clave-larga-al-azar COLE-001
   ```
   No sigas hasta que salga todo en verde. Si falla, te dice qué paso te falta.

## 3 · Conecta cada tablet

8. En la app: **Ajustes → Servidor de sincronización → ☁️ En Supabase** →
   Dirección `https://TU-REF.supabase.co`, Clave pública = la `anon`, Clave del
   negocio = la del paso 6. Al guardar lo verifica en el momento.

## 4 · El DS115j (guarda el paracaídas)

El NAS **no ejecuta nada**: es una carpeta. (Es de gama J: sin Docker y sin el
Node moderno que el servidor necesita. No hace falta que lo tenga.)

9. En DSM: **Panel de control → Carpeta compartida → Crear** `synkra` (solo tu
   usuario).
10. En el Mac: **Finder → Ir → Conectar al servidor → `smb://IP-DEL-NAS/synkra`**
    → queda en `/Volumes/synkra`.
11. Marcador (una vez): `touch /Volumes/synkra/.synkra-nas`
12. Prepara la lista y prueba en seco:
    ```bash
    cd servidor && cp negocios.ejemplo.json negocios.json   # pon COLE-001 con su clave
    SUPABASE_URL=https://TU-REF.supabase.co SUPABASE_ANON=LA-ANON \
    RESPALDO_DIR=/Volumes/synkra RESPALDO_CLAVE="tu-clave-de-synkra" \
    node recolector.mjs --prueba
    ```
13. Cuando `--prueba` salga bien, quítalo para copiar de verdad, y programa el
    cron (paso 4 de `servidor/COPIA-DESDE-SUPABASE.md`).

---

## Las tres trampas que más cuestan

- El **código del negocio** debe ser idéntico en la app y en `alta_negocio`. Es
  el error número uno: no da error, simplemente no llega nada y no hay forma de
  saber por qué.
- La función tiene que llamarse **`sincronizar`** y con **Verify JWT
  desactivado**.
- Guarda **`RESPALDO_CLAVE`** (y `claveCliente` si la usas): son las que abren
  las copias. Sin ellas, el NAS está lleno de archivos ilegibles.

## Lo que queda aparte

- **Actions está caído** desde agosto: para generar el APK/MSI firmado de las
  tablets hay que resolver la facturación de GitHub primero. Ver
  [INSTALAR-APP.md](INSTALAR-APP.md) y [FIRMAR-APP.md](FIRMAR-APP.md).
