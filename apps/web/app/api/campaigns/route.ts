import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { externalRoleWithPermission } from '@/lib/external-access';
import { createTemplateCampaign } from '@/lib/template-campaigns-server';
export const dynamic='force-dynamic';
const MANAGER_ROLES=['owner','admin','manager'];
export async function POST(request:Request){
  const supabase=(await createClient()) as any;
  const {data:auth}=await supabase.auth.getUser();
  if(!auth?.user) return NextResponse.json({error:'Faça login para continuar.'},{status:401});
  const body:unknown=await request.json().catch(()=>null);
  const input=body&&typeof body==='object'&&!Array.isArray(body)?body as Record<string,unknown>:{};
  const organizationId=typeof input.organizationId==='string'?input.organizationId:'';
  if(!organizationId) return NextResponse.json({error:'Empresa não informada.'},{status:400});
  const {data:membership}=await supabase.from('organization_memberships').select('role,status').eq('organization_id',organizationId).eq('user_id',auth.user.id).maybeSingle();
  // Acesso externo só com liberação expressa do dono para campanhas (registrada na auditoria).
  const campaignRole=membership?.status==='active'?membership.role:await externalRoleWithPermission(supabase,organizationId,'campaigns');
  if(!campaignRole||!MANAGER_ROLES.includes(campaignRole)) return NextResponse.json({error:'Só o dono, administrador ou supervisor pode criar campanhas.'},{status:403});
  const admin=createAdminClient();
  if(!admin) return NextResponse.json({error:'Servidor sem credenciais do banco.'},{status:503});
  const mappings=input.variableMappings&&typeof input.variableMappings==='object'&&!Array.isArray(input.variableMappings)?input.variableMappings as Record<string,string>:{};
  const variableValues=input.variableValues&&typeof input.variableValues==='object'&&!Array.isArray(input.variableValues)?input.variableValues as Record<string,string>:{};
  const audience=input.audienceFilters&&typeof input.audienceFilters==='object'&&!Array.isArray(input.audienceFilters)?input.audienceFilters as Record<string,unknown>:{};
  const result=await createTemplateCampaign(admin as any,{
    organizationId, name:typeof input.name==='string'?input.name:'',
    templateId:typeof input.templateId==='string'?input.templateId:'',
    tag:typeof input.tag==='string'?input.tag:'all',
    variableMappings:mappings, variableValues, headerMediaUrl:typeof input.headerMediaUrl==='string'?input.headerMediaUrl:null,
    scheduledAt:typeof input.scheduledAt==='string'&&input.scheduledAt?input.scheduledAt:null, audienceFilters:audience, createdBy:auth.user.id,
  });
  if(!result.ok) return NextResponse.json({error:result.error},{status:result.status});
  return NextResponse.json({success:true,campaignId:result.campaignId,totalRecipients:result.totalRecipients});
}