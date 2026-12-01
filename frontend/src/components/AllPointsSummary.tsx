import { queuedPosQuery } from '../services/posQueue';
import { getDateRange } from "../services/dateRange";
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, apiError } from '../services/api';
import { formatCurrency } from '../lib/utils';
import { useAllowedPoints } from './PointOfSaleSelector';

type Summary = {
  total: number; sale_count: number; updated_at: string;
  payments: Record<string, number>; payment_difference: number;
  summary: { amount: number; customer_count: number; sale_count: number | null };
};
type Row = { id: string; name: string; data: Summary };
const periods = [{ id: 'today', label: 'Hoy' }, { id: 'yesterday', label: 'Ayer' }, { id: 'last7', label: 'Últimos 7 días' }, { id: 'last30', label: 'Últimos 30 días' }];
const methods = [{ id: 'cash', label: 'Efectivo' }, { id: 'contado', label: 'Contado' }, { id: 'transfer', label: 'Transferencia' }, { id: 'nequi', label: 'Nequi' }, { id: 'credit', label: 'Línea de crédito' }, { id: 'other', label: 'Otros medios' }];

export function AllPointsSummary({ metric, onSelect, period = 'today', onPeriodChange }: {
  metric: 'sales' | 'receivables'; onSelect: (point: string) => void;
  period?: string; onPeriodChange?: (period: string) => void;
}) {
  const pointsOfSale = useAllowedPoints();
  const [result, setResult] = useState<{ key: string; rows: Row[]; missing: string[]; errors: string[] }>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [day, setDay] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }));
  const key = `${metric}:${period}:${day}:${attempt}`;
  useEffect(() => {
    const timer = window.setInterval(() => setDay(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const rows: Row[] = [];
    const missing: string[] = [];
    const errors: string[] = [];
    setResult({ key, rows: [], missing: [], errors: [] });
    void Promise.allSettled(pointsOfSale.map(point => queuedPosQuery(controller.signal, async () => {
      try {
        let response;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            response = await api.get('/points-of-sale/' + point.id + '/' + metric, {
              params: { ...getDateRange(metric === 'sales' ? '/cierre' : '/cartera'), ...(metric === 'sales' ? { period } : {}) },
              signal: controller.signal, feedback: false, timeout: 90000, rateLimitRetries: 2, transientRetries: 1,
            });
            break;
          } catch (error: any) {
            const status = error.response?.status;
            if (controller.signal.aborted || attempt || (status && ![502, 503, 504].includes(status))) throw error;
          }
        }
        rows.push({ ...point, data: metric === 'sales' ? response!.data.data : response!.data });
      } catch (error) {
        missing.push(point.name);
        errors.push(point.name + ': ' + apiError(error));
      } finally {
        if (!controller.signal.aborted) setResult({ key, rows: [...rows], missing: [...missing], errors: [...errors] });
      }
    }))).then(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [key, metric, period, pointsOfSale]);
  const visible = result?.key === key ? result : undefined;
  const busy = loading || !visible;
  const rows = visible?.rows ?? [];
  const sales = metric === 'sales';
  const sum = (get: (data: Summary) => number) => rows.reduce((total, row) => total + get(row.data), 0);
  const cards = [
    { label: sales ? 'Ventas netas' : getDateRange('/cartera').start_date ? 'Movimiento neto del rango' : 'Saldo pendiente por cobrar', value: formatCurrency(sum(data => sales ? data.total : data.summary.amount)) },
    ...(sales ? [{ label: 'Operaciones', value: sum(data => data.sale_count).toLocaleString('es-CO') }] : []),
    ...(!sales ? [{ label: 'Clientes por sede', value: sum(data => data.summary.customer_count).toLocaleString('es-CO') }] : []),
  ];
  return <div className="space-y-5 p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl font-semibold">Todos los puntos</h3><button type="button" disabled={busy} className="btn-quiet" onClick={() => setAttempt(value => value + 1)}><RefreshCw size={16} className={busy ? 'animate-spin' : ''}/>Actualizar</button></div>
    {sales && !getDateRange('/cierre').start_date && <div role="group" aria-label="Período de ventas" className="flex flex-wrap gap-2">{periods.map(item => <button key={item.id} type="button" aria-pressed={period === item.id} onClick={() => onPeriodChange?.(item.id)} className={period === item.id ? 'btn-primary' : 'btn-quiet'}>{item.label}</button>)}</div>}
    {busy && <p role="status" className="py-4 text-sm text-slate-500">Consultando sedes: {rows.length + (visible?.missing.length ?? 0)} de {pointsOfSale.length} completadas. Los resultados se muestran a medida que llegan.</p>}
    <>
      <p className="text-sm text-slate-500 dark:text-slate-400">{rows.length} de {pointsOfSale.length} sedes incluidas.{!sales && (getDateRange('/cartera').start_date ? ' Movimientos del rango seleccionado. Un cliente puede aparecer en varias sedes.' : ' Cartera de todas las fechas. Un cliente puede aparecer en varias sedes.')}</p>
      {busy && !!rows.length && <p className="text-sm text-slate-500">Total provisional de las sedes recibidas; se actualizará al terminar.</p>}
      {!busy && !!visible?.missing.length && <div role="status" className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <p>{rows.length ? 'Consulta parcial. El total incluye solo las sedes recibidas.' : 'La consulta terminó sin resultados confirmados.'} Falta completar: {visible.missing.join(', ')}. Puedes volver a consultar con Actualizar.</p>
        <details><summary className="cursor-pointer">Ver detalle de la consulta</summary><ul className="mt-2 space-y-1">{visible.errors.map(message => <li key={message}>{message}</li>)}</ul></details>
      </div>}
      {!!rows.length && <>
        <div className="grid gap-3 sm:grid-cols-2">{cards.map(card => <div key={card.label} className="rounded-2xl bg-brand-50 p-5 dark:bg-brand-900/40"><p className="text-sm text-slate-500 dark:text-slate-400">{card.label}</p><p className="mt-2 break-words text-2xl font-bold">{card.value}</p></div>)}</div>
        {sales && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{methods.map(method => <div key={method.id} className="rounded-xl border border-slate-100 p-4 dark:border-slate-700"><p className="text-sm text-slate-500 dark:text-slate-400">{method.label}</p><p className="mt-2 break-words font-semibold">{formatCurrency(sum(data => data.payments[method.id] ?? 0))}</p></div>)}</div>}
        {sales && rows.some(row => row.data.payment_difference !== 0) && <p className="text-sm text-amber-700 dark:text-amber-300">Hay diferencias entre ventas y pagos en: {rows.filter(row => row.data.payment_difference !== 0).map(row => row.name).join(', ')}. Revisa el detalle de cada sede.</p>}
        <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800"><table className="w-full text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-4">Punto de venta</th><th className="p-4">{sales ? 'Operaciones' : 'Clientes'}</th><th className="p-4">{sales ? 'Ventas netas' : 'Saldo pendiente'}</th><th className="p-4">Consulta</th></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800"><td className="p-4 font-semibold">{row.name}</td><td className="p-4">{sales ? row.data.sale_count : row.data.summary.customer_count}</td><td className="whitespace-nowrap p-4">{formatCurrency(sales ? row.data.total : row.data.summary.amount)}</td><td className="p-4"><button type="button" onClick={() => onSelect(row.id)} className="btn-quiet" aria-label={`Ver detalle de ${row.name}`}>{sales ? 'Ver ventas' : 'Ver clientes'}</button></td></tr>)}</tbody></table></div>
        <p className="text-xs text-slate-500 dark:text-slate-400">Consulta más antigua: {new Date(Math.min(...rows.map(row => Date.parse(row.data.updated_at)))).toLocaleString('es-CO', { timeZone: 'America/Bogota' })} · Colombia</p>
      </>}
    </>
  </div>;
}
