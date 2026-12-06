'use client';

import { useMemo, useState } from 'react';
import { Award, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { notifyToast } from '@/lib/toast';
import { LOYALTY_POINTS_OPTIONS, MAX_SERVICE_POINTS, normalizeLoyaltySettings } from '@/lib/loyalty';
import { fieldClass, labelClass, type AgendaOrganization, type Service } from '@/components/agenda/types';

/** Fidelidade por pontos: liga/desliga e quantos pontos o cliente ganha por atendimento concluído. */
export function LoyaltySettingsCard({ organization, services, canManage, customerLabel, onChanged }: {
  organization: AgendaOrganization;
  services: Service[];
  canManage: boolean;
  customerLabel: string;
  onChanged: () => Promise<void> | void;
}) {
  const supabase = useMemo(() => createClient() as any, []);
  const saved = normalizeLoyaltySettings(organization.agenda_settings);
  const [enabled, setEnabled] = useState(saved.enabled);
  const [pointsPerVisit, setPointsPerVisit] = useState(saved.pointsPerVisit);
  const [servicePoints, setServicePoints] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(saved.servicePoints).map(([id, points]) => [id, String(points)])));
  const configuredPoints = Object.fromEntries(
    services.filter(service => servicePoints[service.id]).map(service => [service.id, Number(servicePoints[service.id])])
  );
  const invalid = Object.values(configuredPoints).some(points => !Number.isInteger(points) || points < 0 || points > MAX_SERVICE_POINTS);
  const servicePointsChanged = services.some(service => configuredPoints[service.id] !== saved.servicePoints[service.id]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = enabled !== saved.enabled || pointsPerVisit !== saved.pointsPerVisit || servicePointsChanged;

  async function save() {
    if (invalid || !canManage || saving) return;
    setSaving(true);
    setMessage(null);
    const current = organization.agenda_settings && typeof organization.agenda_settings === 'object' && !Array.isArray(organization.agenda_settings)
      ? (organization.agenda_settings as Record<string, unknown>)
      : {};
    const next = { ...current, loyalty: { enabled, pointsPerVisit, servicePoints: configuredPoints } };
    const { data, error } = await supabase.from('organizations').update({ agenda_settings: next }).eq('id', organization.id).select('id');
    setSaving(false);
    if (error) { setMessage({ ok: false, text: `Não foi possível salvar: ${error.message}` }); notifyToast(error.message, 'error'); return; }
    if (!(data ?? []).length) { const message = 'Só o dono ou um administrador pode alterar a fidelidade.'; setMessage({ ok: false, text: message }); notifyToast(message, 'error'); return; }
    await onChanged();
    setMessage({ ok: true, text: enabled ? 'Fidelidade ligada. Marcar um atendimento como "Atendido" já credita os pontos.' : 'Fidelidade desligada.' });
    notifyToast(enabled ? 'Fidelidade ligada com sucesso.' : 'Fidelidade desligada com sucesso.');
  }

  return (
    <section id="agenda-loyalty" aria-labelledby="agenda-loyalty-title" tabIndex={-1} className="td-card min-w-0 scroll-mt-24 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="td-icon td-icon-magenta"><Award size={18} /></span>
          <div>
            <h2 id="agenda-loyalty-title" className="td-title text-base">Fidelidade por pontos</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-500">Quando a equipe marca um atendimento como &quot;Atendido&quot;, o {customerLabel === 'Paciente' ? 'paciente' : 'cliente'} ganha pontos automaticamente. Nunca credita duas vezes o mesmo atendimento.</p>
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" role="switch" aria-checked={enabled} checked={enabled} disabled={!canManage || saving} onChange={event => setEnabled(event.target.checked)} className="size-4 accent-tendi-teal" />
          {enabled ? 'Ligado' : 'Desligado'}
        </label>
      </div>

      <div className="mt-5 max-w-xs">
        <label htmlFor="loyalty-points" className={labelClass}>Pontos padrão</label>
        <select id="loyalty-points" value={pointsPerVisit} disabled={!canManage || saving} onChange={event => setPointsPerVisit(Number(event.target.value))} className="td-input">
          {LOYALTY_POINTS_OPTIONS.map(points => <option key={points} value={points}>{points} pontos</option>)}
        </select>
      </div>

      <div className="mt-5">
        <h3 className="text-sm font-semibold text-tendi-navy">Pontos por serviço</h3>
        <p id="loyalty-service-help" className="mt-1 text-sm text-slate-600">Deixe em branco para usar os pontos padrão ou use 0 para um serviço que não pontua.</p>
        <ul className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 px-3">
          {services.map(service => (
            <li key={service.id} className="flex items-center justify-between gap-3 py-3">
              <label htmlFor={`loyalty-service-${service.id}`} className="min-w-0 break-words text-sm font-semibold text-tendi-navy">
                {service.name}
                {!service.is_active && <span className="block text-xs font-normal text-slate-600">Inativo</span>}
              </label>
              <input id={`loyalty-service-${service.id}`} aria-describedby="loyalty-service-help" type="number"
                min={0} max={MAX_SERVICE_POINTS} step={1} placeholder={String(pointsPerVisit)}
                className={`${fieldClass} !w-24 shrink-0`} disabled={!canManage || saving}
                value={servicePoints[service.id] ?? ''}
                onChange={event => setServicePoints(current => ({ ...current, [service.id]: event.target.value }))} />
            </li>
          ))}
          {!services.length && <li className="py-3 text-sm text-slate-600">Cadastre um serviço para definir a pontuação.</li>}
        </ul>
      </div>
      {invalid && <p role="alert" className="mt-3 text-sm text-red-700">Informe pontos inteiros de 0 a {MAX_SERVICE_POINTS}.</p>}
      {message && <p role={message.ok ? 'status' : 'alert'} className={`mt-4 rounded-xl px-4 py-3 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
      <div className="mt-4 flex items-center gap-3">
        <button type="button" disabled={!canManage || saving || !dirty || invalid} onClick={() => void save()} className="td-btn td-btn-teal disabled:opacity-40">{saving && <Loader2 size={15} className="animate-spin" />}Salvar fidelidade</button>
        {!canManage && <p className="text-xs text-slate-400">Somente dono ou administrador altera a fidelidade.</p>}
      </div>
    </section>
  );
}
