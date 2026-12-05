import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { buildStandardExcelWorkbook, type ExcelSheetSpec } from '@/lib/excel-export';

export const runtime = 'nodejs';

interface ExportSheetPayload {
  store_id?: string;
  filename?: string;
  creator?: string;
  sheets?: ExcelSheetSpec[];
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as ExportSheetPayload;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    if (!Array.isArray(body.sheets) || body.sheets.length === 0) {
      return NextResponse.json(
        { error: 'Daftar sheet untuk ekspor Excel tidak valid.' },
        { status: 400 }
      );
    }

    const buffer = await buildStandardExcelWorkbook({
      creator: body.creator || 'PoshCash · by AlTech05',
      sheets: body.sheets.slice(0, 10),
    });

    const safeFileName = (body.filename || 'rekap-poshcash.xlsx')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const finalName = safeFileName.endsWith('.xlsx') ? safeFileName : `${safeFileName}.xlsx`;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${finalName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal membuat file Excel.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
