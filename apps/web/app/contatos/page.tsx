'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Users, Phone, X, Loader2, MessageCircle, ShieldCheck, CalendarDays, Megaphone, Award } from 'lucide-react';
import { Badge, Card, EmptyState, Metric } from '@/components/ui';
import { createClient } from '@/lib/supabase/client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { notifyToast } from '@/lib/toast';
import { currentOrganizationId } from '@/lib/current-organization';
import { contactDisplayName, findPhoneDuplicates, formatPhoneBR, isNamelessContact } from '@/lib/contact-duplicates';
import { renderTemplatePreview, type SyncedWhatsAppTemplate } from '@/lib/whatsapp-templates';

type Contact = {id:string;full_name:string;phone_e164:string|null;email:string|null;notes:string|null;tags:string[];opt_in:boolean;marketing_opt_in:boolean;marketing_opt_out_at:string|null;marketing_opt_out_source:string|null;marketing_opt_out_reason:string|null;whatsapp_consent_source:string|null;whatsapp_consent_at:string|null;whatsapp_consent_note:string|null;created_at:string;owner_id:string|null;loyalty_points:number};
type Campaign = {id:string;name:string;message:string;tag:string;status:string;template_name:string|null;template_category:string|null;total_recipients:number;sent_count:number;failed_count:number;skipped_count:number;delivered_count:number;read_count:number;replied_count:number;created_at:string};
export default function ContactsPage(){
 const supabase=createClient() as any;
 const [orgId,setOrgId]=useState(''); const [rows,setRows]=useState<Contact[]>([]);
 const [privateMode,setPrivateMode]=useState(false); const [claiming,setClaiming]=useState('');
 const [consentContact,setConsentContact]=useState<Contact|null>(null); const [consentGranted,setConsentGranted]=useState(false); const [consentSource,setConsentSource]=useState('attendance'); const [consentNote,setConsentNote]=useState(''); const [marketingGranted,setMarketingGranted]=useState(false); const [marketingNote,setMarketingNote]=useState(''); const [consentSaving,setConsentSaving]=useState(false);
 const [search,setSearch]=useState(''); const [tagFilter,setTagFilter]=useState(''); const [modal,setModal]=useState(false); const [saving,setSaving]=useState(false); const [error,setError]=useState('');
 const [name,setName]=useState(''); const [phone,setPhone]=useState(''); const [email,setEmail]=useState('');
 const [campaigns,setCampaigns]=useState<Campaign[]>([]); const [campaignDetail,setCampaignDetail]=useState<Record<string,any>|null>(null); const [campaignRecipients,setCampaignRecipients]=useState<Array<Record<string,any>>>([]); const [detailLoading,setDetailLoading]=useState(false); const [detailError,setDetailError]=useState(''); const [campaignModal,setCampaignModal]=useState(false); const [campaignName,setCampaignName]=useState(''); const [campaignTag,setCampaignTag]=useState('all'); const [templates,setTemplates]=useState<Array<Record<string,any>>>([]); const [templateId,setTemplateId]=useState(''); const [variableMappings,setVariableMappings]=useState<Record<string,string>>({}); const [variableValues,setVariableValues]=useState<Record<string,string>>({}); const [headerMediaUrl,setHeaderMediaUrl]=useState(''); const [scheduledAt,setScheduledAt]=useState(''); const [testNumber,setTestNumber]=useState(''); const [testSending,setTestSending]=useState(false); const [campaignSaving,setCampaignSaving]=useState(false); const [campaignError,setCampaignError]=useState(''); const [campaignNotice,setCampaignNotice]=useState('');
 async function load(){const {data:u}=await supabase.auth.getUser();if(!u.user)return;const currentId=await currentOrganizationId(supabase);if(!currentId)return;const org={id:currentId};setOrgId(org.id);const {data:settings}=await supabase.from('sales_portfolio_settings').select('private_mode_enabled').eq('organization_id',org.id).maybeSingle();setPrivateMode(Boolean(settings?.private_mode_enabled));const {data,error:e}=await supabase.from('contacts').select('id,full_name,phone_e164,email,notes,tags,opt_in,marketing_opt_in,marketing_opt_out_at,marketing_opt_out_source,marketing_opt_out_reason,whatsapp_consent_source,whatsapp_consent_at,whatsapp_consent_note,created_at,owner_id,loyalty_points').eq('organization_id',org.id).order('created_at',{ascending:false});if(e)throw e;setRows(data??[]);const {data:campaignRows}=await supabase.from('campaigns').select('id,name,message,tag,status,template_name,template_category,total_recipients,sent_count,failed_count,skipped_count,delivered_count,read_count,replied_count,created_at').eq('organization_id',org.id).order('created_at',{ascending:false});setCampaigns(campaignRows??[]);}
 const selectedTemplate=templates.find(item=>item.id===templateId) as (Record<string,any>&{variables?:string[];header_type?:string;body_text?:string;name:string;language:string;category:string;status:string})|undefined;
 const eligiblePreviewContact=rows.find(contact=>contact.opt_in&&contact.marketing_opt_in&&!contact.marketing_opt_out_at&&contact.phone_e164);
 const previewValues=useMemo(()=>{const output:Record<string,string>={};for(const variable of selectedTemplate?.variables??[]){const field=variableMappings[variable]??(['nome_cliente','nome','first_name'].includes(variable)?'first_name':'fixed');const first=eligiblePreviewContact?.full_name?.trim().split(/\s+/)[0]??'Ana';const contact=eligiblePreviewContact;output[variable]=field==='fixed'?variableValues[variable]??'Exemplo':field==='full_name'?contact?.full_name??'Ana Souza':field==='first_name'?first:field==='phone'?contact?.phone_e164??'+55 85 99999-0000':field==='email'?contact?.email??'ana@exemplo.com':field==='notes'?contact?.notes??'Informação de exemplo':field==='tags'?(contact?.tags??['cliente']).join(', '):'Exemplo';}return output;},[selectedTemplate,variableMappings,variableValues,eligiblePreviewContact]);
 async function openCampaignDetails(campaign:Campaign){
  setCampaignDetail(campaign as unknown as Record<string,any>);setCampaignRecipients([]);setDetailError('');setDetailLoading(true);
  try{const response=await fetch('/api/campaigns/'+encodeURIComponent(campaign.id)+'/recipients?organizationId='+encodeURIComponent(orgId),{cache:'no-store'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error??'Não foi possível carregar os destinatários.');setCampaignDetail(result.campaign??campaign);setCampaignRecipients(result.recipients??[]);}
  catch(error){const message=error instanceof Error?error.message:'Não foi possível carregar os destinatários.';setDetailError(message);notifyToast(message,'error');}
  finally{setDetailLoading(false);}
}

  async function openCampaign(){
   setCampaignName('');setCampaignTag(tagFilter||'all');setTemplateId('');setVariableMappings({});setVariableValues({});setHeaderMediaUrl('');setScheduledAt('');setCampaignError('');setCampaignModal(true);
   try{const response=await fetch('/api/whatsapp/templates?organizationId='+encodeURIComponent(orgId),{cache:'no-store'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error??'Não foi possível sincronizar modelos.');setTemplates(result.templates??[]);}
   catch(error){const message=error instanceof Error?error.message:'Não foi possível sincronizar modelos.';setCampaignError(message);notifyToast(message,'error');}
 }
 async function sendCampaignTest(){
   if(!templateId||!testNumber.trim()){notifyToast('Escolha um modelo e informe seu número para teste.','error');return;}
   setTestSending(true);
   try{const response=await fetch('/api/campaigns/test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationId:orgId,templateId,to:testNumber,variableValues:previewValues,headerMediaUrl})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error??'Falha ao enviar o teste.');notifyToast('Mensagem de teste enviada. Confira no WhatsApp.');}
   catch(error){const message=error instanceof Error?error.message:'Falha ao enviar o teste.';setCampaignError(message);notifyToast(message,'error');}finally{setTestSending(false);}
 }
 async function createCampaignSubmit(e:React.FormEvent){
   e.preventDefault();if(!selectedTemplate){setCampaignError('Escolha um modelo aprovado.');return;}
   setCampaignSaving(true);setCampaignError('');setCampaignNotice('');
   try{const response=await fetch('/api/campaigns',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationId:orgId,name:campaignName,templateId,tag:campaignTag,variableMappings,variableValues,headerMediaUrl:headerMediaUrl||null,scheduledAt:scheduledAt?new Date(scheduledAt).toISOString():null,audienceFilters:{tag:campaignTag}})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error??'Não foi possível criar a campanha.');setCampaignModal(false);const success=scheduledAt?'Campanha agendada para '+new Date(scheduledAt).toLocaleString('pt-BR')+'.':`Campanha criada para ${result.totalRecipients} contatos elegíveis. O envio seguirá a fila e o limite do número.`;setCampaignNotice(success);notifyToast(success);await load();}
   catch(error){const message=error instanceof Error?error.message:'Não foi possível criar a campanha.';setCampaignError(message);notifyToast(message,'error');}finally{setCampaignSaving(false);}
 }
 useEffect(()=>{void load().catch(e=>setError(e.message));},[]);
 const allTags=useMemo(()=>[...new Set(rows.flatMap(c=>c.tags??[]))].sort(),[rows]);
 const filtered=useMemo(()=>rows.filter(c=>[c.full_name,c.phone_e164??'',c.email??''].some(v=>v.toLowerCase().includes(search.toLowerCase()))&&(!tagFilter||(c.tags??[]).includes(tagFilter))),[rows,search,tagFilter]);
 async function createContact(e: React.FormEvent) {
  e.preventDefault();
  if (!name.trim()) { notifyToast('Informe o nome do contato.', 'error'); return; }
  setSaving(true);
  setError('');
  try {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error('Faça login novamente.');
    const { error: insertError } = await supabase.from('contacts').insert({
      organization_id: orgId,
      full_name: name.trim(),
      phone_e164: phone.trim() || null,
      email: email.trim() || null,
      created_by: auth.user.id,
      ...(privateMode ? { owner_id: auth.user.id } : {}),
    });
    if (insertError) throw insertError;
    setName('');
    setPhone('');
    setEmail('');
    setModal(false);
    notifyToast('Contato criado com sucesso.');
    await load();
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : 'Não foi possível criar o contato.';
    setError(message);
    notifyToast(message, 'error');
  } finally {
    setSaving(false);
  }
}
 async function claim(contactId: string) {
  setClaiming(contactId);
  setError('');
  try {
    const response = await fetch('/api/portfolio/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ organizationId: orgId, contactId }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? 'Não foi possível assumir o contato.');
    notifyToast('Contato adicionado à sua carteira.');
    await load();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Não foi possível assumir o contato.';
    setError(message);
    notifyToast(message, 'error');
  } finally {
    setClaiming('');
  }
}
 function openConsent(contact:Contact){setConsentContact(contact);setConsentGranted(contact.opt_in);setConsentSource(contact.whatsapp_consent_source??'attendance');setConsentNote(contact.whatsapp_consent_note??'');setMarketingGranted(Boolean(contact.marketing_opt_in&&!contact.marketing_opt_out_at));setMarketingNote('');setError('');}
 async function saveConsent(e: React.FormEvent) {
  e.preventDefault();
  if (!consentContact) return;
  if (consentGranted && !consentNote.trim()) {
    const message = 'Descreva como a autorização foi obtida.';
    setError(message);
    notifyToast(message, 'error');
    return;
  }
  setConsentSaving(true);
  setError('');
  try {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error('Faça login novamente.');
    const { data, error: updateError } = await supabase.from('contacts').update({
      opt_in: consentGranted,
      whatsapp_consent_source: consentGranted ? consentSource : null,
      whatsapp_consent_note: consentNote.trim() || null,
      whatsapp_consent_at: new Date().toISOString(),
      whatsapp_consent_by: auth.user.id,
    }).eq('id', consentContact.id).eq('organization_id', orgId).select('id').single();
    if (updateError || !data) throw new Error(updateError?.message ?? 'Não foi possível atualizar a autorização.');
    if(marketingGranted!==Boolean(consentContact.marketing_opt_in&&!consentContact.marketing_opt_out_at)){
      if(marketingGranted&&!marketingNote.trim()) throw new Error('Registre como o cliente autorizou receber ofertas e campanhas.');
      const marketingResponse=await fetch('/api/contacts/marketing-consent',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationId:orgId,contactId:consentContact.id,optedIn:marketingGranted,source:marketingGranted?'manual_confirmed':'manual',note:marketingNote.trim()})});
      const marketingResult=await marketingResponse.json().catch(()=>({}));
      if(!marketingResponse.ok) throw new Error(marketingResult.error??'Não foi possível salvar a preferência de marketing.');
    }
    setConsentContact(null);
    notifyToast('Autorização do contato atualizada.');
    await load();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Não foi possível atualizar a autorização.';
    setError(message);
    notifyToast(message, 'error');
  } finally {
    setConsentSaving(false);
  }
}
 const initials=(name:string)=>name.split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase();
 // Mesma pessoa cadastrada duas vezes (mesmo telefone): mostra e oferece mesclar.
 const duplicates=useMemo(()=>findPhoneDuplicates(rows),[rows]);
 const [merging,setMerging]=useState('');
 const [mergeDialog,setMergeDialog]=useState<Contact[]|null>(null); const [keepId,setKeepId]=useState(''); const [mergeError,setMergeError]=useState(''); const [mergeNotice,setMergeNotice]=useState('');
 // Sugestão de quem fica: o que tem nome de verdade; empate, o cadastro mais antigo.
 function openMerge(group:Contact[]){const suggested=[...group].sort((a,b)=>Number(isNamelessContact(a.full_name))-Number(isNamelessContact(b.full_name))||a.created_at.localeCompare(b.created_at))[0]!;setMergeDialog(group);setKeepId(suggested.id);setMergeError('');setMergeNotice('');}
 async function confirmMerge(){const group=mergeDialog;const keep=group?.find(c=>c.id===keepId);if(!group||!keep)return;const others=group.filter(c=>c.id!==keep.id);setMerging(keep.id);setMergeError('');try{for(const other of others){const response=await fetch('/api/contacts/merge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationId:orgId,keepId:keep.id,mergeId:other.id})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error??'Não foi possível mesclar.');}setMergeDialog(null);setMergeNotice(`Pronto: ${group.length} cadastros viraram um só, "${shown(keep)}".`);await load();}catch(err){setMergeError(err instanceof Error?err.message:'Não foi possível mesclar.');}finally{setMerging('');}}
 const shown=(c:Contact)=>contactDisplayName(c.full_name,c.phone_e164,'Contato');
 const chat=(id:string)=>`/inbox?organization=${encodeURIComponent(orgId)}&contact=${id}`;
 return <WorkspaceShell title="Contatos" description="Base de relacionamento e histórico dos seus clientes" actions={<button onClick={()=>setModal(true)} className="td-btn td-btn-teal"><Plus size={15}/><span className="hidden sm:inline">Novo contato</span><span className="sm:hidden">Novo</span></button>}>
 <div className="mb-6 grid grid-cols-2 gap-3 md:gap-4 sm:grid-cols-4"><Metric label="Contatos cadastrados" value={rows.length} icon={Users} hint="Toda a sua base"/><Metric label="Com telefone" value={rows.filter(x=>x.phone_e164).length} icon={Phone} tone="teal" hint="Prontos para o WhatsApp"/><button type="button" onClick={()=>setTagFilter('agendar')} className="text-left"><Metric label="Vindos do Agendar" value={rows.filter(x=>(x.tags??[]).includes('agendar')).length} icon={CalendarDays} tone="magenta" hint="Marcaram pelo link público" className="transition hover:-translate-y-0.5"/></button><Metric label="Com consentimento" value={rows.filter(x=>x.opt_in).length} icon={ShieldCheck} hint="Opt-in registrado" className="col-span-2 sm:col-span-1"/></div>
 {duplicates.length>0&&<Card title="Possíveis duplicados" description={`${duplicates.length} ${duplicates.length===1?'pessoa aparece':'pessoas aparecem'} mais de uma vez com o mesmo telefone`} className="mb-5">
  <ul className="divide-y divide-tendi-line/70">{duplicates.map(group=><li key={group[0]!.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0"><p className="text-sm font-semibold text-tendi-navy">{formatPhoneBR(group[0]!.phone_e164)}</p><p className="truncate text-xs text-slate-500">{group.map(shown).join(' · ')}</p></div><button type="button" disabled={merging!==''} onClick={()=>openMerge(group)} className="td-btn td-btn-secondary td-btn-sm">Mesclar em um contato</button></li>)}</ul>
 </Card>}
 {mergeNotice&&<p role="status" className="mb-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-inset ring-emerald-600/15">{mergeNotice}</p>}
 {mergeDialog&&<div className="fixed inset-0 z-50 grid place-items-center bg-tendi-night/50 p-4 backdrop-blur-[2px]" onClick={e=>{if(e.target===e.currentTarget&&!merging)setMergeDialog(null);}}><div role="dialog" aria-modal="true" aria-labelledby="merge-title" className="w-full max-w-md animate-pop rounded-card bg-white p-6 shadow-pop">
  <div className="mb-4 flex items-start justify-between gap-3"><div><h2 id="merge-title" className="text-lg font-semibold text-tendi-navy">Mesclar contatos</h2><p className="mt-1 text-sm text-slate-500">Mesmo telefone: {formatPhoneBR(mergeDialog[0]!.phone_e164)}. Escolha qual cadastro fica.</p></div><button type="button" aria-label="Fechar" disabled={merging!==''} onClick={()=>setMergeDialog(null)} className="rounded-lg p-1 text-slate-400 hover:bg-tendi-haze"><X size={18}/></button></div>
  <fieldset className="space-y-2"><legend className="sr-only">Contato que fica</legend>{mergeDialog.map(c=><label key={c.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${keepId===c.id?'border-tendi-teal bg-tendi-tealsoft/60':'border-tendi-line hover:bg-tendi-haze'}`}><input type="radio" name="keep" value={c.id} checked={keepId===c.id} onChange={()=>setKeepId(c.id)} className="mt-1 accent-[#004751]"/><span className="min-w-0"><span className="block truncate text-sm font-semibold text-tendi-navy">{shown(c)}</span><span className="block text-xs text-slate-500">{c.phone_e164?formatPhoneBR(c.phone_e164):'Sem telefone'}{c.email?` · ${c.email}`:''} · cadastrado em {new Date(c.created_at).toLocaleDateString('pt-BR')}</span></span></label>)}</fieldset>
  <p className="mt-4 text-xs leading-5 text-slate-500">Conversas, oportunidades, agendamentos e etiquetas dos outros cadastros passam para o escolhido, e os outros são apagados. Se os dois tiverem conversa aberta no mesmo canal, as mensagens ficam juntas numa só conversa. Não dá para desfazer.</p>
  {mergeError&&<p role="alert" className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10">{mergeError}</p>}
  <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={merging!==''} onClick={()=>setMergeDialog(null)} className="td-btn td-btn-secondary">Cancelar</button><button type="button" disabled={merging!==''||!keepId} onClick={()=>void confirmMerge()} className="td-btn td-btn-teal">{merging&&<Loader2 size={15} className="animate-spin"/>}Mesclar</button></div>
 </div></div>}
 <Card title="Todos os contatos" description={`${filtered.length} ${filtered.length===1?'registro':'registros'}`} bodyClassName="" actions={<div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row"><label className="relative block w-full sm:w-64"><span className="sr-only">Buscar contato</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar nome, telefone ou e-mail" className="td-input pl-9"/></label>{allTags.length>0&&<select value={tagFilter} onChange={e=>setTagFilter(e.target.value)} aria-label="Filtrar por etiqueta" className="td-input sm:w-44"><option value="">Todas as etiquetas</option>{allTags.map(tag=><option key={tag} value={tag}>{tag}</option>)}</select>}</div>}>
 {error&&<p role="alert" className="m-4 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10">{error}</p>}
 {/* Celular: cartões em vez da tabela larga. */}
 <ul className="divide-y divide-tendi-line/70 md:hidden">{filtered.map(c=><li key={c.id}><Link href={chat(c.id)} className="flex items-center gap-3 px-4 py-3.5 transition active:bg-tendi-haze"><span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-tendi-mist to-white text-xs font-bold text-tendi-indigo ring-1 ring-inset ring-tendi-line">{initials(shown(c))}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-tendi-navy">{shown(c)}</span><span className="block truncate text-xs text-slate-500">{c.phone_e164?formatPhoneBR(c.phone_e164):c.email??'Sem telefone'}</span>{((c.tags??[]).length>0||c.loyalty_points>0)&&<span className="mt-1.5 flex flex-wrap items-center gap-1">{(c.tags??[]).slice(0,3).map(tag=><span key={tag} className="td-badge td-badge-indigo !text-[10px]">{tag}</span>)}{c.loyalty_points>0&&<span className="td-badge td-badge-magenta !text-[10px]"><Award size={10}/>{c.loyalty_points} pts</span>}</span>}</span><span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tendi-tealsoft text-tendi-teal"><MessageCircle size={16}/></span></Link><div className="px-4 pb-3"><button type="button" onClick={()=>openConsent(c)} className="td-btn td-btn-secondary td-btn-sm"><ShieldCheck size={14}/>{c.opt_in?'WhatsApp autorizado':'Autorizar WhatsApp'}</button></div>{privateMode&&!c.owner_id&&<button type="button" disabled={Boolean(claiming)} onClick={()=>void claim(c.id)} className="td-btn td-btn-secondary td-btn-sm mx-4 mb-3">{claiming===c.id?'Assumindo...':'Assumir cliente'}</button>}</li>)}</ul>
 <div className="hidden overflow-x-auto md:block"><table className="td-table"><thead><tr><th>Nome</th><th>Telefone</th><th>E-mail</th><th>Etiquetas</th><th>Pontos</th><th>Consentimento</th><th><span className="sr-only">Ações</span></th></tr></thead><tbody>{filtered.map(c=><tr key={c.id}><td className="font-semibold text-tendi-navy"><span className="flex items-center gap-3"><span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-tendi-mist to-white text-[11px] font-bold text-tendi-indigo ring-1 ring-inset ring-tendi-line">{initials(shown(c))}</span>{shown(c)}</span></td><td className="tabular-nums text-slate-500">{c.phone_e164?formatPhoneBR(c.phone_e164):'—'}</td><td className="text-slate-500">{c.email??'—'}</td><td><div className="flex max-w-[220px] flex-wrap gap-1">{(c.tags??[]).length?(c.tags??[]).map(tag=><span key={tag} className="td-badge td-badge-indigo !text-[10px]">{tag}</span>):<span className="text-slate-300">—</span>}</div></td><td>{c.loyalty_points>0?<span className="td-badge td-badge-magenta"><Award size={11}/>{c.loyalty_points}</span>:<span className="text-slate-300">—</span>}</td><td>{c.opt_in?<Badge tone="success" dot>Opt-in</Badge>:<Badge tone="neutral">Não registrado</Badge>}</td><td className="text-right"><div className="flex justify-end gap-2">{privateMode&&!c.owner_id&&<button type="button" disabled={Boolean(claiming)} onClick={()=>void claim(c.id)} className="td-btn td-btn-teal td-btn-sm">{claiming===c.id?"Assumindo...":"Assumir"}</button>}<button type="button" onClick={()=>openConsent(c)} className="td-btn td-btn-secondary td-btn-sm"><ShieldCheck size={13}/>Preferências</button><Link href={chat(c.id)} className="td-btn td-btn-secondary td-btn-sm"><MessageCircle size={13}/>Abrir conversa</Link></div></td></tr>)}</tbody></table></div>
 {!filtered.length&&<EmptyState icon={Users} title="Nenhum contato encontrado" description={search?'Ajuste a busca para encontrar o contato.':'Cadastre um contato para começar sua base de relacionamento.'} action={!search&&<button type="button" onClick={()=>setModal(true)} className="td-btn td-btn-secondary"><Plus size={15}/>Novo contato</button>}/>}
 </Card>
 <Card title="Campanhas de marketing" description="Modelos aprovados pela Meta; somente contatos com consentimento de WhatsApp e marketing ativos" bodyClassName="" actions={<button type="button" onClick={()=>void openCampaign()} className="td-btn td-btn-teal td-btn-sm"><Megaphone size={14}/>Nova campanha</button>} className="mt-5">
 {campaignNotice&&<p role="status" className="m-4 rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-800">{campaignNotice}</p>}
 {!campaigns.length?<EmptyState icon={Megaphone} title="Nenhuma campanha ainda" description="Crie a primeira campanha para um segmento, como os contatos vindos do Agendar."/>:
 <ul className="divide-y divide-tendi-line/70">{campaigns.map(c=>{const processed=c.sent_count+c.failed_count+c.skipped_count;const progress=c.total_recipients?Math.round((processed/c.total_recipients)*100):0;return <li key={c.id} className="px-4 py-3.5"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold text-tendi-navy">{c.name}</p><p className="text-[11px] text-slate-400">{c.template_name??'Modelo legado'} · {c.template_category??'—'} · Público: {c.tag} · {new Date(c.created_at).toLocaleDateString('pt-BR')}</p></div><Badge tone={c.status==='completed'?'success':c.status==='cancelled'?'neutral':'teal'} dot>{c.status==='sending'?'Enviando':c.status==='completed'?'Concluída':'Cancelada'}</Badge></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-tendi-haze"><div className="h-full rounded-full bg-tendi-teal transition-all" style={{width:`${progress}%`}}/></div><div className="mt-1 flex flex-wrap items-center justify-between gap-2"><p className="text-[11px] text-slate-400">{c.sent_count} enviadas · {c.delivered_count} entregues · {c.read_count} lidas · {c.replied_count} respostas · {c.failed_count} falhas · {c.skipped_count} ignorados de {c.total_recipients}</p><button type="button" onClick={()=>void openCampaignDetails(c)} className="td-btn td-btn-secondary td-btn-sm">Ver por contato</button></div></li>;})}</ul>}
 </Card>
 {campaignDetail&&<div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-tendi-night/50 p-4 backdrop-blur-[2px]" onClick={e=>{if(e.target===e.currentTarget&&!detailLoading)setCampaignDetail(null);}}>
  <section role="dialog" aria-modal="true" aria-labelledby="campaign-detail-title" className="my-5 w-full max-w-3xl rounded-2xl bg-white p-5 shadow-pop sm:p-6">
    <div className="flex items-start justify-between gap-3"><div><h2 id="campaign-detail-title" className="td-title text-base">{campaignDetail.name}</h2><p className="mt-1 text-xs text-slate-500">{campaignDetail.template_name??"Modelo"} · {campaignDetail.template_category??"—"} · {campaignDetail.total_recipients??0} destinatários</p></div><button type="button" aria-label="Fechar" onClick={()=>setCampaignDetail(null)} className="td-icon-btn"><X size={18}/></button></div>
    {detailError&&<p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{detailError}</p>}
    {detailLoading?<div className="grid h-32 place-items-center"><Loader2 className="animate-spin text-tendi-indigo" size={24}/></div>:<div className="mt-4 max-h-[65vh] overflow-y-auto divide-y divide-tendi-line/70">
      {campaignRecipients.map(recipient=><article key={recipient.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold text-tendi-navy">{recipient.customer_name||"Contato"}</p><p className="text-xs text-slate-500">{formatPhoneBR(recipient.phone)}</p></div><Badge tone={recipient.status==="read"||recipient.status==="replied"?"success":recipient.status==="failed"?"danger":recipient.status==="skipped"?"warning":recipient.status==="delivered"?"teal":"neutral"}>{({pending:"Pendente",sending:"Enviando",sent:"Enviado",delivered:"Entregue",read:"Lido",replied:"Respondeu",failed:"Falhou",skipped:"Ignorado"} as Record<string,string>)[recipient.status]??recipient.status}</Badge></div>
        {(recipient.sent_at||recipient.delivered_at||recipient.read_at||recipient.replied_at)&&<p className="mt-1 text-[11px] text-slate-400">{recipient.sent_at&&"Enviado "+new Date(recipient.sent_at).toLocaleString("pt-BR")}{recipient.delivered_at&&" · Entregue "+new Date(recipient.delivered_at).toLocaleString("pt-BR")}{recipient.read_at&&" · Lido "+new Date(recipient.read_at).toLocaleString("pt-BR")}{recipient.replied_at&&" · Resposta "+new Date(recipient.replied_at).toLocaleString("pt-BR")}</p>}
        {recipient.error&&<p className="mt-1 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{recipient.failure_code&&<b>{recipient.failure_code}: </b>}{recipient.error}</p>}
        {recipient.pricing&&<p className="mt-1 text-[11px] text-slate-400">Cobrança/precificação Meta: {JSON.stringify(recipient.pricing)}</p>}
      </article>)}
      {!campaignRecipients.length&&<p className="py-8 text-center text-sm text-slate-400">Nenhum destinatário encontrado nesta campanha.</p>}
    </div>}
    <div className="mt-4 flex justify-end"><button type="button" onClick={()=>setCampaignDetail(null)} className="td-btn td-btn-secondary">Fechar</button></div>
  </section>
</div>}{consentContact&&<div className="fixed inset-0 z-50 grid place-items-center bg-tendi-night/50 p-4"><form onSubmit={saveConsent} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-pop sm:p-6">
 <div className="mb-4 flex items-start justify-between gap-3"><div><h2 className="td-title text-lg">Preferências de comunicação</h2><p className="mt-1 break-words text-sm text-slate-600">{consentContact.full_name} · {consentContact.phone_e164??'Sem telefone'}</p></div><button type="button" onClick={()=>setConsentContact(null)} aria-label="Fechar" className="td-icon-btn"><X size={18}/></button></div>
 <label className="flex items-start gap-3 rounded-xl border border-tendi-line p-3 text-sm"><input type="checkbox" checked={consentGranted} onChange={e=>setConsentGranted(e.target.checked)} className="mt-1 size-4"/><span><strong>Autorizou lembretes pelo WhatsApp</strong><span className="mt-1 block text-slate-600">Marque somente se houver autorização clara do cliente. Desmarque para revogar.</span></span></label>
 {consentGranted&&<label className="mt-4 block text-sm font-semibold text-tendi-navy">Origem da autorização<select value={consentSource} onChange={e=>setConsentSource(e.target.value)} className="td-input mt-1 w-full"><option value="attendance">Atendimento</option><option value="whatsapp">Conversa no WhatsApp</option><option value="form">Formulário ou agendamento</option><option value="self_test">Meu número de teste</option></select></label>}
 <label className="mt-4 block text-sm font-semibold text-tendi-navy">{consentGranted?'Como o cliente autorizou?':'Observação da revogação (opcional)'}<textarea required={consentGranted} value={consentNote} onChange={e=>setConsentNote(e.target.value)} maxLength={500} rows={3} className="td-input mt-1 w-full" placeholder="Ex.: Cliente confirmou no atendimento em 22/11/2026."/></label>
 {consentContact.whatsapp_consent_at&&<p className="mt-3 text-xs text-slate-500">Última alteração registrada: {new Date(consentContact.whatsapp_consent_at).toLocaleString('pt-BR')}</p>}
 <div className="mt-4 rounded-xl border border-tendi-line bg-tendi-haze/40 p-3">
  <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={marketingGranted} onChange={e=>setMarketingGranted(e.target.checked)} className="mt-1 size-4"/><span><strong>Autorizou ofertas e campanhas</strong><span className="mt-1 block text-slate-600">Consentimento separado dos lembretes e mensagens de serviço. Desmarcar bloqueia novas campanhas.</span></span></label>
  {marketingGranted&&!consentContact.marketing_opt_in&&<label className="mt-3 block text-sm font-semibold text-tendi-navy">Como e quando o cliente autorizou?<textarea required value={marketingNote} onChange={e=>setMarketingNote(e.target.value)} maxLength={500} rows={2} className="td-input mt-1 w-full" placeholder="Ex.: Aceitou receber ofertas no formulário em 06/12/2026."/></label>}
  {consentContact.marketing_opt_out_at&&<p className="mt-2 text-xs text-rose-700">Bloqueio de marketing registrado em {new Date(consentContact.marketing_opt_out_at).toLocaleString("pt-BR")}.</p>}
 </div>
 {error&&<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
 <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" onClick={()=>setConsentContact(null)} className="td-btn td-btn-secondary">Cancelar</button><button disabled={consentSaving} className="td-btn td-btn-teal">{consentSaving?'Salvando...':'Salvar preferências'}</button></div>
 </form></div>}
 {modal&&<div className="fixed inset-0 z-50 grid place-items-center bg-tendi-night/50 p-4 backdrop-blur-[2px]"><form onSubmit={createContact} className="w-full max-w-md animate-pop rounded-card bg-white p-6 shadow-pop"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="td-title text-base">Novo contato</h2><p className="mt-0.5 text-xs text-slate-500">Os dados ficam disponíveis no Inbox e no CRM.</p></div><button type="button" onClick={()=>setModal(false)} aria-label="Fechar" className="td-icon-btn -mr-2 -mt-1"><X size={18}/></button></div><Field label="Nome completo" value={name} set={setName} required/><Field label="Telefone" value={phone} set={setPhone}/><Field label="E-mail" value={email} set={setEmail} type="email"/>{error&&<p role="alert" className="mb-3 text-xs text-rose-600">{error}</p>}<div className="mt-6 flex justify-end gap-2"><button type="button" onClick={()=>setModal(false)} className="td-btn td-btn-secondary">Cancelar</button><button disabled={saving} className="td-btn td-btn-teal">{saving&&<Loader2 className="animate-spin" size={14}/>}Salvar contato</button></div></form></div>}
 {campaignModal&&<div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-tendi-night/50 p-4 backdrop-blur-[2px]"><form onSubmit={createCampaignSubmit} className="my-6 w-full max-w-2xl animate-pop rounded-card bg-white p-6 shadow-pop">
 <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="td-title text-base">Nova campanha por modelo</h2><p className="mt-1 text-xs text-slate-500">Use um modelo aprovado na conta Meta conectada a esta empresa.</p></div><button type="button" onClick={()=>setCampaignModal(false)} aria-label="Fechar" className="td-icon-btn"><X size={18}/></button></div>
 <Field label="Nome da campanha" value={campaignName} set={setCampaignName} required/>
 <label className="mb-4 block"><span className="td-label">Modelo aprovado</span><select required value={templateId} onChange={e=>{setTemplateId(e.target.value);setVariableMappings({});}} className="td-input"><option value="">Selecione um modelo</option>{templates.filter(t=>t.status==="APPROVED").map(t=><option key={t.id} value={t.id}>{t.name} · {t.category} · {t.language}</option>)}</select></label>
 {selectedTemplate&&<div className="mb-4 rounded-xl border border-tendi-line p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-tendi-navy">{selectedTemplate.name}</p><Badge tone="success" dot>Aprovado na Meta</Badge></div>
  <p className="mt-1 text-xs text-slate-500">{selectedTemplate.category} · {selectedTemplate.language} · {selectedTemplate.parameter_format??"NAMED"}</p>
  {["image","video","document"].includes(selectedTemplate.header_type ?? "")&&<label className="mt-3 block"><span className="td-label">URL pública do cabeçalho ({selectedTemplate.header_type})</span><input type="url" value={headerMediaUrl} onChange={e=>setHeaderMediaUrl(e.target.value)} className="td-input" placeholder="https://..."/></label>}
  {(selectedTemplate.variables??[]).length>0&&<div className="mt-3 space-y-2"><p className="text-xs font-semibold text-slate-700">Mapeamento das variáveis</p>{(selectedTemplate.variables ?? []).map((variable:string)=><label key={variable} className="grid items-center gap-2 text-xs sm:grid-cols-[150px_1fr]"><span className="font-mono text-tendi-teal">{`{{${variable}}}`}</span><select value={variableMappings[variable]??(["nome_cliente","nome","first_name"].includes(variable)?"first_name":variable)} onChange={e=>setVariableMappings(current=>({...current,[variable]:e.target.value}))} className="td-input"><option value="first_name">Primeiro nome</option><option value="full_name">Nome completo</option><option value="phone">Telefone</option><option value="email">E-mail</option><option value="notes">Observações</option><option value="tags">Etiquetas</option><option value="fixed">Valor definido na campanha</option></select>{(variableMappings[variable]==="fixed"||(!variableMappings[variable]&&!["nome_cliente","nome","first_name"].includes(variable)))&&<input value={variableValues[variable]??""} onChange={e=>setVariableValues(current=>({...current,[variable]:e.target.value}))} className="td-input" placeholder="Informe o valor desta variável"/>}</label>)}</div>}
  <div className="mt-4 rounded-xl bg-[#F4F7F8] p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Prévia do WhatsApp</p>{selectedTemplate.header_type==="image"&&headerMediaUrl&&<img src={headerMediaUrl} alt="Imagem do cabeçalho" className="mt-2 max-h-44 w-full rounded-lg object-contain"/>}{selectedTemplate.header_text&&<p className="mt-2 text-sm font-semibold text-slate-800">{selectedTemplate.header_text}</p>}<p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{renderTemplatePreview(selectedTemplate as unknown as SyncedWhatsAppTemplate,previewValues)}</p>{selectedTemplate.footer_text&&<p className="mt-2 text-xs text-slate-400">{selectedTemplate.footer_text}</p>}{Array.isArray(selectedTemplate.buttons)&&selectedTemplate.buttons.length>0&&<div className="mt-3 space-y-1">{selectedTemplate.buttons.map((button:Record<string,unknown>,i:number)=><div key={i} className="rounded-lg border border-[#DCE4E7] bg-white px-3 py-2 text-center text-xs font-semibold text-[#007078]">{String(button.text??button.type??"Botão")}</div>)}</div>}<p className="mt-2 text-[10px] text-slate-400">Prévia preenchida com valores de um contato elegível.</p></div>
  <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]"><label><span className="td-label">Seu número para teste (com DDI)</span><input value={testNumber} onChange={e=>setTestNumber(e.target.value)} placeholder="5585999999999" className="td-input"/></label><button type="button" disabled={testSending} onClick={()=>void sendCampaignTest()} className="td-btn td-btn-secondary self-end">{testSending?<Loader2 size={14} className="animate-spin"/>:<MessageCircle size={14}/>}Enviar teste</button></div>
 </div>}
 <label className="mb-4 block"><span className="td-label">Público por etiqueta ou nicho</span><select value={campaignTag} onChange={e=>setCampaignTag(e.target.value)} className="td-input"><option value="all">Todos os contatos elegíveis</option>{allTags.map(tag=><option key={tag} value={tag}>{tag}</option>)}</select><span className="mt-1 block text-[11px] text-slate-400">Somente contatos com aceite de WhatsApp e marketing; opt-outs são excluídos automaticamente.</span></label>
 <label className="mb-4 block"><span className="td-label">Agendar envio (opcional)</span><input type="datetime-local" value={scheduledAt} onChange={e=>setScheduledAt(e.target.value)} min={new Date().toISOString().slice(0,16)} className="td-input"/><span className="mt-1 block text-[11px] text-slate-400">Deixe vazio para iniciar assim que a campanha for criada.</span></label>
 {campaignError&&<p role="alert" className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{campaignError}</p>}
 <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" onClick={()=>setCampaignModal(false)} className="td-btn td-btn-secondary">Cancelar</button><button disabled={campaignSaving||!selectedTemplate} className="td-btn td-btn-teal">{campaignSaving&&<Loader2 className="animate-spin" size={14}/>} {scheduledAt?"Agendar campanha":"Criar campanha"}</button></div>
</form></div>}
 </WorkspaceShell>;
}
function Field({label,value,set,type='text',required=false}:{label:string;value:string;set:(v:string)=>void;type?:string;required?:boolean}){return <label className="mb-4 block"><span className="td-label">{label}</span><input required={required} type={type} value={value} onChange={e=>set(e.target.value)} className="td-input"/></label>}
