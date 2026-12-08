import Link from 'next/link';
import {
  Package,
  AlertTriangle,
  ShoppingCart,
  TrendingUp,
  ArrowRight,
  ReceiptText,
  Wallet,
  FileSpreadsheet,
  Settings,
  Users,
  Crown,
} from 'lucide-react';
import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { formatDateID, formatNumber, formatRupiah } from '@/lib/format';
import { getPlanDisplayName } from '@/lib/subscription';
import { getBusinessProfile } from '@/lib/business-profile';

function getWibTodayStartIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}T00:00:00+07:00`;
}

export default async function DashboardPage() {
  const { store, role, access } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const todayStartIso = getWibTodayStartIso();

  const [{ data: products }, { data: todayTransactions }] = await Promise.all([
    supabase
      .from('products')
      .select('id, name, stock, min_stock')
      .eq('store_id', store.id)
      .eq('is_active', true),
    supabase
      .from('transactions')
      .select('id, total_amount')
      .eq('store_id', store.id)
      .eq('status', 'completed')
      .gte('created_at', todayStartIso),
  ]);

  const activeProducts = products ?? [];
  const lowStockProducts = activeProducts.filter((p) => p.stock <= (p.min_stock ?? 5));
  const trxList = todayTransactions ?? [];
  const todayRevenue = trxList.reduce((acc, t) => acc + Number(t.total_amount || 0), 0);

  const todayLabel = formatDateID(new Date().toISOString());
  const planLabel = getPlanDisplayName(access.planType, access.perTxFee);
  const isTrial = access.effectiveStatus === 'trial';
  const businessProfile = getBusinessProfile(store.business_type);
  const itemLabel = businessProfile.terms.itemSingular;
  const itemLabelLower = itemLabel.toLowerCase();

  const quickShortcuts = [
    {
      href: '/finance',
      title: 'Laporan Laba Rugi',
      desc: 'Pantau omzet, HPP & beban usaha',
      icon: Wallet,
    },
    {
      href: '/finance/journals',
      title: 'Jurnal Manual',
      desc: 'Catat modal, aset & penyesuaian CoA',
      icon: FileSpreadsheet,
    },
    {
      href: '/team',
      title: 'Tim & Hak Akses',
      desc: 'Atur akun Owner, Kasir & Produksi',
      icon: Users,
    },
    {
      href: '/settings',
      title: 'Pengaturan Toko',
      desc: 'Profil struk, pajak & info paket',
      icon: Settings,
    },
  ];

  return (
    <div className="space-y-6 animate-posh-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">{todayLabel}</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Ringkasan Toko
          </h1>
          <p className="text-sm text-slate-600 mt-0.5 flex flex-wrap items-center gap-2">
            <span>
              Selamat datang kembali di{' '}
              <span className="font-semibold text-slate-800">{store.name}</span>.
            </span>
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
              Profil: {businessProfile.label}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/products"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs"
          >
            <Package className="h-4 w-4 text-emerald-600" />
            Kelola {businessProfile.terms.catalogNav}
          </Link>
          <Link
            href="/pos"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.99]"
          >
            <ShoppingCart className="h-4 w-4" />
            {businessProfile.terms.posAction}
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Omzet Hari Ini</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatRupiah(todayRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatNumber(trxList.length)} transaksi selesai
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">{itemLabel} Aktif</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatNumber(activeProducts.length)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Siap dijual di layar kasir</p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Stok Menipis / Habis</span>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                lowStockProducts.length > 0
                  ? 'bg-amber-50 text-amber-600'
                  : 'bg-slate-100 text-slate-400'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-2.5 text-2xl font-bold tracking-tight tabular-nums ${
              lowStockProducts.length > 0 ? 'text-amber-600' : 'text-slate-900'
            }`}
          >
            {formatNumber(lowStockProducts.length)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {itemLabel} dengan stok &le; minimal stok
          </p>
        </div>

        <Link
          href="/settings#paket-langganan"
          className="group rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs hover:border-emerald-200 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Status Paket &amp; Peran</span>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                isTrial ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              <Crown className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-base font-bold text-slate-900 truncate group-hover:text-emerald-700 transition-colors">
            {planLabel}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 flex items-center gap-1.5 capitalize">
            <ReceiptText className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {role} &bull; Pajak {store.default_tax_rate}%
            </span>
          </p>
        </Link>
      </div>

      {/* Low Stock Alert List */}
      {lowStockProducts.length > 0 && (
        <div className="rounded-2xl bg-amber-50/70 border border-amber-200/90 p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <h2 className="text-sm font-bold text-amber-900">
                Perlu Segera Restock ({formatNumber(lowStockProducts.length)} {itemLabelLower})
              </h2>
            </div>
            <Link
              href="/products"
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline shrink-0"
            >
              Atur Stok
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {lowStockProducts.slice(0, 8).map((item) => (
              <span
                key={item.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium tabular-nums ${
                  item.stock === 0
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-white border-amber-200 text-amber-900'
                }`}
              >
                <span>{item.name}</span>
                <span className="font-bold">({formatNumber(item.stock)})</span>
              </span>
            ))}
            {lowStockProducts.length > 8 && (
              <Link
                href="/products"
                className="inline-flex items-center rounded-lg border border-amber-200 bg-white/80 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-white"
              >
                +{formatNumber(lowStockProducts.length - 8)} lainnya
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Akses Cepat Owner */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400 px-0.5">
          Pintasan Operasional &amp; Keuangan
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {quickShortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="group rounded-2xl bg-white border border-slate-200/90 p-4 shadow-2xs hover:border-emerald-300 hover:shadow-xs transition-all flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-600 group-hover:bg-emerald-50 group-hover:text-emerald-600 transition-colors">
                    <Icon className="h-4 w-4" />
                  </span>
                  <p className="mt-3 text-sm font-bold text-slate-900 group-hover:text-emerald-800 transition-colors">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">{item.desc}</p>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
              </Link>
            );
          })}
        </div>
      </div>

      {/* Quick Start Card when no products */}
      {activeProducts.length === 0 && (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Package className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">
            Belum Ada {itemLabel} di Toko Anda
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">
            Mulai dengan menambahkan kategori dan {itemLabelLower} pertama Anda (beserta harga
            modal/HPP &amp; stok awal).
          </p>
          <Link
            href="/products"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            {businessProfile.terms.addItemLabel} Pertama
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
