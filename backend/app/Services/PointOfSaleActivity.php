<?php

namespace App\Services;

use App\Support\DateRange;
use App\Support\PosDate;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class PointOfSaleActivity
{
    public function load(array $point, string $kind, array $range): array
    {
        $expenses = $kind === 'expenses';
        $rows = []; $seen = []; $offset = 0; $complete = false;
        $deadline = microtime(true) + 60;
        for ($page = 0; $page < 100; $page++) {
            $remaining = $deadline - microtime(true);
            if ($remaining <= 0) throw new RuntimeException('La consulta tardó demasiado. Intenta nuevamente.');
            $params = ['limit' => 100, 'offset' => $offset];
            if (!$expenses) $params += ['verbosity' => 'full', 'start_date' => $range['start_date'].' 00:00:00', 'end_date' => $range['end_date'].' 23:59:59'];
            $response = Http::acceptJson()->withHeaders(['x-api-key' => $point['api_key']])
                ->connectTimeout(min(5, $remaining))->timeout(min(15, $remaining))
                ->withOptions(['allow_redirects' => false, 'verify' => config('pos.ca_bundle') ?: true])
                ->get(rtrim($point['url'], '/').'/index.php/api/v1/'.($expenses ? 'expenses' : 'sales'), $params);
            if (!$response->successful()) {
                \Illuminate\Support\Facades\Log::warning('POS upstream HTTP failure', [
                    'point' => $point['name'] ?? 'POS', 'endpoint' => $expenses ? 'expenses' : 'sales',
                    'status' => $response->status(),
                ]);
                throw new RuntimeException($response->status() === 404
                    ? 'Este reporte no está disponible en la API de esta sede.'
                    : 'La sede no completó la actualización. Puedes reintentar en unos momentos.');
            }
            $records = $response->json();
            if (!is_array($records) || !array_is_list($records)) throw new RuntimeException('La sede devolvió un formato inesperado.');
            foreach ($records as $record) {
                $id = is_array($record) ? ($record[$expenses ? 'id' : 'sale_id'] ?? null) : null;
                if ((!is_string($id) && !is_int($id)) || isset($seen[$id])) throw new RuntimeException('El listado está incompleto o cambió durante la consulta. Actualiza para reintentar.');
                $seen[$id] = true;
                if (filter_var($record['deleted'] ?? false, FILTER_VALIDATE_BOOLEAN)) continue;
                if (!$expenses && ((int) ($record['suspended'] ?? 0) !== 0
                    || filter_var($record['store_account_payment'] ?? false, FILTER_VALIDATE_BOOLEAN)
                    || ($record['mode'] ?? '') === 'store_account_payment')) continue;
                $date = PosDate::day($record[$expenses ? 'expense_date' : 'sale_time'] ?? null);
                if (!DateRange::includes($date, $range)) continue;
                $row = $expenses ? $this->expense($record) : $this->returnedSale($record);
                if ($row !== null) $rows[] = ['id' => (string) $id, 'date' => $date, ...$row];
            }
            $offset += count($records);
            $total = $response->header('x-total-records');
            if ($total !== '' && ctype_digit($total)) {
                if ($offset >= (int) $total) { $complete = true; break; }
                if (!$records) throw new RuntimeException('La sede devolvió un listado incompleto. No se muestran totales parciales.');
            } elseif (count($records) < 100) { $complete = true; break; }
        }
        if (!$complete) throw new RuntimeException('El volumen de registros supera el límite de consulta. No se muestran totales parciales.');
        usort($rows, fn ($a, $b) => [$b['date'], $b['id']] <=> [$a['date'], $a['id']]);
        return ['rows' => $rows, 'updated_at' => now('America/Bogota')->toIso8601String()];
    }

    private function expense(array $record): array
    {
        return [
            'description' => (string) ($record['expense_description'] ?? ''),
            'category' => (string) ($record['expense_type'] ?? ''),
            'reason' => (string) ($record['expense_reason'] ?? ''),
            'note' => (string) ($record['expense_note'] ?? ''),
            'payment' => (string) ($record['expense_payment_type'] ?? ''),
            'amount' => $this->money($record['expense_amount'] ?? null),
            'tax' => $this->money($record['expense_tax'] ?? 0),
            'employee' => isset($record['employee_id']) ? (string) $record['employee_id'] : '',
            'approved_by' => isset($record['approved_employee_id']) ? (string) $record['approved_employee_id'] : '',
        ];
    }

    private function returnedSale(array $record): ?array
    {
        $amount = $this->money($record['total'] ?? null);
        if (!is_array($record['cart_items'] ?? null)) throw new RuntimeException('Falta el detalle de productos para identificar todas las devoluciones.');
        $products = [];
        foreach ($record['cart_items'] as $item) {
            if (!is_array($item) || !is_numeric($item['quantity'] ?? null) || !is_finite((float) $item['quantity'])) throw new RuntimeException('La sede devolvió cantidades de productos inválidas.');
            if ((float) $item['quantity'] >= 0) continue;
            $products[] = ['name' => (string) ($item['name'] ?? 'Producto sin nombre'),
                'sku' => (string) ($item['product_id'] ?? ''), 'quantity' => abs((float) $item['quantity'])];
        }
        if (!$products && $amount >= 0 && ($record['mode'] ?? '') !== 'return') return null;
        return ['description' => 'Devolución #'.$record['sale_id'],
            'customer' => trim(($record['customer_first_name'] ?? '').' '.($record['customer_last_name'] ?? '')) ?: 'Cliente general',
            'amount' => $amount, 'note' => (string) ($record['comment'] ?? ''),
            'products' => $products, 'units' => array_sum(array_column($products, 'quantity'))];
    }

    private function money(mixed $value): float
    {
        if (!is_numeric($value) || !is_finite((float) $value)) throw new RuntimeException('La sede devolvió un importe inválido.');
        return round((float) $value, 2);
    }
}
