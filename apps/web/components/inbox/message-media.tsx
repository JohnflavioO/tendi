'use client';

import { useEffect, useState } from 'react';
import { FileText, ImageOff, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { MEDIA_BUCKET } from '@/lib/inbox-attachments';
import { AudioPlayer } from '@/components/inbox/audio-player';
import { MEDIA_LABEL, safeMediaUrl } from '@/lib/inbox-utils';
import { resolveMediaSource, type MediaSource } from '@/lib/inbox-media';
import { textBlocks, withoutOptionLines } from '@/lib/inbox-text';

type MediaMessage = { message_type: string; body: string | null; payload: Record<string, unknown> | null };

const textClass = 'whitespace-pre-wrap text-[15px] leading-[1.55] md:text-base';

// Links assinados do Storage valem 1 h; guardamos por 50 min para não pedir de novo a cada renderização.
const signedCache = new Map<string, { url: string; expiresAt: number }>();

/** Mídia enviada pela equipe fica no Storage privado: gera um link temporário para exibir. */
function useSignedMediaUrl(path: string | null): { url: string | null; loading: boolean } {
  const [state, setState] = useState<{ url: string | null; loading: boolean }>({ url: null, loading: Boolean(path) });
  useEffect(() => {
    if (!path) { setState({ url: null, loading: false }); return; }
    const cached = signedCache.get(path);
    if (cached && cached.expiresAt > Date.now()) { setState({ url: cached.url, loading: false }); return; }
    let active = true;
    setState({ url: null, loading: true });
    void (createClient() as any).storage.from(MEDIA_BUCKET).createSignedUrl(path, 3600).then(({ data, error }: any) => {
      if (!active) return;
      const url = !error && typeof data?.signedUrl === 'string' ? safeMediaUrl(data.signedUrl) : null;
      if (url) signedCache.set(path, { url, expiresAt: Date.now() + 50 * 60 * 1000 });
      setState({ url, loading: false });
    });
    return () => { active = false; };
  }, [path]);
  return state;
}

/** Link para exibir a mídia de uma mensagem (externo da D-API ou temporário do Storage). */
export function useMessageMedia(message: MediaMessage | null): { source: MediaSource | null; url: string | null; loading: boolean } {
  const source = message ? resolveMediaSource(message) : null;
  const signed = useSignedMediaUrl(source?.storagePath ?? null);
  return { source, url: source?.url ?? signed.url, loading: signed.loading };
}

/**
 * Conteúdo de uma mensagem: mídia (imagem, vídeo, áudio, documento, figurinha) e/ou texto.
 * O link da mídia vem do webhook da D-API (payload.media_url) e só é usado se for http(s).
 * `onOpenImage` abre a imagem no visualizador da própria conversa.
 */
export function MessageMedia({ message, onOpenImage }: { message: MediaMessage; onOpenImage?: () => void }) {
  const [failed, setFailed] = useState(false);
  const { source, url, loading } = useMessageMedia(message);
  const kind = source?.kind ?? null;
  const filename = source?.filename ?? null;
  const caption = message.body && message.body.trim() ? message.body : null;

  let media: React.ReactNode = null;
  if (kind) {
    if (loading && !url) {
      media = <p className="mb-1 flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2 text-xs opacity-80"><Loader2 size={14} className="animate-spin" />Carregando {MEDIA_LABEL[kind].toLowerCase()}…</p>;
    } else if (!url || failed) {
      media = <p className="mb-1 flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2 text-xs opacity-80"><ImageOff size={14} />{MEDIA_LABEL[kind]} indisponível</p>;
    } else if (kind === 'image' || kind === 'sticker') {
      const image = <img src={url} alt={caption ?? MEDIA_LABEL[kind]} loading="lazy" onError={() => setFailed(true)} className={kind === 'sticker' ? 'max-h-40 w-auto' : 'max-h-72 w-auto max-w-full rounded-xl object-cover'} />;
      media = onOpenImage
        ? <button type="button" onClick={onOpenImage} aria-label={`Ampliar ${MEDIA_LABEL[kind].toLowerCase()}`} title="Clique para ampliar" className="mb-1 block cursor-zoom-in rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#CB0A9F]">{image}</button>
        : <a href={url} target="_blank" rel="noreferrer noopener" className="mb-1 block">{image}</a>;
    } else if (kind === 'video') {
      media = <video controls preload="metadata" src={url} onError={() => setFailed(true)} className="mb-1 max-h-72 w-full max-w-sm rounded-xl" />;
    } else if (kind === 'audio') {
      media = <AudioPlayer src={url} onError={() => setFailed(true)} />;
    } else {
      media = <a href={url} target="_blank" rel="noreferrer noopener" className="mb-1 flex items-center gap-3 rounded-xl bg-black/5 px-3 py-2.5 text-xs font-semibold hover:bg-black/10"><FileText size={18} className="shrink-0" /><span className="min-w-0 truncate">{filename ?? 'Documento'}</span><span className="ml-auto shrink-0 text-[10px] font-medium opacity-70">Abrir</span></a>;
    }
  }

  const buttons = message.message_type === 'interactive' ? interactiveButtonTitles(message.payload) : null;
  const rawText = caption ?? (kind ? null : `[${message.message_type}]`);
  // Com botões, a pergunta fica no texto e as opções só nos botões (sem repetir a lista embaixo).
  const text = rawText && buttons ? withoutOptionLines(rawText, buttons) : rawText;
  const blocks = text ? textBlocks(text) : [];
  return <>
    {media}
    {blocks.length > 0 && <div className="space-y-2.5">{blocks.map((block, index) => <p key={index} className={textClass}>{block}</p>)}</div>}
    {buttons && <div className="mt-3.5 flex flex-col gap-2 border-t border-current/15 pt-3">{buttons.map((title, index) => <span key={index} className="block rounded-xl bg-white/15 px-4 py-2.5 text-center text-[14.5px] font-semibold leading-snug ring-1 ring-inset ring-white/30">{title}</span>)}</div>}
  </>;
}

/** Títulos dos botões nativos enviados (payload.interactive.buttons), só para exibir o que o cliente viu. */
function interactiveButtonTitles(payload: Record<string, unknown> | null): string[] | null {
  const interactive = payload?.interactive as { buttons?: Array<{ title?: unknown }> } | undefined;
  if (!interactive || !Array.isArray(interactive.buttons)) return null;
  const titles = interactive.buttons.map(button => (typeof button?.title === 'string' ? button.title : '')).filter(Boolean);
  return titles.length ? titles : null;
}
