'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, KeyRound, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { notifyToast } from '@/lib/toast';

const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#7C7EC0] disabled:bg-slate-50';
const label = 'mb-1.5 block text-xs font-semibold text-slate-600';

/** Uma origem por linha, sempre o endereço exato (https://host[:porta]). Curinga é recusado. */
export function parseOrigins(text: string): { ok: true; origins: string[] } | { ok: false; error: string } {
  const lines = text.split(/[\n,]/).map(line => line.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
  for (const line of lines) {
    if (line.includes('*')) return { ok: false, error: `Curinga não é aceito: ${line}. Informe cada endereço exato.` };
    if (!/^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{1,5})?$/.test(line)) return { ok: false, error: `Origem inválida: ${line}. Use o endereço exato, como https://www.exemplo.com.br.` };
  }
  return { ok: true, origins: [...new Set(lines)].slice(0, 20) };
}

/** Só contas liberadas pelo Super Admin veem a seção; as demais seguem com o webchat comum. */
export function SignedIdentitySection(props: Parameters<typeof WebchatIdentitySettings>[0] & { enabled: boolean }) {
  if (!props.enabled) return null;
  return <WebchatIdentitySettings widgetId={props.widgetId} organizationId={props.organizationId} canManage={props.canManage} initial={props.initial} />;
}

/**
 * Identidade assinada: para sites com login (ex.: painel da Shopconect). O site gera, no servidor
 * dele, um token assinado com este segredo; o widget só abre conversa com esse token.
 */
export function WebchatIdentitySettings({ widgetId, organizationId, canManage, initial }: {
  widgetId: string; organizationId: string; canManage: boolean;
  initial: { require_signed_identity?: boolean | null; allowed_origins?: string[] | null };
}) {
  const supabase = useMemo(() => createClient() as any, []);
  const [required, setRequired] = useState(initial.require_signed_identity === true);
  const [origins, setOrigins] = useState((initial.allowed_origins ?? []).join('\n'));
  const [status, setStatus] = useState<{ configured: boolean; rotatedAt: string | null } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/webchat-identity/secret?organizationId=${encodeURIComponent(organizationId)}`, { cache: 'no-store' })
      .then(response => (response.ok ? response.json() : null))
      .then(data => { if (active && data) setStatus({ configured: Boolean(data.configured), rotatedAt: data.rotatedAt ?? null }); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [organizationId]);

  async function save() {
    setError('');
    const parsed = parseOrigins(origins);
    if (!parsed.ok) { setError(parsed.error); return; }
    if (required && !parsed.origins.length) { setError('Informe ao menos uma origem permitida.'); return; }
    if (required && !status?.configured) { setError('Gere o segredo antes de exigir identidade assinada.'); return; }
    setSaving('save');
    const { error: saveError } = await supabase.from('webchat_widgets').update({ require_signed_identity: required, allowed_origins: parsed.origins }).eq('id', widgetId);
    setSaving('');
    if (saveError) { setError(saveError.message); return; }
    setOrigins(parsed.origins.join('\n'));
    notifyToast('Identidade assinada salva.');
  }

  async function generate() {
    if (status?.configured && !window.confirm('Gerar um segredo novo? O atual continua valendo por 1 hora; troque na Vercel nesse prazo.')) return;
    setError('');
    setSaving('secret');
    const response = await fetch('/api/webchat-identity/secret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId }) });
    const data = await response.json().catch(() => ({}));
    setSaving('');
    if (!response.ok || !data.secret) { setError(data.error || 'Não foi possível gerar o segredo.'); return; }
    setSecret(data.secret);
    setStatus({ configured: true, rotatedAt: new Date().toISOString() });
  }

  async function copySecret() {
    if (!secret) return;
    try { await navigator.clipboard.writeText(secret); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* cópia recusada */ }
  }

  return (
    <div className="mt-5 border-t border-slate-100 pt-5">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-slate-100 p-2.5 text-slate-600"><KeyRound size={18} /></span>
        <div>
          <p className="text-sm font-semibold text-[#25275B]">Identidade assinada</p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">Para sites com login. O servidor do site assina quem é o usuário (validade de 5 minutos, uso único) e o chat abre já identificado, sem formulário. Sem token válido, não abre conversa.</p>
        </div>
      </div>

      <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={required} onChange={event => setRequired(event.target.checked)} disabled={!canManage} />
        Exigir identidade assinada neste widget
      </label>
      <label className="mt-3 block"><span className={label}>Origens permitidas (uma por linha)</span>
        <textarea rows={3} value={origins} onChange={event => setOrigins(event.target.value)} disabled={!canManage} placeholder={'https://exemplo.com.br\nhttps://www.exemplo.com.br'} className={field} />
      </label>
      {canManage && <button type="button" onClick={() => void save()} disabled={saving === 'save'} className="mt-3 inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-[#004751] hover:bg-slate-50 disabled:opacity-50">{saving === 'save' && <Loader2 size={14} className="animate-spin" />}Salvar identidade</button>}

      <div className="mt-4 rounded-xl border border-slate-200 p-4">
        <p className="text-xs font-semibold text-slate-600">Segredo de assinatura</p>
        <p className="mt-1 text-xs text-slate-500">{status?.configured ? `Configurado${status.rotatedAt ? ` em ${new Date(status.rotatedAt).toLocaleString('pt-BR')}` : ''}. Ele não é mostrado de novo.` : 'Ainda não gerado.'}</p>
        {secret && (
          <div className="mt-3 rounded-lg bg-amber-50 p-3">
            <p className="text-[11px] font-semibold text-amber-900">Copie agora e cadastre como variável de ambiente no servidor do site (ex.: Vercel). Não envie por chat nem e-mail. Ele não aparece de novo.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded bg-white px-2 py-1.5 text-[11px] text-slate-800">{secret}</code>
              <button type="button" onClick={() => void copySecret()} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? 'Copiado' : 'Copiar'}</button>
            </div>
            <button type="button" onClick={() => setSecret(null)} className="mt-2 text-[11px] font-semibold text-amber-900 underline">Já guardei, esconder</button>
          </div>
        )}
        {canManage && !secret && <button type="button" onClick={() => void generate()} disabled={saving === 'secret'} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#004751] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#003B44] disabled:opacity-50">{saving === 'secret' && <Loader2 size={14} className="animate-spin" />}{status?.configured ? 'Gerar segredo novo (rotação)' : 'Gerar segredo'}</button>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
    </div>
  );
}
