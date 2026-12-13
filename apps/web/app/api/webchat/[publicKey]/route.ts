import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { WEBCHAT_CORS_HEADERS, isValidWebchatPublicKey } from '@/lib/webchat';
import { loadSigningSecrets, startSignedWebchatSession, startWebchatSession, type WebchatWidget } from '@/lib/webchat-server';
import { originAllowed, verifySignedIdentity } from '@/lib/webchat-signed';
import { checkVisitorIdentity, normalizeWebchatSettings, type VisitorIdentity } from '@/lib/webchat-config';

export const dynamic = 'force-dynamic';

type Context = { params: { publicKey: string } };
type SignedWidget = WebchatWidget & { public_key: string; require_signed_identity?: boolean | null; allowed_origins?: string[] | null };

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: WEBCHAT_CORS_HEADERS });

/** O site do cliente está numa origem diferente da do TendiDesk: o navegador manda isto antes do POST. */
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: WEBCHAT_CORS_HEADERS });
}

async function loadWidget(admin: ReturnType<typeof createAdminClient>, publicKey: string): Promise<SignedWidget | null> {
  if (!admin || !isValidWebchatPublicKey(publicKey)) return null;
  const { data } = await admin.from('webchat_widgets').select('id,organization_id,is_enabled,display_name,greeting_message,color,ai_enabled,settings,avatar_url,public_key,require_signed_identity,allowed_origins').eq('public_key', publicKey).maybeSingle();
  return data as SignedWidget | null;
}

/**
 * GET /api/webchat/<publicKey>
 * Configuração pública do widget (nome, saudação, cor): o que o bolinha de chat mostra antes
 * mesmo de começar a conversa. Nada sensível aqui.
 */
export async function GET(_request: Request, { params }: Context) {
  const admin = createAdminClient();
  const widget = await loadWidget(admin, params.publicKey);
  if (!widget || !widget.is_enabled) return json({ error: 'Widget não encontrado.' }, 404);
  const settings = normalizeWebchatSettings((widget as WebchatWidget & { settings?: unknown }).settings);
  return json({
    displayName: widget.display_name, greetingMessage: widget.greeting_message, color: widget.color,
    avatarUrl: (widget as WebchatWidget & { avatar_url?: string | null }).avatar_url || null,
    // Botões do chat (só o que o visitante precisa ver).
    buttons: {
      handoff: settings.handoffButton.enabled ? settings.handoffButton.label : null,
      end: settings.endButton.enabled ? settings.endButton.label : null,
      quickReplies: settings.quickReplies,
    },
    endMessage: settings.endMessage,
    // Identidade assinada: o widget não mostra formulário; quem embute entrega a identidade.
    form: widget.require_signed_identity ? null : settings.form.enabled ? { title: settings.form.title, phone: settings.form.phone, email: settings.form.email } : null,
    signed: widget.require_signed_identity === true,
  });
}

/**
 * POST /api/webchat/<publicKey>
 * Começa uma conversa nova: cria o contato e a conversa, devolve um token para o navegador
 * guardar (localStorage) e usar nas próximas chamadas.
 */
export async function POST(request: Request, { params }: Context) {
  const admin = createAdminClient();
  if (!admin) return json({ error: 'Servidor sem credenciais do banco.' }, 503);
  const widget = await loadWidget(admin, params.publicKey);
  if (!widget || !widget.is_enabled) return json({ error: 'Widget não encontrado.' }, 404);

  const body: unknown = await request.json().catch(() => null);
  const input = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

  // Identidade assinada: obrigatória quando o widget exige; recusada fora das origens permitidas.
  if (widget.require_signed_identity || input.identity !== undefined) {
    if (!widget.require_signed_identity) return json({ error: 'Este widget não usa identidade assinada.' }, 400);
    if (!originAllowed(request.headers.get('origin'), widget.allowed_origins ?? [])) return json({ error: 'Origem não permitida.' }, 403);
    const secrets = await loadSigningSecrets(admin, widget.id);
    const checked = verifySignedIdentity(input.identity, { secrets, publicKey: widget.public_key });
    if (!checked.ok) {
      // Só o motivo; o token nunca vai para o log.
      console.warn('[Webchat] identidade assinada recusada', { publicKey: params.publicKey, reason: checked.reason });
      return json({ error: 'Identidade inválida ou vencida.' }, 401);
    }
    try {
      const started = await startSignedWebchatSession(admin, widget, checked.identity, new Date(), input.create !== false);
      if (!started.ok) return json({ error: started.error }, started.status);
      return json({ token: started.token, conversationId: started.conversationId, humanAllowed: started.humanAllowed });
    } catch (error) {
      console.error('[Webchat] falha ao iniciar sessão assinada', { publicKey: params.publicKey, message: error instanceof Error ? error.message : String(error) });
      return json({ error: 'Não foi possível iniciar a conversa.' }, 500);
    }
  }

  try {
    // Formulário de identificação (nome, WhatsApp, e-mail), conforme a configuração da empresa.
    const form = normalizeWebchatSettings((widget as WebchatWidget & { settings?: unknown }).settings).form;
    let identity: VisitorIdentity | null = null;
    if (form.enabled) {
      const checked = checkVisitorIdentity(body, form);
      if (!checked.ok) return json({ error: checked.error }, 400);
      identity = checked.identity;
    }
    const session = await startWebchatSession(admin, widget, identity);
    return json({ token: session.token, conversationId: session.conversationId });
  } catch (error) {
    console.error('[Webchat] falha ao iniciar sessão', { publicKey: params.publicKey, message: error instanceof Error ? error.message : String(error) });
    return json({ error: 'Não foi possível iniciar a conversa.' }, 500);
  }
}
