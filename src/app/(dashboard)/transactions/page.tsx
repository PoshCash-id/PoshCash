import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { TransactionsManager } from '@/components/transactions/TransactionsManager';

const DEFAULT_PAGE_SIZE = 15;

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

export default async function TransactionsPage() {
  const { store, role } = await requireStoreRole(['owner', 'kasir']);
  const supabase = await createClient();

  const initialToDate = getWibDateString(0);
  const initialFromDate = getWibDateString(-6);
  const fromIso = `${initialFromDate}T00:00:00+07:00`;
  const toIso = `${initialToDate}T23:59:59.999+07:00`;

  const [{ data: transactions, count }, { data: metricRows }] = await Promise.all([
    supabase
      .from('transactions')
      .select('*', { count: 'exact' })
      .eq('store_id', store.id)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .order('created_at', { ascending: false })
      .range(0, DEFAULT_PAGE_SIZE - 1),
    supabase
      .from('transactions')
      .select('status, total_amount')
      .eq('store_id', store.id)
      .gte('created_at', fromIso)
      .lte('created_at', toIso),
  ]);

  let netSales = 0;
  let completedCount = 0;
  let voidedCount = 0;

  for (const row of metricRows ?? []) {
    if (row.status === 'completed') {
      completedCount += 1;
      netSales += Number(row.total_amount || 0);
    } else if (row.status === 'voided') {
      voidedCount += 1;
    }
  }

  const totalCount = count ?? 0;

  return (
    <TransactionsManager
      store={store}
      role={role}
      initialFromDate={initialFromDate}
      initialToDate={initialToDate}
      initialTransactions={transactions ?? []}
      initialSummary={{
        netSales,
        completedCount,
        voidedCount,
      }}
      initialPagination={{
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / DEFAULT_PAGE_SIZE)),
      }}
    />
  );
}
