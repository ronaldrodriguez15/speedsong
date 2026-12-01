<?php

namespace App\Services;

use App\Support\PosDate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

class PointOfSaleAudit
{
    public function page(array $point, array $range, string $action, int $page): array
    {
        $response = Http::acceptJson()->withHeaders(['x-api-key' => $point['api_key']])
            ->connectTimeout(5)->timeout(20)
            ->withOptions(['allow_redirects' => false, 'verify' => config('pos.ca_bundle') ?: true])
            ->get(rtrim($point['url'], '/').'/index.php/api/v1/reports/audit_trail', [
                ...$range, 'action' => $action, 'module' => 'all', 'limit' => 21, 'offset' => ($page - 1) * 20,
            ]);
        if (!$response->successful()) throw new RuntimeException(match ($response->status()) {
            404 => 'La API de esta sede no ofrece el reporte de auditoría.',
            401, 403 => 'La clave API de esta sede no tiene permiso para consultar el registro.',
            default => 'No fue posible consultar el registro de esta sede. Intenta nuevamente.',
        }, $response->status());
        $rows = $response->json('data.rows');
        $columns = $response->json('data.columns');
        if ($response->json('report_key') !== 'audit_trail' || !is_array($rows) || !array_is_list($rows) || !is_array($columns)) {
            throw new RuntimeException('El reporte de auditoría devolvió un formato inesperado.');
        }
        $effective = $this->effectiveRange($this->text($response->json('subtitle')));
        $warning = $effective === null ? 'La sede no informa un rango verificable para este reporte.'
            : ($effective !== $range ? 'La sede devolvió un período diferente al solicitado. Revisa el permiso para cambiar fechas de reportes en el sistema de origen.' : null);
        $data = []; $seen = [];
        foreach (array_slice($rows, 0, 20) as $row) {
            if (!is_array($row)) throw new RuntimeException('El reporte contiene un registro inválido.');
            if (array_is_list($row)) {
                if (count($columns) !== count($row)) throw new RuntimeException('El detalle de auditoría no coincide con sus columnas.');
                $row = array_combine($columns, $row);
            }
            $fields = [];
            foreach ($row as $key => $value) $fields[Str::lower(Str::ascii(trim($key)))] = $this->text($value);
            $id = $fields['id'] ?? $fields['carne de identidad'] ?? $fields['identificador'] ?? '';
            $date = $fields['fecha'] ?? $fields['date'] ?? '';
            $operation = $fields['accion'] ?? $fields['action'] ?? '';
            if ($id === '' || $date === '' || $operation === '' || isset($seen[$id])) throw new RuntimeException('El reporte contiene registros incompletos o repetidos. Actualiza la consulta.');
            $seen[$id] = true;
            $day = PosDate::day($date);
            if ($effective && ($day < $effective['start_date'] || $day > $effective['end_date'])) {
                $warning = 'Hay eventos fuera del período informado por la sede. Verifica los permisos de fechas del reporte de origen.';
            }
            $data[] = ['id' => $id, 'employee' => $fields['empleado'] ?? $fields['employee'] ?? '',
                'module' => $fields['modulo'] ?? $fields['module'] ?? '',
                'record' => $fields['registro'] ?? $fields['record'] ?? $fields['record id'] ?? '',
                'action' => $operation, 'date' => $date, 'information' => $fields['informacion'] ?? $fields['information'] ?? ''];
        }
        return ['availability' => 'available', 'data' => $data, 'has_more' => count($rows) > 20,
            'current_page' => $page, 'requested_range' => $range, 'effective_range' => $effective,
            'warning' => $warning, 'updated_at' => now('America/Bogota')->toIso8601String()];
    }

    private function text(mixed $value): string
    {
        if ($value === null) return '';
        if (!is_scalar($value)) throw new RuntimeException('La sede devolvió un campo de auditoría con formato inesperado.');
        return trim(html_entity_decode(strip_tags((string) $value), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }

    private function effectiveRange(string $subtitle): ?array
    {
        preg_match_all('/\b(?:\d{4}-\d{2}-\d{2}|\d{2}-\d{2}-\d{4}|\d{2}\/\d{2}\/\d{4})\b/', $subtitle, $matches);
        if (count($matches[0]) !== 2) return null;
        try {
            return ['start_date' => PosDate::day($matches[0][0]), 'end_date' => PosDate::day($matches[0][1])];
        } catch (RuntimeException $e) { return null; }
    }
}
