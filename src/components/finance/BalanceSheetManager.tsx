'use client';

import { useState } from 'react';
import {
  Scale,
  Printer,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import type { BalanceSheetReport, Store } from '@/types/database';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { FinanceSubNav } from './FinanceSubNav';

interface BalanceSheetManagerProps {
  store: Store;
  initialAsOfDate: string;
  initialReport: BalanceSheetReport | null;
  initialError?: string | null;
}

export function BalanceSheetManager({
  store,
  initialAsOfDate,
  initialReport,
  initialError,
}: BalanceSheetManagerProps) {
  const [asOfDate, setAsOfDate] = useState(initialAsOfDate);
  const [report, setReport] = useState<BalanceSheetReport | null>(initialReport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  async function fetchBalanceSheet(targetDate = asOfDate) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ store_id: store.id, as_of: targetDate });
      const res = await fetch(`/api/finance/balance-sheet?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => ({}))) as {
        report?: BalanceSheetReport;
        error?: string;
      };
      if (!res.ok || !json.report) {
        setError(json.error || 'Gagal memuat Neraca.');
        return;
      }
      setReport(json.report);
    } catch {
      setError('Terjadi gangguan jaringan saat memuat Neraca.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Neraca (Balance Sheet)</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Posisi Aset, Kewajiban (termasuk Hutang Supplier &amp; Pajak), dan Ekuitas per tanggal
            tertentu.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={asOfDate}
            onChange={(e) => {
              setAsOfDate(e.target.value);
              void fetchBalanceSheet(e.target.value);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchBalanceSheet()}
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
          id="printable-balance-sheet"
          className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}
        >
          <PrintDocumentHeader title="Laporan Posisi Keuangan (Neraca)" store={store}>
            <p>
              Per Tanggal:{' '}
              <strong>{formatDateID(`${report.as_of_date}T00:00:00+07:00`)}</strong>
            </p>
          </PrintDocumentHeader>

          {/* Status Seimbang / Selisih */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm ${
              report.is_balanced
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {report.is_balanced ? (
                <>
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>Neraca Seimbang (Balanced) — Aset = Kewajiban + Ekuitas</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  <span>
                    Selisih Neraca: {formatRupiah(report.difference)} (Catat Modal Awal / Stok Awal
                    melalui Jurnal Manual agar seimbang)
                  </span>
                </>
              )}
            </div>
            <span className="text-xs font-bold tabular-nums">
              Per {formatDateID(`${report.as_of_date}T00:00:00+07:00`)}
            </span>
          </div>

          {/* 2 Kolom Neraca: Aset vs Kewajiban + Ekuitas */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 print:grid-cols-2">
            {/* ASET */}
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between">
              <div>
                <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 flex items-center gap-2">
                  <Scale className="h-4 w-4 text-emerald-600 print:hidden" />
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Aset (Aktiva)
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  {report.assets.map((row) => (
                    <div key={row.code} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <span className="font-mono text-xs text-slate-400 mr-2">{row.code}</span>
                        <span className="font-medium text-slate-800">{row.name}</span>
                      </div>
                      <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border-t-2 border-slate-200 bg-emerald-50/50 px-5 py-3.5 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">Total Aset</span>
                <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                  {formatRupiah(report.total_assets)}
                </span>
              </div>
            </div>

            {/* KEWAJIBAN & EKUITAS */}
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between">
              <div>
                <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5">
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Kewajiban (Liabilitas)
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  {report.liabilities.map((row) => (
                    <div key={row.code} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <span className="font-mono text-xs text-slate-400 mr-2">{row.code}</span>
                        <span className="font-medium text-slate-800">{row.name}</span>
                      </div>
                      <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.amount)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-5 py-2.5 bg-slate-50 font-bold text-xs text-slate-700">
                    <span>Subtotal Kewajiban</span>
                    <span className="tabular-nums">{formatRupiah(report.total_liabilities)}</span>
                  </div>
                </div>

                <div className="border-y border-slate-100 bg-slate-50/80 px-5 py-3.5">
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Ekuitas (Modal)
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  {report.equity.map((row) => (
                    <div key={row.code} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <span className="font-mono text-xs text-slate-400 mr-2">{row.code}</span>
                        <span className="font-medium text-slate-800">{row.name}</span>
                      </div>
                      <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(row.amount)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-5 py-2.5 bg-slate-50 font-bold text-xs text-slate-700">
                    <span>Subtotal Ekuitas</span>
                    <span className="tabular-nums">{formatRupiah(report.total_equity)}</span>
                  </div>
                </div>
              </div>

              <div className="border-t-2 border-slate-200 bg-emerald-50/50 px-5 py-3.5 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  Total Kewajiban &amp; Ekuitas
                </span>
                <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                  {formatRupiah(report.total_liabilities_and_equity)}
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
