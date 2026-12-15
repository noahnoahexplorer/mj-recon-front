import type { AskEvent } from "./types";

/**
 * Ask the data assistant a question and receive its events as they arrive (status notes while it
 * reads the data, then the answer text). Transport only: the caller decides what to show.
 * Resolves when the stream ends; an aborted request resolves silently.
 */
export async function streamAsk(question: string, signal: AbortSignal, onEvent: (event: AskEvent) => void): Promise<void> {
  try {
    const res = await fetch("/api/ai/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question }),
      signal,
    });
    if (!res.ok || !res.body) {
      onEvent({
        type: "error",
        text: res.status === 401 ? "Your session has ended. Please sign in again." : "Couldn't reach the assistant. Please try again.",
      });
      return;
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let finished = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        const event = JSON.parse(line) as AskEvent;
        onEvent(event);
        if (event.type === "error" || event.type === "done") finished = true;
      }
    }
    if (!finished) onEvent({ type: "done" });
  } catch (error) {
    if ((error as Error).name === "AbortError") return;
    onEvent({ type: "error", text: "The connection dropped before Claude finished. Please try again." });
  }
}
