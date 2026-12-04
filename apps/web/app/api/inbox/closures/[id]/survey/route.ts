import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dapiRequest } from '@/lib/dapi';
import { createMetaSender } from '@/lib/meta-send';
import { sendClosureSurvey } from '@/lib/closure-survey-server';

export const dynamic = 'force-dynamic';

/**
 * POST /api/inbox/closures/<id>/survey
 * Depois que a equipe encerra o atendimento pela janela, pergunta ao cliente a nota de 1 a 5 pelo
 * mesmo canal. O acesso ao encerramento segue as regras do banco para o usuário logado; o envio usa
 * a chave de serviço (D-API e token da página da Meta ficam só no servidor).
 */
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ success: false, error: 'Faça login para continuar.' }, { status: 401 });

  const { data: closure } = await supabase.from('conversation_closures').select('id,closed_by_type').eq('id', params.id).maybeSingle();
  if (!closure) return NextResponse.json({ success: false, error: 'Encerramento não encontrado.' }, { status: 404 });

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ success: false, error: 'Servidor sem credenciais para enviar a pesquisa.' }, { status: 503 });

  const result = await sendClosureSurvey(admin as any, params.id, {
    send: (path, body) => dapiRequest<unknown>(path, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }),
    sendMeta: createMetaSender(admin as any),
  });
  if (!result.ok) console.info('[Pesquisa] não enviada', { closureId: params.id, reason: result.reason });
  return NextResponse.json({ success: result.ok, reason: result.reason ?? null });
}
