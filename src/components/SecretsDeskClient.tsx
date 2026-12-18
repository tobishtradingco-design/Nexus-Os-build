"use client";

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { AIProviderId, HandshakeResult } from '@/modules/ai/router';
import type { ProductionBootCheck, SecretEnvironment, SecretMetadata } from '@/modules/secrets/desk';

interface RootKeyStatus {
  mode: 'external-env' | 'ephemeral-runtime' | 'unavailable';
  reference: string;
}

interface ResolutionDiagnostic {
  key: string;
  found: boolean;
  source: 'secrets-desk' | 'mock-demo' | 'env' | 'unset';
  environment: SecretEnvironment;
  isMock: boolean;
  secretId: string | null;
  maskedPreview: string | null;
}

interface AiProviderReadinessItem {
  id: AIProviderId;
  label: string;
  description: string;
  defaultModel: string;
  models: readonly string[];
  requiredSecretKeys: readonly string[];
  supportsProd: boolean;
  configured: boolean;
  authMode: string;
  isMock: boolean;
}

const KNOWN_KEY_SUGGESTIONS = [
  'STRIPE_API_KEY',
  'CRON_SECRET',
  'APP_SIGNING_SECRET',
  'WHATSAPP_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET',
  'MPESA_ENV',
  'MPESA_SHORTCODE',
  'MPESA_CONSUMER_KEY',
  'MPESA_CONSUMER_SECRET',
  'MPESA_INITIATOR_NAME',
  'MPESA_SECURITY_CREDENTIAL',
  'MPESA_CALLBACK_SECRET',
  'MPESA_CALLBACK_URL',
  'MPESA_TIMEOUT_URL',
  'NEXT_PUBLIC_APP_URL',
  'OPENROUTER_API_KEY',
  'GEMINI_API_KEY',
  'AI_API_KEY',
  'AI_BASE_URL',
  'OLLAMA_BASE_URL',
];

const ENVIRONMENTS: SecretEnvironment[] = ['dev', 'demo', 'staging', 'prod'];

function fmtTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-KE', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export default function SecretsDeskClient(props: {
  initialSecrets: SecretMetadata[];
  activeEnvironment: SecretEnvironment;
  demoMode: boolean;
  rootKeyStatus: RootKeyStatus;
  storageProvider: string;
  productionGuard?: ProductionBootCheck;
  initialAiProviders?: AiProviderReadinessItem[];
  canWrite: boolean;
  canDelete: boolean;
}) {
  const [secrets, setSecrets] = useState<SecretMetadata[]>(props.initialSecrets);
  const [activeEnvironment, setActiveEnvironment] = useState<SecretEnvironment>(props.activeEnvironment);
  const [rootKeyStatus, setRootKeyStatus] = useState<RootKeyStatus>(props.rootKeyStatus);

  // Filters
  const [envFilter, setEnvFilter] = useState<'all' | SecretEnvironment>('all');
  const [hideMocks, setHideMocks] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Form Drawer / Rotate Mode
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState('');
  const [formValue, setFormValue] = useState('');
  const [formEnv, setFormEnv] = useState<SecretEnvironment>(props.activeEnvironment);
  const [formIsMock, setFormIsMock] = useState(false);
  const [formDesc, setFormDesc] = useState('');
  const [showDraftValue, setShowDraftValue] = useState(false);

  // Operations State
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClearMocks, setConfirmClearMocks] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Temporary Reveal Map (auto-expires after 15 seconds)
  const [revealedMap, setRevealedMap] = useState<Record<string, { value: string; expiresAt: number }>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Runtime Resolver Tester
  const [probeKey, setProbeKey] = useState('CRON_SECRET');
  const [probeEnv, setProbeEnv] = useState<'active' | SecretEnvironment>('active');
  const [probeAllowMock, setProbeAllowMock] = useState<boolean>(props.demoMode || props.activeEnvironment !== 'prod');
  const [probeResult, setProbeResult] = useState<ResolutionDiagnostic | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);

  // AI Provider & Handshake Router
  const [aiProviders, setAiProviders] = useState<AiProviderReadinessItem[]>(props.initialAiProviders ?? []);
  const [aiProvider, setAiProvider] = useState<AIProviderId>('openrouter');
  const [aiModel, setAiModel] = useState<string>('openrouter/free');
  const [aiTimeoutMs, setAiTimeoutMs] = useState<number>(8000);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<HandshakeResult | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setRevealedMap(prev => {
        const keys = Object.keys(prev);
        if (!keys.some(id => prev[id].expiresAt <= now)) return prev;
        const next: Record<string, { value: string; expiresAt: number }> = {};
        for (const id of keys) {
          if (prev[id].expiresAt > now) next[id] = prev[id];
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  async function refreshList() {
    const [res, aiRes] = await Promise.all([
      fetch('/api/admin/secrets-desk', { cache: 'no-store' }),
      fetch('/api/admin/ai/handshake', { cache: 'no-store' }),
    ]);
    if (res.ok) {
      const data = await res.json();
      setSecrets(data.secrets ?? []);
      if (data.activeEnvironment) setActiveEnvironment(data.activeEnvironment);
      if (data.rootKeyStatus) setRootKeyStatus(data.rootKeyStatus);
    }
    if (aiRes.ok) {
      const aiJson = await aiRes.json();
      if (Array.isArray(aiJson.providers)) setAiProviders(aiJson.providers);
    }
  }

  async function handleSaveSecret(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);

    const normalizedKey = formKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert',
        key: normalizedKey,
        value: formValue,
        environment: formEnv,
        isMock: formEnv === 'prod' ? false : formIsMock,
        description: formDesc.trim() || null,
      }),
    });

    const data = await res.json().catch(() => ({}));
    setBusy(false);

    if (!res.ok) {
      setNotice({ tone: 'err', text: data.error ?? 'Could not store secret.' });
      return;
    }

    // Clear raw secret value immediately from UI memory
    setFormValue('');
    setFormKey('');
    setFormDesc('');
    setFormIsMock(false);
    setShowDraftValue(false);
    setFormOpen(false);
    setNotice({ tone: 'ok', text: `Encrypted and activated ${data.secret?.key} (${data.secret?.environment}) in runtime resolver.` });
    await refreshList();
  }

  async function handleDelete(secret: SecretMetadata) {
    setBusy(true);
    setNotice(null);
    const res = await fetch(`/api/admin/secrets-desk?id=${encodeURIComponent(secret.id)}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setConfirmDeleteId(null);

    if (!res.ok) {
      setNotice({ tone: 'err', text: data.error ?? 'Could not delete secret.' });
      return;
    }

    setRevealedMap(prev => {
      const next = { ...prev };
      delete next[secret.id];
      return next;
    });
    setNotice({ tone: 'ok', text: `Deleted ${secret.key} (${secret.environment}) and evicted from active runtime resolution.` });
    await refreshList();
  }

  async function handleReveal(secret: SecretMetadata) {
    if (revealedMap[secret.id]) {
      setRevealedMap(prev => {
        const next = { ...prev };
        delete next[secret.id];
        return next;
      });
      return;
    }

    setBusy(true);
    const res = await fetch(`/api/admin/secrets-desk/${encodeURIComponent(secret.id)}/reveal`, {
      method: 'POST',
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);

    if (!res.ok || !data.secret?.value) {
      setNotice({ tone: 'err', text: data.error ?? 'Failed to decrypt secret.' });
      return;
    }

    setRevealedMap(prev => ({
      ...prev,
      [secret.id]: {
        value: data.secret.value,
        expiresAt: Date.now() + 15_000,
      },
    }));
  }

  async function handleSeedMocks() {
    setBusy(true);
    setNotice(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'seed_mocks' }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);

    if (!res.ok) {
      setNotice({ tone: 'err', text: data.error ?? 'Failed to seed mock secrets.' });
      return;
    }

    const skippedNote = data.skippedExistingReal?.length
      ? ` Preserved ${data.skippedExistingReal.length} real secret(s).`
      : '';
    setNotice({ tone: 'ok', text: `Seeded ${data.seededCount} mock/demo secret(s) tagged as isMock.${skippedNote}` });
    await refreshList();
  }

  async function handleClearMocks() {
    setBusy(true);
    setNotice(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clear_mocks' }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setConfirmClearMocks(false);

    if (!res.ok) {
      setNotice({ tone: 'err', text: data.error ?? 'Failed to clear mock secrets.' });
      return;
    }

    setNotice({
      tone: 'ok',
      text: `Cleared ${data.clearedCount ?? 0} mock secret(s). Real secrets were left untouched.`,
    });
    await refreshList();
  }

  async function handleTestResolve(e: React.FormEvent) {
    e.preventDefault();
    setProbeBusy(true);
    setProbeResult(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'test_resolve',
        key: probeKey.trim().toUpperCase(),
        environment: probeEnv === 'active' ? undefined : probeEnv,
        allowMock: probeAllowMock,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setProbeBusy(false);
    if (!res.ok) {
      setNotice({ tone: 'err', text: data.error ?? 'Resolution test failed.' });
      return;
    }
    setProbeResult(data.resolution ?? null);
  }

  function startRotate(secret: SecretMetadata) {
    setFormKey(secret.key);
    setFormEnv(secret.environment);
    setFormIsMock(secret.isMock);
    setFormDesc(secret.description ?? '');
    setFormValue('');
    setFormOpen(true);
    setNotice(null);
  }

  async function copyRevealed(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  const filteredSecrets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return secrets.filter(s => {
      if (envFilter !== 'all' && s.environment !== envFilter) return false;
      if (hideMocks && s.isMock) return false;
      if (q && !s.key.toLowerCase().includes(q) && !(s.description ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [secrets, envFilter, hideMocks, searchQuery]);

  async function handleRunAiHandshake(e: React.FormEvent) {
    e.preventDefault();
    setAiBusy(true);
    setAiError(null);
    setAiResult(null);

    try {
      const res = await fetch('/api/admin/ai/handshake', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: aiProvider,
          model: aiModel.trim() || undefined,
          timeoutMs: aiTimeoutMs,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429 && !data.result) {
        setAiError(data.error ?? 'Handshake tester rate-limited (HTTP 429). Wait a minute before retrying.');
        return;
      }
      if (!res.ok && !data.result) {
        setAiError(data.error ?? 'AI handshake call failed.');
        return;
      }
      setAiResult(data.result ?? null);
    } catch {
      setAiError('Network error executing AI handshake.');
    } finally {
      setAiBusy(false);
    }
  }

  const selectedAiSpec = useMemo(
    () => aiProviders.find(p => p.id === aiProvider) ?? aiProviders[0],
    [aiProviders, aiProvider],
  );

  const mockCount = useMemo(() => secrets.filter(s => s.isMock).length, [secrets]);
  const realCount = secrets.length - mockCount;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5DFD1] pb-5">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-[#9C7324]">
            Developer Runtime Vault
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#111318]">
            Secrets Desk
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Manage encrypted environment secrets, seed non-functional mock credentials for demos,
            and inspect active runtime resolution without exposing plaintext in logs or list state.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/settings"
            className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-3 py-2 text-xs font-medium text-[#2B303A] hover:border-[#C59B38]"
          >
            Integration Matrix
          </Link>
          {props.canWrite && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleSeedMocks}
                className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-3 py-2 text-xs font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
              >
                Seed Mock Secrets
              </button>
              {mockCount > 0 && !confirmClearMocks && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmClearMocks(true)}
                  className="whitespace-nowrap rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  Clear Mock Secrets ({mockCount})
                </button>
              )}
              {confirmClearMocks && (
                <div className="flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5">
                  <span className="text-xs font-medium text-rose-800">Wipe {mockCount} mocks?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleClearMocks}
                    className="rounded bg-rose-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-rose-800"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearMocks(false)}
                    className="rounded border border-rose-200 bg-white px-2 py-0.5 text-xs text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!formOpen) {
                    setFormKey('');
                    setFormValue('');
                    setFormEnv(activeEnvironment);
                    setFormIsMock(false);
                    setFormDesc('');
                  }
                  setFormOpen(v => !v);
                }}
                className="whitespace-nowrap rounded-lg bg-[#111318] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#232732]"
              >
                {formOpen ? 'Close Editor' : '+ Add Secret'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Summary Metrics Bar */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Active Runtime Environment</div>
          <div className="mt-1 flex items-center gap-2 text-lg font-semibold text-[#111318]">
            <span className={`inline-block h-2 w-2 rounded-full ${activeEnvironment === 'prod' ? 'bg-rose-600' : 'bg-[#C59B38]'}`} />
            <span className="font-mono uppercase">{activeEnvironment}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {activeEnvironment === 'prod' ? 'Mocks strictly blocked' : 'Demo mock fallback eligible'}
          </div>
        </div>

        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Stored Secrets</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-[#111318]">
            {realCount} <span className="text-sm font-normal text-slate-500">real</span>
            <span className="mx-1.5 text-slate-300">·</span>
            {mockCount} <span className="text-sm font-normal text-[#9C7324]">mock</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Encrypted at rest (AES-256-GCM)</div>
        </div>

        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Root Key Wrapping</div>
          <div className="mt-1 text-sm font-semibold text-[#111318]">
            {rootKeyStatus.mode === 'external-env'
              ? 'External NEXPULSE_ROOT_KEY'
              : rootKeyStatus.mode === 'ephemeral-runtime'
                ? 'Ephemeral Dev KEK'
                : 'Unavailable'}
          </div>
          <div className="mt-0.5 truncate font-mono text-xs text-slate-500">{rootKeyStatus.reference}</div>
        </div>

        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Storage Backend</div>
          <div className="mt-1 truncate font-mono text-sm font-semibold text-[#111318]">
            {props.storageProvider}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Swappable SecretsDeskStorage provider</div>
        </div>
      </div>

      {/* Production Guardrail Alert */}
      {props.productionGuard && (props.productionGuard.errors.length > 0 || props.productionGuard.warnings.length > 0) && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs space-y-1 ${
            props.productionGuard.errors.length > 0
              ? 'border-rose-300 bg-rose-50 text-rose-900'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="font-semibold">
            {props.productionGuard.errors.length > 0
              ? 'Production Security Check Requires Attention'
              : 'Environment Guardrail Notice'}
          </div>
          {props.productionGuard.errors.map(err => (
            <div key={err}>• {err}</div>
          ))}
          {props.productionGuard.warnings.map(warn => (
            <div key={warn}>• {warn}</div>
          ))}
        </div>
      )}

      {/* Status Notice */}
      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.tone === 'ok'
              ? 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Add / Rotate Secret Form */}
      {formOpen && props.canWrite && (
        <form onSubmit={handleSaveSecret} className="rounded-xl border border-[#C59B38] bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#111318]">Add or Update Runtime Secret</h2>
              <p className="text-xs text-slate-500">
                Values are encrypted immediately server-side and cleared from form state on submit.
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Secret Key <span className="text-slate-400">(UPPERCASE_SNAKE_CASE)</span>
              </label>
              <input
                type="text"
                required
                list="nexpulse-known-secret-keys"
                placeholder="STRIPE_API_KEY"
                value={formKey}
                onChange={e => setFormKey(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-[#D8D1C0] px-3 py-2 font-mono text-sm text-[#111318] focus:border-[#C59B38] focus:outline-none"
              />
              <datalist id="nexpulse-known-secret-keys">
                {KNOWN_KEY_SUGGESTIONS.map(k => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Environment</label>
              <select
                value={formEnv}
                onChange={e => {
                  const next = e.target.value as SecretEnvironment;
                  setFormEnv(next);
                  if (next === 'prod') setFormIsMock(false);
                }}
                className="mt-1 w-full rounded-lg border border-[#D8D1C0] bg-white px-3 py-2 text-sm text-[#111318] focus:border-[#C59B38] focus:outline-none"
              >
                {ENVIRONMENTS.map(env => (
                  <option key={env} value={env}>
                    {env}
                    {env === activeEnvironment ? ' (active runtime)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={formEnv === 'prod'}
                  checked={formEnv === 'prod' ? false : formIsMock}
                  onChange={e => setFormIsMock(e.target.checked)}
                  className="h-4 w-4 rounded border-[#D8D1C0] accent-[#111318]"
                />
                <span>
                  Tag as Mock / Demo Secret
                  {formEnv === 'prod' && <span className="ml-1 text-rose-600">(Disabled in prod)</span>}
                </span>
              </label>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-700">Secret Value</label>
                <button
                  type="button"
                  onClick={() => setShowDraftValue(v => !v)}
                  className="text-xs font-medium text-[#9C7324] hover:underline"
                >
                  {showDraftValue ? 'Mask input' : 'Show input'}
                </button>
              </div>
              <input
                type={showDraftValue ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="Enter raw secret value…"
                value={formValue}
                onChange={e => setFormValue(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8D1C0] px-3 py-2 font-mono text-sm text-[#111318] focus:border-[#C59B38] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Description (optional)</label>
              <input
                type="text"
                placeholder="e.g. Safaricom Daraja sandbox consumer secret"
                value={formDesc}
                onChange={e => setFormDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8D1C0] px-3 py-2 text-sm text-[#111318] focus:border-[#C59B38] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setFormValue('');
                setFormOpen(false);
              }}
              className="rounded-lg border border-[#D8D1C0] bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#232732] disabled:opacity-50"
            >
              {busy ? 'Encrypting…' : 'Encrypt & Activate Secret'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar + Secrets Inventory Table */}
      <section className="rounded-xl border border-[#E5DFD1] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DFD1] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-1">
            {(['all', ...ENVIRONMENTS] as const).map(env => (
              <button
                key={env}
                type="button"
                onClick={() => setEnvFilter(env)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  envFilter === env
                    ? 'bg-[#111318] text-white'
                    : 'text-slate-600 hover:bg-[#FAF6EA] hover:text-[#111318]'
                }`}
              >
                {env === 'all' ? 'All envs' : env}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={hideMocks}
                onChange={e => setHideMocks(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#111318]"
              />
              <span>Hide mocks</span>
            </label>
            <input
              type="search"
              placeholder="Search key or description…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-56 rounded-lg border border-[#D8D1C0] px-3 py-1.5 text-xs text-[#111318] focus:border-[#C59B38] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EFECE4] bg-[#FAF9F6] text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Key</th>
                <th className="px-4 py-3">Env · Mode</th>
                <th className="px-4 py-3">Value (Masked by Default)</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {filteredSecrets.map(secret => {
                const revealed = revealedMap[secret.id];
                const secondsLeft = revealed
                  ? Math.max(1, Math.ceil((revealed.expiresAt - Date.now()) / 1000))
                  : 0;
                const isConfirmingDel = confirmDeleteId === secret.id;

                return (
                  <tr key={secret.id} className="hover:bg-[#FAF9F6]/70">
                    <td className="px-5 py-3.5 align-top">
                      <div className="font-mono text-xs font-semibold text-[#111318]">{secret.key}</div>
                      {secret.description && (
                        <div className="mt-0.5 max-w-sm text-xs text-slate-500">{secret.description}</div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top whitespace-nowrap text-xs">
                      <span className="font-mono font-medium text-[#111318]">{secret.environment}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {secret.isMock ? (
                        <span className="font-medium text-[#9C7324]">Mock</span>
                      ) : (
                        <span className="text-slate-600">Real</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {revealed ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="max-w-xs break-all rounded border border-[#C59B38] bg-[#FAF6EA] px-2 py-0.5 font-mono text-xs text-[#111318]">
                            {revealed.value}
                          </code>
                          <button
                            type="button"
                            onClick={() => copyRevealed(secret.id, revealed.value)}
                            className="text-xs font-medium text-[#9C7324] hover:underline"
                          >
                            {copiedId === secret.id ? 'Copied' : 'Copy'}
                          </button>
                          <span className="tabular-nums text-[11px] text-slate-400">
                            {secondsLeft}s
                          </span>
                        </div>
                      ) : (
                        <div className="font-mono text-xs text-slate-500">
                          {secret.maskedValue}
                          <span className="ml-2 text-[11px] text-slate-400">{secret.fingerprint}</span>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top whitespace-nowrap text-xs tabular-nums text-slate-500">
                      {fmtTimestamp(secret.updatedAt)}
                    </td>

                    <td className="px-5 py-3.5 align-top whitespace-nowrap text-right text-xs">
                      <div className="inline-flex items-center justify-end gap-2">
                        {props.canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleReveal(secret)}
                              className="font-medium text-[#2B303A] hover:text-[#111318] hover:underline"
                            >
                              {revealed ? 'Hide' : 'Reveal'}
                            </button>
                            <span className="text-slate-300">·</span>
                            <button
                              type="button"
                              onClick={() => startRotate(secret)}
                              className="font-medium text-[#9C7324] hover:underline"
                            >
                              Rotate
                            </button>
                          </>
                        )}
                        {props.canDelete && (
                          <>
                            <span className="text-slate-300">·</span>
                            {!isConfirmingDel ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(secret.id)}
                                className="font-medium text-rose-700 hover:underline"
                              >
                                Delete
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDelete(secret)}
                                  className="rounded bg-rose-700 px-2 py-0.5 font-medium text-white hover:bg-rose-800"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-slate-600 hover:underline"
                                >
                                  Cancel
                                </button>
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredSecrets.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                    No secrets stored for this filter. Use <strong className="text-[#111318]">Seed Mock Secrets</strong> for
                    a local demo set or <strong className="text-[#111318]">+ Add Secret</strong> to add a runtime key.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Runtime Resolver Diagnostics + Security Caveats */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#111318]">Live Runtime Resolver Check</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Verify what <code className="font-mono">getSecret(key)</code> resolves for any key without exposing plaintext values.
            </p>
          </div>

          <form onSubmit={handleTestResolve} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Key</label>
                <input
                  type="text"
                  required
                  list="nexpulse-known-secret-keys"
                  value={probeKey}
                  onChange={e => setProbeKey(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-lg border border-[#D8D1C0] px-3 py-1.5 font-mono text-xs text-[#111318] focus:border-[#C59B38] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Target Environment</label>
                <select
                  value={probeEnv}
                  onChange={e => setProbeEnv(e.target.value as 'active' | SecretEnvironment)}
                  className="mt-1 w-full rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs text-[#111318] focus:border-[#C59B38] focus:outline-none"
                >
                  <option value="active">Active runtime ({activeEnvironment})</option>
                  {ENVIRONMENTS.map(env => (
                    <option key={env} value={env}>{env}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={probeAllowMock}
                  onChange={e => setProbeAllowMock(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#111318]"
                />
                <span>Allow demo/mock fallback (ignored in prod)</span>
              </label>

              <button
                type="submit"
                disabled={probeBusy || !props.canWrite}
                className="rounded-lg bg-[#111318] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#232732] disabled:opacity-50"
              >
                {probeBusy ? 'Resolving…' : 'Resolve at Runtime'}
              </button>
            </div>
          </form>

          {probeResult && (
            <div className="rounded-lg border border-[#E5DFD1] bg-[#FAF9F6] p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-[#111318]">{probeResult.key}</span>
                <span className={`font-medium ${probeResult.found ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {probeResult.found ? 'Resolved' : 'Unset'}
                </span>
              </div>
              <div className="text-slate-600">
                Source: <span className="font-mono text-[#111318]">{probeResult.source}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                Env: <span className="font-mono text-[#111318]">{probeResult.environment}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                Mock: <span className="font-mono text-[#111318]">{probeResult.isMock ? 'yes' : 'no'}</span>
              </div>
              {probeResult.maskedPreview && (
                <div className="font-mono text-[11px] text-slate-500">
                  Fingerprint: {probeResult.maskedPreview}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#111318]">Security Guardrails &amp; Resolution Order</h2>
          <ol className="list-decimal space-y-1.5 pl-4 text-xs text-slate-600">
            <li>
              <strong className="text-[#111318]">Resolution Precedence:</strong> Active{' '}
              <code className="font-mono">secrets_desk</code> entry for the active environment{' '}
              <span className="text-slate-400">→</span> <code className="font-mono">demo</code> / mock fallback
              only when running in demo/mock mode <span className="text-slate-400">→</span>{' '}
              <code className="font-mono">process.env[key]</code> fallback.
            </li>
            <li>
              <strong className="text-[#111318]">Production Mock Isolation:</strong> Entries flagged{' '}
              <code className="font-mono">isMock: true</code> or stored under <code className="font-mono">demo</code>{' '}
              are blocked whenever target environment is <code className="font-mono">prod</code>.
            </li>
            <li>
              <strong className="text-[#111318]">External Encryption Key:</strong> Values are envelope-encrypted
              with per-secret AES-256-GCM DEKs wrapped by <code className="font-mono">NEXPULSE_ROOT_KEY</code>.
              Keep <code className="font-mono">NEXPULSE_ROOT_KEY</code> in your deployment secret manager or KMS —
              never inside Postgres or git.
            </li>
            <li>
              <strong className="text-[#111318]">Zero-Leakage Telemetry:</strong> List endpoints return{' '}
              <code className="font-mono">••••••••</code> and fingerprints only; audit trails log key name, actor,
              and action without plaintext values.
            </li>
          </ol>
        </section>
      </div>

      {/* AI Provider & Handshake Router */}
      <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE4] pb-3.5">
          <div>
            <h2 className="text-base font-semibold text-[#111318]">AI Provider &amp; Handshake Router</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Switch providers, test <code className="font-mono">openrouter/free</code> &amp; <code className="font-mono">:free</code> routes,
              local Ollama runtime, or demo mocks with bounded <code className="font-mono">429</code>/timeout handling via{' '}
              <code className="font-mono">getSecret()</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
            {aiProviders.map(p => (
              <span key={p.id}>
                <strong className="text-[#111318]">{p.id}</strong>:{' '}
                <span className={p.configured ? 'text-emerald-700' : 'text-slate-400'}>
                  {p.configured ? p.authMode : 'unset'}
                </span>
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={handleRunAiHandshake} className="grid gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="ai-provider-select" className="block text-xs font-medium text-slate-700">
              Provider
            </label>
            <select
              id="ai-provider-select"
              value={aiProvider}
              onChange={e => {
                const next = e.target.value as AIProviderId;
                setAiProvider(next);
                const spec = aiProviders.find(p => p.id === next);
                if (spec) setAiModel(spec.defaultModel);
                setAiResult(null);
                setAiError(null);
              }}
              className="mt-1 w-full rounded-lg border border-[#D8D1C0] bg-white px-3 py-2 text-xs text-[#111318] focus:border-[#C59B38] focus:outline-none"
            >
              {(aiProviders.length > 0
                ? aiProviders
                : [
                    { id: 'openrouter' as const, label: 'OpenRouter (Free & Meta Router)' },
                    { id: 'gemini' as const, label: 'Google Gemini API' },
                    { id: 'openai_compatible' as const, label: 'OpenAI-Compatible OSS Endpoint' },
                    { id: 'ollama_local' as const, label: 'Local Runtime (Ollama)' },
                    { id: 'mock' as const, label: 'Local Mock AI Simulator' },
                  ]
              ).map(p => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="ai-model-input" className="block text-xs font-medium text-slate-700">
              Model Identifier
            </label>
            <input
              id="ai-model-input"
              type="text"
              list="ai-model-presets"
              value={aiModel}
              onChange={e => setAiModel(e.target.value)}
              placeholder="openrouter/free"
              className="mt-1 w-full rounded-lg border border-[#D8D1C0] px-3 py-2 font-mono text-xs text-[#111318] focus:border-[#C59B38] focus:outline-none"
            />
            <datalist id="ai-model-presets">
              {(selectedAiSpec?.models ?? ['openrouter/free']).map(m => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="ai-timeout-input" className="block text-xs font-medium text-slate-700">
              Timeout (ms)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="ai-timeout-input"
                type="number"
                min={500}
                max={30000}
                step={500}
                value={aiTimeoutMs}
                onChange={e => setAiTimeoutMs(Number(e.target.value) || 8000)}
                className="w-24 rounded-lg border border-[#D8D1C0] px-2.5 py-2 font-mono text-xs tabular-nums text-[#111318] focus:border-[#C59B38] focus:outline-none"
              />
              <button
                type="submit"
                disabled={aiBusy || !props.canWrite}
                className="flex-1 whitespace-nowrap rounded-lg bg-[#111318] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#232732] disabled:opacity-50"
              >
                {aiBusy ? 'Testing…' : 'Test Handshake'}
              </button>
            </div>
          </div>
        </form>

        {selectedAiSpec && (
          <div className="text-xs text-slate-500">
            {selectedAiSpec.description}
            {selectedAiSpec.requiredSecretKeys.length > 0 && (
              <>
                {' '}Required Secrets Desk key(s):{' '}
                <span className="font-mono text-[#111318]">{selectedAiSpec.requiredSecretKeys.join(', ')}</span>.
              </>
            )}
          </div>
        )}

        {aiError && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
            {aiError}
          </div>
        )}

        {aiResult && (
          <div
            className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
              aiResult.ok
                ? 'border-emerald-300 bg-emerald-50/70 text-[#111318]'
                : aiResult.errorCode === 'RATE_LIMITED'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-rose-300 bg-rose-50 text-rose-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono font-semibold">
                {aiResult.provider} · {aiResult.model}
              </div>
              <div className="font-mono font-semibold">
                {aiResult.ok ? 'OK' : aiResult.errorCode}
                {aiResult.httpStatus !== null ? ` (HTTP ${aiResult.httpStatus})` : ''}
              </div>
            </div>
            <div className="text-slate-700">{aiResult.message}</div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-600">
              <span>authMode: {aiResult.authMode}</span>
              <span>·</span>
              <span>latency: {aiResult.latencyMs}ms</span>
              <span>·</span>
              <span>attempts: {aiResult.attempts}</span>
              {aiResult.previewText && (
                <>
                  <span>·</span>
                  <span>reply: {aiResult.previewText}</span>
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
