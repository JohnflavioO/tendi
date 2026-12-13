import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { newSigningSecret } from '@/lib/webchat-signed';
import { SIGNED_IDENTITY_NOT_ENABLED, signedIdentityEnabled } from '@/lib/signed-identity-access';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Durante a rotação o segredo anterior ainda vale este tempo, para dar tempo de trocar na Vercel. */
const ROTATION_GRACE_MS = 60 * 60 * 1000;

/**
 * GET  ?organizationId=…  → { configured, rotatedAt } (nunca devolve o segredo)
 * POST { organizationId } → gera (ou rotaciona) e devolve o segredo UMA vez. Só dono/admin.
 */
async function authorize(organizationId: string) {
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return { error: NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 }) };
  if (!UUID_RE.test(organizationId)) return { error: NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 }) };
  const { data: membership } = await supabase.from('organization_memberships')
    .select('role').eq('organization_id', organizationId).eq('user_id', auth.user.id).eq('status', 'active').maybeSingle();
  if (!membership || !['owner', 'admin'].includes(membership.role)) {
    return { error: NextResponse.json({ error: 'Só o responsável pelo workspace pode gerenciar o segredo.' }, { status: 403 }) };
  }
  const admin = createAdminClient();
  if (!admin) return { error: NextResponse.json({ error: 'Serviço indisponível.' }, { status: 503 }) };
  if (!(await signedIdentityEnabled(admin, organizationId))) {
    return { error: NextResponse.json({ error: SIGNED_IDENTITY_NOT_ENABLED }, { status: 403 }) };
  }
  const { data: widget } = await admin.from('webchat_widgets').select('id').eq('organization_id', organizationId).maybeSingle();
  if (!widget) return { error: NextResponse.json({ error: 'Crie o widget antes.' }, { status: 404 }) };
  return { admin, userId: auth.user.id as string, widgetId: (widget as { id: string }).id };
}

const noStore = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get('organizationId') ?? '';
  const ctx = await authorize(organizationId);
  if ('error' in ctx) return ctx.error;
  const { data } = await ctx.admin.from('webchat_signing_secrets').select('rotated_at,previous_valid_until').eq('widget_id', ctx.widgetId).maybeSingle();
  const row = data as { rotated_at: string; previous_valid_until: string | null } | null;
  return NextResponse.json({ configured: Boolean(row), rotatedAt: row?.rotated_at ?? null, previousValidUntil: row?.previous_valid_until ?? null }, { headers: noStore });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const organizationId = typeof body?.organizationId === 'string' ? body.organizationId : '';
  const ctx = await authorize(organizationId);
  if ('error' in ctx) return ctx.error;
  const secret = newSigningSecret();
  const now = new Date();
  const { data: current } = await ctx.admin.from('webchat_signing_secrets').select('secret').eq('widget_id', ctx.widgetId).maybeSingle();
  const previous = (current as { secret: string } | null)?.secret ?? null;
  const { error } = await ctx.admin.from('webchat_signing_secrets').upsert({
    widget_id: ctx.widgetId, secret,
    previous_secret: previous, previous_valid_until: previous ? new Date(now.getTime() + ROTATION_GRACE_MS).toISOString() : null,
    created_by: ctx.userId, rotated_at: now.toISOString(),
  });
  if (error) {
    console.error('[Webchat] falha ao gravar segredo de assinatura', { organizationId, message: error.message });
    return NextResponse.json({ error: 'Não foi possível gerar o segredo.' }, { status: 500 });
  }
  console.info('[Webchat] segredo de assinatura gerado', { organizationId, rotated: Boolean(previous), by: ctx.userId });
  return NextResponse.json({ secret, rotated: Boolean(previous) }, { headers: noStore });
}
