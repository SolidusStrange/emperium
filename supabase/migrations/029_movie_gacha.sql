begin;

create table public.movie_gacha_rounds (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  host_name text,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'open' check (status in ('open', 'finished', 'failed')),
  winner_id uuid references public.events(id) on delete set null,
  winner_title text,
  created_at timestamptz not null default now()
);

create unique index movie_gacha_one_open_round on public.movie_gacha_rounds(status) where status = 'open';

create table public.movie_gacha_pool (
  round_id uuid not null references public.movie_gacha_rounds(id) on delete cascade,
  movie_id uuid not null references public.events(id) on delete cascade,
  primary key (round_id, movie_id)
);

create table public.movie_gacha_draws (
  round_id uuid not null,
  member_id uuid not null references public.profiles(id) on delete cascade,
  movie_id uuid not null,
  primary key (round_id, member_id),
  foreign key (round_id, movie_id) references public.movie_gacha_pool(round_id, movie_id) on delete cascade
);

create table public.movie_gacha_notices (
  round_id uuid not null references public.movie_gacha_rounds(id) on delete cascade,
  kind text not null check (kind in ('opened', 'finished', 'failed')),
  discord_message_id text check (discord_message_id ~ '^[0-9]{17,20}$'),
  primary key (round_id, kind)
);

alter table public.movie_gacha_rounds enable row level security;
alter table public.movie_gacha_pool enable row level security;
alter table public.movie_gacha_draws enable row level security;
alter table public.movie_gacha_notices enable row level security;
revoke all on public.movie_gacha_rounds, public.movie_gacha_pool, public.movie_gacha_draws, public.movie_gacha_notices
  from public, anon, authenticated, service_role;
grant select on public.movie_gacha_rounds to service_role;
grant select, insert, delete on public.movie_gacha_notices to service_role;
grant update (discord_message_id) on public.movie_gacha_notices to service_role;

create function public.can_use_movie_gacha()
returns boolean
language sql stable security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and membership_status = 'approved' and not must_change_password
  )
$$;

create function public.movie_gacha_board(p_round_id uuid default null)
returns jsonb
language plpgsql security definer
set search_path to ''
as $$
declare
  v_round public.movie_gacha_rounds%rowtype;
begin
  if not public.can_use_movie_gacha() then
    raise exception 'Solo los miembros activos pueden ver el gacha';
  end if;

  select * into v_round from public.movie_gacha_rounds r
  where p_round_id is null or r.id = p_round_id
  order by (r.status = 'open' and r.starts_at > now()) desc, r.created_at desc
  limit 1;

  return jsonb_build_object(
    'round', case when v_round.id is not null then to_jsonb(v_round) || jsonb_build_object(
      'status', case when v_round.status = 'open' and v_round.starts_at <= now() then 'failed' else v_round.status end,
      'results', (select coalesce(jsonb_agg(to_jsonb(counts) order by counts.draw_count desc, counts.title), '[]'::jsonb)
        from (
          select e.id, e.title, count(d.member_id) as draw_count, coalesce(bool_or(d.member_id = auth.uid()), false) as is_mine,
            coalesce(array_agg(d.member_id order by d.member_id) filter (where d.member_id is not null), '{}'::uuid[]) as member_ids,
            (e.status = 'approved' and e.schedule_state = 'unscheduled') as eligible
          from public.movie_gacha_pool p join public.events e on e.id = p.movie_id
          left join public.movie_gacha_draws d on (d.round_id, d.movie_id) = (p.round_id, p.movie_id)
          where p.round_id = v_round.id group by e.id
        ) counts),
      'opening_sent', exists (select 1 from public.movie_gacha_notices
        where round_id = v_round.id and kind = 'opened' and discord_message_id is not null),
      'result_sent', exists (select 1 from public.movie_gacha_notices
        where round_id = v_round.id and kind in ('finished', 'failed') and discord_message_id is not null)
    ) end,
    'can_start', exists (select 1 from public.events
      where category = 'movie' and status = 'approved' and schedule_state = 'unscheduled')
  );
end;
$$;

create function public.start_movie_gacha(p_starts_at timestamptz, p_duration integer)
returns uuid
language plpgsql security definer
set search_path to ''
as $$
declare
  v_round_id uuid;
begin
  if not public.can_use_movie_gacha() then
    raise exception 'Solo los miembros activos pueden abrir un gacha';
  end if;
  if p_starts_at is null or not isfinite(p_starts_at) or p_starts_at <= clock_timestamp()
    or p_duration is null or p_duration not between 15 and 720 then
    raise exception 'Indica una fecha futura y una duración de 15 a 720 minutos';
  end if;
  update public.movie_gacha_rounds set status = 'failed'
  where status = 'open' and starts_at <= clock_timestamp();

  insert into public.movie_gacha_rounds(created_by, host_name, starts_at, ends_at)
  select id, display_name, p_starts_at, p_starts_at + make_interval(mins => p_duration)
  from public.profiles where id = auth.uid()
  returning id into v_round_id;

  insert into public.movie_gacha_pool(round_id, movie_id)
  select v_round_id, id from public.events
  where category = 'movie' and status = 'approved' and schedule_state = 'unscheduled'
  order by random() limit 10;
  if not found then raise exception 'No hay películas pendientes para sortear'; end if;
  return v_round_id;
exception when unique_violation then
  raise exception 'Ya hay un gacha abierto. Vuelve a cargarlo para participar';
end;
$$;

create function public.draw_movie_gacha(p_round_id uuid)
returns uuid
language plpgsql security definer
set search_path to ''
as $$
declare
  v_round public.movie_gacha_rounds%rowtype;
  v_movie_id uuid;
begin
  if not public.can_use_movie_gacha() then
    raise exception 'Solo los miembros activos pueden participar';
  end if;
  select * into v_round from public.movie_gacha_rounds where id = p_round_id for update;
  if not found then raise exception 'No se encontró el gacha'; end if;

  select movie_id into v_movie_id from public.movie_gacha_draws
  where round_id = p_round_id and member_id = auth.uid();
  if found then return v_movie_id; end if;
  if v_round.status <> 'open' or v_round.starts_at <= clock_timestamp() then
    raise exception 'Este gacha ya está cerrado';
  end if;
  select e.id into v_movie_id from public.movie_gacha_pool p join public.events e on e.id = p.movie_id
  where p.round_id = p_round_id and e.status = 'approved' and e.schedule_state = 'unscheduled'
  order by random() limit 1;
  if not found then raise exception 'Ya no hay películas pendientes para sortear'; end if;

  insert into public.movie_gacha_draws(round_id, member_id, movie_id)
  values (p_round_id, auth.uid(), v_movie_id);
  return v_movie_id;
end;
$$;

create function public.finish_movie_gacha(p_round_id uuid)
returns uuid
language plpgsql security definer
set search_path to ''
as $$
declare
  v_round public.movie_gacha_rounds%rowtype;
  v_movie_id uuid;
  v_location text;
  v_title text;
begin
  if not public.can_use_movie_gacha() then
    raise exception 'Solo los miembros activos pueden cerrar el gacha';
  end if;
  select * into v_round from public.movie_gacha_rounds where id = p_round_id for update;
  if not found then raise exception 'No se encontró el gacha'; end if;
  if v_round.status <> 'open' then return v_round.winner_id; end if;
  if v_round.starts_at <= clock_timestamp() then
    update public.movie_gacha_rounds set status = 'failed' where id = p_round_id;
    return null;
  end if;

  select e.id, e.location, e.title into v_movie_id, v_location, v_title
  from public.events e join (
    select movie_id, count(*) as draws from public.movie_gacha_draws
    where round_id = p_round_id group by movie_id
  ) tally on tally.movie_id = e.id
  where e.category = 'movie' and e.status = 'approved' and e.schedule_state = 'unscheduled'
  order by tally.draws desc, random()
  limit 1 for update of e;
  if not found or v_round.starts_at <= clock_timestamp() then
    update public.movie_gacha_rounds set status = 'failed' where id = p_round_id;
    return null;
  end if;

  perform public.agenda_schedule_proposal(v_movie_id, v_round.starts_at, v_round.ends_at, v_location);
  update public.movie_gacha_rounds set status = 'finished', winner_id = v_movie_id, winner_title = v_title where id = p_round_id;
  return v_movie_id;
end;
$$;

revoke all on function public.can_use_movie_gacha(), public.movie_gacha_board(uuid),
  public.start_movie_gacha(timestamptz,integer), public.draw_movie_gacha(uuid), public.finish_movie_gacha(uuid)
  from public, anon, authenticated;
grant execute on function public.movie_gacha_board(uuid), public.start_movie_gacha(timestamptz,integer),
  public.draw_movie_gacha(uuid), public.finish_movie_gacha(uuid) to authenticated;

create function public.pending_movie_gacha_notices()
returns table (round_id uuid, kind text)
language plpgsql security definer
set search_path to ''
as $$
begin
  update public.movie_gacha_rounds set status = 'failed' where status = 'open' and starts_at <= now();
  return query
    select r.id, stage.kind from public.movie_gacha_rounds r
    cross join lateral (select case when r.status = 'open' then 'opened' else r.status end as kind) stage
    where not exists (select 1 from public.movie_gacha_notices n where n.round_id = r.id and n.kind = stage.kind)
    order by (r.status = 'open') desc, r.created_at desc
    limit 5;
end;
$$;

revoke all on function public.pending_movie_gacha_notices() from public, anon, authenticated;
grant execute on function public.pending_movie_gacha_notices() to service_role;

commit;
