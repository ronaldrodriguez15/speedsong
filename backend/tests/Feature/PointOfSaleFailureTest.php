<?php

namespace Tests\Feature;

use App\Services\PointOfSaleReceivables;
use App\Services\PointOfSaleSales;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Tests\TestCase;

class PointOfSaleFailureTest extends TestCase
{
    public function test_sales_and_receivables_report_upstream_status_without_exposing_secrets(): void
    {
        Http::preventStrayRequests();
        Log::spy();
        $point = ['name' => 'Bodega', 'url' => 'https://pos.example', 'api_key' => 'secret-key'];
        $sequence = Http::sequence();
        foreach ([302, 401, 403, 429, 500, 503] as $status) {
            for ($i = 0; $i < 2; $i++) $sequence->push('private customer data', $status, ['Location' => 'https://example.com/secret']);
        }
        Http::fake(['*' => $sequence]);
        foreach ([302, 401, 403, 429, 500, 503] as $status) {
            foreach ([new PointOfSaleSales(), new PointOfSaleReceivables()] as $service) {
                try {
                    $service instanceof PointOfSaleSales
                        ? $service->daily($point, '2026-12-01') : $service->outstanding($point);
                    $this->fail('An upstream error must not become an empty successful report.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString("HTTP $status", $e->getMessage());
                    $this->assertStringNotContainsString('secret', $e->getMessage());
                    $this->assertStringNotContainsString('private customer data', $e->getMessage());
                    if ($status === 401) $this->assertStringNotContainsString('rechazó la clave', $e->getMessage());
                }
            }
        }
        Log::shouldHaveReceived('warning')->withArgs(fn ($message, $context) =>
            $message === 'POS upstream HTTP failure'
            && array_keys($context) === ['point', 'endpoint', 'status']
        )->times(12);
    }
}
