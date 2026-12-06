import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureConversation } from './dapi-webhook';
import { buildMetaTemplateComponents, renderTemplatePreview, templateParts, type SyncedWhatsAppTemplate, type MetaTemplateComponent } from './whatsapp-templates';
type Db = SupabaseClient<any, any, any>;
const MAX_RECIPIENTS_PER_RUN = 20;
const MAX_CAMPAIGNS_PER_RUN = 5;
const SEND_SPACING_MS = 1_200;
const STALE_CLAIM_MS = 3 * 60 * 1000;
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);
type ContactRow = { id:string; full_name:string; phone_e164:string; email:string|null; notes:string|null; tags:string[]; opt_in:boolean; marketing_opt_in:boolean; marketing_opt_out_at:string|null };
function contactValue(contact: ContactRow, field: string) {
  const first = contact.full_name.trim().split(/\s+/)[0] || contact.full_name;
  switch (field) {
    case 'full_name': case 'nome_completo': return contact.full_name;
    case 'first_name': case 'nome': case 'nome_cliente': return first;
    case 'phone': case 'phone_e164': case 'telefone': return contact.phone_e164;
    case 'email': return contact.email ?? '';
    case 'notes': case 'observacoes': return contact.notes ?? '';
    case 'tags': case 'etiquetas': return (contact.tags ?? []).join(', ');
    default: return '';
  }
}
function resolveVariables(template: SyncedWhatsAppTemplate, contact: ContactRow, mappings: Record<string,string>, fixedValues: Record<string,string>) {
  const values: Record<string,string> = {};
  const { variables } = (requireTemplateParts(template));
  for (const name of variables) {
    const field = mappings[name] ?? (['nome_cliente','nome','first_name'].includes(name) ? 'first_name' : 'fixed');
    const value = field === 'fixed' ? (fixedValues[name] ?? '') : contactValue(contact, field);
    if (!value) throw new Error('Não foi possível preencher {{' + name + '}} para ' + contact.full_name + '. Mapeie essa variável para um campo válido.');
    values[name] = value;
  }
  return values;
}
function requireTemplateParts(template: SyncedWhatsAppTemplate) {
  const body = template.components.find(item => String(item.type).toUpperCase() === 'BODY') as Record<string,unknown>|undefined;
  const text = typeof body?.text === 'string' ? body.text : '';
  const header = template.components.find(item => String(item.type).toUpperCase() === 'HEADER') as Record<string,unknown>|undefined;
  const footer = template.components.find(item => String(item.type).toUpperCase() === 'FOOTER') as Record<string,unknown>|undefined;
  const buttons = template.components.find(item => String(item.type).toUpperCase() === 'BUTTONS') as Record<string,unknown>|undefined;
  const texts=[text,typeof header?.text==='string'?header.text:'',typeof footer?.text==='string'?footer.text:'', ...(Array.isArray(buttons?.buttons)?buttons.buttons.map(item=>{const b=item as Record<string,unknown>;return String(b.text??'')+' '+String(b.url??'');}):[])];
  return { variables:[...new Set(texts.flatMap(value=>[...value.matchAll(/{{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*}}/g)].map(match=>match[1]!).filter(Boolean)))] };
}
export type CreateTemplateCampaignInput = { organizationId:string; name:string; templateId:string; tag:string; variableMappings:Record<string,string>; variableValues?:Record<string,string>; headerMediaUrl?:string|null; scheduledAt?:string|null; audienceFilters?:Record<string,unknown>; createdBy:string|null };
export type CreateTemplateCampaignResult = { ok:true; campaignId:string; totalRecipients:number } | { ok:false; status:number; error:string };
export async function createTemplateCampaign(db:Db,input:CreateTemplateCampaignInput):Promise<CreateTemplateCampaignResult> {
  const name=input.name.trim(); const tag=input.tag.trim();
  if(!name) return {ok:false,status:400,error:'Informe o nome da campanha.'};
  if(!input.templateId) return {ok:false,status:400,error:'Escolha um modelo aprovado.'};
  if(input.scheduledAt && Number.isNaN(Date.parse(input.scheduledAt))) return {ok:false,status:400,error:'Data de agendamento inválida.'};
  const {data:templateRow,error:templateError}=await db.from('whatsapp_message_templates').select('*').eq('id',input.templateId).eq('organization_id',input.organizationId).is('deleted_at',null).eq('status','APPROVED').maybeSingle();
  if(templateError) return {ok:false,status:500,error:templateError.message};
  if(!templateRow) return {ok:false,status:409,error:'O modelo não está aprovado na conta Meta desta empresa. Sincronize os modelos e tente novamente.'};
  const template:SyncedWhatsAppTemplate={id:templateRow.meta_template_id,name:templateRow.name,status:templateRow.status,category:templateRow.category,language:templateRow.language,components:Array.isArray(templateRow.components)?templateRow.components:[],parameter_format:templateRow.parameter_format,quality_score:templateRow.quality_score,message_send_ttl_seconds:templateRow.validity_seconds};
  if(template.parameter_format !== 'NAMED' || templateParts(template).positional) return {ok:false,status:422,error:'Este modelo não usa variáveis nomeadas. Recrie-o na Meta com parâmetros nomeados.'};
  if(['image','video','document'].includes(templateParts(template).headerType) && (!input.headerMediaUrl || !/^https:\/\//i.test(input.headerMediaUrl))) return {ok:false,status:422,error:'Informe uma URL HTTPS pública para a mídia do cabeçalho.'};
  if(tag && tag !== 'all' && !/^[a-zA-Z0-9_ -]{1,40}$/.test(tag)) return {ok:false,status:400,error:'Etiqueta inválida.'};
  let query=db.from('contacts').select('id,full_name,phone_e164,email,notes,tags,opt_in,marketing_opt_in,marketing_opt_out_at').eq('organization_id',input.organizationId).eq('opt_in',true).eq('marketing_opt_in',true).is('marketing_opt_out_at',null).not('phone_e164','is',null);
  if(tag && tag !== 'all') query=query.contains('tags',[tag]);
  const {data:contacts,error:contactsError}=await query.order('created_at',{ascending:true}).limit(10000);
  if(contactsError) return {ok:false,status:500,error:'Não foi possível consultar o público: '+contactsError.message};
  const unique=new Map<string,ContactRow>();
  for(const row of (contacts??[]) as ContactRow[]) {const phone=String(row.phone_e164??'').replace(/\D/g,'');if(phone.length>=10&&!unique.has(phone)) unique.set(phone,{...row,phone_e164:phone});}
  const recipients=[...unique.values()];
  if(!recipients.length) return {ok:false,status:422,error:'Nenhum contato do público possui autorização de WhatsApp e consentimento de marketing ativos.'};
  const rows=[] as Array<Record<string,unknown>>;
  try { for(const contact of recipients){ const values=resolveVariables(template,contact,input.variableMappings??{},input.variableValues??{}); rows.push({contact_id:contact.id,customer_name:contact.full_name,phone:contact.phone_e164,variable_values:values,template_category:template.category,status:'pending'}); } }
  catch(error){return {ok:false,status:422,error:errorText(error)};}
  const inserted=await db.from('campaigns').insert({organization_id:input.organizationId,name,message:renderTemplatePreview(template,{}),tag:tag||'all',status:'sending',total_recipients:rows.length,created_by:input.createdBy,template_id:input.templateId,template_name:template.name,template_language:template.language,template_category:template.category,template_components:template.components,variable_mappings:input.variableMappings??{},audience_filters:input.audienceFilters??{},header_media_url:input.headerMediaUrl??null,scheduled_at:input.scheduledAt??null}).select('id').single();
  if(inserted.error||!inserted.data) return {ok:false,status:500,error:'Não foi possível criar a campanha: '+(inserted.error?.message??'sem retorno')};
  const campaignId=(inserted.data as {id:string}).id;
  const batch=rows.map(row=>({...row,campaign_id:campaignId,organization_id:input.organizationId}));
  const saved=await db.from('campaign_recipients').insert(batch);
  if(saved.error){await db.from('campaigns').delete().eq('id',campaignId);return {ok:false,status:500,error:'Não foi possível registrar o público: '+saved.error.message};}
  return {ok:true,campaignId,totalRecipients:rows.length};
}
type PendingRecipient={id:string;campaign_id:string;contact_id:string;customer_name:string;phone:string;variable_values:Record<string,string>};
type SendingCampaign={id:string;organization_id:string;message:string;template_name:string;template_language:string;template_category:string;template_components:MetaTemplateComponent[];header_media_url:string|null};
type SendFn=(path:string,body:Record<string,unknown>)=>Promise<unknown>;
export type TemplateCampaignRunResult={campaigns:number;sent:number;failed:number;skipped:number;completed:number;rateLimited:number};
function messageIdFrom(payload:unknown):string|null{const root=payload&&typeof payload==='object'?payload as Record<string,unknown>:{};const data=root.data&&typeof root.data==='object'?root.data as Record<string,unknown>:{};return typeof root.messageId==='string'?root.messageId:typeof data.messageId==='string'?data.messageId:null;}
export async function runTemplateCampaignBatch(db:Db,deps:{send:SendFn;sleep?:(ms:number)=>Promise<void>;now?:()=>Date}){
  const now=deps.now??(()=>new Date()); const sleep=deps.sleep??((ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms)));
  const result:TemplateCampaignRunResult={campaigns:0,sent:0,failed:0,skipped:0,completed:0,rateLimited:0};
  const due=now().toISOString();
  const campaigns=await db.from('campaigns').select('id,organization_id,message,template_name,template_language,template_category,template_components,header_media_url').eq('status','sending').or('scheduled_at.is.null,scheduled_at.lte.'+due).limit(MAX_CAMPAIGNS_PER_RUN);
  if(campaigns.error) throw new Error('campaigns: '+campaigns.error.message);
  const staleBefore=new Date(now().getTime()-STALE_CLAIM_MS).toISOString(); const claimable='status.eq.pending,and(status.eq.sending,claimed_at.lt.'+staleBefore+')';
  for(const campaign of (campaigns.data??[]) as SendingCampaign[]){
    result.campaigns++;
    const connection=await db.from('channel_connections').select('id,provider_account_id,status').eq('organization_id',campaign.organization_id).eq('channel','whatsapp').maybeSingle();
    if(connection.error||connection.data?.status!=='connected'||!connection.data.provider_account_id) continue;
    const recent=await db.from('campaign_recipients').select('phone').eq('organization_id',campaign.organization_id).eq('template_category','MARKETING').in('status',['sent','delivered','read','replied']).gte('sent_at',new Date(now().getTime()-24*60*60*1000).toISOString()).limit(1000);
    const dailyPhones=new Set<string>(((recent.data??[]) as Array<{phone:string}>).map(row=>row.phone));
    const pending=await db.from('campaign_recipients').select('id,campaign_id,contact_id,customer_name,phone,variable_values').eq('campaign_id',campaign.id).or(claimable).limit(MAX_RECIPIENTS_PER_RUN);
    if(pending.error) continue;
    for(const recipient of (pending.data??[]) as PendingRecipient[]){
      if(campaign.template_category==='MARKETING' && !dailyPhones.has(recipient.phone) && dailyPhones.size>=250){result.rateLimited++;break;}
      const claim=await db.from('campaign_recipients').update({status:'sending',claimed_at:now().toISOString()}).eq('id',recipient.id).or(claimable).select('id');
      if(claim.error||!Array.isArray(claim.data)||claim.data.length===0) continue;
      const {data:contact}=await db.from('contacts').select('opt_in,marketing_opt_in,marketing_opt_out_at,full_name').eq('id',recipient.contact_id).eq('organization_id',campaign.organization_id).maybeSingle();
      if(!contact || !contact.opt_in || !contact.marketing_opt_in || contact.marketing_opt_out_at){await db.from('campaign_recipients').update({status:'skipped',error:'Contato sem consentimento de marketing ativo ou com opt-out.'}).eq('id',recipient.id);const {data:skipCount}=await db.from('campaigns').select('skipped_count').eq('id',campaign.id).maybeSingle();await db.from('campaigns').update({skipped_count:Number(skipCount?.skipped_count??0)+1}).eq('id',campaign.id);result.skipped++;await sleep(SEND_SPACING_MS);continue;}
      try{
        const template:SyncedWhatsAppTemplate={id:'',name:campaign.template_name,status:'APPROVED',category:campaign.template_category,language:campaign.template_language,components:campaign.template_components};
        const components=buildMetaTemplateComponents({template,values:recipient.variable_values??{},headerMediaUrl:campaign.header_media_url});
        const conversation=await ensureConversation(db,campaign.organization_id,recipient.contact_id,now().toISOString());
        const preview=renderTemplatePreview(template,recipient.variable_values??{});
        const inserted=await db.from('messages').insert({organization_id:campaign.organization_id,conversation_id:conversation.id,direction:'outbound',message_type:'template',body:preview,delivery_status:'queued',provider:'d-api',payload:{source:'campaign',kind:'template_campaign',campaign_id:campaign.id,template_name:campaign.template_name,template_language:campaign.template_language,components,category:campaign.template_category}}).select('id').single();
        if(inserted.error||!inserted.data) throw new Error(inserted.error?.message??'Não foi possível registrar a mensagem.');
        const messageRowId=(inserted.data as {id:string}).id;
        const response=await deps.send('/messages/send/template',{sessionId:connection.data.provider_account_id,to:recipient.phone,templateName:campaign.template_name,language:campaign.template_language,components});
        const providerMessageId=messageIdFrom(response);
        await db.from('messages').update({delivery_status:'sent',provider_message_id:providerMessageId,sent_at:now().toISOString()}).eq('id',messageRowId);
        await db.from('conversations').update({last_message_at:now().toISOString()}).eq('id',conversation.id);
        await db.from('campaign_recipients').update({status:'sent',sent_at:now().toISOString(),message_id:messageRowId,error:null,failure_code:null}).eq('id',recipient.id);
        if(campaign.template_category==='MARKETING') dailyPhones.add(recipient.phone);
        const {data:counts}=await db.from('campaigns').select('sent_count').eq('id',campaign.id).maybeSingle();
        await db.from('campaigns').update({sent_count:Number(counts?.sent_count??0)+1}).eq('id',campaign.id);
        result.sent++;
      }catch(error){
        const rawMessage=errorText(error); const code=rawMessage.match(/meta_\d{5,}/)?.[0]??(rawMessage.includes('131047')?'meta_131047':null); const message=code==='meta_131047'?'meta_131047: fora da janela sem modelo aprovado. '+rawMessage:rawMessage;
        await db.from('campaign_recipients').update({status:'failed',error:message,failure_code:code,failed_at:now().toISOString()}).eq('id',recipient.id);
        const {data:counts}=await db.from('campaigns').select('failed_count').eq('id',campaign.id).maybeSingle();
        await db.from('campaigns').update({failed_count:Number(counts?.failed_count??0)+1}).eq('id',campaign.id);
        result.failed++;
      }
      await sleep(SEND_SPACING_MS);
    }
    const remaining=await db.from('campaign_recipients').select('id',{count:'exact',head:true}).eq('campaign_id',campaign.id).eq('status','pending');
    const inProgress=await db.from('campaign_recipients').select('id',{count:'exact',head:true}).eq('campaign_id',campaign.id).eq('status','sending');
    if(!remaining.error&&!inProgress.error&&(remaining.count??0)===0&&(inProgress.count??0)===0){await db.from('campaigns').update({status:'completed',completed_at:now().toISOString()}).eq('id',campaign.id);result.completed++;}
  }
  return result;
}