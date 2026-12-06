'use client';

import { useEffect, useState } from 'react';
import { Clipboard, Copy, FileText, ShieldCheck } from 'lucide-react';
import { AdminShell } from '@/components/admin/admin-shell';
import { WHATSAPP_TEMPLATE_LIBRARY } from '@/lib/whatsapp-template-library';

export default function AdminWhatsAppTemplateLibraryPage(){
  const [authorized,setAuthorized]=useState(false);
  const [checked,setChecked]=useState(false);
  const [niche,setNiche]=useState('barbearia');
  const [copied,setCopied]=useState('');
  useEffect(()=>{
    let active=true;
    void (async()=>{const {createClient}=await import('@/lib/supabase/client');const supabase=createClient() as any;const {data:auth}=await supabase.auth.getUser();if(!auth.user){window.location.assign('/login');return;}const {data:admin}=await supabase.from('platform_admins').select('user_id').eq('user_id',auth.user.id).maybeSingle();if(active){setAuthorized(Boolean(admin));setChecked(true);}})();
    return()=>{active=false;};
  },[]);
  async function copyTemplate(template:typeof WHATSAPP_TEMPLATE_LIBRARY[string]['templates'][number]){
    const content=[
      'Nome: '+template.name,
      'Categoria: '+template.category,
      'Idioma: '+template.language,
      'Cabeçalho: '+template.headerType,
      'Corpo:',template.body,
      'Rodapé: '+(template.footer??''),
      'Botões: '+template.buttons.map(button=>button.type+': '+button.text).join(' | '),
      'Variáveis nomeadas: '+template.variables.map(name=>'{{'+name+'}}').join(', '),
      'Observações: '+template.notes,
    ].join('\n');
    try{await navigator.clipboard.writeText(content);setCopied(template.name);window.setTimeout(()=>setCopied(''),2200);}catch{setCopied('');}
  }
  if(!checked)return <main className='grid min-h-screen place-items-center bg-tendi-haze text-tendi-indigo'>Carregando...</main>;
  if(!authorized)return <main className='grid min-h-screen place-items-center bg-tendi-haze p-6'><div className='td-card p-8 text-center'><ShieldCheck className='mx-auto text-tendi-magenta' size={30}/><h1 className='mt-3 font-bold text-tendi-indigo'>Acesso restrito</h1><p className='mt-2 text-sm text-slate-500'>Somente o Super Admin pode acessar a biblioteca.</p></div></main>;
  const group=WHATSAPP_TEMPLATE_LIBRARY[niche]!;
  return <AdminShell title='Biblioteca de modelos WhatsApp' description='Referências prontas para adaptar e cadastrar na conta Meta de cada estabelecimento.'>
    <div className='space-y-5'>
      <div className='rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900'><b>Importante:</b> esta é uma biblioteca de referência. O estabelecimento deve criar e enviar cada modelo no próprio WhatsApp Manager. O TendiDesk só o libera para envio depois que a Meta o aprovar na conta do número conectado.</div>
      <div className='flex flex-wrap gap-2'>{Object.entries(WHATSAPP_TEMPLATE_LIBRARY).map(([key,item])=><button key={key} type='button' onClick={()=>setNiche(key)} className={niche===key?'td-btn td-btn-primary':'td-btn td-btn-secondary'}>{item.label}</button>)}</div>
      <section className='td-card p-5'><div className='flex items-center gap-3'><span className='td-icon td-icon-teal'><FileText size={18}/></span><div><h2 className='td-title'>{group.label}</h2><p className='text-xs text-slate-500'>{group.description}</p></div></div>
        <div className='mt-5 space-y-4'>{group.templates.map(template=><article key={template.name} className='rounded-2xl border border-tendi-line p-4'><div className='flex flex-wrap items-start justify-between gap-3'><div><h3 className='font-semibold text-tendi-navy'>{template.name}</h3><p className='mt-1 text-xs text-slate-500'>{template.category==='UTILITY'?'Utilidade':'Marketing'} · {template.language} · Cabeçalho {template.headerType==='NONE'?'sem mídia':template.headerType}</p></div><button type='button' onClick={()=>void copyTemplate(template)} className='td-btn td-btn-secondary td-btn-sm'><Copy size={14}/>{copied===template.name?'Copiado':'Copiar modelo'}</button></div><div className='mt-4 rounded-xl bg-tendi-haze p-4'><p className='text-sm leading-6 text-slate-700'>{template.body}</p>{template.footer&&<p className='mt-3 text-[11px] text-slate-400'>{template.footer}</p>}{template.buttons.length>0&&<div className='mt-3 flex flex-wrap gap-2'>{template.buttons.map((button,index)=><span key={index} className='rounded-lg border border-tendi-line bg-white px-3 py-2 text-xs font-semibold text-tendi-teal'>{button.text}</span>)}</div>}</div><p className='mt-3 text-[11px] text-slate-500'>Variáveis nomeadas: {template.variables.map(name=>'{{'+name+'}}').join(', ')}</p><p className='mt-1 text-[11px] text-slate-500'>Orientação: {template.notes}</p></article>)}</div>
      </section>
      <p className='flex items-center gap-2 text-xs text-slate-400'><Clipboard size={14}/> Copie o conteúdo e cadastre como modelo na conta Meta do cliente. Não use parâmetros posicionais como <code>{'{{1}}'}</code>.</p>
    </div>
  </AdminShell>;
}