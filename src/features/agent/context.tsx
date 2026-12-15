"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { saveAppointmentsAction } from "@/features/appointments/actions";
import { draftBlockers } from "@/features/appointments/draft";
import type { ApptDraft } from "@/features/appointments/types";
import { importFileAction } from "@/features/imports/actions";
import { intakeAction, refineDraftsAction } from "@/features/intake/actions";
import { streamAsk } from "@/features/intake/ask-client";
import type { AgentCard } from "@/features/intake/types";
import { useApp } from "@/features/reference/context";
import { useViewMode } from "@/features/view/context";
import { formatDay, type IsoDate } from "@/lib/dates";
import { plural } from "@/lib/utils";
import type { AgentMessage, DraftsMessage, TextMessage } from "./types";

/**
 * MJ AI, the agent the whole app is built around. One conversation follows the person from the
 * home screen to the dock beside any page and to the chat tab on a phone. Every message goes to
 * Claude; what comes back is something to confirm (drafts, status changes, edits) or to read (an
 * answer with the data it used). Nothing is written without a person's confirmation.
 */
type AgentApi = {
  messages: AgentMessage[];
  busy: boolean;
  /** An answer is streaming in (it can be stopped). */
  streaming: boolean;
  /** The text in the composer (shared, so a suggestion can fill it from anywhere). */
  input: string;
  setInput: (text: string) => void;
  /** The day a booking lands on when the message does not say. */
  contextDate: IsoDate;
  setContextDate: (date: IsoDate | null) => void;
  send: (text: string, opts?: { defaultDate?: IsoDate }) => void;
  attach: (file: File) => void;
  stop: () => void;
  /** Start a new conversation. */
  reset: () => void;
  /** Record something on a message (e.g. which proposal was confirmed). */
  updateMessage: (id: string, update: (message: AgentMessage) => AgentMessage) => void;
  /** Drafts waiting to be saved: further messages are corrections to them. */
  openBatch: DraftsMessage | null;
  changeDrafts: (id: string, drafts: ApptDraft[]) => void;
  saveBatch: (id: string) => void;
  discardBatch: (id: string) => void;
  /** Desktop: the agent panel docked beside the page. */
  dockOpen: boolean;
  setDockOpen: (open: boolean) => void;
  /**
   * Bring MJ AI to hand from anywhere, optionally with something to say: `submit` sends it,
   * otherwise it is placed in the composer (`select` highlights it, so typing replaces it).
   */
  summon: (opts?: { text?: string; submit?: boolean; select?: boolean; defaultDate?: IsoDate }) => void;
  registerComposer: (focus: FocusComposer) => () => void;
  /** The form for keying one in by hand. */
  manual: { open: boolean; date: IsoDate; seq: number };
  newAppointment: (date?: IsoDate) => void;
  closeManual: () => void;
};

type FocusComposer = (opts?: { select?: boolean }) => void;

const AgentContext = createContext<AgentApi | null>(null);

const QUESTION_RE =
  /^(how|what|what's|whats|which|who|whose|when|where|why|show|list|count|any|is|are|was|were|do|does|did|berapa|apa|siapa|bila)\b/i;
const ACTION_RE =
  /\b(move|reschedule|change|cancel|cancelled|book|add|remove|delete|postpone|postponed|mark|no[\s-]?show|done)\b/i;

/** Obvious questions skip the reading step and go straight to the data assistant. */
export function looksLikeQuestion(text: string) {
  const s = text.trim();
  if (s.length > 300 || s.includes("\n")) return false;
  if (ACTION_RE.test(s) && !s.endsWith("?")) return false;
  return s.endsWith("?") || QUESTION_RE.test(s);
}

function cardKey(c: AgentCard) {
  if (c.kind === "rooms") return `m:${c.date}:${c.at}`;
  return c.kind === "recon" ? `r:${c.from}:${c.to}` : `a:${c.label}:${c.from}:${c.to}`;
}

export function AgentProvider({ children }: { children: ReactNode }) {
  const { today } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const mode = useViewMode();

  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [input, setInput] = useState("");
  const [pickedDate, setPickedDate] = useState<IsoDate | null>(null);
  const [dockOpen, setDockOpen] = useState(false);
  const [manual, setManual] = useState<{ open: boolean; date: IsoDate; seq: number }>({ open: false, date: today, seq: 0 });

  const contextDate = pickedDate ?? today;

  // The latest values, for callbacks that outlive a render (a stream, a pending save).
  const live = useRef({ messages, busy, contextDate, pathname, mode, dockOpen });
  useEffect(() => {
    live.current = { messages, busy, contextDate, pathname, mode, dockOpen };
  });

  const seq = useRef(0);
  const newId = useCallback(() => {
    seq.current += 1;
    return `m${seq.current}`;
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const focusRef = useRef<FocusComposer | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const swap = useCallback((id: string, next: AgentMessage) => {
    setMessages((list) => list.map((m) => (m.id === id ? next : m)));
  }, []);

  const updateMessage = useCallback((id: string, update: (message: AgentMessage) => AgentMessage) => {
    setMessages((list) => list.map((m) => (m.id === id ? update(m) : m)));
  }, []);

  const say = useCallback(
    (id: string, text: string, extra: Partial<TextMessage> = {}) =>
      swap(id, { id, role: "agent", kind: "text", text, note: "", done: true, cards: [], answered: false, ...extra }),
    [swap],
  );

  /** A question: the data assistant answers, streaming, with the data it looked at as cards. */
  const ask = useCallback(
    async (question: string, id: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      swap(id, { id, role: "agent", kind: "text", text: "", note: "Thinking…", done: false, cards: [], answered: true });
      setStreaming(true);
      await streamAsk(question, controller.signal, (event) => {
        setMessages((list) =>
          list.map((m) => {
            if (m.id !== id || m.role !== "agent" || m.kind !== "text") return m;
            switch (event.type) {
              case "status":
                return { ...m, note: event.text };
              case "delta":
                return { ...m, text: m.text + event.text, note: "" };
              case "reset":
                return { ...m, text: "" };
              case "card":
                return { ...m, cards: [...m.cards.filter((c) => cardKey(c) !== cardKey(event.card)), event.card].slice(-3) };
              case "done":
                return { ...m, done: true, note: "" };
              case "error":
                return { ...m, done: true, note: "", text: event.text, error: true, retry: question, cards: [], answered: false };
            }
          }),
        );
      });
      // The stream ended (or was stopped): whatever arrived is the answer.
      setMessages((list) =>
        list.map((m) =>
          m.id === id && m.role === "agent" && m.kind === "text" && !m.done
            ? { ...m, done: true, note: "", text: m.text || "Stopped." }
            : m,
        ),
      );
      setStreaming(false);
      setBusy(false);
    },
    [swap],
  );

  /** Anything else: Claude reads the message and says what it is. */
  const read = useCallback(
    async (text: string, date: IsoDate, id: string) => {
      const res = await intakeAction(text, date);
      if (!res.ok) {
        say(id, res.error, { error: true, retry: text });
        setBusy(false);
        return;
      }
      const result = res.data;
      if (result.kind === "question") {
        await ask(result.question, id);
        return;
      }
      if (result.kind === "drafts") swap(id, { id, role: "agent", kind: "drafts", drafts: result.drafts, state: "open" });
      else if (result.kind === "status") swap(id, { id, role: "agent", kind: "status", proposals: result.proposals, applied: {} });
      else if (result.kind === "edits") swap(id, { id, role: "agent", kind: "edits", proposals: result.proposals, applied: [] });
      else say(id, result.text);
      setBusy(false);
    },
    [ask, say, swap],
  );

  /** Drafts are open: the message is a correction to them ("2: time 3pm", "all in VIP 2"). */
  const correct = useCallback(
    async (batch: DraftsMessage, text: string, id: string) => {
      const res = await refineDraftsAction(batch.drafts, text);
      if (!res.ok) {
        say(id, res.error, { error: true });
        setBusy(false);
        return;
      }
      setMessages((list) =>
        list.map((m) =>
          m.id === batch.id
            ? { ...batch, state: "replaced" }
            : m.id === id
              ? { id, role: "agent", kind: "drafts", drafts: res.data, state: "open" }
              : m,
        ),
      );
      setBusy(false);
    },
    [say],
  );

  const send = useCallback(
    (raw: string, opts: { defaultDate?: IsoDate } = {}) => {
      const text = raw.trim();
      if (!text || live.current.busy) return;
      const batch =
        [...live.current.messages]
          .reverse()
          .find((m): m is DraftsMessage => m.role === "agent" && m.kind === "drafts" && m.state === "open") ?? null;
      const question = looksLikeQuestion(text);
      const id = newId();
      const label = question ? "Thinking…" : batch ? "Updating the drafts…" : "Reading your message…";
      setMessages((list) => [...list, { id: newId(), role: "user", text }, { id, role: "agent", kind: "working", label }]);
      setBusy(true);
      live.current.busy = true;
      if (question) void ask(text, id);
      else if (batch) void correct(batch, text, id);
      else void read(text, opts.defaultDate ?? live.current.contextDate, id);
    },
    [ask, correct, newId, read],
  );

  /** A file dropped into the chat: recognised by its content and imported. */
  const attach = useCallback(
    (file: File) => {
      if (live.current.busy) return;
      const id = newId();
      setMessages((list) => [
        ...list,
        { id: newId(), role: "user", text: "", file: file.name },
        { id, role: "agent", kind: "working", label: "Reading the file…" },
      ]);
      setBusy(true);
      live.current.busy = true;
      void (async () => {
        const body = new FormData();
        body.set("file", file);
        const res = await importFileAction(body);
        if (res.ok) swap(id, { id, role: "agent", kind: "import", result: res.data });
        else say(id, res.error, { error: true });
        setBusy(false);
      })();
    },
    [newId, say, swap],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setInput("");
    setBusy(false);
    setStreaming(false);
  }, []);

  const changeDrafts = useCallback((id: string, drafts: ApptDraft[]) => {
    setMessages((list) =>
      list.map((m) =>
        m.id === id && m.role === "agent" && m.kind === "drafts"
          ? drafts.length
            ? { ...m, drafts }
            : { ...m, drafts, state: "discarded" }
          : m,
      ),
    );
  }, []);

  const saveBatch = useCallback(
    (id: string) => {
      const batch = live.current.messages.find(
        (m): m is DraftsMessage => m.id === id && m.role === "agent" && m.kind === "drafts",
      );
      if (!batch || batch.state !== "open") return;
      if (batch.drafts.some((d) => draftBlockers(d).length > 0)) {
        toast.error("One of them still needs a name, a date or a doctor.");
        return;
      }
      swap(id, { ...batch, state: "saving" });
      void (async () => {
        const res = await saveAppointmentsAction(batch.drafts, "ai");
        if (!res.ok) {
          toast.error(res.error);
          swap(id, { ...batch, state: "open" });
          return;
        }
        const { ids, dates } = res.data;
        const first = [...dates].sort()[0];
        swap(id, { ...batch, state: "saved", saved: { ids, dates } });
        toast.success(`${plural(ids.length, "appointment")} saved`, {
          description: dates.length === 1 ? formatDay(first) : `${dates.length} days`,
        });
        // On the schedule, show the day they landed on and flash the new cards.
        if (live.current.pathname.startsWith("/schedule")) router.push(`/schedule?date=${first}&hl=${ids.join(".")}`);
      })();
    },
    [router, swap],
  );

  const discardBatch = useCallback((id: string) => {
    setMessages((list) =>
      list.map((m) => (m.id === id && m.role === "agent" && m.kind === "drafts" ? { ...m, state: "discarded" } : m)),
    );
  }, []);

  const registerComposer = useCallback((focus: FocusComposer) => {
    focusRef.current = focus;
    return () => {
      if (focusRef.current === focus) focusRef.current = null;
    };
  }, []);

  const summon = useCallback(
    (opts: { text?: string; submit?: boolean; select?: boolean; defaultDate?: IsoDate } = {}) => {
      if (opts.defaultDate) setPickedDate(opts.defaultDate);
      if (opts.text && !opts.submit) setInput(opts.text);
      const { pathname: path, mode: view } = live.current;
      if (path !== "/") {
        if (view === "mobile") router.push("/");
        else setDockOpen(true);
      }
      if (opts.text && opts.submit) send(opts.text, { defaultDate: opts.defaultDate });
      // After the dock (or the chat screen) has mounted its composer.
      setTimeout(() => focusRef.current?.({ select: opts.select }), 90);
    },
    [router, send],
  );

  // Ctrl / Cmd + K from anywhere.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      const { pathname: path, mode: view, dockOpen: open } = live.current;
      if (view === "desktop" && path !== "/" && open) setDockOpen(false);
      else summon();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [summon]);

  const newAppointment = useCallback(
    (date?: IsoDate) => setManual((m) => ({ open: true, date: date ?? live.current.contextDate, seq: m.seq + 1 })),
    [],
  );
  const closeManual = useCallback(() => setManual((m) => ({ ...m, open: false })), []);

  const openBatch = useMemo(
    () =>
      [...messages]
        .reverse()
        .find((m): m is DraftsMessage => m.role === "agent" && m.kind === "drafts" && (m.state === "open" || m.state === "saving")) ??
      null,
    [messages],
  );

  const value = useMemo<AgentApi>(
    () => ({
      messages,
      busy,
      streaming,
      input,
      setInput,
      contextDate,
      setContextDate: setPickedDate,
      send,
      attach,
      stop,
      reset,
      updateMessage,
      openBatch,
      changeDrafts,
      saveBatch,
      discardBatch,
      dockOpen,
      setDockOpen,
      summon,
      registerComposer,
      manual,
      newAppointment,
      closeManual,
    }),
    [
      messages, busy, streaming, input, contextDate, send, attach, stop, reset, updateMessage, openBatch, changeDrafts,
      saveBatch, discardBatch,
      dockOpen, summon, registerComposer, manual, newAppointment, closeManual,
    ],
  );

  return <AgentContext value={value}>{children}</AgentContext>;
}

export function useAgent(): AgentApi {
  const ctx = use(AgentContext);
  if (!ctx) throw new Error("useAgent must be used inside <AgentProvider>");
  return ctx;
}
