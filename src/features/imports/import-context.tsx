"use client";

import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";

type ImportApi = {
  isOpen: boolean;
  /** A file handed over by a drop zone elsewhere in the app; the dialog starts with it. */
  pendingFile: File | null;
  open: (file?: File) => void;
  close: () => void;
  takeFile: () => File | null;
};

const ImportContext = createContext<ImportApi | null>(null);

/** One import dialog for the whole app: DO listing, appointment sheet or treatment master. */
export function ImportProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  const open = useCallback((file?: File) => {
    setPendingFile(file ?? null);
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    setPendingFile(null);
  }, []);
  const takeFile = useCallback(() => {
    const f = pendingFile;
    if (f) setPendingFile(null);
    return f;
  }, [pendingFile]);

  const value = useMemo(
    () => ({ isOpen, pendingFile, open, close, takeFile }),
    [isOpen, pendingFile, open, close, takeFile],
  );
  return <ImportContext value={value}>{children}</ImportContext>;
}

export function useImport(): ImportApi {
  const ctx = use(ImportContext);
  if (!ctx) throw new Error("useImport must be used inside <ImportProvider>");
  return ctx;
}
