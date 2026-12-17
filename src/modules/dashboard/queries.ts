import { createServiceClient } from '@/lib/db.server';

const db = () => createServiceClient();

export async function campaignsOverview(agencyId: string) {
  const { data: campaigns } = await db().from('campaigns').select('id, name, status, start_date, end_date, contract_value, clients(name), shifts(id, starts_at, ends_at, headcount_target, shift_assignments(status))')
    .eq('agency_id', agencyId).order('start_date', { ascending: false }).limit(50);
  const now = Date.now();
  return (campaigns ?? []).map((campaign: any) => {
    const active = (campaign.shifts ?? []).filter((shift: any) => new Date(shift.starts_at).getTime() <= now && new Date(shift.ends_at).getTime() >= now);
    let late = 0, missing = 0, shortStaffed = 0;
    for (const shift of active) {
      const assignments = shift.shift_assignments ?? [];
      const present = assignments.filter((a: any) => ['checked_in', 'checked_out'].includes(a.status)).length;
      late += assignments.filter((a: any) => ['accepted', 'confirmed'].includes(a.status)).length;
      missing += assignments.filter((a: any) => a.status === 'no_show').length;
      if (present < Number(shift.headcount_target ?? 0)) shortStaffed++;
    }
    return { ...campaign, ops: { activeShifts: active.length, late, missing, shortStaffed } };
  });
}

export async function campaignLive(campaignId: string, agencyId: string) {
  const supabase = db();
  const { data: campaign } = await supabase.from('campaigns').select('*, clients(name)').eq('id', campaignId).eq('agency_id', agencyId).maybeSingle();
  if (!campaign) return null;

  const { data: rows } = await supabase.from('shift_assignments')
    .select('id, status, checked_in_at, checked_out_at, payout_status, talent(full_name, phone), shifts!inner(campaign_id, title, pay_rate, headcount_target)')
    .eq('shifts.campaign_id', campaignId);
  const assignments = (rows ?? []) as any[];
  const ids = assignments.map(a => a.id);

  const [pulses, groom, expenses, leads, events] = await Promise.all([
    ids.length ? supabase.from('pulse_checks').select('assignment_id, passed').in('assignment_id', ids) : { data: [] as any[] },
    ids.length ? supabase.from('grooming_reviews').select('assignment_id, approved').in('assignment_id', ids) : { data: [] as any[] },
    supabase.from('expense_requests').select('id, amount, description, status, created_at').eq('campaign_id', campaignId).order('created_at', { ascending: false }),
    supabase.from('leads').select('id, otp_verified').eq('campaign_id', campaignId),
    ids.length ? supabase.from('attendance_events').select('assignment_id, within_geofence, captured_at, event_type').in('assignment_id', ids).order('captured_at', { ascending: false }).limit(500) : { data: [] as any[] },
  ]);

  const lastEvent = new Map<string, any>();
  for (const e of (events.data ?? []) as any[]) if (!lastEvent.has(e.assignment_id)) lastEvent.set(e.assignment_id, e);
  const groomed = new Set(((groom.data ?? []) as any[]).filter(g => g.approved).map(g => g.assignment_id));
  const pulseFails = new Map<string, number>();
  for (const p of (pulses.data ?? []) as any[]) if (p.passed === false) pulseFails.set(p.assignment_id, (pulseFails.get(p.assignment_id) ?? 0) + 1);

  const roster = assignments.map(a => ({
    id: a.id, name: a.talent?.full_name ?? 'Unknown', status: a.status as string, shift: a.shifts?.title as string,
    checkedInAt: a.checked_in_at as string | null, payoutStatus: a.payout_status as string,
    groomed: groomed.has(a.id), pulseFails: pulseFails.get(a.id) ?? 0, lastPing: lastEvent.get(a.id)?.captured_at as string | undefined,
  }));

  const worked = assignments.filter(a => ['checked_in', 'checked_out'].includes(a.status));
  const accruedWages = worked.reduce((s, a) => s + Number(a.shifts?.pay_rate ?? 0), 0);
  const allExp = (expenses.data ?? []) as any[];
  const approved = allExp.filter(e => ['approved', 'paid'].includes(e.status)).reduce((s, e) => s + Number(e.amount), 0);
  const target = assignments.length ? Math.max(...assignments.map(a => a.shifts?.headcount_target ?? 0)) : 0;
  const contract = Number(campaign.contract_value ?? 0);
  const cost = accruedWages + approved;

  const [{ data: sup }, { data: staff }] = await Promise.all([
    supabase.from('campaign_supervisors').select('user_id, users(full_name)').eq('campaign_id', campaignId),
    supabase.from('users').select('id, full_name, role').eq('agency_id', agencyId).in('role', ['supervisor', 'manager']).order('full_name'),
  ]);
  return {
    campaign, roster, supervisors: sup ?? [], supervisorsAvailable: staff ?? [],
    kpis: {
      present: assignments.filter(a => a.status === 'checked_in').length,
      done: assignments.filter(a => a.status === 'checked_out').length,
      noShows: assignments.filter(a => a.status === 'no_show').length,
      target, verifiedLeads: ((leads.data ?? []) as any[]).filter(l => l.otp_verified).length, totalLeads: (leads.data ?? []).length,
    },
    pnl: { contract, accruedWages, approvedExpenses: approved, cost, margin: contract - cost, marginPct: contract ? ((contract - cost) / contract) * 100 : 0 },
    pendingExpenses: allExp.filter(e => e.status === 'submitted'),
  };
}

export async function pendingPayouts(agencyId: string) {
  const { data } = await db().from('payout_lines')
    .select('id, net_pay, gross_pay, withholding_tax, status, talent(full_name), payroll_runs!inner(agency_id, campaign_id, campaigns(name))')
    .eq('payroll_runs.agency_id', agencyId).in('status', ['pending', 'held', 'approved', 'failed']).limit(200);
  return (data ?? []) as any[];
}

export async function todaysShifts(agencyId: string, userId: string, role: string) {
  const EAT = 3 * 3600_000;
  const e = new Date(Date.now() + EAT);
  const start = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate()) - EAT);
  const end = new Date(start.getTime() + 864e5);
  const { data } = await db().from('shifts')
    .select('id, title, campaign_id, location_id, starts_at, headcount_target, campaigns!inner(agency_id, name), shift_assignments(id, status, talent(full_name))')
    .eq('campaigns.agency_id', agencyId).gte('starts_at', start.toISOString()).lt('starts_at', end.toISOString()).order('starts_at');
  const shifts = (data ?? []) as any[];
  if (role !== 'supervisor' || shifts.length === 0) return shifts;
  const campaignIds = [...new Set(shifts.map(s => s.campaign_id as string))];
  const { data: supervisorRows } = await db().from('campaign_supervisors').select('campaign_id, user_id').in('campaign_id', campaignIds);
  const assigned = new Set((supervisorRows ?? []).map((r: any) => r.campaign_id));
  const mine = new Set((supervisorRows ?? []).filter((r: any) => r.user_id === userId).map((r: any) => r.campaign_id));
  return shifts.filter(s => !assigned.has(s.campaign_id) || mine.has(s.campaign_id));
}

export async function payrollRuns(agencyId: string) {
  const { data } = await db().from('payroll_runs').select('id, status, created_at, campaigns(name), payout_lines(net_pay, status)')
    .eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(50);
  return (data ?? []) as any[];
}

export async function runDetail(runId: string, agencyId: string) {
  const supabase = db();
  const { data: run } = await supabase.from('payroll_runs').select('id, status, created_at, disbursed_at, created_by, approved_by, campaigns(name)').eq('id', runId).eq('agency_id', agencyId).maybeSingle();
  if (!run) return null;
  const { data: lines } = await supabase.from('payout_lines')
    .select('id, gross_pay, transport_allowance, penalties, withholding_tax, net_pay, status, talent(full_name, phone), mpesa_transactions(status, daraja_reference, result_desc, attempt)')
    .eq('payroll_run_id', runId).order('status');
  return { run: run as any, lines: (lines ?? []) as any[] };
}

