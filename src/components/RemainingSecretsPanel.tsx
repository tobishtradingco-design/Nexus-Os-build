"use client";
import { useMemo, useState } from 'react';
import { formatDateTimeEAT } from '@/lib/utils';
import type { IntegrationCategory, IntegrationFieldStatus } from '@/lib/runtime-config';
import type { SecretEnvironment, SecretMetadata } from '@/modules/secrets/desk';
import type { AIProviderId } from '@/modules/ai/router';

export interface AiProviderStatusItem {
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

interface AiSecretSpec {
  key: string;
  label: string;
  secret: boolean;
  placeholder: string;
  hint: string;
}

const AI_SECRET_SPECS: readonly AiSecretSpec[] = [
  {
    key: 'OPENROUTER_API_KEY',
    label: 'OpenRouter API Key',
    secret: true,
    placeholder: 'sk-or-v1-...',
    hint: 'Authenticates OpenRouter free & meta router inference calls.',
  },
  {
    key: 'GEMINI_API_KEY',
    label: 'Google Gemini API Key',
    secret: true,
    placeholder: 'AIza...',
    hint: 'Direct Generative Language / Gemini 2.5 API key.',
  },
  {
    key: 'AI_API_KEY',
    label: 'OpenAI-Compatible API Key',
    secret: true,
    placeholder: 'gsk_... or bearer token',
    hint: 'Used alongside AI_BASE_URL for Groq, Together, Mistral, or DeepSeek.',
  },
  {
    key: 'AI_BASE_URL',
    label: 'OpenAI-Compatible Base URL',
    secret: false,
    placeholder: 'https://openrouter.ai/api/v1',
    hint: 'External HTTPS OpenAI-compatible v1 endpoint.',
  },
  {
    key: 'OLLAMA_BASE_URL',
    label: 'Local Ollama Base URL',
    secret: false,
    placeholder: 'http://127.0.0.1:11434',
    hint: 'Loopback URL for zero-key local development models.',
  },
];

const CUSTOM_ASSET_PRESETS: ReadonlyArray<{ key: string; description: string }> = [
  { key: 'STRIPE_API_KEY', description: 'Stripe billing / checkout API secret' },
  { key: 'RESEND_API_KEY', description: 'Resend transactional email API key' },
  { key: 'SMTP_PASS', description: 'SMTP relay authentication password' },
  { key: 'SENTRY_DSN', description: 'Sentry error telemetry DSN' },
  { key: 'GOOGLE_MAPS_API_KEY', description: 'Google Maps geocoding / venue lookup key' },
  { key: 'TWILIO_AUTH_TOKEN', description: 'Twilio SMS fallback authentication token' },
  { key: 'SLACK_WEBHOOK_URL', description: 'Slack ops alerts incoming webhook URL' },
];

const INTEGRATION_GROUPS: ReadonlyArray<{
  id: IntegrationCategory;
  title: string;
  desc: string;
}> = [
  {
    id: 'whatsapp',
    title: 'WhatsApp Cloud API (Meta)',
    desc: 'Shift invites, GPS + selfie check-ins, pulse checks & lead OTPs',
  },
  {
    id: 'mpesa',
    title: 'Safaricom Daraja M-Pesa B2C',
    desc: 'Automated KES crew disbursements and signed settlement callbacks',
  },
  {
    id: 'security',
    title: 'App Security & Scheduled Automation',
    desc: 'Contract token HMAC signing, public base URL & cron authorization',
  },
  {
    id: 'database',
    title: 'Supabase Runtime & Auth Credentials',
    desc: 'Database URL, publishable anon key & server service role key',
  },
];

type CategoryFilter = 'all' | IntegrationCategory | 'ai' | 'custom';

export default function RemainingSecretsPanel({
  initialIntegrations,
  initialSecrets,
  initialAiProviders,
  activeEnvironment,
  canManageIntegrations,
  canManageSecrets,
  canDeleteSecrets,
  demoMode,
  defaultFilter = 'missing',
}: {
  initialIntegrations: IntegrationFieldStatus[];
  initialSecrets: SecretMetadata[];
  initialAiProviders: AiProviderStatusItem[];
  activeEnvironment: SecretEnvironment;
  canManageIntegrations: boolean;
  canManageSecrets: boolean;
  canDeleteSecrets: boolean;
  demoMode: boolean;
  defaultFilter?: 'missing' | 'all';
}) {
  const [integrations, setIntegrations] = useState<IntegrationFieldStatus[]>(initialIntegrations);
  const [secrets, setSecrets] = useState<SecretMetadata[]>(initialSecrets);
  const [aiProviders, setAiProviders] = useState<AiProviderStatusItem[]>(initialAiProviders);
  const [filterMode, setFilterMode] = useState<'missing' | 'all'>(defaultFilter);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [targetEnv, setTargetEnv] = useState<SecretEnvironment>(activeEnvironment);
  const [persistToVault, setPersistToVault] = useState(true);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [aiDrafts, setAiDrafts] = useState<Record<string, string>>({});
  const [aiModels, setAiModels] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of initialAiProviders) map[p.id] = p.defaultModel;
    return map;
  });

  const [customForm, setCustomForm] = useState({
    key: '',
    value: '',
    environment: activeEnvironment as SecretEnvironment,
    isMock: false,
    description: '',
  });
  const [resolveKey, setResolveKey] = useState('');
  const [resolveResult, setResolveResult] = useState<any | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmClearMocks, setConfirmClearMocks] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [catTests, setCatTests] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [aiTests, setAiTests] = useState<Record<string, { ok: boolean; message: string; latencyMs?: number }>>({});

  const secretsByKey = useMemo(() => {
    const map = new Map<string, SecretMetadata[]>();
    for (const s of secrets) {
      const list = map.get(s.key) ?? [];
      list.push(s);
      map.set(s.key, list);
    }
    return map;
  }, [secrets]);

  const missingIntegrationsCount = integrations.filter(f => !f.configured).length;
  const missingAiCount = AI_SECRET_SPECS.filter(spec => {
    const matches = secretsByKey.get(spec.key) ?? [];
    return matches.length === 0;
  }).length;
  const totalRemainingMissing = missingIntegrationsCount + missingAiCount;
  const mockCount = secrets.filter(s => s.isMock).length;

  async function refreshVaultAndAi() {
    const [intRes, deskRes, aiRes] = await Promise.all([
      canManageIntegrations ? fetch('/api/admin/integrations', { cache: 'no-store' }) : Promise.resolve(null),
      fetch('/api/admin/secrets-desk', { cache: 'no-store' }),
      fetch('/api/admin/ai/handshake', { cache: 'no-store' }),
    ]);

    if (intRes?.ok) {
      const id = await intRes.json().catch(() => null);
      if (id?.fields) setIntegrations(id.fields);
    }
    if (deskRes.ok) {
      const dd = await deskRes.json().catch(() => null);
      if (dd?.secrets) setSecrets(dd.secrets);
    }
    if (aiRes.ok) {
      const ad = await aiRes.json().catch(() => null);
      if (ad?.providers) setAiProviders(ad.providers);
    }
  }

  async function saveCategory(cat: IntegrationCategory) {
    const catKeys = integrations.filter(f => f.category === cat).map(f => f.key);
    const values: Record<string, string> = {};
    for (const k of catKeys) {
      const v = drafts[k]?.trim();
      if (v) values[k] = v;
    }
    if (!Object.keys(values).length) {
      setNotice({ tone: 'err', text: 'Enter at least one credential before saving this section.' });
      return;
    }

    setBusyKey(`save:${cat}`);
    setNotice(null);
    const res = await fetch('/api/admin/integrations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values, persistToVault, environment: targetEnv }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Could not save integration secrets.' });
      return;
    }
    if (d.fields) setIntegrations(d.fields);
    setDrafts(prev => {
      const next = { ...prev };
      for (const k of catKeys) delete next[k];
      return next;
    });
    const vaultMsg = d.persistedToVault?.length
      ? ` & vaulted in Secrets Desk (${targetEnv})`
      : d.vaultWarning
        ? ` (${d.vaultWarning})`
        : '';
    setNotice({ tone: 'ok', text: `Saved ${d.updated?.length ?? 0} secret(s)${vaultMsg}.` });
    await refreshVaultAndAi();
  }

  async function generateIntegrationKey(key: string) {
    setBusyKey(`gen:${key}`);
    setNotice(null);
    const res = await fetch('/api/admin/integrations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ generateKey: key, persistToVault, environment: targetEnv }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? `Failed to generate ${key}.` });
      return;
    }
    if (d.fields) setIntegrations(d.fields);
    setNotice({ tone: 'ok', text: `Generated 256-bit CSPRNG secret for ${key} on server.` });
    await refreshVaultAndAi();
  }

  async function clearIntegrationKey(key: string) {
    setBusyKey(`clear:${key}`);
    setNotice(null);
    const res = await fetch(
      `/api/admin/integrations?key=${encodeURIComponent(key)}&clearVault=true&environment=${encodeURIComponent(targetEnv)}`,
      { method: 'DELETE' },
    );
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? `Could not clear ${key}.` });
      return;
    }
    if (d.fields) setIntegrations(d.fields);
    setNotice({ tone: 'ok', text: `Cleared ${key} override and vault entry (${targetEnv}).` });
    await refreshVaultAndAi();
  }

  async function testIntegrationCategory(cat: IntegrationCategory) {
    setBusyKey(`test:${cat}`);
    const res = await fetch('/api/admin/integrations/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: cat }),
    });
    const d = await res.json().catch(() => ({ ok: false, message: 'Probe failed' }));
    setBusyKey(null);
    setCatTests(prev => ({ ...prev, [cat]: { ok: Boolean(d.ok), message: d.message ?? 'Checked' } }));
  }

  async function saveAiKey(spec: AiSecretSpec) {
    const val = aiDrafts[spec.key]?.trim();
    if (!val) {
      setNotice({ tone: 'err', text: `Enter a value for ${spec.key} before saving.` });
      return;
    }
    setBusyKey(`ai:${spec.key}`);
    setNotice(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert',
        key: spec.key,
        value: val,
        environment: targetEnv,
        isMock: false,
        description: spec.hint,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? `Failed to vault ${spec.key}.` });
      return;
    }
    setAiDrafts(prev => ({ ...prev, [spec.key]: '' }));
    setNotice({ tone: 'ok', text: `Encrypted and saved ${spec.key} (${targetEnv}).` });
    await refreshVaultAndAi();
  }

  async function testAiHandshake(provider: AIProviderId) {
    setBusyKey(`ai_test:${provider}`);
    const res = await fetch('/api/admin/ai/handshake', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider,
        model: aiModels[provider],
        environment: targetEnv,
      }),
    });
    const d = await res.json().catch(() => ({ ok: false }));
    setBusyKey(null);
    const r = d.result ?? {};
    setAiTests(prev => ({
      ...prev,
      [provider]: {
        ok: Boolean(d.ok),
        message: r.message ?? d.error ?? 'Handshake failed',
        latencyMs: r.latencyMs,
      },
    }));
  }

  async function saveCustomSecret(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('custom:save');
    setNotice(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert',
        key: customForm.key.trim().toUpperCase(),
        value: customForm.value,
        environment: customForm.environment,
        isMock: customForm.isMock,
        description: customForm.description.trim() || null,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Could not store custom secret asset.' });
      return;
    }
    setNotice({
      tone: 'ok',
      text: `Vaulted ${d.secret?.key ?? customForm.key} in ${customForm.environment} (${d.secret?.fingerprint ?? 'masked'}).`,
    });
    setCustomForm(f => ({ ...f, key: '', value: '', description: '' }));
    await refreshVaultAndAi();
  }

  async function handleSeedMocks() {
    setBusyKey('seed_mocks');
    setNotice(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'seed_mocks' }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Failed to seed mock secrets.' });
      return;
    }
    setNotice({
      tone: 'ok',
      text: `Seeded ${d.seededCount ?? 0} mock credentials for dev/demo testing.`,
    });
    await refreshVaultAndAi();
  }

  async function handleClearMocks() {
    setBusyKey('clear_mocks');
    setNotice(null);
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clear_mocks' }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    setConfirmClearMocks(false);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Failed to clear mocks.' });
      return;
    }
    setNotice({ tone: 'ok', text: `Cleared ${d.clearedCount ?? 0} mock credential(s).` });
    await refreshVaultAndAi();
  }

  async function handleDeleteSecret(id: string) {
    setBusyKey(`del:${id}`);
    setNotice(null);
    const res = await fetch(`/api/admin/secrets-desk?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Could not delete secret.' });
      return;
    }
    setNotice({ tone: 'ok', text: `Removed ${d.deleted?.key ?? 'secret'} from Secrets Desk.` });
    await refreshVaultAndAi();
  }

  async function handleTestResolve(e: React.FormEvent) {
    e.preventDefault();
    if (!resolveKey.trim()) return;
    setBusyKey('resolve');
    const res = await fetch('/api/admin/secrets-desk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'test_resolve',
        key: resolveKey.trim().toUpperCase(),
        environment: targetEnv,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusyKey(null);
    if (!res.ok) {
      setNotice({ tone: 'err', text: d.error ?? 'Resolution failed.' });
      return;
    }
    setResolveResult(d.resolution);
  }

  const showIntegrations = categoryFilter === 'all' || ['database', 'whatsapp', 'mpesa', 'security'].includes(categoryFilter);
  const showAi = categoryFilter === 'all' || categoryFilter === 'ai';
  const showCustom = categoryFilter === 'all' || categoryFilter === 'custom';

  return (
    <div className="space-y-6">
      {/* KPI Readout */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Remaining missing assets</div>
          <div
            className={`mt-1 text-2xl font-bold tabular-nums ${
              totalRemainingMissing > 0 ? 'text-[#9C7324]' : 'text-emerald-700'
            }`}
          >
            {totalRemainingMissing}
          </div>
          <div className="text-xs text-slate-500">
            {totalRemainingMissing === 0 ? 'All catalog keys covered' : 'Unset integration & AI keys'}
          </div>
        </div>

        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Integration catalog ready</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#111318]">
            {integrations.length - missingIntegrationsCount} / {integrations.length}
          </div>
          <div className="text-xs text-slate-500">
            {demoMode ? 'Demo fallback mode' : 'Live Postgres active'}
          </div>
        </div>

        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">AI providers configured</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#111318]">
            {aiProviders.filter(p => p.configured).length} / {aiProviders.length}
          </div>
          <div className="text-xs text-slate-500">OpenRouter · Gemini · OSS · Ollama</div>
        </div>

        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Encrypted Secrets Desk</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#111318]">{secrets.length}</div>
          <div className="text-xs text-slate-500">
            {mockCount} mock · Env target <span className="font-mono font-semibold">{targetEnv}</span>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-xl border border-[#E5DFD1] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterMode('missing')}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition ${
                filterMode === 'missing'
                  ? 'bg-[#111318] text-white'
                  : 'border border-[#D8D1C0] bg-white text-slate-700 hover:border-[#C59B38]'
              }`}
            >
              Remaining / Missing Only ({totalRemainingMissing})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition ${
                filterMode === 'all'
                  ? 'bg-[#111318] text-white'
                  : 'border border-[#D8D1C0] bg-white text-slate-700 hover:border-[#C59B38]'
              }`}
            >
              All Assets ({integrations.length + AI_SECRET_SPECS.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-slate-600">
              <span>Target Env:</span>
              <select
                value={targetEnv}
                onChange={e => setTargetEnv(e.target.value as SecretEnvironment)}
                className="min-h-[36px] rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-2.5 font-mono text-xs text-[#111318]"
              >
                <option value="dev">dev</option>
                <option value="demo">demo</option>
                <option value="staging">staging</option>
                <option value="prod">prod</option>
              </select>
            </label>

            {canManageSecrets && (
              <label className="flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={persistToVault}
                  onChange={e => setPersistToVault(e.target.checked)}
                />
                <span>Encrypt into Secrets Desk</span>
              </label>
            )}

            {canManageSecrets && (
              <>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={handleSeedMocks}
                  className="min-h-[36px] rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 font-semibold text-[#111318] hover:bg-[#F3EBD1] disabled:opacity-50"
                >
                  {busyKey === 'seed_mocks' ? 'Seeding…' : 'Seed Mock Assets'}
                </button>
                {mockCount > 0 && (
                  confirmClearMocks ? (
                    <span className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={handleClearMocks}
                        className="min-h-[36px] rounded-lg bg-red-700 px-3 font-semibold text-white"
                      >
                        Confirm Clear ({mockCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearMocks(false)}
                        className="min-h-[36px] rounded-lg border border-[#D8D1C0] px-2.5"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => setConfirmClearMocks(true)}
                      className="min-h-[36px] rounded-lg border border-red-200 bg-red-50 px-3 font-semibold text-red-800 hover:bg-red-100"
                    >
                      Clear Mocks ({mockCount})
                    </button>
                  )
                )}
              </>
            )}
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="flex flex-wrap gap-1.5 border-t border-[#EFECE4] pt-3">
          {(
            [
              ['all', 'All Categories'],
              ['whatsapp', 'WhatsApp'],
              ['mpesa', 'M-Pesa Daraja'],
              ['security', 'Security & Cron'],
              ['database', 'Supabase'],
              ['ai', 'AI Providers'],
              ['custom', 'Custom Vault Assets'],
            ] as Array<[CategoryFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategoryFilter(id)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                categoryFilter === id
                  ? 'border border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
                  : 'border border-[#E5DFD1] bg-[#FCFBF8] text-slate-600 hover:text-[#111318]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'err'
              ? 'border-red-300 bg-red-50 text-red-900'
              : 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Integration Groups */}
      {showIntegrations &&
        INTEGRATION_GROUPS.filter(g => categoryFilter === 'all' || categoryFilter === g.id).map(group => {
          const allInGroup = integrations.filter(f => f.category === group.id);
          const visibleFields = filterMode === 'missing' ? allInGroup.filter(f => !f.configured) : allInGroup;
          const setCount = allInGroup.filter(f => f.configured).length;
          const testResult = catTests[group.id];

          if (filterMode === 'missing' && visibleFields.length === 0) {
            return (
              <section key={group.id} className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-semibold text-[#111318]">{group.title}</span>
                    <span className="ml-2 text-xs font-medium text-emerald-700">
                      All {allInGroup.length} keys configured
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canManageIntegrations || busyKey !== null}
                      onClick={() => testIntegrationCategory(group.id)}
                      className="rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs font-medium text-[#111318] hover:border-[#C59B38] disabled:opacity-50"
                    >
                      {busyKey === `test:${group.id}` ? 'Testing…' : 'Test Connection'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode('all')}
                      className="text-xs font-semibold text-[#8E6A1E] underline"
                    >
                      Edit / Rotate
                    </button>
                  </div>
                </div>
                {testResult && (
                  <p className={`mt-2 text-xs font-medium ${testResult.ok ? 'text-emerald-800' : 'text-amber-800'}`}>
                    {testResult.message}
                  </p>
                )}
              </section>
            );
          }

          return (
            <section key={group.id} className="rounded-xl border border-[#E5DFD1] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-4">
                <div>
                  <h3 className="text-sm font-bold text-[#111318]">{group.title}</h3>
                  <p className="text-xs text-slate-500">
                    {group.desc} ·{' '}
                    <span className="font-semibold tabular-nums text-[#111318]">
                      {setCount}/{allInGroup.length} set
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canManageIntegrations && (
                    <>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => testIntegrationCategory(group.id)}
                        className="min-h-[38px] rounded-lg border border-[#D8D1C0] bg-white px-3 text-xs font-medium text-[#111318] hover:border-[#C59B38] disabled:opacity-50"
                      >
                        {busyKey === `test:${group.id}` ? 'Testing…' : 'Test Connection'}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => saveCategory(group.id)}
                        className="min-h-[38px] rounded-lg bg-[#111318] px-4 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
                      >
                        {busyKey === `save:${group.id}` ? 'Saving…' : 'Save Section'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {testResult && (
                <div
                  className={`border-b border-[#EFECE4] px-5 py-2 text-xs font-medium ${
                    testResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  {testResult.message}
                </div>
              )}

              <div className="divide-y divide-[#EFECE4]">
                {visibleFields.map(field => (
                  <div key={field.key} className="grid gap-3 px-5 py-3.5 md:grid-cols-12 md:items-center">
                    <div className="md:col-span-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[#111318]">{field.label}</span>
                        <span
                          className={`text-[11px] font-bold uppercase ${
                            field.configured ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {field.configured ? field.source : 'Missing'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">{field.key}</div>
                      <p className="mt-0.5 text-xs text-slate-500">{field.hint}</p>
                    </div>

                    <div className="md:col-span-5">
                      <input
                        type={field.secret ? 'password' : 'text'}
                        autoComplete="new-password"
                        disabled={!canManageIntegrations}
                        value={drafts[field.key] ?? ''}
                        onChange={e => setDrafts(prev => ({ ...prev, [field.key]: e.target.value }))}
                        placeholder={
                          field.configured
                            ? field.secret
                              ? `Configured (${field.preview}) — enter to rotate`
                              : field.preview ?? field.placeholder
                            : field.placeholder
                        }
                        className="min-h-[40px] w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 font-mono text-xs text-[#111318] outline-none focus:border-[#C59B38] disabled:opacity-60"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 md:col-span-2">
                      {canManageIntegrations && field.generatable && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => generateIntegrationKey(field.key)}
                          className="min-h-[38px] whitespace-nowrap rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-2.5 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1] disabled:opacity-50"
                        >
                          {busyKey === `gen:${field.key}` ? '…' : 'Generate'}
                        </button>
                      )}
                      {canManageIntegrations &&
                        (field.source === 'runtime' ||
                          field.source === 'secrets-desk' ||
                          field.source === 'mock-demo') && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => clearIntegrationKey(field.key)}
                            className="min-h-[38px] whitespace-nowrap rounded-lg border border-[#D8D1C0] px-2.5 text-xs text-slate-600 hover:border-red-400 hover:text-red-700 disabled:opacity-50"
                          >
                            Clear
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}

      {/* AI Provider Assets */}
      {showAi && (
        <section className="rounded-xl border border-[#E5DFD1] bg-white">
          <div className="border-b border-[#EFECE4] px-5 py-4">
            <h3 className="text-sm font-bold text-[#111318]">AI Provider Keys &amp; Handshake Verification</h3>
            <p className="text-xs text-slate-500">
              Add OpenRouter, Google Gemini, OpenAI-Compatible OSS, or Ollama endpoints directly into encrypted Secrets Desk.
            </p>
          </div>

          <div className="divide-y divide-[#EFECE4]">
            {AI_SECRET_SPECS.filter(spec => {
              if (filterMode === 'all') return true;
              return (secretsByKey.get(spec.key) ?? []).length === 0;
            }).map(spec => {
              const existing = secretsByKey.get(spec.key) ?? [];
              const first = existing[0];
              return (
                <div key={spec.key} className="grid gap-3 px-5 py-3.5 md:grid-cols-12 md:items-center">
                  <div className="md:col-span-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-[#111318]">{spec.label}</span>
                      <span
                        className={`text-[11px] font-bold uppercase ${
                          first ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {first ? `${first.environment}${first.isMock ? ' mock' : ''}` : 'Missing'}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">{spec.key}</div>
                    <p className="mt-0.5 text-xs text-slate-500">{spec.hint}</p>
                  </div>

                  <div className="md:col-span-5">
                    <input
                      type={spec.secret ? 'password' : 'text'}
                      autoComplete="new-password"
                      disabled={!canManageSecrets}
                      value={aiDrafts[spec.key] ?? ''}
                      onChange={e => setAiDrafts(prev => ({ ...prev, [spec.key]: e.target.value }))}
                      placeholder={first ? `Vaulted (${first.fingerprint}) — enter to update` : spec.placeholder}
                      className="min-h-[40px] w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 font-mono text-xs text-[#111318] outline-none focus:border-[#C59B38] disabled:opacity-60"
                    />
                  </div>

                  <div className="flex justify-end md:col-span-2">
                    {canManageSecrets && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => saveAiKey(spec)}
                        className="min-h-[38px] rounded-lg bg-[#111318] px-3.5 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
                      >
                        {busyKey === `ai:${spec.key}` ? 'Saving…' : 'Vault Key'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live AI Handshake Grid */}
          <div className="border-t border-[#EFECE4] bg-[#FCFBF8] p-5 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Live AI Provider Readiness &amp; Handshakes
            </div>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {aiProviders.map(p => {
                const testOut = aiTests[p.id];
                return (
                  <div key={p.id} className="rounded-lg border border-[#E5DFD1] bg-white p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#111318]">{p.label}</div>
                        <div className="text-[11px] text-slate-500">
                          Status: {p.configured ? p.authMode : 'unset'}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-bold uppercase ${
                          p.configured ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {p.configured ? 'Ready' : 'Missing'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={aiModels[p.id] ?? p.defaultModel}
                        onChange={e => setAiModels(m => ({ ...m, [p.id]: e.target.value }))}
                        className="min-h-[34px] flex-1 rounded border border-[#D8D1C0] bg-[#FCFBF8] px-2 font-mono text-[11px]"
                      >
                        {p.models.map(m => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      {canManageSecrets && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => testAiHandshake(p.id)}
                          className="min-h-[34px] rounded border border-[#C59B38] bg-[#FAF6EA] px-2.5 font-semibold text-[#111318] hover:bg-[#F3EBD1] disabled:opacity-50"
                        >
                          {busyKey === `ai_test:${p.id}` ? '…' : 'Test'}
                        </button>
                      )}
                    </div>
                    {testOut && (
                      <div
                        className={`rounded border px-2.5 py-1.5 text-[11px] ${
                          testOut.ok
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {testOut.message}
                        {typeof testOut.latencyMs === 'number' ? ` (${testOut.latencyMs}ms)` : ''}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Custom / Arbitrary Remaining Secret Assets */}
      {showCustom && (
        <div className="space-y-6">
          {canManageSecrets && (
            <form onSubmit={saveCustomSecret} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#111318]">Add Custom or Remaining Secret Asset</h3>
                <p className="text-xs text-slate-600">
                  Store any third-party API key, webhook secret, SMTP password, or custom env variable using AES-256-GCM encryption.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500 mr-1">Quick presets:</span>
                {CUSTOM_ASSET_PRESETS.map(preset => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() =>
                      setCustomForm(f => ({ ...f, key: preset.key, description: preset.description }))
                    }
                    className="rounded border border-[#E5DFD1] bg-[#FCFBF8] px-2 py-1 font-mono text-[11px] text-[#111318] hover:border-[#C59B38]"
                  >
                    {preset.key}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 md:grid-cols-12">
                <input
                  required
                  placeholder="KEY_NAME (UPPERCASE_SNAKE_CASE)"
                  value={customForm.key}
                  onChange={e => setCustomForm(f => ({ ...f, key: e.target.value.toUpperCase() }))}
                  className="min-h-[42px] rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 font-mono text-xs md:col-span-4"
                />
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  placeholder="Secret value (write-only encrypted)"
                  value={customForm.value}
                  onChange={e => setCustomForm(f => ({ ...f, value: e.target.value }))}
                  className="min-h-[42px] rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 font-mono text-xs md:col-span-5"
                />
                <select
                  value={customForm.environment}
                  onChange={e => setCustomForm(f => ({ ...f, environment: e.target.value as SecretEnvironment }))}
                  className="min-h-[42px] rounded-lg border border-[#D8D1C0] bg-white px-3 font-mono text-xs md:col-span-3"
                >
                  <option value="dev">dev</option>
                  <option value="demo">demo</option>
                  <option value="staging">staging</option>
                  <option value="prod">prod</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  placeholder="Description or integration note (optional)"
                  value={customForm.description}
                  onChange={e => setCustomForm(f => ({ ...f, description: e.target.value }))}
                  className="min-h-[40px] min-w-[240px] flex-1 rounded-lg border border-[#D8D1C0] px-3 text-xs"
                />
                <label className="flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={customForm.isMock}
                    disabled={customForm.environment === 'prod'}
                    onChange={e => setCustomForm(f => ({ ...f, isMock: e.target.checked }))}
                  />
                  <span>Mark as mock/demo</span>
                </label>
                <button
                  type="submit"
                  disabled={busyKey !== null}
                  className="min-h-[42px] rounded-lg bg-[#111318] px-5 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
                >
                  {busyKey === 'custom:save' ? 'Encrypting…' : 'Encrypt & Store Asset'}
                </button>
              </div>
            </form>
          )}

          {/* Resolver Diagnostic + Stored Vault Table */}
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#111318]">
                  Encrypted Secrets Desk Inventory ({secrets.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Stored values are AES-256-GCM wrapped per agency &amp; environment; table displays masked fingerprints only.
                </p>
              </div>

              <form onSubmit={handleTestResolve} className="flex items-center gap-2">
                <input
                  placeholder="Test resolve key (e.g. WHATSAPP_TOKEN)"
                  value={resolveKey}
                  onChange={e => setResolveKey(e.target.value.toUpperCase())}
                  className="min-h-[36px] w-60 rounded-lg border border-[#D8D1C0] px-3 font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={busyKey !== null}
                  className="min-h-[36px] rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 text-xs font-semibold text-[#111318] hover:border-[#C59B38]"
                >
                  Resolve
                </button>
              </form>
            </div>

            {resolveResult && (
              <div className="rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-4 py-2.5 text-xs text-[#111318]">
                Key <code className="font-mono font-bold">{resolveResult.key}</code> →{' '}
                <strong>{resolveResult.found ? `Found (${resolveResult.source})` : 'Unset'}</strong> · Env:{' '}
                <code className="font-mono">{resolveResult.environment}</code>
                {resolveResult.maskedPreview ? ` · Fingerprint: ${resolveResult.maskedPreview}` : ''}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F3] text-slate-600">
                  <tr>
                    <th className="p-2.5">Key &amp; Description</th>
                    <th className="p-2.5">Environment</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Fingerprint</th>
                    <th className="p-2.5">Updated (EAT)</th>
                    <th className="p-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {secrets.map(s => (
                    <tr key={s.id}>
                      <td className="p-2.5">
                        <div className="font-mono font-semibold text-[#111318]">{s.key}</div>
                        {s.description && <div className="text-slate-500">{s.description}</div>}
                      </td>
                      <td className="p-2.5 font-mono">{s.environment}</td>
                      <td className="p-2.5">{s.isMock ? 'Mock' : 'Live'}</td>
                      <td className="p-2.5 font-mono text-slate-600">{s.fingerprint}</td>
                      <td className="p-2.5 tabular-nums text-slate-500">{formatDateTimeEAT(s.updatedAt)}</td>
                      <td className="p-2.5 text-right">
                        {canDeleteSecrets && (
                          confirmDeleteId === s.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyKey !== null}
                                onClick={() => handleDeleteSecret(s.id)}
                                className="rounded bg-red-700 px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-[#D8D1C0] px-2 py-1 text-xs"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(s.id)}
                              className="rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  ))}
                  {!secrets.length && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        No secrets stored in Secrets Desk yet. Add an integration key, AI key, or custom secret above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
