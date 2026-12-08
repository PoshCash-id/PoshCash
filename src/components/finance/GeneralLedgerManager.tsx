'use client';

import { useState } from 'react';
import { BookOpen, Printer, RefreshCw, AlertCircle, Loader2 } from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import type { FinanceAccount, GeneralLedgerReport, Store } from '@/types/database';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { FinanceSubNav } from './FinanceSubNav';

interface GeneralLedgerManagerProps {
  store: Store;
  initialAccounts: FinanceAccount[];
  initialFromDate: string;
  initialToDate: string;
  initialAccountId: string;
  initialReport: GeneralLedgerReport | null;
  initialError?: string | null;
}

export function GeneralLedgerManager({
  store,
  initialAccounts,
  initialFromDate,
  initialToDate,
  initialAccountId,
  initialReport,
  initialError,
}: GeneralLedgerManagerProps) {
  const [accountId, setAccountId] = useState(initialAccountId);
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [report, setReport] = useState<GeneralLedgerReport | null>(initialReport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  async function fetchLedger(nextAccId = accountId, nextFrom = fromDate, nextTo = toDate) {
    if (!nextAccId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        store_id: store.id,
        account_id: nextAccId,
        from: nextFrom,
        to: nextTo,
      });
      const res = await fetch(`/api/finance/ledger?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => ({}))) as {
        report?: GeneralLedgerReport;
        error?: string;
      };
      if (!res.ok || !json.report) {
        setError(json.error || 'Gagal memuat Buku Besar.');
        return;
      }
      setReport(json.report);
    } catch {
      setError('Terjadi gangguan jaringan saat memuat Buku Besar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      {/* Header Non-Print */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Buku Besar (General Ledger)</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Pantau mutasi debit, kredit, dan saldo berjalan per akun dari POS, pengeluaran,
            pembelian supplier, dan jurnal manual.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!report}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Printer className="h-4 w-4 text-emerald-600" />
          Cetak / PDF
        </button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Pilih Akun</label>
            <select
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                void fetchLedger(e.target.value, fromDate, toDate);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {initialAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.code} — {acc.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="sm:col-span-1">
            <button
              type="button"
              disabled={loading || !accountId}
              onClick={() => fetchLedger()}
              className="w-full inline-flex items-center justify-center rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              title="Tampilkan Buku Besar"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 print:hidden">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Printable Ledger */}
      {report && (
        <div
          id="printable-ledger-report"
          className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}
        >
          <PrintDocumentHeader title="Buku Besar (General Ledger)" store={store}>
            <p>
              Akun:{' '}
              <strong>
                {report.account.code} — {report.account.name}
              </strong>{' '}
              (Saldo Normal: {report.account.normal_balance === 'debit' ? 'Debit' : 'Kredit'})
            </p>
            <p>
              Periode:{' '}
              <strong>
                {formatDateID(`${report.from_date}T00:00:00+07:00`)} s/d{' '}
                {formatDateID(`${report.to_date}T00:00:00+07:00`)}
              </strong>
            </p>
          </PrintDocumentHeader>

          {/* 4 KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print:grid-cols-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Saldo Awal</p>
              <p className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatRupiah(report.opening_balance)}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Total Debit</p>
              <p className="mt-1.5 text-lg font-bold text-emerald-700 tabular-nums">
                {formatRupiah(report.total_debit)}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Total Kredit</p>
              <p className="mt-1.5 text-lg font-bold text-red-600 tabular-nums">
                {formatRupiah(report.total_credit)}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-emerald-200 p-4 shadow-xs">
              <p className="text-xs font-medium text-emerald-700">Saldo Akhir</p>
              <p className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
                {formatRupiah(report.closing_balance)}
              </p>
            </div>
          </div>

          {/* Ledger Table */}
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
            <div className="border-b border-slate-100 px-5 py-3.5 flex items-center gap-2 print:border-slate-300">
              <BookOpen className="h-4 w-4 text-emerald-600 print:hidden" />
              <h2 className="text-sm font-bold text-slate-900">
                {report.account.code} — {report.account.name} ({report.entries.length} mutasi)
              </h2>
            </div>
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Tanggal</th>
                    <th className="px-4 py-2.5 font-semibold">No. Ref</th>
                    <th className="px-4 py-2.5 font-semibold">Sumber</th>
                    <th className="px-4 py-2.5 font-semibold">Keterangan</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Debit</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Kredit</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  <tr className="bg-slate-50/70 font-semibold text-slate-700">
                    <td colSpan={6} className="px-4 py-2">
                      Saldo Awal sebelum {formatDateID(`${report.from_date}T00:00:00+07:00`)}
                    </td>
                    <td className="px-4 py-2 text-right">{formatRupiah(report.opening_balance)}</td>
                  </tr>
                  {report.entries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Belum ada mutasi pada akun ini di periode yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    report.entries.map((entry, idx) => (
                      <tr key={`${entry.ref_no}-${idx}`} className="hover:bg-slate-50/60">
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                          {formatDateID(`${entry.entry_date}T00:00:00+07:00`)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {entry.ref_no}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {entry.source}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-900">{entry.description}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap text-slate-900">
                          {Number(entry.debit) > 0 ? formatRupiah(entry.debit) : '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap text-slate-900">
                          {Number(entry.credit) > 0 ? formatRupiah(entry.credit) : '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold whitespace-nowrap text-slate-900">
                          {formatRupiah(entry.running_balance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <PrintDocumentFooter store={store} />
        </div>
      )}
    </div>
  );
}
