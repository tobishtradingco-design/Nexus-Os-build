"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/db';
import BrandMark from '@/components/BrandMark';

type DemoQuickRole =
  | 'owner'
  | 'manager'
  | 'supervisor'
  | 'admin'
  | 'super_admin'
  | 'security_admin'
  | 'finance_admin'
  | 'auditor';

const ROLE_BUTTONS: Array<{ role: DemoQuickRole; label: string; emailHint: string; primary?: boolean }> = [
  { role: 'owner', label: 'Owner', emailHint: 'amara@nexpulsedynamics.co.ke', primary: true },
  { role: 'manager', label: 'Manager', emailHint: 'brian@nexpulsedynamics.co.ke' },
  { role: 'supervisor', label: 'Supervisor', emailHint: 'faith@nexpulsedynamics.co.ke' },
  { role: 'admin', label: 'Admin', emailHint: 'finance@nexpulsedynamics.co.ke' },
  { role: 'super_admin', label: 'Super Admin', emailHint: 'root@nexpulsedynamics.co.ke' },
  { role: 'security_admin', label: 'Security Admin', emailHint: 'secops@nexpulsedynamics.co.ke' },
  { role: 'finance_admin', label: 'Finance Admin', emailHint: 'treasury@nexpulsedynamics.co.ke' },
  { role: 'auditor', label: 'Auditor', emailHint: 'audit@nexpulsedynamics.co.ke' },
];

export default function LoginForm({
  next,
  demoMode = false,
  activeDemoRoles = ['owner', 'manager', 'supervisor', 'admin', 'super_admin', 'security_admin', 'finance_admin', 'auditor'],
  canClaimOwner = false,
  currentUser = null,
}: {
  next: string;
  demoMode?: boolean;
  activeDemoRoles?: DemoQuickRole[];
  canClaimOwner?: boolean;
  currentUser?: { fullName: string; role: string; landingPath: string } | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'claim'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [claimName, setClaimName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleDemoButtons = ROLE_BUTTONS.filter(b => activeDemoRoles.includes(b.role));

  function resolveDestination(redirectTo?: string) {
    if (next && next !== '/') return next;
    return redirectTo || '/';
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { data, error: signErr } = await createClient(demoMode).auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (signErr) {
      return setError(signErr.message || 'Invalid email or password.');
    }
    const target = resolveDestination(data?.redirectTo);
    router.replace(target as any);
    router.refresh();
  }

  async function submitClaim(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/auth/claim-owner', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: claimName.trim(),
        email: claimEmail.trim(),
        password: claimPassword,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      return setError(d?.error ?? 'Could not create owner login.');
    }
    const target = resolveDestination(d?.redirectTo);
    router.replace(target as any);
    router.refresh();
  }

  async function enterDemo(role: DemoQuickRole) {
    setBusy(true);
    setError('');
    const res = await fetch('/api/demo-auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      return setError(data.error ?? 'Unable to start demo session.');
    }
    const target = resolveDestination(data.redirectTo);
    router.replace(target as any);
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-6">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5DFD1] bg-white shadow-sm">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#111318] via-[#C59B38] to-[#111318]" />
        <div className="p-8">
          <div className="flex justify-center">
            <BrandMark size="lg" />
          </div>
          <p className="mt-4 text-center text-xs uppercase tracking-[0.22em] text-[#8E6A1E]">
            Agency Operating System
          </p>

          {currentUser && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#C59B38]/60 bg-[#FAF6EA] px-3.5 py-2.5 text-xs">
              <div>
                <div className="font-semibold text-[#111318]">{currentUser.fullName}</div>
                <div className="capitalize text-slate-600">Signed in · {currentUser.role.replace('_', ' ')}</div>
              </div>
              <Link
                href={currentUser.landingPath as any}
                className="whitespace-nowrap rounded-lg bg-[#111318] px-3 py-1.5 font-semibold text-white hover:bg-[#1E222B]"
              >
                Open Workspace →
              </Link>
            </div>
          )}

          {canClaimOwner && (
            <div className="mt-5 grid grid-cols-2 rounded-lg border border-[#E5DFD1] bg-[#FAF8F3] p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => { setMode('signin'); setError(''); }}
                className={`rounded-md py-1.5 transition ${
                  mode === 'signin' ? 'bg-[#111318] text-white' : 'text-slate-600 hover:text-[#111318]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => { setMode('claim'); setError(''); }}
                className={`rounded-md py-1.5 transition ${
                  mode === 'claim' ? 'bg-[#111318] text-white' : 'text-slate-600 hover:text-[#111318]'
                }`}
              >
                Create Owner Login
              </button>
            </div>
          )}

          {mode === 'signin' ? (
            <form onSubmit={submit} className="mt-5 space-y-3">
              <input
                className="w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] p-2.5 text-sm text-[#111318] outline-none focus:border-[#C59B38]"
                type="email"
                required
                autoComplete="username"
                placeholder="Work email"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
              <input
                className="w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] p-2.5 text-sm text-[#111318] outline-none focus:border-[#C59B38]"
                type="password"
                required
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button
                disabled={busy}
                className="w-full rounded-lg bg-[#111318] p-3 text-sm font-medium text-white transition hover:bg-[#1E222B] disabled:opacity-50"
              >
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          ) : (
            <form onSubmit={submitClaim} className="mt-5 space-y-3">
              <p className="text-xs text-slate-600">
                Set up your personal Owner login to sign in with your own email and delete demo logins afterward.
              </p>
              <input
                className="w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] p-2.5 text-sm text-[#111318] outline-none focus:border-[#C59B38]"
                type="text"
                required
                minLength={2}
                placeholder="Your full name"
                value={claimName}
                onChange={e => setClaimName(e.target.value)}
              />
              <input
                className="w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] p-2.5 text-sm text-[#111318] outline-none focus:border-[#C59B38]"
                type="email"
                required
                autoComplete="email"
                placeholder="Your work email"
                value={claimEmail}
                onChange={e => setClaimEmail(e.target.value)}
              />
              <input
                className="w-full rounded-lg border border-[#D8D1C0] bg-[#FCFBF8] p-2.5 text-sm text-[#111318] outline-none focus:border-[#C59B38]"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                placeholder="Choose password (min 12 chars)"
                value={claimPassword}
                onChange={e => setClaimPassword(e.target.value)}
              />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button
                disabled={busy}
                className="w-full rounded-lg bg-[#8E6A1E] p-3 text-sm font-semibold text-white transition hover:bg-[#755615] disabled:opacity-50"
              >
                {busy ? 'Creating Owner Login…' : 'Create Owner & Sign In'}
              </button>
            </form>
          )}

          {demoMode && visibleDemoButtons.length > 0 && (
            <div className="mt-6 border-t border-[#E5DFD1] pt-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Instant Workspace Preview
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {visibleDemoButtons.map(b => (
                  <button
                    key={b.role}
                    type="button"
                    title={`Sign in as ${b.label} (${b.emailHint})`}
                    disabled={busy}
                    onClick={() => enterDemo(b.role)}
                    className={
                      b.primary
                        ? 'whitespace-nowrap rounded-lg border border-[#C59B38]/60 bg-[#FAF6EA] px-2 py-2 text-xs font-semibold text-[#111318] transition hover:border-[#C59B38] hover:bg-[#F3E9CA] disabled:opacity-50'
                        : 'whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-2 py-2 text-xs font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50'
                    }
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <Link href="/portal/nexpulse_demo_portal_2026" className="underline decoration-[#C59B38] underline-offset-4 hover:text-[#111318]">
                  Client Live Portal
                </Link>
                <Link href="/lookbook/nexpulse_demo_lookbook_2026" className="underline decoration-[#C59B38] underline-offset-4 hover:text-[#111318]">
                  Talent Lookbook
                </Link>
              </div>
            </div>
          )}

          {demoMode && visibleDemoButtons.length === 0 && (
            <div className="mt-6 border-t border-[#E5DFD1] pt-4 text-center text-xs text-slate-500">
              Demo quick-logins have been removed. Sign in above with your configured workspace credentials.
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
