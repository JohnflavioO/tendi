import Image from 'next/image';
import Link from 'next/link';
import { HomepageOffers } from '@/components/marketing/offer-popup';
import {
  ArrowRight, CalendarCheck, CheckCircle2, ChevronDown, Instagram, MessageCircle, ReceiptText, Send, Workflow,
} from 'lucide-react';
import { siteContent, features, steps, getFaqs } from '@/content/marketing/site';
import { testimonials } from '@/content/marketing/testimonials';
import { getTrialDays } from '@/lib/trial-days';
import { trialDaysLabel } from '@/lib/trial';
import { Pricing } from '@/components/marketing/pricing';
import { getBusinessAiReplies, getPublicPlans } from '@/lib/public-plans';
import { ProductPreview } from '@/components/marketing/product-preview';
import { Reveal } from '@/components/marketing/reveal';
import { PlatformTour } from '@/components/marketing/platform-tour';
import { PlanCalculator } from '@/components/marketing/plan-calculator';
import { ChannelBadge } from '@/components/inbox/channel-badge';
import { CHANNEL_ORDER, CHANNEL_INFO } from '@/lib/channels';

function PipelinePreview() {
  const stages = [
    { label: 'Novo contato', count: '12', width: 'w-[78%]' },
    { label: 'Em atendimento', count: '08', width: 'w-[58%]' },
    { label: 'Proposta enviada', count: '05', width: 'w-[38%]' },
  ];
  return (
    <div className="rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-[0_24px_70px_rgba(32,39,91,.10)] sm:p-7">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-5">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#CB0A9F]">Visão comercial</p><h3 className="mt-1 text-lg font-bold text-[#25275B]">Pipeline de oportunidades</h3></div>
        <span className="rounded-lg bg-[#F2F8F7] px-3 py-2 text-xs font-semibold text-[#004751]">Esta semana</span>
      </div>
      <div className="mt-6 space-y-5">
        {stages.map((stage) => (
          <div key={stage.label}>
            <div className="mb-2 flex items-center justify-between text-xs"><span className="font-semibold text-slate-600">{stage.label}</span><span className="font-bold tabular-nums text-[#25275B]">{stage.count}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full bg-[#004751] ${stage.width}`} /></div>
          </div>
        ))}
      </div>
      <div className="mt-7 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-[#F7F8FC] p-4"><p className="text-[10px] font-semibold text-slate-500">Em acompanhamento</p><p className="mt-1 text-2xl font-extrabold text-[#25275B]">25</p></div>
        <div className="rounded-xl bg-[#F7F8FC] p-4"><p className="text-[10px] font-semibold text-slate-500">Etapas organizadas</p><p className="mt-1 text-2xl font-extrabold text-[#25275B]">03</p></div>
      </div>
      <p className="mt-4 text-[11px] font-medium text-slate-500">Exemplo ilustrativo: números e nomes fictícios, não são dados de clientes.</p>
    </div>
  );
}

/**
 * Vitrine da 2ª via de boleto (plano Pro): a conversa acontece (pedido do cliente, "digitando…"
 * e a confirmação) e o boleto chega como resultado — tudo com uma entrada encadeada em CSS
 * (.animate-fade-up com atraso crescente + os pontinhos de "digitando" em app/globals.css).
 * Toca uma vez ao carregar a seção, sem JS nem scroll listener, pra não pesar a landing.
 */
function BoletoAutomationPreview() {
  const providers = ['Asaas', 'Pagar.me', 'Vindi'];
  return (
    <div className="relative mx-auto w-full max-w-[480px]">
      <div className="rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-[0_24px_70px_rgba(32,39,91,.12)] sm:p-7">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">Cobrança automática</p><h3 className="mt-1 text-lg font-bold text-[#25275B]">2ª via de boleto</h3></div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#004751]/[.08] text-[#004751]"><ReceiptText size={18} /></span>
        </div>

        <div className="mt-5 space-y-2">
          <p className="animate-fade-up ml-auto w-fit max-w-[82%] rounded-2xl rounded-br-sm bg-[#F5F6FB] px-3.5 py-2.5 text-xs leading-5 text-slate-600">Oi, preciso da 2ª via do meu boleto</p>
          <div className="td-typing-wrap flex w-fit items-center gap-1.5 rounded-2xl rounded-bl-sm bg-[#004751] px-3.5 py-3 text-white" style={{ animationDelay: '.55s' }}>
            <span className="td-typing-dot" /><span className="td-typing-dot" /><span className="td-typing-dot" />
          </div>
          <p className="animate-fade-up max-w-[85%] rounded-2xl rounded-bl-sm bg-[#004751] px-3.5 py-2.5 text-xs leading-5 text-white" style={{ animationDelay: '1.35s' }}>Encontrei! Segue a linha digitável e o PDF do seu boleto.</p>
        </div>

        <div className="animate-fade-up mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-[#FAFBFD]" style={{ animationDelay: '1.7s' }}>
          <div className="h-1 w-full bg-gradient-to-r from-[#004751] to-[#2F316B]" />
          <div className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Valor</p><p className="mt-1 text-2xl font-extrabold text-[#25275B]">R$ 189,00</p></div>
              <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-700">Vence em 20/11</span>
            </div>
            <div className="mt-4 border-t border-slate-200 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Linha digitável</p>
              <p className="mt-1 truncate font-mono text-[11px] text-slate-600">23793.38128 60000.000003 00000.000400 1 84340000018900</p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <span className="text-[10px] font-semibold text-slate-400">Conecta com</span>
          {providers.map(provider => <span key={provider} className="rounded-full bg-[#F7F8FC] px-2.5 py-1 text-[10px] font-semibold text-[#2F316B]">{provider}</span>)}
        </div>
      </div>
      <p className="mt-3 text-center text-[11px] font-medium text-slate-500">Exemplo ilustrativo: números e nomes fictícios, não são dados de clientes.</p>
    </div>
  );
}

function HeroProductScene() {
  return (
    <figure className="relative isolate min-w-0 pt-[clamp(13.5rem,66vw,22rem)] sm:mx-auto sm:w-full sm:max-w-[38rem] lg:pt-[clamp(17rem,27vw,23rem)]">
      <div aria-hidden="true" style={{ animationDelay: '250ms' }} className="lp-ring pointer-events-none absolute inset-x-[6%] top-[7%] aspect-square rounded-full border border-[#D5BBF0]/20" />
      <div aria-hidden="true" style={{ animationDelay: '120ms' }} className="lp-ring pointer-events-none absolute inset-x-[13%] top-[14%] aspect-square rounded-full border border-[#D5BBF0]/15 bg-[radial-gradient(circle_at_50%_42%,#8C6BAC_0%,#4F386E_44%,transparent_72%)]" />
      <div style={{ animationDelay: '150ms' }} className="lp-portrait pointer-events-none absolute inset-x-[7%] -top-2 h-[94%] sm:inset-x-[10%] sm:-top-5 [mask-image:linear-gradient(to_bottom,black_78%,transparent)]">
        <Image
          src="/brand/landing-hero-retrato.webp"
          alt=""
          fill
          priority
          sizes="(min-width: 1440px) 490px, (min-width: 1024px) 38vw, (min-width: 640px) 490px, 85vw"
          className="object-contain object-top"
        />
      </div>
      <div style={{ animationDelay: '650ms' }} className="lp-rise relative max-w-[20rem] overflow-hidden rounded-2xl border border-[#F0DFEF] bg-[#FFFCFE] text-[#25275B] shadow-[0_24px_70px_-20px_rgba(0,0,0,.65)] sm:ml-1 lg:-ml-3">
        <div className="flex items-center gap-2 border-b border-[#EDEAF2] px-4 py-3 sm:px-5">
          <ChannelBadge channel="whatsapp" className="size-6" />
          <span className="text-sm font-bold">WhatsApp</span>
          <span className="ml-auto text-xs text-slate-600">Exemplo ilustrativo</span>
        </div>
        <div className="space-y-2 px-4 py-3 text-sm leading-5 sm:px-5 sm:py-4">
          <p style={{ animationDelay: '1000ms' }} className="lp-pop w-fit rounded-lg bg-[#F2EFF7] px-3 py-2">Vocês atendem aos sábados?</p>
          <p style={{ animationDelay: '1450ms' }} className="lp-pop ml-auto w-fit rounded-lg bg-[#E6F4EF] px-3 py-2 text-[#174F49]">
            <span className="mb-0.5 block text-xs font-semibold">Agente de IA</span>
            Sim! Aos sábados, das 9h às 14h.
          </p>
        </div>
      </div>
      <figcaption style={{ animationDelay: '1900ms' }} className="lp-pop relative ml-auto mt-3 flex w-fit max-w-full items-center gap-3 rounded-xl border border-[#C8E0D9] bg-[#E3F3EE] px-3.5 py-3 text-[#174F49] shadow-xl sm:mr-1 sm:-mt-4">
        <CalendarCheck aria-hidden="true" size={22} className="shrink-0" />
        <div>
          <p className="text-sm font-bold">Horário confirmado</p>
          <p className="mt-0.5 text-xs">Agendar · sábado, 10h</p>
        </div>
      </figcaption>
    </figure>
  );
}

/** Integrações concretas e os dois jeitos de conectar o WhatsApp, em linguagem simples. */
const INTEGRATIONS: Array<{ name: string; what: string; plan?: string }> = [
  { name: 'WhatsApp', what: 'Conversas, áudios, fotos e documentos no Inbox, com IA e lembretes do Agendar. Por QR Code ou pela API oficial da Meta.' },
  { name: 'Instagram Direct', what: 'Mensagens do Direct no mesmo Inbox. Automação de comentários e Direct nos planos Pro e Business.' },
  { name: 'Facebook Messenger', what: 'Mensagens da sua Página do Facebook no mesmo Inbox.' },
  { name: 'Chat do site', what: 'Um balão de conversa para colar no seu site, com IA e passagem para a equipe.' },
  { name: 'Asaas, Pagar.me (Stone) e Vindi', what: 'A IA envia a 2ª via de boleto ao cliente que pedir.', plan: 'Plano Pro' },
  { name: 'Página de agendamento', what: 'Link público para o cliente marcar horário sozinho, com confirmação pelo WhatsApp.' },
];

const CONNECTION_MODES = [
  {
    title: 'QR Code', subtitle: 'Planos Start e Pro',
    how: 'Você abre o WhatsApp no celular da empresa e lê o QR Code no TendiDesk, como no WhatsApp Web.',
    pros: ['Fica pronto em minutos, sem cadastro na Meta', 'Usa o número que a empresa já tem', 'O celular continua recebendo as mensagens normalmente'],
    cons: ['Não é um canal oficial da Meta: envio em massa ou para quem não tem seu número salvo pode levar ao bloqueio do número', 'Se o celular ficar muitos dias desligado ou sem internet, a conexão cai e é preciso ler o QR Code de novo'],
  },
  {
    title: 'API oficial da Meta', subtitle: 'Plano Business, com implantação assistida',
    how: 'O número é cadastrado na Meta (dona do WhatsApp) e ligado ao TendiDesk pela nossa equipe, sem QR Code.',
    pros: ['Canal oficial, com menos risco de bloqueio', 'Não depende de um celular ligado', 'Indicado para volume maior de atendimento'],
    cons: ['Ativação mais demorada: exige conta empresarial verificada na Meta', 'Mensagens livres só até 24 h depois da última mensagem do cliente; depois disso, só modelos aprovados pela Meta', 'A Meta pode cobrar à parte pelas mensagens, pela tabela dela'],
  },
];

function WhatsappConnectionModes() {
  return (
    <section id="integracoes" aria-labelledby="integracoes-title" className="scroll-mt-24 border-b border-[#DADBCF] bg-white py-16 md:py-20">
      <div className="mx-auto max-w-[1200px] px-5 md:px-6">
        <Reveal>
          <p className="text-sm font-semibold text-[#8B1A73]">Integrações</p>
          <h2 id="integracoes-title" className="mt-4 text-3xl font-bold leading-tight text-[#25275B] md:text-4xl">O que conecta com o TendiDesk</h2>
        </Reveal>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {INTEGRATIONS.map((item, index) => (
            <Reveal as="li" key={item.name} delayMs={(index % 3) * 90} className="rounded-2xl border border-[#E8E5F0] bg-[#FCFBFE] p-5">
              <p className="flex flex-wrap items-center gap-2 font-bold text-[#25275B]">{item.name}{item.plan && <span className="rounded-md bg-[#F5E9F5] px-1.5 py-0.5 text-[11px] font-semibold text-[#93236F]">{item.plan}</span>}</p>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">{item.what}</p>
            </Reveal>
          ))}
        </ul>
        <h3 className="mt-14 text-2xl font-bold text-[#25275B]">Dois jeitos de conectar o WhatsApp</h3>
        <p className="mt-2 max-w-2xl text-base leading-7 text-slate-600">As conversas chegam no mesmo Inbox nos dois casos. A diferença está em como o número se liga ao TendiDesk.</p>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {CONNECTION_MODES.map((mode, index) => (
            <Reveal as="article" key={mode.title} delayMs={index * 120} className="rounded-2xl border border-[#E3DFE9] p-6">
              <p className="text-xl font-bold text-[#25275B]">{mode.title}</p>
              <p className="text-sm font-semibold text-[#004751]">{mode.subtitle}</p>
              <p className="mt-3 text-sm leading-6 text-slate-600">{mode.how}</p>
              <p className="mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Vantagens</p>
              <ul className="mt-2 space-y-2 text-sm text-slate-700">{mode.pros.map(item => <li key={item} className="flex gap-2"><CheckCircle2 size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-600" />{item}</li>)}</ul>
              <p className="mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Limites</p>
              <ul className="mt-2 space-y-2 text-sm text-slate-700">{mode.cons.map(item => <li key={item} className="flex gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-amber-500" />{item}</li>)}</ul>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

// O prazo do teste vem do banco; revalida a página para refletir mudanças feitas no console admin.
export const revalidate = 300;

export default async function MarketingHome() {
  const [trialDays, plans, businessAiReplies] = await Promise.all([getTrialDays(), getPublicPlans(), getBusinessAiReplies()]);
  const trialLabel = trialDaysLabel(trialDays);
  const faqs = getFaqs(trialLabel, plans);
  // Preço de entrada no hero: o mensal; o anual aparece na mesma frase, dizendo que é do plano anual.
  const startMonthly = plans.map(plan => plan.monthlyPrice ?? Infinity).reduce((a, b) => Math.min(a, b), Infinity);
  const startAnnual = plans.map(plan => plan.annualPrice ? plan.annualPrice / 12 : Infinity).reduce((a, b) => Math.min(a, b), Infinity);
  const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
  return (
    <>
      <HomepageOffers />
      <section aria-labelledby="landing-title" className="relative isolate overflow-hidden bg-[#15142E] text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_83%_54%,#3E2B59_0%,transparent_58%)]" />
        <div className="mx-auto grid max-w-[1440px] items-center gap-10 px-5 pb-8 pt-10 sm:px-10 sm:pb-12 sm:pt-14 lg:grid-cols-[.95fr_1.05fr] lg:gap-14 lg:py-12 xl:px-14">
          <div className="min-w-0">
            <p style={{ animationDelay: '150ms' }} className="lp-rise flex items-center gap-3 text-sm font-semibold text-[#F0BCD9]">
              <span aria-hidden="true" style={{ animationDelay: '450ms' }} className="lp-line h-px w-7 bg-current" /> Atendimento omnichannel
            </p>
            <h1 id="landing-title" className="mt-4 max-w-[17ch] text-[clamp(2.6rem,5.2vw,5rem)] font-bold leading-[1.02] tracking-[-.06em]">
              <span style={{ animationDelay: '230ms' }} className="lp-rise block">Da primeira mensagem </span><span style={{ animationDelay: '340ms' }} className="lp-rise block text-[#F0BCD9]">à hora marcada.</span>
            </h1>
            <p style={{ animationDelay: '450ms' }} className="lp-rise mt-5 max-w-[44ch] text-base leading-relaxed text-[#E0DCEA] sm:text-lg">
              WhatsApp, Instagram e chat numa caixa de entrada. A IA responde às dúvidas, e sua equipe marca horários e envia lembretes com o Agendar.
            </p>
            <div style={{ animationDelay: '560ms' }} className="lp-rise mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/register" className="inline-flex min-h-12 items-center gap-3 rounded-lg bg-[#F0BCD9] px-4 py-2 text-sm font-bold text-[#252046] transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                {siteContent.primaryCta}
                <span className="rounded-md bg-[#252046]/10 p-1.5"><ArrowRight size={17} aria-hidden="true" /></span>
              </Link>
              <a href="#como-funciona" className="py-2 text-sm font-semibold underline decoration-white/45 underline-offset-4 hover:decoration-white">
                Veja como funciona
              </a>
            </div>
            <p style={{ animationDelay: '660ms' }} className="lp-rise mt-4 text-sm text-[#D8D2E4]">
              {trialLabel} grátis · sem cartão · a partir de {Number.isFinite(startMonthly) ? brl(startMonthly) : 'R$ 189'}/mês{Number.isFinite(startAnnual) && startAnnual < startMonthly ? <> (ou {brl(Math.round(startAnnual * 100) / 100)}/mês no plano anual)</> : null}
            </p>
            <p style={{ animationDelay: '760ms' }} className="lp-rise mt-6 max-w-md border-t border-white/15 pt-4 text-sm text-[#D8D2E4]">
              Para barbearias, clínicas, salões e outros negócios de serviços.
            </p>
          </div>
          <HeroProductScene />
        </div>
      </section>

      <section aria-labelledby="landing-channels" className="border-b border-[#DADBCF] bg-[#F8F7F1]">
        <div className="mx-auto grid max-w-[1440px] items-center gap-5 px-5 py-7 sm:px-10 sm:py-9 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8 xl:px-14">
          <div>
            <h2 id="landing-channels" className="text-lg font-bold tracking-tight text-[#25275B]">Canais de atendimento</h2>
            <p className="mt-1 text-sm leading-5 text-[#5D586B]">Todos na mesma caixa de entrada.</p>
          </div>
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            {CHANNEL_ORDER.map((channel, index) => (
              <li key={channel} style={{ animationDelay: `${800 + index * 90}ms` }} className="lp-rise flex min-w-0 items-center gap-2 rounded-xl border border-[#E3DFE9] bg-white px-2.5 py-3 text-sm font-semibold text-[#25275B] shadow-[0_2px_4px_rgba(37,39,91,.04)] sm:gap-3 sm:px-3 xl:px-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#F4F1F8] sm:size-10">
                  <ChannelBadge channel={channel} className="size-6" />
                </span>
                <span className="min-w-0 leading-tight">{CHANNEL_INFO[channel].label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <WhatsappConnectionModes />

      <section id="recursos" className="scroll-mt-24 bg-[#F8F7F1] py-16 md:py-24">
        <div className="mx-auto grid max-w-[1280px] items-start gap-8 px-5 sm:px-8 lg:grid-cols-[.75fr_1.25fr] lg:gap-20">
          <Reveal>
            <h2 className="max-w-[14ch] text-4xl font-bold leading-[1.08] tracking-[-.045em] text-[#25275B] md:text-5xl">
              O que sua equipe pode fazer no TendiDesk
            </h2>
            <a href="#planos" className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#004751] underline underline-offset-4">
              Comparar planos<ArrowRight size={16} aria-hidden="true" />
            </a>
          </Reveal>
          <dl className="border-t border-[#DADBCF]">
            {features.map(feature => (
              <Reveal key={feature.id} className="grid gap-2 border-b border-[#DADBCF] py-5 sm:grid-cols-[.85fr_1.15fr] sm:gap-6 sm:py-6">
                <dt className="text-lg font-bold leading-snug text-[#25275B]">{feature.title}</dt>
                <dd>
                  <p className="text-sm leading-6 text-slate-700">{feature.description}</p>
                  <p className="mt-2 text-xs leading-5 text-slate-600">{feature.detail}</p>
                </dd>
              </Reveal>
            ))}
          </dl>
        </div>
      </section>

      <section id="novidades" aria-labelledby="novidades-title" className="scroll-mt-24 border-y border-[#E8E5F0] bg-white py-12 md:py-14">
        <div className="mx-auto max-w-[1200px] px-5 md:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[.16em] text-[#8B1A73]">Novidades</p>
            <h2 id="novidades-title" className="mt-2 text-3xl font-bold tracking-tight text-[#25275B] md:text-4xl">Novidades no TendiDesk</h2>
          </div>

          <Reveal className="mt-7 grid gap-4 md:grid-cols-2 md:gap-5">
            <article className="grid min-w-0 grid-cols-[minmax(0,1fr)_112px] items-center gap-3 rounded-2xl border border-[#E8E5F0] bg-[#FCFBFE] p-4 sm:grid-cols-[minmax(0,1fr)_148px] sm:gap-5 sm:p-5">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#25275B]">Meu dia</h3>
                <p className="mt-2 text-sm leading-5 text-slate-600">Abra o TendiDesk e saiba o que fazer hoje, sem caçar em cada tela.</p>
              </div>
              <div aria-label="Resumo do Meu dia: 6 mensagens sem resposta, 0 agendamentos hoje, 8 follow-ups atrasados e 9 oportunidades abertas" className="rounded-xl border border-[#E5E7F0] bg-white p-2.5 shadow-[0_4px_14px_rgba(37,39,91,.05)] sm:p-3">
                <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Meu dia</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {[
                    { value: '6', label: 'Sem resposta' },
                    { value: '0', label: 'Agendamentos' },
                    { value: '8', label: 'Follow-ups' },
                    { value: '9', label: 'Oportunidades' },
                  ].map(item => (
                    <div key={item.label} className="min-w-0 rounded-lg bg-[#F6F5FA] px-1.5 py-2">
                      <p className="text-lg font-extrabold leading-none tabular-nums text-[#25275B]">{item.value}</p>
                      <p className="mt-1 truncate text-[8px] font-medium leading-tight text-slate-500">{item.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            </article>

            <article className="grid min-w-0 grid-cols-[minmax(0,1fr)_112px] items-center gap-3 rounded-2xl border border-[#E8E5F0] bg-[#FCFBFE] p-4 sm:grid-cols-[minmax(0,1fr)_148px] sm:gap-5 sm:p-5">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#25275B]">Avaliação do atendimento</h3>
                <p className="mt-2 text-sm leading-5 text-slate-600">Saiba como cada atendimento terminou e quem resolveu, com a avaliação salva no histórico.</p>
              </div>
              <div aria-label="Atendimento encerrado, avaliação de cinco estrelas em cinco" className="rounded-xl border border-[#E5E7F0] bg-white p-2.5 shadow-[0_4px_14px_rgba(37,39,91,.05)] sm:p-3">
                <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Histórico</p>
                <div className="mt-3 flex items-center gap-0.5 text-[#E7A72B]" aria-label="5 de 5 estrelas">
                  {Array.from({ length: 5 }, (_, index) => <span key={index} className="text-base leading-none">★</span>)}
                </div>
                <p className="mt-2 text-[10px] font-bold leading-snug text-[#25275B]">Atendimento encerrado</p>
                <p className="mt-1 text-[10px] font-semibold text-[#004751]">5/5</p>
              </div>
            </article>
          </Reveal>

          <div className="mt-6 text-center">
            <Link href="/register" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#25275B] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#181A43] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#25275B]">
              Começar teste grátis por 7 dias <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <PlatformTour />

      <section id="como-funciona" className="scroll-mt-24 bg-[#004751] py-16 text-white md:py-20">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight md:text-5xl">Como começar</h2>
          <ol className="mt-9 grid gap-6 md:grid-cols-3 md:gap-10">
            {steps.map((step, index) => (
              <Reveal as="li" key={step.number} delayMs={index * 120} className="border-t border-white/35 pt-5">
                <span aria-hidden="true" className="text-sm font-semibold text-[#ADE1D7]">{step.number}</span>
                <h3 className="mt-3 text-xl font-bold">{step.title}</h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-white/85">{step.description}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-white py-16 md:py-24">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="grid grid-cols-1 items-center gap-12 md:grid-cols-2">
            <Reveal delayMs={150} className="order-2 min-w-0 rounded-xl bg-[#F7F8FC] p-3 sm:p-7 md:order-1"><PipelinePreview /></Reveal>
            <Reveal className="order-1 md:order-2"><p className="text-sm font-semibold text-[#8B1A73]">Gestão comercial</p><h2 className="mt-4 text-3xl font-bold leading-tight text-[#25275B] md:text-4xl">O relacionamento continua depois da primeira resposta.</h2><p className="mt-5 text-base leading-7 text-slate-600">Acompanhe oportunidades por etapa, organize prioridades e ajude o time a saber qual é o próximo passo de cada negociação.</p><div className="mt-6 flex items-start gap-3 rounded-xl border border-[#004751]/15 bg-[#F2F8F7] p-4"><Workflow size={20} className="mt-0.5 shrink-0 text-[#004751]" /><p className="text-sm leading-6 text-slate-600">Atendimento e CRM conectados para dar continuidade ao relacionamento com seus contatos.</p></div></Reveal>
          </div>
        </div>
      </section>

      <section className="bg-white py-20 md:py-24">
        <div className="mx-auto max-w-[1200px] px-5 md:px-6">
          <div className="grid grid-cols-1 items-center gap-12 md:grid-cols-2">
            <Reveal>
              <p className="text-sm font-semibold text-[#8B1A73]">Exclusivo do TendiDesk Pro</p>
              <h2 className="mt-4 text-3xl font-bold leading-tight text-[#25275B] md:text-4xl">Menos pedido de boleto para a equipe. Mais pagamento em dia.</h2>
              <p className="mt-5 text-base leading-7 text-slate-600">Quando o cliente pede a 2ª via pelo WhatsApp, Instagram ou chat do site, a sua agente de IA (a Duda, no nosso exemplo; o nome é você quem escolhe) já pede o CPF ou CNPJ e envia a linha digitável e o PDF na hora — sem abrir chamado para a equipe.</p>
              <ul className="mt-6 space-y-3 text-sm text-slate-600">
                <li className="flex gap-2"><CheckCircle2 size={17} className="shrink-0 text-emerald-600" />Conecta com Asaas, Pagar.me (Stone) ou Vindi</li>
                <li className="flex gap-2"><CheckCircle2 size={17} className="shrink-0 text-emerald-600" />Chave de API guardada com criptografia, ninguém da equipe vê depois de salva</li>
                <li className="flex gap-2"><CheckCircle2 size={17} className="shrink-0 text-emerald-600" />Funciona em qualquer canal com IA ligada</li>
              </ul>
              <Link href="/register?plano=tendi_pro" className="mt-7 inline-flex items-center gap-2 text-sm font-bold text-[#004751]">Conhecer o plano Pro<ArrowRight size={16} /></Link>
            </Reveal>
            <Reveal delayMs={150} className="min-w-0 rounded-xl bg-[#F7F8FC] p-3 sm:p-7"><BoletoAutomationPreview /></Reveal>
          </div>
        </div>
      </section>

      <section id="instagram" aria-labelledby="instagram-title" className="scroll-mt-24 border-t border-[#E8E5F0] bg-[#F8F6FC] px-5 py-16 sm:px-8 md:py-24">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <Reveal>
            <p className="flex items-center gap-2 text-sm font-bold text-[#A50076]"><Instagram size={19} aria-hidden="true" /> Automação do Instagram · A partir do Pro</p>
            <h2 id="instagram-title" className="mt-4 max-w-lg text-3xl font-extrabold leading-tight tracking-tight text-[#25275B] sm:text-4xl">Do comentário ao Direct, automaticamente</h2>
            <p className="mt-4 max-w-lg text-base leading-7 text-slate-700">Escolha uma palavra-chave para o post. Quando alguém comenta essa palavra, o TendiDesk pode responder publicamente e enviar uma mensagem privada com os detalhes.</p>
            <ul className="mt-6 space-y-3 text-sm leading-6 text-slate-700">
              <li className="flex gap-3"><CheckCircle2 size={18} className="mt-1 shrink-0 text-[#004751]" aria-hidden="true" /> Envie catálogos, links e ofertas assim que alguém demonstrar interesse.</li>
              <li className="flex gap-3"><CheckCircle2 size={18} className="mt-1 shrink-0 text-[#004751]" aria-hidden="true" /> Personalize as mensagens por publicação e poupe a equipe de responder repetidamente.</li>
            </ul>
            <a href="#planos" className="mt-7 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#25275B] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#181A43] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#25275B]">
              Conhecer o plano Pro <ArrowRight size={16} aria-hidden="true" />
            </a>
          </Reveal>
          <Reveal delayMs={150} className="rounded-3xl border border-[#E8DFF0] bg-[#EEE8F6] p-4 sm:p-7">
            <p className="mb-4 text-sm font-bold text-[#25275B]">Exemplo ilustrativo em um post</p>
            <ol className="space-y-3 border-l-2 border-[#C5AECF] pl-3 sm:pl-5">
              {[
                { icon: MessageCircle, title: 'Comentário no post', message: 'QUERO', style: 'bg-[#F5E9F5] text-[#93236F]' },
                { icon: Instagram, title: 'Resposta pública', message: 'Te mandei o catálogo no Direct!', style: 'bg-[#F5E9F5] text-[#93236F]' },
                { icon: Send, title: 'Mensagem no Direct', message: 'Oi! Aqui está o catálogo que você pediu.', style: 'bg-[#E6F1EF] text-[#004751]' },
              ].map(({ icon: Icon, title, message, style }) => (
                <li key={title} className="flex min-w-0 items-start gap-3 rounded-2xl border border-white bg-white p-4 shadow-sm">
                  <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${style}`}><Icon size={18} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#25275B]">{title}</p>
                    <p className="mt-1 break-words text-sm leading-5 text-slate-700">{message}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      {/* Prova social: só aparece quando houver depoimentos reais em content/marketing/testimonials.ts. */}
      {testimonials.length > 0 && <section id="clientes" aria-labelledby="clientes-title" className="scroll-mt-24 bg-white py-16 md:py-24">
        <div className="mx-auto max-w-[1200px] px-5 md:px-6">
          <p className="text-sm font-semibold text-[#8B1A73]">Quem já usa</p>
          <h2 id="clientes-title" className="mt-4 text-3xl font-bold leading-tight text-[#25275B] md:text-4xl">Negócios reais atendendo com o TendiDesk</h2>
          <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {testimonials.map(item => <figure key={item.name + item.business} className="flex flex-col rounded-2xl border border-[#E8E5F0] bg-[#FCFBFE] p-6">
              {item.result && <p className="text-sm font-bold text-[#004751]">{item.result}</p>}
              <blockquote className="mt-3 flex-1 text-base leading-7 text-slate-700">“{item.quote}”</blockquote>
              <figcaption className="mt-5 text-sm"><span className="font-bold text-[#25275B]">{item.name}</span><span className="block text-slate-500">{item.business}{item.city ? ` · ${item.city}` : ''}</span></figcaption>
            </figure>)}
          </div>
        </div>
      </section>}

      <PlanCalculator />

      <section id="planos" className="scroll-mt-24 bg-[#F8F7F1] py-16 md:py-24">
        <div className="mx-auto max-w-[1200px] px-5 md:px-6">
          <Reveal className="mx-auto max-w-2xl text-center"><h2 className="text-4xl font-bold tracking-tight text-[#25275B] md:text-5xl">Planos TendiDesk</h2><p className="mt-4 text-base leading-7 text-slate-600">Comece com {trialLabel} de teste grátis, sem cartão. Depois, escolha o plano mensal ou anual que acompanha o tamanho da sua equipe.</p></Reveal>
          <Reveal><Pricing plans={plans} trialLabel={trialLabel} businessAiReplies={businessAiReplies} /></Reveal>
        </div>
      </section>

      <section id="faq" className="scroll-mt-24 bg-white py-20 md:py-24">
        <div className="mx-auto max-w-[850px] px-5 md:px-6"><h2 className="text-4xl font-bold tracking-tight text-[#25275B]">Dúvidas frequentes</h2><div className="mt-8 divide-y divide-slate-200">{faqs.map((faq) => <details key={faq.question} className="group py-5"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-[#25275B]">{faq.question}<ChevronDown aria-hidden="true" size={18} className="shrink-0 text-[#25275B] group-open:rotate-180" /></summary><p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{faq.answer}</p></details>)}</div></div>
      </section>

      <section className="bg-[#25275B] py-16 text-white md:py-20">
        <Reveal className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-8 px-5 md:flex-row md:items-center md:px-6"><div><h2 className="max-w-2xl text-3xl font-bold tracking-tight md:text-4xl">Experimente com sua equipe.</h2><p className="mt-4 text-sm text-white/70">Experimente o TendiDesk por {trialLabel}, sem cadastrar cartão.</p></div><Link href="/register" className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-[#2F316B] transition hover:-translate-y-0.5 hover:bg-slate-100">Começar teste grátis<ArrowRight size={17} /></Link></Reveal>
      </section>
    </>
  );
}
