import type { InventoryResult } from './inventoryExcel';

type Product = InventoryResult['rows'][number];
export type TransferMatch = { status: 'found'; product: Product } | { status: 'not_found' | 'ambiguous' };

export async function findTransferMatch(source: Product,
  fetchPage: (search: string, field: 'product_id' | 'name', page: number) => Promise<InventoryResult>,
  signal: AbortSignal): Promise<TransferMatch> {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const reference = source.reference.trim();
  const field = reference ? 'product_id' : 'name';
  const value = reference || source.name.trim();
  if (!value) return { status: 'not_found' };
  const matches = new Map<string, Product>();
  const deadline = Date.now() + 60000;
  for (let page = 1; page <= 100; page++) {
    if (signal.aborted) throw new DOMException('Consulta cancelada', 'AbortError');
    if (Date.now() > deadline) throw new Error('La búsqueda tardó demasiado. Intenta nuevamente.');
    const result = await fetchPage(value.slice(0, 100), field, page);
    if (signal.aborted) throw new DOMException('Consulta cancelada', 'AbortError');
    for (const product of result.rows) {
      if (normalize(field === 'product_id' ? product.reference : product.name) === normalize(value)) matches.set(product.id, product);
    }
    if (matches.size > 1) return { status: 'ambiguous' };
    if (!result.has_more) return matches.size ? { status: 'found', product: matches.values().next().value! } : { status: 'not_found' };
  }
  throw new Error('No se pudo verificar todo el resultado. Intenta nuevamente con una referencia más específica en el producto de salida.');
}
