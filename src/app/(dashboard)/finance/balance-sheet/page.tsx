import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { getPreviousIsoDate } from '@/lib/finance-pnl';
import { enrichBalanceSheetReport } from '@/lib/finance-auto-journal';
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
  const fromDate = `${asOfDate.slice(0, 8)}01`;
  const openingDate = getPreviousIsoDate(fromDate);

  const [
    { data: closingData, error: closingError },
    { data: openingData, error: openingError },
  ] = await Promise.all([
    supabase.rpc('get_balance_sheet', {
      p_store_id: store.id,
      p_as_of_date: asOfDate,
    }),
    supabase.rpc('get_balance_sheet', {
      p_store_id: store.id,
      p_as_of_date: openingDate,
    }),
  ]);

  const [enrichedClosing, enrichedOpening] = await Promise.all([
    closingError
      ? Promise.resolve(null)
      : enrichBalanceSheetReport(
          supabase,
          store.id,
          asOfDate,
          (closingData ?? null) as BalanceSheetReport | null
        ),
    openingError
      ? Promise.resolve(null)
      : enrichBalanceSheetReport(
          supabase,
          store.id,
          openingDate,
          (openingData ?? null) as BalanceSheetReport | null
        ),
  ]);

  const initialError =
    closingError?.code === 'PGRST202' || closingError?.code === '42P01'
      ? 'Fungsi Neraca belum tersedia. Silakan jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
      : closingError?.message ?? null;

  return (
    <BalanceSheetManager
      store={store}
      initialFromDate={fromDate}
      initialAsOfDate={asOfDate}
      initialOpeningDate={openingDate}
      initialReport={enrichedClosing}
      initialOpeningReport={enrichedOpening}
      initialError={initialError}
    />
  );
}
