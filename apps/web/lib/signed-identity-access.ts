/**
 * Identidade assinada no webchat só existe para contas liberadas pelo Super Admin
 * (organizations.signed_identity_enabled). O banco também recusa, por gatilho.
 */
export const SIGNED_IDENTITY_NOT_ENABLED = 'Identidade assinada não liberada para esta conta.';

type Reader = { from: (table: string) => any };

export async function signedIdentityEnabled(db: Reader, organizationId: string): Promise<boolean> {
  const { data, error } = await db.from('organizations').select('signed_identity_enabled').eq('id', organizationId).maybeSingle();
  if (error) return false;
  return (data as { signed_identity_enabled?: boolean } | null)?.signed_identity_enabled === true;
}

/** Motivo obrigatório para liberar (fica registrado com quem e quando). */
export function parseGrantReason(value: unknown): string | null {
  const reason = typeof value === 'string' ? value.trim() : '';
  return reason.length >= 5 && reason.length <= 300 ? reason : null;
}
