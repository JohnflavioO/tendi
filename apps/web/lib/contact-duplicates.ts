/** Contatos duplicados e nome de exibição de leads sem nome. Funções puras, testáveis. */

/**
 * Chave do telefone para achar a mesma pessoa: só dígitos, com DDI 55, e celular brasileiro
 * comparado sem o 9 extra (o WhatsApp às vezes entrega "55 85 9 9999-0000" e às vezes "55 85 9999-0000").
 */
export function phoneKey(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  if (digits.length <= 11) digits = `55${digits}`;
  // 55 + DDD (2) + 9 + 8 dígitos = 13: tira o 9 para comparar com o formato antigo.
  if (digits.startsWith('55') && digits.length === 13 && digits[4] === '9') digits = digits.slice(0, 4) + digits.slice(5);
  return digits;
}

export type DuplicateCandidate = { id: string; full_name: string | null; phone_e164: string | null; created_at?: string | null };

/** Grupos de contatos com o mesmo telefone (2 ou mais), do mais antigo para o mais novo. */
export function findPhoneDuplicates<T extends DuplicateCandidate>(contacts: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const contact of contacts) {
    const key = phoneKey(contact.phone_e164);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), contact]);
  }
  return [...groups.values()]
    .filter(group => group.length > 1)
    .map(group => [...group].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))));
}

/** "(85) 99999-0000" a partir de "+5585999990000"; devolve o original se não reconhecer. */
export function formatPhoneBR(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return phone ?? '';
}

/** O "nome" é só o número, vazio ou genérico (ex.: lead que chegou pelo WhatsApp sem nome no perfil). */
export function isNamelessContact(name: string | null | undefined): boolean {
  const value = (name ?? '').trim();
  if (!value || value === 'Visitante do site' || value === 'Contato') return true;
  // Só número de telefone (dígitos, espaços, +, parênteses e traços).
  return /^[\d\s()+-]+$/.test(value) && value.replace(/\D/g, '').length >= 8;
}

/** Nome útil para mostrar: o nome, ou "Lead (85) 99999-0000", ou "Lead sem telefone". */
export function contactDisplayName(name: string | null | undefined, phone: string | null | undefined, prefix = 'Lead'): string {
  if (!isNamelessContact(name)) return (name ?? '').trim();
  const formatted = formatPhoneBR(phone || (name ?? '').trim());
  return formatted ? `${prefix} ${formatted}` : `${prefix} sem nome`;
}
