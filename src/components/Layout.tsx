import { NavLink, useLocation } from 'react-router-dom';
import { type ReactNode } from 'react';
import {
  LayoutDashboard,
  Users,
  Car,
  Wrench,
  Package,
  Store,
  Menu,
  X,
  Sun,
  Moon,
  ReceiptText,
  FileText,
  FilePlus2,
  FolderOpen,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { FloatingAgentChat } from '@/components/blocks';
import { Toaster } from '@/components/ui/sonner';
import { AGENT_ID, PUBLIC_AGENT_ID } from '@/config';

const navItems = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/customers', icon: Users, label: 'Customers' },
  { to: '/vehicles', icon: Car, label: 'Vehicles' },
  { to: '/work-orders', icon: Wrench, label: 'Work Orders' },
  { to: '/files', icon: FolderOpen, label: 'Files' },
  { to: '/parts', icon: Package, label: 'Inventory' },
  { to: '/vendors', icon: Store, label: 'Vendors' },
  { to: '/balances', icon: ReceiptText, label: 'Balances' },
  { to: '/invoices', icon: FileText, label: 'Invoices' },
  { to: '/new-job', icon: FilePlus2, label: 'New Job' },
];

export default function Layout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const location = useLocation();

  const isDark = theme === 'dark';

  return (
    <div className="flex h-screen overflow-hidden bg-background print:block print:h-auto print:overflow-visible print:bg-white">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden print:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-60 flex-col border-r border-border bg-card transition-transform md:relative md:flex md:translate-x-0 print:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-3 border-b border-border px-4">
          <Wrench className="h-6 w-6 text-primary" />
          <span className="text-lg font-bold tracking-tight">vEnt Auto</span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const active = location.pathname === item.to;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-border p-3">
          <button
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {isDark ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex flex-1 flex-col overflow-hidden print:block print:overflow-visible">
        <header className="flex h-14 items-center gap-3 border-b border-border px-4 md:hidden print:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-semibold">vEnt Auto</span>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-6 print:overflow-visible print:p-0">{children}</div>
      </main>

      <div className="print:hidden">
        <FloatingAgentChat agentId={AGENT_ID} publicAgentId={PUBLIC_AGENT_ID} />
        <Toaster />
      </div>
    </div>
  );
}
