import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Identidade assinada do Webchat.
 *
 * O site que embute o widget (ex.: painel da Shopconect) monta, no SERVIDOR dele, um token:
 *   base64url(JSON das claims) + "." + base64url(HMAC-SHA256(segredo, parte1))
 * O navegador só repassa o token ao widget, por POST (nunca em URL). O TendiDesk confere a
 * assinatura, o widget de destino, a validade (até 5 min) e o uso único (jti).
 *
 * Regra de segurança: faltando dado ou falhando qualquer conferência, a conversa é só IA.
 */

export const SIGNED_TOKEN_MAX_AGE_S = 300;
const CLOCK_SKEW_S = 30;
const MAX_TOKEN_LENGTH = 4000;

export type SignedIdentityClaims = {
  /** Chave pública do widget para o qual o token foi emitido. */
  wid: string;
  /** ID externo opaco do usuário no site de origem. */
  sub: string;
  name: string;
  iat: number;
  exp: number;
  jti: string;
  /** Atendimento humano permitido nesta conversa. Ausente = não. */
  human?: boolean;
  store?: { name?: string; url?: string };
  plan?: string;
  role?: string;
  status?: string;
  tags?: string[];
  /** Texto do canal assíncrono, usado quando não há atendente. */
  async_channel?: string;
};

export type VerifiedIdentity = {
  externalId: string;
  name: string;
  jti: string;
  expiresAt: Date;
  humanAllowed: boolean;
  tags: string[];
  context: { store_name: string | null; store_url: string | null; plan: string | null; role: string | null; status: string | null; async_channel: string | null };
};

export type VerifyResult = { ok: true; identity: VerifiedIdentity } | { ok: false; reason: string };

const b64url = (buf: Buffer) => buf.toString('base64url');

export function newSigningSecret(): string {
  return b64url(randomBytes(32));
}

/** Monta um token (usado nos testes e como referência para quem integra). */
export function signIdentity(secret: string, claims: SignedIdentityClaims): string {
  const body = b64url(Buffer.from(JSON.stringify(claims), 'utf8'));
  const sig = b64url(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

const str = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return clean ? clean.slice(0, max) : null;
};

const TAG_RE = /^[a-z0-9][a-z0-9:+._-]{0,39}$/;

function signatureMatches(secret: string, body: string, sig: string): boolean {
  const expected = createHmac('sha256', secret).update(body).digest();
  let given: Buffer;
  try { given = Buffer.from(sig, 'base64url'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Confere o token. `secrets` traz o segredo atual e, durante uma rotação, o anterior.
 * Não grava nada: o uso único (jti) é marcado por quem chama, no banco.
 */
export function verifySignedIdentity(token: unknown, opts: { secrets: string[]; publicKey: string; now?: Date }): VerifyResult {
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: 'token_ausente' };
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'token_malformado' };
  const [body, sig] = parts;
  const secrets = opts.secrets.filter(Boolean);
  if (!secrets.length) return { ok: false, reason: 'sem_segredo' };
  if (!secrets.some(secret => signatureMatches(secret, body, sig))) return { ok: false, reason: 'assinatura_invalida' };

  let claims: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'token_malformado' };
    claims = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'token_malformado' };
  }

  if (claims.wid !== opts.publicKey) return { ok: false, reason: 'widget_diferente' };
  const now = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  const iat = typeof claims.iat === 'number' ? claims.iat : NaN;
  const exp = typeof claims.exp === 'number' ? claims.exp : NaN;
  if (!Number.isFinite(iat) || !Number.isFinite(exp)) return { ok: false, reason: 'sem_validade' };
  if (exp <= iat || exp - iat > SIGNED_TOKEN_MAX_AGE_S) return { ok: false, reason: 'validade_longa' };
  if (iat > now + CLOCK_SKEW_S) return { ok: false, reason: 'emitido_no_futuro' };
  if (now >= exp) return { ok: false, reason: 'vencido' };

  const sub = str(claims.sub, 120);
  const jti = str(claims.jti, 100);
  const name = str(claims.name, 120);
  if (!sub || !/^[A-Za-z0-9_-]{8,120}$/.test(sub)) return { ok: false, reason: 'sub_invalido' };
  if (!jti || jti.length < 16) return { ok: false, reason: 'jti_invalido' };
  if (!name) return { ok: false, reason: 'nome_ausente' };

  const store = claims.store && typeof claims.store === 'object' && !Array.isArray(claims.store) ? (claims.store as Record<string, unknown>) : {};
  const storeUrl = str(store.url, 200);
  const tags = Array.isArray(claims.tags)
    ? [...new Set(claims.tags.map(tag => (typeof tag === 'string' ? tag.trim().toLowerCase() : '')).filter(tag => TAG_RE.test(tag)))].slice(0, 10)
    : [];

  return {
    ok: true,
    identity: {
      externalId: sub,
      name,
      jti,
      expiresAt: new Date(exp * 1000),
      // Só um true explícito libera atendente; qualquer outra coisa é só IA.
      humanAllowed: claims.human === true,
      tags,
      context: {
        store_name: str(store.name, 120),
        store_url: storeUrl && /^https:\/\/[^\s/]+/.test(storeUrl) ? storeUrl : null,
        plan: str(claims.plan, 40),
        role: str(claims.role, 40),
        status: str(claims.status, 40),
        async_channel: str(claims.async_channel, 500),
      },
    },
  };
}

/** Origem do pedido permitida para o widget (lista vazia = qualquer origem, só em modo sem assinatura). */
export function originAllowed(origin: string | null, allowed: string[]): boolean {
  if (!origin) return false;
  let normalized: string;
  try { normalized = new URL(origin).origin; } catch { return false; }
  return allowed.some(item => {
    const rule = item.trim().toLowerCase();
    if (!rule) return false;
    if (rule.startsWith('https://*.')) {
      const suffix = rule.slice('https://*'.length);
      return normalized.startsWith('https://') && normalized.endsWith(suffix) && normalized.length > 'https://'.length + suffix.length;
    }
    return normalized === rule.replace(/\/+$/, '');
  });
}
