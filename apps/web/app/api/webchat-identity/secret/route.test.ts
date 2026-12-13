import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ enabled: false, upserts: 0 }));
const ORG = '00000000-0000-4000-8000-000000000001';

function table(name: string) {
  const q: any = {
    select: () => q, eq: () => q, in: () => q,
    maybeSingle: async () => {
      if (name === 'organization_memberships') return { data: { role: 'owner' } };
      if (name === 'organizations') return { data: { signed_identity_enabled: state.enabled } };
      if (name === 'webchat_widgets') return { data: { id: 'w1' } };
      return { data: null };
    },
    upsert: async () => { state.upserts += 1; return { error: null }; },
  };
  return q;
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) }, from: table }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: table }) }));

const { GET, POST } = await import('./route');
const post = async () => (await POST(new Request('http://x/api/webchat-identity/secret', { method: 'POST', body: JSON.stringify({ organizationId: ORG }) })))!;

beforeEach(() => { state.enabled = false; state.upserts = 0; });

describe('rota do segredo de assinatura', () => {
  it('conta sem liberação é recusada, mesmo chamando a rota direto', async () => {
    const r = await post();
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/não liberada/);
    expect(state.upserts).toBe(0);
    expect((await GET(new Request(`http://x/api/webchat-identity/secret?organizationId=${ORG}`)))!.status).toBe(403);
  });

  it('conta liberada gera o segredo uma vez, sem cache', async () => {
    state.enabled = true;
    const r = await post();
    expect(r.status).toBe(200);
    expect((await r.json()).secret).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    expect(state.upserts).toBe(1);
  });
});
