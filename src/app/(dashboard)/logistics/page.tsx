import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { fmtDateTime } from '@/lib/time';
import JsonForm from '@/components/JsonForm';

export default async function Logistics() {
  const user = await requireUser(); const db = createServiceClient();
  const [{ data: jobs }, { data: camps }, { data: crew }] = await Promise.all([
    db.from('logistics_jobs').select('id, title, job_type, status, client_name, campaigns!inner(name, agency_id), job_milestones(name, sequence, completed_at, photo_url), talent(full_name)').eq('campaigns.agency_id', user.agencyId).order('scheduled_start', { ascending: false }).limit(50),
    db.from('campaigns').select('id, name').eq('agency_id', user.agencyId).order('start_date', { ascending: false }).limit(50),
    db.from('talent').select('id, full_name').eq('agency_id', user.agencyId).eq('is_active', true).order('full_name').limit(300),
  ]);
  return (
    <div className="space-y-5"><h1 className="text-2xl font-bold">Logistics jobs</h1>
      <p className="text-sm text-slate-600">The crew lead replies DONE on WhatsApp (with a photo for setup and cleaning steps). The client gets a message at each step.</p>
      <JsonForm action="/api/logistics/jobs" submit="Create job" fields={[{ name: 'title', label: 'Job', required: true }, { name: 'campaignId', label: 'Campaign', type: 'select', required: true, options: ((camps ?? []) as any[]).map(c => ({ value: c.id, label: c.name })) }, { name: 'jobType', label: 'Type', type: 'select', required: true, options: [{ value: 'relocation', label: 'Relocation' }, { value: 'setup', label: 'Setup' }, { value: 'cleaning', label: 'Cleaning' }] }, { name: 'crewTalentId', label: 'Crew lead', type: 'select', required: true, options: ((crew ?? []) as any[]).map(c => ({ value: c.id, label: c.full_name })) }, { name: 'clientName', label: 'Client contact' }, { name: 'clientPhone', label: 'Client WhatsApp' }, { name: 'scheduledStart', label: 'Start', type: 'datetime-local' }]} />
      <div className="space-y-3">{((jobs ?? []) as any[]).map(j => { const ms = [...(j.job_milestones ?? [])].sort((a: any, b: any) => a.sequence - b.sequence); return (
        <div key={j.id} className="rounded-xl border bg-white p-4 text-sm"><div className="flex justify-between"><b>{j.title}</b><span className="text-slate-500">{j.campaigns.name} · {j.talent?.full_name ?? 'unassigned'} · {j.status}</span></div>
          <ol className="mt-2 grid gap-1 md:grid-cols-5">{ms.map((m: any) => <li key={m.name} className={`rounded border p-2 ${m.completed_at ? 'border-green-300 bg-green-50' : 'bg-slate-50'}`}>{m.name}<div className="text-xs text-slate-500">{m.completed_at ? fmtDateTime(m.completed_at) : 'pending'}</div></li>)}</ol></div>); })}
        {!jobs?.length && <p className="text-slate-500">No jobs yet.</p>}</div></div>
  );
}

