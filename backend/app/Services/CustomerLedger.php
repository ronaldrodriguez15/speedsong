<?php
namespace App\Services;

use App\Support\DateRange;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

class CustomerLedger
{
    public function load(array $point, string $customer, array $range = []): array
    {
        $credits = []; $payments = []; $seen = []; $offset = 0; $complete = false;
        $started = microtime(true); $today = CarbonImmutable::now('America/Bogota')->startOfDay();
        for ($page = 0; $page < 40; $page++) {
            if (microtime(true) - $started > 45) throw new RuntimeException('El historial es demasiado amplio. Selecciona un rango de fechas menor.');
            $response = Http::acceptJson()->withHeaders(['x-api-key' => $point['api_key']])->connectTimeout(5)->timeout(15)
                ->withOptions(['verify' => config('pos.ca_bundle') ?: true, 'allow_redirects' => false])
                ->get(rtrim($point['url'], '/').'/index.php/api/v1/sales', [
                    ...($customer === '*' ? [] : ['customer_id' => $customer]), 'start_date' => ($range['start_date'] ?? '1970-01-01').' 00:00:00',
                    'end_date' => ($range['end_date'] ?? $today->toDateString()).' 23:59:59', 'verbosity' => 'full', 'limit' => 500, 'offset' => $offset,
                ]);
            if (!$response->successful()) throw new RuntimeException('No fue posible consultar los movimientos del cliente.');
            $sales = $response->json();
            if (!is_array($sales) || !array_is_list($sales)) throw new RuntimeException('El historial de movimientos tiene un formato inválido.');
            foreach ($sales as $sale) {
                if (!isset($sale['sale_id']) || isset($seen[$sale['sale_id']]) || ($customer !== '*' && (string) ($sale['customer_id'] ?? '') !== $customer)) throw new RuntimeException('La sede no devolvió un historial completo y exclusivo de este cliente.');
                $seen[$sale['sale_id']] = true;
                if (empty($sale['customer_id'])) continue;
                $identity = ['customer_id' => (string) $sale['customer_id'], 'name' => trim(($sale['customer_first_name'] ?? '').' '.($sale['customer_last_name'] ?? ''))];
                if (filter_var($sale['deleted'] ?? false, FILTER_VALIDATE_BOOLEAN) || (int) ($sale['suspended'] ?? 0) !== 0) continue;
                $date = \App\Support\PosDate::day($sale['sale_time'] ?? null);
                if (!is_array($sale['payments'] ?? null)) throw new RuntimeException('Faltan pagos en el historial.');
                $isPayment = filter_var($sale['store_account_payment'] ?? false, FILTER_VALIDATE_BOOLEAN) || ($sale['mode'] ?? '') === 'store_account_payment';
                $charge = 0;
                foreach ($sale['payments'] as $i => $payment) {
                    $amount = $this->cents($payment['payment_amount'] ?? null);
                    $type = Str::lower(Str::ascii(trim($payment['payment_type'] ?? '')));
                    $isCredit = in_array($type, ['linea de credito', 'store account', 'credito'], true);
                    if (!$isPayment && $isCredit) $charge += $amount;
                    if ($isPayment && !$isCredit && $amount !== 0) {
                        $paymentDate = \App\Support\PosDate::day($payment['payment_date'] ?? $date);
                        $payments[] = [...$identity, 'id' => $sale['sale_id'].':'.$i, 'reference' => 'Abono '.$sale['sale_id'], 'sale_date' => $paymentDate,
                            'age_days' => (int) CarbonImmutable::parse($paymentDate, 'America/Bogota')->diffInDays($today, false),
                            'amount' => $amount / 100, 'comment' => trim(($payment['payment_type'] ?? '').' · '.($sale['comment'] ?? ''))];
                    }
                }
                if ($charge !== 0) $credits[] = [...$identity, 'id' => (string) $sale['sale_id'], 'reference' => 'Venta '.$sale['sale_id'], 'sale_date' => $date,
                    'age_days' => (int) CarbonImmutable::parse($date, 'America/Bogota')->diffInDays($today, false),
                    'amount' => $charge / 100, 'comment' => $sale['comment'] ?? ''];
            }
            $offset += count($sales); $total = $response->header('x-total-records');
            if (ctype_digit($total) ? $offset >= (int) $total : count($sales) < 500) { $complete = true; break; }
            if (!$sales) throw new RuntimeException('El historial está incompleto.');
        }
        if (!$complete) throw new RuntimeException('El historial supera el límite de consulta. No se muestran totales parciales.');
        $credits = array_values(array_filter($credits, fn ($row) => DateRange::includes($row['sale_date'], $range)));
        $payments = array_values(array_filter($payments, fn ($row) => DateRange::includes($row['sale_date'], $range)));
        usort($credits, fn ($a, $b) => [$a['sale_date'], $a['id']] <=> [$b['sale_date'], $b['id']]);
        usort($payments, fn ($a, $b) => [$b['sale_date'], $b['id']] <=> [$a['sale_date'], $a['id']]);
        $sum = fn ($rows) => array_sum(array_map(fn ($r) => $this->cents($r['amount']), $rows)) / 100;
        return ['credits' => $credits, 'payments' => $payments, 'charges' => $sum($credits), 'paid' => $sum($payments), 'amount' => round($sum($credits) - $sum($payments), 2)];
    }

    private function cents(mixed $value): int {
        if (!is_numeric($value) || !is_finite((float) $value)) throw new RuntimeException('Un movimiento contiene un importe inválido.');
        return (int) round((float) $value * 100);
    }
}
