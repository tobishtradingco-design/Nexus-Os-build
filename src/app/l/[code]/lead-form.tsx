"use client";
import { useState } from 'react';

const messages: Record<string, string> = {
  invalid_phone: 'Enter a valid Kenyan mobile number, for example 0712 345 678.',
  already_claimed: 'This number has already claimed a sample for this promotion.',
  rate_limited: 'Too many attempts. Please wait a while and try again.',
  send_failed: 'We could not send the code. Check the number has WhatsApp and try again.',
  invalid: 'That code is not correct.',
  expired: 'That code has expired. Go back and request a new one.',
  consent_required: 'Please tick the consent box to continue.',
};

export default function LeadForm({ code, campaign, client, agency }: { code: string; campaign: string; client: string; agency: string }) {
  const [step, setStep] = useState<'phone' | 'otp' | 'done'>('phone');
  const [phone, setPhone] = useState(''); const [name, setName] = useState(''); const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState(''); const [leadId, setLeadId] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  async function post(url: string, body: unknown) {
    setBusy(true); setErr('');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok) setErr(messages[j.error] ?? 'Something went wrong. Please try again.');
    return res.ok ? j : null;
  }

  return (
    <main className="mx-auto max-w-sm p-5">
      <h1 className="text-xl font-bold">{campaign}</h1>
      <p className="text-sm text-slate-600">Verify your number to claim your free sample.</p>
      {step === 'phone' && (
        <form className="mt-4 space-y-3" onSubmit={async e => { e.preventDefault(); const j = await post('/api/leads/start', { code, phone, name: name || undefined, consent }); if (j) { setLeadId(j.leadId); setStep('otp'); } }}>
          <input className="w-full rounded border p-3" inputMode="tel" placeholder="Mobile number" value={phone} onChange={e => setPhone(e.target.value)} required />
          <input className="w-full rounded border p-3" placeholder="Name (optional)" value={name} onChange={e => setName(e.target.value)} maxLength={80} />
          <label className="flex gap-2 text-xs text-slate-600"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
            <span>I agree that {agency} and {client} may contact me on this number about {campaign}. I can withdraw consent at any time.</span></label>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button disabled={busy || !consent} className="w-full rounded bg-slate-900 p-3 text-white disabled:opacity-50">Send code on WhatsApp</button>
        </form>
      )}
      {step === 'otp' && (
        <form className="mt-4 space-y-3" onSubmit={async e => { e.preventDefault(); if (await post('/api/leads/verify', { leadId, code: otp })) setStep('done'); }}>
          <p className="text-sm">Enter the 6-digit code we sent to your WhatsApp.</p>
          <input className="w-full rounded border p-3 text-center text-2xl tracking-widest" inputMode="numeric" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} required />
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button disabled={busy || otp.length !== 6} className="w-full rounded bg-slate-900 p-3 text-white disabled:opacity-50">Verify</button>
          <button type="button" className="w-full text-sm underline" onClick={() => { setStep('phone'); setErr(''); setOtp(''); }}>Use a different number</button>
        </form>
      )}
      {step === 'done' && <div className="mt-6 rounded-xl bg-green-50 p-6 text-center"><div className="text-4xl">✓</div><p className="mt-2 font-semibold text-green-800">Verified</p><p className="text-sm text-green-700">Show this screen to the brand ambassador to collect your sample.</p></div>}
    </main>
  );
}

