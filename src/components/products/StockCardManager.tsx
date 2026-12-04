'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ClipboardCheck,
  Printer,
  Download,
  RefreshCw,
  Calendar,
  Package,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  History,
} from 'lucide-react';
import { formatDateID, formatDateTimeWIB, formatNumber } from '@/lib/format';
import type {
  Product,
  StockCardActivityType,
  StockCardRow,
  StockCardSummary,
  Store,
  StoreRole,
} from '@/types/database';
import { StockOpnameModal } from './StockOpnameModal';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';

export interface StockCardPagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

interface StockCardManagerProps {
  store: Store;
  role: StoreRole;
  products: Product[];
  initialProductId: string | null;
  initialFromDate: string;
  initialToDate: string;
  initialSummary: StockCardSummary | null;
  initialRows: StockCardRow[];
  initialPagination: StockCardPagination;
  initialError?: string | null;
}

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'custom';

const ACTIVITY_META: Record<
  StockCardActivityType,
  { label: string; badgeClass: string }
> = {
  sale: {
    label: 'Penjualan POS',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  void: {
    label: 'Void Transaksi',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  restock: {
    label: 'Restock / Masuk',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  opname: {
    label: 'Stok Opname / Penyesuaian',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  initial: {
    label: 'Stok Awal',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

function getWibDateString(offsetDays = 0): string {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function getWibMonthStartString(): string {
  const today = getWibDateString(0);
  return `${today.slice(0, 8)}01`;
}

export function StockCardManager({
  store,
  role,
  products: initialProducts,
  initialProductId,
  initialFromDate,
  initialToDate,
  initialSummary,
  initialRows,
  initialPagination,
  initialError,
}: StockCardManagerProps) {
  const canOpname = role === 'owner' || role === 'admin' || role === 'produksi';

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [selectedProductId, setSelectedProductId] = useState<string>(initialProductId ?? '');
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [activePreset, setActivePreset] = useState<DatePreset>('30d');
  const [mutationFilter, setMutationFilter] = useState<string>('all');
  const [page, setPage] = useState(initialPagination.page);

  const [summary, setSummary] = useState<StockCardSummary | null>(initialSummary);
  const [rows, setRows] = useState<StockCardRow[]>(initialRows);
  const [pagination, setPagination] = useState<StockCardPagination>(initialPagination);

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showOpnameModal, setShowOpnameModal] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  const isFirstRender = useRef(true);
  const activeProduct = products.find((p) => p.id === selectedProductId) ?? null;

  const fetchStockCard = useCallback(
    async (targetPage: number, productIdOverride?: string) => {
      const targetProductId = productIdOverride ?? selectedProductId;
      if (!targetProductId) return;

      setLoading(true);
      try {
        const params = new URLSearchParams({
          store_id: store.id,
          product_id: targetProductId,
          from: fromDate,
          to: toDate,
          type: mutationFilter,
          page: String(targetPage),
          pageSize: String(pagination.pageSize),
        });

        const res = await fetch(`/api/stock-card?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          product?: Product;
          summary?: StockCardSummary;
          rows?: StockCardRow[];
          pagination?: StockCardPagination;
          error?: string;
        };

        if (!res.ok) {
          setFeedback({ type: 'error', text: data.error || 'Gagal memuat kartu stok.' });
          return;
        }

        if (data.product) {
          setProducts((prev) =>
            prev.map((p) => (p.id === data.product!.id ? data.product! : p))
          );
        }
        if (data.summary) setSummary(data.summary);
        setRows(data.rows ?? []);
        if (data.pagination) setPagination(data.pagination);
      } catch {
        setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat memuat kartu stok.' });
      } finally {
        setLoading(false);
      }
    },
    [store.id, selectedProductId, fromDate, toDate, mutationFilter, pagination.pageSize]
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setPage(1);
    void fetchStockCard(1);
  }, [selectedProductId, fromDate, toDate, mutationFilter, fetchStockCard]);

  function applyPreset(preset: Exclude<DatePreset, 'custom'>) {
    setActivePreset(preset);
    const today = getWibDateString(0);
    if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === '7d') {
      setFromDate(getWibDateString(-6));
      setToDate(today);
    } else if (preset === '30d') {
      setFromDate(getWibDateString(-29));
      setToDate(today);
    } else if (preset === 'month') {
      setFromDate(getWibMonthStartString());
      setToDate(today);
    }
  }

  function handlePageChange(nextPage: number) {
    if (nextPage < 1 || nextPage > pagination.totalPages || nextPage === page) return;
    setPage(nextPage);
    void fetchStockCard(nextPage);
  }

  async function handleExportExcel() {
    if (!selectedProductId) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({
        store_id: store.id,
        product_id: selectedProductId,
        from: fromDate,
        to: toDate,
        type: mutationFilter,
      });

      const res = await fetch(`/api/stock-card/export?${params.toString()}`, {
        credentials: 'same-origin',
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: 'error',
          text: errPayload.error || 'Gagal mengekspor kartu stok ke Excel.',
        });
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match?.[1] ?? `kartu-stok-${fromDate}_sd_${toDate}.xlsx`;

      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat mengunduh Excel.' });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header (Non-Print) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline mb-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Produk &amp; Stok
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">Kartu Stok &amp; Stok Opname</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Riwayat kronologis mutasi barang (Penjualan POS, Void, Restock, dan Stok Opname).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchStockCard(page)}
            disabled={loading || !activeProduct}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!activeProduct}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Kartu Stok
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={exporting || !activeProduct}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {exporting ? 'Mengunduh...' : 'Export Excel (.xlsx)'}
          </button>
          {canOpname && activeProduct && (
            <button
              type="button"
              onClick={() => setShowOpnameModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              <ClipboardCheck className="h-4 w-4" />
              Stok Opname
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner (Non-Print) */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm print:hidden ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {products.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-slate-900">Belum Ada Produk Aktif</h2>
          <p className="mt-1 text-sm text-slate-600">
            Tambahkan produk terlebih dahulu di halaman Produk &amp; Stok untuk melihat kartu stok.
          </p>
        </div>
      ) : (
        <>
          {/* Filter Panel (Non-Print) */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3 print:hidden">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 mr-1">
                <Calendar className="h-3.5 w-3.5" />
                Periode:
              </span>
              {[
                { id: 'today', label: 'Hari Ini' },
                { id: '7d', label: '7 Hari Terakhir' },
                { id: '30d', label: '30 Hari Terakhir' },
                { id: 'month', label: 'Bulan Ini' },
              ].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id as Exclude<DatePreset, 'custom'>)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activePreset === preset.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-4">
                <select
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  aria-label="Pilih produk"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.sku ? `(${p.sku})` : ''} — Stok: {p.stock} {p.unit}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-2">
                <input
                  type="date"
                  value={fromDate}
                  max={toDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setActivePreset('custom');
                  }}
                  aria-label="Tanggal mulai"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <div className="lg:col-span-2">
                <input
                  type="date"
                  value={toDate}
                  min={fromDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setActivePreset('custom');
                  }}
                  aria-label="Tanggal akhir"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <div className="lg:col-span-4">
                <select
                  value={mutationFilter}
                  onChange={(e) => setMutationFilter(e.target.value)}
                  aria-label="Filter jenis mutasi"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  <option value="all">Semua Jenis Mutasi</option>
                  <option value="sale">Penjualan POS</option>
                  <option value="void">Void Transaksi</option>
                  <option value="restock">Restock / Masuk</option>
                  <option value="opname">Stok Opname / Penyesuaian</option>
                  <option value="initial">Stok Awal</option>
                </select>
              </div>
            </div>
          </div>

          {/* PRINTABLE STOCK CARD AREA */}
          {activeProduct && (
            <div id="printable-stock-card" className="space-y-5 print:space-y-4">
              {/* Print-Only Header */}
              <PrintDocumentHeader title="Kartu Stok (Mutasi Barang)" store={store}>
                <p>
                  Produk: <strong>{activeProduct.name}</strong>
                  {activeProduct.sku ? ` (SKU: ${activeProduct.sku})` : ''} &bull; Satuan:{' '}
                  <strong>{activeProduct.unit}</strong>
                </p>
                <p>
                  Periode:{' '}
                  <strong>
                    {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                    {formatDateID(`${toDate}T00:00:00+07:00`)}
                  </strong>
                </p>
              </PrintDocumentHeader>

              {/* 4 Stock Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print:grid-cols-4 print:gap-2.5">
                <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                      Stok Awal Periode
                    </span>
                    <History className="h-4 w-4 text-slate-400 print:hidden" />
                  </div>
                  <p className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                    {formatNumber(summary?.opening_stock ?? activeProduct.stock)}{' '}
                    <span className="text-xs font-normal text-slate-500">{activeProduct.unit}</span>
                  </p>
                </div>

                <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                      Total Masuk (+)
                    </span>
                    <ArrowDownLeft className="h-4 w-4 text-emerald-600 print:hidden" />
                  </div>
                  <p className="mt-2 text-xl font-bold text-emerald-700 tabular-nums print:text-slate-900">
                    +{formatNumber(summary?.total_in ?? 0)}{' '}
                    <span className="text-xs font-normal text-slate-500">{activeProduct.unit}</span>
                  </p>
                </div>

                <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                      Total Keluar (-)
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-red-500 print:hidden" />
                  </div>
                  <p className="mt-2 text-xl font-bold text-red-600 tabular-nums print:text-slate-900">
                    -{formatNumber(summary?.total_out ?? 0)}{' '}
                    <span className="text-xs font-normal text-slate-500">{activeProduct.unit}</span>
                  </p>
                </div>

                <div className="min-w-0 rounded-2xl bg-white border-2 border-emerald-200 p-4 shadow-xs break-inside-avoid print:border-slate-400 print:shadow-none print:p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600 print:text-slate-800">
                      Saldo Akhir / Aktual
                    </span>
                    <Package className="h-4 w-4 text-emerald-600 print:hidden" />
                  </div>
                  <p className="mt-2 text-xl font-extrabold text-slate-900 tabular-nums">
                    {formatNumber(summary?.closing_stock ?? activeProduct.stock)}{' '}
                    <span className="text-xs font-normal text-slate-500">{activeProduct.unit}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Stok sistem saat ini: <strong>{formatNumber(activeProduct.stock)}</strong>
                  </p>
                </div>
              </div>

              {/* Chronological Stock Mutations Table */}
              {loading && rows.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                  <span>Memuat riwayat kartu stok...</span>
                </div>
              ) : rows.length === 0 ? (
                <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
                  <History className="mx-auto h-10 w-10 text-slate-400" />
                  <h2 className="mt-3 text-base font-bold text-slate-900">
                    Belum Ada Mutasi Stok
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Tidak ada riwayat mutasi untuk produk ini pada rentang tanggal atau filter
                    aktivitas yang dipilih.
                  </p>
                </div>
              ) : (
                <div
                  className={`space-y-3 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}
                >
                  {/* Desktop Table (Also shown when printing) */}
                  <div className="hidden md:block print:block overflow-x-auto print:overflow-visible rounded-2xl bg-white border border-slate-200 shadow-xs print:border-slate-300 print:shadow-none print:rounded-lg">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                          <th className="px-4 py-3">Waktu (WIB)</th>
                          <th className="px-4 py-3">Jenis Aktivitas</th>
                          <th className="px-4 py-3">Referensi / Catatan</th>
                          <th className="px-4 py-3 text-right">Stok Sebelum</th>
                          <th className="px-4 py-3 text-right">Perubahan</th>
                          <th className="px-4 py-3 text-right">Saldo Setelah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm print:divide-slate-200">
                        {rows.map((row) => {
                          const meta = ACTIVITY_META[row.activity_type] ?? ACTIVITY_META.opname;
                          const isPositive = row.quantity_change > 0;
                          return (
                            <tr key={row.id} className="hover:bg-slate-50/70 break-inside-avoid">
                              <td className="px-4 py-3 text-xs text-slate-600 print:text-slate-900 whitespace-nowrap">
                                {formatDateTimeWIB(row.created_at)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex rounded-lg border px-2 py-0.5 text-xs font-semibold print:border-0 print:bg-transparent print:p-0 print:text-slate-900 ${meta.badgeClass}`}
                                >
                                  {meta.label}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-700 print:text-slate-900">
                                {row.receipt_number && (
                                  <span className="font-mono font-bold text-slate-900 mr-1.5">
                                    {row.receipt_number}
                                  </span>
                                )}
                                <span>{row.notes || '-'}</span>
                              </td>
                              <td className="px-4 py-3 text-right text-xs text-slate-600 print:text-slate-900 whitespace-nowrap tabular-nums">
                                {formatNumber(row.stock_before)}
                              </td>
                              <td
                                className={`px-4 py-3 text-right text-xs font-bold whitespace-nowrap tabular-nums ${
                                  isPositive ? 'text-emerald-700' : 'text-red-600'
                                } print:text-slate-900`}
                              >
                                {isPositive
                                  ? `+${formatNumber(row.quantity_change)}`
                                  : formatNumber(row.quantity_change)}
                              </td>
                              <td className="px-4 py-3 text-right text-xs font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
                                {formatNumber(row.stock_after)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards (Hidden on print) */}
                  <div className="md:hidden print:hidden space-y-2.5">
                    {rows.map((row) => {
                      const meta = ACTIVITY_META[row.activity_type] ?? ACTIVITY_META.opname;
                      const isPositive = row.quantity_change > 0;
                      return (
                        <div
                          key={row.id}
                          className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {formatDateTimeWIB(row.created_at)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700">
                            {row.receipt_number && (
                              <strong className="font-mono mr-1.5">{row.receipt_number}</strong>
                            )}
                            {row.notes || '-'}
                          </p>
                          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center text-xs">
                            <div>
                              <p className="text-slate-500">Sebelum</p>
                              <p className="font-semibold text-slate-700 tabular-nums">
                                {formatNumber(row.stock_before)}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">Perubahan</p>
                              <p
                                className={`font-bold tabular-nums ${
                                  isPositive ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {isPositive
                                  ? `+${formatNumber(row.quantity_change)}`
                                  : formatNumber(row.quantity_change)}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">Saldo</p>
                              <p className="font-extrabold text-slate-900 tabular-nums">
                                {formatNumber(row.stock_after)}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination Bar (Hidden on print) */}
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-2xl bg-white border border-slate-200 px-4 py-3 text-xs text-slate-600 print:hidden">
                    <span>
                      Menampilkan halaman{' '}
                      <strong className="text-slate-900">{pagination.page}</strong> dari{' '}
                      <strong className="text-slate-900">{pagination.totalPages}</strong> (
                      {formatNumber(pagination.totalCount)} mutasi)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePageChange(page - 1)}
                        disabled={page <= 1 || loading}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Sebelumnya
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePageChange(page + 1)}
                        disabled={page >= pagination.totalPages || loading}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Berikutnya
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <PrintDocumentFooter store={store} />
            </div>
          )}
        </>
      )}

      {/* Stock Opname Modal */}
      {showOpnameModal && activeProduct && (
        <StockOpnameModal
          storeId={store.id}
          product={activeProduct}
          onClose={() => setShowOpnameModal(false)}
          onCompleted={(result) => {
            setShowOpnameModal(false);
            setProducts((prev) =>
              prev.map((p) => (p.id === result.product.id ? result.product : p))
            );
            setFeedback({
              type: 'success',
              text: `Stok opname "${result.product.name}" berhasil disimpan. Stok terbaru: ${formatNumber(result.product.stock)} ${result.product.unit}.`,
            });
            void fetchStockCard(1, result.product.id);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
