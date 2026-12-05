import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { fetchJournalPnlLines } from '@/lib/finance-pnl';
import type { FinanceSummary } from '@/types/database';
import { FinanceManager } from '@/components/finance/FinanceManager';

const DEFAULT_PAGE_SIZE = 15;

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

export default async function FinancePage() {
  const { store, role } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const initialToDate = getWibDateString(0);
  const initialFromDate = `${initialToDate.slice(0, 8)}01`;

  const [
    { data: summaryData, error: summaryError },
    { data: expenses, count, error: expensesError },
    journalPnlLines,
  ] = await Promise.all([
    supabase.rpc('get_finance_summary', {
      p_store_id: store.id,
      p_from_date: initialFromDate,
      p_to_date: initialToDate,
    }),
    supabase
      .from('expenses')
      .select('*', { count: 'exact' })
      .eq('store_id', store.id)
      .gte('expense_date', initialFromDate)
      .lte('expense_date', initialToDate)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(0, DEFAULT_PAGE_SIZE - 1),
    fetchJournalPnlLines(supabase, store.id, initialFromDate, initialToDate),
  ]);

  let setupError: string | null = null;
  if (summaryError?.code === 'PGRST202' || expensesError?.code === '42P01') {
    setupError =
      'Tabel expenses atau fungsi get_finance_summary belum tersedia. Silakan jalankan migrasi 007_expenses_and_finance_rpc.sql di Supabase SQL Editor.';
  } else if (summaryError || expensesError) {
    setupError = summaryError?.message || expensesError?.message || null;
  }

  const totalCount = count ?? 0;

  return (
    <FinanceManager
      store={store}
      role={role}
      initialFromDate={initialFromDate}
      initialToDate={initialToDate}
      initialSummary={summaryData ?? EMPTY_SUMMARY}
      initialExpenses={expenses ?? []}
      initialJournalPnlLines={journalPnlLines}
      initialPagination={{
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / DEFAULT_PAGE_SIZE)),
      }}
      initialSetupError={setupError}
    />
  );
}
