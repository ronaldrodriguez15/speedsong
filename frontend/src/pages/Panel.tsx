import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, RefreshCw, Boxes, Wallet, TrendingUp, ClipboardCheck } from 'lucide-react';
import { useModuleSelection } from '../contexts/ModuleSelectionContext';
import { useAuth } from '../contexts/AuthContext';
import { canView } from '../lib/modules';
import { formatCurrency } from '../lib/utils';
import { loadPanelMetric, type PanelState } from '../services/panelLoader';
import { PointOfSaleSelector, useAllowedPoints } from '../components/PointOfSaleSelector';

// Sales are loaded after submitting the point filter.
export function Panel() {
  const { user } = useAuth();
  const points = useAllowedPoints();
  const [point, setPoint] = useModuleSelection('point', 'all');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PanelState>({ loading: false });
  const cache = useRef(new Map<string, PanelState>());
  const rangeKey = '{}';
  const [submittedPoint, setSubmittedPoint] = useState<string | null>(null);
  useEffect(() => {
    if (submittedPoint === null) return;
    const controller = new AbortController();
    const sources = submittedPoint === 'all' ? points : points.filter(source => source.id === submittedPoint);
    const key = JSON.stringify([user?.id, submittedPoint, rangeKey]);
    const previous = cache.current.get(key);
    setState({ ...previous, loading: true, error: undefined, note: 'Consultando ventas…' });
    void loadPanelMetric('sales', sources, 'today', submittedPoint === 'all', controller.signal,
      (note, partial) => {
        if (!controller.signal.aborted) setState(partial ?? { ...previous, loading: true, note });
      }, JSON.parse(rangeKey)).then(result => {
        if (controller.signal.aborted) return;
        if (result.data) cache.current.set(key, result);
        setState(result.error && previous?.data
          ? { ...previous, loading: false, note: 'Última consulta disponible. Puedes actualizar cuando lo necesites.' }
          : result);
      });
    return () => controller.abort();
  }, [submittedPoint, points, user?.id, rangeKey, attempt]);

  const period = 'de hoy';
  const cards = [
    { label: 'Ventas netas', value: state.data ? formatCurrency(state.data.total) : '—', icon: ClipboardCheck },
    { label: 'Operaciones', value: state.data?.sale_count ?? '—', icon: TrendingUp },
  ];
  const links = [
    { href: '/cartera', label: 'Consultar cartera y abonos', description: 'Saldos, clientes y movimientos por sede.', icon: Wallet },
    { href: '/mas-vendidos', label: 'Ver productos más vendidos', description: 'Ranking por sede y período.', icon: TrendingUp },
    { href: '/inventario', label: 'Consultar existencias', description: 'Productos disponibles en cada sede.', icon: Boxes },
  ];
  return <div className="space-y-5 text-slate-800 dark:text-slate-100">
    <PointOfSaleSelector selected={point} onChange={value => { setPoint(value); setSubmittedPoint(null); setState({ loading: false }); }} idPrefix="panel" includeAll />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">{point === 'all' ? 'Resumen de todos los puntos de venta' : points.find(source => source.id === point)?.name}</h2><p className="mt-1 text-sm text-slate-500">Ventas {period}</p></div>
      <button type="button" className="btn-quiet" disabled={state.loading} onClick={() => { setSubmittedPoint(point); setAttempt(value => value + 1); }}><RefreshCw size={16} className={state.loading ? 'animate-spin' : ''} />{state.loading ? 'Actualizando' : 'Consultar'}</button>
    </div>
    <div id="panel-panel" role="tabpanel" aria-labelledby={'panel-tab-' + point} className="space-y-5">
      <p role="status" className="text-sm text-slate-500">{state.loading ? state.note || 'Consultando ventas…' : state.data ? state.note || 'Consulta actualizada.' : 'Selecciona los filtros y pulsa Consultar.'}</p>
      {state.error && <p role="alert" className="text-red-600">{state.error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">{cards.map(card => <section key={card.label} className="card p-5"><card.icon size={22} className="text-brand-500" /><p className="mt-4 text-xs text-slate-500">{card.label}</p><p className="mt-2 break-words text-2xl font-bold">{state.loading && !state.data ? 'Consultando…' : card.value}</p></section>)}</div>
      <section className="card p-5"><h3 className="font-semibold">Medios de pago</h3><div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">{[['cash', 'Efectivo'], ['contado', 'Contado'], ['transfer', 'Transferencia'], ['nequi', 'Nequi'], ['credit', 'Línea de crédito']].map(([key, label]) => <div key={key} className="rounded-xl bg-blue-50 p-4 dark:bg-blue-950/40"><p className="text-xs text-slate-500">{label}</p><p className="mt-2 break-words font-bold">{state.data ? formatCurrency(state.data.payments[key] ?? 0) : state.loading ? 'Consultando…' : '—'}</p></div>)}</div></section>
      <div className="grid gap-4 md:grid-cols-3">{links.filter(link => canView(user, link.href)).map(link => <Link key={link.href} to={link.href} className="card flex items-start gap-3 p-5"><link.icon size={22} className="shrink-0 text-brand-500" /><div className="flex-1"><p className="font-semibold">{link.label}</p><p className="mt-2 text-sm text-slate-500">{link.description}</p></div><ArrowUpRight size={18} /></Link>)}</div>
    </div>
  </div>;
}
