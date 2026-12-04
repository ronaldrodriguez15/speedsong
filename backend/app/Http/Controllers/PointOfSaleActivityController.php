<?php

namespace App\Http\Controllers;

use App\Services\PointOfSaleActivity;
use App\Support\DateRange;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Http\Client\ConnectionException;
use RuntimeException;

class PointOfSaleActivityController extends Controller
{
    public function expenses(Request $request, string $point, PointOfSaleActivity $loader)
    {
        return $this->report($request, $point, $loader, 'expenses');
    }

    public function returns(Request $request, string $point, PointOfSaleActivity $loader)
    {
        return $this->report($request, $point, $loader, 'returns');
    }

    private function report(Request $request, string $point, PointOfSaleActivity $loader, string $kind)
    {
        $points = config('points_of_sale');
        abort_unless($point === 'all' || isset($points[$point]), 404);
        abort_unless($point === 'all' || $request->user()->canAccessPoint($point), 403);
        $selected = $point === 'all' ? $request->user()->accessiblePoints() : [$point => $points[$point]];
        abort_unless($selected, 403);
        $data = $request->validate(['page' => 'nullable|integer|min:1', 'search' => 'nullable|string|max:150', 'refresh' => 'nullable|boolean']);
        $range = DateRange::read($request);
        if (empty($range['start_date'])) $range = $kind === 'expenses' ? [] : ['start_date' => now('America/Bogota')->startOfMonth()->toDateString(), 'end_date' => now('America/Bogota')->toDateString()];
        try {
            $allRows = []; $summaries = []; $updatedAt = null;
            $search = mb_strtolower(trim($data['search'] ?? ''));
            foreach ($selected as $id => $configuration) {
                if (empty($configuration['api_key']) || !filter_var($configuration['url'], FILTER_VALIDATE_URL) || parse_url($configuration['url'], PHP_URL_SCHEME) !== 'https') {
                    return response()->json(['message' => 'La configuración de '.$configuration['name'].' está incompleta.'], 503);
                }
                $result = $this->loadPoint($request, $id, $configuration, $loader, $kind, $range);
                $updatedAt = $updatedAt === null || $result['updated_at'] < $updatedAt ? $result['updated_at'] : $updatedAt;
                $rows = array_values(array_filter($result['rows'], fn ($row) => DateRange::includes($row['date'], $range) && ($search === '' || str_contains(mb_strtolower(implode(' ', [
                    $row['id'], $row['description'], $row['customer'] ?? '', $row['category'] ?? '', $row['payment'] ?? '',
                    $row['reason'] ?? '', $row['note'] ?? '', ...array_column($row['products'] ?? [], 'name'), ...array_column($row['products'] ?? [], 'sku'),
                ])), $search))));
                $summaries[] = ['id' => $id, 'name' => $configuration['name'], 'count' => count($rows),
                    'amount' => array_sum(array_map(fn ($row) => (int) round($row['amount'] * 100), $rows)) / 100,
                    'units' => array_sum(array_column($rows, 'units'))];
                foreach ($rows as $row) $allRows[] = [...$row, 'point' => $id, 'point_name' => $configuration['name']];
            }
            $rows = $allRows;
            usort($rows, fn ($a, $b) => strcmp($b['date'], $a['date']) ?: strcmp($a['point'], $b['point']) ?: strnatcmp($b['id'], $a['id']));
            $total = count($rows); $page = (int) ($data['page'] ?? 1);
            $sum = fn ($field) => array_sum(array_map(fn ($row) => (int) round(($row[$field] ?? 0) * 100), $rows)) / 100;
            return response()->json(['data' => array_slice($rows, ($page - 1) * 10, 10), 'total' => $total,
                'current_page' => $page, 'last_page' => max(1, (int) ceil($total / 10)), 'point' => $point, 'points' => $summaries, 'per_page' => 10,
                'summary' => ['count' => $total, 'amount' => $sum('amount'), 'tax' => $sum('tax'), 'units' => array_sum(array_column($rows, 'units'))],
                'start_date' => $range['start_date'] ?? null, 'end_date' => $range['end_date'] ?? null, 'updated_at' => $updatedAt]);
        } catch (ConnectionException $e) {
            return response()->json(['message' => 'No fue posible conectar con la sede. Intenta nuevamente.'], 502);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 502);
        }
    }
    private function loadPoint(Request $request, string $point, array $configuration, PointOfSaleActivity $loader, string $kind, array $range): array
    {
        // Expenses are fetched without upstream date filters. Cache the complete
        // validated history once, then derive every requested range from it.
        $sourceRange = $kind === 'expenses' ? [] : $range;
        $key = 'pos-activity-v2:'.$kind.':'.$point.':'.hash('sha256', $configuration['url'].$configuration['api_key'].json_encode($sourceRange));
        $coverageKey = 'pos-returns-coverage-v1:'.$point.':'.hash('sha256', $configuration['url'].$configuration['api_key']);
        $result = $request->boolean('refresh') ? null : Cache::get($key);
        if ($result === null && $kind === 'returns' && !$request->boolean('refresh')) {
            // A complete larger sales report also covers its individual days.
            // Never use a narrower report to answer a wider range.
            foreach (Cache::get($coverageKey, []) as $coverage) {
                if ($coverage['start_date'] <= $range['start_date'] && $coverage['end_date'] >= $range['end_date']) {
                    $result = Cache::get($coverage['key']);
                    if ($result !== null) break;
                }
            }
        }
        if ($result === null) {
            // Replace only after a complete successful refresh.
            $result = $loader->load($configuration, $kind, $sourceRange);
            Cache::put($key, $result, 120);
            if ($kind === 'returns') {
                $coverages = array_values(array_filter(Cache::get($coverageKey, []), fn ($entry) => $entry['key'] !== $key));
                array_unshift($coverages, ['key' => $key, ...$sourceRange]);
                Cache::put($coverageKey, array_slice($coverages, 0, 8), 120);
            }
        }
        return $result;
    }

}
