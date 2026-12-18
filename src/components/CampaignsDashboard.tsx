"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatKES } from '@/lib/utils';

interface CampaignRow {
  id: string;
  name: string;
  status: string;
  start_date: string;
  end_date: string;
  contract_value: number | string;
  clients?: { name?: string } | null;
  checkedIn: number;
  target: number;
  verifiedLeads: number;
  locations: number;
}

interface ClientItem {
  id: string;
  name: string;
  industry: string | null;
}

interface SummaryKpis {
  activeCount: number;
  totalCount: number;
  checkedIn: number;
  target: number;
  verifiedLeads: number;
  activeContractValue: number;
  outstandingPayouts: number;
  activeTalent: number;
  assetsAvailable: number;
  assetsTotal: number;
}

const STATUS_LABEL: Record<string, string> = {
  active: 'text-green-700',
  draft: 'text-amber-700',
  completed: 'text-slate-500',
};

interface ExceptionAlerts {
  shortStaffedShifts: number;
  lateOrNoShow: number;
  pendingExpenses: number;
  heldPayouts: number;
}

interface LocationOption {
  id: string;
  campaign_id: string;
  name: string;
}

export default function CampaignsDashboard({
  initialCampaigns,
  initialClients,
  kpis,
  alerts,
  locations = [],
}: {
  initialCampaigns: CampaignRow[];
  initialClients: ClientItem[];
  kpis: SummaryKpis;
  alerts?: ExceptionAlerts;
  locations?: LocationOption[];
}) {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>(initialCampaigns);
  const [clients, setClients] = useState<ClientItem[]>(initialClients);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'completed'>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<'none' | 'campaign' | 'client'>('none');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const [campForm, setCampForm] = useState({
    clientId: initialClients[0]?.id ?? '',
    name: '',
    startDate: '',
    endDate: '',
    contractValue: '1200000',
    venueName: '',
    venueAddress: 'Nairobi',
  });
  const [clientForm, setClientForm] = useState({ name: '', industry: '' });

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    const nextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    setCampForm(prev => ({
      ...prev,
      startDate: prev.startDate || today,
      endDate: prev.endDate || nextWeek,
    }));
  }, []);

  const filtered = campaigns.filter(c => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (locationFilter !== 'all') {
      const hasLoc = locations.some(l => l.campaign_id === c.id && l.name === locationFilter);
      if (!hasLoc) return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        (c.clients?.name ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  async function createClient(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const res = await fetch('/api/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(clientForm),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg(d.error ?? 'Could not add client');
    setClients(prev => [...prev, d.client]);
    setCampForm(f => ({ ...f, clientId: d.client.id }));
    setClientForm({ name: '', industry: '' });
    setPanel('campaign');
    setMsg(`Client "${d.client.name}" added — ready to launch a campaign.`);
    router.refresh();
  }

  async function createCampaign(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const res = await fetch('/api/campaigns', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clientId: campForm.clientId,
        name: campForm.name,
        startDate: campForm.startDate,
        endDate: campForm.endDate,
        contractValue: Number(campForm.contractValue) || 0,
        venueName: campForm.venueName || undefined,
        venueAddress: campForm.venueAddress || undefined,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg(d.error ?? 'Could not create campaign');
    const created: CampaignRow = {
      ...d.campaign,
      checkedIn: 0,
      target: 0,
      verifiedLeads: 0,
      locations: campForm.venueName.trim() ? 1 : 0,
    };
    setCampaigns(prev => [created, ...prev]);
    setCampForm(f => ({ ...f, name: '', venueName: '' }));
    setPanel('none');
    setMsg(`Campaign "${created.name}" created.`);
    router.refresh();
  }

  async function changeStatus(id: string, status: string) {
    const res = await fetch('/api/campaigns', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      setCampaigns(prev => prev.map(c => (c.id === id ? { ...c, status } : c)));
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#111318]">Campaigns Overview</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Live activation pipeline, field staffing readiness, and client contract value.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPanel(p => (p === 'client' ? 'none' : 'client'))}
            className="whitespace-nowrap rounded-lg border border-[#D8D1C0] bg-white px-3.5 py-2 text-xs font-medium text-[#111318] transition hover:border-[#C59B38]"
          >
            {panel === 'client' ? 'Close' : 'New client'}
          </button>
          <button
            type="button"
            onClick={() => setPanel(p => (p === 'campaign' ? 'none' : 'campaign'))}
            className="whitespace-nowrap rounded-lg bg-[#111318] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#1E222B]"
          >
            {panel === 'campaign' ? 'Close' : 'New campaign'}
          </button>
        </div>
      </div>

      {/* Operational Exception Strip (Manager Command View) */}
      {alerts && (
        <section aria-label="Operational exceptions" className="grid gap-2.5 grid-cols-2 lg:grid-cols-4">
          <div className={`rounded-xl border px-4 py-3 text-xs ${alerts.lateOrNoShow > 0 ? 'border-red-300 bg-red-50 text-red-900' : 'border-[#E5DFD1] bg-white text-slate-700'}`}>
            <div className="uppercase tracking-wide opacity-80">Late / No-Show Alerts</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{alerts.lateOrNoShow}</div>
          </div>
          <div className={`rounded-xl border px-4 py-3 text-xs ${alerts.shortStaffedShifts > 0 ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-[#E5DFD1] bg-white text-slate-700'}`}>
            <div className="uppercase tracking-wide opacity-80">Short-Staffed Shifts</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{alerts.shortStaffedShifts}</div>
          </div>
          <div className={`rounded-xl border px-4 py-3 text-xs ${alerts.pendingExpenses > 0 ? 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]' : 'border-[#E5DFD1] bg-white text-slate-700'}`}>
            <div className="uppercase tracking-wide opacity-80">Pending Expense Approvals</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{alerts.pendingExpenses}</div>
          </div>
          <div className={`rounded-xl border px-4 py-3 text-xs ${alerts.heldPayouts > 0 ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-[#E5DFD1] bg-white text-slate-700'}`}>
            <div className="uppercase tracking-wide opacity-80">Held / Failed Payouts</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{alerts.heldPayouts}</div>
          </div>
        </section>
      )}

      {/* 4-column KPI strip */}
      <section className="grid gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Active campaigns</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111318]">{kpis.activeCount}</div>
          <div className="text-xs text-slate-500 tabular-nums">{kpis.totalCount} total · {clients.length} clients</div>
        </div>
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Crew on site today</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111318]">
            {kpis.checkedIn}/{kpis.target}
          </div>
          <div className="text-xs text-slate-500 tabular-nums">{kpis.activeTalent} active talent in pool</div>
        </div>
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">OTP-verified leads</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111318]">{kpis.verifiedLeads}</div>
          <div className="text-xs text-slate-500 tabular-nums">
            {kpis.assetsAvailable}/{kpis.assetsTotal} gear ready
          </div>
        </div>
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
          <div className="text-xs text-slate-500">Active contract value</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[#111318]">
            {formatKES(kpis.activeContractValue)}
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {formatKES(kpis.outstandingPayouts)} pending payroll
          </div>
        </div>
      </section>

      {msg && (
        <div className="rounded-xl border border-[#C59B38] bg-[#FAF6EA] px-4 py-2.5 text-sm text-[#111318]">
          {msg}
        </div>
      )}

      {panel === 'client' && (
        <form onSubmit={createClient} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#111318]">Add Client Account</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <input
              required
              placeholder="Client name (e.g. Safaricom PLC)"
              value={clientForm.name}
              onChange={e => setClientForm(f => ({ ...f, name: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <input
              placeholder="Industry (e.g. Telecom, FMCG, Banking)"
              value={clientForm.industry}
              onChange={e => setClientForm(f => ({ ...f, industry: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <button
              disabled={busy}
              className="whitespace-nowrap rounded-lg bg-[#111318] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E222B] disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save client'}
            </button>
          </div>
        </form>
      )}

      {panel === 'campaign' && (
        <form onSubmit={createCampaign} className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#111318]">Launch New Campaign</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <select
              required
              value={campForm.clientId}
              onChange={e => setCampForm(f => ({ ...f, clientId: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] bg-white p-2 text-sm"
            >
              {clients.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              required
              placeholder="Campaign title"
              value={campForm.name}
              onChange={e => setCampForm(f => ({ ...f, name: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <input
              required
              type="number"
              min={0}
              placeholder="Contract value (KES)"
              value={campForm.contractValue}
              onChange={e => setCampForm(f => ({ ...f, contractValue: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <input
              required
              type="date"
              value={campForm.startDate}
              onChange={e => setCampForm(f => ({ ...f, startDate: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <input
              required
              type="date"
              value={campForm.endDate}
              onChange={e => setCampForm(f => ({ ...f, endDate: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <input
              placeholder="Primary venue name (optional)"
              value={campForm.venueName}
              onChange={e => setCampForm(f => ({ ...f, venueName: e.target.value }))}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              disabled={busy || !clients.length}
              className="whitespace-nowrap rounded-lg bg-[#111318] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E222B] disabled:opacity-50"
            >
              {busy ? 'Creating…' : 'Create campaign'}
            </button>
            <span className="text-xs text-slate-500">Creates campaign and optional geofenced venue immediately.</span>
          </div>
        </form>
      )}

      {/* Search and filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD1] bg-white p-1">
          {(['all', 'active', 'draft', 'completed'] as const).map(s => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium capitalize transition ${
                statusFilter === s ? 'bg-[#111318] text-white' : 'text-slate-600 hover:text-[#111318]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {locations.length > 0 && (
            <select
              aria-label="Filter by location"
              value={locationFilter}
              onChange={e => setLocationFilter(e.target.value)}
              className="rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 text-xs text-[#111318]"
            >
              <option value="all">All locations</option>
              {Array.from(new Set(locations.map(l => l.name))).map(locName => (
                <option key={locName} value={locName}>{locName}</option>
              ))}
            </select>
          )}
          <input
            type="search"
            placeholder="Search campaigns or clients…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full max-w-xs rounded-lg border border-[#D8D1C0] bg-white px-3 py-1.5 text-sm outline-none focus:border-[#C59B38]"
          />
        </div>
      </div>

      {/* Campaigns table (horizontally scrollable on 360px viewports) */}
      <div className="overflow-x-auto rounded-xl border border-[#E5DFD1] bg-white">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF8F3] text-left text-xs uppercase tracking-wide text-slate-600">
            <tr>
              <th className="p-3">Campaign</th>
              <th>Client</th>
              <th>Dates</th>
              <th>Staffing</th>
              <th>Leads</th>
              <th>Status</th>
              <th className="text-right">Contract</th>
              <th className="pr-3 text-right">Workspace</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(c => (
              <tr key={c.id} className="border-t border-[#EFECE4] hover:bg-[#FCFBF8]">
                <td className="p-3">
                  <Link className="font-semibold text-[#111318] underline decoration-[#C59B38] underline-offset-4" href={`/campaigns/${c.id}` as any}>
                    {c.name}
                  </Link>
                  <div className="text-xs text-slate-500 tabular-nums">{c.locations} venue(s)</div>
                </td>
                <td className="text-slate-700">{c.clients?.name ?? '—'}</td>
                <td className="text-xs text-slate-600 tabular-nums">
                  {c.start_date} → {c.end_date}
                </td>
                <td className="tabular-nums text-slate-700">
                  {c.checkedIn}/{c.target}
                </td>
                <td className="tabular-nums text-slate-700">{c.verifiedLeads}</td>
                <td>
                  <select
                    value={c.status}
                    onChange={e => changeStatus(c.id, e.target.value)}
                    aria-label={`Status for ${c.name}`}
                    className={`rounded border border-transparent bg-transparent py-0.5 text-xs font-medium capitalize hover:border-[#D8D1C0] ${STATUS_LABEL[c.status] ?? 'text-slate-700'}`}
                  >
                    <option value="draft">draft</option>
                    <option value="active">active</option>
                    <option value="completed">completed</option>
                  </select>
                </td>
                <td className="text-right font-medium tabular-nums text-[#111318]">
                  {formatKES(Number(c.contract_value))}
                </td>
                <td className="pr-3 text-right">
                  <span className="inline-flex gap-2.5 text-xs">
                    <Link href={`/campaigns/${c.id}/planning` as any} className="text-slate-600 hover:text-[#111318] hover:underline">Planning</Link>
                    <Link href={`/campaigns/${c.id}/map` as any} className="text-slate-600 hover:text-[#111318] hover:underline">Map</Link>
                    <Link href={`/campaigns/${c.id}/analytics` as any} className="text-slate-600 hover:text-[#111318] hover:underline">Analytics</Link>
                  </span>
                </td>
              </tr>
            ))}
            {!filtered.length && (
              <tr>
                <td className="p-8 text-center text-slate-500" colSpan={8}>
                  No campaigns match your current filter. Click &ldquo;New campaign&rdquo; above to launch one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
