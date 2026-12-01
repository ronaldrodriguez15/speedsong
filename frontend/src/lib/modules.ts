import type { AuthUser } from '../types/auth';
export const modules = [
  { id: 'registro', path: '/registro', name: 'Registro' },
  { id: 'panel', path: '/', name: 'Panel' },
  { id: 'inventario', path: '/inventario', name: 'Inventario' },
  { id: 'transferencias', path: '/transferencias', name: 'Transferencias' },
  { id: 'cartera', path: '/cartera', name: 'Cartera' },
  { id: 'gastos', path: '/gastos', name: 'Gastos' },
  { id: 'garantias', path: '/garantias', name: 'Garantías' },
  { id: 'cierre', path: '/cierre', name: 'Cierre' },
  { id: 'mas-vendidos', path: '/mas-vendidos', name: 'Más vendidos' },
];
export const defaultModules = ['panel', 'inventario', 'cartera', 'mas-vendidos'];
export const canView = (user: AuthUser | null, path: string) => Boolean(user && (user.is_admin || (user.module_ids ?? defaultModules).includes(modules.find(m => m.path === path)?.id ?? '')));
