"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import RemainingSecretsPanel, { type AiProviderStatusItem } from '@/components/RemainingSecretsPanel';
import SupabaseSetupCard from '@/components/SupabaseSetupCard';
import type { IntegrationFieldStatus } from '@/lib/runtime-config';
import type { ProductionBootCheck, SecretEnvironment, SecretMetadata } from '@/modules/secrets/desk';

type DevTabId = 'assets' | 'supabase' | 'probes';

const WEBHOOK_ENDPOINTS: ReadonlyArray<{
  label: string;
  path: string;
  method: string;
  guardNote: string;
}> = [
  {
    label: 'WhatsApp Cloud API Webhook',
    path: '/api/whatsapp/webhook',
    method: 'GET / POST',
    guardNote: 'Verified via WHATSAPP_VERIFY_TOKEN + X-Hub-Signature-256 (WHATSAPP_APP_SECRET)',
  },
  {
    label: 'M-Pesa B2C Settlement Result',
    path: '/api/mpesa/result',
    method: 'POST',
    guardNote: 'Requires ?s=<MPESA_CALLBACK_SECRET> query token',
  },
  {
    label: 'M-Pesa B2C Queue Timeout',
    path: '/api/mpesa/timeout',
    method: 'POST',
    guardNote: 'Requires ?s=<MPESA_CALLBACK_SECRET> query token',
  },
  {
    label: 'Pulse Sweep & No-Show Cron',
    path: '/api/cron/pulse',
    method: 'GET / POST',
    guardNote: 'Requires Authorization: Bearer <CRON_SECRET>',
  },
  {
    label: 'Health Probe',
    path: '/api/health',
    method: 'GET',
    guardNote: 'Public runtime health & store readiness endpoint',
  },
  {
    label: 'Supabase Nexus-Os-build Probe',
    path: '/api/supabase/check',
    method: 'GET',
    guardNote: 'Requires Owner/Admin session; verifies JWKS & Postgres schema',
  },
];

export default function DevConsoleClient({
  currentUser,
  initialIntegrations,
  initialSecrets,
  initialAiProviders,
  activeEnvironment,
  demoMode,
  rootKeyStatus,
  storageProvider,
  productionGuard,
  canManageIntegrations,
  canManageSecrets,
  canDeleteSecrets,
  initialTab = 'assets',
}: {
  currentUser: { id: string; role: string; fullName: string };
  initialIntegrations: IntegrationFieldStatus[];
  initialSecrets: SecretMetadata[];
  initialAiProviders: AiProviderStatusItem[];
  activeEnvironment: SecretEnvironment;
  demoMode: boolean;
  rootKeyStatus: { mode: string; reference: string };
  storageProvider: string;
  productionGuard: ProductionBootCheck;
  canManageIntegrations: boolean;
  canManageSecrets: boolean;
  canDeleteSecrets: boolean;
  initialTab?: string;
}) {
  const startTab: DevTabId =
    initialTab === 'supabase' || initialTab === 'probes' ? initialTab : 'assets';
  const [tab, setTab] = useState<DevTabId>(startTab);
  const [origin, setOrigin] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [healthOut, setHealthOut] = useState<any | null>(null);
  const [supaOut, setSupaOut] = useState<any | null>(null);
  const [probeBusy, setProbeBusy] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  async function runHealthProbe() {
    setProbeBusy('health');
    const res = await fetch('/api/health', { cache: 'no-store' });
    const d = await res.json().catch(() => ({ ok: false }));
    setProbeBusy(null);
    setHealthOut({ status: res.status, ...d });
  }

  async function runSupabaseProbe() {
    setProbeBusy('supabase');
    const res = await fetch('/api/supabase/check', { cache: 'no-store' });
    const d = await res.json().catch(() => ({ ok: false }));
    setProbeBusy(null);
    setSupaOut({ status: res.status, ...d });
  }

  function copyEndpoint(path: string) {
    const full = origin ? `${origin}${path}` : path;
    navigator.clipboard?.writeText(full);
    setCopiedPath(path);
    setTimeout(() => setCopiedPath(null), 1500);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8E6A1E]">
            Developer &amp; Secrets Control Plane
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#111318]">Developer Console</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Configure all remaining API secrets, AI provider assets, Supabase CLI keys, and webhook runtime probes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 py-1.5 font-semibold text-[#111318]">
            {demoMode ? 'SANDBOX / DEMO MODE' : 'LIVE SUPABASE'}
          </span>
          <span className="rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 font-mono text-slate-700">
            env: {activeEnvironment} · KEK: {rootKeyStatus.mode}
          </span>
          <span className="rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 font-medium capitalize text-slate-700">
            {currentUser.role.replace('_', ' ')}
          </span>
        </div>
      </div>

      {/* Tab Bar & Cross-Console Links */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5DFD1] bg-white p-1.5">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['assets', 'Remaining Secrets & AI Assets'],
              ['supabase', 'Supabase & CLI Sync'],
              ['probes', 'Endpoints & Runtime Probes'],
            ] as Array<[DevTabId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[42px] whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-[#111318] text-white'
                  : 'text-slate-600 hover:bg-[#FAF6EA] hover:text-[#111318]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin?section=integrations"
            className="whitespace-nowrap rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 py-2 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1]"
          >
            Admin Console
          </Link>
          <Link
            href="/secrets-desk"
            className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-3 py-2 text-xs font-semibold text-[#111318] hover:border-[#C59B38]"
          >
            Full Secrets Desk
          </Link>
        </div>
      </div>

      {tab === 'assets' && (
        <RemainingSecretsPanel
          initialIntegrations={initialIntegrations}
          initialSecrets={initialSecrets}
          initialAiProviders={initialAiProviders}
          activeEnvironment={activeEnvironment}
          canManageIntegrations={canManageIntegrations}
          canManageSecrets={canManageSecrets}
          canDeleteSecrets={canDeleteSecrets}
          demoMode={demoMode}
          defaultFilter="missing"
        />
      )}

      {tab === 'supabase' && (
        <div className="space-y-6">
          <SupabaseSetupCard />
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 text-xs space-y-2">
            <div className="font-semibold text-[#111318]">
              Secrets Vault Storage Provider: <code className="font-mono">{storageProvider}</code>
            </div>
            <p className="text-slate-600">
              KEK Reference: <code className="font-mono text-[#111318]">{rootKeyStatus.reference}</code> · Boot Safety:{' '}
              <span className={productionGuard.ok ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                {productionGuard.ok ? 'Passed' : 'Attention Required'}
              </span>
            </p>
            {productionGuard.warnings.map((w, i) => (
              <div key={i} className="rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900">
                {w}
              </div>
            ))}
            {productionGuard.errors.map((err, i) => (
              <div key={i} className="rounded border border-red-200 bg-red-50 px-3 py-1.5 text-red-900">
                {err}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'probes' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111318]">Live Runtime Probes</h2>
                <p className="text-xs text-slate-600">
                  Test live API readiness and Nexus-Os-build Postgres connectivity directly from the server.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={probeBusy !== null}
                  onClick={runHealthProbe}
                  className="min-h-[40px] rounded-lg border border-[#D8D1C0] bg-white px-3.5 text-xs font-semibold text-[#111318] hover:border-[#C59B38] disabled:opacity-50"
                >
                  {probeBusy === 'health' ? 'Checking…' : 'Probe /api/health'}
                </button>
                <button
                  type="button"
                  disabled={probeBusy !== null}
                  onClick={runSupabaseProbe}
                  className="min-h-[40px] rounded-lg bg-[#111318] px-4 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
                >
                  {probeBusy === 'supabase' ? 'Checking…' : 'Probe Nexus-Os-build'}
                </button>
              </div>
            </div>

            {healthOut && (
              <div className="rounded-lg border border-[#E5DFD1] bg-[#FCFBF8] p-3 text-xs">
                <div className="font-mono font-semibold text-[#111318]">
                  GET /api/health → HTTP {healthOut.status}
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] text-slate-700">
                  {JSON.stringify(healthOut, null, 2)}
                </pre>
              </div>
            )}

            {supaOut && (
              <div className="rounded-lg border border-[#C59B38] bg-[#FAF6EA] p-3 text-xs">
                <div className="font-mono font-semibold text-[#111318]">
                  GET /api/supabase/check → HTTP {supaOut.status}
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] text-slate-800">
                  {JSON.stringify(supaOut, null, 2)}
                </pre>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
            <h2 className="text-base font-bold text-[#111318]">Webhook, Callback &amp; Cron Endpoints</h2>
            <p className="text-xs text-slate-600">
              Register these callback URLs in Meta Business Suite, Safaricom Daraja, and your cron scheduler.
            </p>
            <div className="divide-y divide-[#EFECE4] rounded-lg border border-[#EFECE4]">
              {WEBHOOK_ENDPOINTS.map(ep => {
                const displayUrl = origin ? `${origin}${ep.path}` : ep.path;
                return (
                  <div key={ep.path} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                    <div>
                      <div className="font-semibold text-[#111318]">
                        {ep.label}{' '}
                        <span className="ml-1 font-mono text-[11px] text-[#8E6A1E]">{ep.method}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-700">{displayUrl}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">{ep.guardNote}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyEndpoint(ep.path)}
                      className="min-h-[34px] rounded border border-[#D8D1C0] bg-white px-3 text-xs font-medium text-[#111318] hover:border-[#C59B38]"
                    >
                      {copiedPath === ep.path ? 'Copied' : 'Copy URL'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
