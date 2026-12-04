import { useModuleSelection } from '../contexts/ModuleSelectionContext';
import { ExpenseDetailsModal, type ExpenseSelection } from '../components/ExpenseDetailsModal';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ChevronLeft, ChevronRight, CircleAlert, LoaderCircle, PackageCheck, ReceiptText, RefreshCw, Search, ShieldCheck, Store, ArrowUpRight, Wallet } from 'lucide-react';
import { PointOfSaleSelector, useAllowedPoints } from '../components/PointOfSaleSelector';
import { api, apiError } from '../services/api';
import { getDateRange } from '../services/dateRange';

type Kind = 'expenses' | 'returns';
type Row = {
  point?: string; point_name?: string; id: string; date: string; description: string; amount: number; note: string;
  category?: string; reason?: string; payment?: string; tax?: number; employee?: string; approved_by?: string;
  customer?: string; units?: number; products?: { name: string; sku: string; quantity: number }[];
};
export type ActivityReport = {
  points?: { id: string; name: string; count: number; amount: number; units: number }[];
  data: Row[]; total: number; current_page: number; last_page: number;
  start_date: string | null; end_date: string | null; updated_at: string;
  summary: { count: number; amount: number; tax: number; units: number };
};
const money = (amount: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 }).format(amount);
const day = (value: string) => value.split('-').reverse().join('/');

export function PointActivity({ kind }: { kind: Kind }) {
  const points = useAllowedPoints();
  const [detail, setDetail] = useState<ExpenseSelection | null>(null);
  const [selected, setSelected] = useModuleSelection<string>('point', 'all');
  const point = selected === 'all' && points.length ? { id: 'all', name: 'Todos los puntos' } : points.find(p => p.id === selected) ?? points[0];
  const expenses = kind === 'expenses';
  const Icon = expenses ? ReceiptText : ShieldCheck;
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: ActivityReport }>();
  const [status, setStatus] = useState<{ key: string; loading: boolean; error: string }>();
  const refreshRequested = useRef(false);
  const rangeKey = JSON.stringify(getDateRange(kind === 'expenses' ? '/gastos' : '/garantias'));
  const key = `${kind}:${point?.id}:${search}:${page}:${rangeKey}`;

  useEffect(() => {
    if (!point) return;
    const controller = new AbortController();
    const refresh = refreshRequested.current;
    refreshRequested.current = false;
    setStatus({ key, loading: true, error: '' });
    api.get<ActivityReport>(`/points-of-sale/${point.id}/${kind}`, {
      params: { ...getDateRange(kind === 'expenses' ? '/gastos' : '/garantias'), search: search || undefined, page, refresh: refresh ? 1 : undefined },
      signal: controller.signal, feedback: false, timeout: 90000,
    }).then(({ data }) => {
      if (!controller.signal.aborted) { setResult({ key, data }); setStatus({ key, loading: false, error: '' }); }
    }).catch(error => {
      if (!controller.signal.aborted) setStatus({ key, loading: false, error: apiError(error) });
    });
    return () => controller.abort();
  }, [key, point?.id, kind, page, search, attempt]);

  const visible = result?.key === key ? result.data : undefined;
  const loading = status?.key !== key || status.loading;
  const error = status?.key === key ? status.error : '';
  const refresh = () => { refreshRequested.current = true; setAttempt(value => value + 1); };
  if (!point) return <div className="card p-8 text-center text-slate-500">No tienes puntos de venta asignados para consultar este módulo.</div>;

  return <section className="card overflow-hidden">
    <PointOfSaleSelector selected={point.id} onChange={value => { setSelected(value); setPage(1); setDetail(null); }} idPrefix={kind} includeAll />
    <div role="tabpanel" id={`${kind}-panel`} aria-labelledby={`${kind}-tab-${point.id}`} tabIndex={0} className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3"><span className={`rounded-2xl p-3 ${expenses ? 'bg-orange-50 text-orange-600 dark:bg-orange-950 dark:text-orange-300' : 'bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-300'}`}><Icon size={25} /></span>
          <div><h2 className="text-xl font-semibold">{point.name}</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{expenses ? point.id === 'all' ? 'Control consolidado de gastos y egresos' : 'Control de gastos y egresos de la sede' : 'Garantías · Devoluciones de ventas'}</p></div>
        </div>
        <button type="button" onClick={refresh} disabled={loading} className="btn-quiet"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} />Actualizar</button>
      </div>
      <form className="flex flex-wrap items-end gap-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50" onSubmit={event => { event.preventDefault(); setSearch(draft.trim()); setPage(1); }}>
        <label className="min-w-0 flex-1 text-sm font-medium" htmlFor={`${kind}-search`}>{expenses ? 'Buscar un gasto' : 'Buscar una devolución'}
          <div className="relative mt-2"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input id={`${kind}-search`} type="search" maxLength={150} value={draft} onChange={event => setDraft(event.target.value)} placeholder={expenses ? 'Descripción, motivo o medio de pago…' : 'Cliente, producto, referencia o número…'} className="field pl-10" /></div>
        </label>
        <button type="submit" className="btn-primary">Buscar</button>
        {search && <button type="button" className="btn-quiet" onClick={() => { setDraft(''); setSearch(''); setPage(1); }}>Limpiar búsqueda</button>}
      </form>
      {error && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"><CircleAlert size={22} className="shrink-0" /><div><p className="font-semibold">No se pudo actualizar la consulta</p><p className="mt-1 text-sm">{error}</p>{visible && <p className="mt-1 text-sm">Se conserva la última consulta de esta sede.</p>}<button type="button" className="btn-quiet mt-3" onClick={refresh} disabled={loading}>Reintentar</button></div></div>}
      {loading && !visible ? <div role="status" className="space-y-4"><p className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" />Consultando {expenses ? 'gastos' : 'devoluciones'} de {point.name}…</p><div className="grid gap-3 sm:grid-cols-3">{[1, 2, 3].map(n => <div key={n} className="h-32 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />)}</div><div className="h-60 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" /></div> : visible && <>
        <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-500 dark:text-slate-400"><p>{visible.start_date && visible.end_date ? `${day(visible.start_date)} — ${day(visible.end_date)}` : 'Todo el historial disponible'}{search && ` · Búsqueda: ${search}`}</p><p role="status">{loading ? 'Actualizando…' : `Actualizado ${new Date(visible.updated_at).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`}</p></div>
        {expenses ? <div className="grid gap-3 sm:grid-cols-2">
          {([["amount", "Importe de gastos", money(visible.summary.amount)], ["count", "Gastos registrados", visible.total.toLocaleString("es-CO")]] as const).map(([mode, label, value]) => <button key={mode} type="button" aria-haspopup="dialog" onClick={() => setDetail({ point: point.id, name: point.name, range: getDateRange("/gastos"), search, mode })} className={mode === "amount" ? "rounded-2xl bg-gradient-to-br from-brand-700 to-brand-500 p-5 text-left text-white transition hover:brightness-110 focus-visible:ring-4 focus-visible:ring-brand-300" : "rounded-2xl border border-slate-100 p-5 text-left transition hover:border-brand-300 focus-visible:ring-4 focus-visible:ring-brand-300 dark:border-slate-700"}><ReceiptText size={22} /><p className="mt-3 text-sm">{label}</p><p className="mt-2 break-words text-2xl font-bold">{value}</p><p className="mt-3 text-xs opacity-80">Consultar detalles</p></button>)}
        </div> : <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-teal-800 to-teal-600 p-5 text-white"><Wallet size={80} className="pointer-events-none absolute -right-3 -top-2 opacity-10" /><p className="relative text-sm text-white/85">Valor neto de operaciones</p><p className="relative mt-3 break-words text-2xl font-bold">{money(visible.summary.amount)}</p><p className="mt-2 text-xs text-white/80">Incluye devoluciones y cambios</p></div>
          <div className="rounded-2xl border border-slate-100 p-5 dark:border-slate-700"><Icon size={21} className="text-brand-500" /><p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Operaciones con devolución</p><p className="mt-2 text-2xl font-semibold">{visible.summary.count.toLocaleString('es-CO')}</p></div>
          <div className="rounded-2xl border border-slate-100 p-5 dark:border-slate-700"><PackageCheck size={21} className="text-teal-500" /><p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Unidades devueltas</p><p className="mt-2 text-2xl font-semibold">{visible.summary.units.toLocaleString('es-CO', { maximumFractionDigits: 6 })}</p></div>
        </div>}
        {point.id === 'all' && visible.points && <section aria-label="Resumen por punto de venta" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Resumen por punto de venta</h3><span className="text-xs text-slate-500 dark:text-slate-400">{visible.points.length} sedes en esta consulta</span></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visible.points.map(source => <button type="button" key={source.id} onClick={() => { setSelected(source.id); setPage(1); setDetail(null); }} className="group rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dark:border-slate-700 dark:from-slate-900 dark:to-slate-800">
            <div className="flex items-center justify-between gap-3"><span className={expenses ? 'rounded-xl bg-orange-50 p-2.5 text-orange-600 dark:bg-orange-950 dark:text-orange-300' : 'rounded-xl bg-teal-50 p-2.5 text-teal-600 dark:bg-teal-950 dark:text-teal-300'}><Store size={20}/></span><ArrowUpRight size={18} className="text-slate-400 transition group-hover:text-brand-500"/></div>
            <h4 className="mt-4 font-semibold">{source.name}</h4><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{expenses ? 'Importe de gastos' : 'Valor neto de operaciones'}</p><p className="mt-2 break-words text-xl font-bold text-brand-700 dark:text-brand-300">{money(source.amount)}</p>
            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400"><span>{source.count} {expenses ? 'gastos' : 'operaciones'}</span><span className="font-semibold text-brand-600 dark:text-brand-300">Ver sede</span></div>
          </button>)}</div>
        </section>}
        {!expenses && <p className="flex items-start gap-2 rounded-xl bg-teal-50 p-4 text-sm text-teal-800 dark:bg-teal-950 dark:text-teal-200"><ArrowDownLeft size={19} className="shrink-0" />Se muestran devoluciones registradas en ventas. El valor neto puede incluir productos entregados en un cambio; no representa siempre un reembolso. Se excluyen ventas anuladas, suspendidas y abonos.</p>}
        {visible.data.length ? <div className="space-y-3">{visible.data.map(row => <article key={`${row.point}:${row.id}`} className="rounded-2xl border border-slate-200 bg-white transition hover:border-brand-200 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-brand-700">
          <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5"><div className="min-w-0 flex-1"><div className="mb-2 flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">#{row.id}</span><span className="text-sm text-slate-500 dark:text-slate-400">{day(row.date)}</span>{point.id === 'all' && <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 dark:bg-brand-900 dark:text-brand-200"><Store size={12}/>{row.point_name}</span>}{expenses && row.category && <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700 dark:bg-orange-950 dark:text-orange-300">{row.category}</span>}</div><h3 className="break-words font-semibold">{expenses ? row.description || 'Gasto sin descripción' : row.customer}</h3><p className="mt-1 break-words text-sm text-slate-500 dark:text-slate-400">{expenses ? row.payment || 'Medio de pago no informado' : row.products?.map(product => product.name).join(', ') || 'Sin detalle de productos devueltos'}</p></div><div className="text-right"><p className="text-lg font-bold text-brand-700 dark:text-brand-300">{money(row.amount)}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{expenses ? 'Importe' : 'Valor neto'}</p></div></div>
          {!expenses && <details className="border-t border-slate-100 dark:border-slate-800"><summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-brand-600 focus-visible:outline-brand-500 dark:text-brand-300">Ver detalle de devolución #{row.id}</summary><div className="space-y-3 px-5 pb-5 text-sm">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">{row.products?.map((product, index) => <li key={index} className="flex justify-between gap-3 py-3"><div className="min-w-0"><p className="break-words font-medium">{product.name}</p><p className="mt-1 break-words text-slate-500 dark:text-slate-400">{product.sku || 'Sin referencia'}</p></div><span className="shrink-0 rounded-lg bg-teal-50 px-3 py-1 text-teal-800 dark:bg-teal-950 dark:text-teal-200">{product.quantity.toLocaleString('es-CO', { maximumFractionDigits: 6 })} uds.</span></li>)}</ul>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="font-medium">Observaciones</p><p className="mt-1 whitespace-pre-wrap break-words text-slate-500 dark:text-slate-400">{row.note || 'Sin observaciones.'}</p></div>
          </div></details>}
        </article>)}</div> : <div className="rounded-2xl border border-dashed border-slate-200 px-6 py-12 text-center dark:border-slate-700"><Icon size={38} className="mx-auto mb-3 text-slate-300 dark:text-slate-600" /><h3 className="font-semibold">{page > 1 ? 'No hay más registros en esta página' : `Sin ${expenses ? 'gastos' : 'devoluciones'} para esta consulta`}</h3><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Prueba otro rango de fechas, sede o búsqueda.</p></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800"><p className="text-slate-500 dark:text-slate-400">{visible.total} registros · Página {visible.current_page} de {visible.last_page}</p><div className="flex gap-2"><button type="button" className="btn-quiet" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}><ChevronLeft size={17} />Anterior</button><button type="button" className="btn-quiet" disabled={loading || page >= visible.last_page} onClick={() => setPage(value => value + 1)}>Siguiente<ChevronRight size={17} /></button></div></div>
      </>}
    </div>
    {detail && <ExpenseDetailsModal selection={detail} onClose={() => setDetail(null)} />}
  </section>;
}
