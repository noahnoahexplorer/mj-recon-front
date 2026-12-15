"""Dump what the Telegram bot's Python engine produces for the sample workbooks.

The TypeScript engine in src/lib/engine is a port of that code. tests/engine/parity.test.ts replays the same
inputs through the port and asserts the output is identical to this reference.

Run it with the bot's own interpreter (it needs the bot's dependencies):

    D:\\Projects\\mj-recon-bot\\.venv\\Scripts\\python.exe scripts/parity/dump_reference.py ^
        --bot D:\\Projects\\mj-recon-bot --catalog catalog/treatments.csv ^
        --appt "catalog/Oct 2026.xlsx" --do catalog/IssueDOListing.xlsx --out .parity/reference.json

The output contains patient names and NRICs. It is git-ignored; never copy it anywhere else.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from dataclasses import asdict, replace
from datetime import date, datetime, time
from pathlib import Path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bot", required=True, help="folder of the mj-recon-bot project")
    ap.add_argument("--catalog", required=True, help="treatments.csv to seed the catalog from")
    ap.add_argument("--appt", required=True, help="appointment workbook (.xlsx)")
    ap.add_argument("--do", required=True, dest="do_path", help="Issue DO Listing (.xlsx)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--start", default="2026-10-01")
    ap.add_argument("--end", default="2026-10-31")
    args = ap.parse_args()

    sys.path.insert(0, str(Path(args.bot).resolve()))

    import openpyxl
    import rapidfuzz
    from rapidfuzz import fuzz

    from app import appt_parser as AP
    from app import recon as R
    from app import report as RP
    from app import textnorm as T
    from app.catalog import norm_alias
    from app.config import Settings
    from app.db import Database
    from app.do_parser import parse_do_listing
    from app.services import Services

    appt_path, do_path = Path(args.appt), Path(args.do_path)
    start, end = date.fromisoformat(args.start), date.fromisoformat(args.end)
    now = datetime(2026, 11, 1, 9, 0, 0)

    settings = Settings()
    db = Database(":memory:")
    svc = Services(db, settings, catalog_csv=Path(args.catalog))
    svc.seed_catalog()
    cat = svc.catalog()

    def d2s(v):
        return v.isoformat() if v is not None else None

    out: dict = {
        "meta": {
            "python": sys.version.split()[0],
            "rapidfuzz": rapidfuzz.__version__,
            "openpyxl": openpyxl.__version__,
            "appt_file": appt_path.name,
            "do_file": do_path.name,
            "start": args.start,
            "end": args.end,
            "now": now.isoformat(),
        }
    }

    # ------------------------------------------------------------------ catalog
    out["catalog"] = {
        "treatments": [
            {
                "code": t.code, "name": t.name, "category": t.category, "requires_do": t.requires_do,
                "product_codes": list(t.product_codes), "related_product_codes": list(t.related_product_codes),
                "active": t.active, "notes": t.notes,
            }
            for t in cat.treatments.values()
        ],
        "aliases": [[a, c] for a, c in cat.aliases.items()],
        "vocab": cat.vocab,
        "max_alias_tokens": cat.max_alias_tokens,
        "product_index": {k: v for k, v in cat.product_index.items()},
        "describe_for_prompt": cat.describe_for_prompt(),
    }

    # ------------------------------------------------------------------ raw cells (what openpyxl hands the parsers)
    def raw_cells(path: Path) -> list[dict]:
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        sheets = []
        try:
            for ws in wb.worksheets:
                cells = []
                n_rows = 0
                for r, row in enumerate(ws.iter_rows(values_only=True)):
                    n_rows = r + 1
                    for c, v in enumerate(row):
                        if v is None:
                            continue
                        kind = type(v).__name__
                        if isinstance(v, (datetime, date, time)):
                            kind = "datetime"
                        cells.append([r, c, kind, str(v)])
                sheets.append({"title": ws.title, "state": getattr(ws, "sheet_state", "visible"), "rows": n_rows, "cells": cells})
        finally:
            wb.close()
        return sheets

    out["raw_cells"] = {"appt": raw_cells(appt_path), "do": raw_cells(do_path)}

    # ------------------------------------------------------------------ parsers
    def item_dict(i) -> dict:
        return {"code": i.code, "raw": i.raw, "session_no": i.session_no, "session_total": i.session_total,
                "note": i.note, "fuzzy": i.fuzzy, "from_remarks": i.from_remarks}

    def appt_dict(p) -> dict:
        d = asdict(p)
        d["appt_date"] = d2s(p.appt_date)
        d["items"] = [item_dict(i) for i in p.items]
        return d

    imp = AP.import_workbook(appt_path, cat, settings, filename=appt_path.name)
    out["appt_import"] = {
        "year": imp.year, "month": imp.month, "dates": [d2s(d) for d in imp.dates], "notes": imp.notes,
        "warnings": imp.warnings, "appointments": [appt_dict(p) for p in imp.appointments],
    }
    listing = parse_do_listing(do_path)
    out["do_listing"] = {
        "header_row": listing.header_row, "title": listing.title, "doc_count": listing.doc_count,
        "date_min": d2s(listing.date_min), "date_max": d2s(listing.date_max), "warnings": listing.warnings,
        "lines": [
            {
                "doc_no": ln.doc_no, "member_code": ln.member_code, "customer_name": ln.customer_name,
                "customer_key": ln.customer_key, "trxn_date": d2s(ln.trxn_date), "product_code": ln.product_code,
                "product_name": ln.product_name, "qty_delivered": ln.qty_delivered, "qty_left": ln.qty_left,
                "foc_delivered": ln.foc_delivered, "foc_left": ln.foc_left, "delivery_status": ln.delivery_status,
                "do_no": ln.do_no, "line_key": ln.line_key, "row": ln.row,
            }
            for ln in listing.lines
        ],
    }

    # ------------------------------------------------------------------ load through the bot's own services
    r1 = svc.import_appointment_workbook(appt_path, appt_path.name, 1)
    r2 = svc.import_do_listing(do_path, do_path.name, 1)
    out["import_summary"] = {
        "appt": {k: r1[k] for k in ("inserted", "updated", "unchanged", "removed", "review", "total", "year", "month")},
        "do": {k: (d2s(r2[k]) if k.startswith("date") else r2[k]) for k in
               ("lines", "docs", "date_min", "date_max", "inserted", "updated", "removed", "statuses")},
    }

    def rappt_dict(a) -> dict:
        d = asdict(a)
        d["appt_date"] = d2s(a.appt_date)
        return d

    def rline_dict(ln) -> dict:
        d = asdict(ln)
        d["trxn_date"] = d2s(ln.trxn_date)
        d.pop("remaining_delivered", None)
        d.pop("remaining_pending", None)
        return d

    def load():
        return svc.load_recon_inputs(start, end)

    appts, items, lines, _res = load()
    cov = svc.coverage()
    out["inputs"] = {
        "appts": [rappt_dict(a) for a in appts],
        "items": [
            {"id": it.id, "appt_id": it.appt.id, "code": it.code, "raw": it.raw, "session_no": it.session_no,
             "session_total": it.session_total, "from_remarks": it.from_remarks}
            for it in items
        ],
        "lines": [rline_dict(ln) for ln in lines],
        "coverage": {"intervals": [[d2s(a), d2s(b)] for a, b in cov.intervals], "last_upload_file": cov.last_upload_file},
        "source_keys": {str(r["id"]): r["source_key"] for r in db.query("SELECT id, source_key FROM appointments")},
    }

    # ------------------------------------------------------------------ recon scenarios
    def res_dict(r) -> dict | None:
        if r is None:
            return None
        return {"target": r.target, "resolution": r.resolution, "appointment_id": r.appointment_id,
                "treatment_code": r.treatment_code, "do_line_key": r.do_line_key, "note": r.note}

    def dump_result(res) -> dict:
        rows = RP.flat_rows(res, cat)

        def cell(v):
            return d2s(v) if isinstance(v, (date, datetime)) else v

        sheets = {
            "To check": [x for x in rows if x.result in RP.PROBLEMS],
            "Tally OK": [x for x in rows if x.result == RP.TALLY],
            "Not checked": [x for x in rows if x.result == RP.NOT_CHECKED],
        }
        return {
            "items": [
                {
                    "appt_id": r.item.appt.id, "item_id": r.item.id, "code": r.item.code, "status": r.status,
                    "group": r.group, "reason": r.reason, "line_key": r.line.line_key if r.line else None,
                    "lag_days": r.lag_days, "score": r.score, "hints": r.hints, "due_date": d2s(r.due_date),
                    "suggestion": r.suggestion, "resolution": res_dict(r.resolution), "session": r.item.session,
                }
                for r in res.items
            ],
            "lines": [
                {"line_key": lr.line.line_key, "status": lr.status, "units": lr.units, "kind": lr.kind,
                 "reason": lr.reason, "group": lr.group, "resolution": res_dict(lr.resolution)}
                for lr in res.lines
            ],
            "appts": [a.id for a in res.appts],
            "counts": res.counts(),
            "by_doctor": res.by_doctor(),
            "by_treatment": res.by_treatment(cat),
            "action_items": [r.item.id for r in res.action_items],
            "waiting_items": [r.item.id for r in res.waiting_items],
            "review_items": [r.item.id for r in res.review_items],
            "review_lines": [[lr.line.line_key, lr.status] for lr in res.review_lines],
            "grace_days": res.grace_days,
            "flat_rows": [
                {"result": x.result, "remark": x.remark, "day": d2s(x.day),
                 "item_id": x.item.item.id if x.item else None, "line_key": x.line.line_key if x.line else None}
                for x in rows
            ],
            "recon_rows": {name: [[cell(v) for v in RP._recon_row(x, cat)] for x in xs] for name, xs in sheets.items()},
            "period_label": RP.period_label(res),
            "summary_text": RP.summary_text(res, cat),
        }

    def run(name, *, settings_over=None, resolutions=None, statuses=None, window=None, coverage=None) -> dict:
        s = replace(settings, **(settings_over or {}))
        a_, i_, l_, _ = load()
        for a in a_:
            if statuses and a.id in statuses:
                a.status = statuses[a.id]
        s_, e_ = window or (start, end)
        c_ = coverage if coverage is not None else svc.coverage()
        res = R.run_recon(appts=a_, items=i_, lines=l_, resolutions=resolutions or [], catalog=cat, settings=s,
                          start=s_, end=e_, coverage=c_, now=now)

        def jsonable(v):
            if isinstance(v, tuple):
                return [jsonable(x) for x in v]
            if isinstance(v, (date, datetime)):
                return v.isoformat()
            return v

        scenario = {
            "name": name,
            "start": d2s(s_), "end": d2s(e_),
            "settings": {k: jsonable(v) for k, v in (settings_over or {}).items()},
            "resolutions": [res_dict(r) for r in (resolutions or [])],
            "statuses": {str(k): v for k, v in (statuses or {}).items()},
            "coverage": {"intervals": [[d2s(a), d2s(b)] for a, b in c_.intervals]},
        }
        scenario.update(dump_result(res))
        return scenario, res

    scenarios = []
    base, base_res = run("default")
    scenarios.append(base)

    scenarios.append(run("grace 2 working days", settings_over={"do_grace_days": 2})[0])
    scenarios.append(run("grace 3 + holidays", settings_over={
        "do_grace_days": 3, "public_holidays": (date(2026, 10, 20), date(2026, 10, 31)), "business_weekdays": (0, 1, 2, 3, 4),
    })[0])

    def first(status, n=1, with_line=None):
        found = [r for r in base_res.items if r.status == status and (with_line is None or (r.line is not None) == with_line)]
        return found[:n]

    resolutions = []
    kinds = ["do_issued", "not_done", "foc", "other_outlet"]
    for k, r in zip(kinds, first(R.MISSING_DO, 4)):
        resolutions.append(R.Resolution("item", k, r.item.appt.id, r.item.code or "", None, f"note {k}", 1, "2026-11-01T00:00:00+00:00"))
    sug = first(R.SUGGESTED, 3)
    if sug:
        r = sug[0]
        resolutions.append(R.Resolution("item", "manual_match", r.item.appt.id, r.item.code or "", r.suggestion["line_key"]))
    if len(sug) > 1:
        r = sug[1]
        resolutions.append(R.Resolution("item", "reject_match", r.item.appt.id, r.item.code or "", r.suggestion["line_key"]))
    for st, k in ((R.POSSIBLE_DUP, "duplicate"), (R.OUT_OF_SCOPE, "other"), (R.NO_PRODUCT_MAP, "no_do_needed"),
                  (R.PENDING_DO, "do_issued"), (R.NO_DO_REQUIRED, "acknowledged"), (R.OTHER_OUTLET, "other_outlet"),
                  (R.MATCHED, "not_done"), (R.UNKNOWN_TREATMENT, "made_up_kind")):
        for r in first(st, 1):
            resolutions.append(R.Resolution("item", k, r.item.appt.id, r.item.code or "", None))
    do_only = [lr for lr in base_res.lines if lr.status == R.DO_NO_APPT]
    for lr in do_only[:2]:
        resolutions.append(R.Resolution("do_line", "acknowledged", None, None, lr.line.line_key))
    # cross pairing: a missing item manually matched to an unlinked line of a matching product
    used = {r.do_line_key for r in resolutions if r.do_line_key}
    for r in first(R.MISSING_DO, 40)[4:]:
        products = set(cat.products_for(r.item.code))
        pick = next((lr for lr in do_only if lr.line.product_code in products and lr.line.line_key not in used), None)
        if pick:
            resolutions.append(R.Resolution("item", "manual_match", r.item.appt.id, r.item.code or "", pick.line.line_key))
            used.add(pick.line.line_key)
            break
    scenarios.append(run("resolutions", resolutions=resolutions)[0])

    statuses = {}
    seen = set()
    cycle = ["no_show", "cancelled", "postponed", "done", "no_show", "cancelled"]
    for r in base_res.items:
        if r.status in (R.MATCHED, R.MATCHED_REF, R.MISSING_DO) and r.item.appt.id not in seen and len(statuses) < len(cycle):
            seen.add(r.item.appt.id)
            statuses[r.item.appt.id] = cycle[len(statuses)]
    scenarios.append(run("status changes", statuses=statuses)[0])

    scenarios.append(run("mid-month window", window=(date(2026, 10, 13), date(2026, 10, 17)))[0])
    scenarios.append(run("loose settings", settings_over={
        "name_strict": 96, "name_fuzzy": 60, "match_late_days": 3, "match_early_days_single": 2,
        "match_early_days_package": 30, "duplicate_window_days": 1, "out_of_scope_tags": (), "other_outlet_keywords": (),
    })[0])
    scenarios.append(run("no home prefix", settings_over={"home_doc_prefixes": ("NOPE",), "treatment_product_prefixes": ("HP",)})[0])
    scenarios.append(run("no coverage", coverage=R.Coverage(intervals=[]))[0])
    scenarios.append(run("partial coverage", coverage=R.Coverage(intervals=[(date(2026, 10, 1), date(2026, 10, 10)), (date(2026, 10, 20), date(2026, 10, 24))]),
                         settings_over={"do_grace_days": 2})[0])
    out["scenarios"] = scenarios

    # ------------------------------------------------------------------ unit fixtures from the real text
    rng = random.Random(20261204)
    names = []
    for p in imp.appointments:
        names.append(p.customer_name)
        names.extend(p.alt_names)
    names.extend(ln.customer_name for ln in listing.lines)
    names = list(dict.fromkeys(n for n in names if n))
    units: dict = {}
    units["name_keys"] = [[n, T.name_key(n), T.name_variants(n)] for n in names]

    keys = list(dict.fromkeys(k for n in names for k in T.name_variants(n)))

    def mutate(s: str) -> str:
        toks = s.split()
        op = rng.randrange(6)
        if op == 0 and len(toks) > 1:
            rng.shuffle(toks)
        elif op == 1 and len(toks) > 1:
            toks.pop(rng.randrange(len(toks)))
        elif op == 2:
            i = rng.randrange(len(toks))
            t = toks[i]
            if len(t) > 2:
                j = rng.randrange(len(t))
                toks[i] = t[:j] + t[j + 1:]
        elif op == 3:
            i = rng.randrange(len(toks))
            t = toks[i]
            j = rng.randrange(len(t) + 1)
            toks[i] = t[:j] + rng.choice("AEIOUNGH") + t[j:]
        elif op == 4:
            toks.append(rng.choice(["TAN", "LIM", "BINTI", "NG", "A"]))
        else:
            toks = toks + toks[:1]
        return " ".join(toks)

    pairs = []
    for _ in range(2500):
        pairs.append((rng.choice(keys), rng.choice(keys)))
    for _ in range(2500):
        a = rng.choice(keys)
        pairs.append((a, mutate(a)))
    pairs += [("", "A"), ("A", ""), ("A B", "A B"), ("A  B", "B A"), ("TAN", "TAN AH KOW"), ("AH KOW TAN", "TAN AH KOW")]
    units["name_scores"] = [
        [a, b, fuzz.ratio(a, b), fuzz.token_sort_ratio(a, b), fuzz.token_set_ratio(a, b), T.name_score([a], [b])]
        for a, b in pairs
    ]

    toks = set()
    for w in cat.vocab:
        if len(w) < 4:
            continue
        for _ in range(4):
            op = rng.randrange(4)
            j = rng.randrange(len(w))
            if op == 0:
                toks.add(w[:j] + w[j + 1:])
            elif op == 1:
                toks.add(w[:j] + rng.choice("abcdefghijklmnopqrstuvwxyz") + w[j:])
            elif op == 2:
                toks.add(w[:j] + rng.choice("abcdefghijklmnopqrstuvwxyz") + w[j + 1:])
            elif j + 1 < len(w):
                toks.add(w[:j] + w[j + 1] + w[j] + w[j + 2:])
    units["correct_tokens"] = [[t, *cat._correct_token(t)] for t in sorted(toks)]

    time_texts = list(dict.fromkeys([p.time_text for p in imp.appointments] + [
        "10AM", "3pm", "1:30pm", "1-2pm", "09:30AM", "9.30am", "12pm", "330pm", "2pm+", "8:15AM", "11 -11:30am",
        "930AM", "2.30", "10am-", "2 to 3pm", "1 30pm", "1130am", "after Hs", "", "3 to 4pm", "12am", "0:30", "13:45",
        "7", "8", "24:00", "12.60", "1230", "10-11", "11am-1pm", "11-1pm", "9 a.m.", "4 P.M.", "2/3 3pm",
    ]))
    units["parse_time"] = [[t, T.parse_time(t)] for t in time_texts]

    def norm_dump(res) -> dict:
        return {"items": [item_dict(i) for i in res.items], "notes": res.notes}

    texts = []
    for p in imp.appointments:
        block = AP._block_fields(p.raw_text)
        texts.append((" ".join(block["treatment"]), " ".join(block["package"])))
        texts.append((p.treatment_text, p.package_text))
        texts.append((p.package_text, None))
        texts.append((p.remarks, None))
    texts += [(t, None) for t in [
        "Hepa +Aot 3/6", "fatty liver treatment (plaque + gluta) 3/6 &  Immune Booster 2/3", "AO NAD(no gluta)",
        "Immune booster + hepa + gluta", "IV Antioxidant (double gluta)", "R2 (2 gluta 2 ascorbic acid)(VIT D3 + TWINRIX",
        ".CHOLESTEROL DRIP +GLUTA (TAD) Vit D3 +HEP A", "Cholesterol drip + Gluthethione RM1960+350=2310",
        "AOT, 100m cell therapy+EXOSME ", "Allrgen Cpnsultation", "hepa + vita d3 + twinrix", "Hair Exosome",
        "Cellavie R3 infusion", "Cellavie Antioxidant", "shingles vaccine 2nd dose + AO HEPA ", "Hepa (HCS-261590)",
        "Vit C DRIP", "skinny drip", "Hydrafacial + AO", "KIV Immune Booster (if proceed to use 250mls for plaqx)",
        "NAD x2, AO 5th session; hepa (3/10) - botox", "without gluta, excl. nad + ao 7/6", "",
    ]]
    texts = list(dict.fromkeys(texts))
    units["normalize"] = [[t, e, norm_dump(cat.normalize(t, e))] for t, e in texts]
    units["remark_items"] = [[p.remarks, [item_dict(i) for i in cat.extract_remark_items(p.remarks)]]
                             for p in imp.appointments if p.remarks]
    alias_texts = list(dict.fromkeys([a for a, _ in cat.aliases.items()] + [t.name for t in cat.treatments.values()]
                                     + [t for t, _ in texts if t]))
    units["norm_alias"] = [[t, norm_alias(t)] for t in alias_texts]
    units["resolve_code"] = [[t, cat.resolve_code(t)] for t in alias_texts[:400]]

    raw_texts = [p.raw_text for p in imp.appointments]
    units["doc_refs"] = [[t, T.find_doc_refs(t, settings.home_doc_prefixes), T.find_doc_refs(t), T.find_member_codes(t),
                          T.strip_doc_refs(t)] for t in raw_texts]
    units["name_lines"] = []
    for t in raw_texts:
        line = t.replace("\r", "\n").split("\n")[0]
        units["name_lines"].append([line, AP.parse_name_line(line, cat)])
    short = []
    for sheet in out["raw_cells"]["appt"]:
        for _r, _c, _k, v in sheet["cells"]:
            if "\n" not in v.strip() and len(v) < 40:
                short.append(v)
    short = list(dict.fromkeys(short + ["VIP 3", "vip3", "VIP 2 sofa", "vip 10 bed / Mira", "Tresure", "treasure / sn siti", "LAB",
                                        "room 2", "Postponed", "cancelled", "Cancel", "postpones", "Aesthetic room", "", "  "]))
    units["parse_room"] = [[v, list(AP.parse_room(v))] for v in short]
    units["canonical_doctor"] = [[v, AP.canonical_doctor(v)] for v in short + [p.remarks for p in imp.appointments]]
    units["infer_attending"] = [[p.remarks, p.treatment_text, AP.infer_attending(p.remarks, p.treatment_text)]
                                for p in imp.appointments]
    units["blocks"] = [[t, {k: v for k, v in AP._block_fields(t).items()}] for t in raw_texts]
    units["mask_id"] = [[p.nric, T.mask_id(p.nric)] for p in imp.appointments if p.nric] + [
        [v, T.mask_id(v)] for v in ["", "123", "1234", "12345", "EK1234567", "900101 10 5678", "A-1"]]

    todays = [date(2026, 12, 3), date(2026, 12, 4), date(2026, 1, 1), date(2027, 2, 28), date(2026, 10, 31), date(2028, 2, 29)]
    exprs = [
        "today", "tdy", "tmr", "tomorrow", "ytd", "yesterday", "27/10", "27/10/2026", "27/10/26", "2026-10-27", "27.10", "27-10",
        "27 Oct", "27th oct", "oct 27", "Oct 27, 2026", "27 october 2026", "tue", "next tue", "next thursday", "fri", "sunday",
        "31/2", "0/5", "32/1", "5/13", "13/5", "1/1", "29/2", "sept 3", "3 sept", "mar", "june", "165", "abc", "",
        "week", "7d", "last7", "last 7 days", "lastweek", "last week", "thisweek", "this week", "month", "thismonth",
        "this month", "mtd", "lastmonth", "last month", "30d", "1 days", "0d", "2026-10", "2026-13", "oct", "oct 2026",
        "october", "dec", "jan", "1/10-15/10", "1/10 - 15/10", "1/10 to 15/10", "15/10 to 1/10", "1/10..15/10",
        "27 oct to 3 nov", "1/12-31/12", "1/12 - 31/12", "1/12 to 31/12", "next week", "next month", "nextweek", "nextmonth",
        "wk", "this wk", "next wk", "mth", "this mth", "next mth", "for this week", "in dec", "on 27/10", "today to tmr",
        "mon to fri", "2026-10-01 to 2026-10-31", "27/10/2026 - 28/10/2026", "1-5", "1.10-15.10",
    ]
    units["dates"] = [
        [e, t.isoformat(), d2s(T.parse_date_expr(e, t)),
         [d2s(x) for x in p] if (p := T.parse_period(e, t)) else None,
         [d2s(x) for x in p] if (p := T.parse_appt_period(e, t)) else None]
        for t in todays for e in exprs
    ]
    units["fmt_date"] = [[d.isoformat(), T.fmt_date(d), T.fmt_date(d, False), d.strftime("%d %b"), d.strftime("%a %d %b"),
                          d.strftime("%d-%m"), d.weekday()]
                         for d in [date(2026, 10, 1), date(2026, 1, 5), date(2024, 2, 29), date(1999, 12, 31), date(2030, 7, 14)]]
    titles = [s["title"] for s in out["raw_cells"]["appt"]] + [
        "111", "111 (Sun)", "111 (Mon)", "1101 (Mon)", "311", "31 (Sat)", "5", "1/10", "27.10 (Tue)", "27-10", "abc", "", " 0210  (Fri)",
        "2712 (Sun)", "112 (Tue)", "0112", "12 (Mon)", "3110(Sat)",
    ]
    units["sheet_dates"] = [[t, y, m, d2s(AP._sheet_date(t, y, m))] for t in titles for y in (2026, 2027) for m in range(1, 13)]
    files = ["Oct 2026.xlsx", "MJ Appointment 2026-11.xlsx", "appt_2026_3.xlsx", "December.xlsx", "book1.xlsx", "2027 jan (v2).xlsx",
             "C:\\\\data\\\\Sept 2026.xlsx", "/tmp/may.xlsx", "summary march 2026.final.xlsx", ".xlsx", "2026-10 MJ.xlsx", ""]
    units["ym_from_filename"] = [[f, list(AP._ym_from_filename(f))] for f in files]
    all_titles = [s["title"] for s in out["raw_cells"]["appt"]]
    units["infer_year_month"] = [[all_titles, hint, t.isoformat(), list(v) if (v := AP._infer_year_month(all_titles, hint, t)) else None]
                                 for hint in (None, 2026, 2027) for t in (date(2026, 12, 4), date(2027, 3, 1))]
    out["units"] = units

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=0, default=str), encoding="utf-8")
    c = base["counts"]
    flat = {}
    for x in base["flat_rows"]:
        flat[x["result"]] = flat.get(x["result"], 0) + 1
    print(f"wrote {out_path} ({out_path.stat().st_size // 1024} KB)")
    print("appointments:", len(imp.appointments), "| DO lines:", len(listing.lines), "| items:", len(base["items"]))
    print("flat rows:", flat)
    print("status counts:", c)
    print("scenarios:", [s["name"] for s in scenarios])


if __name__ == "__main__":
    main()
