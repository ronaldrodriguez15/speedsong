<?php
namespace App\Http\Middleware;
use Closure;
use Illuminate\Http\Request;
class ModuleAccess {
    public function handle(Request $request, Closure $next, string ...$modules) {
        abort_unless(collect($modules)->contains(fn ($module) => $request->user()?->canAccessModule($module)), 403, 'No tienes acceso a este módulo.');
        return $next($request);
    }
}
