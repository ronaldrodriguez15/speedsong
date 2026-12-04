<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PointOfSaleActivityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp(); Cache::flush(); Http::preventStrayRequests();
        foreach (array_keys(config('points_of_sale')) as $point) config(["points_of_sale.$point.api_key" => 'secret-test-key']);
        $this->travelTo(\Carbon\Carbon::parse('2026-12-01 10:00:00', 'America/Bogota'));
    }

    private function expense(int $id, array $extra = []): array
    {
        return [...['id' => $id, 'expense_date' => '2026-12-01 12:00:00', 'expense_amount' => '100.25', 'expense_tax' => '19.05',
            'expense_description' => 'Transporte', 'expense_type' => 'Logística', 'expense_payment_type' => 'Contado'], ...$extra];
    }

    private function sale(int $id, array $extra = []): array
    {
        return [...['sale_id' => $id, 'sale_time' => '2026-12-01 12:00:00', 'total' => '-100',
            'customer_first_name' => 'Ana', 'customer_last_name' => 'Pérez',
            'cart_items' => [['name' => 'Guitarra', 'product_id' => 'G-1', 'quantity' => -1]]], ...$extra];
    }

    public function test_authentication_module_and_point_permissions_are_enforced(): void
    {
        foreach (['expenses' => 'gastos', 'returns' => 'garantias'] as $endpoint => $module) {
            $this->app['auth']->forgetGuards();
            $this->getJson("/api/points-of-sale/villa/$endpoint")->assertUnauthorized();
            $user = User::factory()->create(['module_ids' => [], 'point_ids' => ['villa']]);
            $this->actingAs($user)->getJson("/api/points-of-sale/villa/$endpoint")->assertForbidden();
            $user->forceFill(['module_ids' => [$module]])->save();
            $this->getJson("/api/points-of-sale/bodega/$endpoint")->assertForbidden();
            $this->getJson("/api/points-of-sale/missing/$endpoint")->assertNotFound();
            $this->getJson("/api/points-of-sale/villa/$endpoint?start_date=2026-12-03&end_date=2026-12-01")->assertUnprocessable();
        }
        Http::assertNothingSent();
    }

    public function test_expenses_paginate_upstream_filter_dates_and_search_before_local_pagination(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push(array_map(fn ($id) => $this->expense($id), range(1, 100)), 200, ['x-total-records' => '102'])
            ->push([$this->expense(101, ['expense_date' => '2026-11-30']), $this->expense(102, ['expense_description' => 'Arriendo'])], 200, ['x-total-records' => '102']);
        $this->getJson('/api/points-of-sale/villa/expenses?start_date=2026-12-01&end_date=2026-12-01')->assertOk()->assertJsonCount(10, 'data')
            ->assertJsonPath('total', 101)->assertJsonPath('summary.amount', 10125.25)->assertJsonPath('summary.tax', 1924.05)
            ->assertJsonPath('start_date', '2026-12-01')->assertDontSee('secret-test-key');
        $this->getJson('/api/points-of-sale/villa/expenses?start_date=2026-12-01&end_date=2026-12-01&search=Arriendo')->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', '102');
        $this->getJson('/api/points-of-sale/villa/expenses?start_date=2026-12-01&end_date=2026-12-01&page=11')->assertOk()->assertJsonCount(1, 'data');
        Http::assertSentCount(2);
        Http::assertSent(fn ($r) => str_contains($r->url(), '/expenses') && $r['limit'] === 100 && $r['offset'] === 100);
    }

    public function test_expenses_without_dates_include_history_and_explicit_dates_still_filter(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(['*' => Http::response([
            $this->expense(1, ['expense_date' => '2024-12-15']),
            $this->expense(2, ['expense_date' => '2026-11-25']),
        ], 200)]);
        $this->getJson('/api/points-of-sale/villa/expenses')->assertOk()->assertJsonPath('total', 2)
            ->assertJsonPath('start_date', null)->assertJsonPath('end_date', null)->assertJsonPath('summary.amount', 200.5);
        $this->getJson('/api/points-of-sale/villa/expenses?start_date=2026-12-01&end_date=2026-12-01')
            ->assertOk()->assertJsonPath('total', 0);
        $this->getJson('/api/points-of-sale/villa/expenses?start_date=2026-11-01&end_date=2026-11-30')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', '2');
        $this->getJson('/api/points-of-sale/villa/expenses')->assertOk()->assertJsonPath('total', 2);
        Http::assertSentCount(1);
    }

    public function test_villa_expenses_reuse_complete_history_for_month_today_and_yesterday(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push([
            $this->expense(1),
            $this->expense(2, ['expense_date' => '2026-11-30']),
            $this->expense(3, ['expense_date' => '2026-11-15']),
            $this->expense(4, ['expense_date' => '2025-01-01']),
        ], 200)->push(['message' => 'private-key'], 401);
        $base = '/api/points-of-sale/villa/expenses';
        $this->getJson($base.'?start_date=2026-11-02&end_date=2026-12-01')
            ->assertOk()->assertJsonPath('total', 3)->assertJsonPath('summary.amount', 300.75);
        $this->getJson($base.'?start_date=2026-12-01&end_date=2026-12-01')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', '1');
        $this->getJson($base.'?start_date=2026-11-30&end_date=2026-11-30')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', '2');
        Http::assertSentCount(1);
        $this->getJson($base.'?refresh=1')->assertStatus(502)->assertDontSee('private-key')->assertDontSee('permisos');
        // An unsuccessful refresh must not erase a still-valid complete history.
        $this->getJson($base.'?start_date=2026-12-01&end_date=2026-12-01')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', '1');
        Http::assertSentCount(2);
    }

    public function test_returns_include_mixed_exchanges_and_exclude_voids_suspended_and_payments(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(['*' => Http::response([
            $this->sale(1), $this->sale(2, ['total' => '25']), $this->sale(3, ['total' => 0]),
            $this->sale(4, ['deleted' => true]), $this->sale(5, ['suspended' => 2]), $this->sale(6, ['store_account_payment' => true]),
            $this->sale(7, ['total' => '100', 'cart_items' => [['name' => 'Venta normal', 'quantity' => 1]]]),
            $this->sale(8, ['sale_time' => '2026-11-30']),
        ], 200)]);
        $this->getJson('/api/points-of-sale/villa/returns')->assertOk()->assertJsonPath('total', 3)
            ->assertJsonPath('summary.amount', -75)->assertJsonPath('summary.units', 3)
            ->assertJsonPath('data.0.customer', 'Ana Pérez')->assertJsonPath('data.0.products.0.quantity', 1);
        $this->getJson('/api/points-of-sale/villa/returns?search=G-1')->assertOk()->assertJsonPath('total', 3);
        Http::assertSent(fn ($r) => $r['verbosity'] === 'full' && $r['start_date'] === '2026-12-01 00:00:00' && $r['end_date'] === '2026-12-01 23:59:59');
        Http::assertSentCount(1);
    }

    public function test_villa_returns_reuse_only_complete_unexpired_covering_ranges(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push([
            $this->sale(1), $this->sale(2, ['sale_time' => '2026-11-30 12:00:00']),
            $this->sale(3, ['sale_time' => '2026-11-15 12:00:00']),
        ], 200)->push([], 200)->push([], 200)->push([], 200);
        $base = '/api/points-of-sale/villa/returns';
        $this->getJson($base.'?start_date=2026-11-02&end_date=2026-12-01')->assertOk()->assertJsonPath('total', 3);
        $this->getJson($base.'?start_date=2026-12-01&end_date=2026-12-01')->assertOk()->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.id', '1')->assertJsonPath('summary.amount', -100)->assertJsonPath('start_date', '2026-12-01');
        $this->getJson($base.'?start_date=2026-11-30&end_date=2026-11-30')->assertOk()->assertJsonPath('data.0.id', '2');
        Http::assertSentCount(1);
        // A larger range must be fetched, not incorrectly answered by the cached subset.
        $this->getJson($base.'?start_date=2026-10-01&end_date=2026-12-01')->assertOk();
        Http::assertSentCount(2);
        $this->getJson($base.'?start_date=2026-12-01&end_date=2026-12-01&refresh=1')->assertOk();
        Http::assertSentCount(3);
        $this->travel(121)->seconds();
        $this->getJson($base.'?start_date=2026-11-30&end_date=2026-11-30')->assertOk();
        Http::assertSentCount(4);
    }

    public function test_each_point_is_isolated_and_refresh_bypasses_cache(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(['*' => Http::response([], 200)]);
        foreach (array_keys(config('points_of_sale')) as $point) {
            foreach (['expenses', 'returns'] as $endpoint) $this->getJson("/api/points-of-sale/$point/$endpoint")->assertOk()->assertJsonPath('point', $point)->assertJsonPath('total', 0);
        }
        $this->getJson('/api/points-of-sale/villa/expenses?refresh=1')->assertOk();
        Http::assertSentCount(11);
    }

    public function test_incomplete_and_malformed_data_never_become_empty_successes(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push([$this->expense(1)], 200, ['x-total-records' => '2'])->push([], 200, ['x-total-records' => '2'])
            ->push([$this->expense(1, ['expense_amount' => 'invalid'])], 200)
            ->push([$this->sale(1, ['cart_items' => null])], 200)
            ->push(['message' => 'private server text'], 403)
            ->push([$this->expense(1), $this->expense(1)], 200);
        foreach (['expenses', 'expenses', 'returns', 'returns', 'expenses'] as $endpoint) {
            $this->getJson("/api/points-of-sale/villa/$endpoint")->assertStatus(502)->assertJsonMissingPath('data')->assertDontSee('private server text');
        }
    }
    public function test_all_points_merge_rows_paginate_and_reuse_individual_caches(): void
    {
        $this->actingAs(User::factory()->create(['module_ids' => ['gastos', 'garantias'], 'point_ids' => ['villa', 'local']]));
        foreach (['expenses', 'returns'] as $kind) {
            Cache::flush();
            $rows = array_map(fn ($id) => $kind === 'expenses' ? $this->expense($id) : $this->sale($id), range(1, 7));
            Http::fake(['*/'.($kind === 'expenses' ? 'expenses' : 'sales').'*' => Http::response($rows, 200)]);
            $url = '/api/points-of-sale/all/'.$kind.'?start_date=2026-12-01&end_date=2026-12-01';
            $first = $this->getJson($url)->assertOk()->assertJsonCount(10, 'data')->assertJsonCount(2, 'points')
                ->assertJsonPath('total', 14)->assertJsonPath('last_page', 2)->assertJsonPath('per_page', 10)
                ->assertJsonPath('summary.amount', $kind === 'expenses' ? 1403.5 : -1400);
            $second = $this->getJson($url.'&page=2')->assertOk()->assertJsonCount(4, 'data');
            $identities = collect([...$first->json('data'), ...$second->json('data')])->map(fn ($row) => $row['point'].':'.$row['id']);
            $this->assertCount(14, $identities->unique());
            $this->assertEqualsCanonicalizing(['villa', 'local'], array_column($first->json('points'), 'id'));
            $this->getJson('/api/points-of-sale/villa/'.$kind.'?start_date=2026-12-01&end_date=2026-12-01')
                ->assertOk()->assertJsonPath('total', 7);
            $this->getJson($url.'&search=missing')->assertOk()->assertJsonPath('total', 0)->assertJsonPath('summary.amount', 0);
            Http::assertSentCount(2);
        }
    }

    public function test_all_points_enforces_permissions_and_never_returns_partial_totals(): void
    {
        foreach (['expenses' => 'gastos', 'returns' => 'garantias'] as $kind => $module) {
            Cache::flush();
            $user = User::factory()->create(['module_ids' => [], 'point_ids' => ['villa', 'local']]);
            $this->actingAs($user)->getJson('/api/points-of-sale/all/'.$kind)->assertForbidden();
            $user->forceFill(['module_ids' => [$module], 'point_ids' => []])->save();
            $this->getJson('/api/points-of-sale/all/'.$kind)->assertForbidden();
            $user->forceFill(['point_ids' => ['villa', 'local']])->save();
            Http::fakeSequence()->push([$kind === 'expenses' ? $this->expense(1) : $this->sale(1)], 200)->push([], 401);
            $this->getJson('/api/points-of-sale/all/'.$kind)->assertStatus(502)->assertJsonMissingPath('summary');
        }
    }

}
