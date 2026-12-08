'use client';

import { useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Wallet,
  Printer,
  RefreshCw,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import type { CashFlowReport, Store } from '@/types/database';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { FinanceSubNav } from './FinanceSubNav';

interface CashFlowManagerProps {
  store: Store;
  initialFromDate: string;
  initialToDate: string;
  initialReport: CashFlowReport | null;
  initialError?: string | null;
}

export function CashFlowManager({
  store,
  initialFromDate,
  initialToDate,
  initialReport,
  initialError,
}: CashFlowManagerProps) {
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [report, setReport] = useState<CashFlowReport | null>(initialReport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  async function fetchCashFlow(nextFrom = fromDate, nextTo = toDate) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        store_id: store.id,
        from: nextFrom,
        to: nextTo,
      });
      const res = await fetch(`/api/finance/cash-flow?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => ({}))) as {
        report?: CashFlowReport;
        error?: string;
      };
      if (!res.ok || !json.report) {
        setError(json.error || 'Gagal memuat laporan Arus Kas.');
        return;
      }
      setReport(json.report);
    } catch {
      setError('Terjadi gangguan jaringan saat memuat Arus Kas.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laporan Arus Kas (Cash Flow)</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Ringkasan aliran kas masuk (penjualan &amp; jurnal) dan kas keluar (pengeluaran &amp;
            pembayaran supplier) per periode.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <span className="text-xs text-slate-500">s/d</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchCashFlow()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Muat
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-4 w-4 text-emerald-600" />
            Cetak / PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 print:hidden">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {report && (
        <div
          id="printable-cash-flow"
          className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}
        >
          <PrintDocumentHeader title="Laporan Arus Kas (Cash Flow)" store={store}>
            <p>
              Periode:{' '}
              <strong>
                {formatDateID(`${report.from_date}T00:00:00+07:00`)} s/d{' '}
                {formatDateID(`${report.to_date}T00:00:00+07:00`)}
              </strong>
            </p>
          </PrintDocumentHeader>

          {/* 3 KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 print:grid-cols-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Total Kas Masuk</span>
                <ArrowDownCircle className="h-4 w-4 text-emerald-600 print:hidden" />
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                {formatRupiah(report.total_cash_in)}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Total Kas Keluar</span>
                <ArrowUpCircle className="h-4 w-4 text-red-600 print:hidden" />
              </div>
              <p className="mt-2 text-2xl font-bold text-red-600 tabular-nums">
                {formatRupiah(report.total_cash_out)}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-emerald-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-emerald-700">Arus Kas Bersih</span>
                <Wallet className="h-4 w-4 text-emerald-600 print:hidden" />
              </div>
              <p
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  Number(report.net_cash_flow) >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {Number(report.net_cash_flow) > 0 ? '+' : ''}
                {formatRupiah(report.net_cash_flow)}
              </p>
            </div>
          </div>

          {/* Rincian Kas Masuk & Kas Keluar */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 print:grid-cols-2">
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between break-inside-avoid print:rounded-lg print:border-slate-300 print:shadow-none">
              <div>
                <div className="border-b border-slate-100 bg-emerald-50/50 px-5 py-3.5">
                  <h2 className="text-sm font-bold text-emerald-900 uppercase tracking-wide">
                    Arus Kas Masuk (Inflow)
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  {report.inflows.map((item) => (
                    <div key={item.label} className="flex items-center justify-between px-5 py-3">
                      <span className="text-slate-700">{item.label}</span>
                      <span className="font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        +{formatRupiah(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border-t-2 border-slate-200 bg-slate-50 px-5 py-3.5 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">Subtotal Kas Masuk</span>
                <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                  {formatRupiah(report.total_cash_in)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between break-inside-avoid print:rounded-lg print:border-slate-300 print:shadow-none">
              <div>
                <div className="border-b border-slate-100 bg-red-50/50 px-5 py-3.5">
                  <h2 className="text-sm font-bold text-red-900 uppercase tracking-wide">
                    Arus Kas Keluar (Outflow)
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  {report.outflows.map((item) => (
                    <div key={item.label} className="flex items-center justify-between px-5 py-3">
                      <span className="text-slate-700">{item.label}</span>
                      <span className="font-semibold text-red-600 tabular-nums whitespace-nowrap">
                        -{formatRupiah(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border-t-2 border-slate-200 bg-slate-50 px-5 py-3.5 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">Subtotal Kas Keluar</span>
                <span className="text-base font-extrabold text-red-600 tabular-nums">
                  {formatRupiah(report.total_cash_out)}
                </span>
              </div>
            </div>
          </div>

          <PrintDocumentFooter store={store} />
        </div>
      )}
    </div>
  );
}
