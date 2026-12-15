"""Generate the synthetic parity fixtures (no patient data) from the Telegram bot's Python engine.

Writes into tests/engine/fixtures/:
    treatments.csv              the catalog the fixtures were generated with (frozen copy)
    synthetic-appointments.xlsx an appointment workbook in the MJ sheet layout, with awkward cases
    synthetic-do-listing.xlsx   an 'Issue DO Listing' with awkward cases
    synthetic-reference.json    what the Python engine makes of them + unit cases + random recon scenarios

tests/engine/synthetic-parity.test.ts replays everything through the TypeScript port and requires identical
output. Unlike the October sample these files are committed, so the parity check runs everywhere.

    D:\\Projects\\mj-recon-bot\\.venv\\Scripts\\python.exe scripts/parity/dump_synthetic.py ^
        --bot D:\\Projects\\mj-recon-bot --catalog catalog/treatments.csv --out tests/engine/fixtures

Every name in here is made up. The generator is seeded: the same bot code gives the same files.
"""

from __future__ import annotations

import argparse
import json
import random
import shutil
import sys
from dataclasses import asdict, replace
from datetime import date, datetime, timedelta
from pathlib import Path

SURNAMES = ["Tan", "Lim", "Lee", "Ng", "Wong", "Chan", "Ong", "Goh", "Teo", "Yap", "Chong", "Low", "Koh", "Ho", "Sim",
            "Chua", "Lau", "Foo", "Khoo", "Toh", "Gan", "Chai", "Hew", "Ooi", "Teoh"]
GIVEN = ["Wei Ming", "Siew Ling", "Kok Leong", "Mui Yen", "Chee Keong", "Hui Min", "Jia Hao", "Xin Yi", "Kah Wai", "Li Ting",
         "Boon Huat", "Pei Shan", "Yong Sheng", "Ai Ling", "Zhi Hao", "Shu Fen", "Kok Wee", "Kok King", "Boon Lik", "Su Lin"]
OTHERS = ["Ahmad Faizal bin Rahman", "Nurul Aina binti Hassan", "Siti Aminah bt Yusof", "Mohd Hafiz", "Rajesh a/l Kumar",
          "Priya a/p Suresh", "Sudarmono", "Kristi", "Victor", "Jenny", "Dato Seri Lim Kok Wah", "Datin Rose Ong",
          "Dr. Alan Foo", "Mdm Khoo", "Ho Wei", "Ho Wei Fu", "Li Na"]
NICK = ["Kristi", "Victor", "Jenny", "Kevin", "Amy", "Ben", "Hani", "Mira"]
CODES = ["AO", "AO", "HEPA", "HEPA", "NAD", "NAD", "CHOL", "PLAQX", "GLUTA", "VITC", "SKINNY", "AMINO", "IB", "VITD",
         "AESTHETIC", "BOTOX", "ELLANSE", "BLOOD_TEST", "B12", "EXOSOME", "ALLERGEN_CONSULT", "CONSULT", None]
RETAIL = [("SUPP001", "NTC PHOSCHOL PLUS"), ("SK0012", "SUNBLOCK SPF50"), ("MED778", "PANADOL")]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bot", required=True)
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    sys.path.insert(0, str(Path(args.bot).resolve()))

    import openpyxl
    import rapidfuzz
    from rapidfuzz import fuzz

    from app import appt_parser as AP
    from app import recon as R
    from app import report as RP
    from app import textnorm as T
    from app.catalog import Catalog, norm_alias
    from app.config import Settings
    from app.db import Database
    from app.do_parser import parse_do_listing
    from app.services import Services

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    catalog_copy = out_dir / "treatments.csv"
    shutil.copyfile(args.catalog, catalog_copy)
    cat = Catalog.from_csv(catalog_copy)
    settings = Settings()
    rng = random.Random(4127)

    def d2s(v):
        return v.isoformat() if v is not None else None

    def item_dict(i) -> dict:
        return {"code": i.code, "raw": i.raw, "session_no": i.session_no, "session_total": i.session_total,
                "note": i.note, "fuzzy": i.fuzzy, "from_remarks": i.from_remarks}

    def person() -> str:
        r = rng.random()
        if r < 0.2:
            return rng.choice(OTHERS)
        return f"{rng.choice(SURNAMES)} {rng.choice(GIVEN)}"

    def mutate(s: str) -> str:
        toks = s.split()
        op = rng.randrange(8)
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
            toks[i] = t[:j] + rng.choice("aeiounghAEIOU") + t[j:]
        elif op == 4:
            toks.append(rng.choice(["Tan", "Lim", "binti", "Ng", "A", "(MJO)", "@ " + rng.choice(NICK)]))
        elif op == 5:
            toks = toks + toks[:1]
        elif op == 6:
            toks.insert(0, rng.choice(["Dato", "Dr.", "Mdm", "Datin Seri", "Mr"]))
        else:
            toks = [t.upper() for t in toks]
        return " ".join(toks)

    out: dict = {"meta": {"python": sys.version.split()[0], "rapidfuzz": rapidfuzz.__version__, "openpyxl": openpyxl.__version__}}
    units: dict = {}

    # ------------------------------------------------------------------ names and scores
    names = list(dict.fromkeys([person() for _ in range(160)] + OTHERS))
    decorated = names + [mutate(n) for n in names] + [
        "TAN AH KOW @TAN AH HOCK (MJO)", "Rahman bin Salleh", "Dato Seri Lim kok wah (MJO)", "Lee (staff) Mei (x (y))",
        "  ", "@", "A/P Devi", "Ng @ ", "O'Brien-Smith Jr.", "陈 Wei", "Müller Öz", "LIM  KOK\tWAH", "(only brackets)",
    ]
    units["name_keys"] = [[n, T.name_key(n), T.name_variants(n), T.name_variants(n, [mutate(n), "Alt Name"])] for n in decorated]
    keys = list(dict.fromkeys(k for n in decorated for k in T.name_variants(n)))
    pairs = [(rng.choice(keys), rng.choice(keys)) for _ in range(500)]
    for _ in range(1300):
        a = rng.choice(keys)
        pairs.append((a, T.name_key(mutate(a)) or a))
    pairs += [("", "A"), ("A", ""), ("A B", "A B"), ("A  B", "B A"), ("TAN", "TAN AH KOW"), ("AH KOW TAN", "TAN AH KOW"),
              ("A B C", "A B D"), ("AB", "BA"), ("X", "Y"), ("LEE LEE", "LEE"), ("A A B", "B A")]
    units["name_scores"] = [[a, b, fuzz.ratio(a, b), fuzz.token_sort_ratio(a, b), fuzz.token_set_ratio(a, b), T.name_score([a], [b])]
                            for a, b in pairs]
    units["name_scores_multi"] = []
    for _ in range(150):
        ka = T.name_variants(rng.choice(decorated), [rng.choice(names)])
        kb = T.name_variants(rng.choice(decorated))
        units["name_scores_multi"].append([ka, kb, T.name_score(ka, kb)])

    toks = set()
    for w in cat.vocab:
        if len(w) < 4:
            continue
        for _ in range(5):
            t = w
            for _e in range(rng.choice([1, 1, 2, 2, 3])):
                op = rng.randrange(4)
                j = rng.randrange(len(t))
                if op == 0 and len(t) > 3:
                    t = t[:j] + t[j + 1:]
                elif op == 1:
                    t = t[:j] + rng.choice("abcdefghijklmnopqrstuvwxyz") + t[j:]
                elif op == 2:
                    t = t[:j] + rng.choice("abcdefghijklmnopqrstuvwxyz") + t[j + 1:]
                elif j + 1 < len(t):
                    t = t[:j] + t[j + 1] + t[j] + t[j + 2:]
            toks.add(t)
    # ... and typos that land close to the 85% cutoff, on both sides
    near = set()
    long_words = [w for w in cat.vocab if len(w) >= 7]
    for _ in range(60000):
        if len(near) >= 160:
            break
        t = rng.choice(long_words)
        for _e in range(rng.choice([2, 3, 3, 4])):
            j = rng.randrange(len(t))
            t = rng.choice([t[:j] + t[j + 1:], t[:j] + rng.choice("abcdefghijklmnopqrstuvwxyz") + t[j:]]) if len(t) > 4 else t
        if t in cat.vocab or len(t) < 5:
            continue
        best = max(fuzz.ratio(t, v) for v in cat.vocab)
        if 82.5 <= best <= 87.5:
            near.add(t)
    toks |= near
    units["correct_tokens"] = [[t, *cat._correct_token(t)] for t in sorted(toks)]

    # ------------------------------------------------------------------ times, dates, refs
    times = ["10AM", "3pm", "1:30pm", "1-2pm", "09:30AM", "9.30am", "12pm", "330pm", "2pm+", "8:15AM", "11 -11:30am", "930AM",
             "2.30", "10am-", "2 to 3pm", "1 30pm", "1130am", "after Hs", "", "3 to 4pm", "12am", "0:30", "13:45", "7", "8",
             "24:00", "12.60", "1230", "10-11", "11am-1pm", "11-1pm", "9 a.m.", "4 P.M.", "2/3 3pm", "noon", "5.5pm", "1:5pm",
             "12:00 pm", "12:00am", "00:15", "23:59", "1.30 - 2.30pm", "11.30-12.30pm", "10 to 11.30am", "8pm-9pm", "７pm"]
    for _ in range(260):
        h, m = rng.randrange(0, 25), rng.choice([0, 0, 15, 30, 45, 5, 59, 60])
        sep = rng.choice([":", ".", " ", ""])
        ampm = rng.choice(["am", "pm", "AM", "PM", "", "", " pm", " a.m.", "p.m."])
        t = f"{h}{sep}{m:02d}{ampm}" if rng.random() < 0.7 else f"{h}{ampm}"
        if rng.random() < 0.3:
            t = f"{t} {rng.choice(['-', 'to', '- ', ' -'])} {rng.randrange(1, 13)}{rng.choice(['pm', 'am', '', ':30pm'])}"
        times.append(t)
    times = list(dict.fromkeys(times))
    units["parse_time"] = [[t, T.parse_time(t)] for t in times]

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
        "mon to fri", "2026-10-01 to 2026-10-31", "27/10/2026 - 28/10/2026", "1-5", "1.10-15.10", "27/10/202", "1/1/0000",
        "the 3rd of may", "may 3rd 2027", "next monday", "TODAY", " Tmr ", "2026-2-30", "12/12/12", "3 mar 2027 – 5 mar 2027",
    ]
    units["dates"] = [
        [e, t.isoformat(), d2s(T.parse_date_expr(e, t)),
         [d2s(x) for x in p] if (p := T.parse_period(e, t)) else None,
         [d2s(x) for x in p] if (p := T.parse_appt_period(e, t)) else None]
        for t in todays for e in exprs
    ]
    units["fmt_date"] = [[d.isoformat(), T.fmt_date(d), T.fmt_date(d, False), d.strftime("%d %b"), d.strftime("%a %d %b"),
                          d.strftime("%d-%m"), d.weekday()]
                         for d in [date(2026, 10, 1), date(2026, 1, 5), date(2024, 2, 29), date(1999, 12, 31), date(2030, 7, 14),
                                   date(1, 1, 1), date(9999, 12, 31), date(1900, 3, 1), date(2100, 2, 28)]]
    any_dates = ["27-10-2026", "27/10/2026", "27.10.2026", "2026-10-27", "2026-10-27 00:00:00", "2026-10-27T08:00", " 1-2-2027 ",
                 "31-02-2026", "2026/10/27", "27-10-26", "", "soon", "45000"]
    units["parse_any_date"] = [[v, d2s(T.parse_any_date(v))] for v in any_dates]

    def ref() -> str:
        return rng.choice([
            f"HSCMW-KPMG-DO{rng.randrange(1000, 2000):05d}", f"AO-HSCMW-KPMG-DO{rng.randrange(1000, 2000):05d}",
            f"MJM-HQ-CB{rng.randrange(100, 999):05d}", f"HSC(MW)-OCCB{rng.randrange(100, 999):05d}", f"IV/1/{rng.randrange(1, 9999):06d}",
            f"HCS-{rng.randrange(100000, 999999)}", f"hscmw-kpmg-rn{rng.randrange(1, 999):05d}", f"MY{rng.randrange(10**7, 10**8)}",
            f"{rng.randrange(10**12, 10**13)}", f"{rng.randrange(100000, 999999)}-{rng.randrange(10, 99)}-{rng.randrange(1000, 9999)}",
            "IGF-1", "CT-DNA", "JHB-OC-D000217", "MWKL-CB0042", "X-1234", "AB-12",
        ])

    ref_texts = [" ".join(ref() for _ in range(rng.randrange(1, 5))) for _ in range(120)]
    ref_texts += ["Package: AO-HSCMW-KPMG-DO01706 MJM-HQ-D000217 HSC(MW)-OCCB00404 IV/1/000989 HCS-261590 900101-10-5678 MY12345678 IGF-1 CT-DNA",
                  "", "no refs here", "(HSCMW-KPMG-DO01733)", "xHSCMW-KPMG-DO01733", "HSCMW-KPMG-DO01733x", "HSCMW-KPMG-DO01733,HSCMW-KPMG-DO01733"]
    units["doc_refs"] = [[t, T.find_doc_refs(t, settings.home_doc_prefixes), T.find_doc_refs(t), T.find_member_codes(t),
                          T.strip_doc_refs(t), [T.is_home_ref(r, settings.home_doc_prefixes) for r in T.find_doc_refs(t)]] for t in ref_texts]
    ids = ["", "123", "1234", "12345", "EK1234567", "900101 10 5678", "A-1", "900101-10-5678", "A12345678", " 900101-14-1234 "]
    units["mask_id"] = [[v, T.mask_id(v)] for v in ids]
    units["nric"] = [[t, [m.group(0) for m in T.NRIC_RE.finditer(t)]] for t in ref_texts[:60] + ["ic 900101105678.", "9001011412345", "a900101-14-1234"]]

    # ------------------------------------------------------------------ treatment text
    aliases = list(cat.aliases)
    fillers = ["drip", "iv", "inj", "x2", "2 vials", "(TAD)", "under tresure", "for package", "250mls", "session", "pls proceed",
               "hydrafacial", "laser", "?", "tbc", "new", "RM350", "RM1,960+350=2310", "f2f", "follow up"]

    def typo(w: str) -> str:
        if len(w) < 5 or rng.random() < 0.6:
            return w
        j = rng.randrange(1, len(w))
        return rng.choice([w[:j] + w[j + 1:], w[:j] + rng.choice("aeiou") + w[j:], w[:j - 1] + w[j] + w[j - 1] + w[j + 1:] if j < len(w) else w])

    def treatment_text() -> str:
        parts = []
        for _ in range(rng.choice([1, 1, 2, 2, 3, 4])):
            a = " ".join(typo(w) for w in rng.choice(aliases).split())
            a = rng.choice([a, a.upper(), a.title(), a])
            r = rng.random()
            if r < 0.15:
                a += f" {rng.randrange(1, 7)}/{rng.randrange(1, 11)}"
            elif r < 0.22:
                a += f" ({rng.randrange(1, 6)}{rng.choice(['st', 'nd', 'rd', 'th'])} {rng.choice(['dose', 'session', ''])})"
            elif r < 0.30:
                a += " " + rng.choice(fillers)
            elif r < 0.35:
                a = rng.choice(["no ", "without ", "w/o ", "excl. ", "KIV ", "double "]) + a
            elif r < 0.40:
                a = f"({a})"
            elif r < 0.44:
                a += " " + ref()
            parts.append(a)
        text = ""
        for i, p in enumerate(parts):
            text += p if i == 0 else rng.choice([" + ", " +", "+", ", ", " & ", " / ", " ", "\n", "; ", " - ", " and ", " ("]) + p
        if rng.random() < 0.1:
            text = rng.choice([".", "- ", "* "]) + text
        return text

    texts = [(treatment_text(), rng.choice([None, None, "HSCMW-KPMG-DO01700", "pkg 2/6", "(3/10) under tresure", "4/3"])) for _ in range(420)]
    texts += [(t, None) for t in [
        "Hepa +Aot 3/6", "fatty liver treatment (plaque + gluta) 3/6 &  Immune Booster 2/3", "AO NAD(no gluta)",
        "Immune booster + hepa + gluta", "IV Antioxidant (double gluta)", "R2 (2 gluta 2 ascorbic acid)(VIT D3 + TWINRIX",
        ".CHOLESTEROL DRIP +GLUTA (TAD) Vit D3 +HEP A", "Cholesterol drip + Gluthethione RM1960+350=2310",
        "AOT, 100m cell therapy+EXOSME ", "Allrgen Cpnsultation", "hepa + vita d3 + twinrix", "Hair Exosome",
        "Cellavie R3 infusion", "Cellavie Antioxidant", "shingles vaccine 2nd dose + AO HEPA ", "Hepa (HCS-261590)",
        "Vit C DRIP", "skinny drip", "Hydrafacial + AO", "KIV Immune Booster (if proceed to use 250mls for plaqx)",
        "NAD x2, AO 5th session; hepa (3/10) - botox", "without gluta, excl. nad + ao 7/6", "", "   ", "AO + gluta + NAD, no gluta",
        "r2 inj (2 gluta", "R2", "double gluta tad", "AO 0/6", "AO 7/6", "AO 3 / 6 + NAD 2 / 2 + hepa", "ao.nad.hepa", "ao 1.5 hepa",
        "vitamin c", "vitamins d3", "vit.c", "vita d", "stem cells 100M", "nk-cells", "ct-dna", "igf-1", "hep  a", "hep-a", "hepa",
    ]]
    texts = list(dict.fromkeys(texts))
    units["normalize"] = []
    for t, e in texts:
        r = cat.normalize(t, e)
        units["normalize"].append([t, e, {"items": [item_dict(i) for i in r.items], "notes": r.notes}])
    remark_texts = ["Dr Chang, add on CT-DNA test", "Liver Elasto(self pay collect payment", "KIV Immune Booster (if proceed to use 250mls for plaqx)",
                    "add-on: NAD + gluta. collect RM350", "done exosome by dr ryan", "EXOSOME DONE BY DR RYAN", "b12 done by SN Siti", "hepa self pay",
                    "cannulation by Dr Chang", "add on", "done", "vit d3 (self-pay)", "add on vit c; done b12, twinrix", "*Dr Goh* add on botox*"]
    remark_texts += [f"{rng.choice(['add on', 'done', 'Add-On:', 'pls add on'])} {treatment_text()}" for _ in range(40)]
    units["remark_items"] = [[t, [item_dict(i) for i in cat.extract_remark_items(t)], [item_dict(i) for i in cat.extract_remark_items(t, {"NAD", "AO"})]]
                             for t in remark_texts]
    alias_texts = list(dict.fromkeys(aliases + [t.name for t in cat.treatments.values()] + list(cat.treatments) + [t for t, _ in texts[:150] if t]))
    units["norm_alias"] = [[t, norm_alias(t)] for t in alias_texts]
    units["resolve_code"] = [[t, cat.resolve_code(t)] for t in alias_texts]
    units["catalog"] = {
        "aliases": [[a, c] for a, c in cat.aliases.items()], "vocab": cat.vocab, "max_alias_tokens": cat.max_alias_tokens,
        "product_index": cat.product_index, "describe_for_prompt": cat.describe_for_prompt(),
        "treatment_for_product": [[p, cat.treatment_for_product(p)] for p in ["HP1030", "hp1016", "HSS048", "TT1001", "NOPE", "", None]],
    }

    # ------------------------------------------------------------------ rooms, doctors, name lines, blocks
    rooms = ["VIP 3", "vip3", "VIP 2 sofa", "vip 10 bed / Mira", "Tresure", "treasure / sn siti", "LAB", "room 2", "Postponed", "cancelled",
             "Cancel", "postpones", "Aesthetic room", "", "  ", "VIP3/", "vip 03", "VIP 4 SOFA/ Hani / x", "Room12", "lab / ", "tresure room",
             "VIP", "3", "cancelled by client", "POSTPONED", "vip 2 bed", "Treasure"]
    units["parse_room"] = [[v, list(AP.parse_room(v))] for v in rooms]
    doctors = ["Dr Tong's (on medical leave)", "DR.CHANG", "doc goh", "SN Sitti", "Nurse", "Dr Ryan's", "dr: ryan", "Doctor Tong", "Dr Tonk",
               "Dr Chan", "dr chng", "Dr Lim", "tong", "ryann", "Dr", "", "staff nurse", "Dr. Goh / Nurse", "sister siti", "DR GOH (AM only)",
               "Room", "doctor doctor ryan", "Dr Rayan", "drgoh", "chang"]
    units["canonical_doctor"] = [[v, AP.canonical_doctor(v)] for v in doctors]
    attend = [("cannulation by Dr Chang", ""), ("*Dr Goh*", ""), ("SN SITTI", ""), ("EXOSOME DONE BY DR RYAN", ""), ("done by dr ryan, see Dr Tong", ""),
              ("", "AO by doc goh"), ("by siti", ""), ("by SN siti", ""), ("staff nurse to do", ""), ("dr.chang", ""), ("doctor  ryan", ""),
              ("drtong", ""), ("no doctor", ""), ("", ""), ("Dr Tongs", ""), ("sn. siti / Dr Goh", "")]
    units["infer_attending"] = [[r, t, AP.infer_attending(r, t)] for r, t in attend]

    def name_line() -> str:
        n = person()
        bits = [n]
        r = rng.random()
        if r < 0.2:
            bits.append("(MJO)")
        elif r < 0.3:
            bits.append(rng.choice(["(staff)", "(Staff - HQ)", "(FOC)", "(FOC - amy)", "(foc: amy/ben)"]))
        elif r < 0.5:
            bits.append(f"({rng.choice(NICK).lower()})")
        elif r < 0.56:
            bits.append(f"({person()})")
        elif r < 0.62:
            bits.append(f"@ {person()}")
        elif r < 0.68:
            bits.append(f"- client {rng.choice(['AO', 'hepa drip', 'NAD 2/6', ''])}")
        elif r < 0.74:
            bits.append(f"- {rng.choice(['AO', 'NAD', 'botox', 'hydrafacial', 'KL'])}")
        elif r < 0.80:
            bits.append(ref())
        elif r < 0.84:
            bits.append("MJO")
        line = " ".join(bits)
        if rng.random() < 0.7:
            line = f"{rng.randrange(1, 15)}{rng.choice(['.', '. ', ')', ' .', '.  '])}{line}"
        if rng.random() < 0.1:
            line = line.replace(" ", "\t", 1)
        return line

    name_lines = [name_line() for _ in range(220)] + ["", "3.", "1. (MJO)", "2. Agent Lee - client (Tan Ah Kow) AO", "4. * Tan Ah Kow *", "5. Tan A.K. - - ", "6) Ng (hani) (MJO) (x/y)"]
    units["name_lines"] = [[ln, AP.parse_name_line(ln, cat), AP.parse_name_line(ln)] for ln in name_lines]

    def block(split_cells: bool = False) -> str | list[str]:
        lines = [name_line()]
        nric = rng.choice(["", "", f"{rng.randrange(500101, 991231):06d}-{rng.randrange(1, 15):02d}-{rng.randrange(1000, 9999)}",
                           f"{rng.randrange(500101, 991231):06d}{rng.randrange(1, 15):02d}{rng.randrange(1000, 9999)}", f"EK{rng.randrange(10**6, 10**7)}", "N/A"])
        t = rng.choice(times[:20] + ["2pm", "10.30am", "4:15 PM", ""])
        label = rng.choice(["NRIC/Passport no.:", "NRIC / Passport No :", "IC No:", "Passport:", "NRIC:"])
        lines.append(f"{label} {nric}")
        lines.append(f"{rng.choice(['Time:', 'Time :', 'time:', 'TIME：'])}{t}")
        tt = treatment_text().replace("\n", " ")
        lines.append(f"{rng.choice(['Treatment:', 'Treatments:', 'Treatment :', 'treatment:'])} {tt}")
        if rng.random() < 0.7:
            lines.append(f"Package: {rng.choice(['', ref(), ref() + ' 2/6', 'under tresure', 'AO package ' + ref()])}")
        rem = rng.choice(["", "", "cannulation by Dr Chang", "*Dr Goh*", "postponed to next week", "client cancelled", "NO SHOW", "no-show",
                          "add on B12", "collect RM150", "SN Siti", "done by Dr Ryan", "friend of Ms Tan", "MJM-HQ-CB00195"])
        r = rng.random()
        if r < 0.75:
            lines.append(f"{rng.choice(['Remarks:', 'Remark:', 'Remarks :', 'remarksw:'])}{rem}")
        elif r < 0.85:
            lines[-1] += f"   Remarks: {rem}"
        if rng.random() < 0.12:
            lines.append(rng.choice(["Doctor: Dr Chang", "Dr: goh", "Room: VIP 2", "Agent: hani", "Date: 5/3", "Room: postponed", "Customer: Real Name"]))
        if rng.random() < 0.1:
            lines.insert(1, "(came with spouse)")
        if split_cells:
            k = rng.randrange(1, len(lines))
            return ["\n".join(lines[:k])] + lines[k:]
        return rng.choice(["\n", "\n", "\r\n"]).join(lines)

    blocks = [block() for _ in range(110)]
    units["blocks"] = [[b, AP._block_fields(b)] for b in blocks]

    def appt_dict(p) -> dict:
        d = asdict(p)
        d["appt_date"] = d2s(p.appt_date)
        d["items"] = [item_dict(i) for i in p.items]
        return d

    units["parse_block"] = []
    for b in blocks:
        ld = rng.choice([None, "Dr Tong", "Dr Ryan", "Nurse"])
        p = AP.parse_block(b.replace("Date: 5/3", "Date: 5/3/2027"), cat, settings, list_doctor=ld)
        units["parse_block"].append([b.replace("Date: 5/3", "Date: 5/3/2027"), ld, appt_dict(p) if p else None])

    titles = ["110 (Thu)", "210  (Fri)", "2710 (Tue)", "3110 (Sat)", "111", "111 (Sun)", "111 (Mon)", "1101 (Mon)", "311", "31 (Sat)", "5",
              "1/10", "27.10 (Tue)", "27-10", "abc", "", " 0210  (Fri)", "2712 (Sun)", "112 (Tue)", "0112", "12 (Mon)", "3110(Sat)", "13 (Thu)",
              "0303 (Wed)", "33 (Wed)", "1303", "Sheet1", "3 Mar", "(Mon) 5"]
    units["sheet_dates"] = [[t, y, m, d2s(AP._sheet_date(t, y, m))] for t in titles for y in (2026, 2027) for m in range(1, 13)]
    files = ["Oct 2026.xlsx", "MJ Appointment 2026-11.xlsx", "appt_2026_3.xlsx", "December.xlsx", "book1.xlsx", "2027 jan (v2).xlsx",
             "/tmp/may.xlsx", "summary march 2026.final.xlsx", ".xlsx", "2026-10 MJ.xlsx", "", "SEPT.XLSX", "data/2027-02.xlsx", "junk 2031 augustus"]
    units["ym_from_filename"] = [[f, list(AP._ym_from_filename(f))] for f in files]
    march = ["0303 (Wed)", "0403 (Thu)", "0503 (Fri)", "0603 (Sat)", "0903 (Tue)", "1003 (Wed)", "notes"]
    units["infer_year_month"] = [[ts, hint, t.isoformat(), list(v) if (v := AP._infer_year_month(ts, hint, t)) else None]
                                 for ts in (march, ["110 (Thu)", "210 (Fri)"], ["x", "y"], [])
                                 for hint in (None, 2026, 2027) for t in (date(2026, 12, 4), date(2027, 3, 1))]
    out["units"] = units

    # ------------------------------------------------------------------ a synthetic appointment workbook
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    day_tabs = [(3, "0303 (Wed)"), (4, "403 (Thu)"), (5, "0503 (Fri)"), (6, "603(Sat)"), (9, "0903 (Tue)"), (10, "1003 (Wed)"),
                (11, "1103 (Thu)"), (12, "12.3 (Fri)"), (13, "1303 (Sat)")]
    headers = [["Dr Ryan's", "Room", "Dr Tong's", "Room", "Nurse", "Room"], ["DR.RYAN", "Room", "Dr Tong's (on leave)", "ROOM / staff", "SN Siti"],
               ["Doctor Chang", "Dr Goh", "Room", "Nurse", "Room"], ["Dr Tong", "Room"]]
    for n, (_day, title) in enumerate(day_tabs):
        ws = wb.create_sheet(title)
        hdr_row = rng.choice([1, 2, 3, 3, 5])
        hdr = headers[n % len(headers)]
        first_col = rng.choice([1, 2])
        if hdr_row > 1:
            ws.cell(row=1, column=1, value=f"Appointments {title}")
        cols = []
        for i, h in enumerate(hdr):
            ws.cell(row=hdr_row, column=first_col + i, value=h)
            if "room" not in h.lower():
                cols.append(first_col + i)
        for c in cols:
            r = hdr_row + 1
            for _ in range(rng.randrange(2, 7)):
                kind = rng.random()
                room = rng.choice(["VIP 3", "vip4", "VIP 2 sofa / Mira", "", "", "Postponed", "Cancelled", "Tresure", "Lab", 2, None])
                if kind < 0.62:
                    ws.cell(row=r, column=c, value=block())
                    if room not in ("", None):
                        ws.cell(row=r, column=c + 1, value=room)
                    r += rng.choice([1, 1, 2])
                elif kind < 0.78:
                    parts = block(split_cells=True)
                    for k, part in enumerate(parts):
                        ws.cell(row=r + k, column=c, value=part)
                    if room not in ("", None):
                        ws.cell(row=r, column=c + 1, value=room)
                    r += len(parts) + rng.choice([0, 1])
                elif kind < 0.86:
                    ws.cell(row=r, column=c, value=rng.choice(["VIP 3 12pm for video shooting", "Dr Tong on leave", "LUNCH 1-2pm", "staff meeting 3pm AO room",
                                                                "AO 2pm", "Tan Ah Kow 2pm AO"]))
                    r += 1
                elif kind < 0.92:
                    ws.cell(row=r, column=c, value="1.  \nNRIC/Passport no.:  \nTime: \nTreatment: \nRemarks: ")
                    r += 1
                else:
                    ws.cell(row=r, column=c, value=rng.choice([12, 2.5, True, datetime(2027, 3, 5, 14, 30), "   ", "Time: 3pm"]))
                    r += 1
        if n == 2:
            ws.merge_cells(start_row=40, start_column=cols[0], end_row=41, end_column=cols[0] + 1)
            ws.cell(row=40, column=cols[0], value=block())
    # the same person twice in one list (second one must be skipped), a hidden day, a tab that is not a day, a day with no header
    ws = wb["0303 (Wed)"]
    dup = "9. Dup Licate\nTime: 3pm\nTreatment: AO"
    last = ws.max_row + 2
    for k in range(2):
        for c in range(1, 8):
            v = ws.cell(row=1, column=c).value or ws.cell(row=2, column=c).value or ws.cell(row=3, column=c).value or ws.cell(row=5, column=c).value
            if isinstance(v, str) and "dr" in v.lower():
                ws.cell(row=last + k, column=c, value=dup)
                break
    hidden = wb.create_sheet("1603 (Tue)")
    hidden.sheet_state = "hidden"
    hidden["A1"], hidden["A2"] = "Dr Tong", "1. Hidden Person\nTime: 1pm\nTreatment: NAD"
    wb.create_sheet("Summary")["A1"] = "Dr Tong"
    nohdr = wb.create_sheet("1703 (Wed)")
    nohdr["A1"], nohdr["A2"] = "Room", "1. Nobody Home\nTime: 1pm\nTreatment: NAD"
    appt_xlsx = out_dir / "synthetic-appointments.xlsx"
    wb.save(appt_xlsx)

    def raw_cells(path: Path) -> list[dict]:
        wbr = openpyxl.load_workbook(path, data_only=True, read_only=True)
        sheets = []
        try:
            for wsr in wbr.worksheets:
                cells = []
                for r, row in enumerate(wsr.iter_rows(values_only=True)):
                    for c, v in enumerate(row):
                        if v is None:
                            continue
                        kind = "datetime" if isinstance(v, (datetime, date)) else type(v).__name__
                        cells.append([r, c, kind, str(v)])
                sheets.append({"title": wsr.title, "state": wsr.sheet_state, "cells": cells})
        finally:
            wbr.close()
        return sheets

    imports = []
    for fname, kw in (("Mar 2027 synthetic.xlsx", {}), ("book.xlsx", {"today": date(2027, 4, 2)}), ("book.xlsx", {"year": 2026, "month": 3}),
                      ("2027.xlsx", {"today": date(2027, 4, 2)}), ("nothing.xlsx", {"today": date(2024, 1, 1)})):
        imp = AP.import_workbook(appt_xlsx, cat, settings, filename=fname, **kw)
        parsed = [appt_dict(p) for p in imp.appointments]
        same = next((n for n, prev in enumerate(imports) if prev.get("appointments") == parsed), None)
        entry = {
            "filename": fname, "year_arg": kw.get("year"), "month_arg": kw.get("month"), "today": d2s(kw.get("today")),
            "year": imp.year, "month": imp.month, "dates": [d2s(d) for d in imp.dates], "notes": imp.notes, "warnings": imp.warnings,
        }
        if same is None:
            entry["appointments"] = parsed
        else:
            entry["same_appointments_as"] = same  # read identically: stored once
        imports.append(entry)
    out["workbook"] = {"cells": raw_cells(appt_xlsx), "imports": imports}

    # ------------------------------------------------------------------ a synthetic DO listing
    imp = AP.import_workbook(appt_xlsx, cat, settings, filename="Mar 2027 synthetic.xlsx")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Listing"
    ws.append(["Issue DO Listing (synthetic)"])
    ws.append([])
    ws.append(["No", "Doc No.", "Member_ID", "Customer Name", "Transaction Date", "Item Code", "Product Description", "QTY Ordered",
               "Qty Delivered", "Balance Qty", "FOC QTY Ordered", "FOC Delivered", "FOC Balance", "Status", "DO Number", "Extra"])
    doc_n = 100

    def do_row(doc, member, name, when, pcode, pname, qd, ql, fd=0, fl=0, status="Completed", do_no=None):
        ws.append([None, doc, member, name, when, pcode, pname, None, qd, ql, None, fd, fl, status, do_no, None])

    def when_cell(d: date):
        return rng.choice([d.strftime("%d-%m-%Y"), d.strftime("%d-%m-%Y"), d.strftime("%d/%m/%Y"), d.isoformat(), datetime(d.year, d.month, d.day)])

    for p in imp.appointments:
        for it in p.items:
            products = cat.products_for(it.code) if it.code else ()
            r = rng.random()
            if not products or r < 0.3:
                continue
            doc_n += 1
            nm = p.customer_name
            nr = rng.random()
            if nr < 0.2:
                nm = mutate(nm)
            elif nr < 0.27:
                nm = person()
            d = p.appt_date + timedelta(days=rng.choice([0, 0, 0, 1, 2, 3, 7, 8, -1, -5, -14, -15, -40]))
            pc = rng.choice(products)
            if r > 0.92 and cat.related_for(it.code):
                pc = rng.choice(cat.related_for(it.code))
            pname = cat.name(cat.treatment_for_product(pc))
            member = rng.choice(["", "", f"MY{rng.randrange(10**7, 10**8)}", rng.randrange(10**12, 10**13)])
            kind = rng.random()
            doc = f"HSCMW-KPMG-{'CB' if kind > 0.75 else 'RN'}{doc_n:05d}"
            if kind < 0.55:
                do_row(doc, member, nm.upper(), when_cell(d), pc, pname, 1, 0)
            elif kind < 0.68:
                do_row(doc, member, nm.upper(), when_cell(d), pc, pname, 0, 1, status="Pending")
            elif kind < 0.75:
                do_row(doc.lower() + " ", member, nm, when_cell(d), pc.lower(), pname, "1", " 0 ", status=" Completed ")
            else:
                do_row(doc, member, nm.upper(), when_cell(d - timedelta(days=rng.randrange(0, 200))), pc, pname, rng.randrange(1, 4), rng.randrange(0, 6),
                       rng.choice([0, 0, 1]), rng.choice([0, 0, 2]), status="Partial", do_no=rng.choice([None, f"hscmw-kpmg-do{doc_n:05d}"]))
            if rng.random() < 0.15:  # more lines on the same bill: only the product columns are filled in
                rp, rn = rng.choice(RETAIL)
                ws.append([None, None, None, None, None, rp, rn, 2, 2, 0, 0, 0, 0, "Completed"])
            if rng.random() < 0.08:  # the same product twice on one bill
                ws.append([None, doc, member, nm.upper(), None, pc, pname, 1, 1, 0, 0, 0, 0, "Completed"])
    for _ in range(14):  # walk-ins, retail-only bills, bills without products
        doc_n += 1
        d = date(2027, 3, rng.randrange(1, 14))
        r = rng.random()
        if r < 0.5:
            code = rng.choice(["AO", "NAD", "VITD", "HEPA", "SKINNY"])
            pc = cat.products_for(code)[0]
            do_row(f"HSCMW-KPMG-RN{doc_n:05d}", "", person().upper(), when_cell(d), pc, cat.name(code), rng.choice([1, 1, 2]), 0)
        elif r < 0.8:
            rp, rn = rng.choice(RETAIL)
            do_row(f"HSCMW-KPMG-RN{doc_n:05d}", "", person().upper(), when_cell(d), rp, rn, rng.choice([1, 4, "1,000", 2.5]), 0)
        else:
            do_row(f"HSCMW-KPMG-RN{doc_n:05d}", "", person().upper(), when_cell(d), None, None, 0, 0, status="")
    ws.append([])
    ws.append([None, "HSCMW-KPMG-RN99990", "", "NO DATE", "soon", "HP1016", "ANTIOXIDANT IV", 1, 1, 0, 0, 0, 0, "Completed"])
    ws.append([None, None, None, None, None, None, None, 5, 5, 0, 0, 0, 0, None])
    ws.append([None, "HSCMW-KPMG-RN99991", "", "LATE ROW", "31-03-2027", "HP1016", "ANTIOXIDANT IV", "x", "abc", "", None, True, 0, 0])
    do_xlsx = out_dir / "synthetic-do-listing.xlsx"
    wb.save(do_xlsx)
    listing = parse_do_listing(do_xlsx)
    out["do_listing"] = {
        "cells": raw_cells(do_xlsx),
        "header_row": listing.header_row, "title": listing.title, "doc_count": listing.doc_count,
        "date_min": d2s(listing.date_min), "date_max": d2s(listing.date_max), "warnings": listing.warnings,
        "lines": [
            {"doc_no": ln.doc_no, "member_code": ln.member_code, "customer_name": ln.customer_name, "customer_key": ln.customer_key,
             "trxn_date": d2s(ln.trxn_date), "product_code": ln.product_code, "product_name": ln.product_name,
             "qty_delivered": ln.qty_delivered, "qty_left": ln.qty_left, "foc_delivered": ln.foc_delivered, "foc_left": ln.foc_left,
             "delivery_status": ln.delivery_status, "do_no": ln.do_no, "line_key": ln.line_key, "row": ln.row}
            for ln in listing.lines
        ],
    }

    # ------------------------------------------------------------------ recon: dump helpers
    def res_dict(r) -> dict | None:
        if r is None:
            return None
        return {"target": r.target, "resolution": r.resolution, "appointment_id": r.appointment_id,
                "treatment_code": r.treatment_code, "do_line_key": r.do_line_key, "note": r.note}

    def dump_result(res, rows_too=False, breakdowns=True) -> dict:
        rows = RP.flat_rows(res, cat)
        d = {
            "items": [
                [r.item.id, r.status, r.reason, r.line.line_key if r.line else None, r.lag_days, r.score, r.hints, d2s(r.due_date),
                 r.suggestion["line_key"] if r.suggestion else None, res_dict(r.resolution)]
                for r in res.items
            ],
            "lines": [[lr.line.line_key, lr.status, lr.units, lr.kind, lr.reason, res_dict(lr.resolution)] for lr in res.lines],
            "appts": [a.id for a in res.appts],
            "counts": res.counts(),
            "by_doctor": res.by_doctor(),
            "by_treatment": res.by_treatment(cat),
            "action_items": [r.item.id for r in res.action_items],
            "waiting_items": [r.item.id for r in res.waiting_items],
            "review_items": [r.item.id for r in res.review_items],
            "review_lines": [[lr.line.line_key, lr.status] for lr in res.review_lines],
            "flat_rows": [[x.result, x.remark, d2s(x.day), x.item.item.id if x.item else None, x.line.line_key if x.line else None] for x in rows],
        }
        if not breakdowns:
            del d["by_doctor"], d["by_treatment"]
        if rows_too:
            cell = lambda v: d2s(v) if isinstance(v, (date, datetime)) else v  # noqa: E731
            d["recon_rows"] = [[cell(v) for v in RP._recon_row(x, cat)] for x in rows]
        d["summary_text"] = RP.summary_text(res, cat)
        return d

    def jsonable(v):
        if isinstance(v, tuple):
            return [jsonable(x) for x in v]
        if isinstance(v, (date, datetime)):
            return v.isoformat()
        return v

    # ------------------------------------------------------------------ recon: the synthetic workbook through the bot's services
    db = Database(":memory:")
    svc = Services(db, settings, catalog_csv=catalog_copy)
    svc.seed_catalog()
    svc.import_appointment_workbook(appt_xlsx, "Mar 2027 synthetic.xlsx", 1)
    svc.import_do_listing(do_xlsx, do_xlsx.name, 1)
    now = datetime(2027, 4, 1, 9, 0, 0)
    pipeline = []
    for name, over, window in (
        ("default", {}, (date(2027, 3, 1), date(2027, 3, 31))),
        ("grace 2", {"do_grace_days": 2}, (date(2027, 3, 1), date(2027, 3, 31))),
        ("first week", {}, (date(2027, 3, 3), date(2027, 3, 6))),
        ("MJO in scope, strict names", {"out_of_scope_tags": (), "name_strict": 100, "name_fuzzy": 88}, (date(2027, 3, 1), date(2027, 3, 31))),
    ):
        s = replace(settings, **over)
        a_, i_, l_, _ = svc.load_recon_inputs(date(2027, 3, 1), date(2027, 3, 31))
        res = R.run_recon(appts=a_, items=i_, lines=l_, resolutions=[], catalog=cat, settings=s, start=window[0], end=window[1],
                          coverage=svc.coverage(), now=now)
        sc = {"name": name, "settings": {k: jsonable(v) for k, v in over.items()}, "start": d2s(window[0]), "end": d2s(window[1])}
        sc.update(dump_result(res, rows_too=not pipeline))
        pipeline.append(sc)
    cov = svc.coverage()
    out["pipeline"] = {"coverage": [[d2s(a), d2s(b)] for a, b in cov.intervals], "scenarios": pipeline}

    # ------------------------------------------------------------------ recon: random scenarios straight into the engine
    SETTINGS_VARIANTS = [
        {}, {}, {}, {}, {"do_grace_days": 2}, {"do_grace_days": 1, "public_holidays": (date(2027, 3, 17),)},
        {"name_strict": 96, "name_fuzzy": 60}, {"match_late_days": 3, "match_early_days_single": 2, "match_early_days_package": 30},
        {"duplicate_window_days": 0}, {"out_of_scope_tags": ()}, {"other_outlet_keywords": ("tresure", "hq")},
        {"home_doc_prefixes": ("HSCMW-KPMG", "MJM")}, {"treatment_product_prefixes": ("HP",)}, {"do_grace_days": 3, "business_weekdays": (0, 1, 2, 3, 4, 5, 6)},
    ]
    month = date(2027, 3, 1)

    def gen_scenario(idx: int) -> dict:
        people = []
        for _ in range(rng.randrange(6, 13)):
            nm = person()
            do_names = [nm.upper()]
            r = rng.random()
            if r < 0.3:
                do_names.append(mutate(nm).upper())
            elif r < 0.4:
                do_names.append(person().upper())  # English name on the appointment, another name on the bill
            people.append({"name": nm, "do_names": do_names, "member": f"MY{rng.randrange(10**7, 10**8)}" if rng.random() < 0.35 else "",
                           "alt": [rng.choice(do_names)] if rng.random() < 0.15 else []})
        appts, items, lines = [], [], []
        line_keys: dict = {}
        doc_n = [1000 * (idx + 1)]
        packages: dict = {}

        def doc(kind: str = "RN") -> str:
            doc_n[0] += 1
            return f"HSCMW-KPMG-{kind}{doc_n[0]:05d}"

        def add_line(doc_no, person_name, member, when, pc, pname, delivered, pending, status="Completed"):
            k = (doc_no, pc or "-")
            line_keys[k] = line_keys.get(k, 0) + 1
            ln = R.RLine(id=len(lines) + 1, line_key=f"{doc_no}|{pc or '-'}|{line_keys[k]}", doc_no=doc_no, member_code=member,
                         customer_name=person_name, keys=T.name_variants(person_name), trxn_date=when, product_code=pc,
                         product_name=pname, delivered=delivered, pending=pending, delivery_status=status, do_no=None)
            lines.append(ln)
            return ln

        def add_appt(p, d, **over):
            vals = dict(
                id=len(appts) + 1, appt_date=d, customer_name=p["name"], keys=T.name_variants(p["name"], p["alt"]),
                time_start=rng.choice([None, None, "09:00", "10:30", "14:00", "15:30", "09:00"]),
                member_code=p["member"] if rng.random() < 0.8 else "",
                doctor=rng.choice(["Dr Tong", "Dr Tong", "Dr Ryan", "Dr Chang", "Dr Goh", "Nurse", "", "Dr Who"]),
                list_doctor="Dr Tong", room="", agent="", tags=[], doc_refs=[], status="scheduled", remarks="",
                treatment_text="", package_text="", source="app", sheet_ref="",
            )
            vals.update(over)
            a = R.RAppt(**vals)
            a._alt = p["alt"]
            appts.append(a)
            return a

        def add_item(a, code):
            it = R.RItem(id=len(items) + 1, appt=a, code=code, raw=(code or "mystery facial").lower(),
                         session_no=rng.choice([None, None, 2, 5]), session_total=rng.choice([None, 6]))
            items.append(it)
            return it

        def product(code):
            pc = rng.choice(cat.products_for(code))
            return pc, cat.name(cat.treatment_for_product(pc)) + rng.choice(["", "", " (PROMO)"])

        def day(lo=0, hi=31):
            return month + timedelta(days=rng.randrange(lo, hi))

        # ---- ordinary visits
        for _ in range(rng.randrange(8, 20)):
            p = rng.choice(people)
            d = rng.choice([day(), day(), day(-12, 0), day(8, 12)])
            tags = rng.choice([[]] * 16 + [["MJO"], ["MJO"], ["MJO"], ["STAFF"], ["FOC"], ["MJO", "FOC"]])
            refs = []
            if rng.random() < 0.3:
                refs.append(f"HSCMW-KPMG-DO{rng.randrange(1000, 2000):05d}")
            if rng.random() < 0.08:
                refs.append(rng.choice(["MJM-HQ-CB00195", "HSC-OC-D000217", "IV/1/000989"]))
            a = add_appt(
                p, d, tags=tags, doc_refs=refs, room=rng.choice(["VIP 3", "", "Lab"]),
                agent=rng.choice(["", "", "", "hani", "tresure team", "HQ referral"]),
                status=rng.choice(["scheduled"] * 12 + ["done", "done", "no_show", "cancelled", "postponed"]),
                remarks=rng.choice(["", "", "", "", "under Treasure", "cannulation by Dr Chang"]),
                package_text=rng.choice(["", "", "", "", "tresure pkg", refs[0] if refs else ""]),
                source=rng.choice(["xlsx", "app"]),
            )
            targets = [a]
            if rng.random() < 0.08:  # the same visit keyed twice
                twin = add_appt(p, d, time_start=a.time_start, doctor=a.doctor, member_code=a.member_code, tags=list(tags), doc_refs=list(refs))
                targets.append(twin)
            codes = list(dict.fromkeys(rng.sample(CODES, rng.choice([1, 1, 2, 2, 3]))))
            for a2 in targets:
                for code in codes:
                    add_item(a2, code)
                    if not code or not cat.products_for(code) or a2 is not a:
                        continue
                    r = rng.random()
                    nm = rng.choice(p["do_names"])
                    member = p["member"] if rng.random() < 0.7 else ""
                    lag = rng.choice([0, 0, 0, 0, 1, 1, 2, 3, 4, 5, 7, 8, -1, -1, -2, -3, -13, -14, -15])
                    pc, pname = product(code)
                    if r < 0.40:
                        add_line(doc(), nm, member, d + timedelta(days=lag), pc, pname, 1, 0)
                    elif r < 0.50:
                        add_line(doc("CB"), nm, member, d + timedelta(days=lag), pc, pname, 0, rng.choice([1, 1, 3]), "Pending")
                    elif r < 0.64:
                        key = (p["name"], code)
                        if key not in packages or rng.random() < 0.2:
                            packages[key] = True
                            add_line(doc("CB"), nm, member, d - timedelta(days=rng.choice([0, 3, 30, 200, 364, 365, 366, 400])),
                                     pc, pname, rng.choice([1, 2, 2, 3]), rng.choice([0, 0, 1, 4]), rng.choice(["Partial", "Completed", ""]))
                    elif r < 0.72 and cat.related_for(code):
                        rc = rng.choice(cat.related_for(code))
                        add_line(doc(), nm, member, d + timedelta(days=rng.choice([0, 1, 2])), rc, cat.name(cat.treatment_for_product(rc)), 1, 0)
                    elif r < 0.84:
                        # an unlinked DO under some other name near the visit (a possible match)
                        add_line(doc(), person().upper(), "", d + timedelta(days=rng.choice([-2, -1, 0, 1, 3, 4])), pc, pname, rng.choice([1, 1, 2]), 0)
                    if rng.random() < 0.06 and lines:  # the same product again on the last bill
                        ln = lines[-1]
                        add_line(ln.doc_no, ln.customer_name, ln.member_code, ln.trxn_date, ln.product_code, ln.product_name, 1, 0)

        # ---- a family under one DO no.: everybody is billed under the head's name
        for _ in range(rng.choice([0, 1, 1, 2])):
            head, *members = rng.sample(people, rng.choice([2, 2, 3]))
            gref = f"HSCMW-KPMG-DO{rng.randrange(2000, 3000):05d}"
            d = day(2, 28)
            code = rng.choice(["AO", "HEPA", "NAD", "IB", "VITD"])
            pc, pname = product(code)
            bill_name = head["name"].upper()
            if rng.random() < 0.45:  # the head's own name is spelt differently on the bill
                for _try in range(30):
                    cand = mutate(head["name"]).upper()
                    sc = T.name_score(T.name_variants(head["name"], head["alt"]), T.name_variants(cand))
                    if 75 <= sc < 90:
                        bill_name = cand
                        break
            a = add_appt(head, d, doc_refs=[gref], member_code="")
            add_item(a, code)
            for m in members:
                am = add_appt(m, d + timedelta(days=rng.choice([0, 0, 0, 1])), doc_refs=[gref] + rng.choice([[], [], ["MJM-HQ-CB00195"]]), member_code="")
                add_item(am, code)
                if rng.random() < 0.3:
                    add_item(am, "VITC")
            add_line(doc("CB"), bill_name, "", d + timedelta(days=rng.choice([0, 0, 1, -2])), pc, pname, rng.choice([len(members), len(members) + 1, len(members) + 1]), rng.choice([0, 0, 2]))

        # ---- a package and a single bill competing for the same visits
        for _ in range(rng.choice([0, 1, 1, 2])):
            p = rng.choice(people)
            code = rng.choice(["AO", "HEPA", "NAD", "CHOL"])
            pc, pname = product(code)
            d = day(3, 25)
            nm = p["do_names"][0]
            add_line(doc("CB"), nm, "", d - timedelta(days=rng.choice([1, 2, 3, 5, 8, 13, 20])), pc, pname, rng.choice([1, 1, 2]), rng.choice([1, 1, 0, 3]), "Partial")
            add_line(doc(), nm, "", d + timedelta(days=rng.choice([-3, -2, -1, 0, 1, 2, 3, 5])), pc, pname, 1, 0)
            for off in rng.sample([0, 0, 7, 14], rng.choice([1, 2, 3])):
                add_item(add_appt(p, d + timedelta(days=off), member_code=""), code)

        # ---- a nickname on the appointment, the legal name on the bill, linked only by the member code
        for _ in range(rng.choice([0, 0, 1])):
            code = rng.choice(["SKINNY", "AO", "VITC"])
            pc, pname = product(code)
            d = day(1, 28)
            member = f"MY{rng.randrange(10**7, 10**8)}"
            nick = {"name": rng.choice(NICK), "alt": [], "member": member, "do_names": []}
            a = add_appt(nick, d, member_code=rng.choice([member, member, ""]))
            add_item(a, code)
            add_line(doc(), person().upper(), member, d + timedelta(days=rng.choice([0, 1])), pc, pname, 1, 0)

        # ---- a regular whose other visits explain a miss (MJO on one day, another outlet on another)
        for _ in range(rng.choice([0, 0, 1])):
            p = rng.choice(people)
            d = day(5, 20)
            code = rng.choice(["AO", "NAD"])
            add_item(add_appt(p, d, member_code=""), code)
            for k, extra in enumerate(rng.sample([
                {"tags": ["MJO"]}, {"package_text": "under tresure"}, {"doc_refs": ["MJM-HQ-CB00195"]}, {"doc_refs": ["HSC-OC-D000217"]},
                {"tags": ["MJO", "FOC"], "remarks": "treasure"}, {"agent": "Tresure"}, {"tags": ["MJO"]},
            ], rng.choice([2, 3, 4, 5]))):
                other = add_appt(p, d + timedelta(days=rng.choice([-30, -20, -9, -4, 3, 11, 31, 32]) + k), member_code="", **extra)
                add_item(other, rng.choice(["HEPA", "VITD", code]))

        # ---- walk-ins, retail and bills without product lines
        for _ in range(rng.randrange(0, 5)):
            d = day(-3, 34)
            r = rng.random()
            if r < 0.4:
                rp, rn = rng.choice(RETAIL)
                add_line(doc(), person().upper(), "", d, rp, rn, rng.choice([1, 4]), rng.choice([0, 0, 2]))
            elif r < 0.6:
                add_line(doc(), person().upper(), "", d, None, None, 0, 0, "")
            else:
                code = rng.choice(["VITD", "AO", "NAD", "HEPA"])
                add_line(doc(), person().upper(), "", d, cat.products_for(code)[0], cat.name(code), rng.choice([1, 2]), rng.choice([0, 0, 3]))

        rng.shuffle(lines)
        for n, ln in enumerate(lines, 1):
            ln.id = n
        over = rng.choice(SETTINGS_VARIANTS)
        s = replace(settings, **over)
        window = rng.choice([(month, date(2027, 3, 31))] * 3 + [(date(2027, 3, 8), date(2027, 3, 21)), (date(2027, 2, 20), date(2027, 4, 10))])
        coverage = rng.choice([
            R.Coverage(intervals=[(month, date(2027, 3, 31))]), R.Coverage(intervals=[(month, date(2027, 3, 31))]),
            R.Coverage(intervals=[(month, date(2027, 3, 31))]), R.Coverage(intervals=[(date(2027, 2, 15), date(2027, 4, 5))]),
            R.Coverage(intervals=[(month, date(2027, 3, 12)), (date(2027, 3, 20), date(2027, 3, 31))]), R.Coverage(intervals=[]),
        ])

        def clone_lines():
            return [replace(ln) for ln in lines]

        base = R.run_recon(appts=appts, items=items, lines=clone_lines(), resolutions=[], catalog=cat, settings=s, start=window[0],
                           end=window[1], coverage=coverage, now=now)
        resolutions = []
        if rng.random() < 0.6:
            for r in base.items:
                x = rng.random()
                code = r.item.code or ""
                if r.status == R.SUGGESTED and x < 0.5:
                    resolutions.append(R.Resolution("item", rng.choice(["manual_match", "reject_match"]), r.item.appt.id, code, r.suggestion["line_key"]))
                elif r.status in (R.MISSING_DO, R.POSSIBLE_DUP) and x < 0.25:
                    resolutions.append(R.Resolution("item", rng.choice(["do_issued", "not_done", "foc", "duplicate", "other"]), r.item.appt.id, code, None, "n"))
                elif r.status in (R.MATCHED, R.MATCHED_FUZZY, R.MATCHED_REF) and x < 0.08:
                    resolutions.append(R.Resolution("item", "reject_match", r.item.appt.id, code, r.line.line_key))
                elif r.status in (R.NO_PRODUCT_MAP, R.OUT_OF_SCOPE, R.OTHER_OUTLET, R.UNKNOWN_TREATMENT, R.NOT_COVERED, R.NOT_PERFORMED, R.PENDING_DO) and x < 0.12:
                    resolutions.append(R.Resolution("item", rng.choice(["no_do_needed", "other_outlet", "acknowledged"]), r.item.appt.id, code, None))
            unlinked = [lr for lr in base.lines if lr.status == R.DO_NO_APPT]
            for lr in unlinked:
                if rng.random() < 0.2:
                    resolutions.append(R.Resolution("do_line", "acknowledged", None, None, lr.line.line_key))
            miss = [r for r in base.items if r.status == R.MISSING_DO]
            if miss and unlinked and rng.random() < 0.5:
                r, lr = rng.choice(miss), rng.choice(unlinked)
                resolutions.append(R.Resolution("item", "manual_match", r.item.appt.id, r.item.code or "", lr.line.line_key))
            rng.shuffle(resolutions)
        res = R.run_recon(appts=appts, items=items, lines=clone_lines(), resolutions=resolutions, catalog=cat, settings=s, start=window[0],
                          end=window[1], coverage=coverage, now=now)
        sc = {
            "settings": {k: jsonable(v) for k, v in over.items()},
            "start": d2s(window[0]), "end": d2s(window[1]),
            "coverage": [[d2s(a), d2s(b)] for a, b in coverage.intervals],
            "resolutions": [res_dict(r) for r in resolutions],
            "in_appts": [[a.id, d2s(a.appt_date), a.customer_name, a._alt, a.keys, a.time_start, a.member_code, a.doctor, a.agent, a.tags,
                          a.doc_refs, a.status, a.remarks, a.package_text] for a in appts],
            "in_items": [[it.id, it.appt.id, it.code, it.raw, it.session_no, it.session_total] for it in items],
            "in_lines": [[ln.id, ln.line_key, ln.doc_no, ln.member_code, ln.customer_name, d2s(ln.trxn_date), ln.product_code,
                          ln.product_name, ln.delivered, ln.pending, ln.delivery_status] for ln in lines],
        }
        sc.update(dump_result(res, breakdowns=idx % 4 == 0))
        return sc

    out["recon"] = [gen_scenario(i) for i in range(60)]

    out_path = out_dir / "synthetic-reference.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":"), default=str), encoding="utf-8")
    statuses: dict = {}
    for sc in out["recon"] + out["pipeline"]["scenarios"]:
        for k, v in sc["counts"].items():
            statuses[k] = statuses.get(k, 0) + v
    print(f"wrote {out_path} ({out_path.stat().st_size // 1024} KB), {appt_xlsx.name}, {do_xlsx.name}")
    print("workbook appointments:", [len(i.get("appointments", imports[i.get("same_appointments_as", 0)].get("appointments", []))) for i in imports],
          "warnings:", [len(i["warnings"]) for i in imports])
    print("DO lines:", len(listing.lines), "warnings:", listing.warnings)
    print("statuses across scenarios:", dict(sorted(statuses.items())))
    print("units:", {k: len(v) for k, v in units.items()})


if __name__ == "__main__":
    main()
