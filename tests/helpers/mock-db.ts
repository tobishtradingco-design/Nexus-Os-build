import { vi } from 'vitest';

export type MockResult = { data?: unknown; error?: unknown; count?: number | null };
export type Handler = MockResult | ((ctx: { n: number; args: unknown[] }) => MockResult);
export interface LogEntry { table: string; op: string; args: unknown[]; chain: string[] }

const WRITES = ['insert', 'update', 'delete', 'upsert'];

/** In-memory stand-in for the Supabase client. Results are keyed by "table.operation". */
export function createMockDb(config: Record<string, Handler> = {}) {
  const log: LogEntry[] = [];
  const counts: Record<string, number> = {};
  const upload = vi.fn(async () => ({ error: null }));
  const createSignedUrls = vi.fn(async (paths: string[]) => ({ data: paths.map(p => ({ path: p, signedUrl: `https://signed.test/${p}`, error: null })), error: null }));

  const resolve = (entry: LogEntry) => {
    log.push(entry);
    const key = `${entry.table}.${entry.op}`;
    counts[key] = (counts[key] ?? 0) + 1;
    const h = config[key];
    const r = typeof h === 'function' ? h({ n: counts[key], args: entry.args }) : h;
    return { data: null as any, error: null as any, count: null as any, ...(r ?? {}) };
  };

  const from = (table: string) => {
    let op = 'select'; let opArgs: unknown[] = []; let locked = false; const chain: string[] = [];
    const builder: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === 'then') return (ok: any, fail: any) => Promise.resolve(resolve({ table, op, args: opArgs, chain })).then(ok, fail);
        return (...args: unknown[]) => {
          chain.push(prop);
          if (!locked && WRITES.includes(prop)) { op = prop; opArgs = args; locked = true; }
          else if (!locked && prop === 'select') opArgs = args; // read columns, so a handler can tell two selects on one table apart
          if (prop === 'single' || prop === 'maybeSingle') {
            const r = resolve({ table, op, args: opArgs, chain });
            return Promise.resolve({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data });
          }
          return builder;
        };
      },
    });
    return builder;
  };

  return {
    client: { from, rpc: (name: string, args: unknown) => Promise.resolve(resolve({ table: 'rpc', op: name, args: [args], chain: [] })), storage: { from: () => ({ upload, createSignedUrls }) } },
    log, upload,
    find: (table: string, op: string) => log.find(e => e.table === table && e.op === op),
    all: (table: string, op: string) => log.filter(e => e.table === table && e.op === op),
  };
}

