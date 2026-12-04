import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { BalanceSheetReport } from '@/types/database';

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const asOfDate = (searchParams.get('as_of') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
      return NextResponse.json({ error: 'Format tanggal Neraca tidak valid.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('get_balance_sheet', {
      p_store_id: storeId,
      p_as_of_date: asOfDate,
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi get_balance_sheet belum tersedia. Jalankan migrasi 015_finance_accounting_module.sql.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: error.code === '42501' ? 403 : 400 });
    }

    return NextResponse.json({ report: data as BalanceSheetReport });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
