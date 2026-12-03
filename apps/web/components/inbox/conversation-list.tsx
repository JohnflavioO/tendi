'use client';

import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { ContactAvatar } from '@/components/inbox/contact-avatar';
import { conversationTags, inboxTabOf, relativeTime, type InboxTab } from '@/lib/inbox-utils';
import { CHANNEL_INFO, CHANNEL_ORDER, type ChannelKey } from '@/lib/channels';
import { ChannelBadge } from '@/components/inbox/channel-badge';

export type ListConversation = {
  id: string;
  contact_id: string;
  assigned_to: string | null;
  channel: string;
  status: string;
  unread_count: number;
  last_message_at: string | null;
  ai_mode?: string | null;
  contacts: { full_name: string; phone_e164: string | null; tags: string[] } | null;
  teams: { name: string; color: string } | null;
};

const TABS: Array<{ key: InboxTab; label: string; hint: string }> = [
  { key: 'novos', label: 'Novos', hint: 'Sem responsável' },
  { key: 'meus', label: 'Meus', hint: 'Atribuídos a você' },
  { key: 'outros', label: 'Outros', hint: 'Com outros atendentes' },
  { key: 'todas', label: 'Todas', hint: 'Inclui encerradas' },
];
const STATUS = [
  { value: '', label: 'Qualquer status' },
  { value: 'open', label: 'Abertas' },
  { value: 'pending', label: 'Pendentes' },
  { value: 'closed', label: 'Encerradas' },
];

/** Lista de conversas do Inbox (coluna do meio). */
export function ConversationList({ conversations, userId, selectedId, onSelect, onRefresh, preview, memberNames, connectedChannels = [], loading = false }: {
  conversations: ListConversation[];
  /** Primeira carga da empresa ainda em andamento: mostra "Carregando…" em vez de "0 conversas". */
  loading?: boolean;
  /** Canais conectados na empresa: aparecem no filtro mesmo antes da primeira conversa. */
  connectedChannels?: string[];
  userId: string;
  selectedId: string;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  preview: (conversationId: string) => string;
  memberNames: Record<string, string>;
}) {
  const [tab, setTab] = useState<InboxTab | null>(null);
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState<ChannelKey | ''>('');
  const [, setTick] = useState(0);

  // Atualiza o "há X min" sem depender de nova mensagem.
  useEffect(() => { const timer = setInterval(() => setTick(t => t + 1), 60_000); return () => clearInterval(timer); }, []);

  const counts = useMemo(() => {
    const result: Record<InboxTab, number> = { novos: 0, meus: 0, outros: 0, todas: conversations.length };
    for (const item of conversations) { const key = inboxTabOf(item, userId); if (key) result[key] += 1; }
    return result;
  }, [conversations, userId]);

  // Primeira abertura: começa em Novos se houver fila; senão em Meus; senão em Todas.
  useEffect(() => {
    if (tab || !conversations.length) return;
    setTab(counts.novos ? 'novos' : counts.meus ? 'meus' : 'todas');
  }, [tab, conversations.length, counts]);
  const activeTab: InboxTab = tab ?? 'todas';

  const term = search.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const filtered = conversations.filter(item => {
    if (activeTab !== 'todas' && inboxTabOf(item, userId) !== activeTab) return false;
    if (unreadOnly && item.unread_count === 0) return false;
    if (status && item.status !== status) return false;
    if (channel && item.channel !== channel) return false;
    if (!term) return true;
    const name = (item.contacts?.full_name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return name.includes(term) || (item.contacts?.phone_e164 ?? '').includes(term.replace(/\D/g, '') || '\u0000');
  });
  const unreadTotal = conversations.filter(item => item.unread_count > 0).length;
  const filtersOn = unreadOnly || Boolean(status);
  // Canais com conversa ou conectados; o filtro aparece quando há mais de um.
  const channelsInUse = CHANNEL_ORDER.filter(key => connectedChannels.includes(key) || conversations.some(item => item.channel === key));
  const channelCount = (key: ChannelKey) => conversations.filter(item => item.channel === key).length;

  return <>
    <header className="px-3 pb-3 pt-4 sm:px-4 sm:pt-5">
      <div className="flex items-center justify-between px-1">
        <div><p className="text-xl font-bold tracking-tight text-tendi-navy">Atendimento</p><p className="mt-0.5 text-xs text-slate-500">{loading ? 'Carregando conversas…' : `${conversations.length} conversas`}{!loading && unreadTotal > 0 && <> · <b className="font-semibold text-tendi-magenta">{unreadTotal} não lidas</b></>}</p></div>
        <button onClick={onRefresh} className="td-icon-btn border border-tendi-line bg-white" title="Atualizar" aria-label="Atualizar conversas"><RefreshCw size={15} /></button>
      </div>

      <div role="tablist" aria-label="Filas de atendimento" className="mt-4 grid grid-cols-4 gap-1 rounded-2xl bg-tendi-haze p-1 ring-1 ring-inset ring-tendi-line/80">
        {TABS.map(item => {
          const active = activeTab === item.key;
          const count = counts[item.key];
          return <button key={item.key} type="button" role="tab" aria-selected={active} title={item.hint} onClick={() => setTab(item.key)} className={active ? 'td-tab td-tab-active min-h-10 justify-center px-1 text-[12px]' : 'td-tab justify-center px-1 text-[12px]'}>
            {item.label}
            {item.key !== 'todas' && count > 0 && <span className={item.key === 'novos' ? 'min-w-[18px] rounded-full bg-tendi-magenta px-1.5 text-[10px] font-bold leading-[18px] text-white' : 'min-w-[18px] rounded-full bg-tendi-navy px-1.5 text-[10px] font-bold leading-[18px] text-white'}>{count}</span>}
          </button>;
        })}
      </div>

      <div className="mt-3 flex min-w-0 items-center gap-2">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-tendi-line bg-white px-3 transition hover:border-slate-300 focus-within:border-tendi-lilac focus-within:shadow-focus">
          <Search size={15} className="shrink-0 text-slate-400" />
          <input placeholder="Buscar nome ou telefone" value={search} onChange={e => setSearch(e.target.value)} className="min-w-0 w-full bg-transparent text-base sm:text-[13px] outline-none placeholder:text-slate-400" />
          {search && <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca" className="text-slate-400 hover:text-slate-600"><X size={14} /></button>}
        </label>
        <button type="button" onClick={() => setShowFilters(open => !open)} aria-expanded={showFilters} aria-label="Filtros" title="Filtros" className={filtersOn ? 'relative flex size-11 items-center justify-center rounded-xl bg-tendi-indigo text-white shadow-card' : 'relative flex size-10 items-center justify-center rounded-xl border border-tendi-line bg-white text-slate-500 transition hover:text-tendi-indigo'}><SlidersHorizontal size={15} /></button>
      </div>
      {/* Canais sempre visíveis: os botões quebram linha quando a coluna fica estreita. */}
      {channelsInUse.length > 1 && <div className="mt-3 min-w-0">
        <p className="mb-1.5 px-0.5 text-[11.5px] font-semibold uppercase tracking-[.08em] text-slate-500">Canais</p>
        <div role="group" aria-label="Filtrar por canal" className="flex min-w-0 flex-wrap items-center gap-2">
          <button type="button" onClick={() => setChannel('')} aria-pressed={!channel} className={!channel ? 'inline-flex h-9 max-w-full items-center gap-1.5 rounded-xl bg-tendi-indigo px-3 text-[13px] font-semibold text-white shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tendi-lilac focus-visible:ring-offset-2' : 'inline-flex h-9 max-w-full items-center gap-1.5 rounded-xl bg-white px-3 text-[13px] font-semibold text-slate-700 ring-1 ring-inset ring-tendi-line transition-colors hover:ring-tendi-lilac/50 hover:text-tendi-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tendi-lilac focus-visible:ring-offset-2'}>Todos<span className={!channel ? 'text-white/75' : 'text-slate-400'}>{conversations.length}</span></button>
          {channelsInUse.map(key => <button key={key} type="button" onClick={() => setChannel(current => current === key ? '' : key)} aria-pressed={channel === key} className={channel === key ? 'inline-flex h-9 max-w-full items-center gap-1.5 rounded-xl bg-tendi-indigo pl-1.5 pr-3 text-[13px] font-semibold text-white shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tendi-lilac focus-visible:ring-offset-2' : 'inline-flex h-9 max-w-full items-center gap-1.5 rounded-xl bg-white pl-1.5 pr-3 text-[13px] font-semibold text-slate-700 ring-1 ring-inset ring-tendi-line transition-colors hover:ring-tendi-lilac/50 hover:text-tendi-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tendi-lilac focus-visible:ring-offset-2'}><ChannelBadge channel={key} className="size-6 shrink-0" /><span className="truncate">{CHANNEL_INFO[key].label}</span><span className={channel === key ? 'shrink-0 text-white/75' : 'shrink-0 text-slate-400'}>{channelCount(key)}</span></button>)}
        </div>
      </div>}
      {showFilters && <div className="mt-2 animate-pop rounded-xl border border-tendi-line bg-tendi-haze/70 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-slate-700"><input type="checkbox" checked={unreadOnly} onChange={e => setUnreadOnly(e.target.checked)} className="size-4 accent-tendi-magenta" />Só não lidas</label>
          <label className="ml-auto inline-flex items-center gap-2 text-[13px] font-medium text-slate-700">Status
            <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className="h-9 rounded-lg border border-tendi-line bg-white px-2 text-[13px] text-slate-700 outline-none focus:border-tendi-lilac">{STATUS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
          </label>
        </div>
      </div>}
    </header>

    <div className="min-h-0 flex-1 overflow-y-auto border-t border-tendi-line/70 px-2 py-2">
      {filtered.map(item => {
        const selected = selectedId === item.id;
        const handoffWaitMinutes = item.ai_mode === 'handoff' && item.last_message_at ? Math.max(0, Math.floor((Date.now() - new Date(item.last_message_at).getTime()) / 60_000)) : null;
        const tags = conversationTags({ aiMode: item.ai_mode, contactTags: item.contacts?.tags, handoffWaitMinutes });
        const unread = item.unread_count > 0;
        const owner = item.assigned_to && item.assigned_to !== userId ? memberNames[item.assigned_to] : null;
        return <button key={item.id} type="button" onClick={() => onSelect(item.id)} className={selected ? 'relative mb-0.5 flex w-full gap-3 rounded-2xl bg-tendi-mist px-3 py-3.5 text-left ring-1 ring-inset ring-tendi-indigo/[.06]' : 'relative mb-0.5 flex w-full gap-3 rounded-2xl px-3 py-3.5 text-left transition hover:bg-tendi-haze'}>
          {selected && <span className="absolute inset-y-3 -left-2 w-[3px] rounded-r-full bg-tendi-magenta" />}
          <ContactAvatar contactId={item.contact_id} name={item.contacts?.full_name} className="size-11 rounded-full text-[12px]" channel={item.channel} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className={unread ? 'truncate text-[15px] font-semibold text-tendi-navy' : 'truncate text-[15px] font-medium text-slate-800'}>{item.contacts?.full_name ?? 'Contato'}</p>
              {item.teams && <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: `${item.teams.color}1F`, color: item.teams.color }}>{item.teams.name}</span>}
            </div>
            {tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{tags.slice(0, 3).map(tag => <span key={tag.label} className={`rounded px-1.5 py-[3px] text-[9.5px] font-bold uppercase leading-none tracking-wide ${tag.className}`}>{tag.label}</span>)}{tags.length > 3 && <span className="rounded bg-slate-200 px-1.5 py-[3px] text-[9.5px] font-bold leading-none text-slate-600">+{tags.length - 3}</span>}</div>}
            <div className="mt-1 flex items-center gap-2">
              <p className={unread ? 'min-w-0 flex-1 truncate text-[13.5px] font-medium text-tendi-indigo' : 'min-w-0 flex-1 truncate text-[13.5px] text-slate-600'}>{preview(item.id)}</p>
              <span className={unread ? 'shrink-0 text-[12px] font-semibold text-tendi-magenta' : 'shrink-0 text-[12px] text-slate-500'}>{relativeTime(item.last_message_at)}</span>
              {unread && <span className="flex min-w-[20px] shrink-0 items-center justify-center rounded-full bg-tendi-magenta px-1.5 text-[11px] font-bold leading-5 text-white shadow-[0_2px_6px_-2px_rgba(203,10,159,.6)]">{item.unread_count}</span>}
            </div>
            {owner && <p className="mt-1 text-[12px] text-slate-600">Com <b className="font-semibold text-slate-700">{owner}</b></p>}
          </div>
        </button>;
      })}
      {loading && !conversations.length && <div role="status" className="space-y-2 px-3 py-3" aria-label="Carregando conversas">{[0, 1, 2, 3, 4].map(index => <div key={index} className="flex animate-pulse items-center gap-3 rounded-2xl px-3 py-3"><span className="size-10 shrink-0 rounded-full bg-slate-200/80" /><span className="flex-1 space-y-2"><span className="block h-3 w-2/3 rounded bg-slate-200/80" /><span className="block h-2.5 w-1/2 rounded bg-slate-200/60" /></span></div>)}</div>}
      {!loading && !filtered.length && <div className="px-6 py-12 text-center"><div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-white text-tendi-lilac shadow-card ring-1 ring-tendi-line"><MessageCircle size={22} /></div><p className="mt-4 text-sm font-semibold text-tendi-navy">{activeTab === 'novos' ? 'Nenhuma conversa na fila' : activeTab === 'meus' ? 'Nenhuma conversa com você' : 'Nenhuma conversa encontrada'}</p><p className="mt-1 text-xs leading-5 text-slate-400">{activeTab === 'novos' ? 'Conversas sem responsável aparecem aqui.' : 'Troque de aba ou ajuste a busca.'}</p></div>}
    </div>
    <div className="flex items-center gap-2 border-t border-tendi-line/70 px-4 py-2.5 text-[10.5px] text-slate-400"><span className="size-1.5 rounded-full bg-emerald-500" />Atualização em tempo real</div>
  </>;
}
