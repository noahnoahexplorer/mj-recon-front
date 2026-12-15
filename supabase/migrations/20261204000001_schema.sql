-- MJ Recon: schema, row-level security and the audited write API.
--
-- Design rules (keep them when changing this file):
--   1. The browser can only READ, and only as an active staff member (RLS + column grants).
--   2. Every WRITE goes through a SECURITY DEFINER function below. Each function checks the
--      caller's role and writes the audit row in the same transaction, so a change can never
--      exist without its audit entry and "AI vs human vs import" is always recorded (via).
--   3. Full NRIC / passport numbers are never readable through the API. Clients get
--      `nric_masked`; the full value needs reveal_nric(), which is role-checked and audited.

create schema if not exists app_private;

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'viewer' check (role in ('admin', 'mj', 'cs', 'viewer')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'Staff accounts. role: admin (everything), mj (key in appointments), cs (DO listing + recon), viewer (read only).';

create table public.doctors (
  id bigint generated always as identity primary key,
  name text not null unique,
  color text not null default 'slate',
  sort_order int not null default 0,
  active boolean not null default true
);
comment on table public.doctors is 'Schedule columns. Appointments store the doctor name as text so history survives a rename.';

create table public.treatments (
  code text primary key check (code ~ '^[A-Z0-9_]+$'),
  name text not null,
  category text not null default '',
  requires_do boolean not null default true,
  product_codes text[] not null default '{}',
  related_product_codes text[] not null default '{}',
  active boolean not null default true,
  notes text not null default '',
  source text not null default 'seed',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
comment on column public.treatments.product_codes is 'DO listing product codes that prove this treatment was delivered.';
comment on column public.treatments.related_product_codes is 'Product codes accepted as "different product keyed" (reported as NOT TALLY, not NO DO).';

create table public.treatment_aliases (
  alias text primary key,
  code text not null references public.treatments (code) on update cascade on delete cascade,
  source text not null default 'seed',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index treatment_aliases_code_idx on public.treatment_aliases (code);

create table public.appointments (
  id bigint generated always as identity primary key,
  appt_date date not null,
  time_text text not null default '',
  time_start text check (time_start is null or time_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  customer_name text not null,
  customer_key text not null default '',
  alt_names text[] not null default '{}',
  nric text not null default '',
  nric_masked text not null default '',
  member_code text not null default '',
  doctor text,
  list_doctor text,
  room text not null default '',
  room_staff text not null default '',
  agent text not null default '',
  tags text[] not null default '{}',
  doc_refs text[] not null default '{}',
  package_text text not null default '',
  treatment_text text not null default '',
  remarks text not null default '',
  status text not null default 'scheduled'
    check (status in ('scheduled', 'done', 'no_show', 'cancelled', 'postponed')),
  status_source text not null default 'entry' check (status_source in ('entry', 'app', 'sheet')),
  needs_review boolean not null default false,
  review_notes text[] not null default '{}',
  source text not null default 'app' check (source in ('app', 'xlsx')),
  source_key text unique,
  sheet_ref text not null default '',
  raw_text text not null default '',
  created_via text not null default 'human' check (created_via in ('human', 'ai', 'import')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_via text not null default 'human' check (updated_via in ('human', 'ai', 'import')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index appointments_date_idx on public.appointments (appt_date) where deleted_at is null;
create index appointments_customer_key_idx on public.appointments (customer_key);
comment on column public.appointments.doctor is 'Who attends (may come from the remarks, e.g. "cannulation by Dr Chang").';
comment on column public.appointments.list_doctor is 'The schedule column the booking sits under.';
comment on column public.appointments.doc_refs is 'DO / bill numbers written on the appointment (CS adds the DO no. after issuing the DO).';
comment on column public.appointments.nric is 'Full NRIC / passport. Not granted to API roles; see reveal_nric().';
comment on column public.appointments.status_source is 'entry = as keyed, app = changed in this app, sheet = from the imported sheet.';

create table public.appointment_items (
  id bigint generated always as identity primary key,
  appointment_id bigint not null references public.appointments (id) on delete cascade,
  treatment_code text references public.treatments (code) on update cascade on delete restrict,
  raw_text text not null default '',
  session_no int,
  session_total int,
  qty int not null default 1,
  from_remarks boolean not null default false,
  note text not null default '',
  position int not null default 0
);
create index appointment_items_appt_idx on public.appointment_items (appointment_id);
create index appointment_items_code_idx on public.appointment_items (treatment_code);

create table public.do_uploads (
  id bigint generated always as identity primary key,
  filename text not null default '',
  file_sha256 text not null default '',
  uploaded_by uuid references public.profiles (id) on delete set null,
  uploaded_at timestamptz not null default now(),
  line_count int not null default 0,
  doc_count int not null default 0,
  date_min date,
  date_max date,
  inserted int not null default 0,
  updated int not null default 0,
  removed int not null default 0,
  warnings text[] not null default '{}'
);

create table public.do_lines (
  id bigint generated always as identity primary key,
  line_key text not null unique,
  doc_no text not null,
  member_code text not null default '',
  customer_name text not null default '',
  customer_key text not null default '',
  trxn_date date not null,
  product_code text not null default '',
  product_name text not null default '',
  qty_delivered numeric not null default 0,
  qty_left numeric not null default 0,
  foc_delivered numeric not null default 0,
  foc_left numeric not null default 0,
  delivery_status text not null default '',
  do_no text,
  upload_id bigint references public.do_uploads (id) on delete set null,
  first_upload_id bigint references public.do_uploads (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index do_lines_date_idx on public.do_lines (trxn_date);
create index do_lines_doc_idx on public.do_lines (doc_no);
create index do_lines_product_idx on public.do_lines (product_code);

create table public.resolutions (
  id bigint generated always as identity primary key,
  target text not null check (target in ('item', 'do_line')),
  appointment_id bigint references public.appointments (id) on delete cascade,
  treatment_code text not null default '',
  do_line_key text,
  resolution text not null check (resolution in (
    'do_issued', 'not_done', 'foc', 'other_outlet', 'duplicate', 'no_do_needed',
    'manual_match', 'reject_match', 'acknowledged', 'other')),
  note text not null default '',
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz not null default now(),
  active boolean not null default true
);
create index resolutions_appt_idx on public.resolutions (appointment_id) where active;
create index resolutions_line_idx on public.resolutions (do_line_key) where active;

create table public.audit_log (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  actor uuid references public.profiles (id) on delete set null,
  via text not null default 'human' check (via in ('human', 'ai', 'import', 'system')),
  action text not null,
  entity text,
  entity_id text,
  detail jsonb
);
create index audit_log_ts_idx on public.audit_log (ts desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

create table public.ai_calls (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  actor uuid references public.profiles (id) on delete set null,
  kind text not null,
  model text not null default '',
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  duration_ms int not null default 0,
  ok boolean not null default true,
  error text not null default ''
);
create index ai_calls_ts_idx on public.ai_calls (ts desc);
comment on table public.ai_calls is 'One row per Claude request (who, what kind, tokens, latency). No message content is stored.';

create table public.app_settings (
  id boolean primary key default true check (id),
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
comment on table public.app_settings is 'Single row. Overrides for the recon rules (out-of-scope tags, home doc prefixes, match windows ...).';
insert into public.app_settings (id) values (true);

-- ---------------------------------------------------------------------------------------------
-- Private helpers (schema app_private is not exposed through the API)
-- ---------------------------------------------------------------------------------------------

create or replace function app_private.current_role()
returns text language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.active
$$;

-- Same permission matrix as the Telegram bot.
create or replace function app_private.has_perm(p text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case (select app_private.current_role())
    when 'admin' then true
    when 'mj' then p in ('view', 'key', 'status', 'import_appt')
    when 'cs' then p in ('view', 'status', 'upload_do', 'resolve')
    when 'viewer' then p = 'view'
    else false
  end
$$;

create or replace function app_private.require_perm(p text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.has_perm(p) then
    raise exception 'Your role is not allowed to do this (%).', p using errcode = '42501';
  end if;
end $$;

create or replace function app_private.text_array(j jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when j is null or jsonb_typeof(j) <> 'array' then '{}'::text[]
    else coalesce((select array_agg(t.x order by t.ord)
                   from jsonb_array_elements_text(j) with ordinality as t(x, ord)), '{}'::text[])
  end
$$;

create or replace function app_private.audit(
  p_action text, p_entity text, p_entity_id text, p_detail jsonb,
  p_via text default 'human', p_actor uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, via, action, entity, entity_id, detail)
  values (coalesce(p_actor, (select auth.uid())),
          case when p_via in ('human', 'ai', 'import', 'system') then p_via else 'human' end,
          p_action, p_entity, p_entity_id, p_detail)
$$;

create or replace function app_private.replace_items(p_appt bigint, p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.appointment_items where appointment_id = p_appt;
  insert into public.appointment_items
    (appointment_id, treatment_code, raw_text, session_no, session_total, qty, from_remarks, note, position)
  select p_appt,
         nullif(x.item ->> 'treatment_code', ''),
         coalesce(x.item ->> 'raw_text', ''),
         nullif(x.item ->> 'session_no', '')::int,
         nullif(x.item ->> 'session_total', '')::int,
         coalesce(nullif(x.item ->> 'qty', '')::int, 1),
         coalesce((x.item ->> 'from_remarks')::boolean, false),
         coalesce(x.item ->> 'note', ''),
         x.ord::int
  from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end)
       with ordinality as x(item, ord)
  order by x.ord;
end $$;

-- Insert (p_id null) or update one appointment from its JSON form. Keys absent from the JSON keep
-- their stored value where that matters: nric, raw_text, sheet_ref, status, status_source, items.
create or replace function app_private.write_appointment(p_id bigint, a jsonb, p_actor uuid, p_via text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_date date := nullif(a ->> 'appt_date', '')::date;
  v_name text := btrim(coalesce(a ->> 'customer_name', ''));
begin
  if v_date is null then
    raise exception 'Appointment date is required' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'Customer name is required' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.appointments (
      appt_date, time_text, time_start, customer_name, customer_key, alt_names, nric, nric_masked,
      member_code, doctor, list_doctor, room, room_staff, agent, tags, doc_refs, package_text,
      treatment_text, remarks, status, status_source, needs_review, review_notes, source, source_key,
      sheet_ref, raw_text, created_via, created_by, updated_via, updated_by)
    values (
      v_date,
      coalesce(a ->> 'time_text', ''),
      nullif(a ->> 'time_start', ''),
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
      time_start = nullif(a ->> 'time_start', ''),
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
    'customer', a.customer_name, 'date', a.appt_date, 'time', a.time_start, 'doctor', a.doctor,
    'room', a.room, 'status', a.status,
    'items', coalesce((select jsonb_agg(coalesce(i.treatment_code, '?' || i.raw_text) order by i.position)
                       from public.appointment_items i where i.appointment_id = a.id), '[]'::jsonb))
  from public.appointments a where a.id = p_id
$$;

create or replace function app_private.do_lines_from_json(p jsonb)
returns table (
  line_key text, doc_no text, member_code text, customer_name text, customer_key text, trxn_date date,
  product_code text, product_name text, qty_delivered numeric, qty_left numeric, foc_delivered numeric,
  foc_left numeric, delivery_status text, do_no text)
language sql immutable set search_path = '' as $$
  select distinct on (x.line_key)
         x.line_key, x.doc_no, coalesce(x.member_code, ''), coalesce(x.customer_name, ''),
         coalesce(x.customer_key, ''), x.trxn_date, coalesce(x.product_code, ''), coalesce(x.product_name, ''),
         coalesce(x.qty_delivered, 0), coalesce(x.qty_left, 0), coalesce(x.foc_delivered, 0),
         coalesce(x.foc_left, 0), coalesce(x.delivery_status, ''), nullif(x.do_no, '')
  from jsonb_to_recordset(p) as x(
    line_key text, doc_no text, member_code text, customer_name text, customer_key text, trxn_date date,
    product_code text, product_name text, qty_delivered numeric, qty_left numeric, foc_delivered numeric,
    foc_left numeric, delivery_status text, do_no text)
  where x.line_key is not null and x.doc_no is not null and x.trxn_date is not null
  order by x.line_key
$$;

-- ---------------------------------------------------------------------------------------------
-- Write API: appointments
-- ---------------------------------------------------------------------------------------------

create or replace function public.create_appointments(p_appts jsonb, p_via text default 'human')
returns bigint[] language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[] := '{}';
  v_id bigint;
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
  perform app_private.audit('appointment_update', 'appointment', p_id::text,
                            jsonb_build_object('before', v_before, 'after', app_private.appointment_brief(p_id)),
                            v_via);
end $$;

create or replace function public.set_appointment_status(p_id bigint, p_status text, p_via text default 'human')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
  v_via text := case when p_via = 'ai' then 'ai' else 'human' end;
begin
  perform app_private.require_perm('status');
  if p_status not in ('scheduled', 'done', 'no_show', 'cancelled', 'postponed') then
    raise exception 'Unknown status %', p_status using errcode = '22023';
  end if;
  select status into v_old from public.appointments where id = p_id and deleted_at is null for update;
  if v_old is null then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  if v_old = p_status then
    return;
  end if;
  update public.appointments
     set status = p_status, status_source = 'app', updated_via = v_via,
         updated_by = (select auth.uid()), updated_at = now()
   where id = p_id;
  perform app_private.audit('appointment_status', 'appointment', p_id::text,
                            jsonb_build_object('from', v_old, 'to', p_status), v_via);
end $$;

-- Soft delete: the row stays for the audit trail and can be restored.
create or replace function public.delete_appointment(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_perm('key');
  update public.appointments
     set deleted_at = now(), updated_via = 'human', updated_by = (select auth.uid()), updated_at = now()
   where id = p_id and deleted_at is null;
  if not found then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  perform app_private.audit('appointment_delete', 'appointment', p_id::text, app_private.appointment_brief(p_id));
end $$;

create or replace function public.restore_appointment(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_perm('key');
  update public.appointments
     set deleted_at = null, updated_via = 'human', updated_by = (select auth.uid()), updated_at = now()
   where id = p_id and deleted_at is not null;
  if not found then
    raise exception 'Appointment #% is not deleted', p_id using errcode = 'P0002';
  end if;
  perform app_private.audit('appointment_restore', 'appointment', p_id::text, app_private.appointment_brief(p_id));
end $$;

-- Applies the result of comparing an appointment workbook with what is stored (the comparison is
-- done by the app, which owns the sheet parser). One transaction, one audit row.
create or replace function public.apply_sheet_import(
  p_filename text, p_inserts jsonb, p_updates jsonb, p_removed bigint[], p_summary jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_inserted int := 0;
  v_updated int := 0;
  v_removed int := 0;
  r record;
begin
  perform app_private.require_perm('import_appt');
  for r in
    select x.item, x.ord
    from jsonb_array_elements(coalesce(p_inserts, '[]'::jsonb)) with ordinality as x(item, ord) order by x.ord
  loop
    perform app_private.write_appointment(null, r.item || jsonb_build_object('source', 'xlsx'), v_actor, 'import');
    v_inserted := v_inserted + 1;
  end loop;
  for r in
    select x.item, x.ord
    from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) with ordinality as x(item, ord) order by x.ord
  loop
    perform app_private.write_appointment(
      (r.item ->> 'id')::bigint,
      ((r.item - 'id') - 'source') - 'source_key' || jsonb_build_object('undelete', true),
      v_actor, 'import');
    v_updated := v_updated + 1;
  end loop;
  if p_removed is not null and array_length(p_removed, 1) > 0 then
    update public.appointments
       set deleted_at = now(), updated_via = 'import', updated_by = v_actor, updated_at = now()
     where id = any (p_removed) and source = 'xlsx' and deleted_at is null;
    get diagnostics v_removed = row_count;
  end if;
  perform app_private.audit(
    'appointment_import', 'workbook', p_filename,
    coalesce(p_summary, '{}'::jsonb)
      || jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'removed', v_removed),
    'import');
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'removed', v_removed);
end $$;

-- What is stored for the given dates from earlier sheet imports, for the app to compare a new
-- workbook against. The NRIC comes back as a hash only: enough to tell "changed", not to read it.
-- p_keys: also return rows with these source keys even when their stored date is another day
-- (a booking moved to a different tab keeps its identity).
create or replace function public.sheet_import_existing(p_dates date[], p_keys text[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_perm('import_appt');
  return coalesce((
    select jsonb_agg(
      (to_jsonb(a) - 'nric')
        || jsonb_build_object(
             'nric_sha256', encode(sha256(convert_to(a.nric, 'UTF8')), 'hex'),
             'items', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'treatment_code', i.treatment_code, 'raw_text', i.raw_text, 'session_no', i.session_no,
                        'session_total', i.session_total, 'from_remarks', i.from_remarks, 'note', i.note)
                      order by i.position, i.id)
               from public.appointment_items i where i.appointment_id = a.id), '[]'::jsonb))
      order by a.id)
    from public.appointments a
    where a.source = 'xlsx'
      and (a.appt_date = any (p_dates) or a.source_key = any (coalesce(p_keys, '{}')))), '[]'::jsonb);
end $$;

-- CS writes the DO number onto the appointment after issuing the DO. This is the one appointment
-- field CS may change, so it has its own function (allowed for CS, MJ and admin).
create or replace function public.set_doc_refs(p_id bigint, p_doc_refs text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old text[];
  v_new text[] := coalesce((select array_agg(distinct upper(btrim(r))) from unnest(p_doc_refs) as r where btrim(r) <> ''), '{}');
begin
  if not (app_private.has_perm('resolve') or app_private.has_perm('key')) then
    raise exception 'Your role is not allowed to do this (DO number).' using errcode = '42501';
  end if;
  select doc_refs into v_old from public.appointments where id = p_id and deleted_at is null for update;
  if v_old is null then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  update public.appointments
     set doc_refs = v_new, updated_via = 'human', updated_by = (select auth.uid()), updated_at = now()
   where id = p_id;
  perform app_private.audit('appointment_doc_refs', 'appointment', p_id::text,
                            jsonb_build_object('from', to_jsonb(v_old), 'to', to_jsonb(v_new)));
end $$;

-- The full NRIC / passport number of one appointment. MJ staff and admins only; every call is audited.
create or replace function public.reveal_nric(p_id bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v text;
begin
  perform app_private.require_perm('key');
  select nric into v from public.appointments where id = p_id and deleted_at is null;
  if v is null then
    raise exception 'Appointment #% was not found', p_id using errcode = 'P0002';
  end if;
  perform app_private.audit('nric_reveal', 'appointment', p_id::text, null);
  return v;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Write API: DO listing and recon decisions
-- ---------------------------------------------------------------------------------------------

create or replace function public.import_do_listing(
  p_filename text, p_sha256 text, p_lines jsonb, p_warnings text[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_upload bigint;
  v_count int;
  v_docs int;
  v_min date;
  v_max date;
  v_inserted int;
  v_updated int;
  v_removed int;
begin
  perform app_private.require_perm('upload_do');
  select count(*), count(distinct i.doc_no), min(i.trxn_date), max(i.trxn_date)
    into v_count, v_docs, v_min, v_max
    from app_private.do_lines_from_json(p_lines) i;
  if v_count = 0 then
    raise exception 'The DO listing has no readable lines' using errcode = '22023';
  end if;

  insert into public.do_uploads (filename, file_sha256, uploaded_by, line_count, doc_count, date_min, date_max, warnings)
  values (coalesce(p_filename, ''), coalesce(p_sha256, ''), v_actor, v_count, v_docs, v_min, v_max, coalesce(p_warnings, '{}'))
  returning id into v_upload;

  select count(*) filter (where d.line_key is null),
         count(*) filter (where d.line_key is not null and (
              d.qty_delivered <> i.qty_delivered or d.qty_left <> i.qty_left
           or d.foc_delivered <> i.foc_delivered or d.foc_left <> i.foc_left
           or d.delivery_status <> i.delivery_status or d.customer_name <> i.customer_name
           or d.trxn_date <> i.trxn_date))
    into v_inserted, v_updated
    from app_private.do_lines_from_json(p_lines) i
    left join public.do_lines d on d.line_key = i.line_key;

  insert into public.do_lines (
    line_key, doc_no, member_code, customer_name, customer_key, trxn_date, product_code, product_name,
    qty_delivered, qty_left, foc_delivered, foc_left, delivery_status, do_no, upload_id, first_upload_id)
  select i.line_key, i.doc_no, i.member_code, i.customer_name, i.customer_key, i.trxn_date, i.product_code,
         i.product_name, i.qty_delivered, i.qty_left, i.foc_delivered, i.foc_left, i.delivery_status, i.do_no,
         v_upload, v_upload
  from app_private.do_lines_from_json(p_lines) i
  on conflict (line_key) do update set
    doc_no = excluded.doc_no, member_code = excluded.member_code, customer_name = excluded.customer_name,
    customer_key = excluded.customer_key, trxn_date = excluded.trxn_date, product_code = excluded.product_code,
    product_name = excluded.product_name, qty_delivered = excluded.qty_delivered, qty_left = excluded.qty_left,
    foc_delivered = excluded.foc_delivered, foc_left = excluded.foc_left,
    delivery_status = excluded.delivery_status, do_no = excluded.do_no, upload_id = excluded.upload_id,
    updated_at = now();

  -- A document re-exported without a line it had before: drop the stale line.
  with gone as (
    delete from public.do_lines d
     where d.doc_no in (select distinct i.doc_no from app_private.do_lines_from_json(p_lines) i)
       and d.upload_id is distinct from v_upload
    returning 1)
  select count(*) into v_removed from gone;

  update public.do_uploads set inserted = v_inserted, updated = v_updated, removed = v_removed where id = v_upload;
  perform app_private.audit('do_upload', 'do_upload', v_upload::text,
    jsonb_build_object('file', p_filename, 'lines', v_count, 'docs', v_docs, 'from', v_min, 'to', v_max,
                       'inserted', v_inserted, 'updated', v_updated, 'removed', v_removed), 'import');
  return jsonb_build_object('upload_id', v_upload, 'lines', v_count, 'docs', v_docs, 'date_min', v_min,
                            'date_max', v_max, 'inserted', v_inserted, 'updated', v_updated, 'removed', v_removed);
end $$;

create or replace function public.resolve_item(
  p_appointment_id bigint, p_treatment_code text, p_resolution text,
  p_note text default '', p_do_line_key text default null, p_via text default 'human')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_code text := coalesce(p_treatment_code, '');
begin
  perform app_private.require_perm('resolve');
  if p_resolution <> 'reject_match' then
    update public.resolutions set active = false
     where target = 'item' and appointment_id = p_appointment_id and treatment_code = v_code
       and active and resolution <> 'reject_match';
  end if;
  insert into public.resolutions (target, appointment_id, treatment_code, do_line_key, resolution, note, resolved_by)
  values ('item', p_appointment_id, v_code, p_do_line_key, p_resolution, coalesce(p_note, ''), (select auth.uid()))
  returning id into v_id;
  perform app_private.audit('resolve_item', 'appointment', p_appointment_id::text,
    jsonb_build_object('treatment', v_code, 'resolution', p_resolution, 'note', coalesce(p_note, ''), 'do_line', p_do_line_key),
    p_via);
  return v_id;
end $$;

create or replace function public.resolve_line(p_line_key text, p_resolution text, p_note text default '')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  perform app_private.require_perm('resolve');
  update public.resolutions set active = false where target = 'do_line' and do_line_key = p_line_key and active;
  insert into public.resolutions (target, do_line_key, resolution, note, resolved_by)
  values ('do_line', p_line_key, p_resolution, coalesce(p_note, ''), (select auth.uid()))
  returning id into v_id;
  perform app_private.audit('resolve_do_line', 'do_line', p_line_key,
    jsonb_build_object('resolution', p_resolution, 'note', coalesce(p_note, '')));
  return v_id;
end $$;

-- Undo decisions: all active ones of an appointment (optionally one treatment), or of one DO line.
create or replace function public.clear_resolutions(
  p_appointment_id bigint default null, p_treatment_code text default null, p_line_key text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_n int := 0;
begin
  perform app_private.require_perm('resolve');
  if p_appointment_id is not null then
    update public.resolutions set active = false
     where target = 'item' and appointment_id = p_appointment_id and active
       and (p_treatment_code is null or treatment_code = p_treatment_code);
    get diagnostics v_n = row_count;
    perform app_private.audit('resolution_clear', 'appointment', p_appointment_id::text,
                              jsonb_build_object('treatment', p_treatment_code, 'cleared', v_n));
  elsif p_line_key is not null then
    update public.resolutions set active = false where target = 'do_line' and do_line_key = p_line_key and active;
    get diagnostics v_n = row_count;
    perform app_private.audit('resolution_clear', 'do_line', p_line_key, jsonb_build_object('cleared', v_n));
  end if;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Write API: catalog, doctors, settings
-- ---------------------------------------------------------------------------------------------

-- p_aliases: null = leave aliases alone; otherwise the complete alias list of this treatment
-- (already normalised by the app). An alias that belonged to another treatment moves here.
create or replace function public.upsert_treatment(
  p_code text, p_name text, p_category text default '', p_requires_do boolean default true,
  p_product_codes text[] default '{}', p_related_product_codes text[] default '{}',
  p_notes text default '', p_active boolean default true, p_aliases text[] default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_actor uuid := (select auth.uid());
begin
  perform app_private.require_perm('admin');
  if v_code = '' or btrim(coalesce(p_name, '')) = '' then
    raise exception 'Code and name are required' using errcode = '22023';
  end if;
  insert into public.treatments (code, name, category, requires_do, product_codes, related_product_codes,
                                 active, notes, source, updated_at, updated_by)
  values (v_code, btrim(p_name), coalesce(p_category, ''), coalesce(p_requires_do, true),
          coalesce(p_product_codes, '{}'), coalesce(p_related_product_codes, '{}'),
          coalesce(p_active, true), coalesce(p_notes, ''), 'admin', now(), v_actor)
  on conflict (code) do update set
    name = excluded.name, category = excluded.category, requires_do = excluded.requires_do,
    product_codes = excluded.product_codes, related_product_codes = excluded.related_product_codes,
    active = excluded.active, notes = excluded.notes, source = 'admin', updated_at = now(), updated_by = v_actor;
  if p_aliases is not null then
    delete from public.treatment_aliases where code = v_code and not (alias = any (p_aliases));
    insert into public.treatment_aliases (alias, code, source, created_by)
    select distinct a, v_code, 'admin', v_actor from unnest(p_aliases) as a where btrim(a) <> ''
    on conflict (alias) do update set code = excluded.code, source = 'admin', created_by = excluded.created_by;
  end if;
  perform app_private.audit('treatment_upsert', 'treatment', v_code,
    jsonb_build_object('name', p_name, 'requires_do', p_requires_do, 'products', p_product_codes,
                       'aliases', case when p_aliases is null then null else to_jsonb(p_aliases) end));
end $$;

create or replace function public.add_treatment_alias(p_alias text, p_code text, p_source text default 'admin')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_source text := case when p_source = 'ai' then 'ai' else 'admin' end;
begin
  perform app_private.require_perm('admin');
  if btrim(coalesce(p_alias, '')) = '' then
    raise exception 'Alias is empty' using errcode = '22023';
  end if;
  if not exists (select 1 from public.treatments where code = v_code) then
    raise exception 'Unknown treatment code %', v_code using errcode = '22023';
  end if;
  insert into public.treatment_aliases (alias, code, source, created_by)
  values (p_alias, v_code, v_source, (select auth.uid()))
  on conflict (alias) do update set code = excluded.code, source = excluded.source, created_by = excluded.created_by;
  perform app_private.audit('alias_add', 'treatment_alias', p_alias, jsonb_build_object('code', v_code),
                            case when v_source = 'ai' then 'ai' else 'human' end);
end $$;

-- Merge a treatment master file (the Catalog page's export, edited and sent back). Rows are added or
-- updated; aliases are added (already normalised by the app) and never removed. One audit row.
create or replace function public.import_catalog(p_rows jsonb, p_filename text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_added int := 0;
  v_updated int := 0;
  v_aliases int := 0;
  v_code text;
  v_n int;
  r record;
begin
  perform app_private.require_perm('admin');
  for r in
    select x.item from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as x(item, ord) order by x.ord
  loop
    v_code := upper(btrim(coalesce(r.item ->> 'code', '')));
    if v_code = '' or btrim(coalesce(r.item ->> 'name', '')) = '' or v_code !~ '^[A-Z0-9_]+$' then
      continue;
    end if;
    if exists (select 1 from public.treatments where code = v_code) then
      v_updated := v_updated + 1;
    else
      v_added := v_added + 1;
    end if;
    insert into public.treatments (code, name, category, requires_do, product_codes, related_product_codes,
                                   active, notes, source, updated_at, updated_by)
    values (v_code, btrim(r.item ->> 'name'), coalesce(r.item ->> 'category', ''),
            coalesce((r.item ->> 'requires_do')::boolean, true),
            app_private.text_array(r.item -> 'product_codes'),
            app_private.text_array(r.item -> 'related_product_codes'),
            coalesce((r.item ->> 'active')::boolean, true), coalesce(r.item ->> 'notes', ''), 'admin', now(), v_actor)
    on conflict (code) do update set
      name = excluded.name, category = excluded.category, requires_do = excluded.requires_do,
      product_codes = excluded.product_codes, related_product_codes = excluded.related_product_codes,
      active = excluded.active, notes = excluded.notes, source = 'admin', updated_at = now(), updated_by = v_actor;
    insert into public.treatment_aliases (alias, code, source, created_by)
    select distinct a, v_code, 'admin', v_actor
    from unnest(app_private.text_array(r.item -> 'aliases')) as a where btrim(a) <> ''
    on conflict (alias) do update set code = excluded.code, source = 'admin', created_by = excluded.created_by;
    get diagnostics v_n = row_count;
    v_aliases := v_aliases + v_n;
  end loop;
  perform app_private.audit('catalog_import', 'treatment', nullif(p_filename, ''),
    jsonb_build_object('added', v_added, 'updated', v_updated, 'aliases', v_aliases));
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'aliases', v_aliases);
end $$;

create or replace function public.upsert_doctor(
  p_id bigint, p_name text, p_color text default 'slate', p_sort_order int default 0, p_active boolean default true)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  perform app_private.require_perm('admin');
  if btrim(coalesce(p_name, '')) = '' then
    raise exception 'Name is required' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.doctors (name, color, sort_order, active)
    values (btrim(p_name), coalesce(p_color, 'slate'), coalesce(p_sort_order, 0), coalesce(p_active, true))
    returning id into v_id;
  else
    update public.doctors
       set name = btrim(p_name), color = coalesce(p_color, 'slate'), sort_order = coalesce(p_sort_order, 0),
           active = coalesce(p_active, true)
     where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'Doctor was not found' using errcode = 'P0002';
    end if;
  end if;
  perform app_private.audit('doctor_upsert', 'doctor', v_id::text,
    jsonb_build_object('name', p_name, 'color', p_color, 'active', p_active));
  return v_id;
end $$;

create or replace function public.update_settings(p_settings jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_perm('admin');
  update public.app_settings
     set settings = coalesce(p_settings, '{}'::jsonb), updated_at = now(), updated_by = (select auth.uid())
   where id;
  perform app_private.audit('settings_update', 'settings', 'recon', p_settings);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Write API: staff accounts (the auth user itself is created server-side with the secret key)
-- ---------------------------------------------------------------------------------------------

-- First run only: the very first account becomes the admin. Callable with the secret key only.
create or replace function public.claim_first_admin(p_user_id uuid, p_email text, p_full_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles where role = 'admin' and active) then
    raise exception 'An admin already exists' using errcode = '42501';
  end if;
  insert into public.profiles (id, email, full_name, role, active)
  values (p_user_id, p_email, coalesce(p_full_name, ''), 'admin', true)
  on conflict (id) do update set role = 'admin', active = true, full_name = excluded.full_name, updated_at = now();
  perform app_private.audit('admin_claimed', 'user', p_user_id::text, jsonb_build_object('email', p_email),
                            'system', p_user_id);
end $$;

create or replace function public.admin_upsert_profile(
  p_user_id uuid, p_email text, p_full_name text, p_role text, p_active boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old public.profiles%rowtype;
begin
  perform app_private.require_perm('admin');
  if p_role not in ('admin', 'mj', 'cs', 'viewer') then
    raise exception 'Unknown role %', p_role using errcode = '22023';
  end if;
  select * into v_old from public.profiles where id = p_user_id;
  -- Never leave the app without an active admin.
  if v_old.id is not null and v_old.role = 'admin' and v_old.active
     and (p_role <> 'admin' or not coalesce(p_active, true))
     and (select count(*) from public.profiles where role = 'admin' and active) <= 1 then
    raise exception 'This is the last active admin. Make another admin first.' using errcode = '22023';
  end if;
  insert into public.profiles (id, email, full_name, role, active, created_by)
  values (p_user_id, p_email, coalesce(p_full_name, ''), p_role, coalesce(p_active, true), (select auth.uid()))
  on conflict (id) do update set
    email = excluded.email, full_name = excluded.full_name, role = excluded.role,
    active = excluded.active, updated_at = now();
  perform app_private.audit(case when v_old.id is null then 'user_add' else 'user_update' end, 'user',
    p_user_id::text,
    jsonb_build_object('email', p_email, 'name', p_full_name, 'role', p_role, 'active', coalesce(p_active, true),
                       'was', case when v_old.id is null then null
                                   else jsonb_build_object('role', v_old.role, 'active', v_old.active) end));
end $$;

create or replace function public.log_ai_call(
  p_kind text, p_model text, p_input_tokens int, p_output_tokens int, p_cache_read_tokens int,
  p_duration_ms int, p_ok boolean, p_error text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select app_private.current_role()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.ai_calls (actor, kind, model, input_tokens, output_tokens, cache_read_tokens, duration_ms, ok, error)
  values ((select auth.uid()), p_kind, coalesce(p_model, ''), coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
          coalesce(p_cache_read_tokens, 0), coalesce(p_duration_ms, 0), coalesce(p_ok, true), left(coalesce(p_error, ''), 500));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Row-level security: read-only for active staff
-- ---------------------------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.doctors enable row level security;
alter table public.treatments enable row level security;
alter table public.treatment_aliases enable row level security;
alter table public.appointments enable row level security;
alter table public.appointment_items enable row level security;
alter table public.do_uploads enable row level security;
alter table public.do_lines enable row level security;
alter table public.resolutions enable row level security;
alter table public.audit_log enable row level security;
alter table public.ai_calls enable row level security;
alter table public.app_settings enable row level security;

create policy "staff read profiles" on public.profiles for select to authenticated
  using ((select app_private.current_role()) is not null or id = (select auth.uid()));
create policy "staff read doctors" on public.doctors for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read treatments" on public.treatments for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read aliases" on public.treatment_aliases for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read appointments" on public.appointments for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read appointment items" on public.appointment_items for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read do uploads" on public.do_uploads for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read do lines" on public.do_lines for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read resolutions" on public.resolutions for select to authenticated
  using ((select app_private.current_role()) is not null);
create policy "staff read settings" on public.app_settings for select to authenticated
  using ((select app_private.current_role()) is not null);
-- Account and settings changes are visible to admins only; operational history to all staff.
create policy "staff read audit log" on public.audit_log for select to authenticated
  using ((select app_private.current_role()) = 'admin'
         or ((select app_private.current_role()) is not null
             and coalesce(entity, '') not in ('user', 'settings')));
create policy "admin read ai calls" on public.ai_calls for select to authenticated
  using ((select app_private.current_role()) = 'admin');

-- ---------------------------------------------------------------------------------------------
-- Grants: nothing for anon; column-scoped SELECT for signed-in staff; writes only via functions
-- ---------------------------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

grant select on public.profiles, public.doctors, public.treatments, public.treatment_aliases,
  public.appointment_items, public.do_uploads, public.do_lines, public.resolutions, public.audit_log,
  public.ai_calls, public.app_settings to authenticated;

-- Everything except the full NRIC.
grant select (
  id, appt_date, time_text, time_start, customer_name, customer_key, alt_names, nric_masked, member_code,
  doctor, list_doctor, room, room_staff, agent, tags, doc_refs, package_text, treatment_text, remarks,
  status, status_source, needs_review, review_notes, source, source_key, sheet_ref, raw_text, created_via,
  created_by, created_at, updated_via, updated_by, updated_at, deleted_at
) on public.appointments to authenticated;

grant usage on schema app_private to authenticated, service_role;
revoke execute on all functions in schema app_private from public, anon, authenticated;
grant execute on function app_private.current_role(), app_private.has_perm(text) to authenticated, service_role;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
-- Functions added by later migrations must not be callable by signed-out visitors either.
-- (PUBLIC's EXECUTE on new functions is a global default, so it is removed globally for this role.)
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;

-- Live schedule: the app listens for appointment changes and refreshes the board.
alter publication supabase_realtime add table public.appointments;

-- ---------------------------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------------------------

insert into public.doctors (name, color, sort_order) values
  ('Dr Ryan', 'sky', 1),
  ('Dr Tong', 'teal', 2),
  ('Dr Chang', 'violet', 3),
  ('Dr Goh', 'amber', 4),
  ('Nurse', 'rose', 5);
