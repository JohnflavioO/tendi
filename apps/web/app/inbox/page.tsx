'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, ArrowLeft, MessageCircle, Users, KanbanSquare, ChartNoAxesCombined,
  Settings, Inbox, Bot, ChevronDown, Phone, Info, Check, CheckCheck,
  Building2, X, RefreshCw, SlidersHorizontal, MoreHorizontal, Clock3, Menu, CircleCheck,
} from 'lucide-react';
import { ClosureDialog } from '@/components/inbox/closure-dialog';
import { createClient } from '@/lib/supabase/client';
import { MessageMedia } from '@/components/inbox/message-media';
import { ImageViewer, type ForwardTarget } from '@/components/inbox/image-viewer';
import { isViewableImage } from '@/lib/inbox-media';
import { Composer } from '@/components/inbox/composer';
import { ContactPanel } from '@/components/inbox/contact-panel';
import { ConversationList } from '@/components/inbox/conversation-list';
import { BrandLoader } from '@/components/brand-loader';
import { ContactAvatar } from '@/components/inbox/contact-avatar';
import { WorkspaceSidebar } from '@/components/workspace-sidebar';
import { NotificationBell } from '@/components/notification-bell';
import { EmptyState } from '@/components/ui';
import { OnboardingTour } from '@/components/onboarding-tour';
import { MobileTabBar } from '@/components/mobile-tab-bar';
import { WORKSPACE_NAV } from '@/components/workspace-shell';
import { useWorkspaceRole } from '@/lib/use-workspace-role';
import { clearWorkspace, isFresh, readWorkspace, writeWorkspace } from '@/lib/workspace-cache';
import { canAccessArea } from '@/lib/team';
import { provisionPendingWorkspace } from '@/lib/ensure-workspace';
import { rememberOrganization, requestedOrganizationId, resolveCurrentOrganization, withOrganization } from '@/lib/current-organization';
import { SupportBanner } from '@/components/support-banner';
import { ExternalAccessBanner } from '@/components/external-access-banner';
import { ExternalInviteNotice } from '@/components/external-invite-notice';
import { channelSupportsAi } from '@/lib/ai-agent';
import { mergeMessages, previewText, refreshMessages, statusLabel } from '@/lib/inbox-utils';
import { channelLabel } from '@/lib/channels';
import { playNotificationSound } from '@/lib/notification-sound';
import { planBadge, type PlanBadge } from '@/lib/complimentary';

type Org = { id: string; name: string; externalUntil?: string | null };
type Contact = { id: string; full_name: string; phone_e164: string | null; email: string | null; tags: string[]; opt_in: boolean };
type Team = { id: string; name: string; color: string };
type Conversation = { id: string; organization_id: string; contact_id: string; team_id: string | null; assigned_to: string | null; channel: string; status: string; unread_count: number; last_message_at: string | null; ai_mode?: 'off' | 'on' | 'handoff' | null; contacts: Contact | null; teams: Team | null };
type Message = { id: string; conversation_id: string; direction: 'inbound' | 'outbound' | 'internal'; message_type: string; body: string | null; created_at: string; delivery_status: string; sender_id: string | null; payload: Record<string, unknown> | null };

const time = (value?: string | null) => value ? new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
const initials = (value?: string | null) => (value || 'C').split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase();
// Prévia de uma conversa que ainda não tem nenhuma mensagem.
const emptyPreview = (channel?: string) => channel === 'webchat' ? 'Visitante ainda não escreveu' : 'Sem mensagens ainda';
const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';

// Registro do encerramento com classificação (gravado pelo banco ou pela IA) no histórico.
const isClosureMessage = (message: Message) => message.direction === 'internal' && (message.payload?.kind === 'closure' || message.payload?.kind === 'closure_rating');

// Quem enviou a mensagem (aparece em cima do balão): atendente, agente de IA ou celular da empresa.
function senderLabel(message: Message): { text: string; ai: boolean } | null {
  if (message.direction !== 'outbound') return null;
  const raw = message.payload && typeof message.payload === 'object' ? (message.payload as Record<string, unknown>).sender : null;
  const sender = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const name = typeof sender?.name === 'string' && sender.name.trim() ? sender.name.trim() : null;
  if (sender?.type === 'system') return { text: `${name ?? 'Mensagem automática'} · Automático`, ai: false };
  if (sender?.type === 'ai') return { text: `${name ?? 'Assistente'} · Agente de IA`, ai: true };
  if (sender?.type === 'phone' || (!sender && !message.sender_id)) return { text: 'Enviada pelo celular da empresa', ai: false };
  return { text: `${name ?? 'Atendente'} · Atendente`, ai: false };
}

function SenderTag({ message }: { message: Message }) {
  const label = senderLabel(message);
  if (!label) return null;
  return <p className={label.ai ? 'mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-[#FFC9EF]' : 'mb-2 text-[12.5px] font-semibold text-white/85'}>{label.ai && <Bot size={14} aria-hidden="true" />}{label.text}</p>;
}

// Liga/desliga a IA na conversa. 'handoff' = a IA pediu um atendente humano e parou de responder.
/** Chave da IA na conversa: parece (e funciona como) um interruptor, com a ação escrita ao lado. */
function AiSwitch({ on, tone }: { on: boolean; tone: 'magenta' | 'amber' | 'off' }) {
  const track = on ? (tone === 'amber' ? 'bg-amber-500' : 'bg-tendi-magenta') : 'bg-slate-300';
  return <span aria-hidden="true" className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition ${track}`}><span className={`absolute size-3.5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[15px]' : 'translate-x-[2px]'}`} /></span>;
}

// Liga/desliga a IA na conversa. 'handoff' = a IA pediu um atendente humano e parou de responder.
function AiControl({ mode, agentName, saving, onChange }: { mode: string; agentName: string; saving: boolean; onChange: (mode: 'on' | 'off') => void }) {
  const base = 'group inline-flex items-center gap-2 rounded-full py-1.5 pl-2.5 pr-1.5 text-[12.5px] font-semibold shadow-[0_1px_2px_rgba(20,22,58,.08)] ring-1 ring-inset transition hover:-translate-y-px hover:shadow-card active:translate-y-0 disabled:opacity-50';
  const action = 'rounded-full px-2.5 py-1 text-[12px] font-bold transition';
  if (mode === 'on') return <button type="button" role="switch" aria-checked="true" disabled={saving} onClick={() => onChange('off')} title="A IA está respondendo esta conversa. Clique para desligar e assumir o atendimento." className={`${base} bg-tendi-blush text-[#8A0670] ring-tendi-magenta/30 hover:bg-[#F8D9EF]`}>
    <Bot size={15} className="text-tendi-magenta" />{agentName} respondendo
    <AiSwitch on tone="magenta" />
    <span className={`${action} bg-tendi-magenta text-white group-hover:bg-[#B70A90]`}>Desligar IA</span>
  </button>;
  if (mode === 'handoff') return <button type="button" role="switch" aria-checked="false" disabled={saving} onClick={() => onChange('on')} title="A IA pediu um atendente. Responda o cliente ou devolva a conversa para a IA." className={`${base} bg-amber-50 text-amber-800 ring-amber-600/30 hover:bg-amber-100`}>
    <Bot size={15} className="text-amber-600" />IA pediu um atendente
    <AiSwitch on={false} tone="amber" />
    <span className={`${action} bg-amber-500 text-white group-hover:bg-amber-600`}>Devolver para a IA</span>
  </button>;
  return <button type="button" role="switch" aria-checked="false" disabled={saving} onClick={() => onChange('on')} title="Deixar o agente de IA responder esta conversa." className={`${base} bg-white text-slate-600 ring-tendi-line hover:ring-tendi-magenta/40`}>
    <Bot size={15} className="text-slate-400 group-hover:text-tendi-magenta" />IA desligada
    <AiSwitch on={false} tone="off" />
    <span className={`${action} bg-tendi-indigo text-white group-hover:bg-tendi-deep`}>Ligar IA</span>
  </button>;
}

export default function InboxPage() {
  const supabase = createClient() as any;
  const [userId, setUserId] = useState('');
  const [organizations, setOrganizations] = useState<Org[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [badge, setBadge] = useState<PlanBadge | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [connectedChannels, setConnectedChannels] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedId, setSelectedId] = useState('');
  // Celular/tablet: o menu lateral abre como gaveta pelo botão da barra superior.
  const [menuOpen, setMenuOpen] = useState(false);
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  // Conversa cujo histórico já voltou do banco (até lá, 'Carregando…' em vez de 'Ainda sem mensagens').
  const [threadLoadedId, setThreadLoadedId] = useState('');
  const [error, setError] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [viewerImageId, setViewerImageId] = useState('');
  const { role, superAdmin, supportUntil, externalUntil } = useWorkspaceRole(organizationId);
  const external = Boolean(externalUntil);
  useEffect(() => { if (external && organizationId) void supabase.rpc('log_external_access_entry', { p_organization_id: organizationId }); }, [external, organizationId, supabase]);
  const leaveExpired = useCallback(() => { clearWorkspace(); window.location.replace('/inbox'); }, []);
  const nav = WORKSPACE_NAV.filter(item => role === undefined ? item.area === 'inbox' : canAccessArea(role, false, item.area, external)).map(item => [item.label, item.icon, withOrganization(item.href, organizationId), item.area] as const);
  const [agent, setAgent] = useState<{ name: string; is_enabled: boolean } | null>(null);
  const [aiSaving, setAiSaving] = useState(false);
  // Encerramento com classificação (opção da empresa em Configurações) e a janela aberta.
  const [closureEnabled, setClosureEnabled] = useState(false);
  const [closingId, setClosingId] = useState('');
  const selectedRef = useRef('');
  // Rolagem da conversa: começa no fim e mostra a seta para descer quando a pessoa sobe.
  const threadRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const lastCountRef = useRef(0);
  const [atBottom, setAtBottom] = useState(true);
  const [newSince, setNewSince] = useState(0);

  // Selo do plano ao lado da logo (o Inbox desenha o próprio menu lateral).
  useEffect(() => {
    if (!organizationId) { setBadge(null); return; }
    let active = true;
    void (async () => {
      const { data } = await (createClient() as any).from('organizations')
        .select('plan_code,status,complimentary_since,complimentary_until').eq('id', organizationId).maybeSingle();
      if (active) setBadge(planBadge(data));
    })();
    return () => { active = false; };
  }, [organizationId]);
  const scrollToBottom = useCallback((smooth = true) => {
    const element = threadRef.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);
  const onThreadScroll = () => {
    const element = threadRef.current;
    if (!element) return;
    const near = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
    atBottomRef.current = near;
    setAtBottom(near);
    if (near) setNewSince(0);
  };

  const loadOrganizations = useCallback(async () => {
    // Sessão salva no navegador (sem ida à rede); o servidor valida o login a cada carregamento completo.
    const { data: sessionData } = await supabase.auth.getSession();
    const sessionUser = sessionData.session?.user;
    if (!sessionUser) { clearWorkspace(); window.location.assign('/login'); return; }
    setUserId(sessionUser.id);
    // Veio de outra tela do menu: as empresas já estão na memória da aba, sem consultar de novo.
    const cached = readWorkspace(requestedOrganizationId());
    if (cached && cached.userId === sessionUser.id && cached.organization && cached.organizations.length && isFresh(cached)) {
      setOrganizations(cached.organizations);
      setOrganizationId(current => current || cached.organization!.id);
      setLoading(false);
      return;
    }
    const auth = { user: sessionUser };
    // O Inbox só lista empresas em que a pessoa trabalha: vínculo ativo ou acesso de suporte liberado
    // pelo cliente. O Super Admin enxerga o cadastro de todas, mas não entra nos atendimentos delas.
    const requestedId = requestedOrganizationId();
    let preferredId = '';
    const workOrganizations = async (): Promise<Org[]> => {
      const resolved = await resolveCurrentOrganization<Org>(supabase, auth.user.id, 'id,name', requestedId);
      preferredId = resolved.organization?.id ?? '';
      const externalUntil = new Map(resolved.external.map(session => [session.organizationId, session.expiresAt]));
      return resolved.accessible.map(org => ({ ...org, externalUntil: externalUntil.get(org.id) ?? null }));
    };
    let list = await workOrganizations();
    const requestedWithoutAccess = Boolean(requestedId) && !list.some(org => org.id === requestedId);
    if (!list.length || requestedWithoutAccess) {
      const { data: platformAdmin } = await supabase.from('platform_admins').select('user_id').eq('user_id', auth.user.id).maybeSingle();
      // Super Admin abrindo a empresa de um cliente sem acesso liberado: vai para a ficha dela no Console.
      if (platformAdmin && (requestedWithoutAccess || !list.length)) { window.location.replace(requestedWithoutAccess ? `/admin/organizations/${requestedId}` : '/admin'); return; }
      // Conta confirmada sem empresa: conclui a criação do workspace iniciada no cadastro.
      if (!list.length && await provisionPendingWorkspace(supabase, auth.user)) list = await workOrganizations();
      // Conta criada por um convite de acesso externo (sem empresa própria): leva para aceitar.
      if (!list.length) {
        const { data: pendingInvite } = await supabase.rpc('has_pending_external_invite');
        if (pendingInvite === true) { window.location.replace('/convites-externos'); return; }
      }
    }
    setOrganizations(list);
    const requestedOrganization = requestedId && list.some(org => org.id === requestedId) ? requestedId : '';
    // Sem ?organization= no endereço: a última empresa aberta (ex.: voltando de Plano e assinatura).
    const chosen = requestedOrganization || (list.some(org => org.id === preferredId) ? preferredId : '') || list[0]?.id || '';
    setOrganizationId(current => current || chosen);
    setLoading(false);
    // Guarda para as próximas telas do menu (o papel entra pelo useWorkspaceRole).
    const chosenOrg = list.find(org => org.id === chosen);
    const previous = readWorkspace(chosen);
    if (chosenOrg) writeWorkspace({
      userId: auth.user.id, organization: chosenOrg, organizations: list,
      role: previous?.role ?? null, superAdmin: previous?.superAdmin ?? false, supportUntil: previous?.supportUntil ?? null,
      roleCheckedAt: previous?.userId === auth.user.id ? previous?.roleCheckedAt : undefined,
    });
  }, [supabase]);

  const loadInbox = useCallback(async () => {
    if (!organizationId) { setConversations([]); setMessages([]); return; }
    setError('');
    const { data, error: conversationError } = await supabase
      .from('conversations')
      .select('id,organization_id,contact_id,team_id,assigned_to,channel,status,unread_count,last_message_at,ai_mode,contacts(id,full_name,phone_e164,email,tags,opt_in),teams(id,name,color)')
      .eq('organization_id', organizationId)
      .order('last_message_at', { ascending: false, nullsFirst: false });
    if (conversationError) throw conversationError;
    const rows = (data ?? []) as unknown as Conversation[];
    setConversations(rows);
    // Canais conectados (para o filtro mostrar, por exemplo, o Instagram antes da primeira conversa).
    void supabase.from('channel_connections').select('channel').eq('organization_id', organizationId).eq('status', 'connected')
      .then(({ data: channels }: { data: Array<{ channel: string }> | null }) => setConnectedChannels([...new Set((channels ?? []).map(row => row.channel))]));
    // Link vindo do CRM/Contatos: /inbox?conversation=<id> ou /inbox?contact=<id> (só na primeira abertura).
    const params = new URLSearchParams(window.location.search);
    const wantedConversation = params.get('conversation');
    const wantedContact = params.get('contact');
    const fromLink = !selectedRef.current ? (rows.find(row => row.id === wantedConversation) ?? rows.find(row => row.contact_id === wantedContact)) : undefined;
    const nextSelected = selectedRef.current && rows.some(row => row.id === selectedRef.current) ? selectedRef.current : (fromLink?.id ?? (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches ? '' : rows[0]?.id ?? ''));
    selectedRef.current = nextSelected;
    setSelectedId(nextSelected);
    const ids = rows.map(row => row.id);
    if (!ids.length) { setMessages([]); return; }
    // Prévias da lista: a última mensagem de CADA conversa (antes eram as 300 mais recentes do
    // workspace, e uma conversa movimentada deixava as outras sem prévia). Conversa aberta: até 500.
    const columns = 'id,conversation_id,direction,message_type,body,created_at,delivery_status,sender_id,payload';
    const [recent, thread] = await Promise.all([
      supabase.from('conversations').select(`id,last:messages(${columns})`).in('id', ids)
        .order('created_at', { referencedTable: 'messages', ascending: false }).limit(1, { referencedTable: 'messages' }),
      nextSelected ? supabase.from('messages').select(columns).eq('conversation_id', nextSelected).order('created_at', { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
    ]);
    if (recent.error) throw recent.error;
    if (thread.error) throw thread.error;
    const latest = ((recent.data ?? []) as Array<{ last: Message[] | null }>).flatMap(row => row.last ?? []);
    setMessages(current => refreshMessages(current, ids, latest, (thread.data ?? []) as Message[]));
    if (nextSelected) setThreadLoadedId(nextSelected);
  }, [organizationId, supabase]);

  // Troca de empresa no menu: a próxima tela aberta sem ?organization= continua nela.
  useEffect(() => { if (userId && organizationId) rememberOrganization(userId, organizationId); }, [userId, organizationId]);
  useEffect(() => { void loadOrganizations().catch(err => { setError(err.message); setLoading(false); }); }, [loadOrganizations]);
  // Até a primeira resposta da empresa, a lista diz "Carregando…" (antes aparecia "0 conversas").
  const [inboxReady, setInboxReady] = useState(false);
  useEffect(() => {
    if (!organizationId) return;
    setInboxReady(false);
    void loadInbox().catch(err => setError(err.message)).finally(() => setInboxReady(true));
  }, [organizationId, loadInbox]);
  // Agente de IA da empresa (liberado pelo Super Admin). Sem agente liberado, o controle de IA não aparece.
  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    void supabase.from('ai_agents').select('name,is_enabled').eq('organization_id', organizationId).maybeSingle()
      .then(({ data }: any) => { if (active) setAgent(data ? { name: data.name, is_enabled: Boolean(data.is_enabled) } : null); });
    return () => { active = false; };
  }, [organizationId, supabase]);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    setClosureEnabled(false);
    void supabase.from('organizations').select('closure_classification_enabled').eq('id', organizationId).maybeSingle()
      .then(({ data }: any) => { if (active) setClosureEnabled(Boolean(data?.closure_classification_enabled)); });
    return () => { active = false; };
  }, [organizationId, supabase]);

  async function setAiMode(conversation: Conversation, mode: 'on' | 'off') {
    setAiSaving(true);
    const { error: updateError } = await supabase.from('conversations').update({ ai_mode: mode }).eq('id', conversation.id).eq('organization_id', conversation.organization_id);
    setAiSaving(false);
    if (updateError) { setError(updateError.message); return; }
    setConversations(current => current.map(item => item.id === conversation.id ? { ...item, ai_mode: mode } : item));
  }
  useEffect(() => {
    if (!organizationId) return;
    const channel = supabase.channel(`tendi-inbox-${organizationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `organization_id=eq.${organizationId}` }, (payload: { eventType: string; new: { direction?: string } | null }) => {
        if (payload.eventType === 'INSERT' && payload.new?.direction === 'inbound') playNotificationSound();
        void loadInbox();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations', filter: `organization_id=eq.${organizationId}` }, () => { void loadInbox(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [organizationId, loadInbox, supabase]);

  // Título da aba com o total de não lidas: dá pra notar mensagem nova mesmo com outra aba em foco.
  useEffect(() => {
    const unread = conversations.filter(item => item.unread_count > 0).length;
    document.title = unread > 0 ? `(${unread}) Inbox · TendiDesk` : 'TendiDesk — Atendimento e CRM';
  }, [conversations]);

  useEffect(() => { selectedRef.current = selectedId; }, [selectedId]);
  // Ao abrir uma conversa, carrega o histórico dela.
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setThreadLoadedId(current => current === selectedId ? current : '');
    void supabase.from('messages').select('id,conversation_id,direction,message_type,body,created_at,delivery_status,sender_id,payload')
      .eq('conversation_id', selectedId).order('created_at', { ascending: false }).limit(500)
      .then(({ data, error: threadError }: any) => {
        if (!active) return;
        setThreadLoadedId(selectedId);
        if (threadError) { setError(threadError.message); return; }
        setMessages(current => mergeMessages(current, (data ?? []) as Message[]));
      });
    return () => { active = false; };
  }, [selectedId, supabase]);
  useEffect(() => {
    const update = () => setTabVisible(document.visibilityState === 'visible');
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  // Conversa aberta com a aba visível = lida.
  useEffect(() => {
    const target = conversations.find(item => item.id === selectedId);
    if (!target || target.unread_count === 0 || !tabVisible) return;
    setConversations(current => current.map(item => item.id === target.id ? { ...item, unread_count: 0 } : item));
    // O Supabase só envia a consulta quando há um .then()/await: um "void" sozinho não grava nada.
    void supabase.from('conversations').update({ unread_count: 0 }).eq('id', target.id).eq('organization_id', target.organization_id).then(() => undefined);
  }, [conversations, selectedId, tabVisible, supabase]);

  useEffect(() => { lastCountRef.current = 0; atBottomRef.current = true; setAtBottom(true); setNewSince(0); setViewerImageId(''); }, [selectedId]);
  const threadLength = messages.filter(message => message.conversation_id === selectedId).length;
  useEffect(() => {
    const previous = lastCountRef.current;
    lastCountRef.current = threadLength;
    if (!threadLength) return;
    if (previous === 0 || atBottomRef.current) requestAnimationFrame(() => scrollToBottom(previous !== 0));
    else if (threadLength > previous) setNewSince(count => count + (threadLength - previous));
  }, [threadLength, selectedId, scrollToBottom]);
  // Nomes de quem está com cada conversa (aba "Outros").
  useEffect(() => {
    const ids = [...new Set(conversations.map(item => item.assigned_to).filter((id): id is string => Boolean(id)))].filter(id => !memberNames[id]);
    if (!ids.length) return;
    void supabase.from('profiles').select('id,full_name,email').in('id', ids).then(({ data }: any) => {
      const next: Record<string, string> = {};
      for (const row of (data ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>) next[row.id] = (row.full_name || row.email?.split('@')[0] || 'Atendente').split(' ')[0]!;
      setMemberNames(current => ({ ...current, ...next }));
    });
  }, [conversations, memberNames, supabase]);

  const selected = conversations.find(item => item.id === selectedId) ?? null;
  const contact = selected?.contacts ?? null;
  const thread = messages.filter(message => message.conversation_id === selectedId);
  const threadLoading = !thread.length && threadLoadedId !== selectedId;
  // Visualizador de imagens: fotos e figurinhas da conversa aberta e conversas para encaminhar.
  const viewerImages = thread.filter(isViewableImage);
  const viewerSenderName = (image: { id: string }) => {
    const message = thread.find(item => item.id === image.id);
    if (!message || message.direction === 'inbound') return contact?.full_name ?? 'Contato';
    return senderLabel(message)?.text ?? 'Equipe';
  };
  const forwardTargets: ForwardTarget[] = conversations
    .filter(item => item.channel === 'whatsapp' && item.contacts?.phone_e164)
    .map(item => ({ id: item.id, name: item.contacts?.full_name || item.contacts?.phone_e164 || 'Contato', phone: item.contacts?.phone_e164 ?? null }));
  const latestMessage = (conversationId: string) => { const rows = messages.filter(message => message.conversation_id === conversationId); return rows[rows.length - 1]; };

  if (loading) return <main className="grid min-h-screen place-items-center bg-tendi-haze text-tendi-indigo"><BrandLoader size={56} /></main>;
  if (!organizations.length) return <main className="grid min-h-screen place-items-center bg-tendi-haze p-6"><div className="max-w-md rounded-3xl border border-tendi-line bg-white p-8 text-center shadow-card"><Building2 className="mx-auto text-tendi-magenta" size={34}/><h1 className="mt-4 text-xl font-semibold tracking-tight text-tendi-navy">Nenhuma empresa vinculada</h1><p className="mt-2 text-sm leading-6 text-slate-500">Sua conta ainda não pertence a uma organização. Peça ao Super Admin para criar uma empresa e associar seu usuário.</p>{error&&<p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Não foi possível criar seu workspace: {error}</p>}<form action="/auth/signout" method="post"><button className="mt-5 td-btn td-btn-teal">Sair</button></form></div></main>;

  const supportOrganization = organizations.find(org => org.id === organizationId);


  const unreadCount = conversations.filter(item => item.unread_count > 0).length;
  const sidebar = (mobile: boolean) => <WorkspaceSidebar
    homeHref={withOrganization('/inbox', organizationId)}
    organizationId={organizationId}
    organizationName={supportOrganization?.name}
    planBadge={badge}
    organizations={organizations}
    externalUntil={externalUntil}
    onSwitch={setOrganizationId}
    items={nav.map(([label, icon, href, area]) => ({ label, icon, href, area, active: area === 'inbox', badge: area === 'inbox' ? unreadCount : undefined }))}
    role={role}
    superAdmin={superAdmin}
    onNavigate={() => setMenuOpen(false)}
    onClose={mobile ? () => setMenuOpen(false) : undefined}
  />;

  return <div className="flex h-[100dvh] flex-col bg-white pt-[env(safe-area-inset-top)] lg:min-h-[620px]">
    {supportOrganization && <SupportBanner organizationId={supportOrganization.id} organizationName={supportOrganization.name} supportUntil={supportUntil}/>}
    {supportOrganization && <ExternalAccessBanner organizationName={supportOrganization.name} role={role} externalUntil={externalUntil} onExpired={leaveExpired}/>}
    <ExternalInviteNotice/>
    {menuOpen && <div className="fixed inset-0 z-40 flex lg:hidden"><button aria-label="Fechar menu" className="absolute inset-0 bg-tendi-night/50 backdrop-blur-[2px]" onClick={()=>setMenuOpen(false)}/><div className="relative z-10 flex h-full animate-pop shadow-pop">{sidebar(true)}</div></div>}
    <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-tendi-haze text-slate-800">
    <div className="hidden lg:flex">{sidebar(false)}</div>
    <OnboardingTour organizationId={organizationId} role={role} superAdmin={superAdmin}/>

    <section className={selectedId ? "hidden w-full shrink-0 flex-col border-r border-tendi-line/80 bg-white md:flex md:w-[350px]" : "flex w-full shrink-0 flex-col border-r border-tendi-line/80 bg-white md:w-[350px]"}>
      <ConversationList loading={!inboxReady} conversations={conversations} userId={userId} selectedId={selectedId} onSelect={setSelectedId} onRefresh={()=>void loadInbox()} preview={id=>previewText(latestMessage(id),emptyPreview(conversations.find(item=>item.id===id)?.channel))} memberNames={memberNames} connectedChannels={connectedChannels}/>
    </section>

    <section className={selectedId ? "flex min-w-0 flex-1 flex-col bg-tendi-haze" : "hidden min-w-0 flex-1 flex-col bg-tendi-haze md:flex"}>
      <header className="flex min-h-[60px] items-center justify-between gap-2 border-b border-tendi-line/80 bg-white px-2 md:min-h-[72px] md:px-5"><div className="flex min-w-0 items-center gap-2 md:gap-3">{selected&&<button onClick={()=>setSelectedId("")} className="td-icon-btn size-10 text-tendi-indigo md:hidden" aria-label="Voltar para conversas" title="Voltar para conversas"><ArrowLeft size={20}/></button>}<ContactAvatar contactId={selected?.contact_id} name={contact?.full_name} channel={selected?.channel} className="size-10 rounded-full text-xs ring-2 ring-white shadow-card"/><div className="min-w-0"><p className="truncate text-[14.5px] font-semibold tracking-tight text-tendi-navy">{contact?.full_name??'Selecione uma conversa'}</p><p className="mt-0.5 truncate text-[11.5px] text-slate-400">{selected?(<>{channelLabel(selected.channel)} · {selected.teams?.name??'Sem setor'}</>):'Sua central de relacionamento'}</p></div></div>
        <div className="flex items-center gap-1.5"><NotificationBell organizationId={organizationId} />{selected?.contacts?.phone_e164?<a href={`tel:${selected.contacts.phone_e164}`} className="inline-flex size-9 items-center justify-center rounded-xl bg-tendi-tealsoft text-tendi-teal ring-1 ring-inset ring-tendi-teal/15 transition hover:bg-tendi-teal hover:text-white" title="Ligar" aria-label="Ligar para o contato"><Phone size={17}/></a>:<span className="td-icon-btn cursor-not-allowed opacity-40 hover:bg-transparent hover:text-slate-400" title="Contato sem telefone"><Phone size={17}/></span>}<button onClick={()=>setShowDetails(!showDetails)} className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold ring-1 ring-inset transition md:px-3 ${showDetails&&selected?'bg-tendi-indigo text-white ring-tendi-indigo hover:bg-tendi-deep':'bg-tendi-mist text-tendi-indigo ring-tendi-indigo/15 hover:bg-tendi-indigo hover:text-white'}`} title="Detalhes do contato" aria-label="Detalhes do contato" aria-pressed={showDetails&&Boolean(selected)}><Info size={17}/><span className="hidden md:inline">Detalhes do contato</span></button><div className="relative"><button onClick={()=>setConversationMenuOpen(v=>!v)} aria-label="Mais opções da conversa" aria-expanded={conversationMenuOpen} className={`td-icon-btn ${conversationMenuOpen?'bg-tendi-mist text-tendi-indigo':''}`} title="Mais opções"><MoreHorizontal size={18}/></button>{conversationMenuOpen&&<><button aria-label="Fechar opções" className="fixed inset-0 z-20 cursor-default" onClick={()=>setConversationMenuOpen(false)}/><div className="absolute right-0 top-11 z-30 w-56 animate-pop rounded-2xl border border-tendi-line bg-white p-1.5 shadow-pop">{[['Abrir contatos','/contatos'],['Abrir CRM','/crm'],['Configurações','/configuracoes']].map(([label,href])=><Link key={href} href={withOrganization(href!,organizationId)} className="block rounded-lg px-3 py-2 text-[13px] text-slate-600 transition hover:bg-tendi-haze hover:text-tendi-navy">{label}</Link>)}<button onClick={()=>window.location.reload()} className="w-full rounded-lg px-3 py-2 text-left text-[13px] text-slate-600 transition hover:bg-tendi-haze hover:text-tendi-navy">Atualizar Inbox</button><a href="mailto:suporte@tendidesk.com.br" className="block rounded-lg px-3 py-2 text-[13px] text-slate-600 transition hover:bg-tendi-haze hover:text-tendi-navy">Ajuda e suporte</a></div></>}</div></div>
      </header>
      {selected?<><div className="flex items-center justify-between gap-2 border-b border-tendi-line/70 bg-white/90 px-3 py-2.5 backdrop-blur md:px-5"><div className="flex min-w-0 flex-wrap items-center gap-2.5"><span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[12.5px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/25"><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60"/><span className="relative inline-flex size-2 rounded-full bg-emerald-500"/></span>{statusLabel(selected.status)}</span>{agent?.is_enabled&&channelSupportsAi(selected.channel)&&<AiControl mode={selected.ai_mode??'off'} agentName={agent.name} saving={aiSaving} onChange={mode=>void setAiMode(selected,mode)}/>}</div><div className="flex shrink-0 items-center gap-3"><div className="hidden items-center gap-1.5 text-[12px] font-medium text-slate-500 lg:flex"><Clock3 size={14}/> Última atividade {time(selected.last_message_at)||'—'}</div>{closureEnabled&&selected.status!=='closed'&&<button type="button" onClick={()=>setClosingId(selected.id)} className="td-btn td-btn-teal h-9 px-3 text-[13px]"><CircleCheck size={15}/>Encerrar atendimento</button>}</div></div>
        <div className="relative min-h-0 flex-1"><div ref={threadRef} onScroll={onThreadScroll} className="h-full space-y-4 overflow-y-auto overscroll-contain bg-[radial-gradient(#E4E6F1_1px,transparent_1px)] [background-size:20px_20px] px-3 py-5 md:space-y-5 md:px-8 md:py-7">{thread.length?thread.map(message=>{const ai=senderLabel(message)?.ai;return <div key={message.id} className={message.direction==='inbound'?'flex justify-start':'flex justify-end'}><div className={isClosureMessage(message)?'max-w-[86%] md:max-w-[72%] rounded-2xl border border-teal-200 bg-tendi-tealsoft px-4 py-3 text-tendi-teal shadow-card':message.direction==='internal'?'max-w-[86%] md:max-w-[72%] rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 shadow-card':message.direction==='inbound'?'max-w-[86%] md:max-w-[72%] rounded-[18px] rounded-tl-md border border-tendi-line/70 bg-white px-4 py-3 text-[15px] leading-[1.55] md:px-5 md:text-base text-slate-700 shadow-card':ai?'max-w-[86%] md:max-w-[72%] rounded-[18px] rounded-tr-md bg-gradient-to-br from-[#2F316B] via-[#2C2D66] to-[#4A2470] px-4 py-3 text-[15px] leading-[1.55] md:px-5 md:text-base text-white shadow-[0_10px_24px_-12px_rgba(74,36,112,.55)]':'max-w-[86%] md:max-w-[72%] rounded-[18px] rounded-tr-md bg-tendi-indigo px-4 py-3 text-[15px] leading-[1.55] md:px-5 md:text-base text-white shadow-[0_10px_24px_-12px_rgba(47,49,107,.55)]'}>{isClosureMessage(message)?<p className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wide text-tendi-teal"><CircleCheck size={13}/>{message.payload?.kind==='closure_rating'?'Avaliação do cliente':'Atendimento encerrado'}</p>:message.direction==='internal'&&<p className="mb-1.5 text-[11.5px] font-bold uppercase tracking-wide text-amber-800">Nota interna</p>}<SenderTag message={message}/><MessageMedia message={message} onOpenImage={()=>setViewerImageId(message.id)}/><div className={message.direction==='outbound'?'mt-2 flex items-center justify-end gap-1 text-[12px] font-medium text-white/80':'mt-2 flex items-center justify-end gap-1 text-[12px] font-medium text-slate-500'}>{time(message.created_at)}{message.direction==='outbound'&&(message.delivery_status==='failed'?<span className="font-semibold text-rose-200">Falha ao enviar</span>:message.delivery_status==='queued'?<Clock3 size={13} aria-label="Na fila"/>:message.delivery_status==='read'?<CheckCheck size={13} className="text-sky-300" aria-label="Lida"/>:message.delivery_status==='delivered'?<CheckCheck size={13} aria-label="Entregue"/>:<Check size={13} aria-label="Enviada"/>)}</div></div></div>;}):threadLoading?<div role="status" className="grid h-full place-items-center text-sm text-slate-400"><span className="flex items-center gap-2"><BrandLoader size={28} />Carregando mensagens…</span></div>:<div className="grid h-full place-items-center"><EmptyState icon={MessageCircle} title="Ainda sem mensagens" description={selected.channel==='webchat'?'O visitante abriu o chat do site, mas ainda não escreveu. Quando ele mandar a primeira mensagem, ela aparece aqui.':'Esta conversa foi aberta, mas ninguém escreveu ainda. Quando o cliente mandar uma mensagem, ou você responder pelo campo abaixo, o histórico aparece aqui.'}/></div>}</div>
        {!atBottom&&<button type="button" onClick={()=>{scrollToBottom();setNewSince(0);}} aria-label="Ir para a última mensagem" title="Ir para a última mensagem" className="absolute bottom-4 right-5 flex size-11 items-center justify-center rounded-full border border-tendi-line bg-white text-tendi-navy shadow-pop transition hover:-translate-y-0.5 hover:bg-tendi-haze md:right-8"><ChevronDown size={20}/>{newSince>0&&<span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-tendi-magenta px-1.5 text-[11px] font-bold leading-5 text-white ring-2 ring-white">{newSince}</span>}</button>}</div>
        <Composer conversation={selected} onSent={()=>loadInbox()} onError={setError}/>
      </>:<div className="grid flex-1 place-items-center bg-[radial-gradient(#E4E6F1_1px,transparent_1px)] p-8 [background-size:20px_20px]"><EmptyState icon={MessageCircle} title="Seu atendimento começa aqui" description="Selecione uma conversa na lista para ver o histórico e continuar o relacionamento."/></div>}
      {error&&<div className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</div>}
    </section>

    {viewerImageId&&viewerImages.some(image=>image.id===viewerImageId)&&<ImageViewer images={viewerImages} startId={viewerImageId} senderName={viewerSenderName} targets={forwardTargets} onClose={()=>setViewerImageId('')} onForwarded={()=>{void loadInbox().catch(err=>setError(err.message));}}/>}

    {showDetails&&selected&&<aside className="hidden w-[280px] shrink-0 overflow-y-auto border-l border-tendi-line/80 bg-white xl:block"><ContactPanel conversation={selected} userId={userId} onRequestClose={closureEnabled?()=>setClosingId(selected.id):undefined} onChanged={()=>{void loadInbox().catch(err=>setError(err.message));}} onClose={()=>setShowDetails(false)}/></aside>}
    {/* Celular e tablet: os detalhes do contato abrem por cima da conversa. */}
    {showDetails&&selected&&<div className="fixed inset-0 z-40 flex justify-end xl:hidden"><button aria-label="Fechar detalhes" className="absolute inset-0 bg-tendi-night/50 backdrop-blur-[2px]" onClick={()=>setShowDetails(false)}/><aside className="relative z-10 h-[100dvh] w-full max-w-[420px] overflow-x-hidden overflow-y-auto overscroll-contain rounded-l-2xl bg-white pb-[max(env(safe-area-inset-bottom),16px)] pt-[env(safe-area-inset-top)] shadow-pop"><ContactPanel conversation={selected} userId={userId} onRequestClose={closureEnabled?()=>setClosingId(selected.id):undefined} onChanged={()=>{void loadInbox().catch(err=>setError(err.message));}} onClose={()=>setShowDetails(false)}/></aside></div>}
    {closingId&&<ClosureDialog conversationId={closingId} customerName={conversations.find(item=>item.id===closingId)?.contacts?.full_name||'Cliente'} onClose={()=>setClosingId('')} onClosed={()=>{setClosingId('');void loadInbox().catch(err=>setError(err.message));}}/>}
    </main>
    {/* Celular/tablet: navegação inferior; some com uma conversa aberta no celular (a conversa usa a tela toda). */}
    <MobileTabBar pathname="/inbox" organizationId={organizationId} role={role} superAdmin={superAdmin} onMenu={()=>setMenuOpen(true)} badge={conversations.filter(item=>item.unread_count>0).length} className={selectedId ? 'hidden md:block' : ''}/>
  </div>;
}
