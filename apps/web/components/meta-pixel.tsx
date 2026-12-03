'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';

/** Pixel da Meta (anúncios). O ID é público: vai no código de qualquer site que usa o pixel. */
export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || '1753888983180222';

type Fbq = (...args: unknown[]) => void;

/** Envia um evento padrão da Meta (ex.: CompleteRegistration). Sem pixel carregado, não faz nada. */
export function trackMeta(event: string, params?: Record<string, unknown>) {
  const fbq = typeof window === 'undefined' ? undefined : (window as unknown as { fbq?: Fbq }).fbq;
  if (fbq) fbq('track', event, params);
}

/**
 * Carrega o pixel e conta um PageView por página. Só no site público e no cadastro: o painel
 * (Inbox, CRM etc.) tem dados dos clientes e não deve ser rastreado.
 */
export function MetaPixel() {
  const pathname = usePathname();
  const first = useRef(true);

  // O script já conta o PageView da primeira página; nas trocas de página do Next (sem recarregar), conta aqui.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    trackMeta('PageView');
  }, [pathname]);

  return <>
    <Script id="meta-pixel" strategy="afterInteractive">{`
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${META_PIXEL_ID}');
fbq('track','PageView');`}</Script>
    {/* eslint-disable-next-line @next/next/no-img-element -- pixel de rastreio sem JavaScript, não é imagem de conteúdo */}
    <noscript><img height="1" width="1" style={{ display: 'none' }} alt="" src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`} /></noscript>
  </>;
}
