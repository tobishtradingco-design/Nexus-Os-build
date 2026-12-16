import { createServiceClient } from '@/lib/db.server';

const db = () => createServiceClient();

export async function campaignsOverview(agencyId: string) {
  const { data: campaigns } = await db().from('campaigns').select('id, name, status, start_date, end_date, contract_value, clients(name)')
    .eq('agency_id', agencyId).order('start_date', { ascending: false }).limit(50);
  return campaigns ?? [];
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

  return {
    campaign, roster,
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

export async function todaysShifts(agencyId: string) {
  const EAT = 3 * 3600_000;
  const e = new Date(Date.now() + EAT);
  const start = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate()) - EAT);
  const end = new Date(start.getTime() + 864e5);
  const { data } = await db().from('shifts')
    .select('id, title, campaign_id, location_id, starts_at, headcount_target, campaigns!inner(agency_id, name), shift_assignments(id, status, talent(full_name))')
    .eq('campaigns.agency_id', agencyId).gte('starts_at', start.toISOString()).lt('starts_at', end.toISOString()).order('starts_at');
  return (data ?? []) as any[];
}

export async function payrollRuns(agencyId: string) {
  const { data } = await db().from('payroll_runs').select('id, status, created_at, campaigns(name), payout_lines(net_pay, status)')
    .eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(50);
  return (data ?? []) as any[];
}

export async function runDetail(runId: string, agencyId: string) {
  const supabase = db();
  const { data: run } = await supabase.from('payroll_runs').select('id, status, created_at, disbursed_at, campaigns(name)').eq('id', runId).eq('agency_id', agencyId).maybeSingle();
  if (!run) return null;
  const { data: lines } = await supabase.from('payout_lines')
    .select('id, gross_pay, transport_allowance, penalties, withholding_tax, net_pay, status, talent(full_name, phone), mpesa_transactions(status, daraja_reference, result_desc, attempt)')
    .eq('payroll_run_id', runId).order('status');
  return { run: run as any, lines: (lines ?? []) as any[] };
}

export async function campaignLocations(campaignId: string) {
  const { data } = await db().from('campaign_locations').select('id, name, address').eq('campaign_id', campaignId).order('name');
  return (data ?? []) as Array<{ id: string; name: string; address: string | null }>;
}

export async function dashboardSummary(agencyId: string) {
  const supabase = db();
  const [{ data: campaigns }, { data: clients }, { data: talent }, { data: assets }, { data: payouts }] = await Promise.all([
    supabase.from('campaigns').select('id, name, status, start_date, end_date, contract_value, clients(name)').eq('agency_id', agencyId).order('start_date', { ascending: false }).limit(100),
    supabase.from('clients').select('id, name, industry').eq('agency_id', agencyId).order('name'),
    supabase.from('talent').select('id').eq('agency_id', agencyId).eq('is_active', true),
    supabase.from('assets').select('id, status').eq('agency_id', agencyId),
    supabase.from('payout_lines').select('net_pay, status, payroll_runs!inner(agency_id)').eq('payroll_runs.agency_id', agencyId).in('status', ['pending', 'held', 'approved', 'failed']),
  ]);

  const campList = (campaigns ?? []) as any[];
  const campIds = campList.map(c => c.id);

  const [{ data: shifts }, { data: leads }, { data: locs }] = campIds.length
    ? await Promise.all([
        supabase.from('shifts').select('id, campaign_id, headcount_target, shift_assignments(status)').in('campaign_id', campIds),
        supabase.from('leads').select('campaign_id, otp_verified').in('campaign_id', campIds),
        supabase.from('campaign_locations').select('id, campaign_id').in('campaign_id', campIds),
      ])
    : [{ data: [] as any[] }, { data: [] as any[] }, { data: [] as any[] }];

  const shiftList = (shifts ?? []) as any[];
  const leadList = (leads ?? []) as any[];
  const locList = (locs ?? []) as any[];

  let totalCheckedIn = 0;
  let totalTarget = 0;
  const enriched = campList.map(c => {
    const cShifts = shiftList.filter(s => s.campaign_id === c.id);
    const checkedIn = cShifts.reduce((n, s) => n + (s.shift_assignments ?? []).filter((a: any) => a.status === 'checked_in').length, 0);
    const target = cShifts.reduce((n, s) => n + Number(s.headcount_target ?? 0), 0);
    const verifiedLeads = leadList.filter(l => l.campaign_id === c.id && l.otp_verified).length;
    const locations = locList.filter(l => l.campaign_id === c.id).length;
    if (c.status === 'active') {
      totalCheckedIn += checkedIn;
      totalTarget += target;
    }
    return { ...c, checkedIn, target, verifiedLeads, locations };
  });

  const activeCampaigns = enriched.filter(c => c.status === 'active');
  const activeContractValue = activeCampaigns.reduce((s, c) => s + Number(c.contract_value ?? 0), 0);
  const totalVerifiedLeads = leadList.filter(l => l.otp_verified).length;
  const outstandingPayouts = ((payouts ?? []) as any[]).reduce((s, p) => s + Number(p.net_pay ?? 0), 0);

  return {
    campaigns: enriched,
    clients: (clients ?? []) as Array<{ id: string; name: string; industry: string | null }>,
    kpis: {
      activeCount: activeCampaigns.length,
      totalCount: enriched.length,
      checkedIn: totalCheckedIn,
      target: totalTarget,
      verifiedLeads: totalVerifiedLeads,
      activeContractValue,
      outstandingPayouts,
      activeTalent: (talent ?? []).length,
      assetsAvailable: ((assets ?? []) as any[]).filter(a => a.status === 'available').length,
      assetsTotal: (assets ?? []).length,
    },
  };
}


