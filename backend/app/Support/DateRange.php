<?php
namespace App\Support;
use Illuminate\Http\Request;
class DateRange {
    public static function read(Request $request): array {
        return $request->validate([
            'start_date' => ['nullable', 'required_with:end_date', 'date_format:Y-m-d'],
            'end_date' => ['nullable', 'required_with:start_date', 'date_format:Y-m-d', 'after_or_equal:start_date'],
        ]);
    }
    public static function includes(mixed $date, array $range): bool {
        if (empty($range['start_date'])) return true;
        $day = PosDate::day($date);
        return $day >= $range['start_date'] && $day <= $range['end_date'];
    }
}
