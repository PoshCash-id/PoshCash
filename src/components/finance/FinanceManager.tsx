'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Printer,
  Download,
  RefreshCw,
  Calendar,
  Search,
  TrendingUp,
  TrendingDown,
  Wallet,
  Receipt,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  PieChart,
  X,
} from 'lucide-react';
import { formatDateID, formatNumber, formatPercent, formatRupiah } from '@/lib/format';
import type { Expense, FinanceSummary, Store, StoreRole } from '@/types/database';
import { EXPENSE_CATEGORIES, ExpenseFormModal } from './ExpenseFormModal';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { FinanceSubNav } from './FinanceSubNav';

export interface FinancePagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

interface FinanceManagerProps {
  store: Store;
  role: StoreRole;
  initialFromDate: string;
  initialToDate: string;
  initialSummary: FinanceSummary;
  initialExpenses: Expense[];
  initialPagination: FinancePagination;
  initialSetupError?: string | null;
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

export function FinanceManager({
  store,
  role,
  initialFromDate,
  initialToDate,
  initialSummary,
  initialExpenses,
  initialPagination,
  initialSetupError,
}: FinanceManagerProps) {
  const canManage = role === 'owner' || role === 'admin';

  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [activePreset, setActivePreset] = useState<DatePreset>('month');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(initialPagination.page);

  const [summary, setSummary] = useState<FinanceSummary>(initialSummary);
  const [expenses, setExpenses] = useState<Expense[]>(initialExpenses);
  const [pagination, setPagination] = useState<FinancePagination>(initialPagination);

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialSetupError ? { type: 'error', text: initialSetupError } : null
  );

  const isFirstRender = useRef(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchFinance = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          store_id: store.id,
          from: fromDate,
          to: toDate,
          category: categoryFilter,
          search: debouncedSearch,
          page: String(targetPage),
          pageSize: String(pagination.pageSize),
        });

        const res = await fetch(`/api/finance?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          summary?: FinanceSummary;
          expenses?: Expense[];
          pagination?: FinancePagination;
          error?: string;
        };

        if (!res.ok) {
          setFeedback({
            type: 'error',
            text: data.error || 'Gagal memuat laporan keuangan.',
          });
          return;
        }

        if (data.summary) setSummary(data.summary);
        setExpenses(data.expenses ?? []);
        if (data.pagination) setPagination(data.pagination);
      } catch {
        setFeedback({
          type: 'error',
          text: 'Terjadi gangguan jaringan saat memuat data keuangan.',
        });
      } finally {
        setLoading(false);
      }
    },
    [store.id, fromDate, toDate, categoryFilter, debouncedSearch, pagination.pageSize]
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setPage(1);
    void fetchFinance(1);
  }, [fromDate, toDate, categoryFilter, debouncedSearch, fetchFinance]);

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
    void fetchFinance(nextPage);
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        store_id: store.id,
        from: fromDate,
        to: toDate,
        category: categoryFilter,
        search: debouncedSearch,
      });

      const res = await fetch(`/api/finance/export?${params.toString()}`, {
        credentials: 'same-origin',
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: 'error',
          text: errPayload.error || 'Gagal mengekspor laporan Excel.',
        });
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match?.[1] ?? `laporan-laba-rugi-${fromDate}_sd_${toDate}.xlsx`;

      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Terjadi gangguan jaringan saat mengunduh file Excel.',
      });
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteExpense(expense: Expense) {
    const confirmed = window.confirm(
      `Hapus catatan pengeluaran "${expense.category}" sebesar ${formatRupiah(expense.amount)}?`
    );
    if (!confirmed) return;

    setDeletingId(expense.id);
    try {
      const res = await fetch(
        `/api/finance/expenses/${expense.id}?store_id=${encodeURIComponent(store.id)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };

      if (!res.ok || !data.ok) {
        setFeedback({ type: 'error', text: data.error || 'Gagal menghapus pengeluaran.' });
        return;
      }

      setFeedback({ type: 'success', text: 'Catatan pengeluaran berhasil dihapus.' });
      void fetchFinance(page);
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat menghapus pengeluaran.' });
    } finally {
      setDeletingId(null);
    }
  }

  const netSales = Number(summary.net_sales || 0);
  const totalCogs = Number(summary.total_cogs || 0);
  const grossProfit = Number(summary.gross_profit || 0);
  const totalExpenses = Number(summary.total_expenses || 0);
  const netProfit = Number(summary.net_profit || 0);
  const grossMargin = netSales > 0 ? grossProfit / netSales : 0;
  const netMargin = netSales > 0 ? netProfit / netSales : 0;

  const profitStatus =
    netProfit > 0
      ? { label: 'UNTUNG', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', text: 'text-emerald-700' }
      : netProfit < 0
        ? { label: 'RUGI', badge: 'bg-red-100 text-red-700 border-red-200', text: 'text-red-600' }
        : { label: 'IMPAS', badge: 'bg-slate-100 text-slate-700 border-slate-200', text: 'text-slate-800' };

  const allCategoryOptions = Array.from(
    new Set([
      ...EXPENSE_CATEGORIES,
      ...(summary.expenses_by_category ?? []).map((item) => item.category),
    ])
  );

  return (
    <div className="space-y-5">
      <FinanceSubNav />

      {/* Header & Action Buttons (Non-Print) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laporan Laba Rugi &amp; Pengeluaran</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Pantau omzet bersih, HPP, beban operasional, dan laba rugi toko secara otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchFinance(page)}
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
            <Printer className="h-3.5 w-3.5 text-slate-600" />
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
            {exporting ? 'Mengunduh .xlsx...' : 'Export Excel (.xlsx)'}
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingExpense(null);
                setShowExpenseModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Catat Pengeluaran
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

      {/* Filter Bar (Non-Print) */}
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
          <div className="lg:col-span-3">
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
          <div className="lg:col-span-3">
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
          <div className="lg:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter kategori pengeluaran"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="all">Semua Kategori Pengeluaran</option>
              {allCategoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-3 relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari catatan pengeluaran..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-8 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Hapus pencarian pengeluaran"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* PRINTABLE REPORT AREA */}
      <div id="printable-finance-report" className="space-y-5 print:space-y-4">
        {/* Print-Only Formal Header */}
        <PrintDocumentHeader title="Laporan Pengeluaran & Laba Rugi" store={store}>
          <p>
            Periode Laporan:{' '}
            <strong>
              {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
              {formatDateID(`${toDate}T00:00:00+07:00`)}
            </strong>
          </p>
        </PrintDocumentHeader>

        {/* 5 KPI Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 print:grid-cols-3 print:gap-2.5">
          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Omzet Bersih
              </span>
              <Receipt className="h-4 w-4 shrink-0 text-emerald-600 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
              {formatRupiah(netSales)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              {formatNumber(summary.completed_transactions)} transaksi selesai
            </p>
          </div>

          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Total HPP (COGS)
              </span>
              <TrendingDown className="h-4 w-4 shrink-0 text-amber-600 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
              {formatRupiah(totalCogs)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              {netSales > 0 ? `${formatPercent(totalCogs / netSales)} dari omzet` : 'Modal terjual'}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Laba Kotor
              </span>
              <TrendingUp className="h-4 w-4 shrink-0 text-blue-600 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-blue-700 whitespace-nowrap tabular-nums print:text-slate-900">
              {formatRupiah(grossProfit)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              Margin: <strong>{formatPercent(grossMargin)}</strong>
            </p>
          </div>

          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-4 shadow-xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Pengeluaran Operasional
              </span>
              <Wallet className="h-4 w-4 shrink-0 text-red-500 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-red-600 whitespace-nowrap tabular-nums print:text-slate-900">
              {formatRupiah(totalExpenses)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              {formatNumber(summary.expense_count)} catatan biaya
            </p>
          </div>

          <div className="min-w-0 sm:col-span-2 lg:col-span-2 xl:col-span-1 rounded-2xl bg-white border-2 border-slate-200 p-4 shadow-xs break-inside-avoid print:col-span-2 print:border-slate-400 print:shadow-none print:p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 print:text-slate-800">
                Laba / Rugi Bersih
              </span>
              <span
                className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${profitStatus.badge}`}
              >
                {profitStatus.label}
              </span>
            </div>
            <p className={`mt-2 text-lg font-extrabold whitespace-nowrap tabular-nums ${profitStatus.text}`}>
              {formatRupiah(netProfit)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              Net Margin: <strong>{formatPercent(netMargin)}</strong>
            </p>
          </div>
        </div>

        {/* P&L Breakdown + Category Breakdown Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 print:grid-cols-1 print:gap-4">
          {/* Structured P&L Statement */}
          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3 break-inside-avoid print:border-slate-300 print:shadow-none print:p-4">
            <h2 className="text-sm font-bold text-slate-900">Ringkasan Laporan Laba Rugi</h2>
            <div className="space-y-2 text-sm">
              <div className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200">
                <span className="min-w-0 text-slate-600 print:text-slate-800">
                  Omzet Bersih (Non-Void)
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-slate-900">
                  {formatRupiah(netSales)}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200">
                <span className="min-w-0 text-slate-600 print:text-slate-800">
                  Harga Pokok Penjualan (HPP / COGS)
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-red-600 print:text-slate-900">
                  -{formatRupiah(totalCogs)}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4 py-2 border-b border-slate-200 bg-slate-50/80 px-2.5 rounded-lg print:bg-slate-100 print:border-slate-300">
                <span className="min-w-0 font-bold text-slate-800">
                  Laba Kotor ({formatPercent(grossMargin)})
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-bold text-blue-700 print:text-slate-900">
                  {formatRupiah(grossProfit)}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200">
                <span className="min-w-0 text-slate-600 print:text-slate-800">
                  Total Pengeluaran Operasional
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-red-600 print:text-slate-900">
                  -{formatRupiah(totalExpenses)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5 px-3 rounded-xl bg-slate-100/80 print:border print:border-slate-400">
                <div className="min-w-0 flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900">Laba / Rugi Bersih</span>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${profitStatus.badge}`}
                  >
                    {profitStatus.label}
                  </span>
                </div>
                <span
                  className={`shrink-0 whitespace-nowrap tabular-nums text-right text-base font-extrabold ${profitStatus.text}`}
                >
                  {formatRupiah(netProfit)}
                </span>
              </div>
              {Number(summary.total_tax || 0) > 0 && (
                <p className="text-[11px] text-slate-500 pt-1 print:text-slate-700">
                  * Pajak penjualan terkumpul pada periode ini: {formatRupiah(summary.total_tax)}{' '}
                  (tidak dihitung sebagai omzet bersih).
                </p>
              )}
            </div>
          </div>

          {/* Expense Breakdown by Category */}
          <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3 break-inside-avoid print:border-slate-300 print:shadow-none print:p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2">
                <PieChart className="h-4 w-4 shrink-0 text-emerald-600 print:hidden" />
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  Rincian Pengeluaran per Kategori
                </h2>
              </div>
              <span className="shrink-0 whitespace-nowrap tabular-nums text-xs font-bold text-slate-700">
                {formatRupiah(totalExpenses)}
              </span>
            </div>

            {(summary.expenses_by_category ?? []).length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Belum ada pengeluaran tercatat pada periode ini.
              </div>
            ) : (
              <div className="space-y-3">
                {summary.expenses_by_category.map((item) => {
                  const pct = totalExpenses > 0 ? Number(item.total) / totalExpenses : 0;
                  return (
                    <div key={item.category} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-3 text-xs">
                        <span className="min-w-0 truncate font-semibold text-slate-800">
                          {item.category}{' '}
                          <span className="font-normal text-slate-400 print:text-slate-600">
                            ({item.count}x)
                          </span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-bold text-slate-900">
                          {formatRupiah(item.total)}{' '}
                          <span className="font-normal text-slate-500 print:text-slate-700">
                            ({formatPercent(pct)})
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden print:border print:border-slate-200">
                        <div
                          className="h-full rounded-full bg-emerald-500 print:bg-slate-700"
                          style={{ width: `${Math.min(100, Math.max(2, pct * 100))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Expenses List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Riwayat Pengeluaran Operasional
            </h2>
            <span className="text-xs text-slate-500">
              {formatNumber(pagination.totalCount)} catatan ditemukan
            </span>
          </div>

          {loading && expenses.length === 0 ? (
            <div
              className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden divide-y divide-slate-100 animate-pulse"
              role="status"
              aria-label="Memuat data pengeluaran..."
            >
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1">
                    <div className="h-4 w-32 rounded bg-slate-200/80" />
                    <div className="h-3 w-48 max-w-[70%] rounded bg-slate-100" />
                  </div>
                  <div className="h-5 w-24 rounded bg-slate-200/80" />
                </div>
              ))}
            </div>
          ) : expenses.length === 0 ? (
            <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
              <Wallet className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-bold text-slate-900">Belum Ada Pengeluaran</h3>
              <p className="mt-1 text-sm text-slate-600">
                Belum ada catatan pengeluaran pada periode atau filter yang dipilih.
              </p>
            </div>
          ) : (
            <div className={`space-y-3 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}>
              {/* Desktop Table (Also shown when printing) */}
              <div className="hidden md:block print:block overflow-x-auto print:overflow-visible rounded-2xl bg-white border border-slate-200 shadow-xs print:border-slate-300 print:shadow-none print:rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                      <th className="px-4 py-3">Tanggal</th>
                      <th className="px-4 py-3">Kategori</th>
                      <th className="px-4 py-3">Deskripsi / Catatan</th>
                      <th className="px-4 py-3 text-right">Nominal</th>
                      {canManage && <th className="px-4 py-3 text-right print:hidden">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm print:divide-slate-200">
                    {expenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50/70 break-inside-avoid">
                        <td className="px-4 py-3 text-xs text-slate-600 print:text-slate-900 whitespace-nowrap">
                          {formatDateID(`${exp.expense_date}T00:00:00+07:00`)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 print:bg-transparent print:p-0 print:text-slate-900">
                            {exp.category}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 print:text-slate-900">
                          {exp.description || <span className="text-slate-400">-</span>}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatRupiah(exp.amount)}
                        </td>
                        {canManage && (
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingExpense(exp);
                                  setShowExpenseModal(true);
                                }}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                                title="Edit Pengeluaran"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExpense(exp)}
                                disabled={deletingId === exp.id}
                                className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                                title="Hapus Pengeluaran"
                              >
                                {deletingId === exp.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (Hidden on print) */}
              <div className="md:hidden print:hidden space-y-2.5">
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          {exp.category}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {formatDateID(`${exp.expense_date}T00:00:00+07:00`)}
                        </p>
                      </div>
                      <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(exp.amount)}
                      </p>
                    </div>
                    {exp.description && (
                      <p className="text-xs text-slate-600">{exp.description}</p>
                    )}
                    {canManage && (
                      <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingExpense(exp);
                            setShowExpenseModal(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(exp)}
                          disabled={deletingId === exp.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          {deletingId === exp.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          Hapus
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Pagination Bar (Hidden on print) */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-2xl bg-white border border-slate-200 px-4 py-3 text-xs text-slate-600 print:hidden">
                <span>
                  Menampilkan halaman <strong className="text-slate-900">{pagination.page}</strong>{' '}
                  dari <strong className="text-slate-900">{pagination.totalPages}</strong> (
                  {formatNumber(pagination.totalCount)} pengeluaran)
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
        </div>

        <PrintDocumentFooter store={store} />
      </div>

      {/* Add / Edit Expense Modal */}
      {showExpenseModal && (
        <ExpenseFormModal
          storeId={store.id}
          defaultDate={getWibDateString(0)}
          editingExpense={editingExpense}
          onClose={() => {
            setShowExpenseModal(false);
            setEditingExpense(null);
          }}
          onSaved={(_saved, isEdit) => {
            setShowExpenseModal(false);
            setEditingExpense(null);
            setFeedback({
              type: 'success',
              text: isEdit
                ? 'Catatan pengeluaran berhasil diperbarui.'
                : 'Pengeluaran baru berhasil dicatat.',
            });
            void fetchFinance(isEdit ? page : 1);
            if (!isEdit) setPage(1);
          }}
        />
      )}
    </div>
  );
}
