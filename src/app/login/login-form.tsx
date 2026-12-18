"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/db';
import BrandMark from '@/components/BrandMark';

export default function LoginForm({ next, demoMode = false }: { next: string; demoMode?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    const { error } = await createClient().auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) return setError('Invalid email or password.');
    router.replace(next as any); router.refresh();
  }

  async function enterDemo(role: 'owner' | 'super_admin' | 'security_admin' | 'finance_admin' | 'manager' | 'supervisor') {
    setBusy(true);
    setError('');
    const res = await fetch('/api/demo-auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    setBusy(false);
    if (!res.ok) return setError('Unable to start demo session.');
    const defaultTarget =
      role === 'supervisor' ? '/supervisor' : ['super_admin', 'security_admin'].includes(role) ? '/admin' : '/';
    router.replace(next === '/' ? (defaultTarget as any) : (next as any));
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

          <form onSubmit={submit} className="mt-6 space-y-3">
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

          {demoMode && (
            <div className="mt-6 border-t border-[#E5DFD1] pt-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Instant Workspace Preview
              </p>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => enterDemo('owner')}
                  className="whitespace-nowrap rounded-lg border border-[#C59B38]/60 bg-[#FAF6EA] px-2 py-2 text-xs font-semibold text-[#111318] transition hover:border-[#C59B38] hover:bg-[#F3E9CA] disabled:opacity-50"
                >
                  Owner
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => enterDemo('manager')}
                  className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-2 py-2 text-xs font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
                >
                  Manager
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => enterDemo('supervisor')}
                  className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-2 py-2 text-xs font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
                >
                  Supervisor
                </button>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => enterDemo('super_admin')}
                  className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
                >
                  Super Admin
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => enterDemo('security_admin')}
                  className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
                >
                  Security Admin
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => enterDemo('finance_admin')}
                  className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-2 py-1.5 text-[11px] font-medium text-[#111318] transition hover:border-[#C59B38] disabled:opacity-50"
                >
                  Finance Admin
                </button>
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
        </div>
      </div>
    </main>
  );
}
