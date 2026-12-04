import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { BalanceSheetManager } from '@/components/finance/BalanceSheetManager';
import type { BalanceSheetReport } from '@/types/database';

function getTodayWib(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export default async function FinanceBalanceSheetPage() {
  const { store } = await requireStoreRole(['owner']);
  const supabase = await createClient();
  const asOfDate = getTodayWib();

  const { data, error } = await supabase.rpc('get_balance_sheet', {
    p_store_id: store.id,
    p_as_of_date: asOfDate,
  });

  const initialError =
    error?.code === 'PGRST202' || error?.code === '42P01'
      ? 'Fungsi Neraca belum tersedia. Silakan jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
      : error?.message ?? null;

  return (
    <BalanceSheetManager
      store={store}
      initialAsOfDate={asOfDate}
      initialReport={(data ?? null) as BalanceSheetReport | null}
      initialError={initialError}
    />
  );
}
