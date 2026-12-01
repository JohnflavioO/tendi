'use client';

import { useEffect, useMemo, useState } from 'react';
import { Images, Loader2, Lock, MessageSquareText, Plus, Trash2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { MAX_COMMENT_REPLY_LENGTH, MAX_KEYWORD_LENGTH, MAX_REPLY_LENGTH } from '@/lib/instagram-automations';

const fieldClass = 'min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 sm:text-sm outline-none focus:border-[#7C7EC0] disabled:bg-slate-50 disabled:text-slate-400';
const labelClass = 'mb-1.5 block text-sm font-semibold text-slate-700';

type Automation = {
  id: string; keyword: string; reply_text: string; is_active: boolean;
  media_id: string | null; media_caption: string | null; media_thumbnail_url: string | null; media_permalink: string | null;
  comment_reply_text: string | null;
};
type MediaItem = { id: string; caption: string | null; mediaType: string; thumbnailUrl: string | null; permalink: string | null; timestamp: string | null };

const mediaLabel = (item: Pick<MediaItem, 'caption'>) => item.caption?.trim().slice(0, 60) || '(sem legenda)';

/**
 * Automação "comente X e receba no direct", estilo ManyChat: quem comenta a palavra-chave numa
 * publicação do Instagram recebe a resposta automaticamente no direct, sem precisar de equipe.
 * Vale para qualquer publicação por padrão, ou só para uma publicação escolhida. Só aparece com o
 * Instagram conectado — a automação depende do webhook de comentários dele.
 */
export function InstagramAutomationsCard({ organizationId, canManage }: { organizationId: string; canManage: boolean }) {
  const supabase = useMemo(() => createClient() as any, []);
  const [planAllowed, setPlanAllowed] = useState<boolean | null>(null);
  const [items, setItems] = useState<Automation[] | null>(null);
  const [keyword, setKeyword] = useState('');
  const [replyText, setReplyText] = useState('');
  const [commentReplyText, setCommentReplyText] = useState('');
  const [scope, setScope] = useState<'all' | 'post'>('all');
  const [media, setMedia] = useState<MediaItem[] | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const { data } = await supabase.from('instagram_comment_automations')
      .select('id,keyword,reply_text,is_active,media_id,media_caption,media_thumbnail_url,media_permalink,comment_reply_text')
      .eq('organization_id', organizationId).order('created_at', { ascending: false });
    setItems((data ?? []) as Automation[]);
  }

  useEffect(() => { void load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);

  useEffect(() => {
    (async () => {
      const { data: org } = await supabase.from('organizations').select('plan_code').eq('id', organizationId).maybeSingle();
      const planCode = (org as { plan_code?: string | null } | null)?.plan_code;
      if (!planCode) { setPlanAllowed(false); return; }
      const { data: plan } = await supabase.from('subscription_plans').select('instagram_automation_enabled').eq('code', planCode).maybeSingle();
      setPlanAllowed((plan as { instagram_automation_enabled?: boolean } | null)?.instagram_automation_enabled === true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);

  async function choosePost() {
    setScope('post');
    if (media !== null) return;
    setLoadingMedia(true);
    setMediaError('');
    const response = await fetch('/api/meta/instagram/media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId }) }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setLoadingMedia(false);
    if (!response?.ok) { setMediaError(typeof payload.error === 'string' ? payload.error : 'Não foi possível listar as publicações.'); return; }
    setMedia((payload.media ?? []) as MediaItem[]);
  }

  async function create() {
    const cleanKeyword = keyword.trim();
    const cleanReply = replyText.trim();
    if (!cleanKeyword || !cleanReply) return;
    if (scope === 'post' && !selectedMedia) { setMessage({ ok: false, text: 'Escolha a publicação para esta automação.' }); return; }
    setSaving(true);
    setMessage(null);
    const { error } = await supabase.from('instagram_comment_automations').insert({
      organization_id: organizationId, keyword: cleanKeyword, reply_text: cleanReply,
      comment_reply_text: commentReplyText.trim() || null,
      media_id: scope === 'post' ? selectedMedia!.id : null,
      media_caption: scope === 'post' ? selectedMedia!.caption : null,
      media_thumbnail_url: scope === 'post' ? selectedMedia!.thumbnailUrl : null,
      media_permalink: scope === 'post' ? selectedMedia!.permalink : null,
    });
    setSaving(false);
    if (error) { setMessage({ ok: false, text: `Não foi possível criar: ${error.message}` }); return; }
    setKeyword('');
    setReplyText('');
    setCommentReplyText('');
    setScope('all');
    setSelectedMedia(null);
    await load();
    setMessage({ ok: true, text: 'Automação criada. Já vale para comentários novos.' });
  }

  async function toggle(item: Automation) {
    setBusyId(item.id);
    await supabase.from('instagram_comment_automations').update({ is_active: !item.is_active }).eq('id', item.id);
    setBusyId('');
    await load();
  }

  async function remove(item: Automation) {
    if (!window.confirm(`Apagar a automação da palavra "${item.keyword}"?`)) return;
    setBusyId(item.id);
    await supabase.from('instagram_comment_automations').delete().eq('id', item.id);
    setBusyId('');
    await load();
  }

  return (
    <section className="td-card min-w-0 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="td-icon td-icon-magenta"><MessageSquareText size={18} /></span>
        <div>
          <h2 className="td-title text-base">Automação de comentários</h2>
          <p className="mt-1 max-w-xl text-sm leading-6 text-slate-600">Quando alguém comenta a palavra-chave, recebe a resposta sozinho no direct — sem precisar de equipe. Pode valer para qualquer publicação ou só para uma específica.</p>
        </div>
      </div>

      {message && <p role={message.ok ? 'status' : 'alert'} className={`mt-4 rounded-xl px-4 py-3 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}

      {planAllowed === false && (
        <div className="mt-4 flex flex-col items-start gap-4 rounded-2xl border border-tendi-magenta/20 bg-gradient-to-br from-tendi-magenta/5 to-tendi-lilac/10 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="td-icon td-icon-magenta !size-9 shrink-0"><Lock size={16} /></span>
            <div>
              <p className="text-sm font-semibold text-tendi-navy">Disponível no TendiDesk Pro</p>
              <p className="mt-0.5 text-xs leading-5 text-slate-500">Comente e receba no direct, automático — sem precisar de equipe. Faça o upgrade pra ativar.</p>
            </div>
          </div>
          <a href={`/assinatura?organization=${organizationId}`} className="td-btn td-btn-accent shrink-0">Conhecer o plano Pro</a>
        </div>
      )}

      {planAllowed !== false && (<>
      {items === null ? (
        <p className="mt-4 flex items-center gap-2 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" />Carregando…</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {items.map(item => (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-tendi-line bg-white p-3">
              <div className="flex min-w-0 flex-1 gap-3">
                {item.media_id && (item.media_thumbnail_url
                  ? <img src={item.media_thumbnail_url} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
                  : <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-tendi-mist text-tendi-indigo"><Images size={16} /></span>)}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-tendi-navy">Comentar &quot;{item.keyword}&quot;</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{item.reply_text}</p>
                  {item.comment_reply_text && <p className="mt-0.5 truncate text-xs text-slate-400">Comentário público: &quot;{item.comment_reply_text}&quot;</p>}
                  <p className="mt-1 text-[11px] font-medium text-slate-400">{item.media_id ? `Só nesta publicação${item.media_caption ? `: ${item.media_caption.slice(0, 40)}` : ''}` : 'Em qualquer publicação'}</p>
                </div>
              </div>
              {canManage && (
                <div className="flex shrink-0 items-center gap-3">
                  <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <input type="checkbox" role="switch" aria-label={`Ativar automação "${item.keyword}"`} checked={item.is_active} disabled={busyId === item.id} onChange={() => void toggle(item)} className="size-4 accent-tendi-teal" />
                    {item.is_active ? 'Ativa' : 'Pausada'}
                  </label>
                  <button type="button" onClick={() => void remove(item)} disabled={busyId === item.id} aria-label={`Apagar automação "${item.keyword}"`} className="text-rose-600 hover:text-rose-700 disabled:opacity-40">
                    {busyId === item.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                  </button>
                </div>
              )}
            </li>
          ))}
          {items.length === 0 && <li className="rounded-xl border border-dashed border-tendi-line p-3 text-xs text-slate-400">Nenhuma automação criada ainda.</li>}
        </ul>
      )}

      {canManage && (
        <div className="mt-5 grid gap-3 rounded-xl border border-tendi-line bg-[#FBFCFE] p-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ig-automation-keyword" className={labelClass}>Palavra-chave</label>
            <input id="ig-automation-keyword" value={keyword} maxLength={MAX_KEYWORD_LENGTH} disabled={saving} onChange={event => setKeyword(event.target.value)} placeholder="QUERO" className={fieldClass} />
            <p className="mt-1.5 text-xs leading-5 text-slate-500">Precisa aparecer como palavra inteira no comentário (maiúscula/minúscula e acento não importam).</p>
          </div>
          <div>
            <label htmlFor="ig-automation-reply" className={labelClass}>Mensagem no direct</label>
            <textarea id="ig-automation-reply" value={replyText} maxLength={MAX_REPLY_LENGTH} rows={3} disabled={saving} onChange={event => setReplyText(event.target.value)} placeholder="Oi {nome}! Aqui está o link que você pediu: ..." className={`${fieldClass} resize-y leading-6`} />
            <p className="mt-1.5 text-xs leading-5 text-slate-500">Use <code className="rounded bg-slate-100 px-1">{'{nome}'}</code> pra chamar quem comentou pelo usuário do Instagram (ex.: &quot;Oi {'{nome}'}!&quot; vira &quot;Oi joaosilva!&quot;). Emoji pode colar direto no texto.</p>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="ig-automation-comment-reply" className={labelClass}>Resposta pública no comentário (opcional)</label>
            <input id="ig-automation-comment-reply" value={commentReplyText} maxLength={MAX_COMMENT_REPLY_LENGTH} disabled={saving} onChange={event => setCommentReplyText(event.target.value)} placeholder="Enviei no seu direct, {nome}! 📩" className={fieldClass} />
            <p className="mt-1.5 text-xs leading-5 text-slate-500">Some junto com o direct, visível pra qualquer um na publicação — pra quem comentou não achar que foi ignorado. Também aceita <code className="rounded bg-slate-100 px-1">{'{nome}'}</code>. Deixe em branco pra responder só no direct.</p>
          </div>

          <div className="sm:col-span-2">
            <p className={labelClass}>Vale para</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={saving} onClick={() => setScope('all')} className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${scope === 'all' ? 'border-tendi-teal bg-tendi-teal/10 text-tendi-teal' : 'border-slate-300 text-slate-600'}`}>Qualquer publicação</button>
              <button type="button" disabled={saving} onClick={() => void choosePost()} className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${scope === 'post' ? 'border-tendi-teal bg-tendi-teal/10 text-tendi-teal' : 'border-slate-300 text-slate-600'}`}>Uma publicação específica</button>
            </div>

            {scope === 'post' && (
              <div className="mt-3">
                {loadingMedia ? (
                  <p className="flex items-center gap-2 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" />Carregando publicações…</p>
                ) : mediaError ? (
                  <p className="text-xs text-rose-600">{mediaError}</p>
                ) : media && media.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhuma publicação encontrada nesta conta.</p>
                ) : media ? (
                  <div className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto rounded-lg border border-tendi-line p-2 sm:grid-cols-6">
                    {media.map(item => (
                      <button key={item.id} type="button" disabled={saving} onClick={() => setSelectedMedia(item)} title={mediaLabel(item)}
                        className={`relative aspect-square overflow-hidden rounded-lg border-2 ${selectedMedia?.id === item.id ? 'border-tendi-teal' : 'border-transparent'}`}>
                        {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt={mediaLabel(item)} className="size-full object-cover" /> : <span className="flex size-full items-center justify-center bg-tendi-mist text-tendi-indigo"><Images size={16} /></span>}
                      </button>
                    ))}
                  </div>
                ) : null}
                {selectedMedia && <p className="mt-2 text-xs text-slate-500">Selecionada: {mediaLabel(selectedMedia)}</p>}
              </div>
            )}
          </div>

          <div className="sm:col-span-2">
            <button type="button" disabled={saving || !keyword.trim() || !replyText.trim() || (scope === 'post' && !selectedMedia)} onClick={() => void create()} className="td-btn td-btn-teal min-h-11 justify-center disabled:opacity-40">
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Criar automação
            </button>
          </div>
        </div>
      )}
      {!canManage && <p className="mt-4 text-xs text-slate-400">Somente dono ou administrador cria ou altera automações.</p>}
      </>)}
    </section>
  );
}
