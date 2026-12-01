<?php

namespace App\Http\Controllers;

use App\Services\PointOfSaleAudit;
use App\Support\DateRange;
use Illuminate\Http\Request;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use RuntimeException;

class PointOfSaleAuditController extends Controller
{
    public function index(Request $request, string $point, PointOfSaleAudit $audit)
    {
        $points = config('points_of_sale');
        abort_unless(isset($points[$point]), 404);
        abort_unless($request->user()->canAccessPoint($point), 403);
        $data = $request->validate(['page' => 'nullable|integer|min:1|max:100000', 'action' => 'nullable|in:all,ADD,MODIFY,DELETE,VIEW', 'refresh' => 'nullable|boolean']);
        $range = DateRange::read($request);
        if (empty($range['start_date'])) $range = ['start_date' => now('America/Bogota')->toDateString(), 'end_date' => now('America/Bogota')->toDateString()];
        $configuration = $points[$point];
        if (empty($configuration['api_key']) || !filter_var($configuration['url'], FILTER_VALIDATE_URL) || parse_url($configuration['url'], PHP_URL_SCHEME) !== 'https') {
            return response()->json(['message' => 'La configuración de esta sede está incompleta.'], 503);
        }
        $page = (int) ($data['page'] ?? 1); $action = $data['action'] ?? 'all';
        $key = 'pos-audit-v1:'.$point.':'.hash('sha256', $configuration['url'].$configuration['api_key'].json_encode([$range, $action, $page]));
        try {
            if ($request->boolean('refresh')) Cache::forget($key);
            $report = Cache::remember($key, 60, fn () => $audit->page($configuration, $range, $action, $page));
            return response()->json(['point' => $point, ...$report]);
        } catch (ConnectionException $e) {
            return response()->json(['message' => 'No fue posible conectar con la sede para consultar su registro.'], 502);
        } catch (RuntimeException $e) {
            if (in_array($e->getCode(), [401, 403, 404], true)) {
                return response()->json(['point' => $point, 'availability' => $e->getCode() === 404 ? 'unavailable' : 'denied', 'message' => $e->getMessage()]);
            }
            return response()->json(['message' => $e->getMessage()], 502);
        }
    }
}
