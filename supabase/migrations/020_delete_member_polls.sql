begin;

alter table public.member_poll_options
  drop constraint member_poll_options_poll_id_fkey,
  add constraint member_poll_options_poll_id_fkey foreign key (poll_id)
    references public.member_polls(id) on delete cascade;

alter table public.member_poll_votes
  drop constraint member_poll_votes_poll_id_option_id_fkey,
  add constraint member_poll_votes_poll_id_option_id_fkey foreign key (poll_id, option_id)
    references public.member_poll_options(poll_id, id) on delete cascade;

create function public.delete_member_poll(p_poll_id uuid, p_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_setting public.poll_settings%rowtype;
  v_poll public.member_polls%rowtype;
begin
  if not public.can_use_member_polls() then
    raise exception 'Solo los miembros activos pueden eliminar postulaciones';
  end if;

  select * into v_setting from public.poll_settings where singleton for update;
  select * into v_poll from public.member_polls where id = p_poll_id;
  if not found then
    raise exception 'La postulación ya no está disponible';
  end if;
  if not v_setting.enabled or v_setting.round_id is distinct from v_poll.round_id
     or exists (select 1 from public.poll_rounds where id = v_poll.round_id and closed_at is not null) then
    raise exception 'Solo puedes eliminar postulaciones de una ronda abierta';
  end if;
  if v_poll.revision is distinct from p_revision then
    raise exception 'Alguien editó esta postulación. Abre el editor de nuevo antes de eliminarla';
  end if;

  delete from public.member_polls where id = p_poll_id;
end;
$$;

revoke all on function public.delete_member_poll(uuid, integer) from public, anon, authenticated;
grant execute on function public.delete_member_poll(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
