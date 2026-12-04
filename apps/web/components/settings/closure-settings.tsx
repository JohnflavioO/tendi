'use client';

import { useEffect, useState } from 'react';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

/**
 * Opção "Encerrar atendimento com classificação" (desligada por padrão).
 * Fica em organizations.closure_classification_enabled; só dono e administrador mudam (função do banco).
 */
export function ClosureSettingsCard({ organizationId, canEdit }: { organizationId: string; canEdit: boolean }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    void (createClient() as any).from('organizations').select('closure_classification_enabled').eq('id', organizationId).maybeSingle()
      .then(({ data, error }: { data: { closure_classification_enabled?: boolean } | null; error: { message: string } | null }) => {
        if (!active) return;
        if (error) { setMessage('Esta opção ainda não está disponível.'); setEnabled(false); return; }
        setEnabled(Boolean(data?.closure_classification_enabled));
      });
    return () => { active = false; };
  }, [organizationId]);

  async function toggle() {
    if (enabled === null) return;
    const next = !enabled;
    setSaving(true); setMessage('');
    const { error } = await (createClient() as any).rpc('set_closure_classification', { p_organization_id: organizationId, p_enabled: next });
    setSaving(false);
    if (error) { setMessage(error.message || 'Não foi possível salvar.'); return; }
    setEnabled(next);
    setMessage(next ? 'Ligado. O Inbox passa a mostrar o botão "Encerrar atendimento".' : 'Desligado. As conversas voltam a fechar sem classificação.');
  }

  return <section className="td-card p-5">
    <div className="mb-4 flex items-center gap-3"><span className="td-icon td-icon-magenta"><ClipboardCheck size={20} /></span><div><h2 className="td-title">Encerrar atendimento com classificação</h2><p className="text-xs text-slate-400">Opcional. Fica desligado até você ligar.</p></div></div>
    <p className="text-[13px] leading-6 text-slate-600">Ligado, o Inbox mostra o botão <b>Encerrar atendimento</b>. Ao encerrar, a pessoa escolhe o motivo (resolvido, venda, agendamento, suporte ou outro) e, se quiser, dá uma nota de 1 a 5 e um comentário. O agente de IA também encerra com motivo quando conclui o atendimento sozinho. Cada encerramento aparece no histórico da conversa e em Relatórios, com quem encerrou e quando.</p>
    <p className="mt-2 text-[13px] leading-6 text-slate-600">Desligado, as conversas fecham como sempre, sem janela e sem classificação.</p>
    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-tendi-haze/60 px-4 py-3">
      <span className="text-sm font-semibold text-slate-700">{enabled === null ? 'Carregando…' : enabled ? 'Ligado' : 'Desligado'}</span>
      <button type="button" role="switch" aria-checked={Boolean(enabled)} aria-label="Encerrar atendimento com classificação" disabled={!canEdit || saving || enabled === null} onClick={() => void toggle()}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${enabled ? 'bg-tendi-teal' : 'bg-slate-300'}`}>
        {saving ? <Loader2 size={14} className="mx-auto animate-spin text-white" /> : <span className={`inline-block size-5 rounded-full bg-white shadow transition ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />}
      </button>
    </div>
    {!canEdit && <p className="mt-2 text-[11px] text-slate-400">Só o admin principal ou um administrador liga e desliga esta opção.</p>}
    {message && <p role="status" className="mt-3 rounded-lg bg-tendi-mist px-3 py-2 text-xs text-tendi-indigo">{message}</p>}
  </section>;
}
