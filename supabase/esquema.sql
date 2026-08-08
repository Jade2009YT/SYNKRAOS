-- ===========================================================================
-- SynkraOS · esquema de sincronización en Supabase
--
-- Esto es lo mismo que hace `servidor/synkra-server.mjs` en el NAS del local,
-- pero guardado en Postgres. El contrato con la app es IDÉNTICO, y eso es
-- deliberado: el día que el NAS esté montado, pasar de aquí a allí es cambiar
-- una dirección en Ajustes. No hay que migrar la app ni volver a escribir
-- nada.
--
-- Cómo ponerlo:
--   Supabase → SQL Editor → pegar esto entero → Run.
-- ===========================================================================

-- Hace falta para cifrar y comprobar la clave. Va lo PRIMERO: las funciones
-- de abajo la usan, y crearla después las dejaría apuntando a algo que aún no
-- existe.
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- NEGOCIOS
-- Cada negocio tiene su clave, que es lo único que autoriza a sincronizar.
-- Es el mismo modelo que la CLAVE_LOCAL del NAS: sin ella no se entra, y con
-- la de un negocio no se ven los datos de otro.
--
-- La clave se guarda cifrada, no en claro. Si alguien llegara a leer esta
-- tabla, no se lleva las llaves de todos los locales.
create table if not exists negocios (
  id            text primary key,
  nombre        text not null default '',
  clave_hash    text not null,
  activo        boolean not null default true,
  creado_en     timestamptz not null default now(),
  ultimo_acceso timestamptz
);

-- ------------------------------------------------------------------ CAMBIOS
-- El registro de cambios, uno por cada ficha tocada.
--
-- `seq` es lo que permite a cada aparato pedir «dame lo que hay a partir del
-- número tal» en vez de descargarlo todo cada vez. Va por negocio, no global:
-- un negocio con mucho movimiento no puede hacer avanzar el contador de otro.
create table if not exists cambios (
  negocio_id  text not null references negocios(id) on delete cascade,
  seq         bigint not null,
  coleccion   text not null,
  registro_id text not null,
  op          text not null check (op in ('upsert', 'delete')),
  -- Los borrados no guardan datos: solo la lápida que impide que otra tablet
  -- los resucite al sincronizar.
  datos       jsonb,
  at          timestamptz,
  por         text,
  aparato     text not null,
  primary key (negocio_id, coleccion, registro_id)
);

-- La consulta que se hace en cada sincronización, cada 45 segundos y por cada
-- aparato: «lo de este negocio con seq mayor que X». Sin este índice, con el
-- tiempo pasa a leerse la tabla entera cada vez.
create index if not exists cambios_por_seq on cambios (negocio_id, seq);

-- ------------------------------------------------------------- CONTADOR
-- El siguiente número de cada negocio. En tabla aparte y no como max(seq)
-- para que dos aparatos sincronizando a la vez no se asignen el mismo.
create table if not exists contadores (
  negocio_id text primary key references negocios(id) on delete cascade,
  seq        bigint not null default 0
);

-- ------------------------------------------------------- CERRADO POR FUERA
-- Nadie llega a estas tablas desde fuera. Ni con la clave pública, ni con
-- sesión de usuario: SOLO la función de sincronización, que usa la clave de
-- servicio y comprueba antes la clave del negocio.
--
-- Sin esto, la clave pública de Supabase —que va dentro de la app y por tanto
-- la tiene cualquiera que abra el archivo— serviría para pedir «dame todos
-- los cambios de todos los negocios»: los teléfonos de las familias, las
-- notas médicas y las nóminas de todos los clientes de golpe.
alter table negocios   enable row level security;
alter table cambios    enable row level security;
alter table contadores enable row level security;

-- Sin ninguna política, RLS deniega todo por defecto. Es justo lo que se
-- quiere: la clave de servicio se salta RLS y es la única puerta.

-- ------------------------------------------------------- DAR DE ALTA UN LOCAL
-- Se ejecuta una vez por cliente. La clave se genera aparte (que sea larga y
-- al azar) y se le pone en Ajustes → Sincronización de sus aparatos.
--
--   select alta_negocio('REST-001', 'Restaurante El Puerto', 'la-clave-larga');
--
create or replace function alta_negocio(p_id text, p_nombre text, p_clave text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  insert into negocios (id, nombre, clave_hash)
  values (p_id, p_nombre, extensions.crypt(p_clave, extensions.gen_salt('bf', 10)))
  on conflict (id) do update
    set nombre = excluded.nombre,
        clave_hash = excluded.clave_hash;

  insert into contadores (negocio_id, seq)
  values (p_id, 0)
  on conflict (negocio_id) do nothing;
end;
$$;

-- ------------------------------------------------- COMPROBAR UNA CLAVE
-- La usa la función de sincronización. Va aquí y no en la función para que la
-- comparación la haga Postgres con el mismo algoritmo con que se cifró.
create or replace function comprobar_clave(p_clave text, p_hash text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select extensions.crypt(p_clave, p_hash) = p_hash;
$$;

-- Ni la clave pública ni una sesión de usuario pueden llamar a estas dos:
-- solo la clave de servicio, que es la que usa la función.
revoke execute on function alta_negocio(text, text, text) from anon, authenticated;
revoke execute on function comprobar_clave(text, text) from anon, authenticated;
