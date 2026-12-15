import "server-only";

import { createClient } from "@/lib/supabase/server";

export type ActivityEntry = {
  id: number;
  ts: string;
  actorName: string;
  via: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  detail: unknown;
};

export type AiUsage = {
  calls: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  byKind: { kind: string; calls: number }[];
  model: string;
};

const PAGE = 150;

/** The most recent audit entries the caller may see (row-level security hides account changes from non-admins). */
export async function listActivity(filter: { via?: string; entity?: string }): Promise<ActivityEntry[]> {
  const supabase = await createClient();
  let query = supabase
    .from("audit_log")
    .select("id, ts, actor, via, action, entity, entity_id, detail")
    .order("ts", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE);
  if (filter.via) query = query.eq("via", filter.via);
  if (filter.entity) query = query.eq("entity", filter.entity);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const ids = [...new Set((data ?? []).map((r) => r.actor).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: profiles } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
    for (const p of profiles ?? []) names.set(p.id, p.full_name || p.email);
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    ts: r.ts,
    actorName: r.actor ? (names.get(r.actor) ?? "Unknown") : "System",
    via: r.via,
    action: r.action,
    entity: r.entity,
    entityId: r.entity_id,
    detail: r.detail,
  }));
}

/** Claude usage over the last 30 days (admins only; others get null). */
export async function aiUsage30d(): Promise<AiUsage | null> {
  const supabase = await createClient();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("ai_calls")
    .select("kind, model, input_tokens, output_tokens, cache_read_tokens, ok")
    .gte("ts", since)
    .order("ts", { ascending: false })
    .limit(5000);
  if (error || !data) return null;
  const kinds = new Map<string, number>();
  const usage: AiUsage = { calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, byKind: [], model: data[0]?.model ?? "" };
  for (const r of data) {
    usage.calls += 1;
    if (!r.ok) usage.failed += 1;
    usage.inputTokens += r.input_tokens;
    usage.outputTokens += r.output_tokens;
    usage.cacheReadTokens += r.cache_read_tokens;
    kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 1);
  }
  usage.byKind = [...kinds.entries()].map(([kind, calls]) => ({ kind, calls })).sort((a, b) => b.calls - a.calls);
  return usage;
}
