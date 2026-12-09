'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import poshCashLogoMark from '@/app/icon.png';
import {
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
  Crown,
  ClipboardCheck,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { normalizeRole, ROLE_META } from '@/lib/rbac';
import { formatStaffName } from '@/lib/staff-name';
import { FINANCE_SUBMENU } from '@/components/finance/FinanceSubNav';
import { OnlineOrderNotifier } from '@/components/online-orders/OnlineOrderNotifier';
import { SubscriptionBanner } from '@/components/subscription/SubscriptionBanner';
import { BusinessCustomizationModal } from '@/components/settings/BusinessCustomizationModal';
import {
  NavigationProgressProvider,
  useNavigationProgress,
} from '@/components/layout/NavigationProgress';
import { getPlanDisplayName, type StoreAccessInfo } from '@/lib/subscription';
import {
  getBusinessProfile,
  normalizeBusinessType,
  type BusinessType,
} from '@/lib/business-profile';
import type { CanonicalStoreRole, StoreRole } from '@/types/database';

interface DashboardShellProps {
  storeId: string;
  storeName: string;
  userEmail: string;
  displayName: string;
  role: StoreRole;
  businessType?: BusinessType;
  access: StoreAccessInfo;
  children: ReactNode;
}

type NavGroupId = 'operasional' | 'persediaan' | 'keuangan' | 'pengaturan';

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: ComponentType<{ className?: string }>;
  bottomRoles?: CanonicalStoreRole[];
  roles: CanonicalStoreRole[];
  group: NavGroupId;
  children?: { href: string; label: string }[];
}

const NAV_GROUP_LABELS: Record<NavGroupId, string> = {
  operasional: 'Utama & Penjualan',
  persediaan: 'Stok & Produksi',
  keuangan: 'Akuntansi & Laporan',
  pengaturan: 'Pengaturan',
};

const ROLE_WORKSPACE_HINT: Record<CanonicalStoreRole, string> = {
  owner: 'Ringkasan bisnis, keuangan & kontrol toko',
  kasir: 'Fokus layanan kasir, order online & riwayat',
  produksi: 'Fokus bahan baku, resep/BOM & stok jadi',
};

const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Ringkasan',
    shortLabel: 'Beranda',
    icon: LayoutDashboard,
    bottomRoles: ['owner'],
    roles: ['owner'],
    group: 'operasional',
  },
  {
    href: '/pos',
    label: 'Kasir (POS)',
    shortLabel: 'Kasir',
    icon: ShoppingCart,
    bottomRoles: ['owner', 'kasir'],
    roles: ['owner', 'kasir'],
    group: 'operasional',
  },
  {
    href: '/online-orders',
    label: 'Order Online',
    shortLabel: 'Online',
    icon: BellRing,
    bottomRoles: ['kasir'],
    roles: ['owner', 'kasir'],
    group: 'operasional',
  },
  {
    href: '/transactions',
    label: 'Riwayat Transaksi',
    shortLabel: 'Riwayat',
    icon: ReceiptText,
    bottomRoles: ['owner', 'kasir'],
    roles: ['owner', 'kasir'],
    group: 'operasional',
  },
  {
    href: '/products',
    label: 'Produk & Stok',
    shortLabel: 'Produk',
    icon: Package,
    bottomRoles: ['owner'],
    roles: ['owner'],
    group: 'persediaan',
  },
  {
    href: '/ingredients',
    label: 'Bahan Baku & Resep',
    shortLabel: 'Produksi',
    icon: Layers,
    bottomRoles: ['produksi'],
    roles: ['owner', 'produksi'],
    group: 'persediaan',
  },
  {
    href: '/products/stock-card',
    label: 'Kartu Stok Jadi',
    shortLabel: 'Kartu Stok',
    icon: ClipboardList,
    bottomRoles: ['produksi'],
    roles: ['produksi'],
    group: 'persediaan',
  },
  {
    href: '/purchases',
    label: 'Pembelian Supplier',
    shortLabel: 'Beli',
    icon: Truck,
    roles: ['owner'],
    group: 'persediaan',
  },
  {
    href: '/purchases/procurement',
    label: 'Pengadaan & Distribusi',
    shortLabel: 'Pengadaan',
    icon: ClipboardCheck,
    bottomRoles: ['produksi'],
    roles: ['owner', 'produksi'],
    group: 'persediaan',
  },
  {
    href: '/finance',
    label: 'Keuangan',
    shortLabel: 'Keuangan',
    icon: Wallet,
    bottomRoles: ['owner'],
    roles: ['owner'],
    group: 'keuangan',
    children: FINANCE_SUBMENU.map((sub) => ({ href: sub.href, label: sub.label })),
  },
  {
    href: '/team',
    label: 'Tim & Hak Akses',
    shortLabel: 'Tim',
    icon: Users,
    roles: ['owner'],
    group: 'pengaturan',
  },
  {
    href: '/settings',
    label: 'Pengaturan Toko',
    shortLabel: 'Toko',
    icon: Settings,
    roles: ['owner'],
    group: 'pengaturan',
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
  displayName,
  role,
  businessType,
  access,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const { pendingHref, startNavigation } = useNavigationProgress();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customizationModalOpen, setCustomizationModalOpen] = useState(false);
  const handleCloseCustomizationModal = useCallback(() => {
    setCustomizationModalOpen(false);
  }, []);
  const [loggingOut, setLoggingOut] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(pathname.startsWith('/finance'));
  const [incomingOrderCount, setIncomingOrderCount] = useState(0);

  const activePath = pendingHref ?? pathname;
  const canonicalRole = normalizeRole(role);
  const badge = ROLE_META[canonicalRole];
  const resolvedBusinessType = normalizeBusinessType(businessType);
  const businessProfile = getBusinessProfile(resolvedBusinessType);

  // Tutup mobile drawer dengan tombol Escape
  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const visibleNavItems = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (!item.roles.includes(canonicalRole)) return false;
      if (item.href === '/ingredients' && !businessProfile.showRecipesAndMaterials) {
        return false;
      }
      if (item.href === '/online-orders' && !businessProfile.showOnlineOrders) {
        return false;
      }
      return true;
    }).map((item) => {
      if (item.href === '/pos') {
        return {
          ...item,
          label: businessProfile.terms.posNav,
          shortLabel: businessProfile.terms.posShort,
        };
      }
      if (item.href === '/products') {
        return {
          ...item,
          label: businessProfile.terms.catalogNav,
          shortLabel: businessProfile.terms.catalogShort,
        };
      }
      if (item.href === '/ingredients') {
        return {
          ...item,
          label: businessProfile.terms.materialsNav,
          shortLabel: businessProfile.terms.materialsShort,
        };
      }
      return item;
    });
  }, [canonicalRole, businessProfile]);

  const groupedNav = useMemo(() => {
    const order: NavGroupId[] = ['operasional', 'persediaan', 'keuangan', 'pengaturan'];
    const map = new Map<NavGroupId, NavItem[]>();
    for (const item of visibleNavItems) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return order
      .map((id) => ({
        id,
        label:
          id === 'persediaan'
            ? businessProfile.terms.persediaanGroupLabel
            : NAV_GROUP_LABELS[id],
        items: map.get(id) ?? [],
      }))
      .filter((g) => g.items.length > 0);
  }, [visibleNavItems, businessProfile]);

  const workspaceHint =
    canonicalRole === 'owner'
      ? businessProfile.terms.ownerWorkspaceHint
      : canonicalRole === 'kasir'
        ? businessProfile.showOnlineOrders
          ? ROLE_WORKSPACE_HINT.kasir
          : 'Fokus transaksi kasir & riwayat penjualan'
        : businessProfile.showRecipesAndMaterials
          ? ROLE_WORKSPACE_HINT.produksi
          : 'Fokus stok, kartu stok & pengadaan distribusi';

  const showGroupHeadings = groupedNav.length > 1;

  const bottomNavItems = useMemo(
    () =>
      visibleNavItems
        .filter((item) => Boolean(item.bottomRoles?.includes(canonicalRole)))
        .slice(0, 5),
    [visibleNavItems, canonicalRole]
  );

  const isTrialStatus = access.planType === 'trial' || access.effectiveStatus === 'trial';
  const planBadgeText = isTrialStatus
    ? `Trial · ${access.remainingDays ?? 0} hari`
    : getPlanDisplayName(access.planType, access.perTxFee);

  function isItemActive(href: string): boolean {
    if (href === '/products' || href === '/purchases') {
      return activePath === href;
    }
    return activePath === href || activePath.startsWith(`${href}/`);
  }

  function isItemPending(href: string): boolean {
    if (!pendingHref) return false;
    if (href === '/products' || href === '/purchases') {
      return pendingHref === href;
    }
    return pendingHref === href || pendingHref.startsWith(`${href}/`);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.removeAllChannels().catch(() => undefined);
      await supabase.auth.signOut();
      // Hard navigation agar Next.js Router Cache, RSC cache, dan state klien benar-benar bersih sebelum akun lain masuk
      window.location.assign('/login');
    } finally {
      setLoggingOut(false);
    }
  }

  function renderNavItem(item: NavItem, closeDrawer?: () => void) {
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
            aria-expanded={isExpanded}
            className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-medium border transition-colors ${
              active
                ? 'bg-emerald-50/90 text-emerald-800 border-emerald-100 font-semibold'
                : 'border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon
                className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`}
              />
              <span className="truncate">{item.label}</span>
            </span>
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-65" />
            )}
          </button>

          {isExpanded && (
            <div className="ml-3.5 pl-3 border-l border-slate-200/80 space-y-0.5 py-0.5">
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
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      subActive
                        ? 'bg-emerald-600 text-white font-semibold shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="truncate">{sub.label}</span>
                    {subPending && (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-white/90" />
                    )}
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
        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-medium border transition-colors ${
          active
            ? 'bg-emerald-50/90 text-emerald-800 border-emerald-100 font-semibold'
            : 'border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
          <span className="truncate">{item.label}</span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />}
          {showOrderBadge && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-white tabular-nums shadow-2xs">
              {incomingOrderCount}
            </span>
          )}
        </span>
      </Link>
    );
  }

  function renderNavList(closeDrawer?: () => void) {
    return (
      <div className="space-y-4">
        {groupedNav.map((group) => (
          <div key={group.id} className="space-y-1">
            {showGroupHeadings && (
              <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => renderNavItem(item, closeDrawer))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafb] flex flex-col lg:flex-row print:block print:min-h-0 print:bg-white">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/85 print:hidden">
        <div className="px-4 py-4 border-b border-slate-100 space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-emerald-100/90 p-1.5 shadow-[0_4px_12px_rgba(5,150,105,0.10)]">
              <Image
                src={poshCashLogoMark}
                alt="PoshCash"
                width={28}
                height={28}
                priority
                className="h-7 w-7 object-contain"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900 leading-tight" title={storeName}>
                {storeName}
              </p>
              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold leading-none ${badge.badgeClass}`}
                >
                  {badge.label}
                </span>
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 leading-none">
                  {businessProfile.shortLabel}
                </span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-snug px-0.5">{workspaceHint}</p>
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto thin-scrollbar">{renderNavList()}</nav>

        <div className="p-3.5 border-t border-slate-100 space-y-2 bg-slate-50/40">
          {canonicalRole === 'owner' && (
            <Link
              href="/settings#paket-langganan"
              onClick={() => startNavigation('/settings')}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-[11px] hover:border-emerald-200 hover:bg-emerald-50/40 transition-colors"
            >
              <span className="flex items-center gap-1.5 min-w-0 font-semibold text-slate-700">
                <Crown
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isTrialStatus ? 'text-amber-500' : 'text-emerald-600'
                  }`}
                />
                <span className="truncate">{planBadgeText}</span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            </Link>
          )}

          <button
            type="button"
            onClick={() => setCustomizationModalOpen(true)}
            className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/40 hover:text-emerald-800 transition-colors"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span className="truncate">Request Penyesuaian</span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </button>

          <div className="flex items-center gap-2 px-1">
            <UserRound className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <p
              className="truncate text-xs font-semibold text-slate-700"
              title={formatStaffName(displayName || userEmail, badge.label)}
            >
              {formatStaffName(displayName || userEmail, badge.label)}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors disabled:opacity-60"
          >
            {loggingOut ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5" />
            )}
            {loggingOut ? 'Keluar...' : 'Keluar Akun'}
          </button>

          <p className="text-center text-[10px] text-slate-400 pt-0.5">
            PoshCash &middot; by AlTech05
          </p>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between bg-white/95 backdrop-blur-sm border-b border-slate-200/85 px-4 py-2.5 print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-emerald-100/90 p-1.5 shadow-[0_2px_8px_rgba(5,150,105,0.10)]">
            <Image
              src={poshCashLogoMark}
              alt="PoshCash"
              width={24}
              height={24}
              priority
              className="h-6 w-6 object-contain"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900 leading-tight">{storeName}</p>
            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${badge.badgeClass}`}
              >
                {badge.label}
              </span>
              <span className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 leading-none">
                {businessProfile.shortLabel}
              </span>
              {canonicalRole === 'owner' && isTrialStatus && (
                <span className="text-[10px] font-medium text-amber-700 truncate">
                  Trial {access.remainingDays ?? 0}h
                </span>
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95"
          aria-label="Buka menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile Drawer Overlay */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[84vw] flex-col bg-white shadow-2xl animate-posh-in">
            <div className="flex items-start justify-between gap-2 px-4 py-4 border-b border-slate-100">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-emerald-100/90 p-1.5 shadow-[0_4px_12px_rgba(5,150,105,0.10)] mt-0.5">
                  <Image
                    src={poshCashLogoMark}
                    alt="PoshCash"
                    width={28}
                    height={28}
                    priority
                    className="h-7 w-7 object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{storeName}</p>
                  <p className="truncate text-xs font-medium text-slate-600 mt-0.5">
                    {formatStaffName(displayName || userEmail, badge.label)}
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold leading-none ${badge.badgeClass}`}
                    >
                      {badge.label}
                    </span>
                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 leading-none">
                      {businessProfile.shortLabel}
                    </span>
                  </div>
                </div>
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

            <nav className="flex-1 px-3 py-4 overflow-y-auto thin-scrollbar">
              {renderNavList(() => setDrawerOpen(false))}
            </nav>

            <div className="p-4 border-t border-slate-100 space-y-2.5 bg-slate-50/50">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setCustomizationModalOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100/80"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-600" />
                Request Penyesuaian Bidang Usaha
              </button>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
              >
                {loggingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogOut className="h-4 w-4" />
                )}
                {loggingOut ? 'Keluar...' : 'Keluar Akun'}
              </button>
              <p className="text-center text-[10px] text-slate-400">
                PoshCash &middot; by AlTech05
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 lg:pl-64 pb-24 lg:pb-10 print:pl-0 print:pb-0">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-5 sm:py-6 print:max-w-none print:p-0">
          <SubscriptionBanner
            storeId={storeId}
            storeName={storeName}
            userEmail={userEmail}
            role={canonicalRole}
            access={access}
          />
          {businessProfile.showOnlineOrders && (
            <OnlineOrderNotifier
              storeId={storeId}
              role={canonicalRole}
              onIncomingCountChange={setIncomingOrderCount}
            />
          )}
          {children}
        </div>
      </main>

      <BusinessCustomizationModal
        open={customizationModalOpen}
        storeId={storeId}
        storeName={storeName}
        userEmail={userEmail}
        currentBusinessType={resolvedBusinessType}
        onClose={handleCloseCustomizationModal}
      />

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-sm border-t border-slate-200/90 px-1.5 py-1.5 print:hidden">
        <div className="grid grid-flow-col auto-cols-fr gap-1">
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.href);
            const pending = isItemPending(item.href);
            const showOrderBadge = item.href === '/online-orders' && incomingOrderCount > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => startNavigation(item.href)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-emerald-50/90 text-emerald-700 font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="relative">
                  {pending ? (
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                  ) : (
                    <Icon
                      className={`h-5 w-5 ${active ? 'text-emerald-600' : 'text-slate-400'}`}
                    />
                  )}
                  {showOrderBadge && (
                    <span className="absolute -top-1.5 -right-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white tabular-nums">
                      {incomingOrderCount}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full px-1">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
