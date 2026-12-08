import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { fetchJournalPnlLines } from '@/lib/finance-pnl';
import type { FinanceSummary } from '@/types/database';

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const EMPTY_SUMMARY: FinanceSummary = {
  completed_transactions: 0,
  net_sales: 0,
  total_tax: 0,
  total_discount: 0,
  total_cogs: 0,
  gross_profit: 0,
  total_expenses: 0,
  expense_count: 0,
  net_profit: 0,
  expenses_by_category: [],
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

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();
    const category = (searchParams.get('category') ?? 'all').trim();
    const search = (searchParams.get('search') ?? '').trim();
    const allExpenses = searchParams.get('all_expenses') === '1';
    const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = Math.min(
      50,
      Math.max(5, Number.parseInt(searchParams.get('pageSize') ?? '15', 10) || 15)
    );

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
      return NextResponse.json({ error: 'Rentang tanggal tidak valid.' }, { status: 400 });
    }

    // Mode cepat untuk ekspor Excel penuh seluruh pengeluaran periode aktif (maks 5000 baris)
    if (allExpenses) {
      const { data: fullExpenses, error: fullExpErr } = await supabase
        .from('expenses')
        .select('*')
        .eq('store_id', storeId)
        .gte('expense_date', fromDate)
        .lte('expense_date', toDate)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(5000);

      if (fullExpErr) {
        return NextResponse.json({ error: fullExpErr.message }, { status: 400 });
      }
      return NextResponse.json({ expenses: fullExpenses ?? [] });
    }

    // 1. Query terpaginasi untuk riwayat pengeluaran
    let expensesQuery = supabase
      .from('expenses')
      .select('*', { count: 'exact' })
      .eq('store_id', storeId)
      .gte('expense_date', fromDate)
      .lte('expense_date', toDate)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (category && category !== 'all') {
      expensesQuery = expensesQuery.eq('category', category);
    }

    if (search) {
      expensesQuery = expensesQuery.or(
        `description.ilike.%${search}%,category.ilike.%${search}%`
      );
    }

    const rangeFrom = (page - 1) * pageSize;
    const rangeTo = rangeFrom + pageSize - 1;
    expensesQuery = expensesQuery.range(rangeFrom, rangeTo);

    // 2. Jalankan agregasi Laba Rugi (RPC) + list pengeluaran + mutasi jurnal L/R paralel
    const [
      { data: summaryData, error: summaryError },
      { data: expenses, count, error: expensesError },
      journalPnlLines,
    ] = await Promise.all([
      supabase.rpc('get_finance_summary', {
        p_store_id: storeId,
        p_from_date: fromDate,
        p_to_date: toDate,
      }),
      expensesQuery,
      fetchJournalPnlLines(supabase, storeId, fromDate, toDate),
    ]);

    if (summaryError) {
      const msg =
        summaryError.code === 'PGRST202'
          ? 'Fungsi database get_finance_summary belum tersedia. Silakan jalankan 007_expenses_and_finance_rpc.sql di Supabase SQL Editor.'
          : summaryError.message;
      return NextResponse.json({ error: msg }, { status: summaryError.code === '42501' ? 403 : 400 });
    }

    if (expensesError) {
      return NextResponse.json({ error: expensesError.message }, { status: 400 });
    }

    const totalCount = count ?? 0;

    return NextResponse.json({
      summary: summaryData ?? EMPTY_SUMMARY,
      expenses: expenses ?? [],
      journalPnlLines,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
