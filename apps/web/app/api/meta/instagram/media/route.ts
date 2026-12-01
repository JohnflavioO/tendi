import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { friendlyMetaSendError, listInstagramMedia } from '@/lib/meta-client';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/meta/instagram/media   { organizationId }
 * Publicações recentes da conta do Instagram conectada, pra escolher em qual uma automação de
 * comentário vale (em vez de valer pra qualquer publicação). O token nunca sai daqui.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const organizationId = typeof body?.organizationId === 'string' ? body.organizationId : '';
  if (!UUID_RE.test(organizationId)) return NextResponse.json({ error: 'Empresa inválida.' }, { status: 400 });
  const { data: membership } = await (supabase as any).from('organization_memberships').select('role').eq('organization_id', organizationId).eq('user_id', auth.user.id).eq('status', 'active').maybeSingle();
  if (!membership || !['owner', 'admin'].includes(membership.role)) return NextResponse.json({ error: 'Somente o dono ou um administrador pode listar as publicações.' }, { status: 403 });

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: 'Servidor sem credenciais do banco.' }, { status: 503 });

  const { data: connection } = await admin.from('channel_connections').select('id,provider_account_id,status')
    .eq('organization_id', organizationId).eq('channel', 'instagram').order('created_at', { ascending: false }).limit(1).maybeSingle();
  const conn = connection as { id: string; provider_account_id: string | null; status: string } | null;
  if (!conn || conn.status !== 'connected' || !conn.provider_account_id) return NextResponse.json({ error: 'O Instagram não está conectado.' }, { status: 404 });

  const { data: token } = await admin.rpc('get_channel_secret', { p_connection_id: conn.id });
  if (typeof token !== 'string' || !token) return NextResponse.json({ error: 'O acesso a esta conexão expirou. Reconecte em Conexões.' }, { status: 409 });

  try {
    const media = await listInstagramMedia(token, conn.provider_account_id);
    return NextResponse.json({ media });
  } catch (error) {
    return NextResponse.json({ error: friendlyMetaSendError(error) }, { status: 502 });
  }
}
