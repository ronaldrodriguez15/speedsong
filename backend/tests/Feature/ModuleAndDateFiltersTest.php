<?php
namespace Tests\Feature;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class ModuleAndDateFiltersTest extends TestCase
{
    use RefreshDatabase;
    protected function setUp(): void {
        parent::setUp(); Cache::flush(); Http::preventStrayRequests();
        config(['points_of_sale.villa.api_key' => 'test-key']);
    }
    public function test_module_checkboxes_persist_empty_selection_and_revoke_api_access(): void {
        $admin = User::factory()->create(['is_admin' => true]);
        $user = User::factory()->create(['point_ids' => ['villa'], 'module_ids' => ['cartera']]);
        $this->actingAs($user);
        foreach (['/inventory?field=product_id', '/points-of-sale/villa/sales', '/points-of-sale/villa/top-products', '/transfers/products?point=villa&search=A'] as $url) $this->getJson('/api'.$url)->assertForbidden();
        $this->actingAs($admin)->putJson('/api/users/'.$user->id, ['name' => $user->name, 'email' => $user->email, 'is_admin' => false, 'point_ids' => ['villa'], 'module_ids' => []])->assertOk()->assertJsonPath('module_ids', []);
        $this->actingAs($user->fresh())->getJson('/api/points-of-sale/villa/receivables')->assertForbidden();
        Http::assertNothingSent();
        $this->actingAs($admin)->putJson('/api/users/'.$user->id, ['name' => $user->name, 'email' => $user->email, 'is_admin' => false, 'point_ids' => ['villa'], 'module_ids' => ['usuarios']])->assertUnprocessable();
    }
    public function test_granted_transfer_module_still_enforces_assigned_points(): void {
        $this->actingAs(User::factory()->create(['point_ids' => ['villa'], 'module_ids' => ['transferencias']]));
        Http::fake(['*/items*' => Http::response([])]);
        $this->getJson('/api/transfers/products?point=villa&search=A')->assertOk();
        $this->getJson('/api/transfers/products?point=bodega&search=A')->assertUnprocessable();
    }
    public function test_date_range_validation_and_upstream_sales_dates(): void {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        foreach (['/points-of-sale/villa/sales', '/points-of-sale/villa/top-products', '/points-of-sale/villa/receivables', '/inventory?field=product_id', '/users'] as $url) {
            $separator = str_contains($url, '?') ? '&' : '?';
            $this->getJson('/api'.$url.$separator.'start_date=2026-11-20&end_date=2026-11-01')->assertUnprocessable();
        }
        Http::assertNothingSent(); Http::fake(['*/sales*' => Http::response([])]);
        $this->getJson('/api/points-of-sale/villa/sales?start_date=2026-11-01&end_date=2026-11-03')->assertOk()->assertJsonPath('data.start_date', '2026-11-01')->assertJsonPath('data.end_date', '2026-11-03');
        Http::assertSent(fn ($r) => $r['start_date'] === '2026-11-01 00:00:00' && $r['end_date'] === '2026-11-03 23:59:59');
    }
    public function test_user_creation_range_is_inclusive(): void {
        $admin = User::factory()->create(['is_admin' => true, 'created_at' => '2026-10-01']);
        User::factory()->create(['created_at' => '2026-11-03 23:59:59']);
        User::factory()->create(['created_at' => '2026-11-04']);
        $this->actingAs($admin)->getJson('/api/users?start_date=2026-11-01&end_date=2026-11-03')->assertOk()->assertJsonPath('total', 1);
    }
    public function test_inventory_range_filters_before_pagination_and_export(): void {
        $this->actingAs(User::factory()->create(['point_ids' => ['villa']]));
        $item = ['name' => 'Guitarra', 'product_id' => 'A', 'locations' => [['quantity' => 5]]];
        Http::fake(['*/items*' => Http::response([
            [...$item, 'item_id' => 1, 'last_modified' => '2026-10-01'],
            [...$item, 'item_id' => 2, 'last_modified' => '2026-11-03 23:59:59'],
        ])]);
        foreach (['', '&export=1'] as $suffix) $this->getJson('/api/inventory?point=villa&field=product_id&start_date=2026-11-01&end_date=2026-11-03'.$suffix)->assertOk()->assertJsonCount(1, 'data.rows')->assertJsonPath('data.rows.0.total', 5);
    }
}
