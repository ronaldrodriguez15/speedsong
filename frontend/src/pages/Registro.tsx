import { useModuleSelection } from '../contexts/ModuleSelectionContext';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CircleAlert, ClipboardList, LoaderCircle, RefreshCw, ShieldAlert } from 'lucide-react';
import { PointOfSaleSelector, useAllowedPoints } from '../components/PointOfSaleSelector';
import { api, apiError } from '../services/api';
import { getDateRange } from '../services/dateRange';

type AuditRow = { id: string; employee: string; module: string; record: string; action: string; date: string; information: string };
type AuditReport = { availability: 'available'; data: AuditRow[]; has_more: boolean; current_page: number; requested_range: { start_date: string; end_date: string }; effective_range: { start_date: string; end_date: string } | null; warning: string | null; updated_at: string }
  | { availability: 'unavailable' | 'denied'; message: string };
const actions = [{ id: 'all', label: 'Todas las acciones' }, { id: 'ADD', label: 'Creación' }, { id: 'MODIFY', label: 'Modificación' }, { id: 'DELETE', label: 'Eliminación' }, { id: 'VIEW', label: 'Consulta' }];
const dateLabel = (value: string) => value.split('-').reverse().join('/');

export function Registro() {
  const points = useAllowedPoints();
  const [selected, setSelected] = useModuleSelection<string>('point', points[0]?.id ?? '');
  const point = points.find(item => item.id === selected) ?? points[0];
  const [action, setAction] = useState('all');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: AuditReport }>();
  const [status, setStatus] = useState<{ key: string; loading: boolean; error: string }>();
  const force = useRef(false);
  const [today, setToday] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }));
  const rangeKey = JSON.stringify(getDateRange('/registro'));
  const key = `${point?.id}:${rangeKey}:${today}:${action}:${page}`;
  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!point) return;
    const controller = new AbortController();
    const refresh = force.current; force.current = false;
    setStatus({ key, loading: true, error: '' });
    api.get<AuditReport>(`/points-of-sale/${point.id}/audit`, {
      params: { ...getDateRange('/registro'), action, page, refresh: refresh ? 1 : undefined },
      signal: controller.signal, feedback: false, timeout: 30000,
    }).then(({ data }) => {
      if (!controller.signal.aborted) { setResult({ key, data }); setStatus({ key, loading: false, error: '' }); }
    }).catch(error => { if (!controller.signal.aborted) setStatus({ key, loading: false, error: apiError(error) }); });
    return () => controller.abort();
  }, [key, point?.id, action, page, attempt]);
  const visible = result?.key === key ? result.data : undefined;
  const loading = status?.key !== key || status.loading;
  const error = status?.key === key ? status.error : '';
  const refresh = () => { force.current = true; setAttempt(value => value + 1); };
  if (!point) return <div className="card p-8 text-center text-slate-500">No tienes sedes asignadas para consultar el registro.</div>;
  return <section className="card overflow-hidden">
    <PointOfSaleSelector selected={point.id} onChange={id => { setSelected(id); setPage(1); }} idPrefix="audit" />
    <div role="tabpanel" id="audit-panel" aria-labelledby={`audit-tab-${point.id}`} tabIndex={0} className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="rounded-2xl bg-indigo-50 p-3 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300"><ClipboardList size={25} /></span><div><h2 className="text-xl font-semibold">Registro de {point.name}</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Acciones registradas por el sistema de origen</p></div></div><button type="button" onClick={refresh} disabled={loading} className="btn-quiet"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} />Actualizar</button></div>
      <div role="group" aria-label="Filtrar por acción" className="flex flex-wrap gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/50">{actions.map(item => <button key={item.id} type="button" aria-pressed={action === item.id} className={action === item.id ? 'btn-primary' : 'btn-quiet'} onClick={() => { setAction(item.id); setPage(1); }}>{item.label}</button>)}</div>
      {error && <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"><CircleAlert className="mb-2" /><p className="font-semibold">No pudimos consultar el registro</p><p className="mt-2 text-sm">{error}</p>{visible && <p className="mt-2 text-sm">Se conserva la última consulta; no se pudo actualizar.</p>}<button type="button" className="btn-quiet mt-3" onClick={refresh} disabled={loading}>Reintentar</button></div>}
      {loading && !visible && <div role="status" className="space-y-4"><p className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" />Consultando acciones de {point.name}…</p><div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" /></div>}
      {visible && (visible.availability !== 'available' ? <div role="status" className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-800/50"><ShieldAlert size={38} className="mx-auto mb-3 text-amber-500" /><h3 className="text-lg font-semibold">{visible.availability === 'unavailable' ? 'Reporte no disponible en esta sede' : 'Sin permiso de consulta en la sede'}</h3><p className="mx-auto mt-3 max-w-xl text-sm text-slate-500 dark:text-slate-400">{visible.message}</p><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Este estado no significa que no existan acciones registradas.</p></div> : <>
        <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-500 dark:text-slate-400"><p>Solicitado: {dateLabel(visible.requested_range.start_date)} — {dateLabel(visible.requested_range.end_date)}</p><p role="status">{loading ? 'Actualizando…' : `Actualizado ${new Date(visible.updated_at).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit' })} · Colombia`}</p></div>
        {visible.warning && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200"><p>{visible.warning}</p>{visible.effective_range && <p className="mt-2">Período informado: {dateLabel(visible.effective_range.start_date)} — {dateLabel(visible.effective_range.end_date)}</p>}</div>}
        {visible.data.length ? <div className="space-y-3">{visible.data.map(row => <article key={row.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><span className={`inline-flex rounded-lg px-2.5 py-1 text-sm font-semibold ${row.action === 'DELETE' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300' : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'}`}>{actions.find(item => item.id === row.action)?.label ?? row.action}</span><h3 className="mt-3 break-words font-semibold">{row.employee || 'Empleado no informado'}</h3></div><div className="text-right text-sm text-slate-500 dark:text-slate-400"><p>{row.date}</p><p className="mt-1">Evento #{row.id}</p></div></div><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-slate-500 dark:text-slate-400">Módulo</dt><dd className="mt-1 break-words">{row.module || 'No informado'}</dd></div><div><dt className="text-slate-500 dark:text-slate-400">Registro afectado</dt><dd className="mt-1 break-words">{row.record || 'No informado'}</dd></div></dl><div className="mt-4 rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="text-sm font-medium">Información</p><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-500 dark:text-slate-400">{row.information || 'Sin información adicional.'}</p></div></article>)}</div> : <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center dark:border-slate-700"><ClipboardList size={38} className="mx-auto mb-3 text-slate-300" /><h3 className="font-semibold">{page > 1 ? 'No hay más eventos en esta página' : 'El reporte no devolvió eventos para esta consulta'}</h3><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Prueba otro rango de fechas o acción. Solo se muestran eventos que el sistema de origen registra y expone.</p></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800"><p className="text-slate-500 dark:text-slate-400">Página {visible.current_page} · {visible.data.length} eventos en esta página</p><div className="flex gap-2"><button type="button" className="btn-quiet" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}><ChevronLeft size={17} />Anterior</button><button type="button" className="btn-quiet" disabled={loading || !visible.has_more} onClick={() => setPage(value => value + 1)}>Siguiente<ChevronRight size={17} /></button></div></div>
      </>)}
    </div>
  </section>;
}
