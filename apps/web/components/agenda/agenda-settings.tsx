'use client';

import { useEffect, useMemo, useState } from 'react';
import { Briefcase, EyeOff, Flower2, Loader2, Lock, Pencil, Plus, Scissors, Stethoscope, Trash2, Users, ListChecks, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { notifyToast } from '@/lib/toast';
import {
  DEFAULT_WEEK_HOURS, MAX_CUSTOM_SEGMENT_LABEL, PROFESSIONAL_COLORS, SEGMENTS, SEGMENT_INFO, WEEKDAY_LABELS, formatDuration,
  formatPrice, isSegment, minutesOf, normalizeCustomSegment, parsePrice, type Segment,
} from '@/lib/agenda';
import { ImageUpload } from '@/components/settings/image-upload';
import { ReminderSettingsCard } from '@/components/agenda/reminder-settings';
import { PublicBookingSettingsCard } from '@/components/agenda/public-booking-settings';
import { LoyaltySettingsCard } from '@/components/agenda/loyalty-settings';
import { ScheduledRemindersCard } from '@/components/agenda/scheduled-reminders';
import { fieldClass, labelClass, type AgendaOrganization, type HoursRow, type Professional, type Service } from '@/components/agenda/types';

const fieldHint = 'mb-1 block text-xs font-semibold text-slate-700';

/** Ícone e cor por segmento: reforça visualmente qual tipo de negócio está configurado em cada seção. */
const SEGMENT_ICON: Record<Segment, { Icon: typeof Scissors; cls: string }> = {
  barbershop: { Icon: Scissors, cls: 'td-icon-teal' },
  clinic: { Icon: Stethoscope, cls: 'td-icon-magenta' },
  beauty: { Icon: Flower2, cls: 'td-icon-magenta' },
  other: { Icon: Briefcase, cls: '' },
};

type DayForm = { open: boolean; starts: string; ends: string; breakStarts: string; breakEnds: string };

const hhmm = (value: string) => value.slice(0, 5);

/** Linhas do banco (um ou dois turnos por dia) -> formulário de um dia: horário e intervalo. */
function toDayForm(rows: HoursRow[]): DayForm {
  const sorted = [...rows].sort((a, b) => a.starts.localeCompare(b.starts));
  if (!sorted.length) return { open: false, starts: '09:00', ends: '18:00', breakStarts: '', breakEnds: '' };
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  return sorted.length === 1
    ? { open: true, starts: hhmm(first.starts), ends: hhmm(first.ends), breakStarts: '', breakEnds: '' }
    : { open: true, starts: hhmm(first.starts), ends: hhmm(last.ends), breakStarts: hhmm(first.ends), breakEnds: hhmm(last.starts) };
}

/** Nome personalizado do tipo de negócio "Outro": define como chamar a empresa, o profissional e o cliente. */
function CustomSegmentFields({ organization, canManage, onChanged }: {
  organization: AgendaOrganization;
  canManage: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const supabase = useMemo(() => createClient() as any, []);
  const settings = organization.agenda_settings && typeof organization.agenda_settings === 'object' && !Array.isArray(organization.agenda_settings)
    ? (organization.agenda_settings as Record<string, unknown>) : null;
  const saved = normalizeCustomSegment(settings?.customSegment);
  const [label, setLabel] = useState(saved?.label ?? '');
  const [professional, setProfessional] = useState(saved?.professional ?? '');
  const [customer, setCustomer] = useState(saved?.customer ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = label.trim() !== (saved?.label ?? '') || professional.trim() !== (saved?.professional ?? '') || customer.trim() !== (saved?.customer ?? '');

  async function save() {
    setSaving(true);
    setMessage(null);
    const current = settings ?? {};
    const trimmedLabel = label.trim();
    const next = { ...current, customSegment: trimmedLabel ? { label: trimmedLabel, professional: professional.trim(), customer: customer.trim() } : null };
    const { data, error } = await supabase.from('organizations').update({ agenda_settings: next }).eq('id', organization.id).select('id');
    setSaving(false);
    if (error) { setMessage({ ok: false, text: `Não foi possível salvar: ${error.message}` }); notifyToast(error.message, 'error'); return; }
    if (!(data ?? []).length) { const message = 'Só o dono ou um administrador pode mudar o tipo de negócio.'; setMessage({ ok: false, text: message }); notifyToast(message, 'error'); return; }
    await onChanged();
    setMessage({ ok: true, text: trimmedLabel ? 'Nome personalizado salvo.' : 'Nome personalizado removido.' });
    notifyToast(trimmedLabel ? 'Nome personalizado salvo.' : 'Nome personalizado removido.');
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-dashed border-tendi-line bg-[#FBFCFE] p-3">
      <div>
        <p className="text-sm font-semibold text-tendi-navy">Dar um nome ao seu tipo de negócio (opcional)</p>
        <p className="mt-0.5 text-xs leading-5 text-slate-600">Em vez de termos genéricos, use os nomes do seu negócio — por exemplo, &quot;Pet shop&quot;, &quot;Groomer&quot; e &quot;Tutor&quot;.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="min-w-0">
          <span className={fieldHint}>Nome do negócio</span>
          <input value={label} disabled={!canManage || saving} maxLength={MAX_CUSTOM_SEGMENT_LABEL} placeholder="Ex: Pet shop" onChange={event => setLabel(event.target.value)} className={fieldClass} />
        </label>
        <label className="min-w-0">
          <span className={fieldHint}>Como chamar o profissional</span>
          <input value={professional} disabled={!canManage || saving || !label.trim()} maxLength={MAX_CUSTOM_SEGMENT_LABEL} placeholder="Ex: Groomer" onChange={event => setProfessional(event.target.value)} className={fieldClass} />
        </label>
        <label className="min-w-0">
          <span className={fieldHint}>Como chamar o cliente</span>
          <input value={customer} disabled={!canManage || saving || !label.trim()} maxLength={MAX_CUSTOM_SEGMENT_LABEL} placeholder="Ex: Tutor" onChange={event => setCustomer(event.target.value)} className={fieldClass} />
        </label>
      </div>
      {message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>}
      <button type="button" disabled={!canManage || saving || !dirty} onClick={() => void save()} className="td-btn td-btn-secondary min-h-11 justify-center disabled:opacity-40">{saving && <Loader2 size={15} className="animate-spin" />}Salvar nome personalizado</button>
    </div>
  );
}

/** Configuração da agenda: segmento, profissionais com horários e serviços. */
export function AgendaSettings({ organization, professionals, services, hours, canManage, canManageOrganization, professionalLabel, customerLabel, onChanged }: {
  organization: AgendaOrganization;
  professionals: Professional[];
  services: Service[];
  hours: HoursRow[];
  canManage: boolean;
  /** Dono ou administrador: pode alterar dados da empresa (segmento e lembretes). */
  canManageOrganization: boolean;
  professionalLabel: string;
  customerLabel: string;
  onChanged: () => Promise<void> | void;
}) {
  const supabase = useMemo(() => createClient() as any, []);
  const [editingPhoto, setEditingPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [newProfessional, setNewProfessional] = useState('');
  const [newService, setNewService] = useState({ name: '', duration: '30', price: '' });
  const [editingHours, setEditingHours] = useState<{ professionalId: string; days: DayForm[] } | null>(null);
  const [editingService, setEditingService] = useState<{ id: string; name: string; duration: string; price: string } | null>(null);
  const segment: Segment | '' = isSegment(organization.business_segment) ? organization.business_segment : '';
  const [activeTab, setActiveTab] = useState('agenda-business');
  useEffect(() => { if (!segment && activeTab !== 'agenda-business') setActiveTab('agenda-business'); }, [segment, activeTab]);

  async function run(key: string, action: () => Promise<{ error: { message: string } | null } | void>, success?: string) {
    setBusy(key);
    setMessage(null);
    try {
      const result = await action();
      if (result && result.error) throw new Error(result.error.message);
      await onChanged();
      const successMessage = success ?? 'Alterações da agenda salvas com sucesso.';
      setMessage({ ok: true, text: successMessage });
      notifyToast(successMessage);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível salvar.';
      setMessage({ ok: false, text: message });
      notifyToast(message, 'error');
    } finally { setBusy(''); }
  }

  const saveSegment = (value: string) => run('segment', async () => {
    const { data, error } = await supabase.from('organizations').update({ business_segment: value || null }).eq('id', organization.id).select('id');
    if (!error && !(data ?? []).length) return { error: { message: 'Só o dono ou um administrador pode mudar o segmento.' } };
    return { error };
  }, 'Segmento salvo.');

  const addPresetServices = () => run('preset', async () => {
    if (!segment) return;
    const existing = new Set(services.map(service => service.name.trim().toLowerCase()));
    const rows = SEGMENT_INFO[segment].services
      .filter(service => !existing.has(service.name.toLowerCase()))
      .map(service => ({ organization_id: organization.id, name: service.name, duration_minutes: service.duration, price_cents: service.priceCents }));
    if (!rows.length) return { error: { message: 'Os serviços do modelo já estão cadastrados.' } };
    return supabase.from('agenda_services').insert(rows);
  }, 'Serviços do modelo adicionados. Ajuste a duração e o valor de cada um.');

  const addProfessional = () => run('professional', async () => {
    const name = newProfessional.trim();
    if (!name) return { error: { message: 'Informe o nome.' } };
    const color = PROFESSIONAL_COLORS[professionals.length % PROFESSIONAL_COLORS.length];
    const created = await supabase.from('agenda_professionals').insert({ organization_id: organization.id, name, color, position: professionals.length }).select('id').single();
    if (created.error) return created;
    const hoursResult = await supabase.from('agenda_hours').insert(DEFAULT_WEEK_HOURS.map(row => ({ ...row, organization_id: organization.id, professional_id: created.data.id })));
    if (!hoursResult.error) setNewProfessional('');
    return hoursResult;
  }, 'Profissional adicionado com horário de segunda a sábado, 09:00 às 18:00.');

  const toggleProfessional = (professional: Professional) => run(`p-${professional.id}`, () =>
    supabase.from('agenda_professionals').update({ is_active: !professional.is_active }).eq('id', professional.id).eq('organization_id', organization.id));

  async function deleteProfessional(professional: Professional) {
    if (!window.confirm(`Apagar ${professional.name}? Essa ação não pode ser desfeita.`)) return;
    setBusy(`del-p-${professional.id}`);
    setMessage(null);
    const result = await supabase.from('agenda_professionals').delete().eq('id', professional.id).eq('organization_id', organization.id);
    setBusy('');
    if (result.error) {
      const message = result.error.code === '23503' ? 'Não é possível apagar: há agendamentos vinculados a este profissional. Desative-o em vez de apagar.' : result.error.message;
      setMessage({ ok: false, text: message });
      notifyToast(message, 'error');
      return;
    }
    await onChanged();
    setMessage({ ok: true, text: 'Profissional apagado.' });
    notifyToast('Profissional apagado.');
  }

  async function savePhoto(professionalId: string, avatarUrl: string | null) {
    const { data, error } = await supabase.from('agenda_professionals').update({ avatar_url: avatarUrl })
      .eq('id', professionalId).eq('organization_id', organization.id).select('id').maybeSingle();
    if (error || !data) throw new Error(error?.message ?? 'Não foi possível salvar a foto.');
    await onChanged();
    notifyToast('Foto do profissional atualizada.');
  }

  const addService = () => run('service', async () => {
    const name = newService.name.trim();
    const duration = Number(newService.duration);
    const price = parsePrice(newService.price);
    if (!name) return { error: { message: 'Informe o nome do serviço.' } };
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) return { error: { message: 'A duração deve ficar entre 5 e 480 minutos.' } };
    if (Number.isNaN(price)) return { error: { message: 'Valor inválido. Use o formato 49,90.' } };
    const result = await supabase.from('agenda_services').insert({ organization_id: organization.id, name, duration_minutes: duration, price_cents: price });
    if (!result.error) setNewService({ name: '', duration: '30', price: '' });
    return result;
  });

  const toggleService = (service: Service) => run(`s-${service.id}`, () =>
    supabase.from('agenda_services').update({ is_active: !service.is_active }).eq('id', service.id).eq('organization_id', organization.id));

  async function deleteService(service: Service) {
    if (!window.confirm(`Apagar "${service.name}"? Essa ação não pode ser desfeita.`)) return;
    setBusy(`del-s-${service.id}`);
    setMessage(null);
    const result = await supabase.from('agenda_services').delete().eq('id', service.id).eq('organization_id', organization.id);
    setBusy('');
    if (result.error) {
      const message = result.error.code === '23503' ? 'Não é possível apagar: há agendamentos vinculados a este serviço. Desative-o em vez de apagar.' : result.error.message;
      setMessage({ ok: false, text: message });
      notifyToast(message, 'error');
      return;
    }
    await onChanged();
    setMessage({ ok: true, text: 'Serviço apagado.' });
    notifyToast('Serviço apagado.');
  }

  const openServiceEdit = (service: Service) => {
    setMessage(null);
    setEditingService({
      id: service.id, name: service.name, duration: String(service.duration_minutes),
      price: service.price_cents === null ? '' : (service.price_cents / 100).toFixed(2).replace('.', ','),
    });
  };

  const saveServiceEdit = () => run('service-edit', async () => {
    if (!editingService) return;
    const name = editingService.name.trim();
    const duration = Number(editingService.duration);
    const price = parsePrice(editingService.price);
    if (!name) return { error: { message: 'Informe o nome do serviço.' } };
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) return { error: { message: 'A duração deve ficar entre 5 e 480 minutos.' } };
    if (Number.isNaN(price)) return { error: { message: 'Valor inválido. Use o formato 49,90.' } };
    const result = await supabase.from('agenda_services').update({ name, duration_minutes: duration, price_cents: price })
      .eq('id', editingService.id).eq('organization_id', organization.id);
    if (!result.error) setEditingService(null);
    return result;
  }, 'Serviço atualizado.');

  function openHours(professionalId: string) {
    setMessage(null);
    setEditingHours({
      professionalId,
      days: WEEKDAY_LABELS.map((_, weekday) => toDayForm(hours.filter(row => row.professional_id === professionalId && row.weekday === weekday))),
    });
  }

  const saveHours = () => run('hours', async () => {
    if (!editingHours) return;
    const rows: Array<Omit<HoursRow, 'id'> & { organization_id: string }> = [];
    for (const [weekday, form] of editingHours.days.entries()) {
      if (!form.open) continue;
      const start = minutesOf(form.starts);
      const end = minutesOf(form.ends);
      const label = WEEKDAY_LABELS[weekday];
      if (start === null || end === null || end <= start) return { error: { message: `${label}: o fim precisa ser depois do início.` } };
      const base = { organization_id: organization.id, professional_id: editingHours.professionalId, weekday };
      if (form.breakStarts || form.breakEnds) {
        const breakStart = minutesOf(form.breakStarts);
        const breakEnd = minutesOf(form.breakEnds);
        if (breakStart === null || breakEnd === null || breakStart <= start || breakEnd <= breakStart || breakEnd >= end) {
          return { error: { message: `${label}: o intervalo precisa ficar dentro do horário de atendimento.` } };
        }
        rows.push({ ...base, starts: form.starts, ends: form.breakStarts }, { ...base, starts: form.breakEnds, ends: form.ends });
      } else rows.push({ ...base, starts: form.starts, ends: form.ends });
    }
    const removed = await supabase.from('agenda_hours').delete().eq('organization_id', organization.id).eq('professional_id', editingHours.professionalId);
    if (removed.error) return removed;
    const inserted = rows.length ? await supabase.from('agenda_hours').insert(rows) : { error: null };
    if (!inserted.error) setEditingHours(null);
    return inserted;
  }, 'Horários salvos.');

  const setDay = (weekday: number, patch: Partial<DayForm>) =>
    setEditingHours(current => current && { ...current, days: current.days.map((form, index) => (index === weekday ? { ...form, ...patch } : form)) });

  const card = 'td-card min-w-0 scroll-mt-24 p-4 sm:p-5';
  const smallButton = 'td-btn td-btn-secondary min-h-11 justify-center';
  const primaryButton = 'td-btn td-btn-teal min-h-11 justify-center';
  const dangerButton = 'td-btn td-btn-danger min-h-11 justify-center';
  const SegmentIcon = segment ? SEGMENT_ICON[segment].Icon : Briefcase;
  const segmentIconCls = segment ? SEGMENT_ICON[segment].cls : '';

  const teamTitle = professionalLabel === 'Barbeiro' ? 'Barbeiros e horários' : 'Equipe e horários';
  const sections = [
    { id: 'agenda-business', label: 'Tipo de negócio' },
    { id: 'agenda-team', label: teamTitle },
    { id: 'agenda-services', label: 'Serviços' },
    { id: 'agenda-online', label: 'Agendamento online' },
    { id: 'agenda-whatsapp', label: 'Lembretes por WhatsApp' },
    { id: 'agenda-loyalty', label: 'Fidelidade por pontos' },
    { id: 'agenda-alerts', label: 'Alertas personalizados' },
  ];

  return (
    <div className="space-y-5">
      <nav aria-label="Seções das configurações da agenda" className="td-card p-2">
        <div role="tablist" className="flex flex-wrap gap-1">
          {sections.map(({ id, label }) => {
            const disabled = !segment && id !== 'agenda-business';
            const selected = activeTab === id;
            return (
              <button key={id} type="button" role="tab" aria-selected={selected} disabled={disabled}
                onClick={() => setActiveTab(id)}
                className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  selected ? 'bg-tendi-teal text-white' : disabled ? 'cursor-not-allowed text-slate-400' : 'text-slate-600 hover:bg-tendi-haze/60'
                }`}>{label}</button>
            );
          })}
        </div>
      </nav>
      {!canManage && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Somente dono, administrador ou supervisor altera a configuração da agenda.</p>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={`rounded-xl px-4 py-3 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}

      {activeTab === 'agenda-business' && (
      <section id="agenda-business" aria-labelledby="agenda-business-title" className={card}>
        <div className="flex items-start gap-3">
          <span className={`td-icon ${segmentIconCls}`}><SegmentIcon size={18} /></span>
          <div>
            <h2 id="agenda-business-title" className="td-title text-base">Tipo de negócio</h2>
            <p className="mt-1 text-sm text-slate-600">O segmento define os nomes usados na agenda e oferece um modelo de serviços para sua empresa.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="agenda-segment" className={labelClass}>Segmento</label>
            <select id="agenda-segment" value={segment} disabled={!canManage || busy === 'segment'} onChange={event => void saveSegment(event.target.value)} className={fieldClass}>
              <option value="">Selecione</option>
              {SEGMENTS.map(item => <option key={item} value={item}>{SEGMENT_INFO[item].label}</option>)}
            </select>
          </div>
          {segment && SEGMENT_INFO[segment].services.length > 0 && <button type="button" disabled={!canManage || busy === 'preset'} onClick={() => void addPresetServices()} className={smallButton + ' py-2.5'}>Adicionar serviços do modelo</button>}
        </div>
        {segment === 'other' && <CustomSegmentFields key={JSON.stringify(organization.agenda_settings ?? null)} organization={organization} canManage={canManage} onChanged={onChanged} />}
      </section>
      )}

      {!segment && (
        <section className={`${card} flex items-center gap-3 text-sm text-slate-600`}>
          <span className="td-icon"><Lock size={16} /></span>
          Escolha o tipo de negócio acima para continuar configurando barbeiros ou profissionais, serviços, lembretes e o link de agendamento.
        </section>
      )}

      {segment && activeTab === 'agenda-team' && (
      <section id="agenda-team" aria-labelledby="agenda-team-title" className={card}>
        <div className="flex items-start gap-3">
          <span className={`td-icon ${segmentIconCls}`}><Users size={18} /></span>
          <div>
            <h2 id="agenda-team-title" className="td-title text-base">{teamTitle}</h2>
            <p className="mt-1 text-sm text-slate-600">Cada pessoa tem a sua coluna na agenda e o seu horário de atendimento.</p>
          </div>
        </div>
        <ul className="mt-4 overflow-hidden rounded-xl border border-slate-200 divide-y divide-slate-200">
          {professionals.map(professional => {
            const days = WEEKDAY_LABELS.map((label, weekday) => ({ label, open: hours.some(row => row.professional_id === professional.id && row.weekday === weekday) }));
            return (
              <li key={professional.id} className={`flex flex-wrap items-center gap-3 p-3 transition-colors ${professional.is_active ? 'bg-white hover:bg-tendi-haze/30' : 'bg-tendi-haze/40'}`}>
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${professional.is_active ? '' : 'opacity-40 grayscale'}`} style={{ backgroundColor: professional.color }}>{professional.name.charAt(0).toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className={`break-words text-sm font-semibold ${professional.is_active ? 'text-tendi-navy' : 'text-slate-500'}`}>{professional.name}{!professional.is_active && <span className="ml-2 inline-flex rounded-full bg-slate-200 px-2 py-0.5 align-middle text-[10.5px] font-semibold text-slate-600" title="Não aparece para novos agendamentos">Inativo</span>}</p>
                  <p className="text-sm leading-5 text-slate-600">{days.filter(day => day.open).map(day => day.label.slice(0, 3)).join(' · ') || 'Sem horário de atendimento'}</p>
                </div>
                <div className="flex w-full flex-wrap gap-2 border-t border-slate-200 pt-2 sm:w-auto sm:border-0 sm:pt-0">
                  {canManage && professional.avatar_url !== undefined && (
                    <button type="button" aria-expanded={editingPhoto === professional.id}
                      onClick={() => setEditingPhoto(current => current === professional.id ? null : professional.id)}
                      className={smallButton}>Foto de perfil</button>
                  )}
                  <button type="button" disabled={!canManage} onClick={() => openHours(professional.id)} className={smallButton}>Horários</button>
                  <button type="button" disabled={!canManage || busy === `p-${professional.id}`} onClick={() => void toggleProfessional(professional)} className={smallButton}>{professional.is_active ? 'Desativar' : 'Reativar'}</button>
                  <button type="button" disabled={!canManage || busy === `del-p-${professional.id}`} onClick={() => void deleteProfessional(professional)} aria-label={`Apagar ${professional.name}`} className={dangerButton}>{busy === `del-p-${professional.id}` ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}Apagar</button>
                </div>
                {canManage && editingPhoto === professional.id && (
                  <div className="w-full space-y-3 rounded-xl border border-slate-200 bg-tendi-haze/40 p-3">
                    <p className="text-sm text-slate-700">A foto aparece no link público de agendamento.</p>
                    <ImageUpload bucket="brand-assets" folder={organization.id} value={professional.avatar_url}
                      label={professional.avatar_url ? 'Trocar foto' : 'Adicionar foto'}
                      onSaved={url => savePhoto(professional.id, url)}
                      onRemoved={() => savePhoto(professional.id, null)} />
                  </div>
                )}
              </li>
            );
          })}
          {!professionals.length && <li className="bg-white px-3 py-3 text-sm text-slate-400">Nenhum cadastrado ainda. Adicione o primeiro abaixo.</li>}
        </ul>
        <form onSubmit={event => { event.preventDefault(); void addProfessional(); }} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1">
            <span className={labelClass}>{`Nome do ${professionalLabel.toLowerCase()}`}</span>
            <input value={newProfessional} onChange={event => setNewProfessional(event.target.value)} disabled={!canManage} maxLength={80} placeholder={`Nome do ${professionalLabel.toLowerCase()}`} className={fieldClass} />
          </label>
          <button disabled={!canManage || busy === 'professional'} className={primaryButton}>{busy === 'professional' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Adicionar</button>
        </form>

        {editingHours && (
          <div className="mt-5 rounded-xl border border-tendi-line bg-[#FBFCFE] p-4">
            <p className="td-title">Horário de {professionals.find(item => item.id === editingHours.professionalId)?.name}</p>
            <p className="mt-0.5 text-xs text-slate-600">Marque os dias de atendimento. O intervalo (almoço) é opcional.</p>
            <div className="mt-3 space-y-2.5">
              {editingHours.days.map((form, weekday) => (
                <div key={weekday} className={`rounded-xl border p-3 transition ${form.open ? 'border-slate-200 bg-white' : 'border-slate-200 bg-tendi-haze/40'}`}>
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <span className={`text-sm font-semibold ${form.open ? 'text-tendi-navy' : 'text-slate-400'}`}>{WEEKDAY_LABELS[weekday]}</span>
                    <span className="flex items-center gap-2">
                      <span className={`text-xs font-medium ${form.open ? 'text-tendi-teal' : 'text-slate-400'}`}>{form.open ? 'Atende' : 'Não atende'}</span>
                      <input type="checkbox" role="switch" aria-checked={form.open} aria-label={`${WEEKDAY_LABELS[weekday]}: atende`} checked={form.open} onChange={event => setDay(weekday, { open: event.target.checked })} className="size-4 accent-tendi-teal" />
                    </span>
                  </label>
                  {form.open && (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`hour-start-${weekday}`} className={fieldHint}>Início</label>
                        <input id={`hour-start-${weekday}`} type="time" value={form.starts} onChange={event => setDay(weekday, { starts: event.target.value })} className="td-input" />
                      </div>
                      <div>
                        <label htmlFor={`hour-end-${weekday}`} className={fieldHint}>Fim</label>
                        <input id={`hour-end-${weekday}`} type="time" value={form.ends} onChange={event => setDay(weekday, { ends: event.target.value })} className="td-input" />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2 border-t border-dashed border-tendi-line pt-3">
                        <div className="-mb-1 text-xs font-semibold text-slate-700 sm:col-span-2">Intervalo (opcional)</div>
                        <div>
                          <label htmlFor={`break-start-${weekday}`} className={fieldHint}>Início</label>
                          <input id={`break-start-${weekday}`} type="time" value={form.breakStarts} onChange={event => setDay(weekday, { breakStarts: event.target.value })} className="td-input" />
                        </div>
                        <div>
                          <label htmlFor={`break-end-${weekday}`} className={fieldHint}>Fim</label>
                          <input id={`break-end-${weekday}`} type="time" value={form.breakEnds} onChange={event => setDay(weekday, { breakEnds: event.target.value })} className="td-input" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={busy === 'hours'} onClick={() => void saveHours()} className={primaryButton}>{busy === 'hours' && <Loader2 size={15} className="animate-spin" />}Salvar horários</button>
              <button type="button" disabled={busy === 'hours'} onClick={() => setEditingHours(null)} className={smallButton + ' px-4'}>Cancelar</button>
            </div>
          </div>
        )}
      </section>
      )}

      {segment && activeTab === 'agenda-services' && (
      <section id="agenda-services" aria-labelledby="agenda-services-title" className={card}>
        <div className="flex items-start gap-3">
          <span className={`td-icon ${segmentIconCls}`}><ListChecks size={18} /></span>
          <div>
            <h2 id="agenda-services-title" className="td-title text-base">Serviços</h2>
            <p className="mt-1 text-sm text-slate-600">A duração define os horários livres oferecidos ao agendar.</p>
          </div>
        </div>
        <ul className="mt-4 overflow-hidden rounded-xl border border-slate-200 divide-y divide-slate-200">
          {services.map(service => (
            <li key={service.id} className={`flex flex-wrap items-center gap-3 p-3 transition-colors ${service.is_active ? 'bg-white hover:bg-tendi-haze/30' : 'bg-tendi-haze/40'}`}>
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${service.is_active ? segmentIconCls : 'bg-slate-100 text-slate-400'}`}><SegmentIcon size={16} /></span>
              <div className="min-w-0 flex-1">
                <p className={`break-words text-sm font-semibold ${service.is_active ? 'text-tendi-navy' : 'text-slate-500'}`}>{service.name}{!service.is_active && <span className="ml-2 inline-flex rounded-full bg-slate-200 px-2 py-0.5 align-middle text-[10.5px] font-semibold text-slate-600" title="Não aparece para novos agendamentos">Inativo</span>}</p>
                <p className="text-sm leading-5 text-slate-600">{formatDuration(service.duration_minutes)} · {service.price_cents !== null ? formatPrice(service.price_cents) : <span className="italic">Sob consulta</span>}</p>
              </div>
              <div className="flex w-full flex-wrap gap-2 border-t border-slate-200 pt-2 sm:w-auto sm:border-0 sm:pt-0">
                <button type="button" disabled={!canManage} onClick={() => openServiceEdit(service)} className={smallButton}><Pencil size={12} />Editar</button>
                <button type="button" disabled={!canManage || busy === `s-${service.id}`} onClick={() => void toggleService(service)} className={smallButton}>{service.is_active ? <span className="flex items-center gap-1"><EyeOff size={12} />Desativar</span> : 'Reativar'}</button>
                <button type="button" disabled={!canManage || busy === `del-s-${service.id}`} onClick={() => void deleteService(service)} aria-label={`Apagar ${service.name}`} className={dangerButton}>{busy === `del-s-${service.id}` ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}Apagar</button>
              </div>
            </li>
          ))}
          {!services.length && <li className="bg-white px-3 py-3 text-sm text-slate-400">Nenhum serviço cadastrado ainda.</li>}
        </ul>

        {editingService && (
          <div className="mt-3 rounded-xl border border-tendi-line bg-[#FBFCFE] p-4">
            <div className="flex items-center justify-between">
              <p className="td-title">Editar serviço</p>
              <button type="button" onClick={() => setEditingService(null)} aria-label="Fechar edição do serviço" className="td-icon-btn min-h-11 min-w-11"><X size={16} /></button>
            </div>
            <form onSubmit={event => { event.preventDefault(); void saveServiceEdit(); }} className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_110px_110px_auto] lg:items-end">
              <label className="min-w-0">
                <span className={labelClass}>Nome do serviço</span>
                <input value={editingService.name} onChange={event => setEditingService({ ...editingService, name: event.target.value })} maxLength={80} placeholder="Nome do serviço" className={fieldClass} />
              </label>
              <label className="min-w-0">
                <span className={labelClass}>Duração (min)</span>
                <input type="number" min={5} max={480} step={5} value={editingService.duration} onChange={event => setEditingService({ ...editingService, duration: event.target.value })} title="Duração em minutos" className={fieldClass} />
              </label>
              <label className="min-w-0">
                <span className={labelClass}>Preço (R$)</span>
                <input value={editingService.price} onChange={event => setEditingService({ ...editingService, price: event.target.value })} inputMode="decimal" placeholder="Valor (R$)" className={fieldClass} />
              </label>
              <button disabled={busy === 'service-edit'} className={primaryButton}>{busy === 'service-edit' && <Loader2 size={15} className="animate-spin" />}Salvar</button>
            </form>
          </div>
        )}

        <form onSubmit={event => { event.preventDefault(); void addService(); }} className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_110px_110px_auto] lg:items-end">
          <label className="min-w-0">
            <span className={labelClass}>Nome do serviço</span>
            <input value={newService.name} onChange={event => setNewService({ ...newService, name: event.target.value })} disabled={!canManage} maxLength={80} placeholder="Nome do serviço" className={fieldClass} />
          </label>
          <label className="min-w-0">
            <span className={labelClass}>Duração (min)</span>
            <input type="number" min={5} max={480} step={5} value={newService.duration} onChange={event => setNewService({ ...newService, duration: event.target.value })} disabled={!canManage} title="Duração em minutos" className={fieldClass} />
          </label>
          <label className="min-w-0">
            <span className={labelClass}>Preço (R$)</span>
            <input value={newService.price} onChange={event => setNewService({ ...newService, price: event.target.value })} disabled={!canManage} inputMode="decimal" placeholder="Valor (R$)" className={fieldClass} />
          </label>
          <button disabled={!canManage || busy === 'service'} className={primaryButton}>{busy === 'service' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Adicionar</button>
        </form>
      </section>
      )}

      {segment && activeTab === 'agenda-online' && (
        <PublicBookingSettingsCard key={`public-${JSON.stringify(organization.agenda_settings ?? null)}`} organization={organization} canManage={canManageOrganization} customerLabel={customerLabel} onChanged={onChanged} />
      )}
      {segment && activeTab === 'agenda-whatsapp' && (
        <ReminderSettingsCard key={JSON.stringify(organization.agenda_settings ?? null)} organization={organization} canManage={canManageOrganization} professionalLabel={professionalLabel} onChanged={onChanged} />
      )}
      {segment && activeTab === 'agenda-loyalty' && (
        <LoyaltySettingsCard services={services} key={`loyalty-${JSON.stringify(organization.agenda_settings ?? null)}`} organization={organization} canManage={canManageOrganization} customerLabel={customerLabel} onChanged={onChanged} />
      )}
      {segment && activeTab === 'agenda-alerts' && (
        <ScheduledRemindersCard organizationId={organization.id} />
      )}
    </div>
  );
}
