import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dapiRequest } from '@/lib/dapi';
import { avatarIsFresh, pickAvatarUrl } from '@/lib/contact-avatar';
import { isOfficial } from '@/lib/whatsapp-session';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE = 'private, max-age=3600';

const none = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': CACHE } });
const photo = (url: string) => NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': CACHE } });

/**
 * GET /api/contacts/<id>/avatar
 * Redireciona para a foto de perfil do WhatsApp do contato, ou 404 quando não há foto pública
 * (a tela mostra as iniciais). A foto é buscada na D-API uma vez e reaproveitada por alguns dias.
 */
export async function GET(_request: Request, { params }: { params: { contactId: string } }) {
  if (!UUID_RE.test(params.contactId)) return none();
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return new NextResponse(null, { status: 401 });

  // As regras de acesso do usuário garantem que o contato é de uma empresa dele.
  const { data: contact } = await supabase.from('contacts')
    .select('id,organization_id,phone_e164,avatar_url,avatar_checked_at')
    .eq('id', params.contactId)
    .maybeSingle();
  if (!contact) return none();
  if (avatarIsFresh(contact.avatar_checked_at)) return contact.avatar_url ? photo(contact.avatar_url) : none();

  const admin = createAdminClient();
  const phone = String(contact.phone_e164 ?? '').replace(/\D/g, '');
  if (!admin || !/^\d{8,15}$/.test(phone)) return contact.avatar_url ? photo(contact.avatar_url) : none();

  const { data: connection } = await admin.from('channel_connections')
    .select('provider_account_id,status,settings')
    .eq('organization_id', contact.organization_id)
    .eq('channel', 'whatsapp')
    .maybeSingle();
  if (!connection?.provider_account_id || connection.status !== 'connected') return contact.avatar_url ? photo(contact.avatar_url) : none();

  // O WhatsApp oficial (Cloud API da Meta) não manda os eventos de sincronização de contatos que a
  // D-API usa pra montar esse perfil — só o WhatsApp Web (QR Code) tem isso. Nem tenta consultar:
  // dá "not_found" pra qualquer número nessas conexões, então só marca como sem foto.
  if (isOfficial(connection.settings)) {
    await admin.from('contacts').update({ avatar_url: null, avatar_checked_at: new Date().toISOString() }).eq('id', contact.id);
    return none();
  }

  let url: string | null = null;
  try {
    // GET /contacts/{phone}/avatar existe, mas a D-API não documenta o formato da resposta dele.
    // GET /contacts/{phone} é documentado e sempre traz a foto em data.avatar; business=false pula
    // a consulta do perfil comercial (até 10s a mais) que não usamos aqui, pra caber no timeout.
    const response = await dapiRequest<unknown>(
      `/contacts/${phone}?sessionId=${encodeURIComponent(connection.provider_account_id)}&business=false`,
      { method: 'GET', signal: AbortSignal.timeout(8_000) },
    );
    url = pickAvatarUrl(response);
    if (!url) console.info('[Avatar] resposta da D-API sem foto', { contactId: contact.id, response: JSON.stringify(response).slice(0, 300) });
  } catch (error) {
    // Falha ao consultar (sessão caiu, timeout, etc.): marca a consulta para não repetir a cada abertura.
    console.info('[Avatar] falha ao consultar', { contactId: contact.id, message: error instanceof Error ? error.message.slice(0, 120) : String(error) });
  }
  await admin.from('contacts').update({ avatar_url: url, avatar_checked_at: new Date().toISOString() }).eq('id', contact.id);
  return url ? photo(url) : none();
}
