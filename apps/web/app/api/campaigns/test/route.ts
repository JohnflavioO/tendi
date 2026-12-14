import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dapiRequest } from '@/lib/dapi';
import { externalRoleWithPermission } from '@/lib/external-access';
import { buildMetaTemplateComponents, type SyncedWhatsAppTemplate } from '@/lib/whatsapp-templates';
export const dynamic='force-dynamic';
const MANAGER_ROLES=['owner','admin','manager'];
export async function POST(request:Request){
  const supabase=(await createClient()) as any; const {data:auth}=await supabase.auth.getUser();
  if(!auth?.user) return NextResponse.json({error:'Faça login para continuar.'},{status:401});
  const body:unknown=await request.json().catch(()=>null); const input=body&&typeof body==='object'&&!Array.isArray(body)?body as Record<string,unknown>:{};
  const organizationId=typeof input.organizationId==='string'?input.organizationId:''; const templateId=typeof input.templateId==='string'?input.templateId:'';
  const to=typeof input.to==='string'?input.to.replace(/\D/g,''):'';
  if(!organizationId||!templateId||!/^\d{10,15}$/.test(to)) return NextResponse.json({error:'Informe a empresa, o modelo e um número de teste com DDI e DDD.'},{status:400});
  const {data:membership}=await supabase.from('organization_memberships').select('role,status').eq('organization_id',organizationId).eq('user_id',auth.user.id).maybeSingle();
  // Acesso externo só com liberação expressa do dono para campanhas (registrada na auditoria).
  const campaignRole=membership?.status==='active'?membership.role:await externalRoleWithPermission(supabase,organizationId,'campaigns');
  if(!campaignRole||!MANAGER_ROLES.includes(campaignRole)) return NextResponse.json({error:'Sem permissão para enviar teste.'},{status:403});
  const admin=createAdminClient(); if(!admin) return NextResponse.json({error:'Servidor sem credenciais do banco.'},{status:503});
  const [templateResult,connectionResult]=await Promise.all([
    admin.from('whatsapp_message_templates').select('*').eq('id',templateId).eq('organization_id',organizationId).eq('status','APPROVED').is('deleted_at',null).maybeSingle(),
    admin.from('channel_connections').select('provider_account_id,status').eq('organization_id',organizationId).eq('channel','whatsapp').maybeSingle(),
  ]);
  if(templateResult.error||!templateResult.data) return NextResponse.json({error:'Modelo não aprovado ou não sincronizado nesta conta Meta.'},{status:409});
  const connection=connectionResult.data as {provider_account_id:string|null;status:string}|null;
  if(connectionResult.error||connection?.status!=='connected'||!connection.provider_account_id) return NextResponse.json({error:'WhatsApp oficial não está conectado.'},{status:409});
  const templateRow=templateResult.data;
  const template:SyncedWhatsAppTemplate={id:templateRow.meta_template_id,name:templateRow.name,status:templateRow.status,category:templateRow.category,language:templateRow.language,components:Array.isArray(templateRow.components)?templateRow.components:[],parameter_format:templateRow.parameter_format};
  const values=input.variableValues&&typeof input.variableValues==='object'&&!Array.isArray(input.variableValues)?input.variableValues as Record<string,string>:{};
  try{
    const components=buildMetaTemplateComponents({template,values,headerMediaUrl:typeof input.headerMediaUrl==='string'?input.headerMediaUrl:null});
    const result=await dapiRequest<unknown>('/messages/send/template',{method:'POST',body:JSON.stringify({sessionId:connection.provider_account_id,to,templateName:template.name,language:template.language,components})});
    return NextResponse.json({success:true,result});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Não foi possível enviar o teste.'},{status:502});}
}