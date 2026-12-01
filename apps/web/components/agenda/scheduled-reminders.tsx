'use client';

import { useEffect, useMemo, useState } from 'react';
import { BellPlus, Calendar, Check, History, Loader2, Pencil, Search, Tag, Trash2, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

type Recipient = 'me' | 'client' | 'team';
type Channel = 'push' | 'whatsapp' | 'both';
type Choice = { id: string; label: string };
type Reminder = { id: string; title: string; message: string; recipient_type: Recipient; recipient_user_id: string | null; contact_id: string | null; channel: Channel; scheduled_at: string; status: string; push_status: string; whatsapp_status: string; last_error: string | null };

const NAME_TOKEN = /\{\{?\s*nome\s*\}?\}/gi;
/** Troca {nome} pelo primeiro nome do cliente; fora do destinatário "cliente" o texto não muda. */
function personalize(text: string, firstName: string): string {
  return text.replace(NAME_TOKEN, firstName);
}
function firstNameOf(label: string): string {
  return label.trim().split(/\s+/)[0] || 'cliente';
}

const sectionLabel = 'flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-tendi-indigo/80';
const fieldLabel = 'min-w-0 text-xs font-semibold text-slate-600';

export function ScheduledRemindersCard({ organizationId }: { organizationId: string }) {
  const supabase = useMemo(() => createClient() as any, []);
  const [recipient, setRecipient] = useState<Recipient>('me');
  const [channel, setChannel] = useState<Channel>('push');
  const [recipientId, setRecipientId] = useState(''); // destinatário único: "para mim" / equipe
  const [contactIds, setContactIds] = useState<string[]>([]); // destinatário(s): cliente(s)
  const [contactQuery, setContactQuery] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [when, setWhen] = useState('');
  const [contacts, setContacts] = useState<Choice[]>([]);
  const [whatsAppEligible, setWhatsAppEligible] = useState<Set<string>>(new Set());
  const [whatsAppConnected, setWhatsAppConnected] = useState(false);
  const [team, setTeam] = useState<Choice[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState('');
  const [notice, setNotice] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('reminder');
    if (id && /^[0-9a-f-]{36}$/i.test(id)) setHighlightId(id);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      const [c, members, r, connection] = await Promise.all([
        supabase.from('contacts').select('id,full_name,phone_e164,opt_in').eq('organization_id', organizationId).order('full_name').limit(200),
        supabase.from('organization_memberships').select('user_id').eq('organization_id', organizationId).eq('status', 'active').limit(100),
        supabase.from('scheduled_reminders').select('id,title,message,recipient_type,recipient_user_id,contact_id,channel,scheduled_at,status,push_status,whatsapp_status,last_error').eq('organization_id', organizationId).order('scheduled_at', { ascending: true }).limit(30),
        supabase.from('channel_connections').select('id,status').eq('organization_id', organizationId).eq('channel', 'whatsapp').eq('status', 'connected').limit(1),
      ]);
      if (!active) return;
      setContacts((c.data ?? []).map((x: {id:string;full_name:string;phone_e164:string|null;opt_in:boolean}) => ({ id:x.id, label:x.full_name || 'Cliente sem nome' })));
      setWhatsAppEligible(new Set((c.data ?? []).filter((x: {phone_e164:string|null;opt_in:boolean}) => x.opt_in && /^\d{10,15}$/.test(String(x.phone_e164 ?? '').replace(/\D/g, ''))).map((x: {id:string}) => x.id)));
      setWhatsAppConnected(Boolean(connection.data?.length));
      setTeam((members.data ?? []).map((x: {user_id:string}) => ({ id:x.user_id, label:x.user_id })));
      if (r.error) setNotice('A Central de Lembretes precisa da migration da PR #143 antes de ser utilizada.');
      else setReminders(r.data ?? []);
    }
    void load();
    return () => { active = false; };
  }, [organizationId, supabase]);

  useEffect(() => {
    if (!highlightId || !reminders.some(item => item.id === highlightId)) return;
    setShowHistory(true);
    const frame = window.requestAnimationFrame(() => document.getElementById(`reminder-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    return () => window.cancelAnimationFrame(frame);
  }, [highlightId, reminders]);

  const filteredContacts = useMemo(() => {
    const query = contactQuery.trim().toLowerCase();
    return query ? contacts.filter(item => item.label.toLowerCase().includes(query)) : contacts;
  }, [contacts, contactQuery]);
  const selectedContacts = useMemo(() => contactIds.map(id => contacts.find(item => item.id === id)).filter((item): item is Choice => Boolean(item)), [contactIds, contacts]);
  const ineligibleSelected = useMemo(() => selectedContacts.filter(item => !whatsAppEligible.has(item.id)), [selectedContacts, whatsAppEligible]);

  function toggleContact(id: string) {
    if (editingId) return; // editar é sempre 1 lembrete; não dá pra adicionar destinatários aqui
    setContactIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  function insertNameToken() {
    setMessage(current => `${current}${current && !current.endsWith(' ') ? ' ' : ''}{nome}`);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const scheduledAt = new Date(when);
    if (!when || !Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) { setNotice('Escolha uma data e horário futuros.'); return; }
    if (recipient === 'team' && !recipientId) { setNotice('Selecione o destinatário.'); return; }
    if (recipient === 'client') {
      if (!contactIds.length) { setNotice('Selecione ao menos um cliente.'); return; }
      if (!whatsAppConnected) { setNotice('Conecte o WhatsApp da empresa antes de agendar este envio.'); return; }
      if (ineligibleSelected.length) { setNotice(`Remova quem não tem WhatsApp válido: ${ineligibleSelected.map(item => item.label).join(', ')}.`); return; }
    }
    setBusy(true); setNotice('');
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setNotice('Faça login novamente.'); setBusy(false); return; }
    const fields = 'id,title,message,recipient_type,recipient_user_id,contact_id,channel,scheduled_at,status,push_status,whatsapp_status,last_error';
    const base = { organization_id: organizationId, created_by: auth.user.id, channel, scheduled_at: scheduledAt.toISOString() };

    if (editingId) {
      const contactId = recipient === 'client' ? (contactIds[0] ?? null) : null;
      const patch = {
        recipient_type: recipient, recipient_user_id: recipient === 'me' ? auth.user.id : recipient === 'team' ? recipientId : null,
        contact_id: contactId, channel, title: title.trim(), message: message.trim(), scheduled_at: base.scheduled_at,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase.from('scheduled_reminders').update(patch).eq('id', editingId).eq('organization_id', organizationId).eq('status', 'scheduled').select(fields).single();
      setBusy(false);
      if (error) { setNotice('Não foi possível salvar: ' + error.message); return; }
      setReminders(current => [...current.filter(item => item.id !== data.id), data].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)));
      resetForm();
      setNotice('Lembrete atualizado.');
      return;
    }

    const payloads = recipient === 'client'
      ? selectedContacts.map(contact => ({ ...base, recipient_type: 'client' as const, recipient_user_id: null, contact_id: contact.id, title: personalize(title.trim(), firstNameOf(contact.label)), message: personalize(message.trim(), firstNameOf(contact.label)) }))
      : [{ ...base, recipient_type: recipient, recipient_user_id: recipient === 'me' ? auth.user.id : recipientId, contact_id: null, title: title.trim(), message: message.trim() }];
    const { data, error } = await supabase.from('scheduled_reminders').insert(payloads).select(fields);
    setBusy(false);
    if (error) { setNotice('Não foi possível salvar: ' + error.message); return; }
    const created = (data ?? []) as Reminder[];
    setReminders(current => [...current.filter(item => !created.some(row => row.id === item.id)), ...created].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)));
    resetForm();
    setNotice(created.length > 1 ? `${created.length} lembretes agendados, um para cada cliente.` : 'Lembrete agendado. WhatsApp exige cliente autorizado e conexão ativa.');
  }

  function resetForm() {
    setTitle(''); setMessage(''); setWhen(''); setEditingId(null); setContactIds([]); setContactQuery('');
  }

  function startEdit(item: Reminder) {
    if (item.status !== 'scheduled') return;
    setEditingId(item.id);
    setRecipient(item.recipient_type);
    setRecipientId(item.recipient_type === 'team' ? item.recipient_user_id ?? '' : '');
    setContactIds(item.recipient_type === 'client' && item.contact_id ? [item.contact_id] : []);
    setChannel(item.channel);
    setTitle(item.title);
    setMessage(item.message);
    const date = new Date(item.scheduled_at);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    setWhen(local.toISOString().slice(0, 16));
    setNotice('Editando lembrete. Escolha um horário futuro e salve as alterações.');
    document.getElementById('scheduled-reminder-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelEdit() {
    resetForm(); setRecipient('me'); setChannel('push'); setNotice('');
  }

  async function remove(item: Reminder) {
    if (item.status === 'processing') return;
    if (!window.confirm(`Excluir o lembrete "${item.title}"? Esta ação não pode ser desfeita.`)) return;
    setBusy(true); setNotice('');
    const { error } = await supabase.from('scheduled_reminders').delete()
      .eq('id', item.id).eq('organization_id', organizationId).neq('status', 'processing');
    setBusy(false);
    if (error) { setNotice('Não foi possível excluir: ' + error.message); return; }
    setReminders(current => current.filter(row => row.id !== item.id));
    if (editingId === item.id) cancelEdit();
    setNotice('Lembrete excluído.');
  }

  const scheduledList = reminders.filter(item => item.status === 'scheduled' || item.status === 'processing');
  const historyList = reminders.filter(item => item.status !== 'scheduled' && item.status !== 'processing');

  return <section id="agenda-alerts" aria-labelledby="agenda-alerts-title" tabIndex={-1} className="td-card min-w-0 scroll-mt-24 p-4 sm:p-5">
    <div className="flex items-start gap-3">
      <span className="td-icon td-icon-teal"><BellPlus size={18}/></span>
      <div><h2 id="agenda-alerts-title" className="td-title text-base">Alertas personalizados</h2>
        <p className="mt-1 text-sm text-slate-500">Notificações no app são processadas pelo agendador (até 10 minutos de intervalo); WhatsApp é processado a cada minuto e exige cliente com número válido, autorização de contato e conexão ativa.</p>
      </div>
    </div>

    <form id="scheduled-reminder-form" onSubmit={event => void save(event)} className="mt-5 grid min-w-0 gap-4">
      <div className="min-w-0 rounded-xl border border-tendi-line/70 bg-tendi-haze/50 p-3.5 sm:p-4">
        <p className={sectionLabel}><span className="flex size-5 items-center justify-center rounded-full bg-tendi-indigo/15 text-[11px] text-tendi-indigo">1</span>Pra quem</p>
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          <label className={fieldLabel}>Destinatário
            <select className="td-input mt-1 w-full text-base sm:text-sm" value={recipient} onChange={event => { setRecipient(event.target.value as Recipient); setRecipientId(''); setContactIds([]); setChannel(event.target.value === 'client' ? 'whatsapp' : 'push'); }}>
              <option value="me">Para mim</option><option value="client">Cliente</option><option value="team">Equipe</option>
            </select>
          </label>
          {recipient === 'team' && <label className={fieldLabel}>Membro da equipe
            <select required className="td-input mt-1 w-full text-base sm:text-sm" value={recipientId} onChange={event => setRecipientId(event.target.value)}>
              <option value="">Selecione...</option>{team.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>}
          <label className={fieldLabel}>Canal
            <select className="td-input mt-1 w-full text-base sm:text-sm" value={channel} onChange={event => setChannel(event.target.value as Channel)}>
              {recipient !== 'client' && <option value="push">Notificação no app</option>}{recipient === 'client' && <option value="whatsapp">WhatsApp</option>}
            </select>
          </label>
        </div>

        {recipient === 'client' && <div className="mt-3 min-w-0">
          <p className="text-xs font-semibold text-slate-600">Clientes {!editingId && contactIds.length > 0 && <span className="font-normal text-slate-400">· {contactIds.length} selecionado(s)</span>}</p>
          {!editingId && <>
            <div className="mt-1 rounded-xl border border-tendi-line bg-white">
              <div className="flex items-center gap-2 border-b border-tendi-line px-3 py-2">
                <Search size={14} className="shrink-0 text-slate-400"/>
                <input value={contactQuery} onChange={event => setContactQuery(event.target.value)} placeholder="Buscar cliente..." className="w-full min-w-0 text-sm outline-none placeholder:text-slate-400"/>
              </div>
              <div className="max-h-48 overflow-y-auto p-1">
                {filteredContacts.length === 0 && <p className="px-2 py-3 text-sm text-slate-400">Nenhum cliente encontrado.</p>}
                {filteredContacts.map(item => {
                  const selected = contactIds.includes(item.id);
                  const eligible = whatsAppEligible.has(item.id);
                  return <button type="button" key={item.id} onClick={() => toggleContact(item.id)}
                    className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${selected ? 'bg-tendi-mist text-tendi-navy' : 'hover:bg-tendi-haze'}`}>
                    <span className="flex min-w-0 items-center gap-2 truncate"><span className={`inline-block size-1.5 shrink-0 rounded-full ${eligible ? 'bg-emerald-500' : 'bg-slate-300'}`}/><span className="truncate">{item.label}</span></span>
                    {selected && <Check size={15} className="shrink-0 text-tendi-indigo"/>}
                  </button>;
                })}
              </div>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Bolinha verde = tem WhatsApp válido e autorizado. Selecione quantos quiser para mandar o mesmo lembrete a todos de uma vez.</p>
          </>}
          {selectedContacts.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">
            {selectedContacts.map(item => <span key={item.id} className="inline-flex items-center gap-1 rounded-full bg-tendi-mist px-2.5 py-1 text-xs font-semibold text-tendi-navy">{item.label}{!editingId && <button type="button" onClick={() => toggleContact(item.id)} aria-label={`Remover ${item.label}`} className="text-tendi-navy/50 hover:text-tendi-navy"><X size={12}/></button>}</span>)}
          </div>}
          {ineligibleSelected.length > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Sem WhatsApp válido: {ineligibleSelected.map(item => item.label).join(', ')}.</p>}
          {!whatsAppConnected && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">WhatsApp da empresa desconectado: conecte o canal antes de salvar.</p>}
        </div>}
      </div>

      <div className="min-w-0 rounded-xl border border-tendi-line/70 bg-tendi-haze/50 p-3.5 sm:p-4">
        <p className={sectionLabel}><span className="flex size-5 items-center justify-center rounded-full bg-tendi-indigo/15 text-[11px] text-tendi-indigo">2</span>Quando</p>
        <label className="mt-3 block min-w-0 text-xs font-semibold text-slate-600">Data e horário
          <input required type="datetime-local" className="td-input mt-1 w-full max-w-xs min-w-0 text-base sm:text-sm" value={when} onChange={event => setWhen(event.target.value)}/>
        </label>
      </div>

      <div className="min-w-0 rounded-xl border border-tendi-line/70 bg-tendi-haze/50 p-3.5 sm:p-4">
        <p className={sectionLabel}><span className="flex size-5 items-center justify-center rounded-full bg-tendi-indigo/15 text-[11px] text-tendi-indigo">3</span>O que enviar</p>
        <div className="mt-3 grid min-w-0 gap-3">
          <label className={fieldLabel}>Título
            <input required maxLength={120} className="td-input mt-1 w-full text-base sm:text-sm" value={title} onChange={event => setTitle(event.target.value)} placeholder="Ex.: Cobrar hospedagem"/>
          </label>
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="scheduled-reminder-message" className={fieldLabel}>Mensagem</label>
              {recipient === 'client' && <button type="button" onClick={insertNameToken} className="inline-flex items-center gap-1 text-xs font-semibold text-tendi-indigo hover:underline"><Tag size={12}/>Inserir {'{nome}'}</button>}
            </div>
            <textarea id="scheduled-reminder-message" required maxLength={2000} rows={3} className="td-input mt-1 w-full text-base sm:text-sm" value={message} onChange={event => setMessage(event.target.value)} placeholder="O que precisa ser lembrado?"/>
            {recipient === 'client' && <p className="mt-1 text-[11px] text-slate-400">Use {'{nome}'} no título ou na mensagem: cada cliente selecionado recebe com o próprio primeiro nome no lugar.</p>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button disabled={busy} className="td-btn td-btn-teal min-h-11 justify-center">{busy && <Loader2 size={15} className="animate-spin"/>}{editingId ? 'Salvar alterações' : contactIds.length > 1 ? `Salvar para ${contactIds.length} clientes` : 'Salvar lembrete'}</button>
          {editingId && <button type="button" onClick={cancelEdit} className="td-btn td-btn-secondary min-h-11"><X size={15}/>Cancelar edição</button>}
        </div>
      </div>
    </form>
    {notice && <p role="status" className="mt-3 rounded-xl bg-tendi-haze px-3 py-2 text-sm text-slate-700">{notice}</p>}

    <div className="mt-6 border-t border-tendi-line pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-tendi-navy"><Calendar size={15} className="text-tendi-teal"/>Agendados<span className="font-normal text-slate-400">· {scheduledList.length}</span></h3>
      {!scheduledList.length ? <p className="mt-2 text-sm text-slate-400">Nenhum lembrete agendado.</p> :
      <ul className="mt-3 grid min-w-0 gap-3">{scheduledList.map(item => <li id={`reminder-${item.id}`} key={item.id} className={`min-w-0 rounded-2xl border p-4 sm:p-5 ${highlightId === item.id ? 'border-tendi-indigo/40 bg-tendi-mist ring-2 ring-tendi-indigo/20' : 'border-tendi-line bg-white'}`}>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="min-w-0">
            <p className="whitespace-normal break-words text-base font-semibold leading-6 text-tendi-navy">{item.title}</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{item.message}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-slate-600">
            <span className="rounded-lg bg-slate-50 px-2.5 py-1.5">{new Date(item.scheduled_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
            <span className="rounded-lg bg-slate-50 px-2.5 py-1.5">{item.channel === 'both' ? 'App e WhatsApp' : item.channel === 'push' ? 'App' : 'WhatsApp'}</span>
            {item.status === 'processing' && <span className="rounded-full bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-800">Processando</span>}
          </div>
          {item.status === 'scheduled' && <div className="flex min-w-0 flex-wrap gap-2 border-t border-tendi-line pt-3">
            <button type="button" disabled={busy} onClick={() => startEdit(item)} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-tendi-line px-3 text-sm font-semibold text-tendi-navy hover:bg-tendi-haze"><Pencil size={16}/>Editar</button>
            <button type="button" disabled={busy} onClick={() => void remove(item)} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-red-100 px-3 text-sm font-semibold text-red-700 hover:bg-red-50"><Trash2 size={16}/>Excluir</button>
          </div>}
        </div>
      </li>)}</ul>}
    </div>

    <div className="mt-6 border-t border-tendi-line pt-4">
      <button type="button" onClick={() => setShowHistory(value => !value)} className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-tendi-navy">
        <span className="flex items-center gap-2"><History size={15} className="text-slate-400"/>Enviados<span className="font-normal text-slate-400">· {historyList.length}</span></span>
        <span className="text-xs font-semibold text-tendi-indigo">{showHistory ? 'Ocultar' : 'Mostrar'}</span>
      </button>
      {showHistory && (!historyList.length ? <p className="mt-2 text-sm text-slate-400">Nenhum envio ainda.</p> :
      <ul className="mt-3 min-w-0 divide-y divide-tendi-line overflow-hidden rounded-xl border border-tendi-line bg-white">{historyList.map(item => <li id={`reminder-${item.id}`} key={item.id} className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${highlightId === item.id ? 'bg-tendi-mist' : ''}`}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-tendi-navy">{item.title}</p>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span>{new Date(item.scheduled_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
            <span>·</span>
            <span>{item.channel === 'both' ? 'App e WhatsApp' : item.channel === 'push' ? 'App' : 'WhatsApp'}</span>
            {item.last_error && <span className="break-words text-red-700">· {item.last_error}</span>}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${item.status === 'sent' ? 'bg-emerald-50 text-emerald-800' : item.status === 'failed' ? 'bg-red-50 text-red-800' : item.status === 'partial' ? 'bg-orange-50 text-orange-800' : 'bg-slate-100 text-slate-600'}`}>{item.status === 'sent' ? 'Enviado' : item.status === 'partial' ? 'Parcial' : item.status === 'failed' ? 'Falhou' : 'Cancelado'}</span>
        <button type="button" disabled={busy} onClick={() => void remove(item)} aria-label="Excluir" className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"><Trash2 size={15}/></button>
      </li>)}</ul>)}
    </div>
  </section>;
}
