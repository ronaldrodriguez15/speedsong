<?php

namespace App\Services;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class PointOfSaleFailure
{
    public static function fromResponse(array $point, string $endpoint, Response $response): RuntimeException
    {
        $status = $response->status();
        // Do not log credentials, response bodies, customer data or redirect URLs.
        Log::warning('POS upstream HTTP failure', [
            'point' => $point['name'] ?? 'POS',
            'endpoint' => $endpoint,
            'status' => $status,
        ]);
        $reason = match (true) {
            $status >= 300 && $status < 400 => 'La API redirige la consulta. Revisa la URL HTTPS configurada para la sede.',
            $status === 401 => 'La sede no autorizó esta solicitud. El estado HTTP por sí solo no confirma una clave incorrecta; revisa los registros de la API de origen.',
            $status === 403 => 'Acceso rechazado por la API o el servidor de la sede. Revisa permisos y bloqueos de la IP de producción.',
            $status === 404 => 'La ruta de la API no existe. Revisa la URL y la versión de la API de la sede.',
            $status === 429 => 'La sede alcanzó su límite de consultas. Espera un minuto antes de actualizar.',
            $status >= 500 => 'La API o el servidor de la sede falló. Revisa sus registros de errores.',
            default => 'La API de la sede devolvió una respuesta no válida.',
        };
        return new RuntimeException("Error de la sede (HTTP $status). $reason");
    }
}
