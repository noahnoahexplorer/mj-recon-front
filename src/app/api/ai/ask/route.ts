import type Anthropic from "@anthropic-ai/sdk";

import { askTools, cardForTool, describeToolCall, runAskTool } from "@/features/ask/tools";
import { getSessionUser } from "@/features/auth/session";
import type { AskEvent } from "@/features/intake/types";
import { getEngineSettings } from "@/features/reference/engine";
import { aiEnabled, aiModel, anthropic, fallbackParams, logAiCall, toAIError, type Effort } from "@/lib/ai/client";
import { ASK_SYSTEM } from "@/lib/ai/prompts";
import { redactIds } from "@/lib/ai/redact";
import { formatWeekdayLong, todayIso } from "@/lib/dates";
import { serverEnv } from "@/lib/env";

const MAX_TURNS = 8;
const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

type Messages = Anthropic.Beta.BetaMessageParam[];

/**
 * Data questions ("how many NAD drips last week?"). Claude answers only from tool results, and
 * every tool reads as the signed-in staff member. The answer streams back as newline-delimited
 * JSON events: status notes while tools run, then the text.
 */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Please sign in.", { status: 401 });

  let question = "";
  try {
    const body = (await request.json()) as { question?: unknown };
    question = typeof body.question === "string" ? body.question.trim() : "";
  } catch {
    question = "";
  }
  if (!question || question.length > 2000) {
    return new Response("Ask a question of up to 2000 characters.", { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      const startedAt = performance.now();
      const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
      let failure = "";
      try {
        if (!aiEnabled()) {
          send({ type: "error", text: "Claude isn't set up yet (ANTHROPIC_API_KEY is missing). Ask the admin." });
          return;
        }
        const settings = await getEngineSettings();
        const tools = askTools(settings.doctors);
        const today = todayIso();
        const effort = EFFORTS.includes(serverEnv().claudeEffortAsk as Effort) ? (serverEnv().claudeEffortAsk as Effort) : "medium";
        const messages: Messages = [
          {
            role: "user",
            content: `Today is ${today} (${formatWeekdayLong(today)}).\nQuestion: ${redactIds(question).text}`,
          },
        ];

        for (let turn = 0; turn < MAX_TURNS; turn += 1) {
          const run = anthropic().beta.messages.stream(
            {
              model: aiModel(),
              max_tokens: 16000,
              ...fallbackParams(aiModel()),
              system: [{ type: "text", text: ASK_SYSTEM, cache_control: { type: "ephemeral" } }],
              tools,
              messages,
              output_config: { effort },
            },
            { signal: request.signal },
          );
          let streamed = false;
          run.on("text", (delta) => {
            streamed = true;
            send({ type: "delta", text: delta });
          });
          const message = await run.finalMessage();
          usage.input_tokens += message.usage.input_tokens ?? 0;
          usage.output_tokens += message.usage.output_tokens ?? 0;
          usage.cache_read_input_tokens += message.usage.cache_read_input_tokens ?? 0;

          if (message.stop_reason === "refusal") {
            send({ type: "error", text: "Claude declined this question. Try rephrasing it." });
            return;
          }
          messages.push({ role: "assistant", content: message.content });
          if (message.stop_reason === "pause_turn") continue;

          const toolUses = message.content.filter(
            (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use",
          );
          if (toolUses.length === 0) {
            send({ type: "done" });
            return;
          }
          // Text written before a tool call is thinking out loud, not the answer: take it back.
          if (streamed) send({ type: "reset" });
          if (message.stop_reason === "max_tokens") {
            send({ type: "error", text: "That question needs too much data at once. Please narrow it down." });
            return;
          }

          const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
          for (const use of toolUses) {
            send({ type: "status", text: describeToolCall(use.name, use.input) });
            try {
              const output = await runAskTool(use.name, use.input);
              // The same data, as something the person can tap in the chat.
              const card = cardForTool(use.name, use.input, output);
              if (card) send({ type: "card", card });
              results.push({
                type: "tool_result",
                tool_use_id: use.id,
                content: JSON.stringify(output).slice(0, 60_000),
              });
            } catch (error) {
              // Tool failures go back to Claude, which can correct its input or explain.
              results.push({
                type: "tool_result",
                tool_use_id: use.id,
                is_error: true,
                content: `Error: ${error instanceof Error ? error.message : "tool failed"}`,
              });
            }
          }
          messages.push({ role: "user", content: results });
          send({ type: "status", text: "Putting the answer together…" });
        }
        send({
          type: "error",
          text: "That question needed too many steps. Please narrow it down, for example to a date range or a doctor.",
        });
      } catch (error) {
        if (request.signal.aborted) return;
        failure = toAIError(error).message;
        send({ type: "error", text: failure.replaceAll(" Nothing was saved.", "") });
      } finally {
        if (!request.signal.aborted) void logAiCall("ask", startedAt, usage, failure || undefined);
        try {
          controller.close();
        } catch {
          // already closed by an abort
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
