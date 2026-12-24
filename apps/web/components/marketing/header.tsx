'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, X, ArrowRight } from 'lucide-react';
import { navigation, siteContent } from '@/content/marketing/site';
import { createClient } from '@/lib/supabase/client';

type SignedInAccess = { href: '/admin' | '/inbox'; initials: string };

/** Iniciais do nome (primeiro e último); sem nome, a primeira letra do e-mail. */
function initialsOf(name: unknown, email?: string) {
  const parts = typeof name === 'string' ? name.trim().split(/\s+/).filter(Boolean) : [];
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : [parts[0] ?? email ?? 'T'];
  return letters.map(part => Array.from(part)[0] ?? '').join('').toLocaleUpperCase('pt-BR');
}

function AccountAvatar({ initials }: { initials: string }) {
  return (
    <span aria-hidden="true" className="relative grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#CB0A9F] to-[#7C3FA8] text-[11px] font-bold tracking-wide text-white ring-2 ring-white/25">
      {initials}
      <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-[#25275B]" />
    </span>
  );
}

export function MarketingHeader() {
  const isHome = usePathname() === '/';
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [access, setAccess] = useState<SignedInAccess | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    const resolveAccess = async (session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']) => {
      if (!session?.user) {
        if (active) {
          setAccess(null);
          setAuthChecked(true);
        }
        return;
      }

      let href: SignedInAccess['href'] = '/inbox';
      try {
        const { data: admin } = await supabase
          .from('platform_admins')
          .select('user_id')
          .eq('user_id', session.user.id)
          .maybeSingle();
        if (admin) href = '/admin';
      } catch {
        // Se a consulta de perfil não estiver disponível, mantém o destino padrão do usuário.
      }

      if (active) {
        setAccess({ href, initials: initialsOf(session.user.user_metadata?.full_name, session.user.email) });
        setAuthChecked(true);
      }
    };

    supabase.auth.getSession()
      .then(({ data }) => resolveAccess(data.session))
      .catch(() => {
        if (active) setAuthChecked(true);
      });
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      // Evita executar consultas assíncronas dentro do callback interno do Supabase Auth.
      Promise.resolve().then(() => resolveAccess(session));
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (open) setOpen(false);
  }, [isHome]);

  const loginAction = access ? (
    <Link href={access.href} className="lp-pop group inline-flex h-11 items-center gap-2.5 whitespace-nowrap rounded-full bg-[#25275B] pl-1.5 pr-4 text-sm font-semibold text-white shadow-[0_6px_18px_-8px_rgba(37,39,91,.7)] transition hover:bg-[#1B1D4A] hover:shadow-[0_10px_24px_-8px_rgba(37,39,91,.8)]">
      <AccountAvatar initials={access.initials} />
      Abrir painel
      <ArrowRight size={15} aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  ) : (
    <Link href="/login" className="rounded-xl px-4 py-3 text-sm font-semibold text-[#2F316B] transition hover:bg-slate-100">
      {siteContent.loginLabel}
    </Link>
  );

  return (
    <header
      data-home={isHome}
      className={`peer inset-x-0 top-0 z-50 transition-colors ${isHome ? 'sticky h-[4.5rem] md:h-[5.5rem]' : 'fixed h-14 border-b md:h-16'} ${!isHome && (scrolled || open) ? 'border-slate-200 bg-white/95 shadow-sm backdrop-blur-xl' : 'border-transparent ' + (isHome ? 'bg-[#15142E]' : 'bg-white/85 backdrop-blur-sm')}`}
    >
      <div className={`mx-auto flex h-full items-center justify-between gap-3 ${isHome ? `lp-drop absolute inset-x-3 top-2 h-[calc(100%_-_1rem)] max-w-[1360px] rounded-2xl border border-white/70 bg-white px-4 shadow-[0_7px_24px_rgba(13,12,33,.15)] sm:inset-x-6 lg:px-7 motion-safe:transition-[transform,box-shadow] motion-safe:duration-300 ${scrolled ? 'motion-safe:-translate-y-0.5 shadow-lg' : ''}` : 'max-w-[1200px] px-5 md:px-6'}`}>
        <Link href="/" aria-label="TendiDesk, início" className="inline-flex shrink-0 items-center">
          <img src="/brand/tendidesk-logo.png" alt="TendiDesk" width="1291" height="640" className={`block w-auto object-contain ${isHome ? 'h-[3.25rem] md:h-[3.75rem]' : 'h-11 md:h-12'}`} />
        </Link>

        <nav aria-label="Navegação principal" className={`hidden items-center md:flex ${isHome ? 'gap-1 rounded-lg bg-[#F3F2F7] p-1' : 'gap-4 lg:gap-8'}`}>
          {navigation.map(item => (
            <a key={item.href} href={item.href} className={`whitespace-nowrap text-sm font-medium text-slate-600 hover:text-[#004751] ${isHome ? 'rounded-md px-2 py-2.5 transition-colors hover:bg-white focus-visible:bg-white lg:px-4' : ''}`}>
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {authChecked ? loginAction : <span aria-hidden="true" className="h-11 w-36 animate-pulse rounded-full bg-slate-100" />}
          {!access && <Link href="/register" className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#004751] px-5 text-sm font-semibold text-white transition hover:bg-[#003943]">{siteContent.primaryCta}<ArrowRight size={15} /></Link>}
        </div>

        <button type="button" className="inline-flex size-11 items-center justify-center rounded-xl text-[#2F316B] hover:bg-slate-100 md:hidden" aria-label={open ? 'Fechar menu' : 'Abrir menu'} aria-expanded={open} aria-controls="mobile-navigation" onClick={() => setOpen(value => !value)}>
          {open ? <X /> : <Menu />}
        </button>
      </div>

      {open && (
        <div id="mobile-navigation" className="absolute inset-x-3 top-full rounded-2xl border border-slate-200 bg-white p-5 shadow-xl md:hidden motion-safe:animate-fade-up">
          <nav aria-label="Navegação móvel" className="mx-auto flex max-w-[1200px] flex-col gap-1">
            {navigation.map(item => (
              <a key={item.href} href={item.href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">{item.label}</a>
            ))}
            {authChecked ? (
              access ? (
                <Link href={access.href} onClick={() => setOpen(false)} className="mt-2 flex items-center gap-3 rounded-xl bg-[#25275B] px-3 py-2.5 text-sm font-semibold text-white">
                  <AccountAvatar initials={access.initials} /> Abrir painel <ArrowRight size={16} aria-hidden="true" className="ml-auto" />
                </Link>
              ) : (
                <Link href="/login" onClick={() => setOpen(false)} className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700">Entrar</Link>
              )
            ) : <span className="mx-3 my-3 h-5 w-28 animate-pulse rounded bg-slate-100" />}
            {!access && <Link href="/register" onClick={() => setOpen(false)} className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-[#004751] px-4 py-3 text-sm font-semibold text-white">Começar grátis <ArrowRight size={16} /></Link>}
          </nav>
        </div>
      )}
    </header>
  );
}
