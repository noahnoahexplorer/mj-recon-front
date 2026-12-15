import type { IsoDate } from "@/lib/dates";

export type DoImportResult = {
  kind: "do";
  filename: string;
  lines: number;
  docs: number;
  dateMin: IsoDate;
  dateMax: IsoDate;
  inserted: number;
  updated: number;
  removed: number;
  /** Lines per delivery status, as written in the listing. */
  statuses: Record<string, number>;
  warnings: string[];
};

export type SheetImportResult = {
  kind: "appointments";
  filename: string;
  total: number;
  days: number;
  dateMin: IsoDate;
  dateMax: IsoDate;
  inserted: number;
  updated: number;
  unchanged: number;
  removed: number;
  /** Entries that need a look (no name / no treatment / unrecognised treatment). */
  review: number;
  warnings: string[];
};

export type CatalogImportResult = {
  kind: "catalog";
  filename: string;
  added: number;
  updated: number;
  aliases: number;
};

export type ImportResult = DoImportResult | SheetImportResult | CatalogImportResult;
