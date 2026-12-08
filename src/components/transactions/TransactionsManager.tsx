'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  ReceiptText,
  TrendingUp,
  CheckCircle2,
  Ban,
  Eye,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Calendar,
  X,
  Printer,
} from 'lucide-react';
import { formatDateID, formatDateTimeWIB, formatNumber, formatRupiah } from '@/lib/format';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type { PaymentMethod, Store, StoreRole, Transaction } from '@/types/database';
import { TransactionDetailModal } from './TransactionDetailModal';
import { VoidTransactionModal } from './VoidTransactionModal';

export interface TransactionsSummary {
  netSales: number;
  completedCount: number;
  voidedCount: number;
}

export interface TransactionsPagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

interface TransactionsManagerProps {
  store: Store;
  role: StoreRole;
  initialFromDate: string;
  initialToDate: string;
  initialTransactions: Transaction[];
  initialSummary: TransactionsSummary;
  initialPagination: TransactionsPagination;
}

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'custom';

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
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

export function TransactionsManager({
  store,
  role,
  initialFromDate,
  initialToDate,
  initialTransactions,
  initialSummary,
  initialPagination,
}: TransactionsManagerProps) {
  const canVoid = role === 'owner' || role === 'admin';

  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [activePreset, setActivePreset] = useState<DatePreset>('7d');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'voided'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethod>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(initialPagination.page);

  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [summary, setSummary] = useState<TransactionsSummary>(initialSummary);
  const [pagination, setPagination] = useState<TransactionsPagination>(initialPagination);

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [detailTransaction, setDetailTransaction] = useState<Transaction | null>(null);
  const [voidingTransaction, setVoidingTransaction] = useState<Transaction | null>(null);

  const isFirstRender = useRef(true);

  // Debounce pencarian nomor struk agar tidak spam API saat mengetik
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchTransactions = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          store_id: store.id,
          from: fromDate,
          to: toDate,
          status: statusFilter,
          payment_method: paymentFilter,
          search: debouncedSearch,
          page: String(targetPage),
          pageSize: String(pagination.pageSize),
        });

        const res = await fetch(`/api/transactions?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          transactions?: Transaction[];
          summary?: TransactionsSummary;
          pagination?: TransactionsPagination;
          error?: string;
        };

        if (!res.ok) {
          setFeedback({
            type: 'error',
            text: data.error || 'Gagal memuat riwayat transaksi.',
          });
          return;
        }

        setTransactions(data.transactions ?? []);
        if (data.summary) setSummary(data.summary);
        if (data.pagination) setPagination(data.pagination);
      } catch {
        setFeedback({
          type: 'error',
          text: 'Terjadi gangguan jaringan saat memuat riwayat transaksi.',
        });
      } finally {
        setLoading(false);
      }
    },
    [store.id, fromDate, toDate, statusFilter, paymentFilter, debouncedSearch, pagination.pageSize]
  );

  // Refetch ketika filter berubah (reset ke halaman 1)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setPage(1);
    void fetchTransactions(1);
  }, [fromDate, toDate, statusFilter, paymentFilter, debouncedSearch, fetchTransactions]);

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
    void fetchTransactions(nextPage);
  }

  function handleVoidSuccess(updated: Transaction) {
    setVoidingTransaction(null);
    setDetailTransaction(null);
    setFeedback({
      type: 'success',
      text: `Transaksi ${updated.receipt_number} berhasil di-void dan stok produk telah dipulihkan.`,
    });
    void fetchTransactions(page);
  }

  const displayedCompletedTotal = transactions.reduce(
    (sum, trx) => (trx.status === 'voided' ? sum : sum + Number(trx.total_amount || 0)),
    0
  );

  return (
    <div className="space-y-5 animate-posh-in">
      {/* Header (Non-Print) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Riwayat Transaksi</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Pantau struk penjualan, cetak ulang ringkasan, dan kelola pembatalan (void) dengan
            audit trail.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-600" />
            Cetak Laporan A4
          </button>
          <button
            type="button"
            onClick={() => void fetchTransactions(page)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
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

      {/* Filters Panel (Non-Print) */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3 print:hidden">
        {/* Date Presets */}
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

        {/* Inputs Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-4 relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari No. Struk (mis. INV-...)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Hapus pencarian struk"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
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

          <div className="lg:col-span-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'completed' | 'voided')}
              aria-label="Filter status"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="all">Semua Status</option>
              <option value="completed">Selesai</option>
              <option value="voided">Void</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentMethod)}
              aria-label="Filter metode bayar"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="all">Semua Metode</option>
              <option value="cash">Tunai</option>
              <option value="qris">QRIS</option>
              <option value="transfer">Transfer</option>
            </select>
          </div>
        </div>
      </div>

      {/* PRINTABLE REPORT AREA */}
      <div id="printable-transactions-report" className="space-y-5 print:space-y-4">
        <PrintDocumentHeader title="Laporan Riwayat Transaksi Penjualan" store={store}>
          <p>
            Periode:{' '}
            <strong>
              {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
              {formatDateID(`${toDate}T00:00:00+07:00`)}
            </strong>
            {statusFilter !== 'all'
              ? ` · Status: ${statusFilter === 'completed' ? 'Selesai' : 'Void'}`
              : ''}
            {paymentFilter !== 'all' ? ` · Metode: ${PAYMENT_LABEL[paymentFilter]}` : ''}
            {debouncedSearch ? ` · Cari: "${debouncedSearch}"` : ''}
          </p>
        </PrintDocumentHeader>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4 print:gap-2.5">
          <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Total Penjualan Bersih (Tanpa Void)
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-600 print:hidden" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums print:text-lg">
              {formatRupiah(summary.netSales)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Sesuai filter aktif</p>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Transaksi Berhasil
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600 print:hidden" />
            </div>
            <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums print:text-lg print:text-slate-900">
              {formatNumber(summary.completedCount)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Struk berstatus selesai</p>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs break-inside-avoid print:border-slate-300 print:shadow-none print:p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 print:text-slate-700">
                Transaksi Void
              </span>
              <Ban className="h-4 w-4 text-red-500 print:hidden" />
            </div>
            <p className="mt-2 text-2xl font-bold text-red-600 tabular-nums print:text-lg print:text-slate-900">
              {formatNumber(summary.voidedCount)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Dibatalkan &amp; stok dipulihkan</p>
          </div>
        </div>

        {/* Loading / Empty / List */}
        {loading && transactions.length === 0 ? (
          <div
            className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden divide-y divide-slate-100 animate-pulse print:hidden"
            role="status"
            aria-label="Memuat riwayat transaksi..."
          >
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-36 rounded bg-slate-200/80" />
                  <div className="h-3 w-28 rounded bg-slate-100" />
                </div>
                <div className="hidden sm:block h-6 w-16 rounded-lg bg-slate-100" />
                <div className="h-5 w-24 rounded bg-slate-200/80" />
              </div>
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
            <ReceiptText className="mx-auto h-10 w-10 text-slate-400 print:hidden" />
            <h2 className="mt-3 text-base font-bold text-slate-900">Belum Ada Transaksi</h2>
            <p className="mt-1 text-sm text-slate-600">
              Tidak ditemukan transaksi pada rentang tanggal atau filter yang dipilih.
            </p>
          </div>
        ) : (
          <div className={`space-y-3 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}>
            {/* Desktop Table (Also shown on Print) */}
            <div className="hidden md:block print:block overflow-x-auto print:overflow-visible rounded-2xl bg-white border border-slate-200 shadow-xs print:border-slate-300 print:shadow-none print:rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                    <th className="px-4 py-3">No. Struk</th>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Metode Bayar</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right print:hidden">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm print:divide-slate-200">
                  {transactions.map((trx) => {
                    const isVoid = trx.status === 'voided';
                    return (
                      <tr key={trx.id} className="hover:bg-slate-50/70 break-inside-avoid">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                          {trx.receipt_number}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 print:text-slate-800 whitespace-nowrap">
                          {formatDateTimeWIB(trx.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 print:bg-transparent print:p-0 print:text-slate-900">
                            {PAYMENT_LABEL[trx.payment_method]}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          <span className={isVoid ? 'line-through text-slate-400' : ''}>
                            {formatRupiah(trx.total_amount)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {isVoid ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700 print:border-slate-400 print:bg-transparent print:text-slate-700">
                              <Ban className="h-3 w-3 print:hidden" />
                              Void
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 print:border-slate-300 print:bg-transparent print:text-slate-900">
                              <CheckCircle2 className="h-3 w-3 print:hidden" />
                              Selesai
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 print:hidden">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailTransaction(trx)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Detail
                            </button>
                            {canVoid && !isVoid && (
                              <button
                                type="button"
                                onClick={() => setVoidingTransaction(trx)}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                Void
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="hidden print:table-row-group">
                  <tr className="border-t-2 border-slate-300 bg-slate-100 text-xs font-bold text-slate-900">
                    <td colSpan={3} className="px-4 py-2.5 text-right uppercase">
                      Total Penjualan Bersih Halaman Ini ({transactions.length} struk)
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                      {formatRupiah(displayedCompletedTotal)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile Card List (Non-Print) */}
            <div className="md:hidden print:hidden space-y-3">
              {transactions.map((trx) => {
                const isVoid = trx.status === 'voided';
                return (
                  <div
                    key={trx.id}
                    className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-bold text-slate-900">
                          {trx.receipt_number}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {formatDateTimeWIB(trx.created_at)}
                        </p>
                      </div>
                      {isVoid ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                          Void
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Selesai
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span className="font-medium text-slate-600">
                        {PAYMENT_LABEL[trx.payment_method]}
                      </span>
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          isVoid ? 'line-through text-slate-400' : 'text-slate-900'
                        }`}
                      >
                        {formatRupiah(trx.total_amount)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDetailTransaction(trx)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Lihat Detail
                      </button>
                      {canVoid && !isVoid && (
                        <button
                          type="button"
                          onClick={() => setVoidingTransaction(trx)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Void
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Bar (Non-Print) */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-2xl bg-white border border-slate-200 px-4 py-3 text-xs text-slate-600 print:hidden">
              <span>
                Menampilkan halaman <strong className="text-slate-900">{pagination.page}</strong>{' '}
                dari <strong className="text-slate-900">{pagination.totalPages}</strong> (
                {formatNumber(pagination.totalCount)} transaksi)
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

      {/* Detail Struk Modal */}
      {detailTransaction && (
        <TransactionDetailModal
          store={store}
          transaction={detailTransaction}
          canVoid={canVoid}
          onClose={() => setDetailTransaction(null)}
          onRequestVoid={(trx) => {
            setDetailTransaction(null);
            setVoidingTransaction(trx);
          }}
        />
      )}

      {/* Void Confirmation Modal */}
      {voidingTransaction && (
        <VoidTransactionModal
          storeId={store.id}
          transaction={voidingTransaction}
          onClose={() => setVoidingTransaction(null)}
          onVoided={handleVoidSuccess}
        />
      )}
    </div>
  );
}
