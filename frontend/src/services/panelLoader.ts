import type { DateRange } from './dateRange';
import { queuedPosQuery } from './posQueue';
import { api, apiError } from './api';
import { consolidatePanel } from './panelSummary';

export type PanelMetric = 'sales' | 'receivables' | 'top-products';
export type PanelState = { loading: boolean; data?: any; error?: string; note?: string };
type Source = { id: string; name: string };

export async function loadPanelMetric(metric: PanelMetric, sources: readonly Source[], period: string,
  consolidated: boolean, signal: AbortSignal, progress: (note: string, partial?: PanelState) => void, range: DateRange = {}): Promise<PanelState> {
  if (!sources.length) return { loading: false, error: 'No hay puntos de venta disponibles para esta consulta.' };
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) controller.abort();
  // Allow queued work from all three metrics (15 requests, two slots, one retry).
  // Each HTTP attempt still times out after 60s; queue time must not consume that timeout.
  const deadline = setTimeout(abort, 960000);
  let completed = 0;
  const received: { point: string; name: string; data: any }[] = [];
  try {
    const results = await Promise.allSettled(sources.map(source => queuedPosQuery(controller.signal, async () => {
      try {
        let response;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            response = await api.get(`/points-of-sale/${source.id}/${metric}`, {
              params: { ...range, ...(metric === 'receivables' ? {} : { period }) },
              signal: controller.signal, feedback: false, timeout: 60000,
              // The panel handles its own bounded retries; do not wait minutes on 429.
              rateLimitRetries: 2, transientRetries: 1,
            });
            break;
          } catch (error: any) {
            const status = error.response?.status;
            if (controller.signal.aborted || attempt || (status && ![502, 503, 504].includes(status))) throw error;
          }
        }
        const data = metric === 'receivables' ? response!.data : response!.data.data;
        const numeric = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
        const valid = metric === 'sales' ? numeric(data?.total) && numeric(data?.sale_count) && data?.payments
          : metric === 'receivables' ? numeric(data?.summary?.amount) && numeric(data?.summary?.customer_count)
          : Array.isArray(data?.products) && data.products.every((p: any) => p && typeof p.name === 'string' && numeric(p.units));
        if (!valid) throw new Error('El servidor devolvió información incompleta.');
        const row = { point: source.id, name: source.name, data };
        received.push(row);
        return row;
      } finally {
        completed++;
        if (!controller.signal.aborted) {
          const note = `Consultando sedes: ${completed} de ${sources.length} completadas. ${received.length} recibidas. Totales provisionales.`;
          progress(note, received.length ? { loading: true, data: consolidated ? consolidatePanel(metric, received) : received[0].data, note } : undefined);
        }
      }
    })));
    const missing = sources.filter((_, i) => results[i].status === 'rejected');
    const rows = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    if (missing.length) {
      const failure = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
      const reason = controller.signal.aborted ? 'La consulta excedió el tiempo de espera.' : apiError(failure.reason);
      if (rows.length) return {
        loading: false, data: consolidated ? consolidatePanel(metric, rows) : rows[0].data,
        note: `Consulta parcial: ${rows.length} de ${sources.length} sedes. Faltan ${missing.map(p => p.name).join(', ')}. Puedes actualizar para completar.`,
      };
      return { loading: false, error: `No se pudo cargar ${missing.map(p => p.name).join(', ')}. ${reason} Reintenta la consulta.` };
    }
    return { loading: false, data: consolidated ? consolidatePanel(metric, rows) : rows[0].data,
      note: metric === 'receivables' ? `Cartera actual · ${rows.length} sedes consultadas` : undefined };
  } catch (error) {
    return { loading: false, error: apiError(error) + ' Reintenta la consulta.' };
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener('abort', abort);
  }
}
