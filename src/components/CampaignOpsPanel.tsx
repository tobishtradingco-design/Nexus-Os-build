"use client";
import { useEffect, useState } from 'react';

interface BriefRow {
  id: string;
  title: string;
  dress_code: string;
  call_time: string;
  briefing_notes: string;
  distributed_count: number;
  distributed_at: string;
}

interface IncidentRow {
  id: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  title: string;
  notes: string;
  status: 'open' | 'acknowledged' | 'resolved';
  resolution_notes?: string | null;
  created_at: string;
}

export default function CampaignOpsPanel({ campaignId }: { campaignId: string }) {
  const [briefs, setBriefs] = useState<BriefRow[]>([]);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [form, setForm] = useState({
    title: '',
    callTime: '07:45 EAT at Venue Loading Bay',
    dressCode: 'Black closed shoes, Nexpulse gold lanyard, branded shirt',
    briefingNotes: '',
  });

  async function loadAll() {
    setLoading(true);
    const [bRes, iRes] = await Promise.all([
      fetch(`/api/campaigns/${campaignId}/brief`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/incidents?campaignId=${encodeURIComponent(campaignId)}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (bRes?.briefs) setBriefs(bRes.briefs);
    if (iRes?.incidents) setIncidents(iRes.incidents);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  async function dispatchBrief(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await fetch(`/api/campaigns/${campaignId}/brief`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(form),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'err', text: d.error ?? 'Failed to distribute campaign brief.' });
      return;
    }
    setForm(f => ({ ...f, title: '', briefingNotes: '' }));
    setFeedback({
      tone: 'ok',
      text: `Brief published and queued for ${d.distributedCount ?? 0} assigned crew member(s).`,
    });
    await loadAll();
  }

  async function updateIncident(incidentId: string, status: 'acknowledged' | 'resolved') {
    setBusy(true);
    const res = await fetch('/api/incidents', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        incidentId,
        status,
        resolutionNotes: status === 'resolved' ? 'Resolved from campaign operations desk' : 'Acknowledged by campaign manager',
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'err', text: 'Could not update incident status.' });
      return;
    }
    setFeedback({ tone: 'ok', text: `Incident marked ${status}.` });
    await loadAll();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Campaign Brief Distribution */}
      <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#111318]">Campaign Brief Distribution</h2>
          <p className="text-xs text-slate-600">
            Broadcast call time, dress code, and SOP instructions via WhatsApp queue to confirmed crew.
          </p>
        </div>

        {feedback && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
              feedback.tone === 'ok'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-red-300 bg-red-50 text-red-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <form onSubmit={dispatchBrief} className="space-y-2.5 text-sm">
          <input
            required
            placeholder="Brief title (e.g. Day 2 Promo Activation Brief)"
            value={form.title}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            className="w-full rounded-lg border border-[#D8D1C0] px-3 py-2 text-sm"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              required
              placeholder="Call time & reporting point"
              value={form.callTime}
              onChange={e => setForm(f => ({ ...f, callTime: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] px-3 py-2 text-xs"
            />
            <input
              required
              placeholder="Dress code & kit requirements"
              value={form.dressCode}
              onChange={e => setForm(f => ({ ...f, dressCode: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] px-3 py-2 text-xs"
            />
          </div>
          <textarea
            required
            rows={2}
            placeholder="Execution briefing notes & client compliance reminders..."
            value={form.briefingNotes}
            onChange={e => setForm(f => ({ ...f, briefingNotes: e.target.value }))}
            className="w-full rounded-lg border border-[#D8D1C0] px-3 py-2 text-xs"
          />
          <button
            disabled={busy}
            className="min-h-[42px] rounded-lg bg-[#111318] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50"
          >
            {busy ? 'Dispatching…' : 'Send Brief to Assigned Crew'}
          </button>
        </form>

        <div className="divide-y divide-[#EFECE4] border-t border-[#EFECE4] pt-2 text-xs">
          {loading ? (
            <p className="py-2 text-slate-500">Loading briefs…</p>
          ) : briefs.length ? (
            briefs.slice(0, 4).map(b => (
              <div key={b.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[#111318]">{b.title}</strong>
                  <span className="tabular-nums text-[11px] text-[#8E6A1E]">
                    Queued to {b.distributed_count} crew
                  </span>
                </div>
                <div className="text-slate-600">Call time: {b.call_time} · Dress code: {b.dress_code}</div>
                <div className="text-slate-500">{b.briefing_notes}</div>
              </div>
            ))
          ) : (
            <p className="py-2 text-slate-500">No briefs dispatched yet for this campaign.</p>
          )}
        </div>
      </section>

      {/* Campaign Field Incidents */}
      <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#111318]">Field Incidents &amp; Safety Escalations</h2>
          <p className="text-xs text-slate-600">
            Safety, crowd, medical, and kit escalations logged by assigned field supervisors.
          </p>
        </div>

        <div className="divide-y divide-[#EFECE4] text-xs">
          {loading ? (
            <p className="py-2 text-slate-500">Loading field incidents…</p>
          ) : incidents.length ? (
            incidents.map(inc => (
              <div key={inc.id} className="py-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#111318]">{inc.title}</span>
                  <span
                    className={`font-semibold uppercase ${
                      inc.severity === 'critical' || inc.severity === 'high'
                        ? 'text-red-700'
                        : inc.status === 'resolved'
                          ? 'text-emerald-700'
                          : 'text-amber-800'
                    }`}
                  >
                    {inc.severity} · {inc.status}
                  </span>
                </div>
                <div className="text-slate-600">{inc.notes}</div>
                {inc.resolution_notes && (
                  <div className="text-[11px] text-slate-500">Resolution: {inc.resolution_notes}</div>
                )}
                {inc.status !== 'resolved' && (
                  <div className="flex gap-2 pt-1">
                    {inc.status === 'open' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateIncident(inc.id, 'acknowledged')}
                        className="rounded border border-[#D8D1C0] px-2.5 py-1 text-[11px] font-medium hover:border-[#C59B38]"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateIncident(inc.id, 'resolved')}
                      className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      Mark Resolved
                    </button>
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="py-2 text-slate-500">No field incidents reported on this campaign.</p>
          )}
        </div>
      </section>
    </div>
  );
}
