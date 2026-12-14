import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/team-route';
import { sendGrantInvite } from '@/lib/external-access-email';

export const dynamic = 'force-dynamic';

/** POST /api/external-access/<id>/resend -> reenvia o e-mail de um convite pendente (dono ou admin). */
export async function POST(request: Request, { params }: { params: { grantId: string } }) {
  const { grantId } = params;
  if (!isUuid(grantId)) return NextResponse.json({ error: 'Convite inválido.' }, { status: 400 });
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  // O banco confere se é dono/admin e se o convite está pendente, troca o token (o link anterior deixa de
  // valer) e registra o reenvio na auditoria.
  const { data: token, error } = await supabase.rpc('resend_external_access', { p_grant_id: grantId });
  if (error) return NextResponse.json({ error: error.message }, { status: error.code === '42501' ? 403 : 400 });
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || new URL(request.url).origin;
  const sent = await sendGrantInvite(supabase, origin, grantId, String(token));
  if (!sent.ok) return NextResponse.json({ error: sent.message }, { status: 502 });
  return NextResponse.json({ ok: true });
}
