"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { getBrowserClient } from "@/lib/supabase/client";

/**
 * Keeps a screen live: when another staff member (or an import) changes an appointment, the
 * current route's data is re-read. Only a "something changed" signal travels over the socket;
 * the data itself is always fetched through the server with the usual checks.
 */
export function RealtimeRefresh({ table = "appointments" }: { table?: "appointments" }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = getBrowserClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`live:${table}`)
      .on("postgres_changes", { event: "*", schema: "public", table }, () => {
        // Bursts (an import touches hundreds of rows) collapse into one refresh.
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => router.refresh(), 500);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [router, table]);

  return null;
}
