import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { CashFlowManager } from '@/components/finance/CashFlowManager';
import type { CashFlowReport } from '@/types/database';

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

export default async function FinanceCashFlowPage() {
  const { store } = await requireStoreRole(['owner']);
  const supabase = await createClient();
  const toDate = getTodayWib();
  const fromDate = `${toDate.slice(0, 8)}01`;

  const { data, error } = await supabase.rpc('get_cash_flow_report', {
    p_store_id: store.id,
    p_from_date: fromDate,
    p_to_date: toDate,
  });

  const initialError =
    error?.code === 'PGRST202' || error?.code === '42P01'
      ? 'Fungsi Arus Kas belum tersedia. Silakan jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
      : error?.message ?? null;

  return (
    <CashFlowManager
      store={store}
      initialFromDate={fromDate}
      initialToDate={toDate}
      initialReport={(data ?? null) as CashFlowReport | null}
      initialError={initialError}
    />
  );
}
