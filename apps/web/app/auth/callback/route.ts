import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { provisionPendingWorkspace } from '@/lib/ensure-workspace';
import { createAdminClient } from '@/lib/supabase/admin';
import { activateInvitations } from '@/lib/team-server';
import { isRecoveryLogin, RESET_PASSWORD_PATH, safeNext } from '@/lib/auth-redirect';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');

  if (code) {
    const supabase = await createClient();
    const { data: exchanged, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;

      if (user) {
        // Link de "Esqueci minha senha": sempre para a tela de nova senha, mesmo sem o "next".
        if (isRecoveryLogin({ accessToken: exchanged?.session?.access_token, recoverySentAt: (user as any).recovery_sent_at })) {
          return NextResponse.redirect(new URL(RESET_PASSWORD_PATH, origin));
        }
        // Convite para a equipe: o primeiro acesso ativa o vínculo e leva a pessoa a criar a senha.
        const serviceClient = createAdminClient();
        if (serviceClient) {
          await activateInvitations(serviceClient, user.id).catch(err => console.error('[Equipe] convites não ativados', err instanceof Error ? err.message : err));
        }
        // Destino pedido pelo próprio app (ex.: redefinição de senha, aceite de acesso externo); só caminhos internos.
        const next = safeNext(searchParams.get('next'));
        // Conta nova sem senha: cria a senha primeiro e depois segue para o destino pedido.
        if (user.user_metadata?.needs_password) return NextResponse.redirect(new URL(next ? `/definir-senha?next=${encodeURIComponent(next)}` : '/definir-senha', origin));
        if (next) return NextResponse.redirect(new URL(next, origin));

        const { data: admin } = await supabase
          .from('platform_admins')
          .select('user_id')
          .eq('user_id', user.id)
          .maybeSingle();

        if (admin) return NextResponse.redirect(new URL('/admin', origin));

        // Só cria o workspace para quem ainda não tem empresa; links de acesso
        // usados por contas já provisionadas seguem direto para a Inbox.
        const { data: organizations } = await supabase.from('organizations').select('id').limit(1);
        if (organizations && organizations.length === 0) {
          try {
            const created = await provisionPendingWorkspace(supabase as any, user);
            if (created) return NextResponse.redirect(new URL('/inbox?welcome=1', origin));
          } catch (provisionError) {
            console.error('Falha ao provisionar workspace após confirmação:', provisionError instanceof Error ? provisionError.message : provisionError);
            return NextResponse.redirect(new URL('/inbox?setup=failed', origin));
          }
        }

        return NextResponse.redirect(new URL('/inbox', origin));
      }
    }
  }

  // Código inválido, expirado ou aberto em outro navegador: avisa na tela de login.
  return NextResponse.redirect(new URL(code ? '/login?erro=link' : '/auth/complete', origin));
}
