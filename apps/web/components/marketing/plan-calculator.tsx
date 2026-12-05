'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight, Bot, ContactRound, Phone, Users } from 'lucide-react';

type PlanKey = 'start' | 'pro' | 'business';
type Billing = 'monthly' | 'annual';

const PLAN_ORDER: PlanKey[] = ['start', 'pro', 'business'];
const PLAN_DETAILS = {
  start: { name: 'Start', monthly: 189, annualMonthly: 160.65, annualTotal: 1927.80 },
  pro: { name: 'Pro', monthly: 289, annualMonthly: 245.65, annualTotal: 2947.80 },
  business: { name: 'Business', monthly: null, annualMonthly: null, annualTotal: null },
} as const;

const formatNumber = (value: number) => value.toLocaleString('pt-BR');
const formatMainPrice = (value: number) => Number.isInteger(value) ? formatNumber(value) : formatMoney(value);
const formatMoney = (value: number) => value.toLocaleString('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function planForAttendants(value: number): number {
  return value <= 4 ? 0 : value <= 10 ? 1 : 2;
}

function planForDuda(value: number): number {
  return value <= 1000 ? 0 : value <= 3000 ? 1 : 2;
}

function RangeControl({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  icon: Icon,
  note,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  icon: typeof Users;
  note?: string;
  onChange: (value: number) => void;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  const rangeStyle = {
    '--range-fill': `${fill}%`,
  } as CSSProperties;

  return (
    <div className="border-t border-dashed border-[#DDE0EC] py-4 first:border-t-0 first:pt-0">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <label htmlFor={id} className="flex min-w-0 items-center gap-2.5 text-sm font-bold text-[#1D2148]">
          <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] bg-[#FBE7F5] text-[#CB0A9F]">
            <Icon size={17} aria-hidden="true" />
          </span>
          <span>{label}</span>
        </label>
        <span className="shrink-0 whitespace-nowrap rounded-[10px] bg-[#ECEEF4] px-3 py-1.5 text-sm font-extrabold text-[#1D2148]">
          {formatNumber(value)} <span className="text-[11px] font-semibold text-[#7A7E9C]">{unit}</span>
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
        style={rangeStyle}
        className="td-plan-range block h-8 w-full cursor-pointer"
      />
      <div className="mt-0.5 flex justify-between text-xs font-semibold text-[#7A7E9C]">
        <span>{formatNumber(min)}</span><span>{formatNumber(max)}</span>
      </div>
      {note && <p className="mt-1.5 text-xs leading-5 text-[#7A7E9C]">{note}</p>}
    </div>
  );
}

export function PlanCalculator() {
  const [attendants, setAttendants] = useState(3);
  const [dudaReplies, setDudaReplies] = useState(800);
  const [contacts, setContacts] = useState(500);
  const [billing, setBilling] = useState<Billing>('monthly');

  const result = useMemo(() => {
    const attendantsTier = planForAttendants(attendants);
    const dudaTier = planForDuda(dudaReplies);
    const tier = Math.max(attendantsTier, dudaTier);
    const key = PLAN_ORDER[tier];
    const plan = PLAN_DETAILS[key];

    const reasons: string[] = [];
    if (attendantsTier === tier && tier > 0) {
      reasons.push(tier === 1
        ? `${formatNumber(attendants)} atendentes — o Start vai até 4 atendentes`
        : `${formatNumber(attendants)} atendentes — o Pro vai até 10 atendentes`);
    }
    if (dudaTier === tier && tier > 0) {
      reasons.push(tier === 1
        ? `${formatNumber(dudaReplies)} respostas da Duda/mês — o Start vai até 1.000 respostas por mês`
        : `${formatNumber(dudaReplies)} respostas da Duda/mês — o Pro vai até 3.000 respostas por mês`);
    }

    return { key, plan, reasons, tier };
  }, [attendants, dudaReplies]);

  const isBusiness = result.key === 'business';
  const price = billing === 'annual' ? result.plan.annualMonthly : result.plan.monthly;

  return (
    <section aria-labelledby="plan-calculator-title" className="bg-[#F4F5F8] py-14 md:py-16">
      <style jsx>{`
        .td-plan-range {
          appearance: none;
          background: transparent;
          --range-fill: 0%;
        }
        .td-plan-range::-webkit-slider-runnable-track {
          height: 8px;
          border-radius: 999px;
          background: linear-gradient(to right, #CB0A9F var(--range-fill), #ECEEF4 var(--range-fill));
        }
        .td-plan-range::-webkit-slider-thumb {
          appearance: none;
          width: 24px;
          height: 24px;
          margin-top: -8px;
          border: 3px solid #CB0A9F;
          border-radius: 50%;
          background: white;
          box-shadow: 0 3px 10px rgba(203,10,159,.3);
        }
        .td-plan-range::-moz-range-track {
          height: 8px;
          border-radius: 999px;
          background: #ECEEF4;
        }
        .td-plan-range::-moz-range-progress {
          height: 8px;
          border-radius: 999px;
          background: #CB0A9F;
        }
        .td-plan-range::-moz-range-thumb {
          width: 18px;
          height: 18px;
          border: 3px solid #CB0A9F;
          border-radius: 50%;
          background: white;
          box-shadow: 0 3px 10px rgba(203,10,159,.3);
        }
        .td-plan-range:focus-visible {
          outline: 2px solid #CB0A9F;
          outline-offset: 3px;
          border-radius: 8px;
        }
      `}</style>
      <div className="mx-auto max-w-[1180px] px-5 sm:px-6">
        <header className="mx-auto max-w-3xl text-center">
          <h2 id="plan-calculator-title" className="text-[clamp(1.7rem,4.4vw,2.6rem)] font-extrabold leading-tight tracking-tight text-[#1D2148]">
            Descubra o plano ideal para o <span className="text-[#CB0A9F]">tamanho da sua operação</span>
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-[#4A4E73] sm:text-base">
            Ajuste os controles abaixo com o tamanho da sua equipe e o volume de atendimento. A gente indica o plano certo na hora — sem você pagar por mais do que precisa.
          </p>
        </header>

        <div className="my-6 flex flex-col items-center gap-2">
          <div role="group" aria-label="Período de cobrança" className="inline-flex gap-1 rounded-full border border-[#DDE0EC] bg-white p-1 shadow-sm">
            <button type="button" aria-pressed={billing === 'monthly'} onClick={() => setBilling('monthly')} className={billing === 'monthly' ? 'rounded-full bg-[#1D2148] px-5 py-2.5 text-sm font-bold text-white' : 'rounded-full px-5 py-2.5 text-sm font-bold text-[#4A4E73] hover:text-[#1D2148]'}>
              Mensal
            </button>
            <button type="button" aria-pressed={billing === 'annual'} onClick={() => setBilling('annual')} className={billing === 'annual' ? 'rounded-full bg-[#1D2148] px-5 py-2.5 text-sm font-bold text-white' : 'rounded-full px-5 py-2.5 text-sm font-bold text-[#4A4E73] hover:text-[#1D2148]'}>
              Anual <span className={billing === 'annual' ? 'ml-1.5 rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#CB0A9F]' : 'ml-1.5 rounded-full bg-[#CB0A9F] px-2 py-0.5 text-[10px] font-extrabold text-white'}>−15%</span>
            </button>
          </div>
          <small className="text-xs text-[#7A7E9C]">{billing === 'annual' ? 'Cobrança anual, com 15% de desconto no Start e no Pro.' : 'Cobrança mês a mês.'}</small>
        </div>

        <div className="grid overflow-hidden rounded-[20px] border border-[#DDE0EC] bg-white shadow-[0_18px_44px_rgba(29,33,72,.12)] lg:grid-cols-[1.55fr_1fr]">
          <div className="p-5 sm:p-8">
            <h3 className="text-lg font-extrabold tracking-tight text-[#1D2148]">Como é a sua operação hoje?</h3>
            <p className="mb-5 mt-1 text-sm text-[#7A7E9C]">Mova os controles e veja a indicação mudar em tempo real.</p>

            <RangeControl id="td-attendants" label="Atendentes na equipe" value={attendants} min={1} max={20} step={1} unit="atendentes" icon={Users} onChange={setAttendants} />
            <RangeControl id="td-duda" label="Respostas da Duda por mês" value={dudaReplies} min={100} max={6000} step={100} unit="/mês" icon={Bot} note="É o agente de IA do TendiDesk respondendo seus clientes no WhatsApp, no Instagram e no chat do site." onChange={setDudaReplies} />

            <div className="border-t border-dashed border-[#DDE0EC] py-4">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2.5 text-sm font-bold text-[#1D2148]"><span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] bg-[#FBE7F5] text-[#CB0A9F]"><Phone size={17} /></span>Número de WhatsApp</span>
                <span className="rounded-[10px] bg-[#ECEEF4] px-3 py-1.5 text-sm font-extrabold text-[#1D2148]">1 <span className="text-[11px] font-semibold text-[#7A7E9C]">número</span></span>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-[#7A7E9C]">Por enquanto, só é possível 1 número de WhatsApp por conta.</p>
            </div>

            <RangeControl id="td-contacts" label="Contatos na base" value={contacts} min={0} max={10000} step={100} unit="contatos" icon={ContactRound} onChange={setContacts} />
          </div>

          <aside aria-live="polite" aria-atomic="true" className="order-first flex flex-col bg-[linear-gradient(160deg,#2A2E5C,#1D2148_45%,#141736)] p-6 text-white lg:order-none lg:p-7">
            <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[.14em] text-[#F49AD9]">Plano indicado para você</p>
            <h3 className="text-3xl font-extrabold leading-tight tracking-tight">{result.plan.name}</h3>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
              {isBusiness ? (
                <span className="text-[1.8rem] font-extrabold leading-tight">Sob consulta</span>
              ) : (
                <>
                  <span className="text-base font-bold text-[#C9CCE8]">R$</span>
                  <span className="text-4xl font-extrabold leading-none tracking-tight">{formatMainPrice(price!)}</span>
                  <span className="font-semibold text-[#C9CCE8]">/mês</span>
                </>
              )}
            </div>
            <p className="mt-2 min-h-5 text-xs text-[#A9ACD2]">
              {isBusiness ? 'Condições e preço definidos para a sua operação.' : billing === 'annual' ? `no plano anual · R$ ${formatMoney(result.plan.annualTotal!)} por ano` : 'no plano mensal'}
            </p>
            <div className="mt-4 rounded-xl border border-white/15 bg-white/[.08] px-4 py-3 text-sm leading-6 text-[#E8EAF6]">
              {result.reasons.length > 0 ? (
                <>Você precisa do <strong className="text-white">{result.plan.name}</strong> porque {result.reasons.map((reason, index) => <span key={reason}>{index > 0 ? ' e ' : ''}<strong className="text-white">{reason}</strong></span>)}.</>
              ) : (
                <>Seu uso cabe no <strong className="text-white">Start</strong>: até 4 atendentes e até 1.000 respostas da Duda por mês.</>
              )}
            </div>
            <ul className="mt-4 grid grid-cols-2 gap-2.5">
              <li className="rounded-[10px] bg-white/[.06] px-3 py-2"><span className="block text-[10px] font-bold uppercase tracking-wider text-[#A9ACD2]">Atendentes</span><strong className="mt-0.5 block text-base">{formatNumber(attendants)}</strong></li>
              <li className="rounded-[10px] bg-white/[.06] px-3 py-2"><span className="block text-[10px] font-bold uppercase tracking-wider text-[#A9ACD2]">Respostas da Duda</span><strong className="mt-0.5 block text-base">{formatNumber(dudaReplies)}/mês</strong></li>
              <li className="rounded-[10px] bg-white/[.06] px-3 py-2"><span className="block text-[10px] font-bold uppercase tracking-wider text-[#A9ACD2]">Número de WhatsApp</span><strong className="mt-0.5 block text-base">1</strong></li>
              <li className="rounded-[10px] bg-white/[.06] px-3 py-2"><span className="block text-[10px] font-bold uppercase tracking-wider text-[#A9ACD2]">Contatos na base</span><strong className="mt-0.5 block text-base">{formatNumber(contacts)}</strong></li>
            </ul>
            <div className="mt-auto pt-5">
              <a href="#planos" className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#CB0A9F] px-5 py-3 text-center text-sm font-extrabold text-white transition hover:bg-[#A50881] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                {isBusiness ? 'Falar com especialista' : 'Testar grátis por 7 dias'} <ArrowRight size={17} aria-hidden="true" />
              </a>
              <p className="mt-2.5 text-center text-xs text-[#A9ACD2]">{isBusiness ? 'Plano sob consulta, com implantação assistida.' : '7 dias grátis para conhecer a plataforma.'}</p>
            </div>
          </aside>
        </div>
        <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-[#7A7E9C]">
          Preços em reais. No plano anual, o Start e o Pro têm 15% de desconto e a cobrança é feita uma vez por ano. O Business é sob consulta e não tem desconto anual exibido.
        </p>
      </div>
    </section>
  );
}
