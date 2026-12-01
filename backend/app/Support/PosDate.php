<?php
namespace App\Support;
use Carbon\CarbonImmutable;
use RuntimeException;
class PosDate {
    public static function day(mixed $value): string {
        if (!is_string($value)) throw new RuntimeException('La sede no proporciona una fecha válida para este registro.');
        $token = preg_split('/[ T]/', trim($value))[0];
        foreach (['Y-m-d', 'm/d/Y', 'd-m-Y'] as $format) {
            try {
                $date = CarbonImmutable::createFromFormat('!'.$format, $token, 'America/Bogota');
                if ($date && $date->format($format) === $token) return $date->toDateString();
            } catch (\Throwable $e) { }
        }
        throw new RuntimeException('No se pudo verificar la fecha de un movimiento.');
    }
}
