-- The per-DO export ('DOListing', December 2026 onwards): one row per DO, with the bill in "Ref No".
--
-- A bill (doc_no) now has one DO per visit, and an export usually covers only some dates. The import used to
-- treat the bill as the document: uploading the 6th-12th would have removed the same bill's DO of the 1st as
-- "a line the document no longer has". The document is now the DO number when the line has one, and the bill
-- when it does not (the older 'Issue DO Listing' export), so each layout replaces only its own documents.
-- The document count of an upload follows the same rule.
--
-- Do not upload both exports for the same dates: they describe the same deliveries twice.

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
  select count(*), count(distinct coalesce(i.do_no, i.doc_no)), min(i.trxn_date), max(i.trxn_date)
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
     where coalesce(d.do_no, d.doc_no) in (
             select distinct coalesce(i.do_no, i.doc_no) from app_private.do_lines_from_json(p_lines) i)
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
