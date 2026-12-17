import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { createServiceClient } from '@/lib/db.server';
import { supervisorCanScan } from '@/lib/scan-scope';

const schema = z.discriminatedUnion('kind', [
 z.object({kind:z.literal('incident'),campaignId:z.string().uuid().optional(),assignmentId:z.string().uuid().optional(),category:z.enum(['safety','medical','conduct','equipment','attendance','venue','other']),severity:z.enum(['low','medium','high','critical']).default('medium'),title:z.string().trim().min(3).max(140),description:z.string().trim().min(10).max(5000)}),
 z.object({kind:z.literal('handover'),campaignId:z.string().uuid(),shiftId:z.string().uuid().optional(),recipientId:z.string().uuid().optional(),summary:z.string().trim().min(5).max(3000),outstanding:z.string().max(3000).optional()}),
 z.object({kind:z.literal('announcement'),campaignId:z.string().uuid().optional(),title:z.string().trim().min(3).max(140),body:z.string().trim().min(5).max(3000),priority:z.enum(['normal','important','urgent']).default('normal'),expiresAt:z.string().datetime().optional()}),
 z.object({kind:z.literal('safety'),assignmentId:z.string().uuid(),status:z.enum(['safe','needs_assistance','emergency']),note:z.string().max(1000).optional(),latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional()}),
 z.object({kind:z.literal('brief'),campaignId:z.string().uuid(),title:z.string().trim().min(3).max(160),body:z.string().trim().min(10).max(10000),attachmentUrl:z.string().url().max(2000).optional()})
]);
const dbClient = () => createServiceClient();
async function campaignInAgency(campaignId:string, agencyId:string) { const {data}=await dbClient().from('campaigns').select('id').eq('id',campaignId).eq('agency_id',agencyId).maybeSingle(); return Boolean(data); }
export async function GET() {
 const user=await getSessionUser(); if(!user) return NextResponse.json({error:'Unauthenticated'},{status:401});
 if(!atLeast(user.role,'supervisor')) return NextResponse.json({error:'Forbidden'},{status:403});
 const db=dbClient(); let campaignIds:string[]|null=null, assignmentIds:string[]|null=null;
 if(user.role==='supervisor'){
  const {data:supervised}=await db.from('campaign_supervisors').select('campaign_id').eq('user_id',user.id);
  campaignIds=[...new Set((supervised??[]).map((x:any)=>x.campaign_id))];
  if(campaignIds.length){ const {data:shifts}=await db.from('shifts').select('id').in('campaign_id',campaignIds); const shiftIds=(shifts??[]).map((x:any)=>x.id); if(shiftIds.length){const {data:assignments}=await db.from('shift_assignments').select('id').in('shift_id',shiftIds); assignmentIds=(assignments??[]).map((x:any)=>x.id);} else assignmentIds=[]; } else assignmentIds=[];
 }
 let iq=db.from('field_incidents').select('id,category,severity,title,description,status,created_at,campaign_id').eq('agency_id',user.agencyId).order('created_at',{ascending:false}).limit(100);
 let hq=db.from('shift_handovers').select('id,campaign_id,summary,outstanding,created_at,acknowledged_at').eq('agency_id',user.agencyId).order('created_at',{ascending:false}).limit(100);
 let aq=db.from('team_announcements').select('id,campaign_id,title,body,priority,expires_at,created_at').eq('agency_id',user.agencyId).order('created_at',{ascending:false}).limit(100);
 let sq=db.from('safety_checkins').select('id,assignment_id,status,note,created_at').eq('agency_id',user.agencyId).order('created_at',{ascending:false}).limit(100);
 let bq=db.from('campaign_brief_distributions').select('id,campaign_id,title,body,attachment_url,distributed_at').eq('agency_id',user.agencyId).order('distributed_at',{ascending:false}).limit(100);
 if(user.role==='supervisor'){
  const ids=campaignIds??[], aids=assignmentIds??[];
  const none='00000000-0000-0000-0000-000000000000';
  iq=ids.length?iq.in('campaign_id',ids):iq.eq('campaign_id',none);
  hq=ids.length?hq.in('campaign_id',ids):hq.eq('campaign_id',none);
  aq=ids.length?aq.in('campaign_id',ids):aq.eq('campaign_id',none);
  bq= bq.eq('campaign_id',none);
  sq=aids.length?sq.in('assignment_id',aids):sq.eq('assignment_id',none);
 }
 const [incidents,handovers,announcements,safety,briefs]=await Promise.all([iq,hq,aq,sq,bq]);
 if([incidents,handovers,announcements,safety,briefs].some(x=>x.error)) return NextResponse.json({error:'Operations data unavailable. Apply migration 0015 first.'},{status:503});
 return NextResponse.json({incidents:incidents.data,handovers:handovers.data,announcements:announcements.data,safety:safety.data,briefs:briefs.data});
}
export async function POST(req:NextRequest) {
 const user=await getSessionUser(); if(!user) return NextResponse.json({error:'Unauthenticated'},{status:401});
 if(!atLeast(user.role,'supervisor')) return NextResponse.json({error:'Forbidden'},{status:403});
 const parsed=schema.safeParse(await req.json().catch(()=>null)); if(!parsed.success) return NextResponse.json({error:'Invalid operations request',details:parsed.error.flatten()},{status:400});
 const v=parsed.data, db=dbClient();
 if(user.role==='supervisor' && ((v.kind==='incident' && !v.campaignId) || (v.kind==='announcement' && !v.campaignId))) return NextResponse.json({error:'Select one of your assigned campaigns'},{status:400});
 if('campaignId' in v && v.campaignId){ if(!(await campaignInAgency(v.campaignId,user.agencyId))) return NextResponse.json({error:'Campaign not found'},{status:404}); if(user.role==='supervisor' && !(await supervisorCanScan(v.campaignId,user.id,user.role))) return NextResponse.json({error:'You are not assigned to this campaign'},{status:403}); }
 if(v.kind==='brief' && !atLeast(user.role,'manager')) return NextResponse.json({error:'Manager access required'},{status:403});
 if(v.kind==='handover' && v.shiftId){ const {data:shift}=await db.from('shifts').select('id,campaign_id,campaigns!inner(agency_id)').eq('id',v.shiftId).maybeSingle(); if(!shift || (shift as any).campaigns?.agency_id!==user.agencyId || shift.campaign_id!==v.campaignId) return NextResponse.json({error:'Shift not found for this campaign'},{status:404}); }
 if(v.kind==='handover' && v.recipientId){ const {data:recipient}=await db.from('users').select('id').eq('id',v.recipientId).eq('agency_id',user.agencyId).maybeSingle(); if(!recipient) return NextResponse.json({error:'Recipient not found'},{status:404}); }
 if(v.kind==='safety' || (v.kind==='incident' && v.assignmentId)) {
  const id=v.kind==='safety'?v.assignmentId:v.assignmentId!;
  const {data}=await db.from('shift_assignments').select('id,shifts!inner(campaign_id,campaigns!inner(agency_id))').eq('id',id).maybeSingle();
  if(!data || (data as any).shifts?.campaigns?.agency_id!==user.agencyId) return NextResponse.json({error:'Assignment not found'},{status:404});
  const assignmentCampaign=(data as any).shifts?.campaign_id; if(user.role==='supervisor' && (!assignmentCampaign || !(await supervisorCanScan(assignmentCampaign,user.id,user.role)))) return NextResponse.json({error:'You are not assigned to this campaign'},{status:403});
 }
 let table:string, payload:Record<string,unknown>;
 if(v.kind==='incident'){table='field_incidents';payload={agency_id:user.agencyId,reported_by:user.id,campaign_id:v.campaignId??null,assignment_id:v.assignmentId??null,category:v.category,severity:v.severity,title:v.title,description:v.description};}
 else if(v.kind==='handover'){table='shift_handovers';payload={agency_id:user.agencyId,created_by:user.id,campaign_id:v.campaignId,shift_id:v.shiftId??null,recipient_id:v.recipientId??null,summary:v.summary,outstanding:v.outstanding??null};}
 else if(v.kind==='announcement'){table='team_announcements';payload={agency_id:user.agencyId,created_by:user.id,campaign_id:v.campaignId??null,title:v.title,body:v.body,priority:v.priority,expires_at:v.expiresAt??null};}
 else if(v.kind==='safety'){table='safety_checkins';payload={agency_id:user.agencyId,checked_by:user.id,assignment_id:v.assignmentId,status:v.status,note:v.note??null,latitude:v.latitude??null,longitude:v.longitude??null};}
 else {table='campaign_brief_distributions';payload={agency_id:user.agencyId,created_by:user.id,campaign_id:v.campaignId,title:v.title,body:v.body,attachment_url:v.attachmentUrl??null};}
 const {data,error}=await db.from(table).insert(payload).select('*').single(); if(error) return NextResponse.json({error:'Could not save operation record'},{status:500});
 await db.from('audit_log').insert({agency_id:user.agencyId,actor_id:user.id,action:`operations.${v.kind}.created`,entity_type:table,entity_id:data.id,metadata:{kind:v.kind}});
 return NextResponse.json({record:data},{status:201});
}
