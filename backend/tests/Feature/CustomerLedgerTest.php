<?php
namespace Tests\Feature;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class CustomerLedgerTest extends TestCase
{
    use RefreshDatabase;
    protected function setUp(): void {
        parent::setUp(); Cache::flush(); Http::preventStrayRequests();
        foreach (['villa', 'bmanga', 'cucuta'] as $point) config(["points_of_sale.$point.api_key" => 'test-key']);
        $this->actingAs(User::factory()->create(['is_admin' => true]));
    }
    private function sale($id, $amount, $payment = false, $date = '2026-11-02', $extra = []): array {
        return [...['sale_id' => $id, 'customer_id' => '7', 'customer_first_name' => 'Ana', 'sale_time' => $date.' 10:00:00', 'store_account_payment' => $payment,
            'payments' => [['payment_type' => $payment ? 'Efectivo' : 'Línea de crédito', 'payment_amount' => $amount, 'payment_date' => $date.' 10:00:00']]], ...$extra];
    }
    public function test_missing_reports_use_customer_balances_and_all_actual_abonos_without_double_subtraction(): void {
        Http::fake([
            '*/reports/store_account_outstanding*' => Http::response('', 404),
            '*/customers*' => Http::response([['person_id' => 7, 'first_name' => 'Ana', 'balance' => 60], ['person_id' => 8, 'balance' => 0]]),
            '*/sales?*' => Http::response([$this->sale(1, 100, false, '2026-11-02', ['sale_time' => '11/02/2026 04:12 pm']), $this->sale(2, 40, true), $this->sale(3, 20), $this->sale(4, 20, true), $this->sale(5, 999, true, '2026-11-02', ['deleted' => true])]),
        ]);
        foreach (['villa', 'bmanga', 'cucuta'] as $point) {
            $snapshot = $this->getJson("/api/points-of-sale/$point/receivables")->assertOk()->assertJsonPath('summary.amount', 60)->assertJsonPath('summary.sale_count', null)->json('snapshot_id');
            $this->getJson("/api/points-of-sale/$point/receivables/7/credits?snapshot=$snapshot")->assertOk()->assertJsonPath('value', 60)->assertJsonPath('charges', 120)->assertJsonPath('paid', 60)->assertJsonPath('adjustment', 0);
            $this->getJson("/api/points-of-sale/$point/receivables/7/credits?snapshot=$snapshot&tab=paid")->assertOk()->assertJsonPath('value', 60)->assertJsonCount(2, 'data');
            $this->getJson("/api/points-of-sale/$point/receivables/7/report?snapshot=$snapshot")->assertOk()->assertJsonCount(2, 'data.payments')->assertJsonPath('data.amount', 60);
        }
    }
    public function test_range_includes_payment_only_customers_and_does_not_call_customers_per_client(): void {
        Http::fake(['*/sales?*' => Http::response([$this->sale(1, 100, false, '2026-10-01'), $this->sale(2, 30, true)])]);
        $snapshot = $this->getJson('/api/points-of-sale/villa/receivables?start_date=2026-11-01&end_date=2026-11-03')->assertOk()->assertJsonPath('summary.amount', -30)->json('snapshot_id');
        $this->getJson("/api/points-of-sale/villa/receivables/7/credits?snapshot=$snapshot&tab=paid")->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('value', 30);
        Http::assertSentCount(1);
    }
    public function test_ledger_paginates_and_rejects_a_customer_filter_ignored_by_remote(): void {
        $service = app(\App\Services\CustomerLedger::class);
        Http::fake(['*/sales?*' => Http::sequence()->push([$this->sale(1, 100)], 200, ['x-total-records' => '2'])->push([$this->sale(2, 30, true)], 200, ['x-total-records' => '2'])]);
        $this->assertEquals(70, $service->load(config('points_of_sale.villa'), '7')['amount']);
        Http::assertSentCount(2);
        Http::fake(['*/sales?*' => Http::response([$this->sale(3, 100, false, '2026-11-02', ['customer_id' => '8'])])]);
        $this->expectException(\RuntimeException::class);
        $service->load(config('points_of_sale.villa'), '7');
    }
}
