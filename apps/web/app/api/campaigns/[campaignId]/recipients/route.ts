import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { externalRoleWithPermission } from '@/lib/external-access';
import { createAdminClient } from '@/lib/supabase/admin';
export const dynamic='force-dynamic';
const ROLES=['owner','admin','manager'];
export async function GET(request:Request,{params}:{params:{campaignId:string}}){
  const supabase=(await createClient()) as any; const {data:auth}=await supabase.auth.getUser();
  if(!auth?.user)return NextResponse.json({error:'Faça login para continuar.'},{status:401});
  const organizationId=new URL(request.url).searchParams.get('organizationId')??'';
  if(!organizationId||!params.campaignId)return NextResponse.json({error:'Campanha ou empresa não informada.'},{status:400});
  const {data:membership}=await supabase.from('organization_memberships').select('role,status').eq('organization_id',organizationId).eq('user_id',auth.user.id).maybeSingle();
  // Acesso externo só com liberação expressa do dono para campanhas (registrada na auditoria).
  const campaignRole=membership?.status==='active'?membership.role:await externalRoleWithPermission(supabase,organizationId,'campaigns');
  if(!campaignRole||!ROLES.includes(campaignRole))return NextResponse.json({error:'Sem permissão para consultar destinatários da campanha.'},{status:403});
  const admin=createAdminClient();if(!admin)return NextResponse.json({error:'Servidor sem credenciais do banco.'},{status:503});
  const {data:campaign,error:campaignError}=await admin.from('campaigns').select('id,name,template_name,template_category,status,total_recipients,sent_count,delivered_count,read_count,replied_count,failed_count,skipped_count,created_at').eq('id',params.campaignId).eq('organization_id',organizationId).maybeSingle();
  if(campaignError||!campaign)return NextResponse.json({error:campaignError?.message??'Campanha não encontrada.'},{status:404});
  const {data:recipients,error}=await admin.from('campaign_recipients').select('id,customer_name,phone,status,error,failure_code,sent_at,delivered_at,read_at,replied_at,failed_at,pricing,created_at').eq('campaign_id',campaign.id).eq('organization_id',organizationId).order('created_at',{ascending:true}).limit(5000);
  if(error)return NextResponse.json({error:error.message},{status:500});
  return NextResponse.json({success:true,campaign,recipients:recipients??[]});
}