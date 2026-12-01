<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PointOfSaleAuditTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp(); Cache::flush(); Http::preventStrayRequests();
        foreach (array_keys(config('points_of_sale')) as $point) config(["points_of_sale.$point.api_key" => 'private-test-key']);
        $this->travelTo(\Carbon\Carbon::parse('2026-12-01 02:00:00', 'UTC'));
    }

    private function report(array $rows = [], string $subtitle = '30-11-2026-30-11-2026'): array
    {
        return ['report_key' => 'audit_trail', 'subtitle' => $subtitle, 'limit' => 21, 'offset' => 0,
            'data' => ['columns' => ['CARNÉ DE IDENTIDAD', 'Empleado', 'Módulo', 'Registro', 'Acción', 'Fecha', 'Información'], 'rows' => $rows]];
    }

    private function row(int $id): array
    {
        return ['CARNÉ DE IDENTIDAD' => (string) $id, 'Empleado' => '<b>Ana</b>', 'Módulo' => 'Ventas', 'Registro' => '100',
            'Acción' => 'MODIFY', 'Fecha' => '30-11-2026 14:10:00', 'Información' => '<a href="javascript:alert(1)">Cambio &amp; revisión</a>'];
    }

    public function test_module_and_point_permissions_and_input_validation(): void
    {
        $this->getJson('/api/points-of-sale/villa/audit')->assertUnauthorized();
        $user = User::factory()->create(['point_ids' => ['villa'], 'module_ids' => ['gastos']]);
        $this->actingAs($user)->getJson('/api/points-of-sale/villa/audit')->assertForbidden();
        $user->forceFill(['module_ids' => ['registro']])->save();
        $this->getJson('/api/points-of-sale/bodega/audit')->assertForbidden();
        $this->getJson('/api/points-of-sale/unknown/audit')->assertNotFound();
        foreach (['action=INVALID', 'page=0', 'start_date=2026-12-01', 'start_date=2026-12-02&end_date=2026-12-01'] as $query) {
            $this->getJson('/api/points-of-sale/villa/audit?'.$query)->assertUnprocessable();
        }
        Http::assertNothingSent();
    }

    public function test_pagination_plain_text_and_colombia_default_dates(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push($this->report(array_map(fn ($id) => $this->row($id), range(1, 21))))
            ->push($this->report([array_values($this->row(21))]));
        $this->getJson('/api/points-of-sale/bodega/audit')->assertOk()->assertJsonPath('availability', 'available')
            ->assertJsonCount(20, 'data')->assertJsonPath('has_more', true)->assertJsonPath('data.0.employee', 'Ana')
            ->assertJsonPath('data.0.information', 'Cambio & revisión')->assertJsonPath('warning', null)
            ->assertJsonPath('requested_range.start_date', '2026-11-30')->assertJsonMissingPath('total')->assertDontSee('private-test-key');
        $this->getJson('/api/points-of-sale/bodega/audit?page=2')->assertOk()->assertJsonPath('has_more', false)
            ->assertJsonPath('data.0.id', '21')->assertJsonPath('current_page', 2);
        Http::assertSent(fn ($r) => $r['limit'] === 21 && $r['offset'] === 20 && $r['action'] === 'all');
    }

    public function test_unavailable_denied_empty_and_connection_errors_are_distinct(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push('private upstream body', 404)->push('private upstream body', 403)
            ->push($this->report())->push('private upstream body', 500);
        $this->getJson('/api/points-of-sale/villa/audit')->assertOk()->assertJsonPath('availability', 'unavailable')->assertJsonMissingPath('data')->assertDontSee('private upstream body');
        $this->getJson('/api/points-of-sale/local/audit')->assertOk()->assertJsonPath('availability', 'denied')->assertJsonMissingPath('data');
        $this->getJson('/api/points-of-sale/bodega/audit')->assertOk()->assertJsonPath('availability', 'available')->assertJsonCount(0, 'data');
        $this->getJson('/api/points-of-sale/cucuta/audit')->assertStatus(502)->assertDontSee('private upstream body');
        Http::fake(fn () => throw new \Illuminate\Http\Client\ConnectionException('private host'));
        $this->getJson('/api/points-of-sale/bmanga/audit')->assertStatus(502)->assertDontSee('private host');
    }

    public function test_effective_range_mismatch_and_unknown_range_are_explicit(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push($this->report())->push($this->report([], 'unknown'));
        $query = '?start_date=2026-11-01&end_date=2026-11-29&action=DELETE';
        $response = $this->getJson('/api/points-of-sale/bodega/audit'.$query)->assertOk()
            ->assertJsonPath('effective_range.start_date', '2026-11-30');
        $this->assertNotEmpty($response->json('warning'));
        $response = $this->getJson('/api/points-of-sale/local/audit'.$query)->assertOk()->assertJsonPath('effective_range', null);
        $this->assertNotEmpty($response->json('warning'));
        Http::assertSent(fn ($r) => $r['start_date'] === '2026-11-01' && $r['action'] === 'DELETE');
    }

    public function test_cache_is_scoped_to_point_action_range_and_page_and_can_refresh(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fake(['*' => Http::response($this->report())]);
        foreach (['bodega/audit', 'bodega/audit', 'villa/audit', 'bodega/audit?action=ADD', 'bodega/audit?page=2',
            'bodega/audit?start_date=2026-11-01&end_date=2026-11-03', 'bodega/audit?refresh=1'] as $path) {
            $this->getJson('/api/points-of-sale/'.$path)->assertOk();
        }
        Http::assertSentCount(6);
    }

    public function test_malformed_rows_do_not_become_successful_empty_reports(): void
    {
        $this->actingAs(User::factory()->create(['is_admin' => true]));
        Http::fakeSequence()->push(['data' => ['rows' => []]])->push($this->report([['unexpected' => 'value']]))
            ->push($this->report([$this->row(1), $this->row(1)]));
        for ($i = 0; $i < 3; $i++) $this->getJson('/api/points-of-sale/bodega/audit')->assertStatus(502)->assertJsonMissingPath('data');
    }
}
