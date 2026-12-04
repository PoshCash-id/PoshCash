import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { GeneralLedgerManager } from '@/components/finance/GeneralLedgerManager';
import type { FinanceAccount, GeneralLedgerReport } from '@/types/database';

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

export default async function FinanceLedgerPage() {
  const { store } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const toDate = getTodayWib();
  const fromDate = `${toDate.slice(0, 8)}01`;

  let { data: accountsData, error: accErr } = await supabase
    .from('finance_accounts')
    .select('*')
    .eq('store_id', store.id)
    .eq('is_active', true)
    .order('code', { ascending: true });

  let seedErr: { code?: string; message?: string } | null = null;
  const needsSeed =
    !accErr &&
    (!accountsData ||
      accountsData.length === 0 ||
      !accountsData.some((acc) => acc.code === '1000'));

  if (needsSeed) {
    const { error } = await supabase.rpc('seed_default_finance_accounts', {
      p_store_id: store.id,
    });
    seedErr = error;
    if (!error) {
      const refreshed = await supabase
        .from('finance_accounts')
        .select('*')
        .eq('store_id', store.id)
        .eq('is_active', true)
        .order('code', { ascending: true });
      accountsData = refreshed.data;
      accErr = refreshed.error;
    }
  }

  const accounts = ((accountsData ?? []) as FinanceAccount[]).filter(
    (acc) => acc.is_postable !== false
  );
  const defaultAccountId = accounts[0]?.id ?? '';

  let initialReport: GeneralLedgerReport | null = null;
  let ledgerErr: { code?: string; message?: string } | null = null;

  if (defaultAccountId) {
    const { data, error } = await supabase.rpc('get_general_ledger', {
      p_store_id: store.id,
      p_account_id: defaultAccountId,
      p_from_date: fromDate,
      p_to_date: toDate,
    });
    if (data) initialReport = data as GeneralLedgerReport;
    if (error) ledgerErr = error;
  }

  const anyErr = seedErr || accErr || ledgerErr;
  const initialError =
    anyErr?.code === 'PGRST202' || anyErr?.code === '42P01'
      ? 'Tabel/RPC Buku Besar belum tersedia. Silakan jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
      : anyErr?.message ?? null;

  return (
    <GeneralLedgerManager
      store={store}
      initialAccounts={accounts}
      initialFromDate={fromDate}
      initialToDate={toDate}
      initialAccountId={defaultAccountId}
      initialReport={initialReport}
      initialError={initialError}
    />
  );
}
