begin;

-- Cierra por el número de votos disponibles, sin un mínimo de participación.
-- Si hay empate, el creador o un administrador elige entre las empatadas.
create or replace function public.finalize_event_date_voting(
  p_event_id uuid, p_selected_option_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_event public.events%rowtype;
  v_top_options uuid[];
  v_selected uuid;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
begin
  if not public.is_approved_member() then
    raise exception 'Solo los miembros activos pueden cerrar la votación';
  end if;

  select e.* into v_event from public.events e where e.id = p_event_id for update;
  if not found or v_event.status <> 'approved' or v_event.schedule_state <> 'unscheduled'
     or v_event.coordination_status <> 'voting' then
    raise exception 'Esta actividad no tiene una votación abierta';
  end if;
  if v_event.created_by is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Solo el creador o un administrador puede cerrar la votación';
  end if;
  if v_event.voting_closes_at > statement_timestamp() then
    raise exception 'La votación todavía no llega a su hora de cierre';
  end if;
  if exists (
    select 1 from public.event_date_options o
    where o.event_id = p_event_id and o.status = 'open' and o.starts_at <= statement_timestamp()
  ) then
    raise exception 'Archiva las fechas vencidas antes de cerrar la votación';
  end if;

  with counts as (
    select o.id, count(v.id) filter (
      where v.response = 'available' and p.membership_status = 'approved' and not p.must_change_password
    ) as available_count
    from public.event_date_options o
    left join public.date_option_votes v on v.option_id = o.id
    left join public.profiles p on p.id = v.user_id
    where o.event_id = p_event_id and o.status = 'open'
    group by o.id
  )
  select array_agg(c.id order by c.id) into v_top_options
  from counts c where c.available_count = (select max(available_count) from counts);

  if v_top_options is null then
    raise exception 'Agrega una fecha antes de cerrar la votación';
  end if;
  if p_selected_option_id is null and cardinality(v_top_options) > 1 then
    raise exception 'Hay un empate. Elige una de las fechas empatadas';
  end if;

  v_selected := coalesce(p_selected_option_id, v_top_options[1]);
  if not (v_selected = any(v_top_options)) then
    raise exception 'La fecha seleccionada debe estar entre las más votadas';
  end if;

  select o.starts_at, o.ends_at into v_starts_at, v_ends_at
  from public.event_date_options o where o.id = v_selected and o.status = 'open'
  for update;
  if not found then
    raise exception 'La fecha seleccionada ya cambió. Actualiza la votación';
  end if;

  update public.events set starts_at = v_starts_at, ends_at = v_ends_at,
    schedule_state = 'scheduled', coordination_status = 'finalized', voting_closes_at = null
  where id = p_event_id;

  -- El trigger de cambio de horario cierra las alternativas y conserva sus votos.
  update public.event_date_options set status = 'selected' where id = v_selected;
  return v_selected;
end;
$$;

revoke all on function public.finalize_event_date_voting(uuid,uuid) from public, anon;
grant execute on function public.finalize_event_date_voting(uuid,uuid) to authenticated;

-- Las propuestas históricas que quedaron sin mínimo vuelven al estado pendiente.
update public.events set coordination_status = 'not_started', voting_closes_at = null
where status = 'approved' and schedule_state = 'unscheduled' and coordination_status = 'no_quorum';

create table public.event_ratings (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 10),
  primary key (event_id, user_id)
);

create index event_ratings_user_id_idx on public.event_ratings(user_id);
alter table public.event_ratings enable row level security;
revoke all on table public.event_ratings from public, anon, authenticated;
grant select, insert, update on table public.event_ratings to authenticated;

create function public.agenda_can_rate_event(p_event_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
  select public.is_approved_member() and exists (
    select 1 from public.events e where e.id = p_event_id
      and e.status in ('approved', 'completed') and e.schedule_state = 'scheduled'
      and e.ends_at <= statement_timestamp()
  );
$$;

revoke all on function public.agenda_can_rate_event(uuid) from public, anon;
grant execute on function public.agenda_can_rate_event(uuid) to authenticated;

create policy event_ratings_select_group on public.event_ratings
for select to authenticated using (public.agenda_can_rate_event(event_id));
create policy event_ratings_insert_own on public.event_ratings
for insert to authenticated with check (user_id = auth.uid() and public.agenda_can_rate_event(event_id));
create policy event_ratings_update_own on public.event_ratings
for update to authenticated
using (user_id = auth.uid() and public.agenda_can_rate_event(event_id))
with check (user_id = auth.uid() and public.agenda_can_rate_event(event_id));

-- Un upsert repite las claves en SET. Permite esa operación sin mover el voto.
create function public.agenda_keep_rating_identity()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if (new.event_id, new.user_id) is distinct from (old.event_id, old.user_id) then
    raise exception 'Solo puedes cambiar la nota de una valoración';
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_keep_rating_identity() from public, anon, authenticated;
create trigger event_ratings_keep_identity before update on public.event_ratings
for each row execute function public.agenda_keep_rating_identity();

commit;
