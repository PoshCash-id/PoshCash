import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { GeneralLedgerReport } from '@/types/database';

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const accountId = (searchParams.get('account_id') ?? '').trim();
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (!accountId || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      return NextResponse.json(
        { error: 'Parameter akun dan rentang tanggal wajib valid.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('get_general_ledger', {
      p_store_id: storeId,
      p_account_id: accountId,
      p_from_date: fromDate,
      p_to_date: toDate,
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi get_general_ledger belum tersedia. Jalankan migrasi 015_finance_accounting_module.sql.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: error.code === '42501' ? 403 : 400 });
    }

    return NextResponse.json({ report: data as GeneralLedgerReport });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
