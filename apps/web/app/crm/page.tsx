'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, KanbanSquare, Loader2, MessageCircle, Target, CircleDot, Wallet, Trophy } from 'lucide-react';
import { Badge, EmptyState, Metric } from '@/components/ui';
import { createClient } from '@/lib/supabase/client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { AmountEditor, TitleEditor } from '@/components/crm/inline-edit';
import { formatBRL } from '@/lib/money';
import { currentOrganizationId, withOrganization } from '@/lib/current-organization';
import { contactDisplayName, formatPhoneBR, isNamelessContact, phoneKey } from '@/lib/contact-duplicates';

type Stage = { id: string; name: string; color: string; position: number; final_type: string | null };
type Deal = { id: string; title: string; amount: number; stage_id: string; contact_id: string; contacts: { full_name: string; phone_e164: string | null; tags: string[] } | null; owner_id: string | null };

const isOpenStage = (stage?: Stage) => !stage || !stage.final_type || stage.final_type === 'open';
const isWonStage = (stage?: Stage) => stage?.final_type === 'won';

export default function CrmPage() {
  const supabase = createClient() as any;
  const [org, setOrg] = useState('');
  const [stages, setStages] = useState<Stage[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [search, setSearch] = useState('');
  // Funil: a partir de 1280 px as etapas dividem a largura (cabem até ~6). Quando ainda assim não
  // cabem, aparecem setas e o aviso de rolagem — só nesse caso, medido na tela.
  const boardRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ left: false, right: false });
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const update = () => setScroll({ left: board.scrollLeft > 4, right: board.scrollLeft + board.clientWidth < board.scrollWidth - 4 });
    update();
    board.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(board);
    return () => { board.removeEventListener('scroll', update); observer.disconnect(); };
  }, [stages.length, deals.length]);
  const scrollBoard = (direction: 1 | -1) => boardRef.current?.scrollBy({ left: direction * 280, behavior: 'smooth' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // Arrastar e soltar entre etapas (no computador); no celular, "Mover para".
  const [dragging, setDragging] = useState('');
  const [dropStage, setDropStage] = useState('');

  async function load() {
    // Mesma empresa do menu lateral (e das outras telas).
    const currentId = await currentOrganizationId(supabase);
    if (!currentId) return;
    const current = { id: currentId };
    setOrg(current.id);
    const { data: p, error: pe } = await supabase.from('crm_pipelines').select('id,name').eq('organization_id', current.id).order('created_at');
    if (pe) throw pe;
    const selected = p?.[0];
    if (!selected) { setLoading(false); return; }
    const { data: s, error: se } = await supabase.from('crm_stages').select('id,name,color,position,final_type').eq('pipeline_id', selected.id).order('position');
    if (se) throw se;
    setStages(s ?? []);
    const { data: d, error: de } = await supabase.from('opportunities').select('id,title,amount,stage_id,contact_id,owner_id,contacts(full_name,phone_e164,tags)').eq('organization_id', current.id).eq('pipeline_id', selected.id).order('created_at', { ascending: false });
    if (de) throw de;
    setDeals((d ?? []) as Deal[]);
    setLoading(false);
  }
  useEffect(() => { void load().catch(e => { setError(e.message); setLoading(false); }); }, []);

  async function move(id: string, stageId: string) {
    const stage = stages.find(s => s.id === stageId);
    const { error: e } = await supabase.from('opportunities').update({ stage_id: stageId, closed_at: isOpenStage(stage) ? null : new Date().toISOString() }).eq('id', id).eq('organization_id', org);
    if (e) setError('Não foi possível mover a oportunidade.');
    else setDeals(v => v.map(d => (d.id === id ? { ...d, stage_id: stageId } : d)));
  }

  async function patch(id: string, values: Partial<Pick<Deal, 'amount' | 'title'>>): Promise<string | null> {
    const { error: e } = await supabase.from('opportunities').update(values).eq('id', id).eq('organization_id', org);
    if (e) return 'Não foi possível salvar. Tente de novo.';
    setDeals(v => v.map(d => (d.id === id ? { ...d, ...values } : d)));
    return null;
  }

  const stageOf = (deal: Deal) => stages.find(s => s.id === deal.stage_id);
  const open = deals.filter(d => isOpenStage(stageOf(d)));
  const won = deals.filter(d => isWonStage(stageOf(d)));
  const sum = (list: Deal[]) => list.reduce((total, d) => total + Number(d.amount || 0), 0);
  const query = search.trim().toLowerCase();
  // Mesmo telefone em contatos diferentes = provável pessoa duplicada (mesclar em Contatos).
  const keyOf = (d: Deal) => phoneKey(d.contacts?.phone_e164 ?? (isNamelessContact(d.contacts?.full_name) ? d.contacts?.full_name : null));
  const contactsByPhone = new Map<string, Set<string>>();
  for (const d of deals) { const key = keyOf(d); if (key && d.contact_id) contactsByPhone.set(key, new Set([...(contactsByPhone.get(key) ?? []), d.contact_id])); }
  const isDuplicate = (d: Deal) => { const key = keyOf(d); return Boolean(key && (contactsByPhone.get(key)?.size ?? 0) > 1); };
  const dropOn = (stageId: string) => { const id = dragging; setDragging(''); setDropStage(''); const deal = deals.find(d => d.id === id); if (deal && deal.stage_id !== stageId) void move(id, stageId); };

  return <WorkspaceShell title="CRM" description="Pipeline comercial e gestão das oportunidades" actions={<Badge tone="indigo" className="hidden !px-3 !py-1.5 sm:inline-flex"><KanbanSquare size={13} />Pipeline de vendas</Badge>}>
    {loading ? <div className="grid h-64 place-items-center"><Loader2 className="animate-spin text-tendi-indigo" /></div> : <>
      <div className="mb-5 grid min-w-0 grid-cols-2 gap-2 sm:gap-3 md:gap-4 xl:grid-cols-4">
        <Metric label="Oportunidades" value={deals.length} icon={Target} hint="No funil de vendas" />
        <Metric label="Em aberto" value={open.length} icon={CircleDot} hint="Ainda em negociação" />
        <Metric label="Valor em aberto" value={formatBRL(sum(open))} icon={Wallet} tone="teal" accent hint="Soma das etapas abertas" />
        <Metric label="Ganho" value={formatBRL(sum(won))} icon={Trophy} tone="magenta" hint="Negócios fechados" />
      </div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <label className="relative block w-full sm:max-w-sm"><span className="sr-only">Buscar oportunidade</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por título, contato ou telefone" className="td-input min-w-0 pl-9 text-base sm:text-sm" /></label>
        <p className="hidden text-xs text-slate-500 md:block">Arraste o card para outra etapa ou use “Mover para”.{scroll.left || scroll.right ? ` Use as setas ou role para o lado para ver as ${stages.length} etapas.` : ''}</p>
      </div>
      {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10">{error}</p>}
      {!stages.length ? <div className="td-card"><EmptyState icon={KanbanSquare} title="Pipeline ainda não configurado" description="Configure as etapas do seu funil para começar a acompanhar oportunidades." /></div> : <div className="relative min-w-0">
        {scroll.left && <button type="button" onClick={() => scrollBoard(-1)} aria-label="Ver etapas anteriores" className="absolute -left-3 top-6 z-10 hidden size-9 items-center justify-center rounded-full border border-tendi-line bg-white text-tendi-navy shadow-pop transition hover:bg-tendi-haze md:flex"><ChevronLeft size={18} /></button>}
        {scroll.right && <button type="button" onClick={() => scrollBoard(1)} aria-label="Ver próximas etapas" className="absolute -right-3 top-6 z-10 hidden size-9 items-center justify-center rounded-full border border-tendi-line bg-white text-tendi-navy shadow-pop transition hover:bg-tendi-haze md:flex"><ChevronRight size={18} /></button>}
        {scroll.right && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-[5] hidden w-10 bg-gradient-to-l from-tendi-haze md:block" />}
        <div ref={boardRef} style={{ '--stages': stages.length } as React.CSSProperties} className="grid min-w-0 grid-cols-1 gap-4 pb-4 [scrollbar-width:thin] md:-mx-4 md:flex md:snap-x md:overflow-x-auto md:px-4 lg:mx-0 lg:px-0 xl:grid xl:gap-3 xl:[grid-template-columns:repeat(var(--stages),minmax(148px,1fr))]">{stages.map(stage => {
        const inStage = deals.filter(d => d.stage_id === stage.id);
        const items = inStage.filter(d => !query || [d.title, d.contacts?.full_name ?? '', d.contacts?.phone_e164 ?? ''].some(v => v.toLowerCase().includes(query)));
        const total = sum(inStage);
        return <section key={stage.id} onDragOver={event => { if (dragging) { event.preventDefault(); setDropStage(stage.id); } }} onDragLeave={() => setDropStage(current => current === stage.id ? '' : current)} onDrop={event => { event.preventDefault(); dropOn(stage.id); }} className={`flex min-w-0 w-full shrink-0 snap-start flex-col rounded-card md:w-[264px] xl:w-auto p-2 xl:p-1.5 ring-inset transition ${dropStage === stage.id ? 'bg-tendi-mist ring-2 ring-tendi-indigo/50' : 'bg-[#EEEFF6] ring-1 ring-tendi-line/70'}`}>
          <header className="relative mb-2 overflow-hidden rounded-[14px] bg-white px-3.5 pb-3 pt-3.5 shadow-card xl:px-2.5 xl:pb-2.5 xl:pt-3">
            <span className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: stage.color }} />
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-tendi-navy"><span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} /><span className="truncate">{stage.name}</span></h2>
              <span className="rounded-full bg-tendi-haze px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500 ring-1 ring-inset ring-tendi-line">{inStage.length}</span>
            </div>
            <p className="mt-1 text-[12px] font-semibold tabular-nums text-slate-500">{formatBRL(total)}</p>
          </header>
          <div className="space-y-2">{items.map(d => <article key={d.id} draggable onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', d.id); setDragging(d.id); }} onDragEnd={() => { setDragging(''); setDropStage(''); }} className={`td-card-hover cursor-grab rounded-[14px] border border-tendi-line/70 bg-white p-3.5 shadow-card active:cursor-grabbing xl:p-2.5 ${dragging === d.id ? 'opacity-50' : ''}`}>
            <TitleEditor value={d.title} label={isNamelessContact(d.title) ? contactDisplayName(d.title, d.contacts?.phone_e164) : undefined} onSave={title => patch(d.id, { title })} />
            <p className="mt-0.5 truncate text-[11px] text-slate-400">{d.contacts ? contactDisplayName(d.contacts.full_name, d.contacts.phone_e164, 'Contato') : 'Sem contato vinculado'}{d.contacts?.phone_e164 && !isNamelessContact(d.contacts.full_name) ? ` · ${formatPhoneBR(d.contacts.phone_e164)}` : ''}</p>
            {isDuplicate(d) && <Link href={withOrganization('/contatos', org)} className="mt-1.5 inline-flex rounded-md bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 hover:bg-amber-100" title="Outro contato tem o mesmo telefone. Mescle em Contatos.">Possível duplicado · mesclar</Link>}
            {(d.contacts?.tags ?? []).length > 0 && <div className="mt-2 flex flex-wrap gap-1">{(d.contacts?.tags ?? []).slice(0, 4).map(tag => <span key={tag} className="td-badge td-badge-indigo !text-[10px]">{tag}</span>)}</div>}
            <div className="mt-3"><AmountEditor value={d.amount} onSave={amount => patch(d.id, { amount })} /></div>
            <div className="mt-3 flex items-center gap-2 border-t border-tendi-line/60 pt-3">
              <select value={d.stage_id} onChange={e => void move(d.id, e.target.value)} aria-label="Mover para outra etapa" className="td-input min-h-11 min-w-0 flex-1 rounded-lg !text-sm md:min-h-8 md:!text-[11.5px]"><option value={d.stage_id}>Mover para...</option>{stages.filter(s => s.id !== d.stage_id).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              {d.contact_id && <Link href={`/inbox?organization=${encodeURIComponent(org)}&contact=${d.contact_id}`} title="Abrir conversa" aria-label="Abrir conversa" className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg md:size-8 border border-tendi-line text-tendi-teal transition hover:border-tendi-teal/30 hover:bg-tendi-tealsoft"><MessageCircle size={14} /></Link>}
            </div>
          </article>)}</div>
          {!items.length && <p className="rounded-[14px] border border-dashed border-slate-300/80 px-3 py-8 text-center text-[11px] text-slate-400">{inStage.length ? 'Nenhuma oportunidade com essa busca' : 'Nenhuma oportunidade nesta etapa'}</p>}
        </section>;
      })}</div></div>}
    </>}
  </WorkspaceShell>;
}
