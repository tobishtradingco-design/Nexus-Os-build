"use client";
import { useEffect, useState } from 'react';

interface SetupFieldStatus {
  key: string;
  label: string;
  placeholder: string;
  hint: string;
  dashboardUrl?: string;
  linkLabel?: string;
  generatable?: boolean;
  configured: boolean;
  source: string;
}

export default function SupabaseSetupCard({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [fields, setFields] = useState<SetupFieldStatus[]>([]);
  const [authActive, setAuthActive] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [probe, setProbe] = useState<any | null>(null);
  const [cliSteps, setCliSteps] = useState<Array<{ step: string; output: string }>>([]);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [activateLiveAuth, setActivateLiveAuth] = useState(false);

  async function loadStatus() {
    setLoading(true);
    const res = await fetch('/api/supabase/setup', { cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    setLoading(false);
    if (res.ok && Array.isArray(d.fields)) {
      setFields(d.fields);
      setAuthActive(Boolean(d.authActive));
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const values: Record<string, string> = {};
    for (const f of fields) {
      const v = drafts[f.key]?.trim();
      if (v) values[f.key] = v;
    }
    if (!Object.keys(values).length) {
      setNotice({ tone: 'err', text: 'Enter at least one secret value or generate NEXPULSE_ROOT_KEY.' });
      return;
    }

    setBusy('save');
    setNotice(null);
    const res = await fetch('/api/supabase/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'save', values }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Could not save setup secrets.' });
      return;
    }
    setFields(d.fields ?? fields);
    setAuthActive(Boolean(d.authActive));
    setDrafts({});
    setNotice({
      tone: 'ok',
      text: `Saved ${d.updatedKeys?.join(', ') ?? 'secrets'} safely into .env.local (write-only server storage).`,
    });
  }

  async function handleGenerateRootKey() {
    setBusy('gen');
    setNotice(null);
    const res = await fetch('/api/supabase/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'save', generateRootKey: true }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Could not generate key.' });
      return;
    }
    setFields(d.fields ?? fields);
    setNotice({ tone: 'ok', text: 'Generated 256-bit NEXPULSE_ROOT_KEY on the server and saved to .env.local.' });
  }

  async function handleClear(key: string) {
    setBusy(`clear:${key}`);
    setNotice(null);
    const res = await fetch(`/api/supabase/setup?key=${encodeURIComponent(key)}`, {
      method: 'DELETE',
    });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (res.ok) {
      setFields(d.fields ?? fields);
      setNotice({ tone: 'ok', text: `Cleared ${key} from server env and .env.local.` });
    }
  }

  async function handleCheckConnection() {
    setBusy('check');
    setNotice(null);
    const res = await fetch('/api/supabase/check', { cache: 'no-store' });
    const d = await res.json().catch(() => ({ ok: false, message: 'Probe failed' }));
    setBusy(null);
    setProbe(d);
    setNotice({
      tone: d.reachable ? 'ok' : 'err',
      text: d.message ?? 'Connection checked.',
    });
  }

  async function handleCli(mode: 'dry_run' | 'push') {
    setBusy(mode);
    setNotice(null);
    setCliSteps([]);
    const res = await fetch('/api/supabase/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(
        mode === 'dry_run'
          ? { mode: 'dry_run' }
          : { mode: 'push', confirmPhrase, activateLiveAuth },
      ),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Supabase sync failed.' });
      return;
    }
    setCliSteps(d.steps ?? []);
    if (typeof d.authActive === 'boolean') setAuthActive(d.authActive);
    setConfirmPhrase('');
    setNotice({
      tone: 'ok',
      text:
        mode === 'dry_run'
          ? 'Dry-run succeeded against Nexus-Os-build.'
          : 'Remote schema migrations, config, and Edge Function pushed to Nexus-Os-build.',
    });
  }

  const setCount = fields.filter(f => f.configured).length;
  const cliReady =
    fields.find(f => f.key === 'SUPABASE_ACCESS_TOKEN')?.configured &&
    fields.find(f => f.key === 'SUPABASE_DB_PASSWORD')?.configured;

  return (
    <section className="rounded-xl border-2 border-[#C59B38]/60 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE4] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8E6A1E]">
            Nexus-Os-build · Project ref: lsqijnmotaojauddjkrz
          </p>
          <h2 className="mt-0.5 text-lg font-bold text-[#111318]">
            Supabase Setup Secrets (4 Required Keys)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Write-only form saved straight to server-side <code className="font-mono">.env.local</code> (mode 0600, gitignored). Values are never returned to the browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-lg border border-[#E5DFD1] bg-[#FCFBF8] px-3 py-1.5 font-semibold tabular-nums text-[#111318]">
            {setCount} / 4 Set
          </span>
          <span
            className={`rounded-lg border px-3 py-1.5 font-semibold ${
              authActive
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-amber-300 bg-[#FAF6EA] text-[#111318]'
            }`}
          >
            {authActive ? 'Live Supabase Active' : 'Demo Mode Gate Active'}
          </span>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            notice.tone === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-3">
        {loading ? (
          <p className="text-xs text-slate-500">Loading setup status…</p>
        ) : (
          <div className="divide-y divide-[#EFECE4] rounded-xl border border-[#E5DFD1]">
            {fields.map(field => (
              <div key={field.key} className="grid gap-3 p-4 md:grid-cols-12 md:items-center">
                <div className="md:col-span-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#111318]">{field.label}</span>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        field.configured ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {field.configured ? 'Set' : 'Missing'}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">{field.key}</div>
                  <p className="mt-0.5 text-xs text-slate-600">{field.hint}</p>
                  {field.dashboardUrl && (
                    <a
                      href={field.dashboardUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block text-xs font-semibold text-[#8E6A1E] underline decoration-[#C59B38]"
                    >
                      {field.linkLabel ?? 'Open in Supabase Dashboard'} →
                    </a>
                  )}
                </div>

                <div className="md:col-span-5">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={drafts[field.key] ?? ''}
                    onChange={e => setDrafts(prev => ({ ...prev, [field.key]: e.target.value }))}
                    placeholder={
                      field.configured
                        ? 'Configured on server — enter new value to rotate'
                        : field.placeholder
                    }
                    className="min-h-[44px] w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 font-mono text-xs text-[#111318] outline-none focus:border-[#C59B38]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 md:col-span-2">
                  {field.generatable && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={handleGenerateRootKey}
                      className="min-h-[40px] whitespace-nowrap rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1] disabled:opacity-50"
                    >
                      {busy === 'gen' ? 'Generating…' : 'Generate Key'}
                    </button>
                  )}
                  {field.configured && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => handleClear(field.key)}
                      className="min-h-[40px] rounded-lg border border-[#D8D1C0] px-2.5 text-xs text-slate-600 hover:border-red-300 hover:text-red-700 disabled:opacity-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={busy !== null}
            className="min-h-[44px] rounded-lg bg-[#111318] px-5 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
          >
            {busy === 'save' ? 'Saving…' : 'Save Setup Secrets'}
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={handleCheckConnection}
            className="min-h-[44px] rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-4 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1] disabled:opacity-50"
          >
            {busy === 'check' ? 'Checking…' : 'Check Nexus-Os-build Connection'}
          </button>

          {!compact && (
            <button
              type="button"
              disabled={busy !== null || !cliReady}
              onClick={() => handleCli('dry_run')}
              className="min-h-[44px] rounded-lg border border-[#D8D1C0] bg-white px-4 text-xs font-semibold text-[#111318] hover:border-[#C59B38] disabled:opacity-40"
            >
              {busy === 'dry_run' ? 'Running Dry-Run…' : 'Dry-Run Migrations'}
            </button>
          )}
        </div>
      </form>

      {probe && (
        <div className="rounded-lg border border-[#E5DFD1] bg-[#FCFBF8] p-3 text-xs space-y-1">
          <div className="font-semibold text-[#111318]">
            Connection Probe: {probe.reachable ? 'Reachable' : 'Unreachable'}
            {typeof probe.latencyMs === 'number' ? ` (${probe.latencyMs} ms)` : ''} ·{' '}
            {probe.schemaReady ? 'Schema Ready' : probe.needsMigration ? 'Migrations Needed' : 'Pending'}
          </div>
          <div className="text-slate-600">{probe.message}</div>
        </div>
      )}

      {/* Remote Push Confirmation Box */}
      <div className="rounded-xl border border-[#E5DFD1] bg-[#FCFBF8] p-4 space-y-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-[#111318]">
            Remote Sync to Nexus-Os-build (Optional One-Click Push)
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            Applies migrations <code className="font-mono">0001–0017</code>, pushes Auth/Storage settings from <code className="font-mono">supabase/config.jsonc</code>, and deploys <code className="font-mono">nexpulse-pulse-sweep</code>. Requires Access Token + DB Password saved above.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={activateLiveAuth}
            onChange={e => setActivateLiveAuth(e.target.checked)}
          />
          Switch <code className="font-mono">NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE=true</code> after push completes
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={confirmPhrase}
            onChange={e => setConfirmPhrase(e.target.value)}
            placeholder='Type "PUSH NEXUS-OS-BUILD" to enable'
            className="min-h-[42px] flex-1 min-w-[220px] rounded-lg border border-[#D8D1C0] bg-white px-3 font-mono text-xs"
          />
          <button
            type="button"
            disabled={busy !== null || !cliReady || confirmPhrase.trim() !== 'PUSH NEXUS-OS-BUILD'}
            onClick={() => handleCli('push')}
            className="min-h-[42px] rounded-lg bg-[#8E6A1E] px-4 text-xs font-semibold text-white hover:bg-[#755615] disabled:opacity-40"
          >
            {busy === 'push' ? 'Pushing Remote…' : 'Link & Push to Nexus-Os-build'}
          </button>
        </div>
      </div>

      {cliSteps.length > 0 && (
        <div className="space-y-2 rounded-lg border border-[#E5DFD1] bg-[#111318] p-4 text-xs text-[#F8F7F4]">
          {cliSteps.map(s => (
            <div key={s.step}>
              <div className="font-mono font-semibold text-[#E5C76B]">$ supabase {s.step}</div>
              <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-200">{s.output}</pre>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
