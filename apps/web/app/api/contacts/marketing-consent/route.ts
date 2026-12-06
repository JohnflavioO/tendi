import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
export const dynamic='force-dynamic';
const ROLES=['owner','admin','manager'];
export async function POST(request:Request){
  const supabase=(await createClient()) as any; const {data:auth}=await supabase.auth.getUser();
  if(!auth?.user) return NextResponse.json({error:'Faça login para continuar.'},{status:401});
  const body:unknown=await request.json().catch(()=>null); const input=body&&typeof body==='object'&&!Array.isArray(body)?body as Record<string,unknown>:{};
  const organizationId=typeof input.organizationId==='string'?input.organizationId:''; const contactId=typeof input.contactId==='string'?input.contactId:''; const optedIn=input.optedIn===true;
  const source=typeof input.source==='string'?input.source.trim().slice(0,40):(optedIn?'manual_confirmed':'manual');
  const note=typeof input.note==='string'?input.note.trim().slice(0,500):'';
  if(!organizationId||!contactId) return NextResponse.json({error:'Empresa ou contato não informado.'},{status:400});
  if(optedIn&&!note) return NextResponse.json({error:'Registre como e quando o cliente autorizou receber campanhas.'},{status:400});
  const {data:membership}=await supabase.from('organization_memberships').select('role,status').eq('organization_id',organizationId).eq('user_id',auth.user.id).maybeSingle();
  if(!membership||membership.status!=='active'||!ROLES.includes(membership.role)) return NextResponse.json({error:'Sem permissão para alterar a preferência de marketing.'},{status:403});
  const admin=createAdminClient(); if(!admin) return NextResponse.json({error:'Servidor sem credenciais do banco.'},{status:503});
  if(optedIn){const {data:contact,error:contactError}=await admin.from('contacts').select('id,opt_in').eq('id',contactId).eq('organization_id',organizationId).maybeSingle();if(contactError||!contact)return NextResponse.json({error:contactError?.message??'Contato não encontrado.'},{status:404});if(!contact.opt_in)return NextResponse.json({error:'Registre primeiro o consentimento de mensagens pelo WhatsApp.'},{status:409});}
  const patch=optedIn?{marketing_opt_in:true,marketing_opt_in_at:new Date().toISOString(),marketing_opt_in_source:source,marketing_opt_out_at:null,marketing_opt_out_source:null,marketing_opt_out_reason:null}:{marketing_opt_in:false,marketing_opt_out_at:new Date().toISOString(),marketing_opt_out_source:source,marketing_opt_out_reason:note||'Revogado manualmente'};
  const {data,error}=await admin.from('contacts').update(patch).eq('id',contactId).eq('organization_id',organizationId).select('id').single();
  if(error||!data) return NextResponse.json({error:error?.message??'Contato não encontrado nesta empresa.'},{status:400});
  const audit=await admin.from('contact_marketing_events').insert({organization_id:organizationId,contact_id:contactId,event_type:optedIn?'opt_in':'opt_out',source,reason:note||null,actor_id:auth.user.id});
  if(audit.error) return NextResponse.json({error:'Preferência atualizada, mas não foi possível registrar a auditoria: '+audit.error.message},{status:500});
  return NextResponse.json({success:true,optedIn});
}