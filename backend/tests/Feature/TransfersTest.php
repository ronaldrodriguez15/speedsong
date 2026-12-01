<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class TransfersTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        Http::preventStrayRequests();
        foreach (array_keys(config('points_of_sale')) as $point) config(["points_of_sale.$point.api_key" => 'test']);
    }

    public function test_only_admins_can_search_transfer_products(): void
    {
        $url = '/api/transfers/products?point=bodega&search=REF';
        $this->getJson($url)->assertUnauthorized();
        $this->actingAs(User::factory()->create(['point_ids' => ['bodega', 'villa']]))->getJson($url)->assertForbidden();
        Http::assertNothingSent();
    }

    public function test_search_requires_a_reference_and_distinct_valid_points(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        foreach ([['point' => 'bodega', 'other_point' => 'bodega', 'search' => 'REF'],
            ['point' => 'all', 'search' => 'REF'], ['point' => 'bodega', 'search' => ' '],
            ['point' => 'bodega', 'other_point' => 'invalid', 'search' => 'REF'],
            ['point' => 'bodega', 'search' => 'REF;OTHER']] as $query) {
            $this->getJson('/api/transfers/products?'.http_build_query($query))->assertUnprocessable();
        }
        Http::assertNothingSent();
    }

    public function test_search_keeps_each_store_product_identity_and_stock(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(fn ($request) => Http::response([
            ['item_id' => 7, 'product_id' => 'REF', 'name' => 'Producto', 'locations' => ['1' => ['quantity' => str_contains($request->url(), '/bodega/') ? 12 : 3]]],
        ], 200, ['x-total-records' => '1']));
        $this->getJson('/api/transfers/products?point=bodega&other_point=villa&search=REF')->assertOk()
            ->assertJsonPath('data.rows.0.id', 'bodega:7')->assertJsonPath('data.rows.0.total', 12);
        $this->getJson('/api/transfers/products?point=villa&other_point=bodega&search=REF')->assertOk()
            ->assertJsonPath('data.rows.0.id', 'villa:7')->assertJsonPath('data.rows.0.total', 3);
        Http::assertSentCount(2);
        Http::assertSent(fn ($request) => $request['search'] === 'REF' && $request['search_field'] === 'product_id');
        Http::assertNotSent(fn ($request) => $request->method() !== 'GET');
    }

    public function test_remote_failure_is_not_reported_as_an_empty_search(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(fn () => Http::response([], 503));
        $this->getJson('/api/transfers/products?point=villa&search=REF')->assertStatus(502)->assertJsonMissingPath('data');
    }

    public function test_search_by_name_preserves_reference_and_reports_each_store_price(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(fn ($request) => Http::response([
            ['item_id' => 7, 'product_id' => 'G-100', 'name' => 'Guitarra, acústica', 'unit_price' => '150000',
                'locations' => ['1' => ['quantity' => str_contains($request->url(), '/bodega/') ? 12 : 3,
                    'unit_price' => str_contains($request->url(), '/bodega/') ? null : '165000']]],
        ], 200, ['x-total-records' => '1']));
        $this->getJson('/api/transfers/products?'.http_build_query(['point' => 'bodega', 'search' => 'Guitarra, acústica', 'field' => 'name']))
            ->assertOk()->assertJsonPath('data.rows.0.reference', 'G-100')->assertJsonPath('data.rows.0.name', 'Guitarra, acústica')
            ->assertJsonPath('data.rows.0.price', 150000)->assertJsonPath('data.rows.0.total', 12);
        $this->getJson('/api/transfers/products?point=villa&other_point=bodega&search=G-100&field=product_id')
            ->assertOk()->assertJsonPath('data.rows.0.price', 165000)->assertJsonPath('data.rows.0.total', 3);
        Http::assertSent(fn ($request) => $request['search_field'] === 'name' && $request['sort_col'] === 'name');
        Http::assertSent(fn ($request) => $request['search_field'] === 'product_id' && $request['search'] === 'G-100');
        Http::assertNotSent(fn ($request) => $request->method() !== 'GET');
    }

    public function test_missing_prices_are_not_zero_and_invalid_search_fields_are_rejected(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        $this->getJson('/api/transfers/products?point=bodega&search=REF&field=cost_price')->assertUnprocessable();
        Http::assertNothingSent();
        Http::fake(['*' => Http::response([
            ['item_id' => 1, 'product_id' => 'A', 'name' => 'Sin precio', 'locations' => [['quantity' => 2]]],
            ['item_id' => 2, 'product_id' => 'B', 'name' => 'Precio cero', 'unit_price' => 0, 'locations' => [['quantity' => 3]]],
        ])]);
        $this->getJson('/api/transfers/products?point=bodega&search=REF')->assertOk()
            ->assertJsonPath('data.rows.0.price', null)->assertJsonPath('data.rows.1.price', 0);
    }
}
