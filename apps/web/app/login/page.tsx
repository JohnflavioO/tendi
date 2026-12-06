'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useTrialDays } from '@/lib/use-trial-days';
import { provisionPendingWorkspace } from '@/lib/ensure-workspace';
import { trialDaysLabel } from '@/lib/trial';

const OFFICIAL_SITE = 'https://tendidesk.com.br';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const trialLabel = trialDaysLabel(useTrialDays());

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('erro') === 'link') {
      setError('O link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".');
    }
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (loginError) throw loginError;
      const { data: admin } = await supabase.from('platform_admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
      if (!admin) {
        try {
          const { data: organizations } = await supabase.from('organizations').select('id').limit(1);
          if (organizations && organizations.length === 0) await provisionPendingWorkspace(supabase as any, data.user);
        } catch (provisionError) {
          console.error('Falha ao criar o workspace no login:', provisionError);
        }
      }
      router.replace(admin ? '/admin' : '/inbox');
      router.refresh();
    } catch (err) {
      setError(loginErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative grid min-h-screen overflow-hidden bg-[#F5F6FA] lg:grid-cols-[1.02fr_.98fr]">
      <section className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-[#292B63] px-12 py-10 text-white lg:flex xl:px-16 xl:py-12">
        <div aria-hidden="true" className="pointer-events-none absolute -right-36 -top-40 size-[34rem] rounded-full border border-white/[0.08]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-64 -left-44 size-[42rem] rounded-full border border-white/[0.08]" />
        <div aria-hidden="true" className="pointer-events-none absolute bottom-24 left-0 h-px w-2/3 bg-gradient-to-r from-[#CB0A9F]/60 to-transparent" />
        <Link href={OFFICIAL_SITE} aria-label="Ir para o site oficial TendiDesk" className="relative z-10 inline-flex w-fit rounded-lg outline-offset-8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F0BCD9]">
          <img src="/brand/tendidesk-logo-branca.png" alt="TendiDesk" width="1291" height="640" className="h-14 w-auto object-contain" />
        </Link>

        <div className="relative z-10 max-w-xl py-14">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-[11px] font-bold uppercase tracking-[.2em] text-[#F0BCD9]">
            <span className="size-1.5 rounded-full bg-[#CB0A9F]" /> Atendimento que aproxima
          </span>
          <h1 className="mt-7 max-w-[12ch] text-5xl font-semibold leading-[1.12] tracking-[-.045em] xl:text-6xl">
            Boas conversas criam <span className="text-[#F0BCD9]">grandes negócios.</span>
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-8 text-white/70">
            Organize conversas, acompanhe oportunidades e mantenha sua equipe conectada em um só lugar.
          </p>
          <div className="mt-10 h-1 w-24 rounded-full bg-[#CB0A9F]" />
        </div>
        <p className="relative z-10 text-xs tracking-wide text-white/45">TendiDesk · Atendimento e CRM conversacional</p>
      </section>

      <section className="relative flex min-h-screen items-center justify-center px-5 py-10 sm:px-8 lg:px-12">
        <div aria-hidden="true" className="pointer-events-none absolute right-[-8rem] top-[-9rem] size-80 rounded-full bg-[#2F316B]/[0.04] blur-3xl" />
        <div className="relative w-full max-w-[440px]">
          <Link href={OFFICIAL_SITE} aria-label="Ir para o site oficial TendiDesk" className="mb-9 inline-flex rounded-lg outline-offset-8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#004751] lg:hidden">
            <img src="/brand/tendidesk-logo.png" alt="TendiDesk" width="1291" height="640" className="h-11 w-auto object-contain" />
          </Link>

          <div className="rounded-[1.75rem] border border-slate-200/80 bg-white p-7 shadow-[0_24px_80px_rgba(30,35,80,.09)] sm:p-10">
            <div className="mb-8">
              <p className="text-[11px] font-bold uppercase tracking-[.19em] text-[#007078]">Bem-vindo ao TendiDesk</p>
              <h2 className="mt-3 text-[2rem] font-semibold tracking-[-.04em] text-[#20223F]">Acesse sua conta</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">Entre para continuar seus atendimentos ou administrar a plataforma.</p>
            </div>

            <form onSubmit={submit}>
              <label htmlFor="login-email" className="block text-sm font-semibold text-slate-700">E-mail</label>
              <input
                id="login-email"
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#007078] focus:bg-white focus:ring-4 focus:ring-[#007078]/10"
                placeholder="voce@empresa.com"
              />

              <div className="mb-2 mt-5 flex items-center justify-between gap-3">
                <label htmlFor="login-password" className="text-sm font-semibold text-slate-700">Senha</label>
                <Link href="/esqueci-senha" className="text-xs font-semibold text-[#00616A] transition hover:text-[#CB0A9F] hover:underline">Esqueci minha senha</Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  className="h-12 w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 pr-12 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-[#007078] focus:bg-white focus:ring-4 focus:ring-[#007078]/10"
                  placeholder="Digite sua senha"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(value => !value)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 inline-flex w-12 items-center justify-center rounded-r-xl text-slate-400 transition hover:text-[#00616A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#007078]"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              {error && <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm leading-5 text-red-700">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="mt-7 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#004751] px-4 text-sm font-semibold text-white shadow-[0_8px_18px_rgba(0,71,81,.16)] transition hover:-translate-y-0.5 hover:bg-[#003943] hover:shadow-[0_12px_24px_rgba(0,71,81,.2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#004751] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? <><Loader2 className="animate-spin" size={18} /> Entrando...</> : <>Entrar <ArrowRight size={17} /></>}
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-[#E8EAF3] bg-[#F7F8FC] px-4 py-5 text-center">
              <p className="text-sm font-semibold text-[#25275B]">Ainda não tem uma conta?</p>
              <Link href="/register" className="mt-2 inline-flex items-center gap-2 text-sm font-bold text-[#00616A] transition hover:text-[#CB0A9F]">
                Comece seu teste gratuito de {trialLabel} <ArrowRight size={15} />
              </Link>
              <p className="mt-1.5 text-xs text-slate-400">Sem cartão de crédito e sem cobrança no cadastro.</p>
            </div>

            <div className="mt-7 flex items-center justify-center gap-2 text-xs text-slate-400">
              <ShieldCheck size={15} className="text-[#007078]" /> Autenticação protegida pelo Supabase Auth
            </div>
          </div>
          <p className="mt-6 text-center text-xs text-slate-400">Ao continuar, você acessa seu ambiente seguro do TendiDesk.</p>
        </div>
      </section>
    </main>
  );
}

function loginErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/invalid login credentials/i.test(message)) return 'E-mail ou senha incorretos. Se não lembra a senha, use "Esqueci minha senha".';
  if (/email not confirmed/i.test(message)) return 'Confirme o seu e-mail pelo link que enviamos antes de entrar.';
  if (/rate limit|too many/i.test(message)) return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.';
  return 'Não foi possível entrar. Confira seus dados e tente de novo.';
}
