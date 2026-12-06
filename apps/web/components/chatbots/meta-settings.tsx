'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CircleCheck, CircleX, Facebook, Instagram, Loader2, Stethoscope, Unplug } from 'lucide-react';
import { notifyToast } from '@/lib/toast';

type Connection = { id: string; channel: string; display_name: string; status: string };
type MetaPage = { id: string; name: string };

const ERROR_LABEL: Record<string, string> = {
  cancelado: 'Login cancelado na Meta.',
  estado_invalido: 'A confirmação da Meta não bateu. Tente conectar de novo.',
  sessao_expirada: 'A sessão com a Meta expirou. Tente conectar de novo.',
  falha_na_troca_de_token: 'A Meta não concluiu o login. Tente de novo em instantes.',
  falha_na_conexao: 'A conta foi encontrada, mas não foi possível salvar a conexão. Tente de novo.',
  sem_conta_instagram: 'A Meta não liberou nenhuma conta do Instagram ligada a uma Página do Facebook. Na janela da Meta, marque a conta do Instagram e também a Página do Facebook dela.',
  falha_ao_ler_conta: 'A Meta autorizou, mas não deixou ler a conta do Instagram.',
  servidor_sem_credenciais: 'O servidor está sem credenciais do banco no momento.',
};

function cleanUrl(params: string[]) {
  const url = new URL(window.location.href);
  params.forEach(param => url.searchParams.delete(param));
  window.history.replaceState({}, '', url.toString());
}

/**
 * Canal "Conexões" > Instagram e Messenger. Dois botões porque são duas conexões independentes
 * (cada uma pode estar configurada sem a outra), mas hoje os dois entram pelo mesmo Login do
 * Facebook para Empresas — o Instagram usa uma Configuração de login própria (config_id) em vez
 * de pedir permissões soltas.
 */
export function MetaConnectionCard({ organizationId, connections, canManage, onChanged }: {
  organizationId: string;
  connections: Connection[];
  canManage: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const [configured, setConfigured] = useState<{ messenger: boolean; instagram: boolean } | null>(null);
  const [step, setStep] = useState<'idle' | 'choose'>('idle');
  const [pages, setPages] = useState<MetaPage[] | null>(null);
  const [pagesDiagnostic, setPagesDiagnostic] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkSteps, setCheckSteps] = useState<Array<{ label: string; ok: boolean; detail: string }> | null>(null);

  useEffect(() => {
    fetch('/api/meta/status').then(response => response.json())
      .then(data => setConfigured({ messenger: Boolean(data.messengerConfigured), instagram: Boolean(data.instagramConfigured) }))
      .catch(() => setConfigured({ messenger: false, instagram: false }));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const metaError = params.get('metaError');
    const igError = params.get('igError');
    const metaStep = params.get('metaStep');
    const igConnected = params.get('igConnected');
    if (metaError) { const message = ERROR_LABEL[metaError] ?? 'Não foi possível conectar o Messenger.'; setError(message); notifyToast(message, 'error'); cleanUrl(['metaError']); }
    if (igError) {
      const detail = params.get('igDetail');
      const message = `${ERROR_LABEL[igError] ?? 'Não foi possível conectar o Instagram.'}${detail ? ` (Meta: ${detail})` : ''}`;
      setError(message);
      notifyToast(message, 'error');
      cleanUrl(['igError', 'igDetail']);
    }
    if (igConnected) { const message = igConnected === '1' ? 'Instagram conectado.' : `Instagram conectado: @${igConnected}.`; setNotice(message); notifyToast(message); cleanUrl(['igConnected']); void onChanged(); }
    if (params.get('igWarning') === 'webhook') { const message = 'Instagram conectado, mas a Meta não aceitou inscrever a Página para receber mensagens. Desconecte e conecte de novo.'; setError(message); notifyToast(message, 'error'); cleanUrl(['igWarning']); }
    if (metaStep === 'choose') {
      setStep('choose');
      cleanUrl(['metaStep']);
      fetch('/api/meta/pages').then(response => response.json()).then(data => {
        if (data.error) { setError(data.error); notifyToast(data.error, 'error'); setStep('idle'); return; }
        setPages(data.pages ?? []);
        setPagesDiagnostic(typeof data.diagnostic === 'string' ? data.diagnostic : null);
      }).catch(() => { const message = 'Não foi possível listar as páginas do Facebook.'; setError(message); notifyToast(message, 'error'); setStep('idle'); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const messenger = useMemo(() => connections.find(item => item.channel === 'messenger'), [connections]);
  const instagram = useMemo(() => connections.find(item => item.channel === 'instagram'), [connections]);

  async function connectPage(pageId: string) {
    setBusy(pageId);
    setError('');
    const response = await fetch('/api/meta/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId, pageId }) }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setBusy('');
    if (!response?.ok) { const message = typeof payload.error === 'string' ? payload.error : 'Não foi possível conectar.'; setError(message); notifyToast(message, 'error'); return; }
    setStep('idle');
    setPages(null);
    setNotice(`Messenger conectado: ${payload.pageName}.`);
    notifyToast(`Messenger conectado: ${payload.pageName}.`);
    await onChanged();
  }

  async function checkInstagram() {
    setChecking(true);
    setCheckSteps(null);
    const response = await fetch('/api/meta/instagram/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId }) }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setChecking(false);
    if (!response?.ok) { const message = typeof payload.error === 'string' ? payload.error : 'Não foi possível verificar.'; setError(message); notifyToast(message, 'error'); return; }
    setCheckSteps(Array.isArray(payload.steps) ? payload.steps : []);
    notifyToast('Verificação do Instagram concluída.');
  }

  async function disconnect(connectionId: string) {
    if (!window.confirm('Desconectar este canal da Meta?')) return;
    setBusy(connectionId);
    const response = await fetch('/api/meta/disconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ connectionId }) }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setBusy('');
    if (!response?.ok) { const message = typeof payload.error === 'string' ? payload.error : 'Não foi possível desconectar.'; setError(message); notifyToast(message, 'error'); return; }
    notifyToast('Canal desconectado com sucesso.');
    await onChanged();
  }

  const card = 'td-card p-5 md:p-6';
  const statusTag = (status: string) => status === 'connected'
    ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">Conectado</span>
    : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">Não conectado</span>;

  return (
    <section className={card}>
      <div className="flex items-start gap-4">
        <span className="rounded-2xl bg-tendi-mist p-4 text-tendi-indigo"><Instagram size={22} /></span>
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-tendi-navy">Instagram e Messenger</h2>
          <p className="mt-1 text-xs text-slate-500">São dois cadastros separados pela própria Meta, cada um com seu login: o Messenger pela página do Facebook, o Instagram direto pela conta.</p>
        </div>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700">{notice}</p>}

      {configured === null ? (
        <p className="mt-5 flex items-center gap-2 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" />Verificando configuração…</p>
      ) : step === 'choose' ? (
        <div className="mt-5 rounded-2xl border border-tendi-line bg-[#FBFCFE] p-4">
          <p className="text-xs font-bold text-tendi-navy">Escolha a página do Facebook (Messenger)</p>
          {pages === null ? <p className="mt-3 flex items-center gap-2 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" />Carregando páginas…</p>
            : pages.length === 0 ? <div className="mt-3 text-xs text-slate-500"><p>Nenhuma página encontrada. Confira se a conta usada administra uma página do Facebook e se ela foi marcada na janela da Meta.</p>{pagesDiagnostic && <p className="mt-2 break-all rounded-lg bg-slate-100 p-2 font-mono text-[10.5px] text-slate-600">Resposta da Meta: {pagesDiagnostic}</p>}</div>
            : <ul className="mt-3 space-y-2">{pages.map(page => (
                <li key={page.id} className="flex items-center justify-between gap-3 rounded-xl border border-tendi-line bg-white p-3">
                  <p className="text-sm font-semibold text-tendi-navy">{page.name}</p>
                  <button type="button" onClick={() => void connectPage(page.id)} disabled={busy === page.id} className="flex items-center gap-2 rounded-lg bg-tendi-teal px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy === page.id && <Loader2 size={13} className="animate-spin" />}Conectar</button>
                </li>
              ))}</ul>}
        </div>
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-tendi-line p-3">
            <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-sm font-semibold text-tendi-navy"><Facebook size={16} />Messenger</span>{statusTag(messenger?.status ?? 'disconnected')}</div>
            {messenger?.status === 'connected' && <p className="mt-1 truncate text-[11px] text-slate-400">{messenger.display_name}</p>}
            <div className="mt-3">
              {messenger?.status === 'connected' ? (
                canManage && <button type="button" onClick={() => void disconnect(messenger.id)} disabled={busy === messenger.id} className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 hover:underline disabled:opacity-50">{busy === messenger.id ? <Loader2 size={13} className="animate-spin" /> : <Unplug size={13} />}Desconectar</button>
              ) : !configured.messenger ? (
                <p className="flex items-start gap-1.5 text-[11px] leading-4 text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Falta <code>META_APP_ID</code>/<code>META_APP_SECRET</code> no servidor.</p>
              ) : canManage && (
                <a href={`/api/meta/oauth/start?organizationId=${organizationId}`} className="inline-flex items-center gap-2 rounded-xl bg-[#1877F2] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#0E63D1]"><Facebook size={14} />Conectar com Facebook</a>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-tendi-line p-3">
            <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-sm font-semibold text-tendi-navy"><Instagram size={16} />Instagram</span>{statusTag(instagram?.status ?? 'disconnected')}</div>
            {instagram?.status === 'connected' && <p className="mt-1 truncate text-[11px] text-slate-400">{instagram.display_name}</p>}
            <div className="mt-3">
              {instagram?.status === 'connected' ? (
                canManage && <div>
                  <div className="flex flex-wrap items-center gap-4">
                    <button type="button" onClick={() => void checkInstagram()} disabled={checking} className="flex items-center gap-1.5 text-xs font-semibold text-tendi-indigo hover:underline disabled:opacity-50">{checking ? <Loader2 size={13} className="animate-spin" /> : <Stethoscope size={13} />}Verificar recebimento</button>
                    <button type="button" onClick={() => void disconnect(instagram.id)} disabled={busy === instagram.id} className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 hover:underline disabled:opacity-50">{busy === instagram.id ? <Loader2 size={13} className="animate-spin" /> : <Unplug size={13} />}Desconectar</button>
                  </div>
                  {checkSteps && <ul className="mt-3 space-y-1.5 rounded-lg bg-tendi-haze/70 p-2.5">{checkSteps.map(step => <li key={step.label} className="flex items-start gap-1.5 text-[11px] leading-4">{step.ok ? <CircleCheck size={13} className="mt-px shrink-0 text-emerald-600" /> : <CircleX size={13} className="mt-px shrink-0 text-rose-600" />}<span><b className="font-semibold text-slate-700">{step.label}:</b> <span className="break-all text-slate-500">{step.detail}</span></span></li>)}</ul>}
                </div>
              ) : !configured.instagram ? (
                <p className="flex items-start gap-1.5 text-[11px] leading-4 text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Falta <code>META_INSTAGRAM_CONFIG_ID</code> no servidor.</p>
              ) : canManage && (
                <a href={`/api/meta/instagram/oauth/start?organizationId=${organizationId}`} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-[#833AB4] via-[#E1306C] to-[#F77737] px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90"><Instagram size={14} />Conectar Instagram</a>
              )}
            </div>
          </div>
        </div>
      )}
      {configured && !configured.messenger && !configured.instagram && step !== 'choose' && (
        <p className="mt-3 text-[11px] text-slate-400">Veja o passo a passo completo em docs/meta-channels.md.</p>
      )}

      {(messenger?.status === 'connected' || instagram?.status === 'connected') && step !== 'choose' && (
        <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400"><Check size={13} className="text-emerald-600" />As mensagens recebidas entram no Inbox e a equipe responde por lá (texto, até 24 h depois da última mensagem do cliente). No Instagram, a IA atende conforme os canais marcados em Agentes de IA.</p>
      )}
    </section>
  );
}
