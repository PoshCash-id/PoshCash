'use client';

import { useMemo, useState } from 'react';
import {
  Scale,
  Printer,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Download,
  Calendar,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import { downloadStandardExcel } from '@/lib/excel-client';
import type { BalanceSheetLine, BalanceSheetReport, Store } from '@/types/database';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { FinanceSubNav } from './FinanceSubNav';

interface BalanceSheetManagerProps {
  store: Store;
  initialFromDate: string;
  initialAsOfDate: string;
  initialOpeningDate: string;
  initialReport: BalanceSheetReport | null;
  initialOpeningReport: BalanceSheetReport | null;
  initialError?: string | null;
}

interface ComparativeLine {
  code: string;
  name: string;
  opening: number;
  mutation: number;
  closing: number;
}

type ViewMode = 'comparative' | 'compact';

function mergeComparativeLines(
  openingLines: BalanceSheetLine[],
  closingLines: BalanceSheetLine[]
): ComparativeLine[] {
  const map = new Map<string, ComparativeLine>();
  for (const row of openingLines) {
    map.set(row.code, {
      code: row.code,
      name: row.name,
      opening: Number(row.amount || 0),
      mutation: -Number(row.amount || 0),
      closing: 0,
    });
  }
  for (const row of closingLines) {
    const existing = map.get(row.code);
    const closingAmt = Number(row.amount || 0);
    if (existing) {
      existing.name = row.name;
      existing.closing = closingAmt;
      existing.mutation = closingAmt - existing.opening;
    } else {
      map.set(row.code, {
        code: row.code,
        name: row.name,
        opening: 0,
        mutation: closingAmt,
        closing: closingAmt,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
}

export function BalanceSheetManager({
  store,
  initialFromDate,
  initialAsOfDate,
  initialOpeningDate,
  initialReport,
  initialOpeningReport,
  initialError,
}: BalanceSheetManagerProps) {
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [asOfDate, setAsOfDate] = useState(initialAsOfDate);
  const [openingDate, setOpeningDate] = useState(initialOpeningDate);
  const [viewMode, setViewMode] = useState<ViewMode>('comparative');
  const [report, setReport] = useState<BalanceSheetReport | null>(initialReport);
  const [openingReport, setOpeningReport] = useState<BalanceSheetReport | null>(
    initialOpeningReport
  );
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  async function fetchBalanceSheet(targetFrom = fromDate, targetAsOf = asOfDate) {
    if (targetFrom > targetAsOf) {
      setError('Tanggal awal tidak boleh melebihi tanggal akhir.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        store_id: store.id,
        from: targetFrom,
        as_of: targetAsOf,
      });
      const res = await fetch(`/api/finance/balance-sheet?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => ({}))) as {
        report?: BalanceSheetReport;
        openingReport?: BalanceSheetReport | null;
        fromDate?: string;
        openingDate?: string;
        error?: string;
      };
      if (!res.ok || !json.report) {
        setError(json.error || 'Gagal memuat Neraca.');
        return;
      }
      setReport(json.report);
      setOpeningReport(json.openingReport ?? null);
      if (json.openingDate) setOpeningDate(json.openingDate);
    } catch {
      setError('Terjadi gangguan jaringan saat memuat Neraca.');
    } finally {
      setLoading(false);
    }
  }

  function applyQuickPeriod(preset: 'month' | 'quarter' | 'ytd') {
    const year = asOfDate.slice(0, 4);
    const month = Number.parseInt(asOfDate.slice(5, 7), 10) || 1;
    let nextFrom = `${asOfDate.slice(0, 8)}01`;
    if (preset === 'quarter') {
      const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
      nextFrom = `${year}-${String(qStartMonth).padStart(2, '0')}-01`;
    } else if (preset === 'ytd') {
      nextFrom = `${year}-01-01`;
    }
    setFromDate(nextFrom);
    void fetchBalanceSheet(nextFrom, asOfDate);
  }

  const assetLines = useMemo(
    () => mergeComparativeLines(openingReport?.assets ?? [], report?.assets ?? []),
    [openingReport, report]
  );
  const liabilityLines = useMemo(
    () => mergeComparativeLines(openingReport?.liabilities ?? [], report?.liabilities ?? []),
    [openingReport, report]
  );
  const equityLines = useMemo(
    () => mergeComparativeLines(openingReport?.equity ?? [], report?.equity ?? []),
    [openingReport, report]
  );

  async function handleExportExcel() {
    if (!report) return;
    setExporting(true);
    try {
      const rows: Record<string, string | number>[] = [
        {
          bagian: 'ASET (AKTIVA)',
          kode: '',
          akun: 'Rincian Aset Usaha',
          opening: '',
          mutasi: '',
          closing: '',
        },
        ...assetLines.map((row) => ({
          bagian: 'Aset',
          kode: row.code,
          akun: row.name,
          opening: row.opening,
          mutasi: row.mutation,
          closing: row.closing,
        })),
        {
          bagian: 'TOTAL ASET',
          kode: '',
          akun: 'Total Aset (Aktiva)',
          opening: openingReport?.total_assets ?? 0,
          mutasi: (report.total_assets ?? 0) - (openingReport?.total_assets ?? 0),
          closing: report.total_assets ?? 0,
        },
        {
          bagian: 'LIABILITAS (KEWAJIBAN)',
          kode: '',
          akun: 'Rincian Kewajiban',
          opening: '',
          mutasi: '',
          closing: '',
        },
        ...liabilityLines.map((row) => ({
          bagian: 'Liabilitas',
          kode: row.code,
          akun: row.name,
          opening: row.opening,
          mutasi: row.mutation,
          closing: row.closing,
        })),
        {
          bagian: 'SUBTOTAL LIABILITAS',
          kode: '',
          akun: 'Subtotal Kewajiban',
          opening: openingReport?.total_liabilities ?? 0,
          mutasi: (report.total_liabilities ?? 0) - (openingReport?.total_liabilities ?? 0),
          closing: report.total_liabilities ?? 0,
        },
        {
          bagian: 'EKUITAS (MODAL)',
          kode: '',
          akun: 'Rincian Ekuitas',
          opening: '',
          mutasi: '',
          closing: '',
        },
        ...equityLines.map((row) => ({
          bagian: 'Ekuitas',
          kode: row.code,
          akun: row.name,
          opening: row.opening,
          mutasi: row.mutation,
          closing: row.closing,
        })),
        {
          bagian: 'SUBTOTAL EKUITAS',
          kode: '',
          akun: 'Subtotal Ekuitas',
          opening: openingReport?.total_equity ?? 0,
          mutasi: (report.total_equity ?? 0) - (openingReport?.total_equity ?? 0),
          closing: report.total_equity ?? 0,
        },
      ];

      await downloadStandardExcel({
        storeId: store.id,
        storeName: store.name,
        filename: `neraca-${fromDate}_sd_${asOfDate}.xlsx`,
        sheets: [
          {
            name: 'Neraca',
            title: `${store.name} — Laporan Posisi Keuangan (Neraca)`,
            subtitle: 'Opening Balance, Mutasi Periode, dan Closing Balance',
            meta: [
              { label: 'Periode Mutasi', value: `${fromDate} s/d ${asOfDate}` },
              { label: 'Saldo Awal (Opening)', value: `Per ${openingDate}` },
              { label: 'Saldo Akhir (Closing)', value: `Per ${report.as_of_date}` },
              {
                label: 'Status Keseimbangan',
                value: report.is_balanced
                  ? 'SEIMBANG (Aset = Liabilitas + Ekuitas)'
                  : `SELISIH ${formatRupiah(report.difference)}`,
              },
              {
                label: 'Catatan Persediaan (1201)',
                value:
                  'Opening & Closing akun 1201 menggunakan snapshot persediaan aktual saat ini (stok aktif x HPP/harga beli).',
              },
            ],
            columns: [
              { header: 'Kelompok', key: 'bagian', width: 22 },
              { header: 'Kode Akun', key: 'kode', width: 12, align: 'center' },
              { header: 'Nama Akun', key: 'akun', width: 38 },
              {
                header: 'Opening Balance (Rp)',
                key: 'opening',
                width: 22,
                align: 'right',
                numFmt: '#,##0;(#,##0);"-"',
              },
              {
                header: 'Mutasi Periode (Rp)',
                key: 'mutasi',
                width: 22,
                align: 'right',
                numFmt: '#,##0;(#,##0);"-"',
              },
              {
                header: 'Closing Balance (Rp)',
                key: 'closing',
                width: 22,
                align: 'right',
                numFmt: '#,##0;(#,##0);"-"',
              },
            ],
            rows,
            summaryRows: [
              {
                accent: 'total',
                values: {
                  bagian: 'TOTAL PASIVA',
                  kode: '',
                  akun: 'Total Liabilitas + Ekuitas',
                  opening: openingReport?.total_liabilities_and_equity ?? 0,
                  mutasi:
                    (report.total_liabilities_and_equity ?? 0) -
                    (openingReport?.total_liabilities_and_equity ?? 0),
                  closing: report.total_liabilities_and_equity ?? 0,
                },
              },
            ],
          },
        ],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor Neraca ke Excel.');
    } finally {
      setExporting(false);
    }
  }

  function formatMutation(value: number) {
    if (value === 0) return 'Rp0';
    return value > 0 ? `+${formatRupiah(value)}` : `-${formatRupiah(Math.abs(value))}`;
  }

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Neraca (Balance Sheet)</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Posisi Aset vs Liabilitas &amp; Ekuitas lengkap dengan{' '}
            <strong className="text-slate-800">Opening Balance, Mutasi, dan Closing Balance</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchBalanceSheet()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Muat Neraca
          </button>
          <button
            type="button"
            disabled={!report || exporting}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-600" />
            Cetak A4 / PDF
          </button>
        </div>
      </div>

      {/* Period & View Mode Filter Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 print:hidden">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 mr-1">
              <Calendar className="h-3.5 w-3.5" />
              Periode Mutasi:
            </span>
            <button
              type="button"
              onClick={() => applyQuickPeriod('month')}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              Bulan Ini
            </button>
            <button
              type="button"
              onClick={() => applyQuickPeriod('quarter')}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              Kuartal Ini
            </button>
            <button
              type="button"
              onClick={() => applyQuickPeriod('ytd')}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              Tahun Berjalan (YTD)
            </button>
          </div>

          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setViewMode('comparative')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'comparative'
                  ? 'bg-white text-emerald-700 shadow-2xs border border-emerald-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Opening / Mutasi / Closing
            </button>
            <button
              type="button"
              onClick={() => setViewMode('compact')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'compact'
                  ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ringkas 2 Kolom
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Dari Tanggal (Awal Periode)
            </label>
            <input
              type="date"
              value={fromDate}
              max={asOfDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                void fetchBalanceSheet(e.target.value, asOfDate);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Sampai Tanggal (Closing Balance)
            </label>
            <input
              type="date"
              value={asOfDate}
              min={fromDate}
              onChange={(e) => {
                setAsOfDate(e.target.value);
                void fetchBalanceSheet(fromDate, e.target.value);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3 text-xs text-slate-600 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
            <span>
              Opening Balance per:{' '}
              <strong className="text-slate-800">
                {formatDateID(`${openingDate}T00:00:00+07:00`)}
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Closing Balance per:{' '}
              <strong className="text-emerald-700">
                {formatDateID(`${asOfDate}T00:00:00+07:00`)}
              </strong>
            </span>
          </div>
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
              Periode Mutasi:{' '}
              <strong>
                {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                {formatDateID(`${report.as_of_date}T00:00:00+07:00`)}
              </strong>{' '}
              (Opening per {formatDateID(`${openingDate}T00:00:00+07:00`)})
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
                  <span>Neraca Seimbang (Balanced) — Aset = Liabilitas + Ekuitas</span>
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
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold tabular-nums">
              {openingReport && (
                <span className="text-slate-600">
                  Opening: {openingReport.is_balanced ? 'Balanced' : `Selisih ${formatRupiah(openingReport.difference)}`}
                </span>
              )}
              <span>Closing per {formatDateID(`${report.as_of_date}T00:00:00+07:00`)}</span>
            </div>
          </div>

          {viewMode === 'comparative' ? (
            /* =============================================================== */
            /* TAMPILAN KOMPARATIF: OPENING / MUTASI / CLOSING (POSHCASH)      */
            /* =============================================================== */
            <div className="space-y-5">
              {/* TABEL ASET */}
              <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden print:border-slate-300 print:shadow-none print:rounded-lg">
                <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 flex items-center justify-between gap-2 print:bg-slate-100">
                  <div className="flex items-center gap-2">
                    <Scale className="h-4 w-4 text-emerald-600 print:hidden" />
                    <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                      Aset (Aktiva)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500">Opening · Mutasi · Closing</span>
                </div>
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="px-5 py-2.5 w-24">Kode</th>
                        <th className="px-4 py-2.5">Nama Akun</th>
                        <th className="px-4 py-2.5 text-right w-40">Opening Balance</th>
                        <th className="px-4 py-2.5 text-right w-40">Mutasi Periode</th>
                        <th className="px-5 py-2.5 text-right w-44">Closing Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assetLines.map((row) => (
                        <tr key={row.code} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-mono text-xs text-slate-400">{row.code}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{row.name}</td>
                          <td className="px-4 py-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.opening)}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-medium tabular-nums whitespace-nowrap ${
                              row.mutation > 0
                                ? 'text-emerald-700'
                                : row.mutation < 0
                                  ? 'text-red-600'
                                  : 'text-slate-400'
                            } print:text-slate-900`}
                          >
                            {formatMutation(row.mutation)}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.closing)}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-slate-200 bg-emerald-50/50 font-bold print:bg-slate-100">
                        <td className="px-5 py-3.5" />
                        <td className="px-4 py-3.5 text-slate-900">TOTAL ASET (AKTIVA)</td>
                        <td className="px-4 py-3.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                          {formatRupiah(openingReport?.total_assets ?? 0)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                          {formatMutation(
                            (report.total_assets ?? 0) - (openingReport?.total_assets ?? 0)
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right text-base font-extrabold text-emerald-700 print:text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRupiah(report.total_assets)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* TABEL LIABILITAS & EKUITAS */}
              <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden print:border-slate-300 print:shadow-none print:rounded-lg">
                <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 flex items-center justify-between gap-2 print:bg-slate-100">
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Liabilitas (Kewajiban) &amp; Ekuitas (Modal)
                  </h2>
                  <span className="text-xs text-slate-500">Opening · Mutasi · Closing</span>
                </div>
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="px-5 py-2.5 w-24">Kode</th>
                        <th className="px-4 py-2.5">Nama Akun</th>
                        <th className="px-4 py-2.5 text-right w-40">Opening Balance</th>
                        <th className="px-4 py-2.5 text-right w-40">Mutasi Periode</th>
                        <th className="px-5 py-2.5 text-right w-44">Closing Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr className="bg-slate-50/80">
                        <td
                          colSpan={5}
                          className="px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-700"
                        >
                          Liabilitas (Kewajiban)
                        </td>
                      </tr>
                      {liabilityLines.map((row) => (
                        <tr key={row.code} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-mono text-xs text-slate-400">{row.code}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{row.name}</td>
                          <td className="px-4 py-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.opening)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-slate-700 tabular-nums whitespace-nowrap">
                            {formatMutation(row.mutation)}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.closing)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 font-bold text-xs text-slate-700">
                        <td className="px-5 py-2.5" />
                        <td className="px-4 py-2.5">Subtotal Liabilitas</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(openingReport?.total_liabilities ?? 0)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatMutation(
                            (report.total_liabilities ?? 0) -
                              (openingReport?.total_liabilities ?? 0)
                          )}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(report.total_liabilities)}
                        </td>
                      </tr>

                      <tr className="bg-slate-50/80">
                        <td
                          colSpan={5}
                          className="px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-700"
                        >
                          Ekuitas (Modal)
                        </td>
                      </tr>
                      {equityLines.map((row) => (
                        <tr key={row.code} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-mono text-xs text-slate-400">{row.code}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{row.name}</td>
                          <td className="px-4 py-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.opening)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-slate-700 tabular-nums whitespace-nowrap">
                            {formatMutation(row.mutation)}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.closing)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 font-bold text-xs text-slate-700">
                        <td className="px-5 py-2.5" />
                        <td className="px-4 py-2.5">Subtotal Ekuitas</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(openingReport?.total_equity ?? 0)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatMutation(
                            (report.total_equity ?? 0) - (openingReport?.total_equity ?? 0)
                          )}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(report.total_equity)}
                        </td>
                      </tr>

                      <tr className="border-t-2 border-slate-200 bg-emerald-50/50 font-bold print:bg-slate-100">
                        <td className="px-5 py-3.5" />
                        <td className="px-4 py-3.5 text-slate-900">TOTAL LIABILITAS &amp; EKUITAS</td>
                        <td className="px-4 py-3.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                          {formatRupiah(openingReport?.total_liabilities_and_equity ?? 0)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                          {formatMutation(
                            (report.total_liabilities_and_equity ?? 0) -
                              (openingReport?.total_liabilities_and_equity ?? 0)
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right text-base font-extrabold text-emerald-700 print:text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRupiah(report.total_liabilities_and_equity)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* =============================================================== */
            /* TAMPILAN RINGKAS 2 KOLOM: ASET vs LIABILITAS + EKUITAS          */
            /* =============================================================== */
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
                      Liabilitas (Kewajiban)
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
                      <span>Subtotal Liabilitas</span>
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
                    Total Liabilitas &amp; Ekuitas
                  </span>
                  <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                    {formatRupiah(report.total_liabilities_and_equity)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Catatan Kaki Akuntansi Persediaan (Tampil di Layar & Cetakan A4) */}
          <div className="rounded-xl border border-slate-200/90 bg-slate-50/75 px-4 py-3 text-[11px] leading-relaxed text-slate-600 print:border-slate-300 print:bg-white print:text-slate-700">
            <strong className="text-slate-800">* Catatan Akun Persediaan (1201):</strong> Nilai
            Persediaan Barang &amp; Bahan Baku (kode <span className="font-mono">1201</span>) pada
            kolom <em>Opening Balance</em> maupun <em>Closing Balance</em> dihitung menggunakan
            snapshot stok aktual saat ini (stok aktif &times; HPP/harga beli), sehingga kolom{' '}
            <em>Mutasi Periode</em> untuk akun <span className="font-mono">1201</span> tampil Rp0
            dan <em>Opening Balance</em> historis dapat menunjukkan selisih saat dibandingkan
            terhadap tanggal lampau.
          </div>

          <PrintDocumentFooter store={store} />
        </div>
      )}
    </div>
  );
}
