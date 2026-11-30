'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import type { PublicOffer } from '@/lib/marketing-offers';

function hasSeen(offer: PublicOffer) {
  try {
    if (offer.frequency === 'session') return sessionStorage.getItem('tendi-offer:' + offer.id) === 'seen';
    if (offer.frequency === 'day') return Date.now() - Number(localStorage.getItem('tendi-offer:' + offer.id)) < 86_400_000;
  } catch { /* The popup still works with storage disabled. */ }
  return false;
}

function markSeen(offer: PublicOffer) {
  try {
    if (offer.frequency === 'session') sessionStorage.setItem('tendi-offer:' + offer.id, 'seen');
    if (offer.frequency === 'day') localStorage.setItem('tendi-offer:' + offer.id, String(Date.now()));
  } catch { /* The popup still works with storage disabled. */ }
}

export function OfferPopup({ offer, onClose, preview = false }: { offer: PublicOffer; onClose: () => void; preview?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <dialog ref={ref} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      aria-labelledby="offer-title" className={`w-[calc(100%_-_2rem)] max-w-md overflow-auto rounded-2xl p-0 shadow-2xl backdrop:bg-[#15142E]/70 ${offer.theme === 'dark' ? 'bg-[#25234A] text-white' : 'bg-white text-[#25275B]'}`}>
      <div className="relative">
        <button type="button" aria-label="Fechar oferta" onClick={onClose} className="absolute right-3 top-3 grid size-10 place-items-center rounded-full bg-white text-[#25275B] shadow ring-1 ring-[#25275B]/10">
          <X size={20} aria-hidden="true" />
        </button>
        {offer.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={offer.imageUrl} alt="" referrerPolicy="no-referrer" className="aspect-[2/1] w-full object-cover" />
        )}
        <div className="px-6 pb-6 pt-14 sm:px-8">
          <h2 id="offer-title" className="text-2xl font-bold tracking-tight">{offer.title}</h2>
          <p className="mt-3 whitespace-pre-line text-sm leading-6 opacity-90">{offer.description}</p>
          <a href={preview ? '#' : offer.ctaUrl} onClick={preview ? event => event.preventDefault() : undefined} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#004751] px-4 py-2 text-sm font-bold text-white hover:bg-[#003943]">
            {offer.ctaLabel}<ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </dialog>
  );
}

export function HomepageOffers() {
  const [offer, setOffer] = useState<PublicOffer | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let expiration: number | undefined;
    const mobile = window.matchMedia('(max-width: 767px)');
    const matchesDevice = (offer: PublicOffer) => offer.device === 'all' || (offer.device === 'mobile') === mobile.matches;

    fetch('/api/marketing/ofertas', { signal: controller.signal })
      .then(response => response.ok ? response.json() : { offers: [] })
      .then(({ offers }: { offers: PublicOffer[] }) => {
        if (controller.signal.aborted) return;
        const candidate = offers.find(item => matchesDevice(item) && !hasSeen(item));
        if (!candidate) return;
        timer = window.setTimeout(() => {
          const remaining = candidate.endsAt ? Date.parse(candidate.endsAt) - Date.now() : Infinity;
          if (remaining <= 0 || !matchesDevice(candidate) || hasSeen(candidate)) return;
          markSeen(candidate);
          setOffer(candidate);
          if (remaining <= 2_147_483_647) expiration = window.setTimeout(() => setOffer(null), remaining);
        }, candidate.delay * 1000);
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiration);
    };
  }, []);

  return offer ? <OfferPopup offer={offer} onClose={() => setOffer(null)} /> : null;
}
