<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    /**
     * The attributes that are mass assignable.
     *
     * @var array<int, string>
     */
    protected $fillable = [
        'name',
        'email',
        'password',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var array<int, string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * The attributes that should be cast.
     *
     * @var array<string, string>
     */
    protected $casts = [
        'email_verified_at' => 'datetime',
        'password' => 'hashed', 'is_admin' => 'boolean',
        'point_ids' => 'array',
        'module_ids' => 'array',
    ];

    public function accessiblePoints(): array
    {
        $points = config('points_of_sale');
        return $this->is_admin ? $points : array_intersect_key($points, array_flip($this->point_ids ?? []));
    }

    public const MODULES = ['registro', 'gastos', 'garantias', 'panel', 'inventario', 'transferencias', 'cartera', 'cierre', 'mas-vendidos'];
    public const DEFAULT_MODULES = ['panel', 'inventario', 'cartera', 'mas-vendidos'];

    public function canAccessModule(string $module): bool
    {
        return $this->is_admin || in_array($module, $this->module_ids ?? self::DEFAULT_MODULES, true);
    }

    public function canAccessPoint(string $point): bool
    {
        return array_key_exists($point, $this->accessiblePoints());
    }
}
