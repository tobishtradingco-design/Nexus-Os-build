'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

type Health = { auditChainValid:boolean; jobs: Array<{job_name:string;status:string;started_at:string;finished_at:string|null}>; pendingPayouts: Array<{id:string;status:string;amount:number;created_at:string}>; queuedNotifications: Array<{id:string;channel:string;template:string;status:string;attempts:number}>; webhookFailures: Array<{id:string;provider:string;error:string;created_at:string}> };
type Flag = { id:string;flag_key:string;enabled:boolean;description:string };
type Template = { id:string;name:string;language:string;variables:string[];approval_status:string;provider_template_name:string|null };
type Policy = { id:string;data_type:string;retention_days:number;enabled:boolean };

async function api<T>(url:string, init?:RequestInit):Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'content-type':'application/json', ...(init?.headers ?? {}) } });
  const body = await response.json().catch(()=>({error:'Unexpected response'}));
  if (!response.ok) throw new Error(body.error ?? 'Request failed');
  return body as T;
}

export default function AdminPage() {
  const [health,setHealth] = useState<Health|null>(null);
  const [flags,setFlags] = useState<Flag[]>([]);
  const [templates,setTemplates] = useState<Template[]>([]);
  const [policies,setPolicies] = useState<Policy[]>([]);
  const [counts,setCounts] = useState<Record<string,number|null>>({});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [flagKey,setFlagKey] = useState('');
  const [flagDescription,setFlagDescription] = useState('');
  const [templateName,setTemplateName] = useState('');
  const [templateVars,setTemplateVars] = useState('');
  const [assignmentId,setAssignmentId] = useState('');
  const [overrideStatus,setOverrideStatus] = useState('no_show');
  const [overrideReason,setOverrideReason] = useState('');

  const refresh = useCallback(async()=>{
    setError('');
    try {
      const [h,f,t,r] = await Promise.all([
        api<Health>('/api/admin/health'), api<{flags:Flag[]}>('/api/admin/feature-flags'),
        api<{templates:Template[]}>('/api/admin/whatsapp-templates'), api<{policies:Policy[];dryRunCounts:Record<string,number|null>}>('/api/admin/retention')
      ]);
      setHealth(h); setFlags(f.flags); setTemplates(t.templates); setPolicies(r.policies); setCounts(r.dryRunCounts);
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not load administration data'); }
  },[]);
  useEffect(()=>{ void refresh(); },[refresh]);

  async function saveFlag(e:FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await api('/api/admin/feature-flags',{method:'POST',body:JSON.stringify({flagKey,description:flagDescription,enabled:false})}); setFlagKey('');setFlagDescription('');setNotice('Feature flag saved OFF. Enable it only after its release gate passes.');await refresh(); }
    catch(e){setError(e instanceof Error?e.message:'Could not save flag');} finally{setBusy(false);}
  }
  async function toggleFlag(flag:Flag) {
    setBusy(true);setError('');setNotice('');
    try { await api('/api/admin/feature-flags',{method:'POST',body:JSON.stringify({...flag,enabled:!flag.enabled})});setNotice(`${flag.flag_key} ${!flag.enabled?'enabled':'disabled'}.`);await refresh(); }
    catch(e){setError(e instanceof Error?e.message:'Could not update flag');}finally{setBusy(false);}
  }
  async function submitOverride(e:FormEvent) {
    e.preventDefault();setBusy(true);setError('');setNotice('');
    try { await api('/api/admin/overrides',{method:'POST',body:JSON.stringify({assignmentId,status:overrideStatus,reason:overrideReason})});setAssignmentId('');setOverrideReason('');setNotice('Attendance status override recorded and audited.');await refresh(); }
    catch(e){setError(e instanceof Error?e.message:'Could not apply override');}finally{setBusy(false);}
  }
  async function saveTemplate(e:FormEvent) {
    e.preventDefault();setBusy(true);setError('');setNotice('');
    try { await api('/api/admin/whatsapp-templates',{method:'POST',body:JSON.stringify({name:templateName,language:'en',variables:templateVars.split(',').map(v=>v.trim()).filter(Boolean),approvalStatus:'draft'})});setTemplateName('');setTemplateVars('');setNotice('Template saved as draft. Provider approval is still required before sending.');await refresh(); }
    catch(e){setError(e instanceof Error?e.message:'Could not save template');}finally{setBusy(false);}
  }
  async function savePolicy(type:string,days:number) {
    setBusy(true);setError('');setNotice('');
    try { await api('/api/admin/retention',{method:'POST',body:JSON.stringify({dataType:type,retentionDays:days,enabled:false})});setNotice('Retention setting saved as inactive pending legal review and agency-scoped purge support.');await refresh(); }
    catch(e){setError(e instanceof Error?e.message:'Could not save retention setting');}finally{setBusy(false);}
  }

  const openPayouts=health?.pendingPayouts.length??0, openQueue=health?.queuedNotifications.length??0, failures=health?.webhookFailures.length??0;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.2em] text-amber-700">Nexpulse Dynamics</p><h1 className="text-2xl font-bold text-slate-950">Administration & system health</h1><p className="mt-1 text-sm text-slate-600">Agency-scoped controls, integrations and operational signals.</p></div><button onClick={()=>void refresh()} className="min-h-12 rounded-xl border border-amber-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-amber-50">Refresh status</button></div>
    {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}{notice&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><strong>Audit integrity:</strong> {health ? (health.auditChainValid ? 'Hash chain verified for this agency.' : 'Hash-chain verification failed or is unavailable.') : 'Checking…'}</section>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[['Pending payouts',openPayouts],['Queued notifications',openQueue],['Unresolved webhooks',failures],['Recent jobs',health?.jobs.length??'—']].map(([label,value])=><div key={String(label)} className="rounded-2xl border border-amber-100 bg-white p-4 shadow-sm"><p className="text-sm text-slate-600">{label}</p><p className="mt-2 text-3xl font-bold tabular-nums text-slate-950">{value}</p></div>)}
    </section>
    <section className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">Background jobs</h2><p className="mb-3 text-sm text-slate-600">Most recent scheduled runs. No records means the cron endpoint has not yet written telemetry.</p>{!health?.jobs.length?<p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No job runs recorded yet.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="p-2">Job</th><th>Status</th><th>Started</th></tr></thead><tbody>{health.jobs.map((j,i)=><tr key={`${j.job_name}-${i}`} className="border-b last:border-0"><td className="p-2 font-medium">{j.job_name}</td><td><span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{j.status}</span></td><td>{new Date(j.started_at).toLocaleString()}</td></tr>)}</tbody></table></div>}</section>
    <section className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">Manual attendance override</h2><p className="mb-3 text-sm text-slate-600">Managers can correct an assignment status only with a reason. Every change is recorded in the immutable audit trail.</p><form onSubmit={submitOverride} className="grid gap-2 md:grid-cols-3"><input aria-label="Assignment ID" required value={assignmentId} onChange={e=>setAssignmentId(e.target.value)} placeholder="Shift assignment UUID" className="min-h-12 rounded-lg border px-3"/><select aria-label="New assignment status" value={overrideStatus} onChange={e=>setOverrideStatus(e.target.value)} className="min-h-12 rounded-lg border px-3">{['invited','applied','accepted','standby','confirmed','checked_in','checked_out','no_show','cancelled'].map(v=><option key={v} value={v}>{v}</option>)}</select><input aria-label="Reason for override" required minLength={10} value={overrideReason} onChange={e=>setOverrideReason(e.target.value)} placeholder="Reason (minimum 10 characters)" className="min-h-12 rounded-lg border px-3"/><button disabled={busy} className="min-h-12 rounded-lg bg-slate-950 px-4 font-semibold text-white md:col-span-3 disabled:opacity-50">Apply and audit override</button></form></section>
    <section className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">Feature flags</h2><p className="mb-3 text-sm text-slate-600">New capabilities default OFF. Only enable after their own tests and release gate pass.</p><form onSubmit={saveFlag} className="grid gap-2 sm:grid-cols-2"><input aria-label="Flag key" required value={flagKey} onChange={e=>setFlagKey(e.target.value)} placeholder="e.g. client_portal.v2" className="min-h-12 rounded-lg border px-3"/><input aria-label="Description" value={flagDescription} onChange={e=>setFlagDescription(e.target.value)} placeholder="Description" className="min-h-12 rounded-lg border px-3"/><button disabled={busy} className="min-h-12 rounded-lg bg-slate-950 px-4 font-semibold text-white sm:col-span-2 disabled:opacity-50">Add flag (OFF)</button></form><div className="mt-4 space-y-2">{flags.map(f=><div key={f.id} className="flex items-center justify-between gap-3 rounded-xl border p-3"><div className="min-w-0"><p className="break-all font-semibold">{f.flag_key}</p><p className="text-xs text-slate-500">{f.description}</p></div><button disabled={busy} onClick={()=>void toggleFlag(f)} className="min-h-12 shrink-0 rounded-lg border px-3 text-sm font-semibold">{f.enabled?'Disable':'Enable'}</button></div>)}{!flags.length&&<p className="text-sm text-slate-500">No feature flags configured.</p>}</div></div>
      <div className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">WhatsApp templates</h2><p className="mb-3 text-sm text-slate-600">Manage names and variables. This does not submit templates to Meta or mark them provider-approved.</p><form onSubmit={saveTemplate} className="space-y-2"><input required value={templateName} onChange={e=>setTemplateName(e.target.value)} placeholder="Template name" className="min-h-12 w-full rounded-lg border px-3"/><input value={templateVars} onChange={e=>setTemplateVars(e.target.value)} placeholder="Variables, comma separated" className="min-h-12 w-full rounded-lg border px-3"/><button disabled={busy} className="min-h-12 w-full rounded-lg bg-slate-950 px-4 font-semibold text-white disabled:opacity-50">Save draft template</button></form><div className="mt-4 space-y-2">{templates.map(t=><div key={t.id} className="rounded-xl border p-3"><div className="flex flex-wrap justify-between gap-2"><strong>{t.name}</strong><span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">{t.approval_status}</span></div><p className="mt-1 text-xs text-slate-500">{t.language} · {t.variables.join(', ')||'No variables'}</p></div>)}{!templates.length&&<p className="text-sm text-slate-500">No templates configured.</p>}</div></div>
    </section>
    <section className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">Data retention controls</h2><p className="mb-3 text-sm text-slate-600">Dry-run counts only. Automatic policy-driven deletion is intentionally disabled until retention periods receive legal approval and data is agency-partitioned.</p><div className="grid gap-3 md:grid-cols-3">{(['rate_limits','otp_verifications','whatsapp_inbound_messages'] as const).map(type=>{const p=policies.find(x=>x.data_type===type);return <div key={type} className="rounded-xl border p-3"><p className="font-semibold">{type.replaceAll('_',' ')}</p><p className="my-2 text-2xl font-bold tabular-nums">{counts[type]??'—'}</p><p className="mb-2 text-xs text-slate-500">Current rows · dry-run only</p><label className="block text-xs text-slate-600">Retention days<input type="number" min={1} max={365} defaultValue={p?.retention_days??(type==='rate_limits'?2:type==='otp_verifications'?1:90)} id={`ret-${type}`} className="mt-1 min-h-11 w-full rounded-lg border px-3"/></label><button disabled={busy} onClick={()=>{const el=document.getElementById(`ret-${type}`) as HTMLInputElement|null;void savePolicy(type,Number(el?.value));}} className="mt-2 min-h-11 w-full rounded-lg border px-3 text-sm font-semibold">Save inactive policy</button></div>})}</div></section>
    <section className="grid gap-4 xl:grid-cols-2"><div className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">Pending M-Pesa transactions</h2>{!health?.pendingPayouts.length?<p className="mt-2 text-sm text-slate-500">No pending transactions.</p>:health.pendingPayouts.map(p=><div key={p.id} className="flex justify-between gap-3 border-b py-2 text-sm"><span className="font-mono text-xs">{p.id.slice(0,8)} · {p.status}</span><strong>KSh {Number(p.amount).toLocaleString('en-KE')}</strong></div>)}</div><div className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="text-lg font-bold">Notification queue</h2>{!health?.queuedNotifications.length?<p className="mt-2 text-sm text-slate-500">No pending or failed notifications.</p>:health.queuedNotifications.map(n=><div key={n.id} className="border-b py-2 text-sm"><p className="font-semibold">{n.template}</p><p className="text-xs text-slate-500">{n.channel} · {n.status} · {n.attempts} attempts</p></div>)}</div></section>
  </div>;
}
