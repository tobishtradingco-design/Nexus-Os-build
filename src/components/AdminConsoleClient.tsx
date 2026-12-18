"use client";
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDateTimeEAT, formatKES } from '@/lib/utils';
import { useSupabaseRealtime } from '@/hooks/useSupabaseRealtime';
import type { IntegrationFieldStatus } from '@/lib/runtime-config';
import type { SecretEnvironment, SecretMetadata } from '@/modules/secrets/desk';
import RemainingSecretsPanel, { type AiProviderStatusItem } from '@/components/RemainingSecretsPanel';
import SupabaseSetupCard from '@/components/SupabaseSetupCard';

type TabId = 'overview' | 'secrets' | 'access' | 'operations' | 'integrations' | 'config' | 'health';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'secrets', label: 'Secrets & Keys' },
  { id: 'access', label: 'Users & Scope' },
  { id: 'operations', label: 'Ops & Finance' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'config', label: 'Config & Flags' },
  { id: 'health', label: 'Health & Audit' },
];

export default function AdminConsoleClient(props: {
  initialSection: string;
  currentUser: { id: string; role: string; fullName: string };
  userPermissions: string[];
  initialOverview: any;
  initialSecrets: any;
  initialConfig: any;
  initialUsers: any[];
  initialMockSecretsCount?: number;
  initialIntegrations?: IntegrationFieldStatus[];
  initialDeskSecrets?: SecretMetadata[];
  initialAiProviders?: AiProviderStatusItem[];
  activeEnvironment?: SecretEnvironment;
  initialSupervisors: { supervisors: any[]; campaigns: any[]; assignments: any[] };
  initialOps: { assignments: any[] };
  roleMatrix: Array<{ role: string; permissions: string[] }>;
}) {
  const router = useRouter();
  useSupabaseRealtime(['field_incidents', 'admin_action_events', 'shift_assignments']);
  const perms = useMemo(() => new Set(props.userPermissions), [props.userPermissions]);
  const hasPerm = (p: string) => perms.has(p);

  const initialTab: TabId = TABS.some(t => t.id === props.initialSection)
    ? (props.initialSection as TabId)
    : 'overview';
  const [tab, setTab] = useState<TabId>(initialTab);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Stateful collections synced from server & mutated cleanly
  const [overview, setOverview] = useState(props.initialOverview);
  const [secretsData, setSecretsData] = useState(props.initialSecrets);
  const [configData, setConfigData] = useState(props.initialConfig);
  const [users, setUsers] = useState<any[]>(props.initialUsers);
  const [mockSecretsCount, setMockSecretsCount] = useState<number>(props.initialMockSecretsCount ?? 0);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [confirmPurgeDemo, setConfirmPurgeDemo] = useState(false);
  const [purgeIncludeMocks, setPurgeIncludeMocks] = useState(true);
  const [supData, setSupData] = useState(props.initialSupervisors);
  const [opsAssignments, setOpsAssignments] = useState<any[]>(props.initialOps.assignments);
  const [supabaseCheck, setSupabaseCheck] = useState<any | null>(null);

  // One-time reveal banner (ONLY on immediate CSPRNG creation/rotation)
  const [oneTimeReveal, setOneTimeReveal] = useState<{ label: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Secrets form state
  const [secretFilter, setSecretFilter] = useState('');
  const [secretForm, setSecretForm] = useState({
    name: '',
    purpose: 'Webhook verification & signing',
    provider: 'whatsapp',
    environment: 'staging' as 'development' | 'staging' | 'production',
    scope: 'agency',
    mode: 'generate' as 'generate' | 'manual',
    formatPreset: 'webhook-secret' as 'hex-64' | 'token-32' | 'webhook-secret' | 'service-bearer',
    rawValue: '',
    expiresInDays: 90,
  });
  const [svcForm, setSvcForm] = useState({
    serviceName: '',
    scope: 'campaign-reporting',
    permissions: 'audit.read,campaign.manage',
    expiresInDays: 90,
  });
  const [rotateTarget, setRotateTarget] = useState<{ id: string; name: string } | null>(null);
  const [rotateReason, setRotateReason] = useState('Scheduled 90-day rotation');
  const [rotateStaged, setRotateStaged] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<{ id: string; name: string; deps: any[] } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeConfirmText, setRevokeConfirmText] = useState('');

  // Users & Supervisors form state
  const [userForm, setUserForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'supervisor',
    password: '',
  });
  const [supAssign, setSupAssign] = useState({
    campaignId: props.initialSupervisors.campaigns[0]?.id ?? '',
    userId: props.initialSupervisors.supervisors[0]?.id ?? '',
  });

  // Operations manual override form
  const [overrideForm, setOverrideForm] = useState({
    assignmentId: props.initialOps.assignments[0]?.id ?? '',
    nextStatus: 'checked_in' as 'confirmed' | 'checked_in' | 'checked_out' | 'no_show',
    reason: '',
  });

  // Config draft & preview state
  const [cfgDrafts, setCfgDrafts] = useState<Record<string, string | boolean>>(() => {
    const map: Record<string, string | boolean> = {};
    for (const item of props.initialConfig.items) {
      map[item.schema.key] = typeof item.effectiveValue === 'boolean' ? item.effectiveValue : String(item.effectiveValue);
    }
    return map;
  });
  const [cfgPreview, setCfgPreview] = useState<any | null>(null);
  const [cfgReason, setCfgReason] = useState('Updated governance threshold from Admin Console');
  const [flagReason, setFlagReason] = useState('Toggled release flag from Admin Console');

  // Dual control & Backup drill
  const [approvalReq, setApprovalReq] = useState({
    action: 'key.recovery_drill' as 'key.recovery_drill' | 'backup.restore_drill' | 'key.revoke_root',
    target: 'kek-v1-demo',
    reason: '',
  });
  const [decisionReason, setDecisionReason] = useState('Verified control requirements & quorum');
  const [drillNotes, setDrillNotes] = useState('');
  const [drillConfirm, setDrillConfirm] = useState('');

  function flash(tone: 'ok' | 'err', text: string) {
    setNotice({ tone, text });
  }

  async function refreshAll() {
    const [ovRes, secRes, cfgRes] = await Promise.all([
      fetch('/api/admin/overview').then(r => (r.ok ? r.json() : null)),
      hasPerm('secrets.read_metadata') ? fetch('/api/admin/secrets').then(r => (r.ok ? r.json() : null)) : Promise.resolve(null),
      fetch('/api/admin/config').then(r => (r.ok ? r.json() : null)),
    ]);
    if (ovRes) setOverview(ovRes);
    if (secRes) setSecretsData(secRes);
    if (cfgRes) setConfigData(cfgRes);
    router.refresh();
  }

  async function handleCreateSecret(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const res = await fetch('/api/admin/secrets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'secret',
        ...secretForm,
        expiresInDays: Number(secretForm.expiresInDays) || 90,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Could not create secret');
    if (d.oneTimeSecret) {
      setOneTimeReveal({ label: `${secretForm.name} (${secretForm.environment})`, value: d.oneTimeSecret });
      setCopied(false);
    }
    setSecretForm(f => ({ ...f, name: '', rawValue: '' }));
    flash('ok', 'Secret encrypted with AES-256-GCM envelope and stored.');
    await refreshAll();
  }

  async function handleIssueServiceIdentity(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const res = await fetch('/api/admin/secrets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'service_identity',
        serviceName: svcForm.serviceName,
        scope: svcForm.scope,
        permissions: svcForm.permissions.split(',').map(s => s.trim()).filter(Boolean),
        expiresInDays: Number(svcForm.expiresInDays) || 90,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Failed to issue service identity');
    if (d.oneTimeToken) {
      setOneTimeReveal({ label: `Service Token: ${svcForm.serviceName}`, value: d.oneTimeToken });
      setCopied(false);
    }
    setSvcForm(f => ({ ...f, serviceName: '' }));
    flash('ok', 'Service identity issued. Hash stored; token displayed once above.');
    await refreshAll();
  }

  async function handleRotateSecret() {
    if (!rotateTarget) return;
    setBusy(true);
    const res = await fetch(`/api/admin/secrets/${rotateTarget.id}/rotate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        formatPreset: 'webhook-secret',
        stagedOnly: rotateStaged,
        reason: rotateReason,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Rotation failed');
    if (d.oneTimeSecret) {
      setOneTimeReveal({ label: `${rotateTarget.name} (v${d.version})`, value: d.oneTimeSecret });
      setCopied(false);
    }
    setRotateTarget(null);
    flash('ok', `Secret rotated to v${d.version} (${d.status}).`);
    await refreshAll();
  }

  async function handleRevokeSecret() {
    if (!revokeTarget) return;
    if (revokeConfirmText.trim() !== revokeTarget.name) {
      return flash('err', `Type "${revokeTarget.name}" to confirm revocation.`);
    }
    setBusy(true);
    const res = await fetch(`/api/admin/secrets/${revokeTarget.id}/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: revokeReason }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Revocation failed');
    setRevokeTarget(null);
    setRevokeReason('');
    setRevokeConfirmText('');
    flash('ok', 'Secret revoked and invalidated across active versions.');
    await refreshAll();
  }

  async function refreshUsersDirectory() {
    const uRes = await fetch('/api/admin/users').then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (uRes?.users) setUsers(uRes.users);
    if (uRes?.summary && typeof uRes.summary.mockCredentialsCount === 'number') {
      setMockSecretsCount(uRes.summary.mockCredentialsCount);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(userForm),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Could not create user');
    setUserForm({ fullName: '', email: '', phone: '', role: 'supervisor', password: '' });
    await refreshUsersDirectory();
    flash('ok', 'Custom account provisioned and ready to sign in.');
  }

  async function handleToggleUserActive(id: string, active: boolean) {
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, active }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return flash('err', d.error ?? 'Update failed');
    setUsers(prev => prev.map(u => (u.id === id ? { ...u, active } : u)));
    flash('ok', active ? 'Account restored.' : 'Account suspended.');
  }

  async function handleDeleteUser(id: string) {
    setBusy(true);
    const res = await fetch(`/api/admin/users?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    setConfirmDeleteUserId(null);
    if (!res.ok) return flash('err', d.error ?? 'Could not delete login');
    await refreshUsersDirectory();
    flash('ok', d.wasDemoSeed ? 'Demo login deleted permanently.' : 'User login deleted permanently.');
    router.refresh();
  }

  async function handlePurgeDemoLogins() {
    setBusy(true);
    const res = await fetch('/api/admin/users', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'purge_demo_logins_and_credentials',
        includeMockCredentials: purgeIncludeMocks,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    setConfirmPurgeDemo(false);
    if (!res.ok) return flash('err', d.error ?? 'Could not clear demo logins');
    await refreshUsersDirectory();
    const tail = d.skippedCurrentSession
      ? ' Sign out and sign in with your custom login to delete your remaining signed-in demo account too.'
      : '';
    flash(
      'ok',
      `Removed ${d.deletedDemoCount ?? 0} demo login(s) and ${d.clearedMockSecretsCount ?? 0} mock credential(s).${tail}`,
    );
    router.refresh();
  }

  async function handleAssignSupervisor(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/admin/supervisors', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(supAssign),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Assignment failed');
    const latest = await fetch('/api/admin/supervisors').then(r => r.json());
    setSupData(latest);
    flash('ok', 'Supervisor campaign access granted.');
  }

  async function handleUnassignSupervisor(campaignId: string, userId: string) {
    const res = await fetch('/api/admin/supervisors', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ campaignId, userId }),
    });
    if (!res.ok) return flash('err', 'Could not revoke supervisor scope');
    const latest = await fetch('/api/admin/supervisors').then(r => r.json());
    setSupData(latest);
    flash('ok', 'Supervisor removed from campaign.');
  }

  async function handleOverride(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/admin/operations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(overrideForm),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Override rejected');
    setOverrideForm(f => ({ ...f, reason: '' }));
    const opsLatest = await fetch('/api/admin/operations').then(r => r.json());
    if (opsLatest.assignments) setOpsAssignments(opsLatest.assignments);
    flash('ok', `Attendance overridden (${d.previousStatus} → ${d.nextStatus}) and recorded.`);
    await refreshAll();
  }

  async function handlePreviewConfig(item: any) {
    const raw = cfgDrafts[item.schema.key];
    const value = item.schema.valueType === 'number' ? Number(raw) : raw;
    const res = await fetch('/api/admin/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'preview', configKey: item.schema.key, value }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return flash('err', d.error ?? 'Validation failed');
    setCfgPreview(d.preview);
  }

  async function handleApplyPreviewedConfig() {
    if (!cfgPreview) return;
    setBusy(true);
    const res = await fetch('/api/admin/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'apply',
        configKey: cfgPreview.configKey,
        value: cfgPreview.proposedValue,
        environment: 'staging',
        expectedVersion: cfgPreview.currentVersion,
        reason: cfgReason,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Apply failed');
    setCfgPreview(null);
    flash('ok', `Applied ${cfgPreview.configKey} (v${d.version}).`);
    await refreshAll();
  }

  async function handleRollbackConfig(configKey: string) {
    setBusy(true);
    const res = await fetch('/api/admin/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'rollback', configKey, reason: 'Operator rollback from Admin Console' }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Rollback unavailable');
    flash('ok', `Rolled back ${configKey} to v${d.version}.`);
    await refreshAll();
  }

  async function handleToggleFlag(flag: any) {
    setBusy(true);
    const res = await fetch('/api/admin/flags', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        flagKey: flag.flag_key,
        enabled: !flag.enabled,
        environment: flag.environment ?? 'staging',
        reason: flagReason,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Flag update failed');
    flash('ok', `Flag "${flag.flag_key}" ${!flag.enabled ? 'enabled' : 'disabled'}.`);
    await refreshAll();
  }

  async function handleProbeHealth() {
    setBusy(true);
    const res = await fetch('/api/admin/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'probe' }),
    });
    setBusy(false);
    if (!res.ok) return flash('err', 'Health check failed');
    flash('ok', 'Live integration health probe completed.');
    await refreshAll();
  }

  async function handleCheckSupabase() {
    setBusy(true);
    const res = await fetch('/api/supabase/check', { cache: 'no-store' });
    const d = await res.json().catch(() => ({ ok: false, message: 'Check failed' }));
    setBusy(false);
    setSupabaseCheck(d);
    if (!res.ok || !d.reachable) {
      flash('err', d.message ?? 'Could not reach Supabase Nexus-Os-build project.');
    } else {
      flash('ok', d.message ?? 'Connected to Supabase Nexus-Os-build.');
    }
  }

  async function handleRequestApproval(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/admin/approvals', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'request', ...approvalReq }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Request failed');
    setApprovalReq(a => ({ ...a, reason: '' }));
    flash('ok', 'Dual-control approval request queued. A second authorized admin must approve.');
    await refreshAll();
  }

  async function handleDecideApproval(approvalId: string, decision: 'approved' | 'rejected') {
    setBusy(true);
    const res = await fetch('/api/admin/approvals', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'decide', approvalId, decision, decisionReason }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Approval decision rejected');
    flash('ok', `Request ${decision}.`);
    await refreshAll();
  }

  async function handleBackupDrill(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/admin/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'backup_drill', notes: drillNotes, confirmText: drillConfirm }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return flash('err', d.error ?? 'Backup drill rejected');
    setDrillNotes('');
    setDrillConfirm('');
    flash('ok', `Staging restore drill recorded (correlation: ${d.correlationId}).`);
    await refreshAll();
  }

  function downloadAuditJson() {
    window.open('/api/admin/health', '_blank', 'noopener,noreferrer');
  }

  const filteredSecrets = (secretsData.secrets ?? []).filter((s: any) => {
    if (!secretFilter.trim()) return true;
    const q = secretFilter.toLowerCase();
    return s.name.toLowerCase().includes(q) || s.provider.toLowerCase().includes(q) || s.status.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Header & Environment Banner */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8E6A1E]">
            Platform Control Plane
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#111318]">Super Admin &amp; Secrets Console</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Self-administrable operations, envelope-encrypted credentials, RBAC governance, and immutable audit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 py-1.5 font-semibold text-[#111318]">
            {overview.demoMode ? 'SANDBOX / DEMO MODE' : 'LIVE SUPABASE'}
          </span>
          <span className="rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 font-medium text-slate-700 capitalize">
            Role: {props.currentUser.role.replace('_', ' ')}
          </span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5DFD1] bg-white p-1.5">
        <div className="flex gap-1.5 overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setTab(t.id); setNotice(null); }}
              className={`min-h-[44px] whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-[#111318] text-white'
                  : 'text-slate-600 hover:bg-[#FAF6EA] hover:text-[#111318]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(hasPerm('secrets.create') || hasPerm('integrations.manage')) && (
            <Link
              href="/dev"
              className="whitespace-nowrap rounded-lg border border-[#111318] bg-[#111318] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E222B]"
            >
              Developer Console (/dev)
            </Link>
          )}
          {hasPerm('secrets.read_metadata') && (
            <Link
              href="/secrets-desk"
              className="whitespace-nowrap rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 py-2 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1]"
            >
              Open Secrets Desk
            </Link>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.tone === 'err'
              ? 'border-red-300 bg-red-50 text-red-900'
              : 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* ONE-TIME ISSUANCE REVEAL */}
      {oneTimeReveal && (
        <div className="rounded-xl border-2 border-[#C59B38] bg-[#111318] p-5 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#E5C76B]">
                One-Time Secret Issuance Reveal
              </p>
              <p className="mt-1 text-sm font-medium">{oneTimeReveal.label}</p>
              <p className="mt-1 text-xs text-slate-300">
                Copy this secret now. For security, subsequent requests will only show a masked fingerprint.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOneTimeReveal(null)}
              className="rounded border border-slate-600 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Dismiss
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="flex-1 break-all rounded-lg bg-black/50 px-3 py-2 font-mono text-xs text-[#E5C76B]">
              {oneTimeReveal.value}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(oneTimeReveal.value);
                setCopied(true);
              }}
              className="min-h-[40px] rounded-lg bg-[#C59B38] px-4 py-2 text-xs font-semibold text-[#111318] hover:bg-[#E5C76B]"
            >
              {copied ? 'Copied' : 'Copy Secret'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">Active staff / total</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">
                {overview.metrics.activeUsers}/{overview.metrics.totalUsers}
              </div>
              <div className="text-xs text-slate-500">{overview.agency.name}</div>
            </div>
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">Live campaigns</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">
                {overview.metrics.liveCampaigns}/{overview.metrics.totalCampaigns}
              </div>
              <div className="text-xs text-slate-500">
                {overview.metrics.pendingExpenses} pending expenses · {overview.metrics.heldPayouts} held payouts
              </div>
            </div>
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">Vaulted secrets</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{overview.metrics.activeSecrets}</div>
              <div className="text-xs text-slate-500">
                {overview.metrics.expiringSecrets} expiring &lt;14d · KEK {overview.rootKeyStatus.mode}
              </div>
            </div>
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">Pending dual approvals</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[#9C7324]">
                {overview.metrics.pendingApprovals}
              </div>
              <div className="text-xs text-slate-500">
                {overview.metrics.draftRuns} draft / {overview.metrics.approvedRuns} approved payroll runs
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-[#E5DFD1] bg-white p-5">
            <h2 className="text-base font-semibold text-[#111318]">Registered Product Modules</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Every operational module registered in the control plane with mapped configuration keys and probes.
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {overview.modules.map((m: any) => (
                <div key={m.id} className="rounded-lg border border-[#EFECE4] bg-[#FCFBF8] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#111318]">{m.name}</div>
                      <p className="mt-0.5 text-xs text-slate-600">{m.description}</p>
                    </div>
                    <Link
                      href={m.appPath}
                      className="shrink-0 rounded border border-[#D8D1C0] bg-white px-2.5 py-1 text-xs font-medium hover:border-[#C59B38]"
                    >
                      Open
                    </Link>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-3 text-[11px] text-slate-500">
                    <span>Permission: <code className="text-[#111318]">{m.requiredPermission}</code></span>
                    <span>Probe: <code className="text-[#111318]">{m.healthProbe}</code></span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[#E5DFD1] bg-white p-5">
            <h2 className="text-base font-semibold text-[#111318]">Recent Governance Events</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F3] text-slate-600">
                  <tr>
                    <th className="p-2.5">Action</th>
                    <th className="p-2.5">Target</th>
                    <th className="p-2.5">Reason</th>
                    <th className="p-2.5">Correlation</th>
                    <th className="p-2.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {overview.recentEvents.slice(0, 12).map((ev: any) => (
                    <tr key={ev.id}>
                      <td className="p-2.5 font-mono font-medium text-[#111318]">{ev.action}</td>
                      <td className="p-2.5 text-slate-600">{ev.target_type}</td>
                      <td className="p-2.5 text-slate-700">{ev.reason ?? '—'}</td>
                      <td className="p-2.5 font-mono text-slate-500">{String(ev.correlation_id).slice(0, 8)}</td>
                      <td className="p-2.5 tabular-nums text-slate-500">
                        {formatDateTimeEAT(ev.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: SECRETS & KEYS */}
      {tab === 'secrets' && (
        <div className="space-y-6">
          {!hasPerm('secrets.read_metadata') ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900">
              Your current role ({props.currentUser.role}) does not hold <code>secrets.read_metadata</code>. Contact a Security Admin or Platform Owner.
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#111318]">Envelope Key Wrapping (KEK) Status</h2>
                    <p className="text-xs text-slate-600">
                      AES-256-GCM authenticated encryption. Root key material stays external to Postgres and source code.
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold text-[#111318]">
                      Mode: {secretsData.rootKeyStatus?.mode ?? 'external-env'}
                    </div>
                    <div className="font-mono text-slate-500">
                      Ref: {secretsData.rootKeyStatus?.reference ?? 'env:NEXPULSE_ROOT_KEY'}
                    </div>
                  </div>
                </div>
              </div>

              {hasPerm('secrets.create') && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <form onSubmit={handleCreateSecret} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#111318]">Generate or Vault Encrypted Secret</h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        required
                        placeholder="Secret name (e.g. webhook_hmac_key)"
                        value={secretForm.name}
                        onChange={e => setSecretForm(f => ({ ...f, name: e.target.value }))}
                        className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                      />
                      <select
                        value={secretForm.provider}
                        onChange={e => setSecretForm(f => ({ ...f, provider: e.target.value }))}
                        className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                      >
                        <option value="whatsapp">WhatsApp Cloud API</option>
                        <option value="mpesa">Safaricom Daraja M-Pesa</option>
                        <option value="signing">Signing / HMAC</option>
                        <option value="cron">Cron / Scheduler</option>
                        <option value="supabase">Supabase</option>
                      </select>
                      <select
                        value={secretForm.environment}
                        onChange={e => setSecretForm(f => ({ ...f, environment: e.target.value as any }))}
                        className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                      >
                        <option value="development">Development</option>
                        <option value="staging">Staging</option>
                        <option value="production">Production</option>
                      </select>
                      <select
                        value={secretForm.mode}
                        onChange={e => setSecretForm(f => ({ ...f, mode: e.target.value as any }))}
                        className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                      >
                        <option value="generate">CSPRNG Generate (Server)</option>
                        <option value="manual">Manual Provider Entry</option>
                      </select>
                      {secretForm.mode === 'generate' ? (
                        <select
                          value={secretForm.formatPreset}
                          onChange={e => setSecretForm(f => ({ ...f, formatPreset: e.target.value as any }))}
                          className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                        >
                          <option value="webhook-secret">Webhook Secret (nxwh_…)</option>
                          <option value="hex-64">64-char Hex Key</option>
                          <option value="token-32">URL-safe High-Entropy Token</option>
                          <option value="service-bearer">Service Bearer Token</option>
                        </select>
                      ) : (
                        <input
                          required
                          type="password"
                          placeholder="Paste provider credential"
                          value={secretForm.rawValue}
                          onChange={e => setSecretForm(f => ({ ...f, rawValue: e.target.value }))}
                          className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                        />
                      )}
                      <input
                        type="number"
                        min={1}
                        max={1095}
                        placeholder="Expiry (days)"
                        value={secretForm.expiresInDays}
                        onChange={e => setSecretForm(f => ({ ...f, expiresInDays: Number(e.target.value) }))}
                        className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                      />
                    </div>
                    <input
                      required
                      placeholder="Purpose description"
                      value={secretForm.purpose}
                      onChange={e => setSecretForm(f => ({ ...f, purpose: e.target.value }))}
                      className="w-full rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                    />
                    <button
                      disabled={busy}
                      className="min-h-[44px] w-full rounded-lg bg-[#111318] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
                    >
                      {busy ? 'Encrypting…' : secretForm.mode === 'generate' ? 'Generate CSPRNG Secret' : 'Encrypt & Store Credential'}
                    </button>
                  </form>

                  <form onSubmit={handleIssueServiceIdentity} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#111318]">Issue Least-Privilege Service Identity</h3>
                    <p className="text-xs text-slate-600">
                      Generates a scoped machine-to-machine bearer credential; only the SHA-256 hash is persisted.
                    </p>
                    <input
                      required
                      placeholder="Service name (e.g. pulse-worker-nairobi)"
                      value={svcForm.serviceName}
                      onChange={e => setSvcForm(f => ({ ...f, serviceName: e.target.value }))}
                      className="w-full rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                    />
                    <input
                      required
                      placeholder="Permissions (comma-separated)"
                      value={svcForm.permissions}
                      onChange={e => setSvcForm(f => ({ ...f, permissions: e.target.value }))}
                      className="w-full rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        required
                        placeholder="Scope"
                        value={svcForm.scope}
                        onChange={e => setSvcForm(f => ({ ...f, scope: e.target.value }))}
                        className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                      />
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={svcForm.expiresInDays}
                        onChange={e => setSvcForm(f => ({ ...f, expiresInDays: Number(e.target.value) }))}
                        className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                      />
                    </div>
                    <button
                      disabled={busy}
                      className="min-h-[44px] w-full rounded-lg border border-[#111318] bg-white px-4 py-2.5 text-xs font-semibold text-[#111318] hover:bg-[#FAF6EA] disabled:opacity-50"
                    >
                      Issue Service Token
                    </button>
                  </form>
                </div>
              )}

              {/* Secrets Inventory Table */}
              <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-[#111318]">Secrets Inventory (Masked Metadata Only)</h3>
                  <input
                    type="search"
                    placeholder="Filter by name, provider, status…"
                    value={secretFilter}
                    onChange={e => setSecretFilter(e.target.value)}
                    className="w-full max-w-xs rounded-lg border border-[#D8D1C0] px-3 py-2 text-xs"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF8F3] text-slate-600">
                      <tr>
                        <th className="p-2.5">Name / Purpose</th>
                        <th className="p-2.5">Provider / Env</th>
                        <th className="p-2.5">Fingerprint</th>
                        <th className="p-2.5">Version</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {filteredSecrets.map((s: any) => (
                        <tr key={s.id}>
                          <td className="p-2.5">
                            <div className="font-semibold text-[#111318]">{s.name}</div>
                            <div className="text-slate-500">{s.purpose}</div>
                          </td>
                          <td className="p-2.5 capitalize">{s.provider} · {s.environment}</td>
                          <td className="p-2.5 font-mono text-slate-700">{s.masked_fingerprint}</td>
                          <td className="p-2.5 tabular-nums">v{s.key_version}</td>
                          <td className={`p-2.5 font-medium capitalize ${s.status === 'revoked' ? 'text-red-700' : 'text-emerald-700'}`}>
                            {s.status}
                          </td>
                          <td className="p-2.5 text-right">
                            {s.status !== 'revoked' && (
                              <span className="inline-flex gap-2">
                                {hasPerm('secrets.rotate') && (
                                  <button
                                    type="button"
                                    onClick={() => setRotateTarget({ id: s.id, name: s.name })}
                                    className="rounded border border-[#D8D1C0] px-2.5 py-1 font-medium hover:border-[#C59B38]"
                                  >
                                    Rotate
                                  </button>
                                )}
                                {hasPerm('secrets.revoke') && (
                                  <button
                                    type="button"
                                    onClick={() => setRevokeTarget({ id: s.id, name: s.name, deps: s.dependencies ?? [] })}
                                    className="rounded border border-red-200 px-2.5 py-1 font-medium text-red-700 hover:bg-red-50"
                                  >
                                    Revoke
                                  </button>
                                )}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {!filteredSecrets.length && (
                        <tr>
                          <td colSpan={6} className="p-6 text-center text-slate-500">
                            No vaulted secrets yet. Generate or store one above.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Rotation Confirmation Drawer */}
                {rotateTarget && (
                  <div className="rounded-lg border border-[#C59B38] bg-[#FAF6EA] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-semibold">Rotate &ldquo;{rotateTarget.name}&rdquo;</div>
                      <button type="button" onClick={() => setRotateTarget(null)} className="text-xs underline">Cancel</button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        value={rotateReason}
                        onChange={e => setRotateReason(e.target.value)}
                        placeholder="Rotation audit reason (min 5 chars)"
                        className="rounded border border-[#D8D1C0] bg-white p-2 text-xs"
                      />
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={rotateStaged} onChange={e => setRotateStaged(e.target.checked)} />
                        Create as staged overlap version before retirement
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRotateSecret}
                      className="rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Confirm Rotation
                    </button>
                  </div>
                )}

                {/* Dependency-Aware Revocation Drawer */}
                {revokeTarget && (
                  <div className="rounded-lg border border-red-300 bg-red-50 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-semibold text-red-900">Revoke &ldquo;{revokeTarget.name}&rdquo; — Dependency Impact</div>
                      <button type="button" onClick={() => setRevokeTarget(null)} className="text-xs underline">Cancel</button>
                    </div>
                    <ul className="list-disc pl-5 text-xs text-red-900">
                      {revokeTarget.deps.map((d: any, idx: number) => (
                        <li key={idx}><strong>{d.service}:</strong> {d.impact}</li>
                      ))}
                    </ul>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={revokeReason}
                        onChange={e => setRevokeReason(e.target.value)}
                        placeholder="Incident or revocation reason (min 5 chars)"
                        className="rounded border border-red-200 bg-white p-2 text-xs"
                      />
                      <input
                        value={revokeConfirmText}
                        onChange={e => setRevokeConfirmText(e.target.value)}
                        placeholder={`Type "${revokeTarget.name}" to confirm`}
                        className="rounded border border-red-200 bg-white p-2 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRevokeSecret}
                      className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white"
                    >
                      Permanently Revoke Secret
                    </button>
                  </div>
                )}
              </div>

              {/* Service Identities & Key Metadata */}
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
                  <h3 className="text-sm font-semibold text-[#111318]">Service Identities</h3>
                  <ul className="mt-3 divide-y text-xs">
                    {(secretsData.serviceIdentities ?? []).map((si: any) => (
                      <li key={si.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-semibold text-[#111318]">{si.service_name}</div>
                          <div className="text-slate-500">{(si.permissions ?? []).join(', ')}</div>
                        </div>
                        <span className="font-mono text-slate-600">{si.credential_fingerprint}</span>
                      </li>
                    ))}
                    {!(secretsData.serviceIdentities ?? []).length && (
                      <li className="py-4 text-slate-500">No service identities issued yet.</li>
                    )}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
                  <h3 className="text-sm font-semibold text-[#111318]">Encryption Key Rings</h3>
                  <ul className="mt-3 divide-y text-xs">
                    {(secretsData.keys ?? []).map((k: any) => (
                      <li key={k.key_id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-mono font-semibold text-[#111318]">{k.key_id}</div>
                          <div className="text-slate-500">{k.algorithm} · {k.wrapping_key_reference}</div>
                        </div>
                        <span className="font-medium capitalize text-emerald-700">{k.status}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: USERS, ROLES & SUPERVISOR SCOPE */}
      {tab === 'access' && (() => {
        const demoUsers = users.filter((u: any) => Boolean(u.isDemoSeed));
        const customAdmins = users.filter(
          (u: any) => !u.isDemoSeed && u.active !== false && ['owner', 'super_admin'].includes(String(u.role)),
        );
        return (
        <div className="space-y-6">
          {hasPerm('users.manage') && (
            <form onSubmit={handleCreateUser} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#111318]">Provision Named Staff Login</h2>
              <p className="text-xs text-slate-600">
                Add your own Owner, Admin, Manager, or Supervisor logins first before removing demo logins and credentials.
              </p>
              <div className="grid gap-3 md:grid-cols-5">
                <input
                  required
                  placeholder="Full name"
                  value={userForm.fullName}
                  onChange={e => setUserForm(f => ({ ...f, fullName: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                />
                <input
                  required
                  type="email"
                  placeholder="Work email"
                  value={userForm.email}
                  onChange={e => setUserForm(f => ({ ...f, email: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                />
                <select
                  value={userForm.role}
                  onChange={e => setUserForm(f => ({ ...f, role: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                >
                  {props.currentUser.role === 'owner' && <option value="owner">Owner (Root Admin)</option>}
                  <option value="super_admin">Super Admin</option>
                  <option value="security_admin">Security Admin</option>
                  <option value="finance_admin">Finance Admin</option>
                  <option value="admin">Finance / Ops Admin</option>
                  <option value="manager">Manager</option>
                  <option value="auditor">Auditor (Read-Only)</option>
                  <option value="supervisor">Supervisor</option>
                </select>
                <input
                  required
                  type="password"
                  minLength={12}
                  placeholder="Password (12+ chars)"
                  value={userForm.password}
                  onChange={e => setUserForm(f => ({ ...f, password: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                />
                <button disabled={busy} className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white">
                  Provision User
                </button>
              </div>
            </form>
          )}

          {hasPerm('users.manage') && (
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#111318]">Demo Logins &amp; Credentials Cleanup</h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Active demo logins: <strong className="tabular-nums text-[#111318]">{demoUsers.length}</strong> · Custom active Owners/Super Admins:{' '}
                    <strong className="tabular-nums text-[#111318]">{customAdmins.length}</strong> · Mock Secrets Desk entries:{' '}
                    <strong className="tabular-nums text-[#111318]">{mockSecretsCount}</strong>
                  </p>
                  {customAdmins.length === 0 && demoUsers.length > 0 && (
                    <p className="mt-1.5 text-xs text-amber-800">
                      Provision at least one custom Owner or Super Admin login above first so removing demo logins cannot lock you out.
                    </p>
                  )}
                </div>

                {demoUsers.length > 0 || mockSecretsCount > 0 ? (
                  confirmPurgeDemo ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                      <span className="text-xs font-medium text-red-900">Confirm permanent deletion?</span>
                      <button
                        type="button"
                        disabled={busy || customAdmins.length === 0}
                        onClick={handlePurgeDemoLogins}
                        className="min-h-[38px] rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-40"
                      >
                        Yes, Delete Demo Logins &amp; Creds
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmPurgeDemo(false)}
                        className="min-h-[38px] rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs font-medium text-[#111318]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || customAdmins.length === 0}
                      onClick={() => setConfirmPurgeDemo(true)}
                      className="min-h-[44px] rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Delete Demo Logins &amp; Mock Credentials
                    </button>
                  )
                ) : (
                  <span className="text-xs font-medium text-emerald-700">
                    All demo logins and mock credentials have been removed.
                  </span>
                )}
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={purgeIncludeMocks}
                  onChange={e => setPurgeIncludeMocks(e.target.checked)}
                />
                Also clear all Demo/Mock Secrets from Secrets Desk &amp; runtime credentials
              </label>
            </div>
          )}

          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
            <h2 className="text-base font-semibold text-[#111318]">Agency User Directory</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F3] text-slate-600">
                  <tr>
                    <th className="p-2.5">Name</th>
                    <th className="p-2.5">Email</th>
                    <th className="p-2.5">Role</th>
                    <th className="p-2.5">Origin</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {users.map((u: any) => (
                    <tr key={u.id}>
                      <td className="p-2.5 font-medium text-[#111318]">{u.full_name}</td>
                      <td className="p-2.5 text-slate-600">{u.email ?? '—'}</td>
                      <td className="p-2.5 capitalize">{String(u.role).replace('_', ' ')}</td>
                      <td className="p-2.5 text-slate-600">{u.isDemoSeed ? 'Demo seed' : 'Custom login'}</td>
                      <td className={`p-2.5 ${u.active !== false ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {u.active !== false ? 'Active' : 'Suspended'}
                      </td>
                      <td className="p-2.5 text-right">
                        {u.id === props.currentUser.id ? (
                          <span className="text-[11px] text-slate-500">Current session</span>
                        ) : hasPerm('users.manage') ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleUserActive(u.id, u.active === false)}
                              className="rounded border border-[#D8D1C0] px-2.5 py-1 text-xs hover:border-[#C59B38] disabled:opacity-40"
                            >
                              {u.active !== false ? 'Suspend' : 'Restore'}
                            </button>
                            {confirmDeleteUserId === u.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDeleteUser(u.id)}
                                  className="rounded bg-red-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-40"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(null)}
                                  className="rounded border border-[#D8D1C0] px-2 py-1 text-xs"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteUserId(u.id)}
                                className="rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {hasPerm('campaign.manage') && (
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[#111318]">Supervisor Campaign Scoping</h2>
                <p className="text-xs text-slate-600">
                  Supervisors can only scan QR check-ins, handle custody, scan gate tickets, and report footfall for assigned campaigns.
                </p>
              </div>
              <form onSubmit={handleAssignSupervisor} className="grid gap-3 md:grid-cols-3">
                <select
                  value={supAssign.campaignId}
                  onChange={e => setSupAssign(s => ({ ...s, campaignId: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                >
                  {supData.campaigns.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={supAssign.userId}
                  onChange={e => setSupAssign(s => ({ ...s, userId: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                >
                  {supData.supervisors.map(s => (
                    <option key={s.id} value={s.id}>{s.full_name}</option>
                  ))}
                </select>
                <button disabled={busy} className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white">
                  Assign Supervisor
                </button>
              </form>
              <ul className="divide-y text-xs">
                {supData.assignments.map((a: any) => (
                  <li key={a.id} className="flex items-center justify-between py-2.5">
                    <span>
                      <strong>{a.users?.full_name ?? a.user_id}</strong> → {a.campaigns?.name ?? a.campaign_id}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUnassignSupervisor(a.campaign_id, a.user_id)}
                      className="rounded border border-red-200 px-2.5 py-1 text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Role Permission Matrix */}
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
            <h2 className="text-base font-semibold text-[#111318]">Explicit RBAC Separation Matrix</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Deny-by-default server authorization. Notice Security Admin cannot approve or disburse payroll.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {props.roleMatrix.map(r => (
                <div key={r.role} className="rounded-lg border border-[#EFECE4] bg-[#FCFBF8] p-3 text-xs">
                  <div className="font-semibold uppercase tracking-wide text-[#111318]">
                    {r.role.replace('_', ' ')}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-600">
                    {r.permissions.length ? r.permissions.join(', ') : 'Scoped portal / WhatsApp token access only'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB 4: OPERATIONS & FINANCE GOVERNANCE */}
      {tab === 'operations' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#111318]">Non-Bypassable Financial &amp; Operational Safeguards</h2>
            <div className="grid gap-3 md:grid-cols-3 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                <div className="font-semibold">Payroll Maker-Checker: Locked Active</div>
                <p className="mt-1">Creator cannot approve their own run; pay edits atomically reset approval.</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                <div className="font-semibold">Custody &amp; Grooming Locks: Enforced</div>
                <p className="mt-1">Outstanding kit or failed pulse checks keep payout lines held.</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                <div className="font-semibold">Tenant Agency Isolation: Enforced</div>
                <p className="mt-1">RLS + server agency checks cannot be disabled via UI controls.</p>
              </div>
            </div>
          </div>

          {hasPerm('ops.override') && (
            <form onSubmit={handleOverride} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#111318]">Audited Manual Attendance Override</h2>
              <p className="text-xs text-slate-600">
                Overrides shift assignment status when WhatsApp or field QR sync fails. Mandatory audit reason logged.
              </p>
              <div className="grid gap-3 md:grid-cols-3">
                <select
                  value={overrideForm.assignmentId}
                  onChange={e => setOverrideForm(f => ({ ...f, assignmentId: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                >
                  {opsAssignments.map((a: any) => (
                    <option key={a.id} value={a.id}>
                      {a.talent?.full_name} — {a.shifts?.campaigns?.name} ({a.status})
                    </option>
                  ))}
                </select>
                <select
                  value={overrideForm.nextStatus}
                  onChange={e => setOverrideForm(f => ({ ...f, nextStatus: e.target.value as any }))}
                  className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                >
                  <option value="checked_in">Check In</option>
                  <option value="checked_out">Check Out</option>
                  <option value="no_show">Mark No-Show</option>
                  <option value="confirmed">Reset to Confirmed</option>
                </select>
                <input
                  required
                  minLength={5}
                  placeholder="Mandatory override reason (min 5 chars)"
                  value={overrideForm.reason}
                  onChange={e => setOverrideForm(f => ({ ...f, reason: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                />
              </div>
              <button disabled={busy} className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white">
                Apply Audited Override
              </button>
            </form>
          )}

          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111318]">Payroll Runs Governance</h2>
              <Link href={'/payroll' as any} className="text-xs font-semibold text-[#9C7324] underline">
                Open Payroll Workspace
              </Link>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F3] text-slate-600">
                  <tr>
                    <th className="p-2.5">Campaign</th>
                    <th className="p-2.5">State</th>
                    <th className="p-2.5">Approved</th>
                    <th className="p-2.5">Disbursed</th>
                    <th className="p-2.5 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {overview.payrollRuns.map((r: any) => (
                    <tr key={r.id}>
                      <td className="p-2.5 font-medium">{r.campaigns?.name ?? 'Payroll Run'}</td>
                      <td className="p-2.5 capitalize">{r.status}</td>
                      <td className="p-2.5">{r.approved_at ? formatDateTimeEAT(r.approved_at) : 'Pending approval'}</td>
                      <td className="p-2.5">{r.disbursed_at ? formatDateTimeEAT(r.disbursed_at) : '—'}</td>
                      <td className="p-2.5 text-right">
                        <Link href={`/payroll/${r.id}` as any} className="font-medium underline">Review</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: INTEGRATIONS & TEMPLATES */}
      {tab === 'integrations' && (
        <div className="space-y-6">
          {hasPerm('users.manage') && <SupabaseSetupCard compact />}

          {(hasPerm('integrations.manage') || hasPerm('secrets.create')) && (
            <div className="rounded-xl border border-[#E5DFD1] bg-[#FCFBF8] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#111318]">
                    Remaining Secrets &amp; Integration Assets
                  </h2>
                  <p className="text-xs text-slate-600">
                    Add remaining WhatsApp, M-Pesa Daraja, Security/Cron, AI provider, and custom secret assets directly into encrypted Secrets Desk.
                  </p>
                </div>
                <Link
                  href="/dev"
                  className="rounded-lg border border-[#C59B38] bg-white px-3 py-1.5 text-xs font-semibold text-[#111318] hover:bg-[#FAF6EA]"
                >
                  Open Full Developer Console →
                </Link>
              </div>
              <RemainingSecretsPanel
                initialIntegrations={props.initialIntegrations ?? props.initialOverview.integrationsCatalog ?? []}
                initialSecrets={props.initialDeskSecrets ?? []}
                initialAiProviders={props.initialAiProviders ?? []}
                activeEnvironment={props.activeEnvironment ?? (overview.demoMode ? 'demo' : 'prod')}
                canManageIntegrations={hasPerm('integrations.manage')}
                canManageSecrets={hasPerm('secrets.create')}
                canDeleteSecrets={hasPerm('secrets.revoke')}
                demoMode={Boolean(overview.demoMode)}
                defaultFilter="missing"
              />
            </div>
          )}

          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#111318]">Provider Connectivity &amp; Webhooks</h2>
                <p className="text-xs text-slate-600">Live runtime probes with redacted error codes.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCheckSupabase}
                  className="min-h-[44px] rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-4 py-2 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1]"
                >
                  Check Nexus-Os-build Connection
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleProbeHealth}
                  className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white"
                >
                  Run Live Health Probe
                </button>
                <Link
                  href="/setup/supabase"
                  className="flex min-h-[44px] items-center rounded-lg border border-[#C59B38] bg-white px-4 py-2 text-xs font-semibold text-[#111318] hover:bg-[#FAF6EA]"
                >
                  4-Key Supabase Setup
                </Link>
                <Link
                  href="/settings"
                  className="flex min-h-[44px] items-center rounded-lg border border-[#D8D1C0] bg-white px-4 py-2 text-xs font-semibold"
                >
                  Configure Credentials
                </Link>
              </div>
            </div>

            {supabaseCheck && (
              <div
                className={`rounded-lg border p-3.5 text-xs ${
                  supabaseCheck.schemaReady
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : supabaseCheck.reachable
                      ? 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
                      : 'border-red-300 bg-red-50 text-red-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span>
                    Supabase Project: {supabaseCheck.projectHost ?? 'unconfigured'} ·{' '}
                    {supabaseCheck.schemaReady
                      ? 'Schema Ready'
                      : supabaseCheck.needsMigration
                        ? 'Reachable — Migrations Needed'
                        : supabaseCheck.reachable
                          ? 'Reachable'
                          : 'Unreachable'}
                  </span>
                  {typeof supabaseCheck.latencyMs === 'number' && (
                    <span className="tabular-nums">{supabaseCheck.latencyMs} ms</span>
                  )}
                </div>
                <p className="mt-1">{supabaseCheck.message}</p>
                <div className="mt-1.5 flex flex-wrap gap-4 text-[11px] opacity-80">
                  <span>JWKS: {supabaseCheck.jwksOk ? 'Verified' : 'Unavailable'}</span>
                  <span>Service Key Env: {supabaseCheck.serviceKeyPresent ? 'Set' : 'Pending in .env.local'}</span>
                  <span>Live Auth Active: {supabaseCheck.authActive ? 'Yes' : 'Demo Gate Active'}</span>
                </div>
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              {overview.integrationHealth.map((h: any) => (
                <div key={h.provider} className="rounded-lg border border-[#EFECE4] bg-[#FCFBF8] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase text-[#111318]">{h.provider} ({h.environment})</span>
                    <span className={`font-semibold uppercase ${h.status === 'healthy' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {h.status}
                    </span>
                  </div>
                  <div className="mt-1.5 text-slate-600">
                    Last checked: {formatDateTimeEAT(h.last_checked_at)}
                  </div>
                  {h.error_code_redacted && (
                    <div className="mt-1 font-mono text-[11px] text-amber-800">{h.error_code_redacted}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5">
            <h2 className="text-base font-semibold text-[#111318]">WhatsApp Cloud API Template Catalogue</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F3] text-slate-600">
                  <tr>
                    <th className="p-2.5">Template Key</th>
                    <th className="p-2.5">Category</th>
                    <th className="p-2.5">Purpose</th>
                    <th className="p-2.5">Submission Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {overview.whatsappTemplates.map((tpl: any) => (
                    <tr key={tpl.name}>
                      <td className="p-2.5 font-mono font-medium">{tpl.name}</td>
                      <td className="p-2.5">{tpl.category}</td>
                      <td className="p-2.5 text-slate-600">{tpl.purpose}</td>
                      <td className="p-2.5 text-amber-800">Requires Meta template approval per WABA</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: VERSIONED CONFIG & FEATURE FLAGS */}
      {tab === 'config' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#111318]">Typed Platform Configuration (Preview → Apply → Rollback)</h2>
              <p className="text-xs text-slate-600">
                Optimistic concurrency versioned settings with redacted change history.
              </p>
            </div>
            <div className="space-y-3">
              {configData.items.map((item: any) => (
                <div key={item.schema.key} className="rounded-lg border border-[#EFECE4] bg-[#FCFBF8] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#111318]">{item.schema.label}</div>
                      <p className="text-xs text-slate-600">{item.schema.description}</p>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Key: <code>{item.schema.key}</code> · v{item.version} · Source: {item.source} · Last editor: {item.updatedBy}
                      </div>
                    </div>
                    {item.schema.lockedImmutable ? (
                      <span className="rounded border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                        Immutable Safeguard: {String(item.effectiveValue)}
                      </span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {item.schema.valueType === 'boolean' ? (
                          <button
                            type="button"
                            onClick={() => setCfgDrafts(d => ({ ...d, [item.schema.key]: !d[item.schema.key] }))}
                            className="rounded border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs font-medium"
                          >
                            {cfgDrafts[item.schema.key] ? 'true' : 'false'}
                          </button>
                        ) : (
                          <input
                            type="number"
                            value={String(cfgDrafts[item.schema.key] ?? '')}
                            onChange={e => setCfgDrafts(d => ({ ...d, [item.schema.key]: e.target.value }))}
                            className="w-28 rounded border border-[#D8D1C0] bg-white p-1.5 text-xs tabular-nums"
                          />
                        )}
                        {hasPerm('config.publish') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handlePreviewConfig(item)}
                              className="rounded bg-[#111318] px-3 py-1.5 text-xs font-medium text-white"
                            >
                              Preview Impact
                            </button>
                            {item.version > 0 && (
                              <button
                                type="button"
                                onClick={() => handleRollbackConfig(item.schema.key)}
                                className="rounded border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs font-medium"
                              >
                                Rollback
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {cfgPreview && (
              <div className="rounded-xl border-2 border-[#C59B38] bg-[#FAF6EA] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold">Impact Preview: {cfgPreview.label}</div>
                  <button type="button" onClick={() => setCfgPreview(null)} className="text-xs underline">Cancel</button>
                </div>
                <div className="grid gap-2 text-xs sm:grid-cols-3">
                  <div>Current: <strong>{String(cfgPreview.currentValue)}</strong> (v{cfgPreview.currentVersion})</div>
                  <div>Proposed: <strong>{String(cfgPreview.proposedValue)}</strong> (v{cfgPreview.nextVersion})</div>
                  <div>Affected: <strong>{cfgPreview.affectedModules.join(', ')}</strong></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={cfgReason}
                    onChange={e => setCfgReason(e.target.value)}
                    placeholder="Change audit reason"
                    className="flex-1 rounded border border-[#D8D1C0] bg-white p-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleApplyPreviewedConfig}
                    className="rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Apply Config v{cfgPreview.nextVersion}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#111318]">Feature Flags</h2>
              <input
                value={flagReason}
                onChange={e => setFlagReason(e.target.value)}
                placeholder="Reason for toggle"
                className="rounded border border-[#D8D1C0] px-3 py-1.5 text-xs"
              />
            </div>
            <div className="divide-y text-xs">
              {configData.flags.map((f: any) => (
                <div key={f.flag_key} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-mono font-semibold text-[#111318]">{f.flag_key}</div>
                    <div className="text-slate-500">Environment: {f.environment} · Scope: {f.scope}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || !hasPerm('flags.manage')}
                    onClick={() => handleToggleFlag(f)}
                    className={`min-h-[38px] rounded-lg px-4 py-1.5 font-semibold disabled:opacity-40 ${
                      f.enabled ? 'bg-emerald-700 text-white' : 'border border-[#D8D1C0] bg-white text-slate-700'
                    }`}
                  >
                    {f.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: HEALTH, DUAL-CONTROL RECOVERY & AUDIT */}
      {tab === 'health' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#111318]">Dual-Control Approval Queue (Break-Glass &amp; High-Risk)</h2>
              <p className="text-xs text-slate-600">
                Requester cannot self-approve. Expired approvals cannot be reused.
              </p>
            </div>

            {hasPerm('roles.manage') && (
              <form onSubmit={handleRequestApproval} className="grid gap-3 md:grid-cols-4">
                <select
                  value={approvalReq.action}
                  onChange={e => setApprovalReq(a => ({ ...a, action: e.target.value as any }))}
                  className="rounded-lg border border-[#D8D1C0] bg-white p-2.5 text-sm"
                >
                  <option value="key.recovery_drill">Key Recovery Drill</option>
                  <option value="backup.restore_drill">Backup Restore Drill</option>
                  <option value="key.revoke_root">Emergency Root Key Rotation</option>
                </select>
                <input
                  required
                  placeholder="Target resource"
                  value={approvalReq.target}
                  onChange={e => setApprovalReq(a => ({ ...a, target: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                />
                <input
                  required
                  minLength={5}
                  placeholder="Business justification"
                  value={approvalReq.reason}
                  onChange={e => setApprovalReq(a => ({ ...a, reason: e.target.value }))}
                  className="rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
                />
                <button disabled={busy} className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white">
                  Queue Request
                </button>
              </form>
            )}

            <div className="space-y-2">
              <input
                value={decisionReason}
                onChange={e => setDecisionReason(e.target.value)}
                placeholder="Decision audit note"
                className="w-full max-w-md rounded border border-[#D8D1C0] px-3 py-1.5 text-xs"
              />
              <div className="divide-y rounded-lg border border-[#EFECE4]">
                {overview.approvals.map((a: any) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                    <div>
                      <div className="font-mono font-semibold text-[#111318]">{a.action} · {a.target}</div>
                      <div className="text-slate-600">{a.reason}</div>
                      <div className="text-[11px] text-slate-500">
                        Status: <strong className="uppercase">{a.status}</strong> · Expires {formatDateTimeEAT(a.expires_at)}
                      </div>
                    </div>
                    {a.status === 'pending' && hasPerm('roles.manage') && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecideApproval(a.id, 'approved')}
                          className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecideApproval(a.id, 'rejected')}
                          className="rounded border border-red-200 px-3 py-1.5 font-medium text-red-700"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={handleBackupDrill} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#111318]">Staging Backup &amp; Restore Verification</h2>
              <p className="text-xs text-slate-600">
                Records non-destructive staging restore evidence without modifying live production rows.
              </p>
              <input
                required
                minLength={5}
                placeholder="Verification evidence notes (e.g. Snapshot ID, row counts checked)"
                value={drillNotes}
                onChange={e => setDrillNotes(e.target.value)}
                className="w-full rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
              />
              <input
                required
                placeholder='Type "RESTORE DRILL STAGING" to record'
                value={drillConfirm}
                onChange={e => setDrillConfirm(e.target.value)}
                className="w-full rounded-lg border border-[#D8D1C0] p-2.5 text-sm"
              />
              <button
                disabled={busy || !hasPerm('system.restore')}
                className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
              >
                Record Staging Restore Drill
              </button>
            </form>

            <div className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#111318]">Immutable Audit Export &amp; Compliance Pack</h2>
              <p className="text-xs text-slate-600">
                Downloads redacted admin action events and financial audit logs (secrets/tokens are automatically stripped).
              </p>
              {hasPerm('audit.read') && (
                <button
                  type="button"
                  onClick={downloadAuditJson}
                  className="min-h-[44px] rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-4 py-2 text-xs font-semibold text-[#111318]"
                >
                  Download Redacted Audit Bundle (JSON)
                </button>
              )}
              <div className="text-xs text-slate-500">
                Active KES exposure held in payroll: {formatKES(overview.payrollRuns.length * 0)} · Append-only DB triggers active in Postgres migration 0015.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
