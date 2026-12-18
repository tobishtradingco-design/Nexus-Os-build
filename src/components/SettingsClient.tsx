"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { IntegrationCategory, IntegrationFieldStatus } from '@/lib/runtime-config';
import SupabaseSetupCard from '@/components/SupabaseSetupCard';

interface StaffRow {
  id: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  role: string;
  active: boolean;
  isDemoSeed?: boolean;
}

const CATEGORIES: Array<{ id: IntegrationCategory; title: string; desc: string }> = [
  { id: 'database', title: 'Database & Authentication (Supabase)', desc: 'Postgres, Row-Level Security, Auth & private media buckets' },
  { id: 'whatsapp', title: 'WhatsApp Cloud API (Meta)', desc: 'Shift invites, GPS + selfie check-ins, pulse checks & lead OTPs' },
  { id: 'mpesa', title: 'Safaricom Daraja M-Pesa B2C', desc: 'Automated KES crew disbursements and result callbacks' },
  { id: 'security', title: 'App Security & Scheduled Automation', desc: 'Token signing, public link domain & cron sweep authorization' },
];

export default function SettingsClient({
  initialFields,
  initialUsers,
  initialDemoMode,
  initialMockSecretsCount = 0,
  currentUserId,
  currentUserRole = 'owner',
}: {
  initialFields: IntegrationFieldStatus[];
  initialUsers: StaffRow[];
  initialDemoMode: boolean;
  initialMockSecretsCount?: number;
  currentUserId: string;
  currentUserRole?: string;
}) {
  const [tab, setTab] = useState<'secrets' | 'team'>('secrets');
  const [fields, setFields] = useState<IntegrationFieldStatus[]>(initialFields);
  const [demoMode, setDemoMode] = useState(initialDemoMode);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingCat, setSavingCat] = useState<string | null>(null);
  const [testingCat, setTestingCat] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [supabaseCheck, setSupabaseCheck] = useState<any | null>(null);
  const [checkingSupabase, setCheckingSupabase] = useState(false);
  const [banner, setBanner] = useState('');
  const [origin, setOrigin] = useState('');

  // Team state
  const [users, setUsers] = useState<StaffRow[]>(initialUsers);
  const [mockSecretsCount, setMockSecretsCount] = useState(initialMockSecretsCount);
  const [newUser, setNewUser] = useState({ fullName: '', email: '', phone: '', role: 'manager', password: '' });
  const [userBusy, setUserBusy] = useState(false);
  const [userMsg, setUserMsg] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  async function saveCategory(cat: IntegrationCategory) {
    const keys = fields.filter(f => f.category === cat).map(f => f.key);
    const values: Record<string, string> = {};
    for (const k of keys) {
      if (drafts[k]?.trim()) values[k] = drafts[k].trim();
    }
    if (!Object.keys(values).length) {
      setBanner('Enter at least one value before saving.');
      return;
    }
    setSavingCat(cat);
    setBanner('');
    const res = await fetch('/api/admin/integrations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ values }),
    });
    const d = await res.json().catch(() => ({}));
    setSavingCat(null);
    if (!res.ok) {
      setBanner(d.error ?? 'Failed to save settings.');
      return;
    }
    setFields(d.fields);
    setDemoMode(Boolean(d.demoMode));
    setDrafts(prev => {
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
    setBanner(`Saved ${d.updated?.length ?? 0} key(s) into server runtime.`);
  }

  async function generateKey(key: string) {
    setSavingCat(key);
    const res = await fetch('/api/admin/integrations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ generateKey: key }),
    });
    const d = await res.json().catch(() => ({}));
    setSavingCat(null);
    if (res.ok) {
      setFields(d.fields);
      setBanner(`Generated a new 256-bit secret for ${key} on the server.`);
    }
  }

  async function clearKey(key: string) {
    setSavingCat(key);
    const res = await fetch(`/api/admin/integrations?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
    const d = await res.json().catch(() => ({}));
    setSavingCat(null);
    if (res.ok) {
      setFields(d.fields);
      setDemoMode(Boolean(d.demoMode));
      setBanner(`Cleared runtime override for ${key}.`);
    } else {
      setBanner(d.error ?? 'Could not clear key.');
    }
  }

  async function runTest(cat: IntegrationCategory) {
    setTestingCat(cat);
    const res = await fetch('/api/admin/integrations/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: cat }),
    });
    const d = await res.json().catch(() => ({ ok: false, message: 'Test failed' }));
    setTestingCat(null);
    setTestResults(prev => ({ ...prev, [cat]: { ok: Boolean(d.ok), message: d.message ?? 'Done' } }));
  }

  async function checkSupabaseConnection() {
    setCheckingSupabase(true);
    const res = await fetch('/api/supabase/check', { cache: 'no-store' });
    const d = await res.json().catch(() => ({ ok: false, message: 'Connection check failed' }));
    setCheckingSupabase(false);
    setSupabaseCheck(d);
    setBanner(d.message ?? 'Supabase connection checked.');
  }

  async function reloadTeam() {
    const listRes = await fetch('/api/admin/users');
    if (listRes.ok) {
      const ld = await listRes.json();
      setUsers(ld.users ?? []);
      if (ld.summary && typeof ld.summary.mockCredentialsCount === 'number') {
        setMockSecretsCount(ld.summary.mockCredentialsCount);
      }
    }
  }

  async function createStaff(e: React.FormEvent) {
    e.preventDefault();
    setUserBusy(true);
    setUserMsg('');
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(newUser),
    });
    const d = await res.json().catch(() => ({}));
    setUserBusy(false);
    if (!res.ok) {
      setUserMsg(d.error ?? 'Could not create user.');
      return;
    }
    setNewUser({ fullName: '', email: '', phone: '', role: 'manager', password: '' });
    setUserMsg('Staff login created.');
    await reloadTeam();
  }

  async function updateStaff(id: string, patch: { role?: string; active?: boolean }) {
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setUsers(prev => prev.map(u => (u.id === id ? { ...u, ...patch } : u)));
    } else {
      setUserMsg(d.error ?? 'Update failed.');
    }
  }

  async function deleteStaff(id: string) {
    setUserBusy(true);
    setUserMsg('');
    const res = await fetch(`/api/admin/users?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const d = await res.json().catch(() => ({}));
    setUserBusy(false);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setUserMsg(d.error ?? 'Delete failed.');
      return;
    }
    setUserMsg('Login removed.');
    await reloadTeam();
  }

  async function purgeDemoStaffAndSecrets() {
    setUserBusy(true);
    setUserMsg('');
    const res = await fetch('/api/admin/users', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'purge_demo_logins_and_credentials', includeMockCredentials: true }),
    });
    const d = await res.json().catch(() => ({}));
    setUserBusy(false);
    if (!res.ok) {
      setUserMsg(d.error ?? 'Cleanup failed.');
      return;
    }
    setUserMsg(
      `Removed ${d.deletedDemoCount ?? 0} demo login(s) and ${d.clearedMockSecretsCount ?? 0} mock credential(s).`,
    );
    await reloadTeam();
  }

  const configuredCount = fields.filter(f => f.configured).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#111318]">Settings & Secrets</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Configure server-side integration credentials, inspect webhook endpoints, and manage agency staff roles.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD1] bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('secrets')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === 'secrets' ? 'bg-[#111318] text-white' : 'text-slate-600 hover:text-[#111318]'
            }`}
          >
            Secrets & Integrations
          </button>
          <button
            type="button"
            onClick={() => setTab('team')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === 'team' ? 'bg-[#111318] text-white' : 'text-slate-600 hover:text-[#111318]'
            }`}
          >
            Team & Access ({users.length})
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/setup/supabase"
            className="whitespace-nowrap rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 py-2 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1]"
          >
            4-Key Supabase Setup
          </Link>
          <Link
            href="/secrets-desk"
            className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-3 py-2 text-xs font-semibold text-[#111318] hover:border-[#C59B38]"
          >
            Open Secrets Desk
          </Link>
        </div>
      </div>

      {tab === 'secrets' && (
        <div className="space-y-6">
          <SupabaseSetupCard compact />

          <div className="grid gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">Runtime mode</div>
              <div className="mt-1 text-lg font-semibold text-[#111318]">
                {demoMode ? 'In-Memory Demo' : 'Live Supabase'}
              </div>
              <div className="text-xs text-slate-500">
                {demoMode ? 'Add Supabase credentials below to switch' : 'Connected to Postgres'}
              </div>
            </div>
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">Configured variables</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[#111318]">
                {configuredCount} / {fields.length}
              </div>
              <div className="text-xs text-slate-500">Write-only server storage</div>
            </div>
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">WhatsApp webhook</div>
              <div className="mt-1 truncate font-mono text-xs text-[#111318]">
                {origin ? `${origin}/api/whatsapp/webhook` : '/api/whatsapp/webhook'}
              </div>
              <div className="mt-1 text-xs text-slate-500">Verify with Meta App Secret</div>
            </div>
            <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
              <div className="text-xs text-slate-500">M-Pesa B2C callback</div>
              <div className="mt-1 truncate font-mono text-xs text-[#111318]">
                {origin ? `${origin}/api/mpesa/result` : '/api/mpesa/result'}
              </div>
              <div className="mt-1 text-xs text-slate-500">Protected by callback secret</div>
            </div>
          </div>

          {banner && (
            <div className="rounded-xl border border-[#C59B38] bg-[#FAF6EA] px-4 py-2.5 text-sm text-[#111318]">
              {banner}
            </div>
          )}

          {CATEGORIES.map(cat => {
            const catFields = fields.filter(f => f.category === cat.id);
            const catReady = catFields.filter(f => f.configured).length;
            const testResult = testResults[cat.id];
            return (
              <section key={cat.id} className="rounded-xl border border-[#E5DFD1] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DFD1] px-5 py-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#111318]">{cat.title}</h2>
                    <p className="text-xs text-slate-500">
                      {cat.desc} · <span className="tabular-nums font-medium">{catReady}/{catFields.length} set</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {cat.id === 'database' && (
                      <button
                        type="button"
                        disabled={checkingSupabase}
                        onClick={checkSupabaseConnection}
                        className="whitespace-nowrap rounded-lg border border-[#C59B38] bg-[#FAF6EA] px-3 py-1.5 text-xs font-semibold text-[#111318] hover:bg-[#F3EBD1] disabled:opacity-50"
                      >
                        {checkingSupabase ? 'Checking…' : 'Check Nexus-Os-build Connection'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={testingCat === cat.id}
                      onClick={() => runTest(cat.id)}
                      className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
                    >
                      {testingCat === cat.id ? 'Testing…' : 'Test connection'}
                    </button>
                    <button
                      type="button"
                      disabled={savingCat === cat.id}
                      onClick={() => saveCategory(cat.id)}
                      className="whitespace-nowrap rounded-lg bg-[#111318] px-4 py-1.5 text-xs font-medium text-white transition hover:bg-[#1E222B] disabled:opacity-50"
                    >
                      {savingCat === cat.id ? 'Saving…' : 'Save section'}
                    </button>
                  </div>
                </div>

                {testResult && (
                  <div
                    className={`border-b border-[#E5DFD1] px-5 py-2 text-xs font-medium ${
                      testResult.ok ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900'
                    }`}
                  >
                    {testResult.message}
                  </div>
                )}

                {cat.id === 'database' && supabaseCheck && (
                  <div
                    className={`border-b border-[#E5DFD1] px-5 py-2.5 text-xs ${
                      supabaseCheck.schemaReady
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'bg-[#FAF6EA] text-[#111318]'
                    }`}
                  >
                    <div className="font-semibold">
                      Nexus-Os-build Probe: {supabaseCheck.reachable ? 'Reachable' : 'Unreachable'}
                      {typeof supabaseCheck.latencyMs === 'number' ? ` (${supabaseCheck.latencyMs} ms)` : ''}
                      {' · '}
                      {supabaseCheck.schemaReady
                        ? `Schema Ready (${supabaseCheck.sampleCount ?? 0} campaigns)`
                        : supabaseCheck.needsMigration
                          ? 'Tables not pushed yet (PGRST205)'
                          : 'Check configuration'}
                    </div>
                    <div className="mt-0.5 text-[11px] opacity-85">{supabaseCheck.message}</div>
                  </div>
                )}

                <div className="divide-y divide-[#EFECE4]">
                  {catFields.map(field => (
                    <div key={field.key} className="grid gap-3 px-5 py-3.5 md:grid-cols-12 md:items-center">
                      <div className="md:col-span-5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[#111318]">{field.label}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {field.key} · {field.configured ? (field.source === 'runtime' ? 'Runtime active' : 'Env active') : 'Not configured'}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{field.hint}</p>
                      </div>

                      <div className="md:col-span-5">
                        <input
                          type={field.secret ? 'password' : 'text'}
                          autoComplete="off"
                          value={drafts[field.key] ?? ''}
                          onChange={e => setDrafts(prev => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={
                            field.configured
                              ? field.secret
                                ? `Configured (${field.preview}) — enter to rotate`
                                : field.preview ?? field.placeholder
                              : field.placeholder
                          }
                          className="w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] px-3 py-2 font-mono text-xs text-[#111318] outline-none focus:border-[#C59B38]"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2 md:col-span-2">
                        {field.generatable && (
                          <button
                            type="button"
                            disabled={savingCat === field.key}
                            onClick={() => generateKey(field.key)}
                            className="whitespace-nowrap rounded border border-[#C59B38]/60 bg-[#FAF6EA] px-2.5 py-1.5 text-xs font-medium text-[#111318] hover:border-[#C59B38] disabled:opacity-50"
                          >
                            Generate
                          </button>
                        )}
                        {field.source === 'runtime' && (
                          <button
                            type="button"
                            disabled={savingCat === field.key}
                            onClick={() => clearKey(field.key)}
                            className="whitespace-nowrap rounded border border-[#D8D1C0] px-2.5 py-1.5 text-xs text-slate-600 hover:border-red-400 hover:text-red-700 disabled:opacity-50"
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
        </div>
      )}

      {tab === 'team' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5DFD1] bg-white p-4">
            <div className="text-xs text-slate-600">
              Demo seed logins: <strong className="tabular-nums text-[#111318]">{users.filter(u => u.isDemoSeed).length}</strong> · Mock Secrets Desk credentials:{' '}
              <strong className="tabular-nums text-[#111318]">{mockSecretsCount}</strong>
            </div>
            {(users.some(u => u.isDemoSeed) || mockSecretsCount > 0) && (
              <button
                type="button"
                disabled={userBusy}
                onClick={purgeDemoStaffAndSecrets}
                className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
              >
                Delete Demo Logins &amp; Mock Credentials
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E5DFD1] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#FAF8F3] text-left text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="p-3">Staff member</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Origin</th>
                  <th>Status</th>
                  <th className="pr-3 text-right">Access</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id} className="border-t border-[#EFECE4]">
                    <td className="p-3 font-medium text-[#111318]">{u.full_name}</td>
                    <td className="text-slate-600">{u.email ?? '—'}</td>
                    <td>
                      {u.role === 'owner' ? (
                        <span className="font-medium text-[#9C7324]">owner</span>
                      ) : (
                        <select
                          value={u.role}
                          onChange={e => updateStaff(u.id, { role: e.target.value })}
                          className="rounded border border-[#D8D1C0] bg-white px-2 py-1 text-xs"
                        >
                          <option value="super_admin">super_admin</option>
                          <option value="security_admin">security_admin</option>
                          <option value="finance_admin">finance_admin</option>
                          <option value="admin">admin</option>
                          <option value="manager">manager</option>
                          <option value="auditor">auditor</option>
                          <option value="supervisor">supervisor</option>
                        </select>
                      )}
                    </td>
                    <td className="text-xs text-slate-600">{u.isDemoSeed ? 'Demo seed' : 'Custom login'}</td>
                    <td className={u.active !== false ? 'text-green-700' : 'text-slate-400'}>
                      {u.active !== false ? 'Active' : 'Disabled'}
                    </td>
                    <td className="pr-3 text-right">
                      {u.id === currentUserId ? (
                        <span className="text-xs text-slate-500">Current</span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateStaff(u.id, { active: u.active === false })}
                            className="whitespace-nowrap rounded border border-[#D8D1C0] px-2.5 py-1 text-xs hover:border-[#C59B38]"
                          >
                            {u.active !== false ? 'Disable' : 'Reactivate'}
                          </button>
                          {confirmDeleteId === u.id ? (
                            <>
                              <button
                                type="button"
                                disabled={userBusy}
                                onClick={() => deleteStaff(u.id)}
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
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(u.id)}
                              className="rounded border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={createStaff} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#111318]">Add agency team member</h2>
            <div className="grid gap-3 md:grid-cols-5">
              <input
                required
                placeholder="Full name"
                value={newUser.fullName}
                onChange={e => setNewUser(p => ({ ...p, fullName: e.target.value }))}
                className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
              />
              <input
                required
                type="email"
                placeholder="Work email"
                value={newUser.email}
                onChange={e => setNewUser(p => ({ ...p, email: e.target.value }))}
                className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
              />
              <input
                placeholder="Phone (2547...)"
                value={newUser.phone}
                onChange={e => setNewUser(p => ({ ...p, phone: e.target.value }))}
                className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
              />
              <select
                value={newUser.role}
                onChange={e => setNewUser(p => ({ ...p, role: e.target.value }))}
                className="rounded-lg border border-[#D8D1C0] bg-white p-2 text-sm"
              >
                {currentUserRole === 'owner' && <option value="owner">Owner (Root Admin)</option>}
                <option value="super_admin">Super Admin</option>
                <option value="security_admin">Security Admin</option>
                <option value="finance_admin">Finance Admin</option>
                <option value="admin">Admin (Payroll & Finance)</option>
                <option value="manager">Manager (Campaigns & Talent)</option>
                <option value="auditor">Auditor (Read-Only)</option>
                <option value="supervisor">Supervisor (Field & Gate)</option>
              </select>
              <input
                required
                type="password"
                minLength={12}
                placeholder="Password (12+ chars)"
                value={newUser.password}
                onChange={e => setNewUser(p => ({ ...p, password: e.target.value }))}
                className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                disabled={userBusy}
                className="whitespace-nowrap rounded-lg bg-[#111318] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E222B] disabled:opacity-50"
              >
                {userBusy ? 'Creating…' : 'Create staff account'}
              </button>
              {userMsg && <span className="text-sm text-slate-600">{userMsg}</span>}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
