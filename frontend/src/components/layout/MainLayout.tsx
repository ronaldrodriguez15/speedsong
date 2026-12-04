import { DateRangeFilter } from "../DateRangeFilter";
import { ModuleSelectionProvider } from '../../contexts/ModuleSelectionContext';
import { getDateRange } from "../../services/dateRange";
import { canView } from "../../lib/modules";
import { Boxes, ArrowRightLeft } from "lucide-react";
import { Snowman } from '../ui/ChristmasDecor';
import { useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Navbar } from "./Navbar";
import { useAuth } from "../../contexts/AuthContext";
import { motion } from "framer-motion";
import { ClipboardCheck } from "lucide-react";
import { LayoutDashboard, Users, Wallet, TrendingUp, ReceiptText, ShieldCheck, ClipboardList } from "lucide-react";

const pageTitles: Record<string, string> = {
  "/registro": "Registro",
  "/gastos": "Gastos",
  "/garantias": "Garantías",
  "/transferencias": "Transferencias",
  "/inventario": "Inventario",
  "/cierre": "Cierre de caja",
  "/": "Panel principal",
  "/usuarios": "Usuarios",
  "/cartera": "Cartera",
  "/mas-vendidos": "Más vendidos"
};

export function MainLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ModuleLayout key={pathname}>{children}</ModuleLayout>;
}

function ModuleLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [range, setRange] = useState(() => getDateRange(location.pathname));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, logout } = useAuth();
  const title = pageTitles[location.pathname] ?? "SpeedSong";
  const PageIcon = ({ "/registro": ClipboardList, "/gastos": ReceiptText, "/garantias": ShieldCheck, "/transferencias": ArrowRightLeft, "/inventario": Boxes, "/cierre": ClipboardCheck, "/": LayoutDashboard, "/usuarios": Users, "/cartera": Wallet, "/mas-vendidos": TrendingUp })[location.pathname] ?? LayoutDashboard;

  return (
    <div className="min-h-screen bg-[#f7faff] dark:bg-slate-950">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={logout}
        userName={user?.name ?? "Usuario"}
      />
      <div className="min-h-screen lg:pl-[260px]">
        <Navbar onMenuClick={() => setSidebarOpen(true)} />
        <motion.main key={location.pathname} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-[1600px] px-4 py-5 md:py-7 sm:px-7 lg:px-9 lg:py-9">
          <div className="relative mb-5 min-h-20 pr-20 md:mb-7">
            <Snowman className="pointer-events-none absolute right-0 top-0 h-20 w-16 select-none" />
            <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-slate-800 dark:text-slate-100"><span className="rounded-2xl border border-brand-100 dark:border-brand-800 bg-white dark:bg-slate-900 p-2.5 text-brand-500 dark:text-brand-400 shadow-sm"><PageIcon size={24} /></span>{title}</h1>
          </div>
          {!['/', '/inventario', '/transferencias', '/mas-vendidos', '/usuarios'].includes(location.pathname) && canView(user, location.pathname) && <DateRangeFilter path={location.pathname} onApply={setRange} />}
          <ModuleSelectionProvider>
            {canView(user, location.pathname) ? <div key={JSON.stringify(range)}>{children}</div> : <p role="alert" className="card p-6">No tienes acceso a este módulo. Selecciona uno de los módulos habilitados en el menú.</p>}
          </ModuleSelectionProvider>
        </motion.main>
      </div>
    </div>
  );
}
