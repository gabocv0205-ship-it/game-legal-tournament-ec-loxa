-- Ejecutar completo en Supabase SQL Editor con el rol postgres.
-- Solo amplia los estados admitidos. No actualiza ni elimina registros.
-- Conserva la expresion anterior, sus estados y su estado de validacion.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

lock table public.tournaments in access exclusive mode;

do $migration$
declare
  previous_rule text;
  was_validated boolean;
begin
  select pg_get_expr(c.conbin, c.conrelid), c.convalidated
  into previous_rule, was_validated
  from pg_constraint c
  where c.conrelid = 'public.tournaments'::regclass
    and c.conname = 'tournaments_status_check'
    and c.contype = 'c'
    and c.conkey = array[
      (select a.attnum from pg_attribute a
       where a.attrelid = c.conrelid and a.attname = 'status' and not a.attisdropped)
    ]::smallint[];

  if previous_rule is null then
    raise exception 'No se encontro una restriccion exclusiva de status. No se realizo ningun cambio.';
  end if;

  alter table public.tournaments drop constraint tournaments_status_check;
  execute format(
    'alter table public.tournaments add constraint tournaments_status_check check ((%s) or status::text in (%L, %L))%s',
    previous_rule, 'deleted', 'archived',
    case when was_validated then '' else ' not valid' end
  );
end;
$migration$;

commit;

select conname, pg_get_constraintdef(oid) as definition, convalidated
from pg_constraint
where conrelid = 'public.tournaments'::regclass
  and conname = 'tournaments_status_check';
