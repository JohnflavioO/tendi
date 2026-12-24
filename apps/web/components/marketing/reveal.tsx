'use client';

import { createElement, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

type RevealTag = 'div' | 'li' | 'article' | 'section';

/**
 * Anima a entrada do conteúdo quando ele cruza a viewport (um IntersectionObserver só, leve,
 * que desliga a observação assim que revela). O HTML do servidor sai visível: só escondemos,
 * já no navegador, o que ainda está abaixo da dobra. Assim, sem JavaScript, sem o observer ou
 * com "prefers-reduced-motion", o conteúdo aparece direto.
 */
export function Reveal({ children, delayMs = 0, className = '', as = 'div' }: { children: ReactNode; delayMs?: number; className?: string; as?: RevealTag }) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<'idle' | 'hidden' | 'shown'>('idle');

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (node.getBoundingClientRect().top < window.innerHeight) return;
    setState('hidden');
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setState('shown'); observer.disconnect(); }
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const style: CSSProperties | undefined = state === 'hidden'
    ? { opacity: 0, transform: 'translateY(24px)' }
    : state === 'shown'
      ? { transition: `opacity .7s cubic-bezier(.2,.8,.2,1) ${delayMs}ms, transform .7s cubic-bezier(.2,.8,.2,1) ${delayMs}ms` }
      : undefined;

  return createElement(as, { ref, className, style }, children);
}
