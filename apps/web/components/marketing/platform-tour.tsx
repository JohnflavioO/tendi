'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Bot, CalendarDays, Check, ChevronDown, CircleHelp,
  Clock3, FileText, Instagram, MessageCircle, MoreHorizontal, Paperclip,
  Phone, Search, Send, Settings, ShieldCheck, Smile, Users, BarChart3,
} from 'lucide-react';

const NAV = ['Início', 'Inbox', 'Agendar', 'CRM', 'Contatos', 'Conexões', 'Agente de IA', 'Integrações', 'Relatórios', 'Equipe', 'Configurações'];
const SLIDES = [
  { name: 'Inbox', url: 'app.tendidesk.com.br/inbox', title: 'Inbox: todos os canais, uma conversa só', text: 'WhatsApp, Instagram, Messenger e chat do site caem na mesma fila, com a equipe toda no mesmo número.', feats: ['Abas Novos, Meus, Outros e Todas', 'Ligar a Duda por conversa', 'Encerrar com classificação'] },
  { name: 'CRM', url: 'app.tendidesk.com.br/crm', title: 'CRM: o funil que mostra onde cada venda parou', text: 'Seis etapas, do lead novo ao fechado. Cartão parado ganha selo de follow-up atrasado.', feats: ['6 etapas, arrastar e soltar', 'Valor e canal em cada cartão', 'Alerta de oportunidade parada'] },
  { name: 'Duda', url: 'app.tendidesk.com.br/ia', title: 'Duda: a agente de IA que atende fora do horário', text: 'A Duda responde nos canais conectados, qualifica o contato e chama uma pessoa da equipe quando necessário.', feats: ['Tom consultivo e nome personalizável', 'Uso do mês visível: 9 de 500', 'Canais com IA'] },
  { name: 'Meu dia', url: 'app.tendidesk.com.br/inicio', title: 'Meu dia: abra e saiba o que fazer hoje', text: 'Os números do dia e as listas na ordem do trabalho — responder, atender, recuperar e acompanhar o que a Duda já resolveu.', feats: ['Marina Costa e Rafael Almeida esperando', 'Agendamentos do dia na mesma tela', 'Resumo da Duda: 1 · 0 · 0'] },
  { name: 'Agendar', url: 'app.tendidesk.com.br/agendar', title: 'Agendar: a semana inteira, com lembrete automático', text: 'Os horários marcados na conversa — pela equipe ou pela Duda — caem na agenda da semana e recebem lembretes.', feats: ['Visão da semana por profissional', 'Lembrete automático no WhatsApp', 'Horário marcado pela Duda cai aqui'] },
  { name: 'Relatórios', url: 'app.tendidesk.com.br/relatorios', title: 'Relatórios: como cada atendimento terminou', text: 'Conversas por canal, motivos de encerramento e avaliações com identificação de quem resolveu: a Duda ou o atendente.', feats: ['Filtro por período e canal', 'Exportar em CSV', 'Nota média e motivos de encerramento'] },
];

const channels = [
  ['WhatsApp', '13', 'bg-[#E2F3EE] text-[#084F43]'],
  ['Instagram', '2', 'bg-[#FAE3F4] text-[#A30882]'],
  ['Messenger', '1', 'bg-[#E3ECFD] text-[#1C4FA3]'],
  ['Site', '8', 'bg-[#ECEEF3] text-[#3D435F]'],
];

function AppSidebar({ active }: { active: string }) {
  return <aside className="flex w-[176px] shrink-0 flex-col gap-[2px] bg-[#1D2148] px-[11px] py-4 text-[#C9CDF0]">
    <div className="px-2.5 pb-3 text-[17px] font-extrabold tracking-tight text-white">tendi<span className="text-[#E84FC0]">Desk</span></div>
    <div className="mx-1 mb-3 flex items-center gap-2 rounded-lg border border-[#343A6E] px-2 py-2 text-[11px] leading-tight text-[#9AA0CF]"><span className="grid size-7 place-items-center rounded-lg bg-white font-bold text-[#1D2148]">T</span><span>EMPRESA<b className="block text-[12.5px] text-white">TendiDesk</b></span></div>
    <p className="px-2.5 pb-1 text-[10px] font-extrabold tracking-widest text-[#7D84B8]">MENU</p>
    {NAV.map((item, i) => <div key={item} className={`flex min-h-[34px] items-center gap-2 rounded-lg px-2.5 text-[12px] font-semibold ${active === item ? 'bg-[#262B5C] text-white shadow-[inset_3px_0_0_#CB0A9F]' : 'text-[#C9CDF0]'}`}>
      <span className="w-4 text-center opacity-80">{['⌂','◉','▦','▤','♙','⌘','✳','▦','▥','♧','⚙'][i]}</span>{item}{item === 'Inbox' && <span className="ml-auto rounded-full bg-[#CB0A9F] px-1.5 text-[10px] text-white">6</span>}
    </div>)}
    <div className="mt-auto border-t border-[#343A6E] pt-2 text-[11px] text-[#9AA0CF]"><p className="px-2.5 py-1.5">Plano e assinatura</p><p className="px-2.5 py-1.5">Minha conta</p><p className="px-2.5 py-1.5">Super Admin</p></div>
  </aside>;
}

function WindowBar({ url }: { url: string }) {
  return <div className="flex h-[42px] items-center gap-2.5 border-b border-[#DDE0E9] bg-[#F8F9FB] px-4">
    <span className="flex gap-1.5"><i className="size-[10px] rounded-full bg-[#E0655F]" /><i className="size-[10px] rounded-full bg-[#E5B95C]" /><i className="size-[10px] rounded-full bg-[#5CB877]" /></span>
    <span className="min-w-0 flex-1 truncate rounded-lg border border-[#DDE0E9] bg-white px-3 py-1 font-mono text-[11px] text-[#6B7189]">{url}</span>
    <span className="shrink-0 text-[11px] font-bold text-[#6B7189]">Tela recriada da plataforma</span>
  </div>;
}

function InboxScreen() {
  const people = [
    ['IO','Isabelly Oliveira','“olá” — chegou agora no número oficial','há 6 min'],
    ['EG','Evelyn Gonçalves','FLUXO IA · Lembrete: pedido para amanhã','há 3 dias'],
    ['IP','InfinitePay','Mensagem de atendimento','26/11'],
    ['SS','Samantha Supervisora','Somente hoje para seu cadastro','25/11'],
  ];
  return <div className="flex h-full min-h-0 bg-white">
    <div className="flex w-[308px] shrink-0 flex-col border-r border-[#EEF0F5]">
      <div className="border-b border-[#EEF0F5] px-4 py-3"><b className="text-[17px]">Atendimento</b><p className="text-[12px] text-[#6B7189]">24 conversas</p><div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold text-[#3D435F]"><span className="rounded-full border px-2.5 py-1">Novos <b className="text-[#CB0A9F]">9</b></span><span className="rounded-full bg-[#F4F5F8] px-2.5 py-1">Meus 2</span><span className="rounded-full bg-[#F4F5F8] px-2.5 py-1">Outros</span><span className="rounded-full bg-[#F4F5F8] px-2.5 py-1">Todas</span></div></div>
      <div className="mx-4 my-2 flex items-center gap-2 rounded-lg border border-[#DDE0E9] px-3 py-2 text-[12px] text-[#6B7189]"><Search size={13}/> Buscar nome ou telefone</div>
      <div className="flex flex-wrap gap-1.5 border-b border-[#EEF0F5] px-3 pb-2.5">{channels.map(([n,v,c]) => <span key={n} className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${c}`}>{n} {v}</span>)}</div>
      <div className="flex-1">
        {people.map(([initials,name,detail,time],i)=><div key={name} className={`flex items-start gap-2.5 border-b border-[#F2F3F8] px-3 py-3 ${i===0?'border-l-[3px] border-l-[#CB0A9F] bg-[#FBF3FA]':''}`}><span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#E3E6F5] text-[11px] font-extrabold text-[#1D2148]">{initials}</span><span className="min-w-0 flex-1"><b className="block text-[12px] leading-4">{name}{name.startsWith('Evelyn') && <small className="ml-1 rounded bg-[#1D2148] px-1 text-[8px] text-white">FLUXO IA</small>}</b><small className="mt-0.5 block text-[10px] leading-4 text-[#6B7189]">{detail}</small></span><small className="shrink-0 text-[9px] text-[#6B7189]">{time}</small></div>)}
      </div>
    </div>
    <div className="flex min-w-0 flex-1 flex-col bg-[#FBFBFD]">
      <div className="border-b border-[#EEF0F5] bg-white px-4 py-3"><div className="flex items-center gap-2.5"><span className="grid size-9 place-items-center rounded-full bg-[#E3E6F5] text-xs font-extrabold">IO</span><span><b className="block text-[13px]">Isabelly Oliveira</b><small className="text-[11px] text-[#6B7189]">WhatsApp · Sem setor</small></span><span className="ml-auto flex gap-2 text-[#3D435F]"><Phone size={16}/><MoreHorizontal size={18}/></span></div><div className="mt-2 flex flex-wrap items-center gap-2 text-[10px]"><span className="rounded-full bg-[#E2F3EE] px-2.5 py-1 font-bold text-[#084F43]">● Atendimento em andamento</span><span className="rounded-full border border-[#DDE0E9] bg-white px-2.5 py-1">IA desligada <b className="ml-1 rounded-full bg-[#1D2148] px-2 py-1 text-white">Ligar IA</b></span><span className="ml-auto rounded-full bg-[#0B6E5D] px-3 py-1.5 font-bold text-white">✓ Encerrar atendimento</span></div></div>
      <div className="flex flex-1 flex-col gap-3 overflow-hidden p-5 text-[12px]"><span className="self-center rounded-full bg-[#ECEEF3] px-3 py-1 text-[10px] font-bold text-[#6B7189]">Hoje</span><span className="w-fit rounded-xl rounded-tl-sm border border-[#E7E9F1] bg-white px-3.5 py-2.5">olá <small className="ml-2 text-[9px] text-[#6B7189]">12:26</small></span><span className="max-w-[75%] self-end rounded-xl rounded-tr-sm bg-[#1D2148] px-3.5 py-2.5 text-white">Oi, Isabelly! Recebi aqui — sua mensagem chegou no número oficial. Me conta o que você precisa que eu já te ajudo.<small className="mt-1 block text-right text-[9px] text-white/70">12:31 ✓✓</small></span></div>
      <div className="mx-4 mb-3 rounded-xl border border-[#DDE0E9] bg-white p-3 text-[11px] text-[#6B7189]"><p className="min-h-8">Escreva sua mensagem…</p><div className="flex items-center gap-3 border-t border-[#F2F3F8] pt-2"><Paperclip size={14}/><Smile size={14}/><span>Enter para enviar · Shift + Enter para nova linha</span><span className="ml-auto rounded-lg bg-[#9DB8B2] px-3 py-1.5 font-bold text-white">Enviar</span></div></div>
    </div>
  </div>;
}

const crmColumns = [
  {name:'Novo lead',n:'3',cards:[['Barbearia Corte Fino','R$ 289','WhatsApp','hoje'],['Marina Costa','R$ 189','WhatsApp','ontem'],['Pet Shop Bicho Solto','R$ 289','Site','há 2 dias']]},
  {name:'Contato',n:'2',cards:[['Rafael Almeida','R$ 289','Instagram','há 1 dia'],['Salão Bela Praça','R$ 189','WhatsApp','há 3 dias']]},
  {name:'Qualificação',n:'1',cards:[['OdontoVida Clínica','R$ 489','WhatsApp','há 2 dias']]},
  {name:'Proposta',n:'1',cards:[['Bruno Martins','R$ 2.450','WhatsApp','há 14 dias','Follow-up atrasado']]},
  {name:'Negociação',n:'2',cards:[['Fernanda Torres','R$ 1.890','WhatsApp','há 9 dias','Parada há 9 dias'],['Clínica Lume','R$ 4.700','Instagram','há 19 dias','Parada há 19 dias']]},
  {name:'Fechado',n:'1',cards:[['Estética Renova','R$ 289/mês','WhatsApp','Plano Pro ativo']]},
];

function CrmScreen() {
  return <div className="h-full bg-white">
    <div className="flex items-center justify-between border-b border-[#EEF0F5] px-5 py-4"><div><b className="text-[18px]">CRM · Funil de vendas</b><p className="text-[11px] text-[#6B7189]">9 oportunidades abertas · arraste o cartão para mudar de etapa</p></div><span className="rounded-lg bg-[#CB0A9F] px-3 py-2 text-[11px] font-bold text-white">+ Nova oportunidade</span></div>
    <div className="grid h-[calc(100%-64px)] grid-cols-6 gap-2.5 p-4">{crmColumns.map((col,i)=><div key={col.name} className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-xl border border-[#EEF0F5] bg-[#F8F9FB] p-2"><b className="flex items-center gap-1.5 text-[10px] leading-4 text-[#3D435F]"><i className="size-2 shrink-0 rounded-full" style={{background:['#8a90b8','#5b8def','#7a5fd0','#e8a013','#CB0A9F','#0b6e5d'][i]}}/>{col.name}<span className="ml-auto rounded-full border bg-white px-1.5">{col.n}</span></b>{col.cards.map(card=><div key={card[0]} className={`rounded-lg border bg-white p-2 shadow-sm ${card[0]==='Fernanda Torres'?'border-[#CB0A9F]':''}`}><b className="block break-words text-[10px] leading-4 text-[#131830]">{card[0]}</b><strong className="mt-1 block text-[11px] text-[#1D2148]">{card[1]}</strong><div className="mt-1.5 flex flex-wrap gap-1"><small className="rounded-full bg-[#E2F3EE] px-1.5 py-0.5 text-[8px] font-bold text-[#084F43]">{card[2]}</small><small className="text-[8px] text-[#6B7189]">{card[3]}</small></div>{card[4] && <small className="mt-1 block rounded-full bg-[#FBE9E7] px-1.5 py-1 text-[8px] font-bold text-[#B3261E]">{card[4]}</small>}</div>)}</div>)}</div>
  </div>;
}

function DudaScreen() {
  return <div className="h-full bg-[#FBFBFD]">
    <div className="border-b border-[#EEF0F5] bg-white px-5 py-4"><b className="text-[18px]">Agente de IA · Duda</b><p className="text-[11px] text-[#6B7189]">Configure como a Duda atende seus clientes</p></div>
    <div className="grid h-[calc(100%-64px)] grid-cols-[1.05fr_.95fr] gap-4 p-4">
      <div className="rounded-xl border border-[#E7E9F1] bg-white p-4"><div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-[#CB0A9F] to-[#7A1FA2] text-white"><Bot size={26}/></span><span><b className="block text-[16px]">Duda</b><small className="text-[11px] text-[#6B7189]">Agente de IA do TendiDesk</small></span><span className="ml-auto rounded-full bg-[#E2F3EE] px-2.5 py-1 text-[10px] font-bold text-[#084F43]">● Ativa</span></div>
        <div className="mt-4 border-t border-[#F2F3F8] py-3"><b className="text-[12px]">Tom de atendimento</b><p className="mt-1 text-[11px] text-[#6B7189]">Consultivo · acolhedor · objetivo</p></div>
        {['WhatsApp','Instagram','Chat do site'].map(c=><div key={c} className="flex items-center justify-between border-t border-[#F2F3F8] py-3 text-[11px]"><span>{c}</span><span className="rounded-full bg-[#E2F3EE] px-2 py-1 font-bold text-[#084F43]">IA ativada</span></div>)}
        <div className="mt-2 rounded-xl border border-[#EEF0F5] bg-[#F8F9FB] p-3"><div className="flex justify-between text-[11px] font-bold"><span>Uso do mês</span><span>9 de 500</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E7E9F1]"><div className="h-full w-[2%] bg-[#CB0A9F]"/></div></div>
      </div>
      <div className="rounded-xl border border-[#E7E9F1] bg-white p-4"><b className="text-[13px]">Conversa de teste</b><p className="mt-1 text-[10px] text-[#6B7189]">Simule uma conversa com a Duda</p><div className="mt-4 flex flex-col gap-3 text-[11px]"><span className="w-fit rounded-xl bg-[#F4F5F8] px-3 py-2">Olá, gostaria de saber os horários disponíveis.</span><span className="ml-auto max-w-[90%] rounded-xl bg-[#1D2148] px-3 py-2 text-white">Olá! Claro, posso te ajudar. Você prefere manhã ou tarde?</span><small className="text-right text-[#6B7189]">23:18</small></div><div className="mt-6 rounded-lg border border-[#DDE0E9] px-3 py-2 text-[10px] text-[#6B7189]">Digite uma mensagem de teste…</div></div>
    </div>
  </div>;
}

function MeuDiaScreen() {
  const stats = [['6','Mensagens sem resposta','text-[#B3261E]'],['0','Agendamentos hoje','text-[#131830]'],['8','Follow-ups atrasados','text-[#B45309]'],['9','Oportunidades abertas','text-[#131830]']];
  return <div className="h-full bg-white p-5">
    <div className="mb-4"><b className="text-[18px]">Meu dia</b><p className="text-[11px] text-[#6B7189]">O que precisa de você hoje, sexta-feira, 04 de dezembro</p></div>
    <div className="grid grid-cols-4 gap-3">{stats.map(([n,l,c])=><div key={l} className="rounded-xl border border-[#E7E9F1] bg-[#F8F9FB] p-3"><b className={`block text-[27px] leading-none ${c}`}>{n}</b><small className="mt-2 block text-[10px] font-bold leading-4 text-[#3D435F]">{l}</small></div>)}</div>
    <div className="mt-4 grid grid-cols-2 gap-3">
      <div className="overflow-hidden rounded-xl border border-[#E7E9F1]"><h4 className="border-b bg-[#F8F9FB] px-3 py-2.5 text-[12px] font-extrabold">Responder agora <span className="float-right text-[#6B7189]">6</span></h4>{[['Isabelly Oliveira','WhatsApp · há 6 min'],['Evelyn Gonçalves','WhatsApp · há 3 dias'],['InfinitePay','WhatsApp · há 4 dias']].map(x=><div key={x[0]} className="border-b border-[#F2F3F8] px-3 py-2"><b className="block text-[11px]">{x[0]}</b><small className="text-[10px] text-[#6B7189]">{x[1]}</small></div>)}</div>
      <div className="overflow-hidden rounded-xl border border-[#E7E9F1]"><h4 className="border-b bg-[#F8F9FB] px-3 py-2.5 text-[12px] font-extrabold">Agendamentos <span className="float-right text-[#6B7189]">0</span></h4><p className="px-3 py-5 text-center text-[10px] text-[#6B7189]">Nenhum agendamento para hoje.</p></div>
      <div className="overflow-hidden rounded-xl border border-[#E7E9F1]"><h4 className="border-b bg-[#F8F9FB] px-3 py-2.5 text-[12px] font-extrabold">Follow-up <span className="float-right text-[#6B7189]">8</span></h4>{[['Marina Costa','R$ 1.890 · há 9 dias'],['Rafael Almeida','R$ 489 · há 6 dias']].map(x=><div key={x[0]} className="border-b border-[#F2F3F8] px-3 py-2"><b className="block text-[11px]">{x[0]}</b><small className="text-[10px] text-[#6B7189]">{x[1]}</small></div>)}</div>
      <div className="overflow-hidden rounded-xl border border-[#E7E9F1]"><h4 className="border-b bg-[#F8F9FB] px-3 py-2.5 text-[12px] font-extrabold">Duda já resolveu hoje</h4><div className="grid grid-cols-3 divide-x py-4 text-center"><span><b className="block text-[21px] text-[#0B6E5D]">1</b><small className="text-[9px]">Resolvidos</small></span><span><b className="block text-[21px] text-[#0B6E5D]">0</b><small className="text-[9px]">Agendados</small></span><span><b className="block text-[21px] text-[#0B6E5D]">0</b><small className="text-[9px]">Vendas</small></span></div></div>
    </div>
  </div>;
}

function AgendaScreen() {
  const days = [
    ['SEG','1',[['09:00','Marina Costa','Avaliação · 30 min'],['14:30','Barbearia Corte Fino','Demonstração']]],
    ['TER','2',[['10:00','Rafael Almeida','Retorno · Proposta'],['16:00','Salão Bela Praça','Primeira conversa']]],
    ['QUA','3',[['11:00','Clínica Lume','Reunião de proposta']]],
    ['QUI · HOJE','4',[]],['SEX','5',[['09:30','Fernanda Torres','Follow-up agendado'],['15:00','OdontoVida Clínica','Avaliação · 30 min']]],
    ['SÁB','6',[['10:30','Pet Shop Bicho Solto','Demonstração']]],
  ];
  return <div className="h-full bg-white">
    <div className="flex items-center justify-between border-b border-[#EEF0F5] px-5 py-4"><div><b className="text-[18px]">Agendar</b><p className="text-[11px] text-[#6B7189]">Semana de 1 a 6 de dezembro · agenda da equipe</p></div><span className="rounded-lg bg-[#CB0A9F] px-3 py-2 text-[11px] font-bold text-white">+ Novo agendamento</span></div>
    <div className="grid h-[calc(100%-64px)] grid-cols-[1fr_262px] gap-4 p-4"><div className="grid grid-cols-6 gap-2">{days.map(([day,num,events],i)=><div key={day} className={`rounded-xl border p-2 ${i===3?'border-[#CB0A9F] bg-[#FDF7FC]':'border-[#EEF0F5] bg-[#F8F9FB]'}`}><b className="block text-center text-[10px] text-[#3D435F]">{day}</b><b className="mb-2 block text-center text-[18px]">{num}</b>{events.length?events.map(([hr,name,desc])=><div key={hr} className="mb-2 rounded-lg bg-[#E3E6F5] p-1.5 text-[9px] leading-4 text-[#262B5C]"><b className="block text-[10px]">{hr}</b>{name}<small className="block">{desc}</small></div>):<p className="px-0.5 py-4 text-center text-[9px] leading-4 text-[#6B7189]">{i===3?'Sem horários hoje':' '}</p>}</div>)}</div>
      <div className="flex flex-col gap-3"><div className="rounded-xl border border-[#E7E9F1] p-3"><b className="text-[12px]">Próximos da semana</b>{[['sex 09:30','Fernanda Torres','Follow-up da negociação'],['sex 15:00','OdontoVida Clínica','Avaliação · com a Duda'],['sáb 10:30','Pet Shop Bicho Solto','Demonstração']].map(x=><div key={x[0]} className="flex gap-2 border-t border-[#F2F3F8] py-2 text-[10px]"><b className="shrink-0 text-[#A30882]">{x[0]}</b><span><b className="block">{x[1]}</b><small className="text-[#6B7189]">{x[2]}</small></span></div>)}</div><div className="rounded-xl border border-[#E7E9F1] p-3"><b className="text-[12px]">Lembrete automático</b><p className="mt-2 text-[10px] leading-4 text-[#3D435F]">Todo agendamento dispara um <b>lembrete no WhatsApp</b> do cliente antes do horário.</p></div><div className="rounded-xl border border-[#E7E9F1] p-3"><b className="text-[12px]">De onde vem o horário</b><p className="mt-2 text-[10px] leading-4 text-[#3D435F]">A <b>Duda agenda na conversa</b>: quando o cliente aceita um horário, ele cai aqui.</p></div></div>
    </div>
  </div>;
}

function ReportsScreen() {
  const bars = [['WhatsApp',218,100,'#0B6E5D'],['Instagram',64,29,'#CB0A9F'],['Chat do site',41,19,'#1D2148'],['Messenger',19,9,'#5B8DEF']];
  const reasons = [['Resolvido',148,82],['Venda',62,34],['Agendamento',57,31],['Suporte',44,24],['Outro',31,17]];
  return <div className="h-full bg-white">
    <div className="border-b border-[#EEF0F5] px-5 py-4"><b className="text-[18px]">Relatórios</b><p className="text-[11px] text-[#6B7189]">Últimos 30 dias · todos os canais</p></div>
    <div className="grid grid-cols-[1.1fr_.9fr] gap-4 p-4">
      <div className="rounded-xl border border-[#E7E9F1] p-4"><b className="mb-3 block text-[13px]">Conversas por canal</b>{bars.map(([n,v,w,c])=><div key={n} className="mb-2 grid grid-cols-[90px_1fr_28px] items-center gap-2 text-[10px]"><span>{n}</span><span className="h-3 overflow-hidden rounded bg-[#F0F1F6]"><i className="block h-full rounded" style={{width:`${w}%`,background:c as string}}/></span><b className="text-right">{v}</b></div>)}<b className="mb-3 mt-5 block text-[13px]">Encerramentos por motivo</b>{reasons.map(([n,v,w])=><div key={n} className="mb-2 grid grid-cols-[90px_1fr_28px] items-center gap-2 text-[10px]"><span>{n}</span><span className="h-3 overflow-hidden rounded bg-[#F0F1F6]"><i className="block h-full rounded bg-[#0B6E5D]" style={{width:`${w}%`}}/></span><b className="text-right">{v}</b></div>)}</div>
      <div className="rounded-xl border border-[#E7E9F1] p-4"><b className="mb-3 block text-[13px]">Avaliações recentes do atendimento</b><div className="space-y-3"><div className="border-b border-[#F2F3F8] pb-3"><b className="block text-[11px]">Marcos Vieira</b><small className="text-[9px] text-[#6B7189]">Encerrado pela Duda · 23:18</small><p className="mt-1 text-[13px] tracking-widest text-[#E8A013]">★★★★★</p><span className="rounded-full bg-[#E2F3EE] px-2 py-1 text-[9px] font-bold text-[#084F43]">Resolvido</span></div>{[['Marina Costa','Encerrado por John · 10:42','Agendamento'],['Rafael Almeida','Encerrado por John · 09:15','Venda'],['Evelyn Gonçalves','Encerrado pela Duda · ontem','Resolvido']].map(x=><div key={x[0]} className="border-b border-[#F2F3F8] pb-2"><b className="block text-[10px]">{x[0]}</b><small className="text-[9px] text-[#6B7189]">{x[1]}</small><span className="ml-2 text-[10px] tracking-widest text-[#E8A013]">★★★★★</span><small className="ml-2 text-[9px] text-[#084F43]">{x[2]}</small></div>)}</div><p className="mt-3 text-[9px] leading-4 text-[#6B7189]">Cada avaliação fica ligada a quem encerrou — a Duda ou o atendente — e ao motivo escolhido.</p></div>
    </div>
  </div>;
}

export function PlatformTour() {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [scale, setScale] = useState(1);
  const [elapsed, setElapsed] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const touchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const duration = 7000;
  const go = useCallback((next: number) => { setActive((next + SLIDES.length) % SLIDES.length); setElapsed(0); }, []);
  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const resize = () => setScale(Math.min(1, node.clientWidth / 1180));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || hovering) return;
    const started = Date.now() - elapsed;
    const timer = setInterval(() => {
      const passed = Date.now() - started;
      if (passed >= duration) go(active + 1);
      else setElapsed(passed);
    }, 60);
    return () => clearInterval(timer);
  }, [active, elapsed, go, hovering, playing]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)) return;
      if (event.key === 'ArrowRight') { go(active + 1); setPlaying(true); }
      if (event.key === 'ArrowLeft') { go(active - 1); setPlaying(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, go]);
  useEffect(() => () => { if (touchTimer.current) clearTimeout(touchTimer.current); }, []);
  const progress = elapsed / duration;
  const current = SLIDES[active];
  const screens = [<InboxScreen key="inbox"/>,<CrmScreen key="crm"/>,<DudaScreen key="duda"/>,<MeuDiaScreen key="meudia"/>,<AgendaScreen key="agenda"/>,<ReportsScreen key="reports"/>];
  const pauseForTouch = () => {
    setHovering(true);
    if (touchTimer.current) clearTimeout(touchTimer.current);
    touchTimer.current = setTimeout(() => setHovering(false), 1800);
  };
  return <section id="conheca-plataforma" aria-labelledby="platform-tour-title" className="scroll-mt-24 overflow-hidden bg-[#F4F5F8] py-14 md:py-20">
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-sm font-extrabold uppercase tracking-[.14em] text-[#CB0A9F]">TendiDesk por dentro</p>
        <h2 id="platform-tour-title" className="mt-3 text-3xl font-extrabold tracking-tight text-[#1D2148] sm:text-4xl">Conheça o TendiDesk <span className="text-[#CB0A9F]">por dentro</span></h2>
        <p className="mt-3 text-sm leading-6 text-[#3D435F] sm:text-base">Seis telas reais da plataforma — do primeiro “olá” no Inbox ao relatório do mês. Toque nos números, deixe rodar sozinho ou use as setas.</p>
      </header>
      <nav aria-label="Telas do tour" className="mx-auto mt-7 flex max-w-[900px] flex-wrap justify-center gap-2">
        {SLIDES.map((slide,i)=><button key={slide.name} type="button" onClick={()=>go(i)} aria-current={active===i?'true':undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-bold shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#CB0A9F] ${active===i?'border-[#1D2148] bg-[#1D2148] text-white':'border-[#DDE0E9] bg-white text-[#131830] hover:border-[#CB0A9F] hover:text-[#A30882]'}`}><span className={`grid size-7 place-items-center rounded-full text-[12px] ${active===i?'bg-[#CB0A9F] text-white':'bg-[#1D2148] text-white'}`}>{i+1}</span>{slide.name}</button>)}
      </nav>
      <div className="mx-auto mt-5 flex max-w-[900px] gap-1.5" aria-label={`Progresso do tour: tela ${active+1} de 6`}>{SLIDES.map((slide,i)=><span key={slide.name} className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[#E5E7EF]"><i className="absolute inset-y-0 left-0 rounded-full bg-[#CB0A9F]" style={{width:i<active?'100%':i===active?`${progress*100}%`:'0%'}}/></span>)}</div>
      <div className="mt-6" onPointerEnter={()=>setHovering(true)} onPointerLeave={()=>setHovering(false)} onFocus={()=>setHovering(true)} onBlur={()=>setHovering(false)} onTouchStart={pauseForTouch}>
        <div ref={stageRef} className="mx-auto max-w-[1120px]" style={{perspective:'1700px'}}>
          <div className="overflow-hidden rounded-2xl border border-[#DDE0E9] bg-white shadow-[0_24px_60px_rgba(19,24,48,.18)]" style={{transform:`scale(${scale}) rotateX(2deg) rotateY(-2deg)`,transformOrigin:'top center',width:'1180px',maxWidth:'none',marginLeft:'50%',translate:'-50% 0'}}>
            <WindowBar url={current.url}/>
            <div className="flex h-[700px] w-[1180px] bg-white text-[#131830]"><AppSidebar active={['Inbox','CRM','Agente de IA','Início','Agendar','Relatórios'][active]}/><main className="min-w-0 flex-1 overflow-hidden">{screens[active]}</main></div>
          </div>
          <div aria-hidden="true" style={{height:700*scale}}/>
        </div>
      </div>
      <div className="mx-auto mt-6 max-w-[860px] text-center" aria-live="polite">
        <p className="text-xs font-extrabold uppercase tracking-widest text-[#CB0A9F]">Tela {active+1} de 6 · {['Atendimento','Vendas','Agente de IA','Tela inicial','Agenda','Gestão'][active]}</p>
        <h3 className="mt-2 text-xl font-extrabold tracking-tight text-[#1D2148] sm:text-2xl">{current.title}</h3>
        <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-[#3D435F]">{current.text}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">{current.feats.map(item=><span key={item} className="rounded-full border border-[#DDE0E9] bg-white px-3 py-1.5 text-xs font-bold text-[#3D435F]">{item}</span>)}</div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <button type="button" onClick={()=>{go(active-1);setPlaying(true);}} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#DDE0E9] bg-white px-5 py-2.5 text-sm font-extrabold text-[#131830] shadow-sm hover:border-[#CB0A9F]"><ArrowLeft size={16}/>Anterior</button>
        <button type="button" aria-pressed={playing} onClick={()=>setPlaying(v=>!v)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#1D2148] bg-[#1D2148] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm">{playing?'Ⅱ Pausar':'▶ Reproduzir'}</button>
        <span className="min-w-14 text-center text-sm font-extrabold text-[#6B7189]">{active+1} / 6</span>
        <button type="button" onClick={()=>{go(active+1);setPlaying(true);}} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#DDE0E9] bg-white px-5 py-2.5 text-sm font-extrabold text-[#131830] shadow-sm hover:border-[#CB0A9F]">Próxima<ArrowRight size={16}/></button>
      </div>
    </div>
  </section>;
}
