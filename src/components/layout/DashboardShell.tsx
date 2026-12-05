'use client';

import { useMemo, useState, type ComponentType, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Store as StoreIcon,
  LayoutDashboard,
  ShoppingCart,
  Package,
  ClipboardList,
  Layers,
  Truck,
  ReceiptText,
  Wallet,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  Loader2,
  ChevronDown,
  ChevronRight,
  BellRing,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { normalizeRole, ROLE_META } from '@/lib/rbac';
import { FINANCE_SUBMENU } from '@/components/finance/FinanceSubNav';
import { OnlineOrderNotifier } from '@/components/online-orders/OnlineOrderNotifier';
import { SubscriptionBanner } from '@/components/subscription/SubscriptionBanner';
import {
  NavigationProgressProvider,
  useNavigationProgress,
} from '@/components/layout/NavigationProgress';
import type { StoreAccessInfo } from '@/lib/subscription';
import type { CanonicalStoreRole, StoreRole } from '@/types/database';

interface DashboardShellProps {
  storeId: string;
  storeName: string;
  userEmail: string;
  role: StoreRole;
  access: StoreAccessInfo;
  children: ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: ComponentType<{ className?: string }>;
  bottom: boolean;
  roles: CanonicalStoreRole[];
  children?: { href: string; label: string }[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Ringkasan',
    shortLabel: 'Beranda',
    icon: LayoutDashboard,
    bottom: true,
    roles: ['owner'],
  },
  {
    href: '/pos',
    label: 'Kasir (POS)',
    shortLabel: 'Kasir',
    icon: ShoppingCart,
    bottom: true,
    roles: ['owner', 'kasir'],
  },
  {
    href: '/online-orders',
    label: 'Order Online',
    shortLabel: 'Online',
    icon: BellRing,
    bottom: true,
    roles: ['owner', 'kasir'],
  },
  {
    href: '/products',
    label: 'Produk & Stok',
    shortLabel: 'Produk',
    icon: Package,
    bottom: true,
    roles: ['owner'],
  },
  {
    href: '/ingredients',
    label: 'Bahan Baku & Resep',
    shortLabel: 'Produksi',
    icon: Layers,
    bottom: true,
    roles: ['owner', 'produksi'],
  },
  {
    href: '/products/stock-card',
    label: 'Kartu Stok Jadi',
    shortLabel: 'Kartu Stok',
    icon: ClipboardList,
    bottom: true,
    roles: ['produksi'],
  },
  {
    href: '/purchases',
    label: 'Pembelian Supplier',
    shortLabel: 'Beli',
    icon: Truck,
    bottom: false,
    roles: ['owner'],
  },
  {
    href: '/transactions',
    label: 'Riwayat Transaksi',
    shortLabel: 'Riwayat',
    icon: ReceiptText,
    bottom: true,
    roles: ['owner', 'kasir'],
  },
  {
    href: '/finance',
    label: 'Keuangan',
    shortLabel: 'Keuangan',
    icon: Wallet,
    bottom: true,
    roles: ['owner'],
    children: FINANCE_SUBMENU.map((sub) => ({ href: sub.href, label: sub.label })),
  },
  {
    href: '/team',
    label: 'Tim & Hak Akses',
    shortLabel: 'Tim',
    icon: Users,
    bottom: false,
    roles: ['owner'],
  },
  {
    href: '/settings',
    label: 'Pengaturan Toko',
    shortLabel: 'Toko',
    icon: Settings,
    bottom: false,
    roles: ['owner'],
  },
];

export function DashboardShell(props: DashboardShellProps) {
  return (
    <NavigationProgressProvider>
      <DashboardShellContent {...props} />
    </NavigationProgressProvider>
  );
}

function DashboardShellContent({
  storeId,
  storeName,
  userEmail,
  role,
  access,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { pendingHref, startNavigation } = useNavigationProgress();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(pathname.startsWith('/finance'));
  const [incomingOrderCount, setIncomingOrderCount] = useState(0);

  const activePath = pendingHref ?? pathname;
  const canonicalRole = normalizeRole(role);
  const badge = ROLE_META[canonicalRole];

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(canonicalRole)),
    [canonicalRole]
  );

  const bottomNavItems = useMemo(
    () => visibleNavItems.filter((item) => item.bottom).slice(0, 6),
    [visibleNavItems]
  );

  function isItemActive(href: string): boolean {
    if (href === '/products') {
      return activePath === '/products';
    }
    return activePath === href || activePath.startsWith(`${href}/`);
  }

  function isItemPending(href: string): boolean {
    if (!pendingHref) return false;
    if (href === '/products') {
      return pendingHref === '/products';
    }
    return pendingHref === href || pendingHref.startsWith(`${href}/`);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  function renderNavList(closeDrawer?: () => void) {
    return visibleNavItems.map((item) => {
      const Icon = item.icon;
      const active = isItemActive(item.href);
      const pending = isItemPending(item.href);
      const hasChildren = Boolean(item.children && item.children.length > 0);
      const isExpanded = hasChildren && (financeOpen || activePath.startsWith('/finance'));

      if (hasChildren && item.children) {
        return (
          <div key={item.href} className="space-y-1">
            <button
              type="button"
              onClick={() => setFinanceOpen((prev) => !prev)}
              className={`w-full flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {isExpanded ? (
                <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 opacity-70" />
              )}
            </button>

            {isExpanded && (
              <div className="ml-4 pl-3 border-l border-slate-200 space-y-0.5">
                {item.children.map((sub) => {
                  const subActive = activePath === sub.href;
                  const subPending = pendingHref === sub.href;
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={() => {
                        startNavigation(sub.href);
                        closeDrawer?.();
                      }}
                      className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        subActive
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="truncate">{sub.label}</span>
                      {subPending && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-white/90" />}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      const showOrderBadge = item.href === '/online-orders' && incomingOrderCount > 0;

      return (
        <Link
          key={item.href}
          href={item.href}
          onClick={() => {
            startNavigation(item.href);
            closeDrawer?.();
          }}
          className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
            active
              ? 'bg-emerald-50 text-emerald-700'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
            <span className="truncate">{item.label}</span>
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            {pending && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />}
            {showOrderBadge && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-extrabold text-white tabular-nums">
                {incomingOrderCount}
              </span>
            )}
          </span>
        </Link>
      );
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row print:block print:min-h-0 print:bg-white">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 print:hidden">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-100">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <StoreIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900" title={storeName}>
              {storeName}
            </p>
            <span
              className={`mt-0.5 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.badgeClass}`}
            >
              {badge.label}
            </span>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">{renderNavList()}</nav>

        <div className="p-4 border-t border-slate-100 space-y-2.5">
          <p className="truncate px-1 text-xs text-slate-500" title={userEmail}>
            {userEmail}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors disabled:opacity-60"
          >
            {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            {loggingOut ? 'Keluar...' : 'Keluar'}
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between bg-white border-b border-slate-200 px-4 py-3 print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <StoreIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900">{storeName}</p>
            <span
              className={`inline-flex items-center rounded border px-1.5 py-0.2 text-[10px] font-semibold ${badge.badgeClass}`}
            >
              {badge.label}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100"
          aria-label="Buka menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile Drawer Overlay */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">{storeName}</p>
                <p className="truncate text-xs text-slate-500">{userEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Tutup menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {renderNavList(() => setDrawerOpen(false))}
            </nav>

            <div className="p-4 border-t border-slate-100">
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
              >
                {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                {loggingOut ? 'Keluar...' : 'Keluar Akun'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 lg:pl-64 pb-20 lg:pb-8 print:pl-0 print:pb-0">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 print:max-w-none print:p-0">
          <SubscriptionBanner
            storeId={storeId}
            storeName={storeName}
            userEmail={userEmail}
            role={canonicalRole}
            access={access}
          />
          <OnlineOrderNotifier
            storeId={storeId}
            role={canonicalRole}
            onIncomingCountChange={setIncomingOrderCount}
          />
          {children}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-1 py-1.5 print:hidden">
        <div className="grid grid-flow-col auto-cols-fr gap-0.5">
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.href);
            const pending = isItemPending(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => startNavigation(item.href)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-emerald-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {pending ? (
                  <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                ) : (
                  <Icon className={`h-5 w-5 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                )}
                <span className="truncate max-w-full px-1">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
