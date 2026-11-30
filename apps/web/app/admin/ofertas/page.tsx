'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { OfferPopup } from '@/components/marketing/offer-popup';
import { isOfferDestination, type MarketingOffer } from '@/lib/marketing-offers';

const blankOffer: MarketingOffer = {
  id: '', name: '', title: '', description: '', ctaLabel: 'Conhecer a oferta', ctaUrl: '/#planos',
  imageUrl: '', enabled: false, startsAt: null, endsAt: null, delay: 5,
  frequency: 'session', device: 'all', priority: 0, theme: 'light',
};

const fieldClass = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-50';

function localDate(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function offerStatus(offer: MarketingOffer) {
  if (!offer.enabled) return 'Desativada';
  const now = Date.now();
  if (offer.startsAt && Date.parse(offer.startsAt) > now) return 'Agendada';
  if (offer.endsAt && Date.parse(offer.endsAt) <= now) return 'Encerrada';
  return 'Ativa';
}

export default function OffersPage() {
  const [offers, setOffers] = useState<MarketingOffer[] | null>(null);
  const [draft, setDraft] = useState(blankOffer);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/ofertas', { signal: controller.signal })
      .then(async response => {
        if (response.status === 401) { window.location.assign('/login'); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setOffers(result.offers);
      })
      .catch(error => { if (!controller.signal.aborted) setError(error.message || 'Não foi possível carregar as ofertas.'); });
    return () => controller.abort();
  }, []);

  function update<K extends keyof MarketingOffer>(key: K, value: MarketingOffer[K]) {
    setSaved(false);
    setDraft(current => ({ ...current, [key]: value }));
  }

  function select(offer: MarketingOffer) {
    setDraft(offer);
    setError('');
    setSaved(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);
    const candidate = { ...draft, id: draft.id || crypto.randomUUID() };
    setDraft(candidate);
    try {
      const response = await fetch('/api/admin/ofertas', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(candidate),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const offer: MarketingOffer = result.offer;
      setOffers(current => [...(current ?? []).filter(item => item.id !== offer.id), offer]
        .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id)));
      setDraft(offer);
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Não foi possível salvar a oferta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminShell title="Ofertas no site" description="Crie e agende popups para a página inicial do TendiDesk.">
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!offers && !error && <p role="status">Carregando ofertas…</p>}
      {offers && <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="rounded-xl border bg-white p-4">
          <button type="button" className={buttonClass} onClick={() => select(blankOffer)} disabled={saving}>Nova oferta</button>
          {offers.length === 0 && <p className="mt-4 text-sm text-slate-600">Nenhuma oferta criada.</p>}
          <ul className="mt-3 space-y-1">
            {offers.map(offer => (
              <li key={offer.id}>
                <button type="button" onClick={() => select(offer)} aria-pressed={draft.id === offer.id} disabled={saving}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 ${draft.id === offer.id ? 'bg-slate-100' : ''}`}>
                  <span className="block break-words font-semibold">{offer.name}</span>
                  <span className="text-xs text-slate-600">{offerStatus(offer)}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <form onSubmit={save} className="space-y-5 rounded-xl border bg-white p-5">
          <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-bold text-[#25275B]">Conteúdo</legend>
            <label>Nome interno<input required maxLength={100} className={fieldClass} value={draft.name} onChange={event => update('name', event.target.value)} /></label>
            <label>Título<input required maxLength={100} className={fieldClass} value={draft.title} onChange={event => update('title', event.target.value)} /></label>
            <label className="sm:col-span-2">Descrição<textarea required maxLength={500} rows={4} className={fieldClass} value={draft.description} onChange={event => update('description', event.target.value)} /></label>
            <label>Texto do botão<input required maxLength={40} className={fieldClass} value={draft.ctaLabel} onChange={event => update('ctaLabel', event.target.value)} /></label>
            <label>Destino do botão<input required maxLength={500} className={fieldClass} value={draft.ctaUrl} onChange={event => update('ctaUrl', event.target.value)} placeholder="/#planos ou https://…" /></label>
            <label>Imagem opcional<input maxLength={500} className={fieldClass} value={draft.imageUrl} onChange={event => update('imageUrl', event.target.value)} placeholder="https://…" /></label>
            <label>Tema<select className={fieldClass} value={draft.theme} onChange={event => update('theme', event.target.value as MarketingOffer['theme'])}><option value="light">Claro</option><option value="dark">Escuro</option></select></label>
          </fieldset>
          <fieldset disabled={saving} className="grid gap-4 border-t pt-3 sm:grid-cols-2">
            <legend className="pr-3 font-bold text-[#25275B]">Exibição</legend>
            <p className="text-sm text-slate-600 sm:col-span-2">Datas no fuso horário do seu dispositivo. Deixe início ou fim em branco para dispensar esse limite.</p>
            {([['startsAt', 'Início'], ['endsAt', 'Fim']] as const).map(([key, label]) => (
              <label key={key}>{label}<input type="datetime-local" className={fieldClass} value={localDate(draft[key])} onChange={event => update(key, event.target.value ? new Date(event.target.value).toISOString() : null)} /></label>
            ))}
            {([['delay', 'Atraso em segundos', 120], ['priority', 'Prioridade', 100]] as const).map(([key, label, max]) => (
              <label key={key}>{label}<input required type="number" min={0} max={max} className={fieldClass} value={draft[key]} onChange={event => update(key, Number(event.target.value))} /></label>
            ))}
            <label>Frequência<select className={fieldClass} value={draft.frequency} onChange={event => update('frequency', event.target.value as MarketingOffer['frequency'])}><option value="session">Uma vez por sessão</option><option value="day">Uma vez a cada 24 horas</option><option value="always">A cada visita à home</option></select></label>
            <label>Dispositivo<select className={fieldClass} value={draft.device} onChange={event => update('device', event.target.value as MarketingOffer['device'])}><option value="all">Todos</option><option value="mobile">Celular</option><option value="desktop">Tablet e desktop</option></select></label>
            <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={draft.enabled} onChange={event => update('enabled', event.target.checked)} /> Ativar campanha</label>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className="rounded-lg bg-[#004751] px-4 py-2 text-sm font-bold text-white disabled:opacity-60">{saving ? 'Salvando…' : 'Salvar oferta'}</button>
            <button type="button" disabled={saving} className={buttonClass} onClick={() => setPreview(true)}>Prévia</button>
            {saved && <p role="status" className="text-sm text-emerald-800">Oferta salva.</p>}
          </div>
        </form>
      </div>}
      {preview && <OfferPopup offer={{ ...draft, imageUrl: isOfferDestination(draft.imageUrl) ? draft.imageUrl : '' }} preview onClose={() => setPreview(false)} />}
    </AdminShell>
  );
}
