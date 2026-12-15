-- A remark on a booking, saved on its own from the schedule (the timeline's quick panel, the list,
-- the booking itself) without opening the whole form. Allowed for anyone who may change a booking's
-- status or key bookings in, and audited like every other write.

create or replace function public.set_appointment_remarks(p_id bigint, p_remarks text, p_via text default 'human')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
  v_new text := btrim(regexp_replace(coalesce(p_remarks, ''), '\s+', ' ', 'g'));
  v_via text := case when p_via = 'ai' then 'ai' else 'human' end;
begin
  if not (app_private.has_perm('status') or app_private.has_perm('key')) then
    raise exception 'Your role is not allowed to do this (remarks).' using errcode = '42501';
  end if;
  if length(v_new) > 1000 then
    raise exception 'A remark can be up to 1000 characters' using errcode = '22023';
  end if;
  select remarks into v_old from public.appointments where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  if v_old = v_new then
    return;
  end if;
  update public.appointments
     set remarks = v_new, updated_via = v_via, updated_by = (select auth.uid()), updated_at = now()
   where id = p_id;
  perform app_private.audit('appointment_remarks', 'appointment', p_id::text,
                            jsonb_build_object('from', v_old, 'to', v_new), v_via);
end $$;

revoke execute on function public.set_appointment_remarks(bigint, text, text) from public, anon;
grant execute on function public.set_appointment_remarks(bigint, text, text) to authenticated, service_role;
