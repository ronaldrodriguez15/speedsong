import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LoaderCircle, ReceiptText, X } from 'lucide-react';
import { api, apiError } from '../services/api';
import type { DateRange } from '../services/dateRange';
import type { ActivityReport } from '../pages/PointActivity';

export type ExpenseSelection = { point: string; name: string; range: DateRange; search: string; mode: 'amount' | 'count' };
const money = (amount: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP' }).format(amount);

export function ExpenseDetailsModal({ selection, onClose }: { selection: ExpenseSelection; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ page: number; data: ActivityReport }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const element = dialog.current!;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    element.showModal(); close.current?.focus(); document.body.style.overflow = 'hidden';
    return () => { element.close(); document.body.style.overflow = previousOverflow; previousFocus?.focus(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    api.get<ActivityReport>(`/points-of-sale/${selection.point}/expenses`, {
      params: { ...selection.range, search: selection.search || undefined, page },
      signal: controller.signal, feedback: false, timeout: 90000,
    }).then(({ data }) => { if (!controller.signal.aborted) setResult({ page, data }); })
      .catch(error => { if (!controller.signal.aborted) setError(apiError(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selection, page, attempt]);
  const visible = result?.page === page ? result.data : undefined;
  const title = selection.mode === 'amount' ? 'Importe de gastos' : 'Gastos registrados';
  return <dialog ref={dialog} aria-labelledby="expense-detail-title" onCancel={onClose}
    onClose={() => { if (!dialog.current?.open) onClose(); }}
    className="m-auto w-[calc(100%-2rem)] max-w-4xl overflow-hidden rounded-3xl border-0 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100">
    <div className="flex max-h-[90dvh] flex-col">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 p-5 dark:border-slate-800">
        <div><p className="flex items-center gap-2 text-sm font-medium text-brand-600 dark:text-brand-300"><ReceiptText size={18} />{selection.name}</p><h2 id="expense-detail-title" className="mt-2 text-xl font-semibold">{title}</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{selection.range.start_date ? `${selection.range.start_date} — ${selection.range.end_date}` : 'Todo el historial disponible'}{selection.search && ` · ${selection.search}`}</p></div>
        <button ref={close} type="button" onClick={onClose} className="icon-button" aria-label="Cerrar detalle de gastos"><X size={21} /></button>
      </header>
      <div className="space-y-4 overflow-y-auto p-5">
        {error && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200"><p>{error}</p><button type="button" className="btn-quiet mt-2" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Reintentar</button></div>}
        {loading && <p role="status" className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" />Consultando detalle…</p>}
        {visible && <>
          <div className="rounded-2xl bg-brand-50 p-5 dark:bg-brand-900/40"><p className="text-sm text-slate-500 dark:text-slate-400">{title}</p><p className="mt-2 text-2xl font-bold text-brand-700 dark:text-brand-200">{selection.mode === 'amount' ? money(visible.summary.amount) : visible.total.toLocaleString('es-CO')}</p><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{selection.mode === 'amount' ? `${visible.total} registros en la consulta` : `Importe total: ${money(visible.summary.amount)}`}</p></div>
          {visible.data.map(row => <article key={`${row.point}:${row.id}`} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
            <div className="flex flex-wrap justify-between gap-3"><div><p className="text-sm text-slate-500 dark:text-slate-400">#{row.id} · {row.date.split('-').reverse().join('/')}</p><p className="mt-1 text-xs font-semibold text-brand-600 dark:text-brand-300">{row.point_name}</p><h3 className="mt-1 break-words font-semibold">{row.description || 'Gasto sin descripción'}</h3></div><p className="text-lg font-bold text-brand-700 dark:text-brand-300">{money(row.amount)}</p></div>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">{[['Medio de pago', row.payment], ['Tipo', row.category], ['Motivo', row.reason], ['Empleado (ID)', row.employee], ['Aprobado por (ID)', row.approved_by], ['Observaciones', row.note]].map(([label, value]) => <div key={label}><dt className="text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{value || 'No informado'}</dd></div>)}</dl>
          </article>)}
          {!visible.data.length && <p className="py-8 text-center text-sm text-slate-500">No hay gastos en esta página.</p>}
        </>}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4 text-sm dark:border-slate-800"><p>Página {page}{visible ? ` de ${visible.last_page}` : ''}</p><div className="flex gap-2"><button type="button" className="btn-quiet" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}><ChevronLeft size={16} />Anterior</button><button type="button" className="btn-quiet" disabled={loading || !visible || page >= visible.last_page} onClick={() => setPage(value => value + 1)}>Siguiente<ChevronRight size={16} /></button></div></footer>
    </div>
  </dialog>;
}
