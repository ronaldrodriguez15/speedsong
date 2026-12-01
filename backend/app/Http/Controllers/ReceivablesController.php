<?php

namespace App\Http\Controllers;

use App\Services\PointOfSaleReceivables;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use RuntimeException;

class ReceivablesController extends Controller
{
    public function index(Request $request, string $point, PointOfSaleReceivables $service): JsonResponse
    {
        $points = config('points_of_sale');
        abort_unless(array_key_exists($point, $points), 404);
        abort_unless($request->user()->canAccessPoint($point), 403);
        $data = $request->validate(['search' => ['nullable', 'string', 'max:150'], 'page' => ['nullable', 'integer', 'min:1']]);
        $range = \App\Support\DateRange::read($request);
        $configuration = $points[$point];
        if (empty($configuration['api_key']) || !filter_var($configuration['url'], FILTER_VALIDATE_URL)
            || parse_url($configuration['url'], PHP_URL_SCHEME) !== 'https') {
            return response()->json(['message' => 'La configuración de esta sede está incompleta.'], 503);
        }
        $fingerprint = hash('sha256', $configuration['url'].$configuration['api_key'].json_encode($range));
        $day = now('America/Bogota')->toDateString();
        try {
            $snapshot = Cache::remember("pos-receivables-v3:$point:$day:$fingerprint", 60, function () use ($service, $configuration, $point, $range) {
                try {
                    $result = $service->outstanding($configuration, $range);
                    $result['range'] = $range;
                    $result['snapshot_id'] = (string) Str::uuid();
                    Cache::put("pos-receivables-records-v2:$point:{$result['snapshot_id']}", $result, 900);
                    return $result;
                } catch (RuntimeException $e) {
                    if ($e->getCode() === 501) return ['unavailable' => $e->getMessage()];
                    throw $e;
                }
            });
            if (isset($snapshot['unavailable'])) return response()->json(['message' => $snapshot['unavailable'], 'code' => 'report_unavailable'], 501);
            $search = Str::lower(Str::ascii(trim($data['search'] ?? '')));
            $customers = collect($snapshot['customers'])->filter(fn ($customer) => $search === '' || str_contains(Str::lower(Str::ascii($customer['name'])), $search))->values();
            $page = (int) ($data['page'] ?? 1);
            return response()->json([
                'data' => $customers->slice(($page - 1) * 20, 20)->map(function ($customer) { unset($customer['credits'], $customer['payments']); return $customer; })->values(),
                'total' => $customers->count(), 'current_page' => $page, 'last_page' => max(1, (int) ceil($customers->count() / 20)),
                'source' => $snapshot['source'] ?? 'report',
                'summary' => ['customer_count' => $snapshot['customer_count'], 'sale_count' => $snapshot['sale_count'], 'amount' => $snapshot['amount']],
                'snapshot_id' => $snapshot['snapshot_id'], 'updated_at' => $snapshot['updated_at'], 'as_of' => $snapshot['as_of'],
            ]);
        } catch (ConnectionException $e) {
            return response()->json(['message' => 'No fue posible conectar con la sede. Revisa la conexión y reintenta.'], 502);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 502);
        }
    }


    private function selection(Request $request, string $point, string $customer): array
    {
        abort_unless(array_key_exists($point, config('points_of_sale')), 404);
        abort_unless($request->user()->canAccessPoint($point), 403);
        $data = $request->validate(['snapshot' => ['required', 'uuid'], 'page' => ['nullable', 'integer', 'min:1'],
            'tab' => ['nullable', 'in:amount,over_60,over_90,over_120,paid']]);
        $snapshot = Cache::get("pos-receivables-records-v2:$point:{$data['snapshot']}");
        abort_unless($snapshot, 410, 'Esta consulta venció. Cierra el detalle y actualiza la cartera.');
        $record = collect($snapshot['customers'])->first(fn ($row) => (string) $row['id'] === $customer);
        abort_unless($record, 404);
        return [$data, $snapshot, $record];
    }

    private function ledger(string $point, array $data, array $snapshot, array $record): array
    {
        if (($record['source'] ?? '') === 'ledger') {
            $sum = fn ($rows) => array_sum(array_map(fn ($r) => (int) round($r['amount'] * 100), $rows)) / 100;
            return ['credits' => $record['credits'], 'payments' => $record['payments'], 'charges' => $sum($record['credits']), 'paid' => $sum($record['payments']), 'amount' => $record['amount']];
        }
        return Cache::remember("pos-customer-ledger:$point:{$data['snapshot']}:{$record['id']}", 900,
            fn () => app(\App\Services\CustomerLedger::class)->load(config("points_of_sale.$point"), $record['id'], $snapshot['range'] ?? []));
    }

    public function credits(Request $request, string $point, string $customer): JsonResponse
    {
        [$data, $snapshot, $record] = $this->selection($request, $point, $customer);
        $tab = $data['tab'] ?? 'amount'; $page = (int) ($data['page'] ?? 1);
        $rows = $record['credits']; $value = $record[$tab] ?? null; $error = null; $charges = null; $paid = null;
        try {
            if (in_array($tab, ['amount', 'paid'], true)) {
                $ledger = $this->ledger($point, $data, $snapshot, $record);
                $paid = $ledger['paid']; $charges = $ledger['charges'];
                $value = $tab === 'paid' ? $paid : $ledger['amount'];
                $rows = $tab === 'paid' ? $ledger['payments'] : $ledger['credits'];
                // Customer balances may include opening balances or adjustments outside sales history.
                if ($tab === 'amount' && ($record['source'] ?? '') === 'customer_balance' && empty($snapshot['range']['start_date'])) {
                    $value = $record['amount'];
                }
            } else {
                $days = (int) substr($tab, 5);
                $rows = array_values(array_filter($rows, fn ($credit) => $credit['age_days'] > $days));
                if ($value === null) $error = 'Esta sede no ofrece el reporte de antigüedad de los saldos. Consulta General o Abonado.';
            }
        } catch (ConnectionException | RuntimeException $e) {
            $value = $tab === 'amount' ? $record['amount'] : null; $rows = []; $error = 'No fue posible verificar los movimientos. Actualiza la cartera y vuelve a intentarlo.';
        }
        return response()->json(['data' => array_slice($rows, ($page - 1) * 20, 20),
            'customer' => ['id' => $record['id'], 'name' => $record['name']], 'tab' => $tab, 'value' => $value,
            'charges' => $charges, 'paid' => $paid, 'adjustment' => $tab === 'amount' && $value !== null && $charges !== null ? round($value - ($charges - $paid), 2) : null,
            'paid_error' => $error, 'customer_credit_count' => $tab === 'amount' ? count($rows) : $record['sale_count'],
            'total' => count($rows), 'current_page' => $page, 'last_page' => max(1, (int) ceil(count($rows) / 20)),
            'as_of' => $snapshot['as_of'], 'updated_at' => $snapshot['updated_at']]);
    }

    public function report(Request $request, string $point, string $customer): JsonResponse
    {
        [$data, $snapshot, $record] = $this->selection($request, $point, $customer);
        try {
            $ledger = $this->ledger($point, $data, $snapshot, $record);
        } catch (ConnectionException | RuntimeException $e) {
            return response()->json(['message' => 'No fue posible verificar los movimientos para generar el reporte.'], 502);
        }
        $amount = ($record['source'] ?? '') === 'customer_balance' && empty($snapshot['range']['start_date']) ? $record['amount'] : $ledger['amount'];
        return response()->json(['data' => [
            'point' => ['id' => $point, 'name' => config("points_of_sale.$point.name")],
            'customer' => ['id' => $record['id'], 'name' => $record['name']],
            ...$ledger, 'amount' => $amount, 'adjustment' => round($amount - $ledger['amount'], 2), 'total' => count($ledger['credits']), 'paid_error' => null,
            'over_60' => $record['over_60'], 'over_90' => $record['over_90'], 'over_120' => $record['over_120'],
            'as_of' => $snapshot['as_of'], 'updated_at' => $snapshot['updated_at'],
            'generated_at' => now('America/Bogota')->toIso8601String(),
        ]])->header('Cache-Control', 'private, no-store');
    }
}
