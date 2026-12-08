import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { getPreviousIsoDate } from '@/lib/finance-pnl';
import { enrichBalanceSheetReport } from '@/lib/finance-auto-journal';
import type { BalanceSheetReport } from '@/types/database';

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const asOfDate = (searchParams.get('as_of') ?? '').trim();
    const rawFromDate = (searchParams.get('from') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
      return NextResponse.json({ error: 'Format tanggal Neraca tidak valid.' }, { status: 400 });
    }

    const fromDate =
      /^\d{4}-\d{2}-\d{2}$/.test(rawFromDate) && rawFromDate <= asOfDate
        ? rawFromDate
        : `${asOfDate.slice(0, 8)}01`;
    const openingDate = getPreviousIsoDate(fromDate);

    const [
      { data: closingData, error: closingError },
      { data: openingData, error: openingError },
    ] = await Promise.all([
      supabase.rpc('get_balance_sheet', {
        p_store_id: storeId,
        p_as_of_date: asOfDate,
      }),
      supabase.rpc('get_balance_sheet', {
        p_store_id: storeId,
        p_as_of_date: openingDate,
      }),
    ]);

    if (closingError) {
      const msg =
        closingError.code === 'PGRST202'
          ? 'Fungsi get_balance_sheet belum tersedia. Jalankan migrasi 015_finance_accounting_module.sql.'
          : closingError.message;
      return NextResponse.json(
        { error: msg },
        { status: closingError.code === '42501' ? 403 : 400 }
      );
    }

    const [enrichedClosing, enrichedOpening] = await Promise.all([
      enrichBalanceSheetReport(
        supabase,
        storeId,
        asOfDate,
        (closingData ?? null) as BalanceSheetReport | null
      ),
      openingError
        ? Promise.resolve(null)
        : enrichBalanceSheetReport(
            supabase,
            storeId,
            openingDate,
            (openingData ?? null) as BalanceSheetReport | null
          ),
    ]);

    return NextResponse.json({
      report: enrichedClosing as BalanceSheetReport,
      openingReport: enrichedOpening,
      fromDate,
      openingDate,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
