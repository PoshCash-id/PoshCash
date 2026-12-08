'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Printer,
  Download,
  RefreshCw,
  Calendar,
  Search,
  Truck,
  CheckCircle2,
  AlertCircle,
  Clock,
  Ban,
  Eye,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Wallet,
  ReceiptText,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '@/lib/format';
import type {
  Ingredient,
  Product,
  Purchase,
  PurchasePaymentStatus,
  Store,
  StoreRole,
  Supplier,
} from '@/types/database';
import { PurchaseFormModal } from './PurchaseFormModal';
import { PurchaseDetailModal } from './PurchaseDetailModal';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';

export interface PurchasesSummary {
  totalPurchases: number;
  totalPaid: number;
  totalRemaining: number;
  completedCount: number;
}

export interface PurchasesPagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

interface PurchasesManagerProps {
  store: Store;
  role: StoreRole;
  initialSuppliers: Supplier[];
  initialProducts: Product[];
  initialIngredients: Ingredient[];
  initialFromDate: string;
  initialToDate: string;
  initialPurchases: Purchase[];
  initialSummary: PurchasesSummary;
  initialPagination: PurchasesPagination;
  initialError?: string | null;
}

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'custom';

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

export function PurchasesManager({
  store,
  role,
  initialSuppliers,
  initialProducts,
  initialIngredients,
  initialFromDate,
  initialToDate,
  initialPurchases,
  initialSummary,
  initialPagination,
  initialError,
}: PurchasesManagerProps) {
  const canManage = role === 'owner' || role === 'admin';

  const [suppliers, setSuppliers] = useState<Supplier[]>(initialSuppliers);
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [activePreset, setActivePreset] = useState<DatePreset>('30d');
  const [supplierFilter, setSupplierFilter] = useState<string>('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | PurchasePaymentStatus>(
    'all'
  );
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(initialPagination.page);

  const [purchases, setPurchases] = useState<Purchase[]>(initialPurchases);
  const [summary, setSummary] = useState<PurchasesSummary>(initialSummary);
  const [pagination, setPagination] = useState<PurchasesPagination>(initialPagination);

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  const isFirstRender = useRef(true);

  const supplierMap = useMemo(() => {
    const map = new Map<string, string>();
    suppliers.forEach((s) => map.set(s.id, s.name));
    return map;
  }, [suppliers]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchPurchases = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          store_id: store.id,
          from: fromDate,
          to: toDate,
          supplier_id: supplierFilter,
          payment_status: paymentStatusFilter,
          search: debouncedSearch,
          page: String(targetPage),
          pageSize: String(pagination.pageSize),
        });

        const res = await fetch(`/api/purchases?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          purchases?: Purchase[];
          summary?: PurchasesSummary;
          pagination?: PurchasesPagination;
          error?: string;
        };

        if (!res.ok) {
          setFeedback({ type: 'error', text: data.error || 'Gagal memuat pembelian.' });
          return;
        }

        setPurchases(data.purchases ?? []);
        if (data.summary) setSummary(data.summary);
        if (data.pagination) setPagination(data.pagination);
      } catch {
        setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat memuat pembelian.' });
      } finally {
        setLoading(false);
      }
    },
    [
      store.id,
      fromDate,
      toDate,
      supplierFilter,
      paymentStatusFilter,
      debouncedSearch,
      pagination.pageSize,
    ]
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setPage(1);
    void fetchPurchases(1);
  }, [fromDate, toDate, supplierFilter, paymentStatusFilter, debouncedSearch, fetchPurchases]);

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
    void fetchPurchases(nextPage);
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        store_id: store.id,
        from: fromDate,
        to: toDate,
        supplier_id: supplierFilter,
        payment_status: paymentStatusFilter,
        search: debouncedSearch,
      });

      const res = await fetch(`/api/purchases/export?${params.toString()}`, {
        credentials: 'same-origin',
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: 'error',
          text: errPayload.error || 'Gagal mengekspor laporan pembelian.',
        });
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match?.[1] ?? `laporan-pembelian-${fromDate}_sd_${toDate}.xlsx`;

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

  function renderStatusBadge(p: Purchase) {
    if (p.status === 'voided') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
          <Ban className="h-3 w-3" />
          Void
        </span>
      );
    }
    if (p.payment_status === 'paid') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3 w-3" />
          Lunas
        </span>
      );
    }
    if (p.payment_status === 'partial') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
          <Clock className="h-3 w-3" />
          Cicilan
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
        <Clock className="h-3 w-3" />
        Belum Bayar
      </span>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header (Non-Print) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pembelian &amp; Hutang Supplier</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Catat restock barang dari supplier (Lunas / Cicilan) dengan pembaruan stok otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchPurchases(page)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Laporan
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {exporting ? 'Mengunduh...' : 'Export Excel (.xlsx)'}
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Catat Pembelian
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
          <div className="lg:col-span-3 relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari No. Nota (PO-...)"
              className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />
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
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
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
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="lg:col-span-3">
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              aria-label="Filter supplier"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Supplier</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <select
              value={paymentStatusFilter}
              onChange={(e) =>
                setPaymentStatusFilter(e.target.value as 'all' | PurchasePaymentStatus)
              }
              aria-label="Filter status bayar"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Status</option>
              <option value="paid">Lunas</option>
              <option value="partial">Cicilan</option>
              <option value="unpaid">Belum Bayar</option>
            </select>
          </div>
        </div>
      </div>

      {/* PRINTABLE REPORT AREA */}
      <div id="printable-purchases-report" className="space-y-5 print:space-y-4">
        {/* Print-Only Header */}
        <PrintDocumentHeader title="Laporan Pembelian Barang & Hutang Supplier" store={store}>
          <p>
            Periode:{' '}
            <strong>
              {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
              {formatDateID(`${toDate}T00:00:00+07:00`)}
            </strong>
            {supplierFilter !== 'all'
              ? ` · Supplier: ${supplierMap.get(supplierFilter) ?? '-'}`
              : ''}
            {paymentStatusFilter !== 'all'
              ? ` · Status: ${
                  paymentStatusFilter === 'paid'
                    ? 'Lunas'
                    : paymentStatusFilter === 'partial'
                      ? 'Cicilan'
                      : 'Belum Bayar'
                }`
              : ''}
            {debouncedSearch ? ` · Cari: "${debouncedSearch}"` : ''}
          </p>
        </PrintDocumentHeader>

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 print:grid-cols-4 print:gap-2.5">
          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Total Pembelian
              </span>
              <Truck className="h-4 w-4 text-emerald-600 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
              {formatRupiah(summary.totalPurchases)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Nota aktif (non-void)</p>
          </div>

          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Total Terbayar
              </span>
              <Wallet className="h-4 w-4 text-blue-600 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-emerald-700 whitespace-nowrap tabular-nums print:text-slate-900">
              {formatRupiah(summary.totalPaid)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Lunas + cicilan dibayar</p>
          </div>

          <div className="min-w-0 rounded-2xl bg-white border-2 border-amber-200 p-4 shadow-xs break-inside-avoid print:border-slate-400 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 print:text-slate-800">
                Sisa Hutang Vendor
              </span>
              <Clock className="h-4 w-4 text-amber-600 print:hidden" />
            </div>
            <p
              className={`mt-2 text-lg font-extrabold whitespace-nowrap tabular-nums ${
                summary.totalRemaining > 0 ? 'text-amber-700' : 'text-emerald-700'
              } print:text-slate-900`}
            >
              {formatRupiah(summary.totalRemaining)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Belum dilunasi ke supplier</p>
          </div>

          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Jumlah Nota
              </span>
              <ReceiptText className="h-4 w-4 text-slate-400 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 tabular-nums">
              {formatNumber(summary.completedCount)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Nota pembelian selesai</p>
          </div>
        </div>

        {/* Purchases Table / Empty State */}
        {loading && purchases.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            <span>Memuat data pembelian...</span>
          </div>
        ) : purchases.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
            <Truck className="mx-auto h-10 w-10 text-slate-400" />
            <h2 className="mt-3 text-base font-bold text-slate-900">Belum Ada Nota Pembelian</h2>
            <p className="mt-1 text-sm text-slate-600">
              Klik tombol &quot;Catat Pembelian&quot; untuk mencatat restock barang dari supplier.
            </p>
          </div>
        ) : (
          <div className={`space-y-3 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}>
            {/* Desktop Table (Also used for Print) */}
            <div className="hidden md:block print:block overflow-x-auto print:overflow-visible rounded-2xl bg-white border border-slate-200 shadow-xs print:border-slate-300 print:shadow-none print:rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                    <th className="px-4 py-3">No. Nota &amp; Tanggal</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Terbayar</th>
                    <th className="px-4 py-3 text-right">Sisa Hutang</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right print:hidden">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm print:divide-slate-200">
                  {purchases.map((p) => {
                    const isVoid = p.status === 'voided';
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 break-inside-avoid">
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-bold text-slate-900">
                            {p.invoice_number}
                          </p>
                          <p className="text-[11px] text-slate-500 print:text-slate-700">
                            {formatDateID(`${p.purchase_date}T00:00:00+07:00`)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                          {supplierMap.get(p.supplier_id) ?? '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                          <span className={isVoid ? 'line-through text-slate-400' : ''}>
                            {formatRupiah(p.total_amount)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-semibold text-emerald-700 whitespace-nowrap tabular-nums print:text-slate-900">
                          {formatRupiah(p.paid_amount)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-bold whitespace-nowrap tabular-nums">
                          <span
                            className={
                              Number(p.remaining_amount) > 0 && !isVoid
                                ? 'text-amber-700'
                                : 'text-slate-400'
                            }
                          >
                            {formatRupiah(p.remaining_amount)}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{renderStatusBadge(p)}</td>
                        <td className="px-4 py-3 text-right print:hidden">
                          <button
                            type="button"
                            onClick={() => setDetailPurchase(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {Number(p.remaining_amount) > 0 && !isVoid ? 'Detail / Bayar' : 'Detail'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden print:hidden space-y-3">
              {purchases.map((p) => {
                const isVoid = p.status === 'voided';
                return (
                  <div
                    key={p.id}
                    className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-bold text-slate-900">
                          {p.invoice_number}
                        </p>
                        <p className="text-xs font-semibold text-slate-700 mt-0.5">
                          {supplierMap.get(p.supplier_id) ?? '-'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatDateID(`${p.purchase_date}T00:00:00+07:00`)}
                        </p>
                      </div>
                      {renderStatusBadge(p)}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                      <div>
                        <p className="text-slate-500">Total</p>
                        <p className="font-bold text-slate-900 tabular-nums">
                          {formatRupiah(p.total_amount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Terbayar</p>
                        <p className="font-semibold text-emerald-700 tabular-nums">
                          {formatRupiah(p.paid_amount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Sisa</p>
                        <p
                          className={`font-bold tabular-nums ${
                            Number(p.remaining_amount) > 0 && !isVoid
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatRupiah(p.remaining_amount)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setDetailPurchase(p)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {Number(p.remaining_amount) > 0 && !isVoid
                        ? 'Lihat Detail & Catat Cicilan'
                        : 'Lihat Detail Nota'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Pagination Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-2xl bg-white border border-slate-200 px-4 py-3 text-xs text-slate-600 print:hidden">
              <span>
                Menampilkan halaman <strong className="text-slate-900">{pagination.page}</strong>{' '}
                dari <strong className="text-slate-900">{pagination.totalPages}</strong> (
                {formatNumber(pagination.totalCount)} nota)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page <= 1 || loading}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Sebelumnya
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= pagination.totalPages || loading}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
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

      {/* Create Purchase Modal */}
      {showCreateModal && (
        <PurchaseFormModal
          storeId={store.id}
          businessType={store.business_type}
          defaultDate={getWibDateString(0)}
          suppliers={suppliers}
          products={initialProducts}
          ingredients={initialIngredients}
          onClose={() => setShowCreateModal(false)}
          onSupplierCreated={(newSup) =>
            setSuppliers((prev) => [...prev, newSup].sort((a, b) => a.name.localeCompare(b.name)))
          }
          onCreated={() => {
            setShowCreateModal(false);
            setFeedback({
              type: 'success',
              text: 'Nota pembelian berhasil disimpan dan stok produk telah bertambah otomatis.',
            });
            setPage(1);
            void fetchPurchases(1);
          }}
        />
      )}

      {/* Detail & Payment Modal */}
      {detailPurchase && (
        <PurchaseDetailModal
          store={store}
          storeId={store.id}
          purchase={detailPurchase}
          canManage={canManage}
          defaultDate={getWibDateString(0)}
          onClose={() => setDetailPurchase(null)}
          onUpdated={(msg) => {
            setFeedback({ type: 'success', text: msg });
            void fetchPurchases(page);
          }}
        />
      )}
    </div>
  );
}
