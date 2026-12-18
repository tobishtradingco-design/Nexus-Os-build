"use client";
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';

/**
 * Subscribes to live Supabase Postgres changes when Supabase auth/runtime is active.
 * In In-Memory Demo Mode (or when credentials/auth flag are inactive), acts as a silent no-op.
 */
export function useSupabaseRealtime(tables: string[], enabled = true) {
  const router = useRouter();
  const refreshTimer = useRef<number | null>(null);
  const tableKey = tables.join(',');

  useEffect(() => {
    if (!enabled) return;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const authActive = process.env.NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE !== 'false';
    if (!url || !key || !authActive || !tableKey) return;

    const client = createBrowserClient(url, key);
    const channel = client.channel(`nexpulse-rt:${tableKey}`);

    for (const table of tables) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => {
          if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
          refreshTimer.current = window.setTimeout(() => {
            router.refresh();
          }, 400);
        },
      );
    }

    channel.subscribe();

    return () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
      client.removeChannel(channel).catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, tableKey, router]);
}
