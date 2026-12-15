import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { serverEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

/** Server-side refusal fallback: if the model declines, the API retries on its recommended fallback. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** Claude could not handle the request. `message` is written for staff and safe to show. */
export class AIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AIError";
  }
}

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

let cached: Anthropic | null = null;

export function aiEnabled(): boolean {
  return !!serverEnv().anthropicApiKey;
}

export function anthropic(): Anthropic {
  const { anthropicApiKey } = serverEnv();
  if (!anthropicApiKey) {
    throw new AIError("Claude isn't set up yet (ANTHROPIC_API_KEY is missing). Ask the admin.");
  }
  cached ??= new Anthropic({ apiKey: anthropicApiKey, timeout: 120_000, maxRetries: 2 });
  return cached;
}

/** "parse" = reading typed bookings and corrections; everything else uses the default model. */
export function aiModel(job: "parse" | "default" = "default"): string {
  const env = serverEnv();
  return job === "parse" ? env.claudeModelParse : env.claudeModel;
}

/**
 * Beta flags + fallback setting for a request to `model`. Haiku has no server-side fallback (a
 * list of fallback models is a 400 there), so a Haiku request goes without it.
 */
export function fallbackParams(model: string): { betas: string[]; fallbacks: "default" } | Record<string, never> {
  if (!serverEnv().claudeFallbacks || model.startsWith("claude-haiku")) return {};
  return { betas: [FALLBACK_BETA], fallbacks: "default" };
}

/** Turn SDK errors into a sentence for staff. Nothing is saved when this is thrown. */
export function toAIError(error: unknown): AIError {
  if (error instanceof AIError) return error;
  if (error instanceof Anthropic.APIConnectionError) {
    return new AIError("Couldn't reach Claude (network problem). Nothing was saved. Please try again in a minute.");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AIError("Claude is busy right now (rate limit). Nothing was saved. Please try again shortly.");
  }
  if (error instanceof Anthropic.AuthenticationError) {
    console.error("[ai] authentication failed: check ANTHROPIC_API_KEY");
    return new AIError("Claude rejected the API key. Nothing was saved. Please tell the admin.");
  }
  if (error instanceof Anthropic.APIError) {
    console.error("[ai] API error", error.status, error.message);
    return new AIError(`Claude returned an error (${error.status ?? "unknown"}). Nothing was saved. Please try again.`);
  }
  console.error("[ai] unexpected error", error);
  return new AIError("Something went wrong while asking Claude. Nothing was saved. Please try again.");
}

type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

/** Record one Claude request (who, kind, tokens, latency). Message content is never stored. */
export async function logAiCall(
  kind: string,
  startedAt: number,
  usage: Usage | null,
  error?: string,
  model: string = aiModel(),
) {
  try {
    const supabase = await createClient();
    await supabase.rpc("log_ai_call", {
      p_kind: kind,
      p_model: model,
      p_input_tokens: usage?.input_tokens ?? 0,
      p_output_tokens: usage?.output_tokens ?? 0,
      p_cache_read_tokens: usage?.cache_read_input_tokens ?? 0,
      p_duration_ms: Math.round(performance.now() - startedAt),
      p_ok: !error,
      p_error: error ?? "",
    });
  } catch {
    // Usage logging must never break the request it describes.
  }
}

/**
 * One structured-output request: Claude must answer with JSON matching `schema`.
 * Throws AIError (with a staff-facing message) on any failure.
 */
export async function jsonCall<T = Record<string, unknown>>(opts: {
  kind: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort: Effort;
  maxTokens?: number;
  /** Defaults to the default model; bookings pass `aiModel("parse")`. */
  model?: string;
}): Promise<T> {
  const client = anthropic();
  const model = opts.model ?? aiModel();
  const startedAt = performance.now();
  let usage: Usage | null = null;
  try {
    const response = await client.beta.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 16000,
      ...fallbackParams(model),
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: opts.user }],
      output_config: { effort: opts.effort, format: { type: "json_schema", schema: opts.schema } },
    });
    usage = response.usage;
    if (response.stop_reason === "refusal") {
      throw new AIError("Claude couldn't process this message. Please rephrase it and send again.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new AIError("That message is too long to read in one go. Please split it into smaller parts.");
    }
    let text: string | null = null;
    for (const block of response.content) {
      if (block.type === "text") {
        text = block.text;
        break;
      }
    }
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new AIError("Claude's answer couldn't be read. Nothing was saved. Please send it again.");
    }
    void logAiCall(opts.kind, startedAt, usage, undefined, model);
    return data as T;
  } catch (error) {
    const aiError = toAIError(error);
    void logAiCall(opts.kind, startedAt, usage, aiError.message, model);
    throw aiError;
  }
}
