import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { PurchasePaymentStatus, PurchasePaymentType } from '@/types/database';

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
  fgColor: { argb: 'FFD1FAE5' },
};

const SUBTOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const PAY_TYPE_LABEL: Record<PurchasePaymentType, string> = {
  cash_full: 'Lunas',
  installment: 'Cicilan / Tempo',
};

const PAY_STATUS_LABEL: Record<PurchasePaymentStatus, string> = {
  paid: 'Lunas',
  partial: 'Cicilan (Sebagian)',
  unpaid: 'Belum Bayar',
};

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();
    const supplierId = (searchParams.get('supplier_id') ?? 'all').trim();
    const paymentStatus = (searchParams.get('payment_status') ?? 'all').trim();
    const search = (searchParams.get('search') ?? '').trim();

    if (!storeId || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      return NextResponse.json({ error: 'Parameter ekspor tidak valid.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    let query = supabase
      .from('purchases')
      .select('*')
      .eq('store_id', storeId)
      .gte('purchase_date', fromDate)
      .lte('purchase_date', toDate)
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(MAX_EXPORT_ROWS);

    if (supplierId && supplierId !== 'all') {
      query = query.eq('supplier_id', supplierId);
    }
    if (
      paymentStatus === 'paid' ||
      paymentStatus === 'partial' ||
      paymentStatus === 'unpaid'
    ) {
      query = query.eq('payment_status', paymentStatus);
    }
    if (search) {
      query = query.ilike('invoice_number', `%${search}%`);
    }

    const [{ data: store }, { data: suppliers }, { data: purchases, error }] = await Promise.all([
      supabase.from('stores').select('name').eq('id', storeId).single(),
      supabase.from('suppliers').select('id, name').eq('store_id', storeId),
      query,
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const supplierMap = new Map<string, string>();
    (suppliers ?? []).forEach((s) => supplierMap.set(s.id, s.name));

    const rows = purchases ?? [];
    let totalPurchases = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let completedCount = 0;

    for (const p of rows) {
      if (p.status === 'completed') {
        completedCount += 1;
        totalPurchases += Number(p.total_amount || 0);
        totalPaid += Number(p.paid_amount || 0);
        totalRemaining += Number(p.remaining_amount || 0);
      }
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = store?.name ?? 'PoshCash';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Laporan Pembelian', {
      views: [{ state: 'normal', showGridLines: true }],
    });

    sheet.columns = [
      { width: 22 }, // A: No. Nota
      { width: 14 }, // B: Tanggal
      { width: 26 }, // C: Supplier
      { width: 18 }, // D: Tipe Bayar
      { width: 20 }, // E: Status Bayar
      { width: 14 }, // F: Status Nota
      { width: 18 }, // G: Total (Rp)
      { width: 18 }, // H: Terbayar (Rp)
      { width: 18 }, // I: Sisa Hutang (Rp)
      { width: 32 }, // J: Catatan
    ];

    const titleRow = sheet.addRow(['LAPORAN PEMBELIAN BARANG & HUTANG SUPPLIER']);
    sheet.mergeCells(`A${titleRow.number}:J${titleRow.number}`);
    titleRow.height = 28;
    titleRow.getCell(1).font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FF0F172A' } };
    titleRow.getCell(1).alignment = { vertical: 'middle' };

    const storeRow = sheet.addRow(['Nama Toko', store?.name ?? '-']);
    storeRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    const periodRow = sheet.addRow(['Periode', `${fromDate} s/d ${toDate}`]);
    periodRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };

    sheet.addRow([]);

    // Ringkasan Pembelian
    const sumTitle = sheet.addRow(['1. RINGKASAN PEMBELIAN (NOTA AKTIF / NON-VOID)']);
    sumTitle.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true };

    const sumHeader = sheet.addRow(['Komponen', 'Nominal / Jumlah']);
    sumHeader.height = 24;
    for (let c = 1; c <= 2; c++) {
      const cell = sumHeader.getCell(c);
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF065F46' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'right' : 'left' };
    }

    const summaryData: [string, number, boolean][] = [
      ['Jumlah Nota Aktif', completedCount, false],
      ['Total Pembelian (Rp)', totalPurchases, false],
      ['Total Terbayar (Rp)', totalPaid, false],
      ['Total Sisa Hutang Vendor (Rp)', totalRemaining, true],
    ];
    for (const [label, val, bold] of summaryData) {
      const r = sheet.addRow([label, val]);
      r.height = 20;
      for (let c = 1; c <= 2; c++) {
        const cell = r.getCell(c);
        cell.font = { name: 'Calibri', size: 10.5, bold };
        cell.border = BORDER_THIN;
        if (bold) cell.fill = SUBTOTAL_FILL;
      }
      r.getCell(2).numFmt = '#,##0';
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    sheet.addRow([]);

    // Daftar Pembelian
    const tblTitle = sheet.addRow(['2. DAFTAR NOTA PEMBELIAN']);
    tblTitle.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true };

    const tblHeader = sheet.addRow([
      'No. Nota',
      'Tanggal',
      'Supplier',
      'Tipe Bayar',
      'Status Bayar',
      'Status Nota',
      'Total (Rp)',
      'Terbayar (Rp)',
      'Sisa Hutang (Rp)',
      'Catatan',
    ]);
    tblHeader.height = 24;
    for (let c = 1; c <= 10; c++) {
      const cell = tblHeader.getCell(c);
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF065F46' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'middle', horizontal: c >= 7 && c <= 9 ? 'right' : 'left' };
    }

    if (rows.length === 0) {
      const r = sheet.addRow(['-', '-', 'Belum ada data pembelian', '-', '-', '-', 0, 0, 0, '-']);
      r.height = 20;
      for (let c = 1; c <= 10; c++) {
        r.getCell(c).border = BORDER_THIN;
        r.getCell(c).font = { name: 'Calibri', size: 10.5 };
      }
    } else {
      for (const p of rows) {
        const r = sheet.addRow([
          p.invoice_number,
          p.purchase_date,
          supplierMap.get(p.supplier_id) ?? '-',
          PAY_TYPE_LABEL[p.payment_type] ?? p.payment_type,
          PAY_STATUS_LABEL[p.payment_status] ?? p.payment_status,
          p.status === 'voided' ? 'Void' : 'Selesai',
          Number(p.total_amount || 0),
          Number(p.paid_amount || 0),
          Number(p.remaining_amount || 0),
          p.notes ?? '-',
        ]);
        r.height = 20;
        for (let c = 1; c <= 10; c++) {
          const cell = r.getCell(c);
          cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
          cell.border = BORDER_THIN;
          if (c >= 7 && c <= 9) {
            cell.numFmt = '#,##0';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
          }
        }
      }

      const totRow = sheet.addRow([
        '',
        '',
        '',
        '',
        '',
        'TOTAL AKTIF',
        totalPurchases,
        totalPaid,
        totalRemaining,
        '',
      ]);
      totRow.height = 22;
      for (let c = 1; c <= 10; c++) {
        const cell = totRow.getCell(c);
        cell.font = { name: 'Calibri', size: 10.5, bold: true };
        cell.fill = SUBTOTAL_FILL;
        cell.border = BORDER_THIN;
        if (c >= 7 && c <= 9) {
          cell.numFmt = '#,##0';
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        }
      }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const safeStoreSlug = (store?.name ?? 'toko')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const fileName = `laporan-pembelian-${safeStoreSlug}-${fromDate}_sd_${toDate}.xlsx`;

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
