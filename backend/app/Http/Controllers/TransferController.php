<?php

namespace App\Http\Controllers;

use App\Services\InventoryPage;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use RuntimeException;

class TransferController extends Controller
{
    public function products(Request $request, InventoryPage $inventory)
    {
        abort_unless($request->user()->canAccessModule('transferencias'), 403, 'Solo los administradores pueden consultar transferencias.');
        $points = $request->user()->accessiblePoints();
        $data = $request->validate([
            'point' => ['required', 'string', Rule::in(array_keys($points))],
            'other_point' => ['nullable', 'string', 'different:point', Rule::in(array_keys($points))],
            'search' => ['required', 'string', 'max:100', Rule::when($request->input('field', 'product_id') === 'product_id', ['not_regex:/[,;\r\n]/'])],
            'field' => ['nullable', 'in:product_id,name'],
            'page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $range = \App\Support\DateRange::read($request);
        $point = $points[$data['point']];
        if (empty($point['api_key']) || !filter_var($point['url'], FILTER_VALIDATE_URL) || parse_url($point['url'], PHP_URL_SCHEME) !== 'https') {
            return response()->json(['message' => 'La configuración de esta sede está incompleta.'], 503);
        }
        try {
            return response()->json(['data' => $inventory->get([$data['point'] => $point], [trim($data['search'])], $data['field'] ?? 'product_id', (int) ($data['page'] ?? 1), $range)]);
        } catch (RuntimeException $error) {
            return response()->json(['message' => $error->getMessage()], 502);
        }
    }
}
