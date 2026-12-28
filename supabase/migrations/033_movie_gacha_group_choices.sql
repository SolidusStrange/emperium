begin;

alter table public.movie_gacha_rounds add column selection_mode boolean not null default false;
alter table public.movie_gacha_rounds alter column selection_mode set default true;
alter table public.movie_gacha_rounds add column entry_movie_ids uuid[];

create or replace function public.start_movie_gacha(p_starts_at timestamptz, p_duration integer)
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  v_round_id uuid;
begin
  if not public.can_use_movie_gacha() then raise exception 'Solo los miembros activos pueden abrir un gacha'; end if;
  if p_starts_at is null or not isfinite(p_starts_at) or p_starts_at <= clock_timestamp()
    or p_duration is null or p_duration not between 15 and 720 then
    raise exception 'Indica una fecha futura y una duración de 15 a 720 minutos';
  end if;
  if (select count(*) from (select id from public.events
      where category = 'movie' and status = 'approved' and schedule_state = 'unscheduled' limit 2) pending) < 2 then
    raise exception 'Necesitas al menos dos películas pendientes para abrir el gacha';
  end if;
  update public.movie_gacha_rounds set status = 'failed'
  where status = 'open' and starts_at <= clock_timestamp();

  insert into public.movie_gacha_rounds(created_by, host_name, starts_at, ends_at, selection_mode)
  select id, display_name, p_starts_at, p_starts_at + make_interval(mins => p_duration), true
  from public.profiles where id = auth.uid()
  returning id into v_round_id;
  return v_round_id;
exception when unique_violation then
  raise exception 'Ya hay un gacha abierto. Vuelve a cargarlo para participar';
end;
$$;

create or replace function public.movie_gacha_board(p_round_id uuid default null)
returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare
  v_round public.movie_gacha_rounds%rowtype;
  v_pending jsonb;
begin
  if not public.can_use_movie_gacha() then raise exception 'Solo los miembros activos pueden ver el gacha'; end if;
  select * into v_round from public.movie_gacha_rounds r
  where p_round_id is null or r.id = p_round_id
  order by (r.status = 'open' and r.starts_at > now()) desc, r.created_at desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title) order by title, id), '[]'::jsonb)
  into v_pending from public.events where category = 'movie' and status = 'approved' and schedule_state = 'unscheduled';

  return jsonb_build_object(
    'round', case when v_round.id is not null then to_jsonb(v_round) || jsonb_build_object(
      'status', case when v_round.status = 'open' and v_round.starts_at <= now() then 'failed' else v_round.status end,
      'results', (select coalesce(jsonb_agg(to_jsonb(counts) order by counts.draw_count desc, counts.title, counts.id), '[]'::jsonb)
        from (
          select e.id, e.title, count(d.member_id) as draw_count,
            coalesce(bool_or(d.member_id = auth.uid()), false) as is_mine,
            coalesce(array_agg(d.member_id order by d.member_id) filter (where d.member_id is not null), '{}'::uuid[]) as member_ids,
            (e.category = 'movie' and e.status = 'approved' and e.schedule_state = 'unscheduled') as eligible
          from public.movie_gacha_pool p join public.events e on e.id = p.movie_id
          left join public.movie_gacha_draws d on (d.round_id, d.movie_id) = (p.round_id, p.movie_id)
          where p.round_id = v_round.id
          group by e.id
          having not v_round.selection_mode or count(d.member_id) > 0
        ) counts),
      'opening_sent', exists (select 1 from public.movie_gacha_notices
        where round_id = v_round.id and kind = 'opened' and discord_message_id is not null),
      'result_sent', exists (select 1 from public.movie_gacha_notices
        where round_id = v_round.id and kind in ('finished', 'failed') and discord_message_id is not null)
    ) end,
    'choices', case when v_round.selection_mode and v_round.status = 'open' and v_round.starts_at > now()
      then v_pending else '[]'::jsonb end,
    'can_start', jsonb_array_length(v_pending) >= 2
  );
end;
$$;

create function public.choose_movie_gacha(p_round_id uuid, p_movie_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_round public.movie_gacha_rounds%rowtype;
begin
  if not public.can_use_movie_gacha() then raise exception 'Solo los miembros activos pueden participar'; end if;
  select * into v_round from public.movie_gacha_rounds where id = p_round_id for update;
  if not found or not v_round.selection_mode or v_round.status <> 'open' or v_round.starts_at <= clock_timestamp() then
    raise exception 'Esta ronda ya no acepta elecciones';
  end if;
  perform 1 from public.events where id = p_movie_id and category = 'movie'
    and status = 'approved' and schedule_state = 'unscheduled' for update;
  if not found then raise exception 'Esa película ya no está pendiente'; end if;

  insert into public.movie_gacha_pool(round_id, movie_id) values (p_round_id, p_movie_id) on conflict do nothing;
  insert into public.movie_gacha_draws(round_id, member_id, movie_id)
    values (p_round_id, auth.uid(), p_movie_id)
    on conflict (round_id, member_id) do update set movie_id = excluded.movie_id;
  delete from public.movie_gacha_pool p where p.round_id = p_round_id
    and not exists (select 1 from public.movie_gacha_draws d where (d.round_id, d.movie_id) = (p.round_id, p.movie_id));
end;
$$;

revoke all on function public.choose_movie_gacha(uuid,uuid) from public, anon, authenticated;
grant execute on function public.choose_movie_gacha(uuid,uuid) to authenticated;

alter function public.draw_movie_gacha(uuid) rename to draw_legacy_movie_gacha;
revoke all on function public.draw_legacy_movie_gacha(uuid) from public, anon, authenticated;
create function public.draw_movie_gacha(p_round_id uuid)
returns uuid
language plpgsql security definer set search_path to ''
as $$
begin
  if not public.can_use_movie_gacha() then raise exception 'Solo los miembros activos pueden participar'; end if;
  if exists (select 1 from public.movie_gacha_rounds where id = p_round_id and selection_mode) then
    raise exception 'Elige una película antes del sorteo del grupo';
  end if;
  return public.draw_legacy_movie_gacha(p_round_id);
end;
$$;
revoke all on function public.draw_movie_gacha(uuid) from public, anon, authenticated;
grant execute on function public.draw_movie_gacha(uuid) to authenticated;

alter function public.finish_movie_gacha(uuid) rename to finish_legacy_movie_gacha;
revoke all on function public.finish_legacy_movie_gacha(uuid) from public, anon, authenticated;
create function public.finish_movie_gacha(p_round_id uuid)
returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  v_round public.movie_gacha_rounds%rowtype;
  v_eligible uuid[];
  v_winner public.events%rowtype;
begin
  if not public.can_use_movie_gacha() then raise exception 'Solo los miembros activos pueden lanzar el gacha'; end if;
  select * into v_round from public.movie_gacha_rounds where id = p_round_id for update;
  if not found then raise exception 'No se encontró el gacha'; end if;
  if not v_round.selection_mode then return public.finish_legacy_movie_gacha(p_round_id); end if;
  if v_round.status <> 'open' then return v_round.winner_id; end if;

  if v_round.starts_at <= clock_timestamp() then
    update public.movie_gacha_rounds set status = 'failed' where id = p_round_id;
    return null;
  end if;

  -- Bloquea las películas elegibles mientras se valida el mínimo y se programa la ganadora.
  select array(select e.id from public.events e
    where e.category = 'movie' and e.status = 'approved' and e.schedule_state = 'unscheduled'
      and exists (select 1 from public.movie_gacha_draws d where d.round_id = p_round_id and d.movie_id = e.id)
    order by e.id for update) into v_eligible;
  if cardinality(v_eligible) < 2 then raise exception 'Elijan al menos dos películas pendientes distintas antes de lanzar el gacha'; end if;
  if v_round.starts_at <= clock_timestamp() then
    update public.movie_gacha_rounds set status = 'failed' where id = p_round_id;
    return null;
  end if;

  -- Cada elección aporta una entrada. Dos personas pueden aportar a la misma película.
  select e.* into strict v_winner from public.movie_gacha_draws d join public.events e on e.id = d.movie_id
  where d.round_id = p_round_id and d.movie_id = any(v_eligible)
  order by random() limit 1;

  perform public.agenda_schedule_proposal(v_winner.id, v_round.starts_at, v_round.ends_at, v_winner.location);
  update public.movie_gacha_rounds
  set status = 'finished', winner_id = v_winner.id, winner_title = v_winner.title, entry_movie_ids = v_eligible
  where id = p_round_id;
  return v_winner.id;
end;
$$;
revoke all on function public.finish_movie_gacha(uuid) from public, anon, authenticated;
grant execute on function public.finish_movie_gacha(uuid) to authenticated;

commit;
