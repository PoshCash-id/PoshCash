import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { fetchJournalPnlLines } from '@/lib/finance-pnl';

export const runtime = 'nodejs';

const MAX_EXPORT_ROWS = 5000;

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFD1FAE5' }, // Emerald-100 lembut
};

const SUBTOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' }, // Slate-100 lembut
};

function styleTableHeader(row: ExcelJS.Row, colCount: number) {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF065F46' } };
    cell.fill = HEADER_FILL;
    cell.border = BORDER_THIN;
    cell.alignment = { vertical: 'middle', horizontal: c === 1 ? 'left' : 'left' };
  }
}

function styleDataRow(row: ExcelJS.Row, colCount: number, isBold = false, fill?: ExcelJS.Fill) {
  row.height = 21;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10.5, bold: isBold, color: { argb: 'FF0F172A' } };
    cell.border = BORDER_THIN;
    if (fill) {
      cell.fill = fill;
    }
    if (!cell.alignment) {
      cell.alignment = { vertical: 'middle' };
    }
  }
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login kembali.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();
    const category = (searchParams.get('category') ?? 'all').trim();
    const search = (searchParams.get('search') ?? '').trim();

    if (!storeId || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      return NextResponse.json({ error: 'Parameter ekspor tidak valid.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    let expensesQuery = supabase
      .from('expenses')
      .select('expense_date, category, description, amount')
      .eq('store_id', storeId)
      .gte('expense_date', fromDate)
      .lte('expense_date', toDate)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(MAX_EXPORT_ROWS);

    if (category && category !== 'all') {
      expensesQuery = expensesQuery.eq('category', category);
    }

    if (search) {
      expensesQuery = expensesQuery.or(
        `description.ilike.%${search}%,category.ilike.%${search}%`
      );
    }

    const [
      { data: store },
      { data: summary, error: summaryError },
      { data: expenses, error: expensesError },
      journalPnlLines,
    ] = await Promise.all([
      supabase.from('stores').select('name, address, phone').eq('id', storeId).single(),
      supabase.rpc('get_finance_summary', {
        p_store_id: storeId,
        p_from_date: fromDate,
        p_to_date: toDate,
      }),
      expensesQuery,
      fetchJournalPnlLines(supabase, storeId, fromDate, toDate),
    ]);

    if (summaryError || expensesError || !summary) {
      return NextResponse.json(
        {
          error:
            summaryError?.message || expensesError?.message || 'Gagal menyiapkan data ekspor.',
        },
        { status: 400 }
      );
    }

    const netSales = Number(summary.net_sales || 0);
    const totalCogs = Number(summary.total_cogs || 0);
    const grossProfit = Number(summary.gross_profit || 0);
    const totalExpenses = Number(summary.total_expenses || 0);
    const baseNetProfit = Number(summary.net_profit || 0);

    const journalRevenueLines = journalPnlLines.filter((jl) => jl.account_type === 'revenue');
    const journalExpenseLines = journalPnlLines.filter((jl) => jl.account_type === 'expense');
    const journalRevenueTotal = journalRevenueLines.reduce((s, jl) => s + Number(jl.net_amount || 0), 0);
    const journalExpenseTotal = journalExpenseLines.reduce((s, jl) => s + Number(jl.net_amount || 0), 0);

    const totalRevenueForMargin = netSales + journalRevenueTotal;
    const netProfit = baseNetProfit + journalRevenueTotal - journalExpenseTotal;
    const grossMarginPct = netSales > 0 ? ((grossProfit / netSales) * 100).toFixed(1) : '0.0';
    const netMarginPct =
      totalRevenueForMargin > 0 ? ((netProfit / totalRevenueForMargin) * 100).toFixed(1) : '0.0';
    const statusLabel = netProfit > 0 ? 'UNTUNG' : netProfit < 0 ? 'RUGI' : 'IMPAS';

    // -------------------------------------------------------------------------
    // Bangun Workbook Excel (.xlsx) dengan ExcelJS
    // -------------------------------------------------------------------------
    const workbook = new ExcelJS.Workbook();
    workbook.creator = store?.name ?? 'PoshCash';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Laporan Laba Rugi', {
      views: [{ state: 'normal', showGridLines: true }],
    });

    // Atur lebar kolom agar tidak pernah terpotong "###"
    sheet.columns = [
      { width: 34 }, // Kolom A: Komponen / Kategori / Tanggal
      { width: 24 }, // Kolom B: Nominal Rp / Jumlah / Kategori
      { width: 40 }, // Kolom C: Keterangan / Total Rp / Deskripsi
      { width: 22 }, // Kolom D: Nominal Rp (Daftar Pengeluaran)
    ];

    // Judul Laporan & Info Toko
    const titleRow = sheet.addRow(['LAPORAN PENGELUARAN & LABA RUGI']);
    sheet.mergeCells(`A${titleRow.number}:D${titleRow.number}`);
    titleRow.height = 28;
    titleRow.getCell(1).font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FF0F172A' } };
    titleRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

    const storeRow = sheet.addRow(['Nama Toko', store?.name ?? '-']);
    storeRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    storeRow.getCell(2).font = { name: 'Calibri', size: 10.5 };

    const periodRow = sheet.addRow(['Periode', `${fromDate} s/d ${toDate}`]);
    periodRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    periodRow.getCell(2).font = { name: 'Calibri', size: 10.5 };

    if (category !== 'all') {
      const filterRow = sheet.addRow(['Filter Kategori', category]);
      filterRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
      filterRow.getCell(2).font = { name: 'Calibri', size: 10.5 };
    }

    sheet.addRow([]);

    // -------------------------------------------------------------------------
    // Bagian 1: Tabel Ringkasan Laba Rugi
    // -------------------------------------------------------------------------
    const sec1Title = sheet.addRow(['1. RINGKASAN LABA RUGI']);
    sec1Title.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: 'FF0F172A' } };

    const sec1Header = sheet.addRow(['Komponen', 'Nominal (Rp)', 'Keterangan']);
    styleTableHeader(sec1Header, 3);
    sec1Header.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };

    const pnlRows: { label: string; value: number; note: string; bold?: boolean; fill?: ExcelJS.Fill }[] = [
      {
        label: 'Omzet Bersih (Non-Void)',
        value: netSales,
        note: `${summary.completed_transactions} transaksi selesai`,
      },
      {
        label: 'Total HPP / COGS',
        value: totalCogs,
        note: 'Modal pokok barang terjual',
      },
      {
        label: 'Laba Kotor (Gross Profit)',
        value: grossProfit,
        note: `Gross Margin ${grossMarginPct}%`,
        bold: true,
        fill: SUBTOTAL_FILL,
      },
      {
        label: 'Total Pengeluaran Operasional',
        value: totalExpenses,
        note: `${summary.expense_count} catatan pengeluaran`,
      },
      ...(journalRevenueLines.length > 0
        ? [
            {
              label: 'Pendapatan dari Jurnal Manual / A/R',
              value: journalRevenueTotal,
              note: journalRevenueLines
                .map((jl) => `${jl.account_code} ${jl.account_name}`)
                .join(', '),
            },
          ]
        : []),
      ...(journalExpenseLines.length > 0
        ? [
            {
              label: 'Beban dari Jurnal Manual / A/P',
              value: journalExpenseTotal,
              note: journalExpenseLines
                .map((jl) => `${jl.account_code} ${jl.account_name}`)
                .join(', '),
            },
          ]
        : []),
      {
        label: 'Laba / Rugi Bersih (Net Profit)',
        value: netProfit,
        note: `${statusLabel} (Net Margin ${netMarginPct}%)`,
        bold: true,
        fill: HEADER_FILL,
      },
    ];

    for (const item of pnlRows) {
      const r = sheet.addRow([item.label, item.value, item.note]);
      styleDataRow(r, 3, Boolean(item.bold), item.fill);
      r.getCell(2).numFmt = '#,##0';
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    if (journalPnlLines.length > 0) {
      sheet.addRow([]);
      const jSecTitle = sheet.addRow(['1B. RINCIAN MUTASI LABA RUGI DARI JURNAL MANUAL / OTOMATIS']);
      jSecTitle.getCell(1).font = {
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: 'FF0F172A' },
      };

      const jHeader = sheet.addRow(['Kode & Nama Akun', 'Kategori', 'Dampak Laba (Rp)']);
      styleTableHeader(jHeader, 3);
      jHeader.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };

      for (const jl of journalPnlLines) {
        const signedImpact =
          jl.account_type === 'revenue' ? Number(jl.net_amount || 0) : -Number(jl.net_amount || 0);
        const r = sheet.addRow([
          `${jl.account_code} - ${jl.account_name}`,
          jl.account_type === 'revenue' ? 'Pendapatan' : 'Beban',
          signedImpact,
        ]);
        styleDataRow(r, 3);
        r.getCell(3).numFmt = '#,##0;(#,##0);"-"';
        r.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
      }

      const jNetRow = sheet.addRow([
        'TOTAL DAMPAK JURNAL TERHADAP LABA',
        `${journalPnlLines.length} akun`,
        journalRevenueTotal - journalExpenseTotal,
      ]);
      styleDataRow(jNetRow, 3, true, SUBTOTAL_FILL);
      jNetRow.getCell(3).numFmt = '#,##0;(#,##0);"-"';
      jNetRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    sheet.addRow([]);

    // -------------------------------------------------------------------------
    // Bagian 2: Tabel Rincian Pengeluaran per Kategori
    // -------------------------------------------------------------------------
    const sec2Title = sheet.addRow(['2. RINCIAN PENGELUARAN PER KATEGORI']);
    sec2Title.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: 'FF0F172A' } };

    const sec2Header = sheet.addRow(['Kategori', 'Jumlah Catatan', 'Total (Rp)']);
    styleTableHeader(sec2Header, 3);
    sec2Header.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    sec2Header.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };

    const breakdown = summary.expenses_by_category ?? [];
    if (breakdown.length === 0) {
      const emptyRow = sheet.addRow(['Tidak ada pengeluaran pada periode ini', 0, 0]);
      styleDataRow(emptyRow, 3);
      emptyRow.getCell(2).numFmt = '#,##0';
      emptyRow.getCell(3).numFmt = '#,##0';
      emptyRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
      emptyRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
    } else {
      for (const item of breakdown) {
        const r = sheet.addRow([item.category, item.count, Number(item.total || 0)]);
        styleDataRow(r, 3);
        r.getCell(2).numFmt = '#,##0';
        r.getCell(3).numFmt = '#,##0';
        r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
        r.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
      }
      const totalCatRow = sheet.addRow(['TOTAL PENGELUARAN', summary.expense_count, totalExpenses]);
      styleDataRow(totalCatRow, 3, true, SUBTOTAL_FILL);
      totalCatRow.getCell(2).numFmt = '#,##0';
      totalCatRow.getCell(3).numFmt = '#,##0';
      totalCatRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
      totalCatRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    sheet.addRow([]);

    // -------------------------------------------------------------------------
    // Bagian 3: Tabel Daftar Pengeluaran Operasional
    // -------------------------------------------------------------------------
    const sec3Title = sheet.addRow(['3. DAFTAR PENGELUARAN OPERASIONAL']);
    sec3Title.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: 'FF0F172A' } };

    const sec3Header = sheet.addRow(['Tanggal', 'Kategori', 'Deskripsi / Catatan', 'Nominal (Rp)']);
    styleTableHeader(sec3Header, 4);
    sec3Header.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };

    const expenseRows = expenses ?? [];
    let filteredExpenseTotal = 0;

    if (expenseRows.length === 0) {
      const emptyExpRow = sheet.addRow(['-', '-', 'Belum ada data pengeluaran', 0]);
      styleDataRow(emptyExpRow, 4);
      emptyExpRow.getCell(4).numFmt = '#,##0';
      emptyExpRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };
    } else {
      for (const exp of expenseRows) {
        const amt = Number(exp.amount || 0);
        filteredExpenseTotal += amt;
        const r = sheet.addRow([exp.expense_date, exp.category, exp.description ?? '-', amt]);
        styleDataRow(r, 4);
        r.getCell(4).numFmt = '#,##0';
        r.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };
      }

      const sumExpRow = sheet.addRow(['', '', 'TOTAL DAFTAR PENGELUARAN', filteredExpenseTotal]);
      styleDataRow(sumExpRow, 4, true, SUBTOTAL_FILL);
      sumExpRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
      sumExpRow.getCell(4).numFmt = '#,##0';
      sumExpRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    const buffer = await workbook.xlsx.writeBuffer();

    const safeStoreSlug = (store?.name ?? 'toko')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const fileName = `laporan-laba-rugi-${safeStoreSlug}-${fromDate}_sd_${toDate}.xlsx`;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
