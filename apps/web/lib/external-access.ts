/**
 * Acesso externo por convite com validade (migration 20261227090000_external_access.sql).
 * Uma conta de fora da empresa trabalha no workspace por 24 h, 7 ou 30 dias, depois de aceitar o convite.
 * Funções puras (telas e servidor) + leitura dos acessos ativos de quem está logado.
 */
import { MEMBER_ONLY_AREAS, type Role } from './team';

export type ExternalRole = Exclude<Role, 'owner'>;
export const EXTERNAL_ROLES: readonly ExternalRole[] = ['admin', 'manager', 'agent'];

export const EXTERNAL_DURATIONS = [
  { hours: 24, label: '24 horas' },
  { hours: 168, label: '7 dias' },
  { hours: 720, label: '30 dias' },
] as const;
export type ExternalDuration = (typeof EXTERNAL_DURATIONS)[number]['hours'];
export const isExternalDuration = (value: unknown): value is ExternalDuration => EXTERNAL_DURATIONS.some(d => d.hours === value);
export const durationLabel = (hours: number) => EXTERNAL_DURATIONS.find(d => d.hours === hours)?.label ?? `${hours} h`;

/** Limite de acessos externos ativos ao mesmo tempo (o banco confere o mesmo valor). Start não tem o recurso. */
export const EXTERNAL_LIMITS: Record<string, number> = { tendi_start: 0, tendi_pro: 5, tendi_business: 10 };

/** Nome dos papéis no acesso externo (o papel manager é o gerente; dono nunca). */
export const EXTERNAL_ROLE_LABEL: Record<ExternalRole, string> = { admin: 'Administrador', manager: 'Gerente', agent: 'Atendente' };
export const externalRoleLabel = (role: string) => EXTERNAL_ROLE_LABEL[role as ExternalRole] ?? role;

/** Papéis que quem concede pode dar a um acesso externo. Nunca dono; administrador só pelo dono. */
export function grantableExternalRoles(actor: Role | null | undefined): ExternalRole[] {
  if (actor === 'owner') return ['admin', 'manager', 'agent'];
  if (actor === 'admin') return ['manager', 'agent'];
  return [];
}

/** Só dono e administrador (com vínculo) concedem e veem os acessos externos. */
export const canManageExternalAccess = (role: Role | null | undefined, external: boolean) => !external && (role === 'owner' || role === 'admin');

/**
 * Áreas que ficam só com membros: Time, assinatura e integrações (chaves de API e webhooks).
 * Conexões abre para ver o status, mas conectar e desconectar canais é bloqueado (tela, servidor e banco).
 */
export const EXTERNAL_BLOCKED_AREAS = MEMBER_ONLY_AREAS;

export type ExternalStatus = 'pending' | 'active' | 'expired' | 'invite_expired' | 'revoked' | 'canceled' | 'declined';
export const STATUS_INFO: Record<ExternalStatus, { label: string; tone: 'ok' | 'wait' | 'off' | 'bad' }> = {
  pending: { label: 'Aguardando aceite', tone: 'wait' },
  active: { label: 'Ativo', tone: 'ok' },
  expired: { label: 'Vencido', tone: 'off' },
  invite_expired: { label: 'Convite vencido', tone: 'off' },
  revoked: { label: 'Revogado', tone: 'bad' },
  canceled: { label: 'Convite cancelado', tone: 'off' },
  declined: { label: 'Recusado', tone: 'off' },
};

/** Abas da tela: Ativos, Pendentes, Vencidos (inclui convites vencidos e recusados) e Revogados (inclui cancelados). */
export type ExternalTab = 'active' | 'pending' | 'expired' | 'revoked';
export function tabForStatus(status: ExternalStatus): ExternalTab {
  if (status === 'active') return 'active';
  if (status === 'pending') return 'pending';
  if (status === 'revoked' || status === 'canceled') return 'revoked';
  return 'expired';
}

export const EVENT_LABEL: Record<string, string> = {
  granted: 'Acesso concedido',
  resent: 'Convite reenviado',
  accepted: 'Convite aceito',
  declined: 'Convite recusado',
  canceled: 'Convite cancelado',
  invite_expired: 'Convite venceu sem aceite',
  access_expired: 'Acesso venceu',
  revoked: 'Acesso revogado',
  entered: 'Entrou no workspace',
};

/** Faixa no topo fica âmbar nas últimas 24 horas. */
export const isEndingSoon = (until: string | null | undefined, now = Date.now()) =>
  Boolean(until) && Date.parse(until!) - now <= 24 * 60 * 60 * 1000;

/** "6 dias", "18 h", "35 min". */
export function timeLeft(until: string, now = Date.now()): string {
  const ms = Math.max(0, Date.parse(until) - now);
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} dias`;
}

export type ExternalSession = { organizationId: string; role: ExternalRole; expiresAt: string };

type Db = { from: (table: string) => any };

/** Acessos externos ativos de quem está logado (aceitos, não revogados e dentro da validade). */
export async function activeExternalSessions(db: Db, userId: string, now: Date = new Date()): Promise<ExternalSession[]> {
  const { data, error } = await db.from('external_access_grants')
    .select('organization_id,role,access_expires_at')
    .eq('grantee_user_id', userId).not('accepted_at', 'is', null).is('revoked_at', null)
    .gt('access_expires_at', now.toISOString());
  // Banco ainda sem a tabela: segue sem acessos externos.
  if (error) return [];
  return ((data ?? []) as Array<{ organization_id: string; role: ExternalRole; access_expires_at: string }>)
    .map(row => ({ organizationId: row.organization_id, role: row.role, expiresAt: row.access_expires_at }));
}

export type ExternalPermission = 'campaigns' | 'ai_training';

/**
 * Papel de acesso externo de quem está logado nesta empresa, só se o dono liberou a permissão neste acesso
 * (campanhas ou treino do Agente de IA). null para quem não tem acesso externo ou não tem a liberação.
 * Usado pelas rotas do servidor que, fora isso, só aceitam membros.
 */
export async function externalRoleWithPermission(db: { rpc: (fn: string, args: Record<string, unknown>) => any }, organizationId: string, permission: ExternalPermission): Promise<ExternalRole | null> {
  const { data, error } = await db.rpc('my_external_access', { p_organization_id: organizationId });
  if (error) return null;
  const row = ((data ?? []) as Array<{ role: ExternalRole; allow_campaigns: boolean; allow_ai_training: boolean }>)[0];
  if (!row) return null;
  return (permission === 'campaigns' ? row.allow_campaigns : row.allow_ai_training) ? row.role : null;
}
