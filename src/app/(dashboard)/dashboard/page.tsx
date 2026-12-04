import Link from 'next/link';
import {
  Package,
  AlertTriangle,
  ShoppingCart,
  TrendingUp,
  ArrowRight,
  ReceiptText,
} from 'lucide-react';
import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { formatNumber, formatRupiah } from '@/lib/format';

export default async function DashboardPage() {
  const { store, role } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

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
      .gte('created_at', todayStart.toISOString()),
  ]);

  const activeProducts = products ?? [];
  const lowStockProducts = activeProducts.filter((p) => p.stock <= (p.min_stock ?? 5));
  const trxList = todayTransactions ?? [];
  const todayRevenue = trxList.reduce((acc, t) => acc + Number(t.total_amount || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Ringkasan Toko</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Selamat datang di <span className="font-semibold text-slate-800">{store.name}</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/products"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Package className="h-4 w-4 text-emerald-600" />
            Kelola Produk &amp; Stok
          </Link>
          <Link
            href="/pos"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
          >
            <ShoppingCart className="h-4 w-4" />
            Buka Kasir
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Omzet Hari Ini</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{formatRupiah(todayRevenue)}</p>
          <p className="mt-1 text-xs text-slate-500">{formatNumber(trxList.length)} transaksi selesai</p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Produk Aktif</span>
            <Package className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{formatNumber(activeProducts.length)}</p>
          <p className="mt-1 text-xs text-slate-500">Siap dijual di kasir</p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Stok Menipis / Habis</span>
            <AlertTriangle
              className={`h-4 w-4 ${lowStockProducts.length > 0 ? 'text-amber-500' : 'text-slate-400'}`}
            />
          </div>
          <p
            className={`mt-2 text-2xl font-bold ${
              lowStockProducts.length > 0 ? 'text-amber-600' : 'text-slate-900'
            }`}
          >
            {formatNumber(lowStockProducts.length)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Produk dengan stok &le; minimal stok</p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Hak Akses Anda</span>
            <ReceiptText className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-bold capitalize text-slate-900">{role}</p>
          <p className="mt-1 text-xs text-slate-500">Pajak default: {store.default_tax_rate}%</p>
        </div>
      </div>

      {/* Low Stock Alert List */}
      {lowStockProducts.length > 0 && (
        <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <h2 className="text-sm font-bold text-amber-900">
                Perlu Segera Restock ({lowStockProducts.length} produk)
              </h2>
            </div>
            <Link
              href="/products"
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline"
            >
              Atur Stok
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {lowStockProducts.slice(0, 8).map((item) => (
              <span
                key={item.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  item.stock === 0
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-white border-amber-200 text-amber-900'
                }`}
              >
                <span>{item.name}</span>
                <span className="font-bold">({item.stock})</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Quick Start Card when no products */}
      {activeProducts.length === 0 && (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-slate-900">Belum Ada Produk di Toko Anda</h2>
          <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">
            Mulai dengan menambahkan kategori dan produk pertama Anda (beserta harga modal/HPP &amp; stok awal).
          </p>
          <Link
            href="/products"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            Tambah Produk Pertama
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
