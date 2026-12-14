import { describe, expect, it } from 'vitest';
import {
  EXTERNAL_BLOCKED_AREAS, EXTERNAL_LIMITS, activeExternalSessions, canManageExternalAccess, durationLabel, externalRoleLabel,
  externalRoleWithPermission, grantableExternalRoles, isEndingSoon, isExternalDuration, tabForStatus, timeLeft,
} from './external-access';
import { canAccessArea } from './team';
import { resolveCurrentOrganization } from './current-organization';

const HOUR = 60 * 60 * 1000;

describe('quem concede o quê', () => {
  it('dono concede administrador, gerente e atendente; nunca dono', () => {
    expect(grantableExternalRoles('owner')).toEqual(['admin', 'manager', 'agent']);
  });
  it('administrador concede só gerente e atendente', () => {
    expect(grantableExternalRoles('admin')).toEqual(['manager', 'agent']);
  });
  it('gerente e atendente não concedem', () => {
    expect(grantableExternalRoles('manager')).toEqual([]);
    expect(grantableExternalRoles('agent')).toEqual([]);
  });
  it('quem entra com acesso externo nunca gerencia acessos externos', () => {
    expect(canManageExternalAccess('owner', false)).toBe(true);
    expect(canManageExternalAccess('admin', true)).toBe(false);
  });
  it('o papel manager aparece como gerente', () => {
    expect(externalRoleLabel('manager')).toBe('Gerente');
  });
});

describe('validade e limites', () => {
  it('só 24 horas, 7 dias ou 30 dias', () => {
    expect([24, 168, 720].every(isExternalDuration)).toBe(true);
    expect(isExternalDuration(48)).toBe(false);
    expect(isExternalDuration(null)).toBe(false);
    expect(durationLabel(168)).toBe('7 dias');
  });
  it('Start sem o recurso; Pro 5; Business 10', () => {
    expect(EXTERNAL_LIMITS).toEqual({ tendi_start: 0, tendi_pro: 5, tendi_business: 10 });
  });
  it('faixa fica âmbar nas últimas 24 horas', () => {
    const now = Date.parse('2026-12-14T12:00:00Z');
    expect(isEndingSoon(new Date(now + 23 * HOUR).toISOString(), now)).toBe(true);
    expect(isEndingSoon(new Date(now + 25 * HOUR).toISOString(), now)).toBe(false);
  });
  it('tempo restante legível', () => {
    const now = Date.parse('2026-12-14T12:00:00Z');
    expect(timeLeft(new Date(now + 35 * 60_000).toISOString(), now)).toBe('35 min');
    expect(timeLeft(new Date(now + 18 * HOUR).toISOString(), now)).toBe('18 h');
    expect(timeLeft(new Date(now + 6 * 24 * HOUR).toISOString(), now)).toBe('6 dias');
  });
});

describe('abas da tela', () => {
  it('agrupa as situações', () => {
    expect(tabForStatus('active')).toBe('active');
    expect(tabForStatus('pending')).toBe('pending');
    expect(tabForStatus('expired')).toBe('expired');
    expect(tabForStatus('invite_expired')).toBe('expired');
    expect(tabForStatus('declined')).toBe('expired');
    expect(tabForStatus('revoked')).toBe('revoked');
    expect(tabForStatus('canceled')).toBe('revoked');
  });
});

describe('áreas só de membros', () => {
  it('acesso externo não abre Time, assinatura e integrações, mesmo como administrador', () => {
    for (const area of EXTERNAL_BLOCKED_AREAS) expect(canAccessArea('admin', false, area, true)).toBe(false);
    expect(canAccessArea('admin', false, 'equipe', false)).toBe(true);
  });
  it('acesso externo abre o que o papel permite (Inbox, CRM, Conexões para ver o status)', () => {
    expect(canAccessArea('agent', false, 'inbox', true)).toBe(true);
    expect(canAccessArea('admin', false, 'chatbots', true)).toBe(true);
    expect(canAccessArea('agent', false, 'relatorios', true)).toBe(false);
  });
});

/** Banco falso: devolve linhas por tabela e por função, e guarda os filtros usados. */
function fakeDb(tables: Record<string, unknown[]>, rpcs: Record<string, unknown> = {}) {
  const calls: Array<{ table: string; filters: string[] }> = [];
  return {
    calls,
    rpc: async (fn: string) => (fn in rpcs ? { data: rpcs[fn], error: null } : { data: null, error: { message: 'sem função' } }),
    from(table: string) {
      const call = { table, filters: [] as string[] };
      calls.push(call);
      const result = { data: tables[table] ?? [], error: tables[table] ? null : { message: 'sem tabela' } };
      const chain: any = new Proxy({}, {
        get(_, key: string) {
          if (key === 'then') return (resolve: (v: unknown) => void) => resolve(result);
          return (...args: unknown[]) => { call.filters.push(`${key}:${args.map(String).join(',')}`); return chain; };
        },
      });
      return chain;
    },
  };
}

describe('acessos externos de quem está logado', () => {
  it('lê só aceitos, não revogados e dentro da validade', async () => {
    const db = fakeDb({ external_access_grants: [{ organization_id: 'org-b', role: 'manager', access_expires_at: '2026-12-20T00:00:00Z' }] });
    const sessions = await activeExternalSessions(db, 'user-1', new Date('2026-12-14T00:00:00Z'));
    expect(sessions).toEqual([{ organizationId: 'org-b', role: 'manager', expiresAt: '2026-12-20T00:00:00Z' }]);
    const filters = db.calls[0].filters.join(' ');
    expect(filters).toContain('eq:grantee_user_id,user-1');
    expect(filters).toContain('is:revoked_at,null');
    expect(filters).toContain('gt:access_expires_at,2026-12-14T00:00:00.000Z');
  });
  it('banco sem a tabela segue sem acessos externos', async () => {
    expect(await activeExternalSessions(fakeDb({}), 'user-1')).toEqual([]);
  });
  it('a empresa do acesso externo entra no seletor; quem também é membro não fica marcado como externo', async () => {
    const db = fakeDb({
      organizations: [{ id: 'org-a', name: 'A' }, { id: 'org-b', name: 'B' }, { id: 'org-c', name: 'C' }],
      organization_memberships: [{ organization_id: 'org-a' }, { organization_id: 'org-c' }],
      support_access_grants: [],
      external_access_grants: [
        { organization_id: 'org-b', role: 'agent', access_expires_at: '2099-01-01T00:00:00Z' },
        { organization_id: 'org-c', role: 'agent', access_expires_at: '2099-01-01T00:00:00Z' },
      ],
    });
    const current = await resolveCurrentOrganization<{ id: string; name: string }>(db, 'user-1', 'id,name', 'org-b');
    expect(current.organization?.id).toBe('org-b');
    expect(current.accessible.map(org => org.id)).toEqual(['org-a', 'org-b', 'org-c']);
    expect(current.external.map(session => session.organizationId)).toEqual(['org-b']);
  });
});

describe('liberações do dono (campanhas e treino do Agente de IA)', () => {
  it('sem liberação, o acesso externo não ganha a permissão', async () => {
    const db = fakeDb({}, { my_external_access: [{ role: 'admin', allow_campaigns: false, allow_ai_training: true }] });
    expect(await externalRoleWithPermission(db, 'org-b', 'campaigns')).toBeNull();
    expect(await externalRoleWithPermission(db, 'org-b', 'ai_training')).toBe('admin');
  });
  it('quem não tem acesso externo ativo fica sem permissão', async () => {
    expect(await externalRoleWithPermission(fakeDb({}, { my_external_access: [] }), 'org-b', 'campaigns')).toBeNull();
    expect(await externalRoleWithPermission(fakeDb({}), 'org-b', 'campaigns')).toBeNull();
  });
});
