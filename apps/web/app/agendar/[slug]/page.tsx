'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  ArrowLeft, ArrowRight, Briefcase, Calendar, Check, CheckCircle2, ChevronLeft, ChevronRight,
  Flower2, Loader2, MapPin, MessageCircle, Scissors, Stethoscope,
} from 'lucide-react';
import { BrandLoader } from '@/components/brand-loader';
import { SEGMENT_INFO, formatDayLong, formatDuration, formatPrice, isSegment, localParts, shiftDay } from '@/lib/agenda';

type Organization = { name: string; segment: string; logoUrl: string | null; address: string | null };
type Professional = { id: string; name: string; color: string; avatarUrl?: string | null };
type Service = { id: string; name: string; durationMinutes: number; priceCents: number | null };
type Agenda = { organization: Organization; professionals: Professional[]; services: Service[] };

type Step = 'intro' | 'service' | 'professional' | 'time' | 'contact' | 'done';

const STEP_ORDER: Step[] = ['service', 'professional', 'time', 'contact'];

/** Ícone por segmento: reforça o tipo de negócio na tela de entrada, igual à configuração interna. */
const SEGMENT_ICON: Record<string, typeof Scissors> = {
  barbershop: Scissors, clinic: Stethoscope, beauty: Flower2, other: Briefcase,
};
const STEP_LABELS = ['Serviço', 'Profissional', 'Horário', 'Dados'];
const cardClass = 'rounded-3xl border border-tendi-line bg-white p-4 shadow-card sm:p-7';
const optionClass = 'flex min-h-16 w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-tendi-teal hover:bg-tendi-tealsoft/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tendi-teal';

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
  const [step, setStep] = useState<Step>('intro');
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
    if (step === 'intro') return;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  const segment = agenda && isSegment(agenda.organization.segment) ? agenda.organization.segment : 'other';
  const customerLabel = SEGMENT_INFO[segment].customer;
  const professionalLabel = SEGMENT_INFO[segment].professional;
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

  const formatTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const goBack = () => setStep(step === 'professional' ? 'service' : step === 'time' ? (agenda.professionals.length === 1 ? 'service' : 'professional') : step === 'contact' ? 'time' : 'intro');

  return (
    <div className="min-h-dvh bg-[#f5f6fa] pb-[max(2rem,env(safe-area-inset-bottom))]">
      {step === 'intro' ? (
        <header className="px-4 pt-5 sm:pt-12">
          <div className="mx-auto w-full max-w-xl rounded-[2rem] border border-white bg-white px-5 py-7 text-center shadow-card sm:p-10">
            {agenda.organization.logoUrl
              ? <img src={agenda.organization.logoUrl} alt="" className="mx-auto h-16 w-auto max-w-[75%] object-contain sm:h-20" />
              : <span className={`mx-auto flex size-14 items-center justify-center rounded-2xl bg-tendi-tealsoft text-tendi-teal`}><SegmentIcon size={24} /></span>}
            <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-tendi-line bg-tendi-haze px-3 py-1 text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">Agendamento online</p>
            <h1 className="mt-3 break-words text-3xl font-extrabold sm:text-4xl leading-tight tracking-tight text-tendi-navy">{agenda.organization.name}</h1>
            <p className="mt-2 text-sm text-slate-500">Escolha um serviço e reserve seu horário online.</p>
            {agenda.organization.address && (
              <a href={mapsUrl(agenda.organization.address)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium leading-5 text-tendi-teal underline decoration-tendi-teal/30 underline-offset-2 hover:text-tendi-navy">
                <MapPin size={15} className="shrink-0" />{agenda.organization.address}
              </a>
            )}
            <button type="button" onClick={() => setStep('service')} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-tendi-navy px-6 text-sm font-bold text-white transition hover:-translate-y-0.5 hover:bg-[#13153a]">
              Agendar horário<ArrowRight size={16} />
            </button>
            <p className="mt-3 flex items-center justify-center gap-2 text-xs font-medium text-slate-600">
              <MessageCircle size={15} className="text-tendi-teal" />Confirmação pelo WhatsApp
            </p>

            {agenda.services.length > 0 && (
              <div className="mt-8 rounded-2xl border border-tendi-line bg-tendi-haze/50 p-4 text-left">
                <p className="text-[11px] font-bold uppercase tracking-[.1em] text-slate-600">Serviços disponíveis</p>
                <ul className="mt-2.5 divide-y divide-tendi-line/70">
                  {agenda.services.slice(0, 3).map(item => (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 truncate font-medium text-tendi-navy">{item.name}</span>
                      <span className="shrink-0 text-xs text-slate-600">{formatDuration(item.durationMinutes)}{item.priceCents !== null ? ` · ${formatPrice(item.priceCents)}` : ''}</span>
                    </li>
                  ))}
                </ul>
                {agenda.services.length > 3 && <p className="mt-2 text-xs text-slate-600">+{agenda.services.length - 3} outro{agenda.services.length - 3 > 1 ? 's' : ''} serviço{agenda.services.length - 3 > 1 ? 's' : ''}</p>}
              </div>
            )}
          </div>
        </header>
      ) : (
        <header className="border-b border-tendi-line bg-white px-4 py-3">
          <div className="mx-auto flex max-w-xl items-center gap-3">
          {agenda.organization.logoUrl
            ? <img src={agenda.organization.logoUrl} alt="" className="h-10 w-auto max-w-[35%] shrink-0 object-contain" />
            : null}
          <div className="min-w-0">
            <p className="break-words font-semibold text-tendi-navy">{agenda.organization.name}</p>
            <p className="text-xs text-slate-600">Agendamento online</p>
          </div>
          </div>
        </header>
      )}

      {step !== 'intro' && step !== 'done' && (
        <ol aria-label="Etapas do agendamento" className="mx-auto mt-4 grid max-w-xl grid-cols-4 gap-1.5 px-4">
          {STEP_ORDER.map((item, index) => (
            <li key={item} aria-current={step === item ? 'step' : undefined}
              className={`min-w-0 border-t-2 pt-2 text-center text-[11px] font-semibold sm:text-sm ${index < stepNumber ? 'border-tendi-teal text-tendi-teal' : 'border-slate-200 text-slate-600'}`}>
              {STEP_LABELS[index]}
            </li>
          ))}
        </ol>
      )}

      <main className={step === 'intro' ? '' : 'mx-auto mt-4 max-w-xl px-4'}>
        {step !== 'intro' && step !== 'done' && (
          <button type="button" onClick={goBack} className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-tendi-navy">
            <ArrowLeft size={15} />Voltar
          </button>
        )}

        {step === 'service' && (
          <section className={cardClass}>
            <h2 ref={headingRef} tabIndex={-1} className="td-title mt-1 text-xl focus:outline-none">Escolha o serviço</h2>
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
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tendi-tealsoft text-tendi-teal"><SegmentIcon size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold text-tendi-navy">{item.name}</span>
                      <span className="block text-xs text-slate-600">{formatDuration(item.durationMinutes)}</span>
                    </span>
                    {item.priceCents !== null
                      ? <span className="shrink-0 text-sm font-bold text-tendi-navy">{formatPrice(item.priceCents)}</span>
                      : <span className="shrink-0 text-xs font-medium italic text-slate-600">Sob consulta</span>}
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
                  <button key={minutes} type="button" onClick={() => { setStartMinutes(minutes); setStep('contact'); }} className="min-h-11 rounded-xl border border-slate-300 px-1 py-2 text-sm font-semibold text-tendi-navy hover:border-tendi-teal hover:bg-tendi-tealsoft/40">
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
              <button type="submit" disabled={submitting} className="td-btn td-btn-teal min-h-12 w-full justify-center">{submitting && <Loader2 size={15} className="animate-spin" />}Confirmar {customerLabel === 'Paciente' ? 'consulta' : 'agendamento'}</button>
            </form>
          </section>
        )}

        {step === 'done' && service && professional && startMinutes !== null && (
          <section className={`${cardClass} text-center`}>
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-tendi-tealsoft text-tendi-teal"><CheckCircle2 size={26} /></span>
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

        {step !== 'intro' && step !== 'done' && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-slate-600"><Check size={12} />Agendamento online do TendiDesk</p>
        )}
      </main>
    </div>
  );
}
