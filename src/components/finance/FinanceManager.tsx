'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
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
  AlertTriangle,
  Loader2,
  PieChart,
  X,
  FileSpreadsheet,
  SlidersHorizontal,
} from 'lucide-react';
import { formatDateID, formatNumber, formatPercent, formatRupiah } from '@/lib/format';
import { downloadStandardExcel } from '@/lib/excel-client';
import type { Expense, FinanceSummary, Store, StoreRole } from '@/types/database';
import type { JournalPnlLineSummary } from '@/types/enterprise';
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
  initialJournalPnlLines?: JournalPnlLineSummary[];
  initialPagination: FinancePagination;
  initialSetupError?: string | null;
}

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'custom';
type PnlFormatMode = 'ringkas' | 'psak118_2027';

interface PnlLineItem {
  code: string;
  label: string;
  amount: number; // positif = penambah laba, negatif = pengurang laba
  source?: string;
}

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

function classifyPsak118Category(
  code: string,
  name: string,
  accountType: 'revenue' | 'expense'
): 'operating' | 'investing' | 'financing' | 'income_tax' {
  const text = `${code} ${name}`.toLowerCase();
  if (/(pph|pajak\s*penghasilan|income\s*tax|tax\s*expense)/i.test(text)) {
    return 'income_tax';
  }
  if (
    /(bunga\s*(pinjaman|kredit|utang|hutang|bank)|biaya\s*pendanaan|biaya\s*pinjaman|provisi|leasing|financing)/i.test(
      text
    )
  ) {
    return 'financing';
  }
  if (
    accountType === 'revenue' &&
    (code.startsWith('42') ||
      /(investasi|deposito|dividen|bunga\s*(bank|tabungan|deposito)|pelepasan\s*aset|selisih\s*kurs|pendapatan\s*lain)/i.test(
        text
      ))
  ) {
    return 'investing';
  }
  if (
    accountType === 'expense' &&
    /(investasi|rugi\s*pelepasan\s*aset|penurunan\s*nilai\s*investasi)/i.test(text)
  ) {
    return 'investing';
  }
  return 'operating';
}

export function FinanceManager({
  store,
  role,
  initialFromDate,
  initialToDate,
  initialSummary,
  initialExpenses,
  initialJournalPnlLines = [],
  initialPagination,
  initialSetupError,
}: FinanceManagerProps) {
  const canManage = role === 'owner' || role === 'admin';

  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [activePreset, setActivePreset] = useState<DatePreset>('month');
  const [pnlFormat, setPnlFormat] = useState<PnlFormatMode>('psak118_2027');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(initialPagination.page);

  const [summary, setSummary] = useState<FinanceSummary>(initialSummary);
  const [expenses, setExpenses] = useState<Expense[]>(initialExpenses);
  const [journalPnlLines, setJournalPnlLines] =
    useState<JournalPnlLineSummary[]>(initialJournalPnlLines);
  const [pagination, setPagination] = useState<FinancePagination>(initialPagination);

  // Penyesuaian opsional untuk pos PSAK 118 (Investasi / Pendanaan / Pajak Penghasilan)
  const [showPsakAdjustments, setShowPsakAdjustments] = useState(false);
  const [adjInvestingIncome, setAdjInvestingIncome] = useState<string>('');
  const [adjFinancingCost, setAdjFinancingCost] = useState<string>('');
  const [adjIncomeTax, setAdjIncomeTax] = useState<string>('');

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
          journalPnlLines?: JournalPnlLineSummary[];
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
        setJournalPnlLines(data.journalPnlLines ?? []);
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

  const netSales = Number(summary.net_sales || 0);
  const totalCogs = Number(summary.total_cogs || 0);
  const grossProfit = Number(summary.gross_profit || 0);
  const totalExpenses = Number(summary.total_expenses || 0);
  const baseNetProfit = Number(summary.net_profit || 0);
  const grossMargin = netSales > 0 ? grossProfit / netSales : 0;

  const journalSummary = useMemo(() => {
    const revenueLines = journalPnlLines.filter((jl) => jl.account_type === 'revenue');
    const expenseLines = journalPnlLines.filter((jl) => jl.account_type === 'expense');
    const revenueTotal = revenueLines.reduce((s, jl) => s + Number(jl.net_amount || 0), 0);
    const expenseTotal = expenseLines.reduce((s, jl) => s + Number(jl.net_amount || 0), 0);
    return {
      revenueLines,
      expenseLines,
      revenueTotal,
      expenseTotal,
      netImpact: revenueTotal - expenseTotal,
    };
  }, [journalPnlLines]);

  // Laba/Rugi Bersih Format Ringkas disamakan penuh dengan PSAK 118 (termasuk mutasi Jurnal Manual/Otomatis)
  const ringkasNetProfit = baseNetProfit + journalSummary.netImpact;
  const totalRevenueForMargin = netSales + journalSummary.revenueTotal;

  // Perhitungan terstruktur Format Terbaru 2027 (PSAK 118 / IFRS 18)
  const psakData = useMemo(() => {
    const operatingRevenueItems: PnlLineItem[] = [
      {
        code: '4101',
        label: 'Pendapatan Penjualan Bersih (POS Non-Void)',
        amount: netSales,
        source: 'POS',
      },
    ];
    const operatingExpenseItems: PnlLineItem[] = [];
    const investingItems: PnlLineItem[] = [];
    const financingItems: PnlLineItem[] = [];
    const incomeTaxItems: PnlLineItem[] = [];

    // 1. Klasifikasi rincian pengeluaran operasional
    for (const cat of summary.expenses_by_category ?? []) {
      const amt = Number(cat.total || 0);
      if (amt === 0) continue;
      const bucket = classifyPsak118Category('5201', cat.category, 'expense');
      const item: PnlLineItem = {
        code: bucket === 'financing' ? '5301' : bucket === 'income_tax' ? '5401' : '5201',
        label: `${cat.category} (${cat.count}x)`,
        amount: -amt,
        source: 'Pengeluaran',
      };
      if (bucket === 'financing') financingItems.push(item);
      else if (bucket === 'income_tax') incomeTaxItems.push(item);
      else if (bucket === 'investing') investingItems.push(item);
      else operatingExpenseItems.push(item);
    }

    // 2. Klasifikasi mutasi Jurnal Manual (posted)
    for (const jl of journalPnlLines) {
      const bucket = classifyPsak118Category(jl.account_code, jl.account_name, jl.account_type);
      const signed = jl.account_type === 'revenue' ? jl.net_amount : -jl.net_amount;
      const item: PnlLineItem = {
        code: jl.account_code,
        label: `${jl.account_name} (Jurnal Manual)`,
        amount: signed,
        source: 'Jurnal',
      };
      if (bucket === 'operating') {
        if (jl.account_type === 'revenue') operatingRevenueItems.push(item);
        else operatingExpenseItems.push(item);
      } else if (bucket === 'investing') {
        investingItems.push(item);
      } else if (bucket === 'financing') {
        financingItems.push(item);
      } else {
        incomeTaxItems.push(item);
      }
    }

    // 3. Penyesuaian simulasi opsional (jika diisi owner)
    const invAdj = Math.max(0, Number(adjInvestingIncome) || 0);
    const finAdj = Math.max(0, Number(adjFinancingCost) || 0);
    const taxAdj = Math.max(0, Number(adjIncomeTax) || 0);

    if (invAdj > 0) {
      investingItems.push({
        code: '4201',
        label: 'Pendapatan Investasi / Bunga Bank (Simulasi Sementara)',
        amount: invAdj,
        source: 'Simulasi',
      });
    }
    if (finAdj > 0) {
      financingItems.push({
        code: '5301',
        label: 'Beban Bunga Pinjaman / Pendanaan (Simulasi Sementara)',
        amount: -finAdj,
        source: 'Simulasi',
      });
    }
    if (taxAdj > 0) {
      incomeTaxItems.push({
        code: '5401',
        label: 'Estimasi Beban Pajak Penghasilan / PPh (Simulasi Sementara)',
        amount: -taxAdj,
        source: 'Simulasi',
      });
    }

    const totalOperatingRevenue = operatingRevenueItems.reduce((s, i) => s + i.amount, 0);
    const psakGrossProfit = totalOperatingRevenue - totalCogs;
    const totalOperatingExpenses = operatingExpenseItems.reduce((s, i) => s + i.amount, 0);
    const operatingProfit = psakGrossProfit + totalOperatingExpenses;

    const totalInvesting = investingItems.reduce((s, i) => s + i.amount, 0);
    const profitBeforeFinancingAndTax = operatingProfit + totalInvesting;

    const totalFinancing = financingItems.reduce((s, i) => s + i.amount, 0);
    const profitBeforeTax = profitBeforeFinancingAndTax + totalFinancing;

    const totalIncomeTax = incomeTaxItems.reduce((s, i) => s + i.amount, 0);
    const psakNetProfit = profitBeforeTax + totalIncomeTax;

    return {
      operatingRevenueItems,
      operatingExpenseItems,
      investingItems,
      financingItems,
      incomeTaxItems,
      totalOperatingRevenue,
      psakGrossProfit,
      totalOperatingExpenses,
      operatingProfit,
      totalInvesting,
      profitBeforeFinancingAndTax,
      totalFinancing,
      profitBeforeTax,
      totalIncomeTax,
      psakNetProfit,
      hasAdjustments: invAdj > 0 || finAdj > 0 || taxAdj > 0,
    };
  }, [
    netSales,
    totalCogs,
    summary.expenses_by_category,
    journalPnlLines,
    adjInvestingIncome,
    adjFinancingCost,
    adjIncomeTax,
  ]);

  const effectiveNetProfit =
    pnlFormat === 'psak118_2027' ? psakData.psakNetProfit : ringkasNetProfit;
  const netMargin = totalRevenueForMargin > 0 ? effectiveNetProfit / totalRevenueForMargin : 0;

  const profitStatus =
    effectiveNetProfit > 0
      ? {
          label: 'UNTUNG',
          badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          text: 'text-emerald-700',
        }
      : effectiveNetProfit < 0
        ? {
            label: 'RUGI',
            badge: 'bg-red-100 text-red-700 border-red-200',
            text: 'text-red-600',
          }
        : {
            label: 'IMPAS',
            badge: 'bg-slate-100 text-slate-700 border-slate-200',
            text: 'text-slate-800',
          };

  const allCategoryOptions = Array.from(
    new Set([
      ...EXPENSE_CATEGORIES,
      ...(summary.expenses_by_category ?? []).map((item) => item.category),
    ])
  );

  async function handleExportExcel() {
    setExporting(true);
    try {
      if (pnlFormat === 'psak118_2027') {
        const pctOfSales = (val: number) =>
          psakData.totalOperatingRevenue > 0
            ? `${((val / psakData.totalOperatingRevenue) * 100).toFixed(1)}%`
            : '-';

        const pnlRows: Record<string, string | number>[] = [
          {
            kategori: 'I. KATEGORI OPERASI',
            kode: '',
            pos: 'Pendapatan & Beban Aktivitas Utama Usaha',
            sumber: '',
            nominal: '',
            persen: '',
          },
          ...psakData.operatingRevenueItems.map((item) => ({
            kategori: 'Operasi',
            kode: item.code,
            pos: item.label,
            sumber: item.source ?? 'POS',
            nominal: item.amount,
            persen: pctOfSales(item.amount),
          })),
          {
            kategori: 'Operasi',
            kode: '5101',
            pos: 'Harga Pokok Penjualan (HPP / COGS)',
            sumber: 'POS',
            nominal: -totalCogs,
            persen: pctOfSales(-totalCogs),
          },
          {
            kategori: 'SUBTOTAL',
            kode: '',
            pos: 'Laba / Rugi Kotor',
            sumber: '',
            nominal: psakData.psakGrossProfit,
            persen: pctOfSales(psakData.psakGrossProfit),
          },
          ...(psakData.operatingExpenseItems.length > 0
            ? psakData.operatingExpenseItems.map((item) => ({
                kategori: 'Operasi',
                kode: item.code,
                pos: item.label,
                sumber: item.source ?? 'Pengeluaran',
                nominal: item.amount,
                persen: pctOfSales(item.amount),
              }))
            : [
                {
                  kategori: 'Operasi',
                  kode: '5201',
                  pos: 'Beban Operasional (Belum ada mutasi)',
                  sumber: '-',
                  nominal: 0,
                  persen: '0.0%',
                },
              ]),
          {
            kategori: 'SUBTOTAL PSAK 118',
            kode: '',
            pos: 'LABA / RUGI OPERASI (Operating Profit/Loss)',
            sumber: '',
            nominal: psakData.operatingProfit,
            persen: pctOfSales(psakData.operatingProfit),
          },
          {
            kategori: 'II. KATEGORI INVESTASI',
            kode: '',
            pos: 'Penghasilan / Beban Aktivitas Investasi',
            sumber: '',
            nominal: '',
            persen: '',
          },
          ...(psakData.investingItems.length > 0
            ? psakData.investingItems.map((item) => ({
                kategori: 'Investasi',
                kode: item.code,
                pos: item.label,
                sumber: item.source ?? 'Jurnal',
                nominal: item.amount,
                persen: pctOfSales(item.amount),
              }))
            : [
                {
                  kategori: 'Investasi',
                  kode: '4201',
                  pos: 'Tidak ada mutasi kategori investasi pada periode ini',
                  sumber: '-',
                  nominal: 0,
                  persen: '0.0%',
                },
              ]),
          {
            kategori: 'SUBTOTAL PSAK 118',
            kode: '',
            pos: 'LABA / RUGI SEBELUM PENDANAAN & PAJAK PENGHASILAN',
            sumber: '',
            nominal: psakData.profitBeforeFinancingAndTax,
            persen: pctOfSales(psakData.profitBeforeFinancingAndTax),
          },
          {
            kategori: 'III. KATEGORI PENDANAAN',
            kode: '',
            pos: 'Biaya Bunga Pinjaman & Aktivitas Pendanaan',
            sumber: '',
            nominal: '',
            persen: '',
          },
          ...(psakData.financingItems.length > 0
            ? psakData.financingItems.map((item) => ({
                kategori: 'Pendanaan',
                kode: item.code,
                pos: item.label,
                sumber: item.source ?? 'Jurnal',
                nominal: item.amount,
                persen: pctOfSales(item.amount),
              }))
            : [
                {
                  kategori: 'Pendanaan',
                  kode: '5301',
                  pos: 'Tidak ada mutasi kategori pendanaan pada periode ini',
                  sumber: '-',
                  nominal: 0,
                  persen: '0.0%',
                },
              ]),
          {
            kategori: 'SUBTOTAL',
            kode: '',
            pos: 'Laba / Rugi Sebelum Pajak Penghasilan',
            sumber: '',
            nominal: psakData.profitBeforeTax,
            persen: pctOfSales(psakData.profitBeforeTax),
          },
          {
            kategori: 'IV. PAJAK PENGHASILAN',
            kode: '',
            pos: 'Beban Pajak Penghasilan (PPh)',
            sumber: '',
            nominal: '',
            persen: '',
          },
          ...(psakData.incomeTaxItems.length > 0
            ? psakData.incomeTaxItems.map((item) => ({
                kategori: 'Pajak Penghasilan',
                kode: item.code,
                pos: item.label,
                sumber: item.source ?? 'Jurnal',
                nominal: item.amount,
                persen: pctOfSales(item.amount),
              }))
            : [
                {
                  kategori: 'Pajak Penghasilan',
                  kode: '5401',
                  pos: 'Tidak ada beban PPh tercatat pada periode ini',
                  sumber: '-',
                  nominal: 0,
                  persen: '0.0%',
                },
              ]),
        ];

        // Ambil seluruh pengeluaran periode aktif (bukan hanya 15 baris halaman yang dipaginasi)
        let fullPeriodExpenses: Expense[] = expenses;
        try {
          const allExpParams = new URLSearchParams({
            store_id: store.id,
            from: fromDate,
            to: toDate,
            all_expenses: '1',
          });
          const allExpRes = await fetch(`/api/finance?${allExpParams.toString()}`, {
            credentials: 'same-origin',
          });
          if (allExpRes.ok) {
            const allExpJson = (await allExpRes.json().catch(() => ({}))) as {
              expenses?: Expense[];
            };
            if (Array.isArray(allExpJson.expenses)) {
              fullPeriodExpenses = allExpJson.expenses;
            }
          }
        } catch {
          // Gunakan state halaman aktif hanya bila koneksi gagal
        }

        const fullExpensesTotal = fullPeriodExpenses.reduce(
          (sum, e) => sum + Number(e.amount || 0),
          0
        );

        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `laba-rugi-psak118-2027-${fromDate}_sd_${toDate}.xlsx`,
          sheets: [
            {
              name: 'Laba Rugi PSAK 118',
              title: `${store.name} — Laporan Laba Rugi (Format Terbaru 2027 / PSAK 118 · IFRS 18)`,
              subtitle: 'Klasifikasi Kategori Operasi, Investasi, Pendanaan, dan Pajak Penghasilan',
              meta: [
                { label: 'Periode', value: `${fromDate} s/d ${toDate}` },
                { label: 'Standar Penyajian', value: 'PSAK 118 / IFRS 18 (Format 2027)' },
                { label: 'Sistem', value: 'PoshCash · by AlTech05' },
                ...(psakData.hasAdjustments
                  ? [
                      {
                        label: 'Catatan Simulasi',
                        value:
                          'Mengandung penyesuaian pratinjau sementara (tidak tercatat permanen ke Neraca kecuali dicatat via Jurnal Manual)',
                      },
                    ]
                  : []),
              ],
              columns: [
                { header: 'Kategori PSAK 118', key: 'kategori', width: 22 },
                { header: 'Kode Akun', key: 'kode', width: 12, align: 'center' },
                { header: 'Uraian Pos Laba Rugi', key: 'pos', width: 46 },
                { header: 'Sumber', key: 'sumber', width: 14, align: 'center' },
                {
                  header: 'Nominal (Rp)',
                  key: 'nominal',
                  width: 20,
                  align: 'right',
                  numFmt: '#,##0;(#,##0);"-"',
                },
                { header: '% Omzet', key: 'persen', width: 12, align: 'right' },
              ],
              rows: pnlRows,
              summaryRows: [
                {
                  accent: 'total',
                  values: {
                    kategori: 'HASIL AKHIR',
                    kode: '',
                    pos: 'LABA / RUGI BERSIH PERIODE BERJALAN',
                    sumber: profitStatus.label,
                    nominal: psakData.psakNetProfit,
                    persen: pctOfSales(psakData.psakNetProfit),
                  },
                },
              ],
            },
            {
              name: 'Rincian Pengeluaran',
              title: `${store.name} — Rincian Pengeluaran Operasional`,
              meta: [
                { label: 'Periode', value: `${fromDate} s/d ${toDate}` },
                { label: 'Total Catatan', value: `${fullPeriodExpenses.length} transaksi` },
              ],
              columns: [
                { header: 'Tanggal', key: 'tanggal', width: 15 },
                { header: 'Kategori', key: 'kategori', width: 22 },
                { header: 'Deskripsi / Catatan', key: 'deskripsi', width: 42 },
                {
                  header: 'Nominal (Rp)',
                  key: 'nominal',
                  width: 18,
                  align: 'right',
                  numFmt: '#,##0',
                },
              ],
              rows: fullPeriodExpenses.map((e) => ({
                tanggal: e.expense_date,
                kategori: e.category,
                deskripsi: e.description || '-',
                nominal: Number(e.amount || 0),
              })),
              summaryRows: [
                {
                  accent: 'subtotal',
                  values: {
                    tanggal: '',
                    kategori: 'TOTAL PENGELUARAN PERIODE',
                    deskripsi: `${fullPeriodExpenses.length} catatan`,
                    nominal: fullExpensesTotal,
                  },
                },
              ],
            },
          ],
        });
        return;
      }

      // Format Ringkas PoshCash tetap kompatibel penuh dengan endpoint ekspor bawaan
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
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Terjadi gangguan jaringan saat mengunduh file Excel.',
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

  function renderSignedAmount(amount: number) {
    if (amount < 0) return `(${formatRupiah(Math.abs(amount))})`;
    return formatRupiah(amount);
  }

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      {/* Header & Action Buttons (Non-Print) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laporan Laba Rugi &amp; Pengeluaran</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Tersedia tampilan{' '}
            <span className="font-semibold text-emerald-700">
              Format Terbaru 2027 (PSAK 118 / IFRS 18)
            </span>{' '}
            dan Format Ringkas siap cetak A4 &amp; ekspor Excel.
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
            Cetak A4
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
            {exporting
              ? 'Mengunduh .xlsx...'
              : pnlFormat === 'psak118_2027'
                ? 'Export Excel 2027 (.xlsx)'
                : 'Export Excel (.xlsx)'}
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

      {/* Filter Bar & Format Switcher (Non-Print) */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3 print:hidden">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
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

          {/* Format Presentation Switcher */}
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setPnlFormat('psak118_2027')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                pnlFormat === 'psak118_2027'
                  ? 'bg-white text-emerald-700 shadow-2xs border border-emerald-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Format Terbaru 2027 (PSAK 118)
            </button>
            <button
              type="button"
              onClick={() => setPnlFormat('ringkas')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                pnlFormat === 'ringkas'
                  ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Format Ringkas
            </button>
          </div>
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

        {/* Penyesuaian Non-Operasi Opsional (Simulasi Sementara) untuk PSAK 118 */}
        {pnlFormat === 'psak118_2027' && (
          <div className="pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPsakAdjustments((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showPsakAdjustments
                  ? 'Sembunyikan Simulasi Penyesuaian (Investasi / Pendanaan / PPh)'
                  : 'Simulasi Penyesuaian Pos Investasi, Pendanaan, atau Estimasi PPh (Pratinjau Sementara)'}
              </button>
              {psakData.hasAdjustments && (
                <button
                  type="button"
                  onClick={() => {
                    setAdjInvestingIncome('');
                    setAdjFinancingCost('');
                    setAdjIncomeTax('');
                  }}
                  className="text-xs font-semibold text-red-600 hover:underline"
                >
                  Reset Simulasi
                </button>
              )}
            </div>

            {showPsakAdjustments && (
              <div className="mt-3 space-y-3 rounded-xl border border-amber-200/90 bg-amber-50/40 p-3.5">
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 mt-0.5" />
                  <p>
                    <strong>Pratinjau / Simulasi Sementara:</strong> Angka di bawah ini{' '}
                    <strong>tidak tersimpan permanen ke database maupun Neraca</strong> (akan kembali
                    kosong saat halaman dimuat ulang). Untuk pencatatan resmi yang tercermin di
                    Neraca, Buku Besar, dan Format Ringkas, catat melalui{' '}
                    <Link
                      href="/finance/journals"
                      className="font-semibold underline text-amber-950 hover:text-emerald-700"
                    >
                      Jurnal Manual
                    </Link>
                    .
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Simulasi Investasi — Pendapatan Bunga/Investasi (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjInvestingIncome}
                      onChange={(e) => setAdjInvestingIncome(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Simulasi Pendanaan — Beban Bunga Pinjaman (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={adjFinancingCost}
                      onChange={(e) => setAdjFinancingCost(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] font-semibold text-slate-600">
                        Simulasi PPh — Estimasi Beban Pajak (Rp)
                      </label>
                      <button
                        type="button"
                        onClick={() => setAdjIncomeTax(String(Math.round(netSales * 0.005)))}
                        className="text-[10px] font-semibold text-emerald-700 hover:underline"
                      >
                        Hitung PPh Final 0,5%
                      </button>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={adjIncomeTax}
                      onChange={(e) => setAdjIncomeTax(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* PRINTABLE REPORT AREA */}
      <div id="printable-finance-report" className="space-y-5 print:space-y-4">
        {/* Print-Only Formal Header */}
        <PrintDocumentHeader
          title={
            pnlFormat === 'psak118_2027'
              ? 'Laporan Laba Rugi — Format Terbaru 2027 (PSAK 118 / IFRS 18)'
              : 'Laporan Laba Rugi & Pengeluaran Operasional'
          }
          store={store}
        >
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
                {pnlFormat === 'psak118_2027' ? 'Laba / Rugi Operasi' : 'Laba Kotor'}
              </span>
              <TrendingUp className="h-4 w-4 shrink-0 text-blue-600 print:hidden" />
            </div>
            <p className="mt-2 text-lg font-bold text-blue-700 whitespace-nowrap tabular-nums print:text-slate-900">
              {formatRupiah(pnlFormat === 'psak118_2027' ? psakData.operatingProfit : grossProfit)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              {pnlFormat === 'psak118_2027' ? (
                <>
                  Laba Kotor: <strong>{formatPercent(grossMargin)}</strong>
                </>
              ) : (
                <>
                  Margin: <strong>{formatPercent(grossMargin)}</strong>
                </>
              )}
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
            <p
              className={`mt-2 text-lg font-extrabold whitespace-nowrap tabular-nums ${profitStatus.text}`}
            >
              {formatRupiah(effectiveNetProfit)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 print:text-slate-600">
              Net Margin: <strong>{formatPercent(netMargin)}</strong>
              {pnlFormat === 'psak118_2027' && psakData.hasAdjustments && (
                <span className="ml-1 text-amber-700 font-semibold">· Simulasi</span>
              )}
            </p>
          </div>
        </div>

        {/* ================================================================= */}
        {/* LAPORAN LABA RUGI: FORMAT TERBARU 2027 (PSAK 118 / IFRS 18)        */}
        {/* ================================================================= */}
        {pnlFormat === 'psak118_2027' ? (
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden break-inside-avoid print:border-slate-300 print:shadow-none print:rounded-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 print:bg-slate-100 print:border-slate-300">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Laporan Laba Rugi — Format Terbaru 2027 (PSAK 118 / IFRS 18)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 print:text-slate-700">
                  Pengelompokan terstandar: Kategori Operasi, Investasi, Pendanaan, dan Pajak
                  Penghasilan beserta subtotal wajib.
                </p>
              </div>
              <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                PSAK 118 · IFRS 18
              </span>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase tracking-wide text-slate-500 print:border-slate-300 print:text-slate-800">
                    <th className="px-5 py-2.5 w-24">Kode</th>
                    <th className="px-4 py-2.5">Uraian Pos Laba Rugi</th>
                    <th className="px-4 py-2.5 text-right w-44">Nominal (Rp)</th>
                    <th className="px-5 py-2.5 text-right w-24">% Omzet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                  {/* I. KATEGORI OPERASI */}
                  <tr className="bg-slate-50/90 print:bg-slate-100">
                    <td
                      colSpan={4}
                      className="px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-800"
                    >
                      I. Kategori Operasi (Operating)
                    </td>
                  </tr>
                  {psakData.operatingRevenueItems.map((item, idx) => (
                    <tr key={`op-rev-${idx}`} className="hover:bg-slate-50/50">
                      <td className="px-5 py-2.5 font-mono text-xs text-slate-400">{item.code}</td>
                      <td className="px-4 py-2.5 text-slate-800 font-medium">{item.label}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {renderSignedAmount(item.amount)}
                      </td>
                      <td className="px-5 py-2.5 text-right text-xs text-slate-500 tabular-nums">
                        {psakData.totalOperatingRevenue > 0
                          ? formatPercent(item.amount / psakData.totalOperatingRevenue)
                          : '-'}
                      </td>
                    </tr>
                  ))}
                  <tr className="hover:bg-slate-50/50">
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-400">5101</td>
                    <td className="px-4 py-2.5 text-slate-700">Harga Pokok Penjualan (HPP / COGS)</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-red-600 print:text-slate-900 tabular-nums whitespace-nowrap">
                      {renderSignedAmount(-totalCogs)}
                    </td>
                    <td className="px-5 py-2.5 text-right text-xs text-slate-500 tabular-nums">
                      {psakData.totalOperatingRevenue > 0
                        ? formatPercent(totalCogs / psakData.totalOperatingRevenue)
                        : '-'}
                    </td>
                  </tr>
                  <tr className="bg-slate-50/60 font-semibold">
                    <td className="px-5 py-2" />
                    <td className="px-4 py-2 text-slate-800">Laba Kotor (Gross Profit)</td>
                    <td className="px-4 py-2 text-right text-blue-700 print:text-slate-900 tabular-nums whitespace-nowrap">
                      {renderSignedAmount(psakData.psakGrossProfit)}
                    </td>
                    <td className="px-5 py-2 text-right text-xs text-slate-600 tabular-nums">
                      {psakData.totalOperatingRevenue > 0
                        ? formatPercent(psakData.psakGrossProfit / psakData.totalOperatingRevenue)
                        : '-'}
                    </td>
                  </tr>

                  {psakData.operatingExpenseItems.length === 0 ? (
                    <tr>
                      <td className="px-5 py-2 font-mono text-xs text-slate-300">5201</td>
                      <td className="px-4 py-2 text-xs italic text-slate-400">
                        Belum ada beban operasional pada periode ini
                      </td>
                      <td className="px-4 py-2 text-right text-xs text-slate-400 tabular-nums">
                        Rp0
                      </td>
                      <td className="px-5 py-2 text-right text-xs text-slate-400">0%</td>
                    </tr>
                  ) : (
                    psakData.operatingExpenseItems.map((item, idx) => (
                      <tr key={`op-exp-${idx}`} className="hover:bg-slate-50/50">
                        <td className="px-5 py-2 font-mono text-xs text-slate-400">{item.code}</td>
                        <td className="px-4 py-2 text-slate-700 pl-7">{item.label}</td>
                        <td className="px-4 py-2 text-right font-medium text-red-600 print:text-slate-900 tabular-nums whitespace-nowrap">
                          {renderSignedAmount(item.amount)}
                        </td>
                        <td className="px-5 py-2 text-right text-xs text-slate-500 tabular-nums">
                          {psakData.totalOperatingRevenue > 0
                            ? formatPercent(Math.abs(item.amount) / psakData.totalOperatingRevenue)
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* SUBTOTAL WAJIB 1: LABA / RUGI OPERASI */}
                  <tr className="border-y border-emerald-200/80 bg-emerald-50/50 print:bg-slate-100 print:border-slate-300">
                    <td className="px-5 py-2.5" />
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      Laba / Rugi Operasi (Operating Profit / Loss)
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-800 print:text-slate-900 tabular-nums whitespace-nowrap">
                      {renderSignedAmount(psakData.operatingProfit)}
                    </td>
                    <td className="px-5 py-2.5 text-right text-xs font-semibold text-emerald-700 print:text-slate-800 tabular-nums">
                      {psakData.totalOperatingRevenue > 0
                        ? formatPercent(psakData.operatingProfit / psakData.totalOperatingRevenue)
                        : '-'}
                    </td>
                  </tr>

                  {/* II. KATEGORI INVESTASI */}
                  <tr className="bg-slate-50/90 print:bg-slate-100">
                    <td
                      colSpan={4}
                      className="px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-800"
                    >
                      II. Kategori Investasi (Investing)
                    </td>
                  </tr>
                  {psakData.investingItems.length === 0 ? (
                    <tr>
                      <td className="px-5 py-2 font-mono text-xs text-slate-300">4201</td>
                      <td className="px-4 py-2 text-xs italic text-slate-400">
                        Tidak ada penghasilan / beban investasi tercatat (otomatis dari Jurnal Manual
                        42xx / Investasi)
                      </td>
                      <td className="px-4 py-2 text-right text-xs text-slate-400 tabular-nums">
                        Rp0
                      </td>
                      <td className="px-5 py-2 text-right text-xs text-slate-400">0%</td>
                    </tr>
                  ) : (
                    psakData.investingItems.map((item, idx) => (
                      <tr key={`inv-${idx}`} className="hover:bg-slate-50/50">
                        <td className="px-5 py-2 font-mono text-xs text-slate-400">{item.code}</td>
                        <td className="px-4 py-2 text-slate-700">{item.label}</td>
                        <td
                          className={`px-4 py-2 text-right font-medium tabular-nums whitespace-nowrap ${
                            item.amount < 0 ? 'text-red-600' : 'text-emerald-700'
                          } print:text-slate-900`}
                        >
                          {renderSignedAmount(item.amount)}
                        </td>
                        <td className="px-5 py-2 text-right text-xs text-slate-500 tabular-nums">
                          {psakData.totalOperatingRevenue > 0
                            ? formatPercent(item.amount / psakData.totalOperatingRevenue)
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* SUBTOTAL WAJIB 2: LABA / RUGI SEBELUM PENDANAAN & PAJAK PENGHASILAN */}
                  <tr className="border-y border-slate-200 bg-slate-50 print:bg-slate-100 print:border-slate-300">
                    <td className="px-5 py-2.5" />
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      Laba / Rugi Sebelum Pendanaan &amp; Pajak Penghasilan
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {renderSignedAmount(psakData.profitBeforeFinancingAndTax)}
                    </td>
                    <td className="px-5 py-2.5 text-right text-xs font-semibold text-slate-700 tabular-nums">
                      {psakData.totalOperatingRevenue > 0
                        ? formatPercent(
                            psakData.profitBeforeFinancingAndTax / psakData.totalOperatingRevenue
                          )
                        : '-'}
                    </td>
                  </tr>

                  {/* III. KATEGORI PENDANAAN */}
                  <tr className="bg-slate-50/90 print:bg-slate-100">
                    <td
                      colSpan={4}
                      className="px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-800"
                    >
                      III. Kategori Pendanaan (Financing)
                    </td>
                  </tr>
                  {psakData.financingItems.length === 0 ? (
                    <tr>
                      <td className="px-5 py-2 font-mono text-xs text-slate-300">5301</td>
                      <td className="px-4 py-2 text-xs italic text-slate-400">
                        Tidak ada beban bunga pinjaman / biaya pendanaan pada periode ini
                      </td>
                      <td className="px-4 py-2 text-right text-xs text-slate-400 tabular-nums">
                        Rp0
                      </td>
                      <td className="px-5 py-2 text-right text-xs text-slate-400">0%</td>
                    </tr>
                  ) : (
                    psakData.financingItems.map((item, idx) => (
                      <tr key={`fin-${idx}`} className="hover:bg-slate-50/50">
                        <td className="px-5 py-2 font-mono text-xs text-slate-400">{item.code}</td>
                        <td className="px-4 py-2 text-slate-700">{item.label}</td>
                        <td className="px-4 py-2 text-right font-medium text-red-600 print:text-slate-900 tabular-nums whitespace-nowrap">
                          {renderSignedAmount(item.amount)}
                        </td>
                        <td className="px-5 py-2 text-right text-xs text-slate-500 tabular-nums">
                          {psakData.totalOperatingRevenue > 0
                            ? formatPercent(Math.abs(item.amount) / psakData.totalOperatingRevenue)
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-slate-50/60 font-semibold">
                    <td className="px-5 py-2" />
                    <td className="px-4 py-2 text-slate-800">
                      Laba / Rugi Sebelum Pajak Penghasilan
                    </td>
                    <td className="px-4 py-2 text-right text-slate-900 tabular-nums whitespace-nowrap">
                      {renderSignedAmount(psakData.profitBeforeTax)}
                    </td>
                    <td className="px-5 py-2 text-right text-xs text-slate-600 tabular-nums">
                      {psakData.totalOperatingRevenue > 0
                        ? formatPercent(psakData.profitBeforeTax / psakData.totalOperatingRevenue)
                        : '-'}
                    </td>
                  </tr>

                  {/* IV. KATEGORI PAJAK PENGHASILAN */}
                  <tr className="bg-slate-50/90 print:bg-slate-100">
                    <td
                      colSpan={4}
                      className="px-5 py-2 text-xs font-bold uppercase tracking-wide text-slate-800"
                    >
                      IV. Pajak Penghasilan (Income Taxes)
                    </td>
                  </tr>
                  {psakData.incomeTaxItems.length === 0 ? (
                    <tr>
                      <td className="px-5 py-2 font-mono text-xs text-slate-300">5401</td>
                      <td className="px-4 py-2 text-xs italic text-slate-400">
                        Tidak ada beban Pajak Penghasilan (PPh) tercatat pada periode ini
                      </td>
                      <td className="px-4 py-2 text-right text-xs text-slate-400 tabular-nums">
                        Rp0
                      </td>
                      <td className="px-5 py-2 text-right text-xs text-slate-400">0%</td>
                    </tr>
                  ) : (
                    psakData.incomeTaxItems.map((item, idx) => (
                      <tr key={`tax-${idx}`} className="hover:bg-slate-50/50">
                        <td className="px-5 py-2 font-mono text-xs text-slate-400">{item.code}</td>
                        <td className="px-4 py-2 text-slate-700">{item.label}</td>
                        <td className="px-4 py-2 text-right font-medium text-red-600 print:text-slate-900 tabular-nums whitespace-nowrap">
                          {renderSignedAmount(item.amount)}
                        </td>
                        <td className="px-5 py-2 text-right text-xs text-slate-500 tabular-nums">
                          {psakData.totalOperatingRevenue > 0
                            ? formatPercent(Math.abs(item.amount) / psakData.totalOperatingRevenue)
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* LABA / RUGI BERSIH AKHIR */}
                  <tr className="border-t-2 border-slate-300 bg-emerald-50/70 print:bg-slate-100 print:border-slate-500">
                    <td className="px-5 py-3.5" />
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">
                          LABA / RUGI BERSIH PERIODE BERJALAN
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${profitStatus.badge}`}
                        >
                          {profitStatus.label}
                        </span>
                      </div>
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right text-base font-extrabold tabular-nums whitespace-nowrap ${profitStatus.text}`}
                    >
                      {renderSignedAmount(psakData.psakNetProfit)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs font-bold text-slate-800 tabular-nums">
                      {psakData.totalOperatingRevenue > 0
                        ? formatPercent(psakData.psakNetProfit / psakData.totalOperatingRevenue)
                        : '-'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {psakData.hasAdjustments && (
              <div className="border-t border-amber-200 px-5 py-2.5 text-[11px] text-amber-900 bg-amber-50/70">
                * Catatan Simulasi: Laporan ini menyertakan kolom penyesuaian{' '}
                <strong>pratinjau sementara</strong> (Investasi / Pendanaan / Estimasi PPh) yang
                tidak tersimpan ke Neraca. Laba Bersih aktual tanpa simulasi adalah{' '}
                <strong className="tabular-nums">{formatRupiah(ringkasNetProfit)}</strong>.
              </div>
            )}

            {Number(summary.total_tax || 0) > 0 && (
              <div className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-500 bg-slate-50/40">
                * Catatan: Pajak penjualan (PB1/PPN) terkumpul sebesar{' '}
                <strong className="text-slate-700">{formatRupiah(summary.total_tax)}</strong>{' '}
                dicatat pada Kewajiban Pajak (bukan omzet bersih maupun PPh).
              </div>
            )}
          </div>
        ) : (
          /* ================================================================= */
          /* FORMAT RINGKAS POSHCASH — P&L + Category Breakdown                */
          /* ================================================================= */
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 print:grid-cols-1 print:gap-4">
            {/* Structured P&L Statement */}
            <div className="min-w-0 rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3 break-inside-avoid print:border-slate-300 print:shadow-none print:p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Ringkasan Laporan Laba Rugi (Format Ringkas)
                </h2>
                <span className="text-[11px] font-medium text-slate-500">Ringkas</span>
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200">
                  <span className="min-w-0 text-slate-600 print:text-slate-800">
                    <span className="font-mono text-xs text-slate-400 mr-2">4101</span>
                    Omzet Bersih (POS Non-Void)
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-slate-900">
                    {formatRupiah(netSales)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200">
                  <span className="min-w-0 text-slate-600 print:text-slate-800">
                    <span className="font-mono text-xs text-slate-400 mr-2">5101</span>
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
                    <span className="font-mono text-xs text-slate-400 mr-2">5201</span>
                    Total Pengeluaran Operasional
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-red-600 print:text-slate-900">
                    -{formatRupiah(totalExpenses)}
                  </span>
                </div>
                {journalSummary.revenueLines.map((jl) => (
                  <div
                    key={`ringkas-jrev-${jl.account_code}`}
                    className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200"
                  >
                    <span className="min-w-0 text-slate-600 print:text-slate-800">
                      <span className="font-mono text-xs text-slate-400 mr-2">
                        {jl.account_code}
                      </span>
                      {jl.account_name}{' '}
                      <span className="text-[11px] text-slate-400">(Jurnal)</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-emerald-700 print:text-slate-900">
                      {jl.net_amount >= 0
                        ? `+${formatRupiah(jl.net_amount)}`
                        : `-${formatRupiah(Math.abs(jl.net_amount))}`}
                    </span>
                  </div>
                ))}
                {journalSummary.expenseLines.map((jl) => (
                  <div
                    key={`ringkas-jexp-${jl.account_code}`}
                    className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 print:border-slate-200"
                  >
                    <span className="min-w-0 text-slate-600 print:text-slate-800">
                      <span className="font-mono text-xs text-slate-400 mr-2">
                        {jl.account_code}
                      </span>
                      {jl.account_name}{' '}
                      <span className="text-[11px] text-slate-400">(Jurnal)</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-right font-semibold text-red-600 print:text-slate-900">
                      {jl.net_amount >= 0
                        ? `-${formatRupiah(jl.net_amount)}`
                        : `+${formatRupiah(Math.abs(jl.net_amount))}`}
                    </span>
                  </div>
                ))}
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
                    {formatRupiah(ringkasNetProfit)}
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
        )}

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
