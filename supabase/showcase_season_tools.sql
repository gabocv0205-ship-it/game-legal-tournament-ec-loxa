-- Instala herramientas exclusivas de CHAMPIONS LOXA 2026.
-- No genera resultados al ejecutar este archivo: se aplican desde el boton
-- Completar demo del superadministrador, en una sola transaccion.
begin;
set local lock_timeout = '5s';

alter table public.match_events add column if not exists player_role text;
do $$
declare previous_rule text;
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.match_events'::regclass and conname = 'match_events_player_role_check') then
    alter table public.match_events add constraint match_events_player_role_check
      check (player_role is null or (event_type = 'participacion' and player_role in ('goalkeeper', 'outfield')));
  end if;
  select pg_get_expr(conbin, conrelid) into previous_rule from pg_constraint
  where conrelid = 'public.tournaments'::regclass and conname = 'tournaments_status_check' and contype = 'c';
  if previous_rule is not null then
    alter table public.tournaments drop constraint tournaments_status_check;
    execute format('alter table public.tournaments add constraint tournaments_status_check check ((%s) or status::text = %L)', previous_rule, 'finished');
  end if;
end $$;

create or replace function public.showcase_season_snapshot()
returns jsonb language sql security invoker set search_path = public as $$
  select jsonb_build_object(
    'tournament', to_jsonb(t),
    'teams', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.teams x where x.tournament_id = t.id), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.players x where x.tournament_id = t.id), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.matches x where x.tournament_id = t.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.match_events x join public.matches m on m.id = x.match_id where m.tournament_id = t.id), '[]'::jsonb)
  ) from public.tournaments t
  where t.id = 'a113a386-c04d-4670-a5fd-102746d5dc8e'::uuid and lower(btrim(t.name)) = 'champions loxa 2026'
    and t.status not in ('deleted', 'archived');
$$;
revoke all on function public.showcase_season_snapshot() from public, anon, authenticated;
grant execute on function public.showcase_season_snapshot() to service_role;

create or replace function public.apply_showcase_season(p_expected jsonb, p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  target constant uuid := 'a113a386-c04d-4670-a5fd-102746d5dc8e';
  item jsonb;
  match_row public.matches;
  already_finished boolean;
begin
  perform pg_advisory_xact_lock(hashtext('gamelegal:complete-showcase'));
  perform 1 from public.tournaments where id = target for update;
  if public.showcase_season_snapshot() is distinct from p_expected or p_expected is null then
    raise exception 'La demo cambio durante la simulacion. Recarga y vuelve a intentar.' using errcode = '40001';
  end if;
  if jsonb_array_length(p_plan->'matches') not between 1 and 256
    or jsonb_array_length(p_plan->'events') > 12000
    or jsonb_array_length(p_plan->'players') > 64 then
    raise exception 'El plan de demostracion supera los limites permitidos';
  end if;
  for item in select value from jsonb_array_elements(p_plan->'players') loop
    if (item->>'tournament_id')::uuid <> target or item->>'cedula' not like 'DEMO-GK-%'
      or not exists (select 1 from public.teams where id = (item->>'team_id')::uuid and tournament_id = target) then
      raise exception 'Jugador ajeno a la demostracion';
    end if;
    insert into public.players(id, tournament_id, team_id, full_name, cedula, jersey_number)
    values ((item->>'id')::uuid, target, (item->>'team_id')::uuid, item->>'full_name', item->>'cedula', (item->>'jersey_number')::int);
  end loop;
  for item in select value from jsonb_array_elements(p_plan->'managers') loop
    update public.teams set manager_name = item->>'manager_name'
    where id = (item->>'id')::uuid and tournament_id = target and nullif(btrim(manager_name), '') is null;
  end loop;
  for item in select value from jsonb_array_elements(p_plan->'matches') loop
    if (item->>'tournament_id')::uuid <> target
      or (item->>'home_team_id') = (item->>'away_team_id')
      or (select count(*) from public.teams where tournament_id = target and id in ((item->>'home_team_id')::uuid, (item->>'away_team_id')::uuid)) <> 2 then
      raise exception 'Cruce ajeno a la demostracion';
    end if;
    select * into match_row from public.matches where id = (item->>'id')::uuid;
    if found and match_row.tournament_id <> target then raise exception 'El partido pertenece a otro torneo'; end if;
    already_finished := found and match_row.status = 'finished';
    if already_finished then
      if match_row.home_team_id <> (item->>'home_team_id')::uuid or match_row.away_team_id <> (item->>'away_team_id')::uuid
        or match_row.home_goals <> (item->>'home_goals')::int or match_row.away_goals <> (item->>'away_goals')::int then
        raise exception 'No se pueden sobrescribir resultados cerrados';
      end if;
    else
      insert into public.matches(id, tournament_id, home_team_id, away_team_id, matchday, stage, match_date, court, home_goals, away_goals, notes)
      values ((item->>'id')::uuid, target, (item->>'home_team_id')::uuid, (item->>'away_team_id')::uuid,
        (item->>'matchday')::int, item->>'stage', (item->>'match_date')::timestamptz, item->>'court',
        (item->>'home_goals')::int, (item->>'away_goals')::int, item->>'notes')
      on conflict (id) do update set matchday = excluded.matchday, match_date = excluded.match_date, court = excluded.court,
        home_goals = excluded.home_goals, away_goals = excluded.away_goals, notes = excluded.notes;
      update public.matches set status = 'finished', resolved_by_penalties = coalesce((item->>'resolved_by_penalties')::boolean, false),
        home_penalties = (item->>'home_penalties')::int, away_penalties = (item->>'away_penalties')::int
      where id = (item->>'id')::uuid and tournament_id = target;
    end if;
  end loop;
  for item in select value from jsonb_array_elements(p_plan->'events') loop
    if not exists (
      select 1 from public.matches m join public.players p on p.id = (item->>'player_id')::uuid
      where m.id = (item->>'match_id')::uuid and m.tournament_id = target and p.tournament_id = target
        and p.team_id = (item->>'team_id')::uuid and p.team_id in (m.home_team_id, m.away_team_id)
    ) then raise exception 'El evento no corresponde a un jugador de este partido'; end if;
    insert into public.match_events(match_id, player_id, team_id, event_type, minute, player_role)
    values ((item->>'match_id')::uuid, (item->>'player_id')::uuid, (item->>'team_id')::uuid,
      item->>'event_type', null, item->>'player_role');
  end loop;
  for item in select value from jsonb_array_elements(p_plan->'roleUpdates') loop
    update public.match_events e set player_role = item->>'player_role'
    from public.matches m where e.id::text = item->>'id' and e.match_id = m.id and m.tournament_id = target
      and e.event_type = 'participacion' and e.player_role is null;
  end loop;
  if exists (select 1 from public.players where tournament_id = target group by lower(btrim(cedula)) having count(*) > 1)
    or exists (select 1 from public.matches where tournament_id = target group by stage, home_team_id, away_team_id having count(*) > 1)
    or exists (select 1 from public.matches where tournament_id = target and status <> 'finished') then
    raise exception 'La verificacion final detecto duplicados o partidos pendientes';
  end if;
  -- Completa solo cargos faltantes; nunca inventa pagos ni modifica descuentos.
  if to_regclass('public.financial_ledger') is not null then
    insert into public.financial_ledger(tournament_id, team_id, entry_type, category, amount, reference_type, reference_id, description)
    select target, m.home_team_id, 'charge', 'arbitraje', t.referee_fee, 'matches', m.id::text, 'Arbitraje demo'
    from public.matches m join public.tournaments t on t.id = m.tournament_id
    where m.tournament_id = target and m.status = 'finished' and coalesce(t.referee_fee, 0) > 0
    on conflict do nothing;
    insert into public.financial_ledger(tournament_id, team_id, entry_type, category, amount, reference_type, reference_id, description)
    select target, m.away_team_id, 'charge', 'arbitraje', t.referee_fee, 'matches', m.id::text, 'Arbitraje demo'
    from public.matches m join public.tournaments t on t.id = m.tournament_id
    where m.tournament_id = target and m.status = 'finished' and coalesce(t.referee_fee, 0) > 0
    on conflict do nothing;
    insert into public.financial_ledger(tournament_id, team_id, entry_type, category, amount, reference_type, reference_id, description)
    select target, e.team_id, 'charge', e.event_type, case when e.event_type = 'roja' then t.red_card_fee else t.yellow_card_fee end,
      'match_events', e.id::text, 'Tarjeta demo'
    from public.match_events e join public.matches m on m.id = e.match_id join public.tournaments t on t.id = m.tournament_id
    where m.tournament_id = target and e.event_type in ('amarilla', 'roja')
      and (case when e.event_type = 'roja' then t.red_card_fee else t.yellow_card_fee end) > 0
    on conflict do nothing;
  end if;
  update public.tournaments set status = 'finished' where id = target;
  return p_plan->'summary';
end;
$$;
revoke all on function public.apply_showcase_season(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.apply_showcase_season(jsonb, jsonb) to service_role;
commit;
