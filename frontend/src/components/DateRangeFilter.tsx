import { useState } from 'react';
import { getDateRange, setDateRange, type DateRange } from '../services/dateRange';
export function DateRangeFilter({ onApply, path }: { onApply: (range: DateRange) => void; path: string }) {
  const [start, setStart] = useState(getDateRange(path).start_date ?? '');
  const [end, setEnd] = useState(getDateRange(path).end_date ?? '');
  const [error, setError] = useState('');
  const apply = (range: DateRange) => { setDateRange(path, range); onApply(range); setError(''); };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const daysAgo = (days: number) => {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - days);
    return date.toISOString().slice(0, 10);
  };
  const presets = [
    { label: 'Hoy', start: today, end: today },
    { label: 'Ayer', start: daysAgo(1), end: daysAgo(1) },
    { label: 'Últimos 7 días', start: daysAgo(6), end: today },
    { label: 'Últimos 30 días', start: daysAgo(29), end: today },
  ];
  const applied = getDateRange(path);
  return <form className="card mb-5 flex flex-wrap items-end gap-3 p-4" onSubmit={event => {
    event.preventDefault();
    if (!start || !end || start > end) { setError('Selecciona un rango válido: desde debe ser anterior o igual a hasta.'); return; }
    apply({ start_date: start, end_date: end });
  }}>
    <div role="group" aria-label="Filtros rápidos de fecha" className="flex w-full flex-wrap gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
      {presets.map(preset => {
        const selected = applied.start_date === preset.start && applied.end_date === preset.end;
        return <button key={preset.label} type="button" aria-pressed={selected} className={selected ? 'btn-primary' : 'btn-quiet'} onClick={() => {
          setStart(preset.start); setEnd(preset.end);
          apply({ start_date: preset.start, end_date: preset.end });
        }}>{preset.label}</button>;
      })}
    </div>
    <label className="text-sm">Desde<input aria-label="Desde" type="date" className="field mt-1" value={start} max={end || undefined} onChange={e => setStart(e.target.value)} /></label>
    <label className="text-sm">Hasta<input aria-label="Hasta" type="date" className="field mt-1" value={end} min={start || undefined} onChange={e => setEnd(e.target.value)} /></label>
    <button className="btn-primary">Aplicar rango</button><button type="button" className="btn-quiet" onClick={() => { setStart(''); setEnd(''); apply({}); }}>Limpiar</button>
    <p className="w-full text-xs text-slate-500 dark:text-slate-400">{['/inventario', '/transferencias'].includes(path) ? 'Filtra por fecha de creación del producto; las existencias son actuales.' : path === '/usuarios' ? 'Filtra por fecha de creación del usuario.' : path === '/cartera' ? 'Filtra los créditos por fecha de venta y los abonos por fecha del movimiento.' : path === '/gastos' ? 'Sin filtro se muestra todo el historial de gastos. Usa Limpiar para volver a verlo.' : path === '/garantias' ? 'Filtra por fecha del movimiento. Sin rango se consulta el mes actual.' : path === '/registro' ? 'Filtra las acciones de esta sede. Sin rango se consulta hoy, en horario de Colombia.' : 'El rango aplicado tiene prioridad sobre los períodos rápidos.'}</p>
    {error && <p role="alert" className="w-full text-sm text-rose-600">{error}</p>}
  </form>;
}
