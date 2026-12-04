'use client';

import { useState } from 'react';
import { CircleCheck, Loader2, Star, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { CLOSURE_REASONS, CLOSURE_REASON_LABEL, MAX_CLOSURE_COMMENT, type ClosureReason } from '@/lib/closure';

/**
 * Janela "Encerrar atendimento" (só com a opção ligada em Configurações): motivo obrigatório,
 * nota de 1 a 5 e comentário opcionais. O banco fecha a conversa, grava a classificação com
 * quem encerrou e deixa o registro no histórico, tudo de uma vez.
 */
export function ClosureDialog({ conversationId, customerName, onClose, onClosed }: {
  conversationId: string;
  customerName: string;
  onClose: () => void;
  onClosed: () => void;
}) {
  const [reason, setReason] = useState<ClosureReason | ''>('');
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!reason) { setError('Escolha o motivo do encerramento.'); return; }
    setSaving(true); setError('');
    const { data: closureId, error: rpcError } = await (createClient() as any).rpc('close_conversation_with_classification', {
      p_conversation_id: conversationId,
      p_reason: reason,
      p_rating: rating,
      p_comment: comment.trim() || null,
    });
    setSaving(false);
    if (rpcError) { setError(rpcError.message || 'Não foi possível encerrar o atendimento.'); return; }
    // Pergunta a nota ao cliente pelo mesmo canal (melhor esforço: o encerramento já está gravado).
    if (typeof closureId === 'string') void fetch(`/api/inbox/closures/${closureId}/survey`, { method: 'POST' }).catch(() => undefined);
    onClosed();
  }

  return <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="closure-title">
    <button type="button" aria-label="Fechar" className="absolute inset-0 bg-tendi-night/50 backdrop-blur-[2px]" onClick={onClose} />
    <form onSubmit={confirm} className="relative z-10 max-h-[92dvh] w-full max-w-md animate-pop overflow-y-auto rounded-t-2xl bg-white p-5 shadow-pop sm:rounded-2xl sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 id="closure-title" className="text-lg font-bold tracking-tight text-tendi-navy">Encerrar atendimento</h2>
          <p className="text-sm text-slate-500">{customerName}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="td-icon-btn"><X size={18} /></button>
      </div>

      <fieldset>
        <legend className="td-label">Motivo do encerramento</legend>
        <div className="grid grid-cols-2 gap-2">
          {CLOSURE_REASONS.map(item => <label key={item} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${reason === item ? 'border-tendi-teal bg-tendi-tealsoft text-tendi-teal' : 'border-tendi-line text-slate-700 hover:border-tendi-lilac/40'}`}>
            <input type="radio" name="reason" value={item} checked={reason === item} onChange={() => setReason(item)} className="sr-only" />
            {reason === item && <CircleCheck size={16} />}{CLOSURE_REASON_LABEL[item]}
          </label>)}
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="td-label">Nota da equipe <span className="font-normal text-slate-400">(opcional)</span></legend>
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`Nota ${value}`} aria-pressed={rating === value} onClick={() => setRating(current => current === value ? null : value)}
            className="inline-flex size-10 items-center justify-center rounded-lg transition hover:bg-amber-50">
            <Star size={24} className={rating !== null && value <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />
          </button>)}
          {rating !== null && <span className="ml-2 text-sm font-semibold text-slate-600">{rating}/5</span>}
        </div>
      </fieldset>

      <label className="mt-4 block">
        <span className="td-label">Comentário <span className="font-normal text-slate-400">(opcional)</span></span>
        <textarea value={comment} onChange={event => setComment(event.target.value.slice(0, MAX_CLOSURE_COMMENT))} rows={3} className="td-input" placeholder="Ex.: cliente fechou o pacote mensal" />
      </label>

      <p className="mt-4 rounded-lg bg-tendi-haze/70 px-3 py-2 text-xs leading-5 text-slate-600">Depois de encerrar, o cliente recebe o aviso de encerramento e, em seguida, o pedido de nota com as opções de 1 a 5 (WhatsApp, Instagram e Messenger). Quem já avaliou nos últimos 30 dias não recebe o pedido de novo. A nota aparece no histórico e em Relatórios.</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className="td-btn td-btn-secondary h-11">Cancelar</button>
        <button type="submit" disabled={saving || !reason} className="td-btn td-btn-teal h-11">{saving ? <Loader2 size={16} className="animate-spin" /> : <CircleCheck size={16} />}Encerrar atendimento</button>
      </div>
    </form>
  </div>;
}
