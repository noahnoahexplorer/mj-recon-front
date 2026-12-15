import { describe, expect, test } from "vitest";

import { Catalog, normAlias, parseCatalogCsv } from "@/lib/engine";

import { loadCatalog } from "./helpers";

const catalog = loadCatalog();

describe("treatment standardisation", () => {
  test.each([
    ["Hepa +Aot 3/6", ["HEPA", "AO"]],
    ["fatty liver treatment (plaque + gluta) 3/6 &  Immune Booster 2/3", ["PLAQX", "IB"]],
    ["AO NAD(no gluta)", ["AO", "NAD"]],
    ["Immune booster + hepa + gluta", ["IB", "HEPA", "GLUTA"]],
    ["IV Antioxidant (double gluta)", ["AO"]],
    ["R2 (2 gluta 2 ascorbic acid)(VIT D3 + TWINRIX", ["R2", "VITD", "TWINRIX"]],
    [".CHOLESTEROL DRIP +GLUTA (TAD) Vit D3 +HEP A", ["CHOL", "GLUTA", "VITD", "HEPA_VAX"]],
    ["Cholesterol drip + Gluthethione RM1960+350=2310", ["CHOL", "GLUTA"]],
    ["AOT, 100m cell therapy+EXOSME ", ["AO", "STEMCELL", "EXOSOME"]],
    ["Allrgen Cpnsultation", ["ALLERGEN_CONSULT"]],
    ["hepa + vita d3 + twinrix", ["HEPA", "VITD", "TWINRIX"]],
    ["Hair Exosome", ["HAIR_EXO"]],
    ["Cellavie R3 infusion", ["CELLAVIE_R3"]],
    ["Cellavie Antioxidant", ["AO"]],
    ["shingles vaccine 2nd dose + AO HEPA ", ["SHINGLES", "AO", "HEPA"]],
    ["Hepa (HCS-261590)", ["HEPA"]],
    ["Vit C DRIP", ["VITC"]],
    ["skinny drip", ["SKINNY"]],
  ])("%j", (raw, codes) => {
    const res = catalog.normalize(raw);
    expect(res.codes).toEqual(codes);
    expect(res.unknown).toEqual([]);
  });

  test("sessions", () => {
    let res = catalog.normalize("fatty liver treatment (plaque + gluta) 3/6 &  Immune Booster 2/3");
    expect(res.items.map((i) => [i.sessionNo, i.sessionTotal])).toEqual([[3, 6], [2, 3]]);
    res = catalog.normalize("Hepa +Aot 3/6");
    expect(res.items.every((i) => i.sessionNo === 3 && i.sessionTotal === 6)).toBe(true);
    res = catalog.normalize("shingles vaccine 2nd dose + AO HEPA");
    expect(res.items[0].sessionNo).toBe(2);
    expect(res.items[1].sessionNo).toBeNull();
    // The Package field supplies the session when the treatment text has none.
    res = catalog.normalize("AO", "HSCMW-KPMG-DO01706 2/6");
    expect([res.items[0].sessionNo, res.items[0].sessionTotal]).toEqual([2, 6]);
  });

  test("unknown fragment", () => {
    const res = catalog.normalize("Hydrafacial + AO");
    expect(res.codes).toEqual(["AO"]);
    expect(res.unknown).toEqual(["hydrafacial"]);
  });

  test("negation only drops the named treatment", () => {
    const res = catalog.normalize("AO + gluta + NAD, no gluta");
    expect(res.codes).toEqual(["AO", "NAD"]);
    expect(res.notes).toContain("no gluta");
  });

  test("billable extras in remarks", () => {
    expect(catalog.extractRemarkItems("Dr Chang, add on CT-DNA test").map((i) => i.code)).toEqual(["CTDNA"]);
    expect(catalog.extractRemarkItems("Liver Elasto(self pay collect payment").map((i) => i.code)).toEqual(["LIVER_ELASTO"]);
    expect(catalog.extractRemarkItems("KIV Immune Booster (if proceed to use 250mls for plaqx)")).toEqual([]);
    expect(catalog.extractRemarkItems("add on NAD", ["NAD"])).toEqual([]);
    expect(catalog.extractRemarkItems("add on NAD")[0].fromRemarks).toBe(true);
  });

  test("resolveCode", () => {
    expect(catalog.resolveCode("immune booster")).toBe("IB");
    expect(catalog.resolveCode("NAD+")).toBe("NAD");
    expect(catalog.resolveCode("hepa")).toBe("HEPA");
    expect(catalog.resolveCode("no such thing")).toBeNull();
    expect(catalog.treatmentForProduct("HP1018")).toBe("NAD");
  });
});

describe("catalog construction", () => {
  test("CSV with quotes, BOM and blank lines", () => {
    const csv =
      "﻿code,name,category,requires_do,product_codes,related_product_codes,aliases,notes\r\n" +
      'x1,"Vit C, high dose",IV Drip,1,hp1050|HP1051,,"vit c;high dose, vit c",note\r\n' +
      "\r\n" +
      "X2,Consult,Consultation,0,,,consult,\n" +
      ",Nameless,,1,,,,\n";
    const { treatments, aliases } = parseCatalogCsv(csv);
    expect(Array.from(treatments.keys())).toEqual(["X1", "X2"]);
    expect(treatments.get("X1")).toMatchObject({ name: "Vit C, high dose", requiresDo: true, productCodes: ["HP1050", "HP1051"], active: true });
    expect(treatments.get("X2")?.requiresDo).toBe(false);
    expect(Array.from(aliases)).toEqual([["vit c", "X1"], ["high dose, vit c", "X1"], ["consult", "X2"]]);
    const cat = new Catalog(treatments.values(), aliases);
    expect(cat.resolveCode("vit c")).toBe("X1");
    expect(cat.treatmentForProduct("hp1051")).toBe("X1");
  });

  test("first alias wins, names and codes are aliases, noise words are dropped", () => {
    const { treatments } = parseCatalogCsv("code,name\nAA_B,Alpha Drip\nCC,Gamma\n");
    const cat = new Catalog(treatments.values(), [["shared", "AA_B"], ["shared", "CC"], ["ghost", "NOPE"]]);
    expect(cat.aliases.get("shared")).toBe("AA_B");
    expect(cat.aliases.has("ghost")).toBe(false);
    expect(cat.aliases.get("alpha")).toBe("AA_B"); // "drip" is a noise word
    expect(cat.aliases.get("aa b")).toBe("AA_B");
    expect(normAlias("IV Vitamin C Drip (2 vials)")).toBe("vit c");
    // Aliases are listed shortest first.
    expect(cat.describeForPrompt()).toBe("- AA_B = Alpha Drip [] (aka: aa b, alpha, shared)\n- CC = Gamma [] (aka: cc, gamma)");
  });
});
