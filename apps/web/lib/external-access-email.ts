import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { durationLabel, externalRoleLabel } from '@/lib/external-access';

/**
 * E-mail do convite de acesso externo (somente no servidor). Usa os e-mails do Supabase Auth:
 * - e-mail sem conta: "Invite user" cria a conta grátis (sem empresa, sem teste, sem plano), confirma o e-mail
 *   no clique e leva a /definir-senha e depois a /convites-externos;
 * - conta que já existe: link de acesso por e-mail, que leva direto a /convites-externos?token=...
 * O aceite acontece sempre na tela /convites-externos, com o login da própria pessoa e o token do link.
 */
export const EXTERNAL_INVITES_PATH = '/convites-externos';

export type ExternalInviteEmail = { token: string; email: string; organizationName: string; inviterName: string; roleLabel: string; durationLabel: string };

const alreadyRegistered = (error: { message?: string; code?: string; status?: number } | null) =>
  Boolean(error) && (error!.code === 'email_exists' || error!.status === 422 || /already (been )?registered|already exists/i.test(error!.message ?? ''));

export async function sendExternalInvite(admin: SupabaseClient<any, any, any>, origin: string, input: ExternalInviteEmail): Promise<'invited' | 'link'> {
  // O token vai no link (uso único; reenviar gera outro). Conta nova passa por /definir-senha, que segue
  // para este mesmo endereço (o callback repassa o next).
  const invitePath = `${EXTERNAL_INVITES_PATH}?token=${encodeURIComponent(input.token)}`;
  const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(invitePath)}`;
  const { error } = await admin.auth.admin.inviteUserByEmail(input.email, {
    data: {
      needs_password: true,
      external_invite: true,
      organization_name: input.organizationName,
      inviter_name: input.inviterName,
      role_label: `${input.roleLabel} (acesso externo por ${input.durationLabel})`,
    },
    redirectTo,
  });
  if (!error) return 'invited';
  if (!alreadyRegistered(error)) throw error;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Supabase não configurado no servidor.');
  // Conta que já existe: o modelo "Magic Link" do Supabase só enxerga os dados da conta (.Data). Grava ali os
  // dados do convite para o e-mail dizer quem convida, o papel e a validade; a tela do convite limpa depois.
  const { data: generated } = await admin.auth.admin.generateLink({ type: 'magiclink', email: input.email });
  const existing = generated?.user;
  if (existing) {
    await admin.auth.admin.updateUserById(existing.id, { user_metadata: { ...(existing.user_metadata ?? {}),
      external_invite_org: input.organizationName, external_invite_by: input.inviterName,
      external_invite_role: input.roleLabel, external_invite_duration: input.durationLabel } });
  }
  const anon = createSupabaseClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error: linkError } = await anon.auth.signInWithOtp({ email: input.email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
  if (linkError) throw linkError;
  return 'link';
}

/** Envia (ou reenvia) o e-mail do convite. Falha no e-mail não desfaz a concessão: o convite também aparece no app. */
export async function sendGrantInvite(supabase: any, origin: string, grantId: string, token: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const admin = createAdminClient();
  if (!admin) return { ok: false, message: 'Convite criado, mas o servidor está sem credenciais para enviar o e-mail.' };
  const { data: grant } = await supabase.from('external_access_grants')
    .select('grantee_email,role,duration_hours,organization_id,granted_by').eq('id', grantId).maybeSingle();
  if (!grant) return { ok: false, message: 'Convite criado, mas não foi possível ler os dados para o e-mail.' };
  const [{ data: org }, { data: inviter }] = await Promise.all([
    admin.from('organizations').select('name').eq('id', grant.organization_id).maybeSingle(),
    admin.from('profiles').select('full_name,email').eq('id', grant.granted_by).maybeSingle(),
  ]);
  try {
    await sendExternalInvite(admin, origin, {
      token,
      email: grant.grantee_email,
      organizationName: String(org?.name ?? 'Uma empresa'),
      inviterName: String(inviter?.full_name || inviter?.email?.split('@')[0] || 'A equipe').trim(),
      roleLabel: externalRoleLabel(grant.role),
      durationLabel: durationLabel(grant.duration_hours),
    });
    return { ok: true };
  } catch (err) {
    console.error('[Acesso externo] e-mail não enviado', err instanceof Error ? err.message : err);
    const reason = err instanceof Error ? err.message : String(err ?? '');
    const hint = /rate limit|seconds|security purposes/i.test(reason) ? 'O provedor de e-mail limitou envios seguidos para este endereço; espere alguns minutos e use Reenviar.' : `Motivo: ${reason || 'desconhecido'}.`;
    return { ok: false, message: `Convite criado, mas o e-mail não foi enviado. ${hint} A pessoa também vê o convite no aviso do painel ao entrar.` };
  }
}
