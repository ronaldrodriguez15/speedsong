// Shared by dashboard metrics and consolidated reports to avoid flooding PHP workers.
let active = 0;
const waiting: Array<() => void> = [];
export function queuedPosQuery<T>(signal: AbortSignal, query: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      const index = waiting.indexOf(start);
      if (index !== -1) waiting.splice(index, 1);
      reject(new Error('Consulta cancelada.'));
    };
    const start = () => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) { abort(); return; }
      active++;
      Promise.resolve().then(query).then(resolve, reject).finally(() => {
        active--;
        waiting.shift()?.();
      });
    };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    if (active < 2) start(); else waiting.push(start);
  });
}
