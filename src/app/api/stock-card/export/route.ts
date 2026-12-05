import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { formatDateTimeWIB } from '@/lib/format';
import type { StockCardActivityType } from '@/types/database';

export const runtime = 'nodejs';

const MAX_EXPORT_ROWS = 5000;

const ACTIVITY_LABELS: Record<StockCardActivityType, string> = {
  sale: 'Penjualan POS',
  void: 'Void Transaksi',
  restock: 'Restock / Masuk',
  opname: 'Stok Opname / Penyesuaian',
  initial: 'Stok Awal',
};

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
    const productId = (searchParams.get('product_id') ?? '').trim();
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();
    const mutationType = (searchParams.get('type') ?? 'all').trim();

    if (
      !storeId ||
      !productId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(toDate)
    ) {
      return NextResponse.json({ error: 'Parameter ekspor kartu stok tidak valid.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    const [{ data: store }, { data: card, error: rpcError }] = await Promise.all([
      supabase.from('stores').select('name').eq('id', storeId).single(),
      supabase.rpc('get_stock_card', {
        p_store_id: storeId,
        p_product_id: productId,
        p_from_date: fromDate,
        p_to_date: toDate,
        p_mutation_type: mutationType || 'all',
        p_limit: MAX_EXPORT_ROWS,
        p_offset: 0,
      }),
    ]);

    if (rpcError || !card) {
      return NextResponse.json(
        { error: rpcError?.message || 'Gagal menyiapkan data ekspor kartu stok.' },
        { status: 400 }
      );
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = store?.name ?? 'PoshCash';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Kartu Stok', {
      views: [{ state: 'normal', showGridLines: true }],
    });

    sheet.columns = [
      { width: 24 }, // A: Waktu (WIB)
      { width: 26 }, // B: Jenis Aktivitas
      { width: 40 }, // C: Referensi / Catatan
      { width: 16 }, // D: Stok Sebelum
      { width: 16 }, // E: Perubahan (+/-)
      { width: 16 }, // F: Saldo Setelah
    ];

    const titleRow = sheet.addRow(['LAPORAN KARTU STOK (MUTASI BARANG)']);
    sheet.mergeCells(`A${titleRow.number}:F${titleRow.number}`);
    titleRow.height = 28;
    titleRow.getCell(1).font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FF0F172A' } };
    titleRow.getCell(1).alignment = { vertical: 'middle' };

    const metaRows: [string, string][] = [
      ['Nama Toko', store?.name ?? '-'],
      [
        'Produk',
        `${card.product.name}${card.product.sku ? ` (SKU: ${card.product.sku})` : ''} — Satuan: ${card.product.unit}`,
      ],
      ['Periode', `${fromDate} s/d ${toDate}`],
    ];
    for (const [k, v] of metaRows) {
      const r = sheet.addRow([k, v]);
      r.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
      r.getCell(2).font = { name: 'Calibri', size: 10.5 };
    }

    sheet.addRow([]);

    // Ringkasan Stok
    const sumTitle = sheet.addRow(['1. RINGKASAN STOK PERIODE AKTIF']);
    sumTitle.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true };

    const sumHeader = sheet.addRow(['Komponen', `Jumlah (${card.product.unit})`]);
    sumHeader.height = 24;
    for (let c = 1; c <= 2; c++) {
      const cell = sumHeader.getCell(c);
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF065F46' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'right' : 'left' };
    }

    const summaryItems: [string, number, boolean][] = [
      ['Stok Awal Periode', card.summary.opening_stock, false],
      ['Total Masuk (+)', card.summary.total_in, false],
      ['Total Keluar (-)', card.summary.total_out, false],
      ['Saldo Akhir Periode', card.summary.closing_stock, true],
      ['Stok Aktual Saat Ini', card.summary.current_stock, true],
    ];
    for (const [label, val, bold] of summaryItems) {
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

    // Tabel Kronologis Mutasi
    const tblTitle = sheet.addRow(['2. RIWAYAT MUTASI STOK (KRONOLOGIS WIB)']);
    tblTitle.getCell(1).font = { name: 'Calibri', size: 11.5, bold: true };

    const tblHeader = sheet.addRow([
      'Waktu (WIB)',
      'Jenis Aktivitas',
      'Referensi / Catatan',
      'Stok Sebelum',
      'Perubahan (+/-)',
      'Saldo Setelah',
    ]);
    tblHeader.height = 24;
    for (let c = 1; c <= 6; c++) {
      const cell = tblHeader.getCell(c);
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF065F46' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'middle', horizontal: c >= 4 ? 'right' : 'left' };
    }

    const rows = card.rows ?? [];
    if (rows.length === 0) {
      const r = sheet.addRow(['-', '-', 'Belum ada mutasi stok pada periode ini', 0, 0, 0]);
      r.height = 20;
      for (let c = 1; c <= 6; c++) {
        r.getCell(c).border = BORDER_THIN;
        r.getCell(c).font = { name: 'Calibri', size: 10.5 };
      }
    } else {
      for (const item of rows) {
        const refText = item.receipt_number
          ? `${item.receipt_number}${item.notes ? ` — ${item.notes}` : ''}`
          : item.notes || '-';
        const r = sheet.addRow([
          formatDateTimeWIB(item.created_at),
          ACTIVITY_LABELS[item.activity_type] ?? item.activity_type,
          refText,
          item.stock_before,
          item.quantity_change,
          item.stock_after,
        ]);
        r.height = 20;
        for (let c = 1; c <= 6; c++) {
          const cell = r.getCell(c);
          cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
          cell.border = BORDER_THIN;
          if (c >= 4) {
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            cell.numFmt = c === 5 ? '+#,##0;-#,##0;0' : '#,##0';
          }
        }
      }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const productSlug = card.product.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const fileName = `kartu-stok-${productSlug}-${fromDate}_sd_${toDate}.xlsx`;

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
