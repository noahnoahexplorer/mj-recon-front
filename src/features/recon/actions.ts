"use server";

import { refresh } from "next/cache";

import { can } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { AIError, jsonCall } from "@/lib/ai/client";
import { MATCH_SCHEMA, MATCH_SYSTEM } from "@/lib/ai/prompts";
import { diffDays, isIsoDate } from "@/lib/dates";
import { describeError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";
import type { Decision } from "./decisions";
import { runReconFor } from "./run";
import type { MatchSuggestion } from "./types";

const SIGNED_OUT = "Your session has ended. Please sign in again.";
const ITEM_DECISIONS: Decision["id"][] = [
  "do_issued", "foc", "other_outlet", "duplicate", "no_do_needed", "manual_match", "reject_match",
];

/**
 * Record what CS decided about one appointment treatment. The decision is stored with who and
 * when, and applied on every later recon run. "Not done" is not a stored decision: it marks the
 * appointment no-show, which takes it out of the DO check everywhere.
 */
export async function decideItemAction(input: {
  appointmentId: number;
  treatmentCode: string | null;
  decision: Decision["id"];
  note?: string;
  lineKey?: string | null;
  /** With "DO issued now": the DO number to write onto the appointment. */
  docRef?: string;
  /** The match was proposed by Claude and confirmed by a person. */
  fromAi?: boolean;
}): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "resolve")) return fail("Only CS or an admin can record recon decisions.");
  const supabase = await createClient();
  const note = (input.note ?? "").trim().slice(0, 500);

  if (input.decision === "not_done") {
    const { error } = await supabase.rpc("set_appointment_status", {
      p_id: input.appointmentId,
      p_status: "no_show",
      p_via: "human",
    });
    if (error) return fail(describeError(error, "set_appointment_status"));
    refresh();
    return ok();
  }
  if (!ITEM_DECISIONS.includes(input.decision)) return fail("Unknown decision.");
  if ((input.decision === "manual_match" || input.decision === "reject_match") && !input.lineKey) {
    return fail("There is no DO line to confirm for this row.");
  }

  const { error } = await supabase.rpc("resolve_item", {
    p_appointment_id: input.appointmentId,
    p_treatment_code: input.treatmentCode ?? "",
    p_resolution: input.decision,
    p_note: note,
    p_do_line_key: input.lineKey ?? undefined,
    p_via: input.fromAi ? "ai" : "human",
  });
  if (error) return fail(describeError(error, "resolve_item"));

  // "DO issued now" with a DO number: also write it onto the appointment, where CS keeps it.
  const docRef = (input.docRef ?? "").trim().toUpperCase();
  if (input.decision === "do_issued" && docRef) {
    const current = await supabase.from("appointments").select("doc_refs").eq("id", input.appointmentId).maybeSingle();
    const refs = [...new Set([...(current.data?.doc_refs ?? []), docRef])];
    const set = await supabase.rpc("set_doc_refs", { p_id: input.appointmentId, p_doc_refs: refs });
    if (set.error) return fail(`The decision was saved, but the DO number was not: ${describeError(set.error, "set_doc_refs")}`);
  }
  refresh();
  return ok();
}

/** A delivered treatment in the listing with no appointment: acknowledge it so it stops showing. */
export async function acknowledgeLineAction(lineKey: string, note = ""): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "resolve")) return fail("Only CS or an admin can record recon decisions.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_line", {
    p_line_key: lineKey,
    p_resolution: "acknowledged",
    p_note: note.trim().slice(0, 500),
  });
  if (error) return fail(describeError(error, "resolve_line"));
  refresh();
  return ok();
}

/** Undo the active decision(s) of one appointment treatment, or of one DO line. */
export async function undoDecisionAction(
  target: { appointmentId: number; treatmentCode: string | null } | { lineKey: string },
): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "resolve")) return fail("Only CS or an admin can change recon decisions.");
  const supabase = await createClient();
  const { error } =
    "lineKey" in target
      ? await supabase.rpc("clear_resolutions", { p_line_key: target.lineKey })
      : await supabase.rpc("clear_resolutions", {
          p_appointment_id: target.appointmentId,
          p_treatment_code: target.treatmentCode ?? "",
        });
  if (error) return fail(describeError(error, "clear_resolutions"));
  refresh();
  return ok();
}

type AiMatch = { item_ref?: string; line_ref?: string; confidence?: string; reason?: string };

/**
 * Ask Claude which "no DO" treatments are very likely billed under another name in the listing
 * (English vs Chinese names, nicknames, family members billed together). Suggestions only: each
 * one must still be confirmed by a person, and the product code and date window are checked here
 * in code before a suggestion is shown at all.
 */
export async function suggestMatchesAction(from: string, to: string): Promise<ActionResult<MatchSuggestion[]>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "resolve")) return fail("Only CS or an admin can ask for match suggestions.");
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return fail("That period is not valid.");

  try {
    const run = await runReconFor(from, to);
    const { result, catalog, settings } = run;
    const missing = result.items.filter((r) => r.status === "MISSING_DO");
    const unlinked = result.lines.filter((lr) => lr.status === "DO_NO_APPT");
    if (missing.length === 0 || unlinked.length === 0) return ok([]);

    const used = new Set(
      result.items.filter((r) => r.status === "SUGGESTED" && r.suggestion).map((r) => r.suggestion!.lineKey),
    );
    const items = missing.slice(0, 60).map((r) => ({
      ref: `I${r.item.id}`,
      customer: r.item.appt.customerName,
      date: r.item.appt.apptDate,
      treatment: catalog.name(r.item.code),
      products: [...catalog.productsFor(r.item.code), ...catalog.relatedFor(r.item.code)],
    }));
    const lines = unlinked
      .filter((lr) => !used.has(lr.line.lineKey))
      .slice(0, 150)
      .map((lr) => ({
        ref: `L${lr.line.id}`,
        customer: lr.line.customerName,
        date: lr.line.trxnDate,
        product: `${lr.line.productCode ?? ""} ${lr.line.productName ?? ""}`.trim(),
      }));
    if (lines.length === 0) return ok([]);

    const data = await jsonCall<{ matches?: AiMatch[] }>({
      kind: "match",
      system: MATCH_SYSTEM,
      user:
        "Appointment treatments without a document:\n" +
        items.map((i) => JSON.stringify(i)).join("\n") +
        "\n\nUnlinked document lines:\n" +
        lines.map((l) => JSON.stringify(l)).join("\n"),
      schema: MATCH_SCHEMA,
      effort: "medium",
    });

    const byItem = new Map(missing.map((r) => [`I${r.item.id}`, r]));
    const byLine = new Map(unlinked.map((lr) => [`L${lr.line.id}`, lr]));
    const out: MatchSuggestion[] = [];
    for (const m of data.matches ?? []) {
      const r = m.item_ref ? byItem.get(m.item_ref) : undefined;
      const lr = m.line_ref ? byLine.get(m.line_ref) : undefined;
      if (!r || !lr || m.confidence === "low" || used.has(lr.line.lineKey)) continue;
      // Claude's word is not enough: the product must fit and the date must be in the window.
      const products = new Set([...catalog.productsFor(r.item.code), ...catalog.relatedFor(r.item.code)]);
      const lag = diffDays(lr.line.trxnDate, r.item.appt.apptDate);
      if (!lr.line.productCode || !products.has(lr.line.productCode) || lag < -3 || lag > settings.matchLateDays) continue;
      used.add(lr.line.lineKey);
      out.push({
        rowKey: `i${r.item.id}`,
        line: {
          lineKey: lr.line.lineKey,
          doNo: lr.line.doNo ?? "",
          docNo: lr.line.docNo,
          memberCode: lr.line.memberCode,
          name: lr.line.customerName,
          trxnDate: lr.line.trxnDate,
          productCode: lr.line.productCode ?? "",
          productName: lr.line.productName ?? "",
          delivered: lr.line.delivered,
          pending: lr.line.pending,
          deliveryStatus: lr.line.deliveryStatus,
        },
        confidence: m.confidence === "high" ? "high" : "medium",
        reason: (m.reason ?? "").slice(0, 240),
      });
    }
    return ok(out);
  } catch (error) {
    if (error instanceof AIError) return fail(error.message);
    console.error("[suggest-matches]", error);
    return fail("Something went wrong while asking Claude. Nothing was changed.");
  }
}
