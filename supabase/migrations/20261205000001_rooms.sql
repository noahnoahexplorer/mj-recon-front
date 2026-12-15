-- Rooms: a list the clinic configures (any names, any number, a pax each), the room a booking is
-- in, the group it belongs to, and the rule that a room takes one group at a time.
--
-- Same design rules as the first migration: staff can only read; every write is a SECURITY DEFINER
-- function that checks the role and writes the audit row in the same transaction.
--
-- How a booking finds its room: bookings keep the room as text (that is what the sheet and a typed
-- message give), and a trigger links the text to a row of `rooms` by a forgiving key ("vip3",
-- "VIP 3" and "Vip-3" are the same room). So every way in (the form, MJ AI, the sheet import) links
-- the same way, and renaming a room renames it on its bookings.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table public.rooms (
  id bigint generated always as identity primary key,
  name text not null,
  name_key text not null unique,
  pax int check (pax is null or pax between 1 and 99),
  note text not null default '',
  sort_order int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
comment on table public.rooms is 'Rooms a booking can be put in. Configured in Settings; nothing about them is hardcoded.';
comment on column public.rooms.name_key is 'Lower-case letters, digits and dots of the name: how room text on a booking is matched.';
comment on column public.rooms.pax is 'How many people the room takes at once. Null = no limit set.';

alter table public.appointments
  add column room_id bigint references public.rooms (id) on delete set null,
  add column time_end text check (time_end is null or time_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column group_id uuid;
create index appointments_room_idx on public.appointments (appt_date, room_id)
  where deleted_at is null and room_id is not null;
create index appointments_group_idx on public.appointments (group_id) where group_id is not null;
comment on column public.appointments.room_id is 'The room from the list, set by a trigger from the room text. Null = no room yet, or text that is not a room in the list.';
comment on column public.appointments.time_end is 'When the room is free again. Null = start + the default length in the room rules.';
comment on column public.appointments.group_id is 'Bookings with the same value came together and may share a room.';

-- Kept apart from `settings` (the recon overrides), which is replaced as a whole when saved.
alter table public.app_settings add column room_rules jsonb not null default '{}'::jsonb;
comment on column public.app_settings.room_rules is 'one_group (boolean, default true), default_minutes (int, default 60).';

-- ---------------------------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------------------------

create or replace function app_private.room_key(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(coalesce(p, ''), '[^a-zA-Z0-9.]+', '', 'g'))
$$;

-- "13:30" -> 810. Null for anything that is not HH:MM.
create or replace function app_private.minutes(p text)
returns int language sql immutable set search_path = '' as $$
  select case when p ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              then split_part(p, ':', 1)::int * 60 + split_part(p, ':', 2)::int end
$$;

-- 810 -> "1:30 pm" (for messages staff read).
create or replace function app_private.clock(p int)
returns text language sql immutable set search_path = '' as $$
  select case when p is null then ''
              else trim(to_char(timestamp '2000-01-01 00:00' + make_interval(mins => least(greatest(p, 0), 1439)),
                                'FMHH12:MI am')) end
$$;

create or replace function app_private.room_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'one_group', coalesce((s.room_rules ->> 'one_group')::boolean, true),
    'default_minutes', least(greatest(coalesce((s.room_rules ->> 'default_minutes')::int, 60), 5), 720))
  from public.app_settings s where s.id
$$;

-- Room text on a booking -> the room in the list (and its spelling), or no room.
create or replace function app_private.appointments_room_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  if new.room is null or btrim(new.room) = '' then
    new.room_id := null;
    return new;
  end if;
  select id, name into r from public.rooms where name_key = app_private.room_key(new.room);
  if found then
    new.room_id := r.id;
    new.room := r.name;
  else
    new.room_id := null;
  end if;
  return new;
end $$;

create trigger appointments_room_link
  before insert or update of room on public.appointments
  for each row execute function app_private.appointments_room_link();

-- Is this booking allowed where it is? Raises a message written for staff when it is not.
--   1. one group per room: nobody from another group in the same room at an overlapping time
--   2. pax: the people in the room at that time fit the room
-- Bookings that did not happen, have no time or have no room from the list are not checked.
create or replace function app_private.check_room(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.appointments%rowtype;
  r public.rooms%rowtype;
  o record;
  v_rules jsonb := app_private.room_rules();
  v_len int := (v_rules ->> 'default_minutes')::int;
  v_start int;
  v_end int;
  v_people int;
begin
  select * into a from public.appointments where id = p_id;
  if a.id is null or a.room_id is null or a.deleted_at is not null or a.time_start is null
     or a.status in ('no_show', 'cancelled', 'postponed') then
    return;
  end if;
  select * into r from public.rooms where id = a.room_id;
  v_start := app_private.minutes(a.time_start);
  v_end := coalesce(app_private.minutes(a.time_end), v_start + v_len);

  if (v_rules ->> 'one_group')::boolean then
    select b.customer_name,
           app_private.minutes(b.time_start) as s,
           coalesce(app_private.minutes(b.time_end), app_private.minutes(b.time_start) + v_len) as e
      into o
      from public.appointments b
     where b.id <> a.id and b.appt_date = a.appt_date and b.room_id = a.room_id and b.deleted_at is null
       and b.status not in ('no_show', 'cancelled', 'postponed') and b.time_start is not null
       and app_private.minutes(b.time_start) < v_end
       and coalesce(app_private.minutes(b.time_end), app_private.minutes(b.time_start) + v_len) > v_start
       and (a.group_id is null or b.group_id is distinct from a.group_id)
     order by b.time_start, b.id
     limit 1;
    if found then
      raise exception '% is taken by % from % to %. A room takes one group at a time.',
        r.name, o.customer_name, app_private.clock(o.s), app_private.clock(o.e) using errcode = '22023';
    end if;
  end if;

  if r.pax is not null then
    select 1 + count(*) into v_people
      from public.appointments b
     where b.id <> a.id and b.appt_date = a.appt_date and b.room_id = a.room_id and b.deleted_at is null
       and b.status not in ('no_show', 'cancelled', 'postponed') and b.time_start is not null
       and app_private.minutes(b.time_start) < v_end
       and coalesce(app_private.minutes(b.time_end), app_private.minutes(b.time_start) + v_len) > v_start;
    if v_people > r.pax then
      raise exception '% takes % pax. This would put % people in it at that time.', r.name, r.pax, v_people
        using errcode = '22023';
    end if;
  end if;
end $$;

-- Put p_id in the same group as p_with (starting a group when p_with has none).
create or replace function app_private.join_group(p_id bigint, p_with bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_group uuid;
begin
  if p_id = p_with then
    return null;
  end if;
  select group_id into v_group from public.appointments where id = p_with and deleted_at is null;
  if not found then
    raise exception 'Appointment #% was not found', p_with using errcode = 'P0002';
  end if;
  if v_group is null then
    v_group := gen_random_uuid();
    update public.appointments set group_id = v_group where id = p_with;
  end if;
  update public.appointments set group_id = v_group where id = p_id;
  return v_group;
end $$;

-- Same as before, plus time_end (key absent on an update = keep the stored value).
create or replace function app_private.write_appointment(p_id bigint, a jsonb, p_actor uuid, p_via text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_date date := nullif(a ->> 'appt_date', '')::date;
  v_name text := btrim(coalesce(a ->> 'customer_name', ''));
  v_start text := nullif(a ->> 'time_start', '');
  v_end text := nullif(a ->> 'time_end', '');
begin
  if v_date is null then
    raise exception 'Appointment date is required' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'Customer name is required' using errcode = '22023';
  end if;
  if v_end is not null and (v_start is null or app_private.minutes(v_end) <= app_private.minutes(v_start)) then
    if p_via = 'import' then
      v_end := null;
    else
      raise exception 'The end time must be after the start time' using errcode = '22023';
    end if;
  end if;

  if p_id is null then
    insert into public.appointments (
      appt_date, time_text, time_start, time_end, customer_name, customer_key, alt_names, nric, nric_masked,
      member_code, doctor, list_doctor, room, room_staff, agent, tags, doc_refs, package_text,
      treatment_text, remarks, status, status_source, needs_review, review_notes, source, source_key,
      sheet_ref, raw_text, created_via, created_by, updated_via, updated_by)
    values (
      v_date,
      coalesce(a ->> 'time_text', ''),
      v_start,
      v_end,
      v_name,
      coalesce(a ->> 'customer_key', ''),
      app_private.text_array(a -> 'alt_names'),
      coalesce(a ->> 'nric', ''),
      coalesce(a ->> 'nric_masked', ''),
      coalesce(a ->> 'member_code', ''),
      nullif(a ->> 'doctor', ''),
      coalesce(nullif(a ->> 'list_doctor', ''), nullif(a ->> 'doctor', '')),
      coalesce(a ->> 'room', ''),
      coalesce(a ->> 'room_staff', ''),
      coalesce(a ->> 'agent', ''),
      app_private.text_array(a -> 'tags'),
      app_private.text_array(a -> 'doc_refs'),
      coalesce(a ->> 'package_text', ''),
      coalesce(a ->> 'treatment_text', ''),
      coalesce(a ->> 'remarks', ''),
      coalesce(nullif(a ->> 'status', ''), 'scheduled'),
      coalesce(nullif(a ->> 'status_source', ''), 'entry'),
      coalesce((a ->> 'needs_review')::boolean, false),
      app_private.text_array(a -> 'review_notes'),
      coalesce(nullif(a ->> 'source', ''), 'app'),
      nullif(a ->> 'source_key', ''),
      coalesce(a ->> 'sheet_ref', ''),
      coalesce(a ->> 'raw_text', ''),
      p_via, p_actor, p_via, p_actor)
    returning id into v_id;
  else
    update public.appointments set
      appt_date = v_date,
      time_text = coalesce(a ->> 'time_text', ''),
      time_start = v_start,
      time_end = case when a ? 'time_end' then v_end
                      when v_start is null or app_private.minutes(time_end) <= app_private.minutes(v_start) then null
                      else time_end end,
      customer_name = v_name,
      customer_key = coalesce(a ->> 'customer_key', ''),
      alt_names = app_private.text_array(a -> 'alt_names'),
      nric = case when a ? 'nric' then coalesce(a ->> 'nric', '') else nric end,
      nric_masked = case when a ? 'nric' then coalesce(a ->> 'nric_masked', '') else nric_masked end,
      member_code = coalesce(a ->> 'member_code', ''),
      doctor = nullif(a ->> 'doctor', ''),
      list_doctor = coalesce(nullif(a ->> 'list_doctor', ''), nullif(a ->> 'doctor', '')),
      room = coalesce(a ->> 'room', ''),
      room_staff = coalesce(a ->> 'room_staff', ''),
      agent = coalesce(a ->> 'agent', ''),
      tags = app_private.text_array(a -> 'tags'),
      doc_refs = app_private.text_array(a -> 'doc_refs'),
      package_text = coalesce(a ->> 'package_text', ''),
      treatment_text = coalesce(a ->> 'treatment_text', ''),
      remarks = coalesce(a ->> 'remarks', ''),
      status = coalesce(nullif(a ->> 'status', ''), status),
      status_source = coalesce(nullif(a ->> 'status_source', ''), status_source),
      needs_review = coalesce((a ->> 'needs_review')::boolean, false),
      review_notes = app_private.text_array(a -> 'review_notes'),
      sheet_ref = case when a ? 'sheet_ref' then coalesce(a ->> 'sheet_ref', '') else sheet_ref end,
      raw_text = case when a ? 'raw_text' then coalesce(a ->> 'raw_text', '') else raw_text end,
      deleted_at = case when coalesce((a ->> 'undelete')::boolean, false) then null else deleted_at end,
      updated_via = p_via,
      updated_by = p_actor,
      updated_at = now()
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
    end if;
  end if;

  if p_id is null or a ? 'items' then
    perform app_private.replace_items(v_id, a -> 'items');
  end if;
  return v_id;
end $$;

create or replace function app_private.appointment_brief(p_id bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'customer', a.customer_name, 'date', a.appt_date, 'time', a.time_start, 'until', a.time_end,
    'doctor', a.doctor, 'room', a.room, 'status', a.status,
    'items', coalesce((select jsonb_agg(coalesce(i.treatment_code, '?' || i.raw_text) order by i.position)
                       from public.appointment_items i where i.appointment_id = a.id), '[]'::jsonb))
  from public.appointments a where a.id = p_id
$$;

-- ---------------------------------------------------------------------------------------------
-- Write API: appointments (the two existing functions now also apply the room rule)
-- ---------------------------------------------------------------------------------------------

-- "group_with" on a booking = the id of a booking it comes with. Bookings saved together into the
-- same room at an overlapping time are one group: that is what putting them there together says.
create or replace function public.create_appointments(p_appts jsonb, p_via text default 'human')
returns bigint[] language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[] := '{}';
  v_id bigint;
  v_mate bigint;
  v_len int := (app_private.room_rules() ->> 'default_minutes')::int;
  v_via text := case when p_via = 'ai' then 'ai' else 'human' end;
  v_actor uuid := (select auth.uid());
  r record;
begin
  perform app_private.require_perm('key');
  if p_appts is null or jsonb_typeof(p_appts) <> 'array' or jsonb_array_length(p_appts) = 0 then
    raise exception 'Nothing to save' using errcode = '22023';
  end if;
  for r in
    select x.item, x.ord from jsonb_array_elements(p_appts) with ordinality as x(item, ord) order by x.ord
  loop
    v_id := app_private.write_appointment(
      null,
      ((r.item - 'source_key') - 'sheet_ref') || jsonb_build_object('source', 'app', 'status_source', 'entry'),
      v_actor, v_via);

    if nullif(r.item ->> 'group_with', '') is not null then
      perform app_private.join_group(v_id, (r.item ->> 'group_with')::bigint);
    else
      select b.id into v_mate
        from public.appointments a
        join public.appointments b
          on b.id = any (v_ids) and b.appt_date = a.appt_date and b.room_id = a.room_id
         and b.time_start is not null
         and app_private.minutes(b.time_start)
               < coalesce(app_private.minutes(a.time_end), app_private.minutes(a.time_start) + v_len)
         and coalesce(app_private.minutes(b.time_end), app_private.minutes(b.time_start) + v_len)
               > app_private.minutes(a.time_start)
       where a.id = v_id and a.room_id is not null and a.time_start is not null
       order by b.id
       limit 1;
      if v_mate is not null then
        perform app_private.join_group(v_id, v_mate);
      end if;
    end if;

    perform app_private.check_room(v_id);
    v_ids := v_ids || v_id;
    perform app_private.audit('appointment_create', 'appointment', v_id::text,
                              app_private.appointment_brief(v_id), v_via);
  end loop;
  return v_ids;
end $$;

create or replace function public.update_appointment(p_id bigint, p_appt jsonb, p_via text default 'human')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_via text := case when p_via = 'ai' then 'ai' else 'human' end;
begin
  perform app_private.require_perm('key');
  if not exists (select 1 from public.appointments where id = p_id and deleted_at is null) then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  v_before := app_private.appointment_brief(p_id);
  perform app_private.write_appointment(
    p_id,
    ((((p_appt - 'source') - 'source_key') - 'sheet_ref') - 'undelete')
      || jsonb_build_object('status_source', 'app'),
    (select auth.uid()), v_via);
  if nullif(p_appt ->> 'group_with', '') is not null then
    perform app_private.join_group(p_id, (p_appt ->> 'group_with')::bigint);
  end if;
  perform app_private.check_room(p_id);
  perform app_private.audit('appointment_update', 'appointment', p_id::text,
                            jsonb_build_object('before', v_before, 'after', app_private.appointment_brief(p_id)),
                            v_via);
end $$;

-- Put a booking in a room (or take it out: p_room_id null) without touching anything else.
-- p_join: a booking already in that room that this one comes with.
create or replace function public.set_appointment_room(
  p_id bigint, p_room_id bigint, p_join bigint default null, p_via text default 'human')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
  v_new text := '';
  v_via text := case when p_via = 'ai' then 'ai' else 'human' end;
begin
  perform app_private.require_perm('key');
  select room into v_old from public.appointments where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  if p_room_id is not null then
    select name into v_new from public.rooms where id = p_room_id;
    if not found then
      raise exception 'That room is no longer in the list' using errcode = 'P0002';
    end if;
  end if;
  update public.appointments
     set room = v_new, updated_via = v_via, updated_by = (select auth.uid()), updated_at = now()
   where id = p_id;
  if p_join is not null then
    perform app_private.join_group(p_id, p_join);
  end if;
  perform app_private.check_room(p_id);
  perform app_private.audit('appointment_room', 'appointment', p_id::text,
    jsonb_build_object('from', v_old, 'to', v_new, 'with', p_join), v_via);
end $$;

-- p_with: the booking this one comes with. Null = this booking leaves its group.
create or replace function public.set_appointment_group(p_id bigint, p_with bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old uuid;
begin
  perform app_private.require_perm('key');
  select group_id into v_old from public.appointments where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  if p_with is not null then
    perform app_private.join_group(p_id, p_with);
  else
    update public.appointments set group_id = null where id = p_id;
    -- A group of one is not a group.
    if v_old is not null and (select count(*) from public.appointments where group_id = v_old) = 1 then
      update public.appointments set group_id = null where group_id = v_old;
    end if;
  end if;
  update public.appointments
     set updated_via = 'human', updated_by = (select auth.uid()), updated_at = now()
   where id = p_id;
  perform app_private.check_room(p_id);
  perform app_private.audit('appointment_group', 'appointment', p_id::text,
    jsonb_build_object('with', p_with, 'left', p_with is null));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Write API: the room list and its rules (admin)
-- ---------------------------------------------------------------------------------------------

create or replace function public.upsert_room(
  p_id bigint, p_name text, p_pax int default null, p_note text default '',
  p_sort_order int default 0, p_active boolean default true)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_key text := app_private.room_key(p_name);
  v_actor uuid := (select auth.uid());
begin
  perform app_private.require_perm('admin');
  if v_name = '' or v_key = '' then
    raise exception 'Give the room a name with at least one letter or number' using errcode = '22023';
  end if;
  if p_pax is not null and (p_pax < 1 or p_pax > 99) then
    raise exception 'Pax must be between 1 and 99' using errcode = '22023';
  end if;
  if exists (select 1 from public.rooms where name_key = v_key and id is distinct from p_id) then
    raise exception 'There is already a room called %', v_name using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.rooms (name, name_key, pax, note, sort_order, active, updated_by)
    values (v_name, v_key, p_pax, coalesce(p_note, ''), coalesce(p_sort_order, 0), coalesce(p_active, true), v_actor)
    returning id into v_id;
  else
    update public.rooms
       set name = v_name, name_key = v_key, pax = p_pax, note = coalesce(p_note, ''),
           sort_order = coalesce(p_sort_order, 0), active = coalesce(p_active, true),
           updated_at = now(), updated_by = v_actor
     where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'Room was not found' using errcode = 'P0002';
    end if;
    -- A rename follows the room onto its bookings (the trigger re-links them by the new name).
    update public.appointments set room = v_name where room_id = v_id and room is distinct from v_name;
  end if;
  -- Bookings whose room text now matches this room (typed before the room existed) link to it.
  update public.appointments set room = v_name
   where room_id is null and room <> '' and app_private.room_key(room) = v_key;
  perform app_private.audit('room_upsert', 'room', v_id::text,
    jsonb_build_object('name', v_name, 'pax', p_pax, 'active', coalesce(p_active, true)));
  return v_id;
end $$;

-- Only a room no booking has ever used can be deleted; the others are switched off.
create or replace function public.delete_room(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  perform app_private.require_perm('admin');
  select name into v_name from public.rooms where id = p_id;
  if not found then
    raise exception 'Room was not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.appointments where room_id = p_id) then
    raise exception '% has bookings, so it cannot be deleted. Switch it off instead.', v_name using errcode = '22023';
  end if;
  delete from public.rooms where id = p_id;
  perform app_private.audit('room_delete', 'room', p_id::text, jsonb_build_object('name', v_name));
end $$;

create or replace function public.update_room_rules(p_one_group boolean, p_default_minutes int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform app_private.require_perm('admin');
  if p_default_minutes is null or p_default_minutes < 5 or p_default_minutes > 720 then
    raise exception 'The usual length must be between 5 minutes and 12 hours' using errcode = '22023';
  end if;
  v := jsonb_build_object('one_group', coalesce(p_one_group, true), 'default_minutes', p_default_minutes);
  update public.app_settings set room_rules = v, updated_at = now(), updated_by = (select auth.uid()) where id;
  perform app_private.audit('settings_update', 'settings', 'rooms', v);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Read access and grants
-- ---------------------------------------------------------------------------------------------

alter table public.rooms enable row level security;
create policy "staff read rooms" on public.rooms for select to authenticated
  using ((select app_private.current_role()) is not null);
grant select on public.rooms to authenticated;
grant select (room_id, time_end, group_id) on public.appointments to authenticated;

revoke execute on all functions in schema app_private from public, anon, authenticated;
grant execute on function app_private.current_role(), app_private.has_perm(text) to authenticated, service_role;

revoke execute on function
  public.set_appointment_room(bigint, bigint, bigint, text), public.set_appointment_group(bigint, bigint),
  public.upsert_room(bigint, text, int, text, int, boolean), public.delete_room(bigint),
  public.update_room_rules(boolean, int)
  from public, anon;
grant execute on function
  public.set_appointment_room(bigint, bigint, bigint, text), public.set_appointment_group(bigint, bigint),
  public.upsert_room(bigint, text, int, text, int, boolean), public.delete_room(bigint),
  public.update_room_rules(boolean, int)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Reference data. The pax of VIP 1 and VIP 1.1 was given by the clinic; the others are not set
-- yet (no limit) until an admin fills them in under Settings.
-- ---------------------------------------------------------------------------------------------

insert into public.rooms (name, name_key, pax, sort_order) values
  ('VIP 1', 'vip1', 2, 1),
  ('VIP 1.1', 'vip1.1', 2, 2),
  ('VIP 2', 'vip2', null, 3),
  ('VIP 2.1', 'vip2.1', null, 4),
  ('VIP 3', 'vip3', null, 5),
  ('VIP 4', 'vip4', null, 6),
  ('VIP 5', 'vip5', null, 7);

-- Link the bookings that are already stored (the trigger does the matching).
update public.appointments set room = room where room <> '';
