import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isPublicMarketingPath } from './lib/marketing-routes';
import { ACCESS_COLUMNS, isTrialExemptPath, shouldBlockAccess } from './lib/trial';

export async function middleware(request: NextRequest) {
  // MCP remoto: autenticação Bearer obrigatória e validada dentro da rota /api/mcp.
  // Não depende de cookie de sessão do navegador.
  if (request.nextUrl.pathname === '/api/mcp') return NextResponse.next({ request });
  // Pré-carga de telas pelo menu (next/link): o navegador busca a tela antes do clique. Ela não traz
  // dados (as telas do painel buscam tudo no navegador, com o login da pessoa e as regras do banco),
  // então não precisa consultar login nem empresa aqui: evita várias chamadas ao banco por clique.
  if (request.headers.get('next-router-prefetch') === '1') return NextResponse.next({ request });
  // Webhooks de provedores (ex.: D-API) não têm sessão de usuário. A autenticação é o segredo
  // no caminho da URL, validado dentro da própria rota. Sem esta exceção eles caem em /login (307).
  if (request.nextUrl.pathname.startsWith('/api/webhooks/')) return NextResponse.next({ request });
  // Agendador (lembretes da agenda): também sem sessão; a rota valida o segredo do cabeçalho Authorization.
  if (request.nextUrl.pathname.startsWith('/api/cron/')) return NextResponse.next({ request });
  // Webchat: o visitante do site do cliente nunca faz login no Tendi. O script público e as
  // rotas que ele chama (token próprio, validado dentro de cada rota) precisam ficar fora do login.
  // App instalável (PWA): manifesto, service worker e tela sem conexão precisam abrir sem login.
  if (['/manifest.webmanifest', '/sw.js', '/offline.html'].includes(request.nextUrl.pathname)) return NextResponse.next({ request });
  if (request.nextUrl.pathname === '/webchat.js' || request.nextUrl.pathname.startsWith('/api/webchat/')) {
    return NextResponse.next({ request });
  }
  // Agendamento público: o cliente final marca o próprio horário sem fazer login no Tendi. A tela e
  // as rotas que ela chama (sem sessão; cada rota valida o slug e o recurso ligado) ficam fora do login.
  if (request.nextUrl.pathname.startsWith('/agendar/') || request.nextUrl.pathname.startsWith('/api/agenda-public/')) {
    return NextResponse.next({ request });
  }
  // Link de confirmação que caiu na página inicial (ex.: redirect fora da lista permitida
  // do Supabase): encaminha o código para o callback, que conclui o login e o cadastro.
  if (request.nextUrl.pathname === '/' && request.nextUrl.searchParams.has('code')) {
    const callback = request.nextUrl.clone();
    callback.pathname = '/auth/callback';
    return NextResponse.redirect(callback);
  }
  if (isPublicMarketingPath(request.nextUrl.pathname)) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet: Array<{ name: string; value: string; options: Parameters<typeof response.cookies.set>[2] }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const isLogin = request.nextUrl.pathname.startsWith('/login');
  const isRegister = request.nextUrl.pathname === '/register' || request.nextUrl.pathname === '/register/confirmar';
  // Recuperação de senha: aberta para quem não está logado.
  const isRecovery = request.nextUrl.pathname === '/esqueci-senha';
  const isAuthRoute = request.nextUrl.pathname.startsWith('/auth');
  if (!data.user && !isLogin && !isRegister && !isAuthRoute && !isRecovery) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = '/login';
    // Link do convite de acesso externo: depois do login volta para o mesmo convite (com o token).
    if (request.nextUrl.pathname === '/convites-externos') redirect.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
    return NextResponse.redirect(redirect);
  }
  if (data.user && (isLogin || isRegister)) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = '/inbox';
    return NextResponse.redirect(redirect);
  }

  // Teste vencido ou empresa suspensa: o usuário só alcança a tela de assinatura, o logout e o console admin.
  const pathname = request.nextUrl.pathname;
  if (data.user && !isTrialExemptPath(pathname)) {
    const { data: organizations, error } = await supabase
      .from('organizations')
      .select(ACCESS_COLUMNS);
    if (!error && shouldBlockAccess(organizations ?? [])) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'O acesso ao Tendi está pausado. Assine um plano em /assinatura para continuar.' },
          { status: 402 },
        );
      }
      const redirect = request.nextUrl.clone();
      redirect.pathname = '/assinatura';
      redirect.search = '';
      return NextResponse.redirect(redirect);
    }
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
