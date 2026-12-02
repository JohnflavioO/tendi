'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useParams } from 'next/navigation';
import {
  ArrowLeft, Briefcase, Calendar, Check, CheckCircle2, ChevronLeft, ChevronRight,
  Flower2, Loader2, MapPin, MessageCircle, Scissors, Stethoscope,
} from 'lucide-react';
import { bookingButtonTextColor, normalizeBookingColors } from '@/lib/agenda-public';
import { BrandLoader } from '@/components/brand-loader';
import { SEGMENT_INFO, formatDayLong, formatDuration, formatPrice, isSegment, localParts, shiftDay } from '@/lib/agenda';

type Organization = { name: string; segment: string; customerLabel: string; professionalLabel: string; logoUrl: string | null; address: string | null; colors?: unknown };
type Professional = { id: string; name: string; color: string; avatarUrl?: string | null };
type Service = { id: string; name: string; durationMinutes: number; priceCents: number | null };
type Agenda = { organization: Organization; professionals: Professional[]; services: Service[] };

type Step = 'service' | 'professional' | 'time' | 'contact' | 'done';

const STEP_ORDER: Step[] = ['service', 'professional', 'time', 'contact'];

/** Ícone por segmento: reforça o tipo de negócio na tela de entrada, igual à configuração interna. */
const SEGMENT_ICON: Record<string, typeof Scissors> = {
  barbershop: Scissors, clinic: Stethoscope, beauty: Flower2, other: Briefcase,
};
const STEP_LABELS = ['Serviço', 'Profissional', 'Horário', 'Dados'];
const cardClass = 'rounded-3xl border border-tendi-line bg-white p-4 shadow-card sm:p-7';
const optionClass = 'flex min-h-16 w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-[var(--booking-primary)] hover:bg-[var(--booking-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--booking-primary)]';

function ProfessionalAvatar({ professional }: { professional: Professional }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white" style={{ backgroundColor: professional.color }}>
      {professional.name.charAt(0).toUpperCase()}
      {professional.avatarUrl && !failed && (
        <img src={professional.avatarUrl} alt="" className="absolute inset-0 size-full object-cover" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

const mapsUrl = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/** Máscara simples de telefone BR enquanto digita: (11) 99999-0000. */
function formatPhoneInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}
/** Exige DDD + número (10 ou 11 dígitos, celular ou fixo) antes de tentar confirmar. */
function isValidBrPhone(value: string): boolean {
  return /^\d{10,11}$/.test(value.replace(/\D/g, ''));
}

async function readJson(response: Response) {
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, body: body as Record<string, unknown> };
}

export default function PublicAgendaPage() {
  const { slug } = useParams<{ slug: string }>();
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>('service');
  const [serviceId, setServiceId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const today = useMemo(() => localParts(new Date()).day, []);
  const [day, setDay] = useState(today);
  const [slots, setSlots] = useState<number[] | null>(null);
  const [startMinutes, setStartMinutes] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      const { ok, body } = await readJson(await fetch(`/api/agenda-public/${slug}`));
      if (!active) return;
      if (!ok) { setLoadError(typeof body.error === 'string' ? body.error : 'Agendamento não disponível.'); setLoading(false); return; }
      setAgenda(body as unknown as Agenda);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (step !== 'time' || !serviceId || !professionalId) return;
    let active = true;
    setSlots(null);
    setStartMinutes(null);
    (async () => {
      const params = new URLSearchParams({ professionalId, serviceId, day });
      const { ok, body } = await readJson(await fetch(`/api/agenda-public/${slug}/slots?${params}`));
      if (!active) return;
      setSlots(ok && Array.isArray(body.slots) ? (body.slots as number[]) : []);
    })();
    return () => { active = false; };
  }, [step, slug, serviceId, professionalId, day]);

  useEffect(() => {
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  const segment = agenda && isSegment(agenda.organization.segment) ? agenda.organization.segment : 'other';
  const customerLabel = agenda?.organization.customerLabel ?? SEGMENT_INFO[segment].customer;
  const professionalLabel = agenda?.organization.professionalLabel ?? SEGMENT_INFO[segment].professional;
  const SegmentIcon = SEGMENT_ICON[segment] ?? Briefcase;
  const service = useMemo(() => agenda?.services.find(item => item.id === serviceId) ?? null, [agenda, serviceId]);
  const professional = useMemo(() => agenda?.professionals.find(item => item.id === professionalId) ?? null, [agenda, professionalId]);
  const stepNumber = STEP_ORDER.indexOf(step) + 1;

  async function submit() {
    setFormError('');
    if (startMinutes === null) return;
    if (!isValidBrPhone(phone)) { setFormError('Informe um WhatsApp válido, com DDD.'); return; }
    setSubmitting(true);
    const { ok, body } = await readJson(await fetch(`/api/agenda-public/${slug}/book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ professionalId, serviceId, day, startMinutes, customerName: name, customerPhone: phone }),
    }));
    setSubmitting(false);
    if (!ok) { setFormError(typeof body.error === 'string' ? body.error : 'Não foi possível concluir o agendamento.'); return; }
    setStep('done');
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><BrandLoader label="Carregando" /></div>;
  if (loadError || !agenda) {
    return (
      <div className="flex min-h-screen items-center justify-center px-5 text-center">
        <p className="text-sm text-slate-500">{loadError || 'Agendamento não disponível.'}</p>
      </div>
    );
  }

  const colors = normalizeBookingColors(agenda.organization.colors);
  const theme = {
    '--booking-primary': colors.primary,
    '--booking-on-primary': bookingButtonTextColor(colors.primary),
    '--booking-tint': `color-mix(in srgb, ${colors.accent} 24%, white)`,
  } as CSSProperties;

  const formatTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const goBack = () => setStep(step === 'professional' ? 'service' : step === 'time' ? (agenda.professionals.length === 1 ? 'service' : 'professional') : step === 'contact' ? 'time' : 'service');

  return (
    <div className="min-h-dvh bg-[#f6f7fa] pb-[max(2rem,env(safe-area-inset-bottom))]" style={theme}>
      <header className="border-t-4 border-t-[var(--booking-primary)] bg-white shadow-card">
        <div className="mx-auto flex max-w-xl items-center gap-4 px-4 py-5 sm:py-7">
          {agenda.organization.logoUrl
            ? <img src={agenda.organization.logoUrl} alt="" className="h-14 w-auto max-w-[32%] shrink-0 object-contain" />
            : <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--booking-primary)] text-[var(--booking-on-primary)]" aria-hidden="true"><SegmentIcon size={22} /></span>}
          <div className="min-w-0">
            <h1 className="break-words text-xl font-bold leading-tight tracking-tight text-tendi-navy sm:text-2xl">{agenda.organization.name}</h1>
            <p className="mt-1 text-sm text-slate-600">Agendamento online</p>
          </div>
        </div>
        {step === 'service' && agenda.organization.address && (
          <div className="mx-auto max-w-xl px-4 pb-4">
            <a href={mapsUrl(agenda.organization.address)} target="_blank" rel="noopener noreferrer"
              className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--booking-tint)] px-3 py-2 text-sm font-medium text-slate-800 underline underline-offset-2">
              <MapPin size={16} className="shrink-0" /><span className="break-words">{agenda.organization.address}</span>
            </a>
          </div>
        )}
      </header>

      {step !== 'done' && (
        <ol aria-label="Etapas do agendamento" className="mx-auto mt-4 grid max-w-xl grid-cols-4 gap-1.5 px-4">
          {STEP_ORDER.map((item, index) => (
            <li key={item} aria-current={step === item ? 'step' : undefined}
              className={`min-w-0 border-t-2 pt-2 text-center text-[11px] font-semibold sm:text-sm ${index < stepNumber ? 'border-[var(--booking-primary)] font-bold text-slate-900' : 'border-slate-200 text-slate-600'}`}>
              {STEP_LABELS[index]}
            </li>
          ))}
        </ol>
      )}

      <main className="mx-auto mt-4 max-w-xl px-4">
        {step !== 'service' && step !== 'done' && (
          <button type="button" onClick={goBack} className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-tendi-navy">
            <ArrowLeft size={15} />Voltar
          </button>
        )}

        {step === 'service' && (
          <section>
            <h2 ref={headingRef} tabIndex={-1} className="td-title text-xl focus:outline-none">Serviços</h2>
            {!agenda.services.length && <p className="mt-4 rounded-xl bg-tendi-haze/70 px-4 py-3 text-sm text-slate-500">Nenhum serviço disponível para agendamento online no momento. Fale com a equipe por WhatsApp para marcar.</p>}
            <ul className="mt-4 space-y-2">
              {agenda.services.map(item => (
                <li key={item.id}>
                  <button type="button" onClick={() => {
                    setServiceId(item.id);
                    // Só um profissional cadastrado: nada pra decidir aqui, pula direto pro horário.
                    if (agenda.professionals.length === 1) { setProfessionalId(agenda.professionals[0]!.id); setStep('time'); }
                    else setStep('professional');
                  }} className={optionClass}>
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--booking-tint)] text-slate-800"><SegmentIcon size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold text-tendi-navy">{item.name}</span>
                      <span className="block text-xs text-slate-600">{formatDuration(item.durationMinutes)}</span>
                    </span>
                    {item.priceCents !== null
                      ? <span className="shrink-0 text-sm font-bold text-tendi-navy">{formatPrice(item.priceCents)}</span>
                      : <span className="shrink-0 text-xs font-medium text-slate-600">Sob consulta</span>}
                    <ChevronRight size={16} className="shrink-0 text-slate-500" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {step === 'professional' && (
          <section className={cardClass}>
            <h2 ref={headingRef} tabIndex={-1} className="td-title mt-1 text-xl focus:outline-none">Escolha o {professionalLabel.toLowerCase()}</h2>
            <ul className="mt-4 space-y-2">
              {agenda.professionals.map(item => (
                <li key={item.id}>
                  <button type="button" onClick={() => { setProfessionalId(item.id); setStep('time'); }} className={optionClass}>
                    <ProfessionalAvatar key={item.avatarUrl} professional={item} />
                    <span className="min-w-0 flex-1 break-words font-semibold text-tendi-navy">{item.name}</span>
                    <ChevronRight size={17} className="shrink-0 text-slate-500" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {step === 'time' && (
          <section className={cardClass}>
            <h2 ref={headingRef} tabIndex={-1} className="td-title mt-1 text-xl focus:outline-none">Escolha o dia e o horário</h2>
            {service && professional && (
              <div className="mt-3 flex items-center gap-3 rounded-xl bg-[var(--booking-tint)] p-3">
                <ProfessionalAvatar key={professional.avatarUrl} professional={professional} />
                <div className="min-w-0 break-words">
                  <p className="font-semibold text-tendi-navy">{service.name}</p>
                  <p className="text-sm text-slate-700">{professional.name} · {formatDuration(service.durationMinutes)}</p>
                </div>
              </div>
            )}
            <div className="mt-4 flex items-center justify-between rounded-xl bg-tendi-haze/70 px-2 py-2">
              <button type="button" onClick={() => setDay(current => current > today ? shiftDay(current, -1) : current)} disabled={day <= today} aria-label="Dia anterior" className="td-btn td-btn-secondary min-h-11 min-w-11 shrink-0 justify-center !bg-white disabled:opacity-30"><ChevronLeft size={15} /></button>
              <p aria-live="polite" className="flex min-w-0 items-center justify-center gap-1.5 px-1 text-center text-sm font-semibold text-tendi-navy"><Calendar size={15} className="hidden shrink-0 sm:block" /><span className="first-letter:uppercase">{formatDayLong(day)}</span></p>
              <button type="button" onClick={() => setDay(current => shiftDay(current, 1))} aria-label="Próximo dia" className="td-btn td-btn-secondary min-h-11 min-w-11 shrink-0 justify-center !bg-white"><ChevronRight size={15} /></button>
            </div>

            {slots === null && <p className="mt-6 flex items-center justify-center gap-2 text-sm text-slate-600"><Loader2 size={15} className="animate-spin" />Buscando horários…</p>}
            {slots !== null && slots.length === 0 && <p className="mt-6 text-center text-sm text-slate-600">Sem horários livres nesse dia. Tente outro dia.</p>}
            {slots !== null && slots.length > 0 && (
              <div className="mt-4 grid grid-cols-3 gap-2">
                {slots.map(minutes => (
                  <button key={minutes} type="button" onClick={() => { setStartMinutes(minutes); setStep('contact'); }} className="min-h-11 rounded-xl border border-slate-300 px-1 py-2 text-sm font-semibold text-tendi-navy hover:border-[var(--booking-primary)] hover:bg-[var(--booking-tint)]">
                    {formatTime(minutes)}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {step === 'contact' && service && professional && startMinutes !== null && (
          <section className={cardClass}>
            <h2 ref={headingRef} tabIndex={-1} className="td-title mt-1 text-xl focus:outline-none">Seus dados</h2>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-tendi-haze/70 px-4 py-3 text-sm text-slate-600">
              <ProfessionalAvatar key={professional.avatarUrl} professional={professional} />
              <span>
                <span className="block"><strong className="text-tendi-navy">{service.name}</strong> com {professional.name}</span>
                <span className="mt-0.5 block first-letter:uppercase">{formatDayLong(day)} às {formatTime(startMinutes)}</span>
              </span>
            </div>
            <form onSubmit={event => { event.preventDefault(); void submit(); }} className="mt-4 space-y-3">
              <div>
                <label htmlFor="public-name" className="mb-1.5 block text-sm font-semibold text-slate-600">Seu nome</label>
                <input id="public-name" value={name} onChange={event => setName(event.target.value)} maxLength={120} required autoComplete="name" className="td-input min-h-12 !text-base" placeholder="Nome completo" />
              </div>
              <div>
                <label htmlFor="public-phone" className="mb-1.5 block text-sm font-semibold text-slate-600">WhatsApp</label>
                <input id="public-phone" value={phone} onChange={event => setPhone(formatPhoneInput(event.target.value))} type="tel" autoComplete="tel-national" required className="td-input min-h-12 !text-base" placeholder="(11) 99999-0000" />
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-600"><MessageCircle size={12} />Enviamos a confirmação por aqui.</p>
              </div>
              {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{formError}</p>}
              <button type="submit" disabled={submitting} className="td-btn min-h-12 w-full justify-center !bg-[var(--booking-primary)] !text-[var(--booking-on-primary)]">{submitting && <Loader2 size={15} className="animate-spin" />}Confirmar {customerLabel === 'Paciente' ? 'consulta' : 'agendamento'}</button>
            </form>
          </section>
        )}

        {step === 'done' && service && professional && startMinutes !== null && (
          <section className={`${cardClass} text-center`}>
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[var(--booking-tint)] text-slate-800"><CheckCircle2 size={26} /></span>
            <h2 ref={headingRef} tabIndex={-1} className="td-title mt-4 text-xl focus:outline-none">Agendamento confirmado!</h2>
            <div className="mt-5 flex items-center gap-3 rounded-2xl bg-tendi-haze/70 p-4 text-left">
              <ProfessionalAvatar key={professional.avatarUrl} professional={professional} />
              <div className="min-w-0 break-words">
                <p className="font-semibold text-tendi-navy">{service.name}</p>
                <p className="text-sm text-slate-600">{professional.name}</p>
                <p className="mt-1 text-sm font-semibold text-tendi-teal"><span className="first-letter:uppercase">{formatDayLong(day)}</span> às {formatTime(startMinutes)}</p>
              </div>
            </div>
            {agenda.organization.address && (
              <a href={mapsUrl(agenda.organization.address)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium leading-5 text-tendi-teal underline decoration-tendi-teal/30 underline-offset-2 hover:text-tendi-navy">
                <MapPin size={15} className="shrink-0" />{agenda.organization.address}
              </a>
            )}
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-slate-600"><MessageCircle size={13} />Você vai receber a confirmação pelo WhatsApp.</p>
            <p className="mt-1 text-[11px] text-slate-600">Precisa remarcar ou cancelar? É só responder a mensagem no WhatsApp.</p>
          </section>
        )}

        {step !== 'done' && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-slate-600"><Check size={12} />Agendamento online do TendiDesk</p>
        )}
      </main>
    </div>
  );
}
