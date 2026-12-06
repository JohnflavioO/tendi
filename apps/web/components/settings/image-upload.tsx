'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { notifyToast } from '@/lib/toast';

export function ImageUpload({ bucket, folder, value, onSaved, onRemoved, label, fit = 'cover' }: {
  bucket: 'brand-assets' | 'profile-avatars'; folder: string; value?: string | null;
  onRemoved?: () => Promise<void>;
  onSaved: (url: string) => Promise<void>; label: string; fit?: 'cover' | 'contain';
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <div className="flex flex-wrap items-center gap-3">
    {value ? <img src={value} alt={label} className={`size-14 ${fit === 'contain' ? 'object-contain' : 'rounded-xl object-cover'}`} /> : <span className="flex size-14 items-center justify-center rounded-xl bg-tendi-haze text-xs text-slate-500">Sem foto</span>}
    <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-tendi-line px-3 py-2 focus-within:ring-2 focus-within:ring-tendi-teal text-xs font-semibold text-tendi-indigo">
      {busy ? 'Enviando...' : label}
      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={async e => {
        const file = e.target.files?.[0]; if (!file) return;
        setError('');
        if (file.size > 1048576 || !['image/png','image/jpeg','image/webp'].includes(file.type)) {
          setError('Use PNG, JPG ou WebP de até 1 MB.'); notifyToast('Use PNG, JPG ou WebP de até 1 MB.', 'error'); return;
        }
        setBusy(true);
        try {
          const supabase = createClient();
          const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
          const path = `${folder}/${crypto.randomUUID()}.${ext}`;
          const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type });
          if (uploadError) throw uploadError;
          const { data } = supabase.storage.from(bucket).getPublicUrl(path);
          await onSaved(data.publicUrl);
          notifyToast('Imagem atualizada com sucesso.');
        } catch (err) {
          const message = err instanceof Error && err.message ? err.message : 'Não foi possível salvar a imagem.';
          setError(message);
          notifyToast(message, 'error');
        }
        finally { setBusy(false); e.target.value = ''; }
      }} />
    </label>
    {value && onRemoved && (
      <button type="button" disabled={busy} className="td-btn td-btn-secondary min-h-11" onClick={async () => {
        setBusy(true);
        setError('');
        try {
          await onRemoved();
          notifyToast('Imagem removida com sucesso.');
        } catch (err) {
          const message = err instanceof Error && err.message ? err.message : 'Não foi possível remover a imagem.';
          setError(message);
          notifyToast(message, 'error');
        } finally {
          setBusy(false);
        }
      }}>Remover foto</button>
    )}
    {error && <span role="alert" className="text-xs text-rose-600">{error}</span>}
  </div>;
}
