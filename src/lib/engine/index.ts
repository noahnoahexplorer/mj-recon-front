/**
 * The deterministic engine: treatment standardisation, the appointment-sheet and DO-listing readers, the
 * appointment <-> DO reconciliation and its report. A TypeScript port of the Telegram bot's Python engine,
 * verified row for row against it (tests/engine/parity.test.ts).
 *
 * Pure and database-free. The only I/O is reading / writing .xlsx bytes, and exceljs is loaded lazily for it.
 */
export * from "./dates";
export * from "./settings";
export * from "./textnorm";
export * from "./catalog";
export * from "./appt-parser";
export * from "./do-parser";
export * from "./recon";
export * from "./recon-inputs";
export * from "./report";
export * from "./report-excel";
export { ratio, tokenSetRatio, tokenSortRatio } from "./fuzz";
export { loadWorkbook, type Cell, type CellDateTime, type SheetData, type WorkbookData } from "./xlsx";
