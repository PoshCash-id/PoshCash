import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { ManualJournalsManager } from '@/components/finance/ManualJournalsManager';
import type { FinanceAccount, ManualJournal, ManualJournalLine } from '@/types/database';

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

export default async function FinanceJournalsPage() {
  const { store } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const [
    accountsRes,
    { data: journals, error: jErr },
    { data: lines, error: lErr },
  ] = await Promise.all([
    supabase
      .from('finance_accounts')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('code', { ascending: true }),
    supabase
      .from('manual_journals')
      .select('*')
      .eq('store_id', store.id)
      .order('journal_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('manual_journal_lines')
      .select('*')
      .eq('store_id', store.id)
      .order('created_at', { ascending: true }),
  ]);

  let accounts = accountsRes.data;
  let accErr = accountsRes.error;

  let seedErr: { code?: string; message?: string } | null = null;
  const needsSeed =
    !accErr &&
    (!accounts || accounts.length === 0 || !accounts.some((acc) => acc.code === '1000'));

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
      accounts = refreshed.data;
      accErr = refreshed.error;
    }
  }

  const anyErr = seedErr || accErr || jErr || lErr;
  const initialError =
    anyErr?.code === 'PGRST202' || anyErr?.code === '42P01'
      ? 'Tabel modul Keuangan belum tersedia. Silakan jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
      : anyErr?.message ?? null;

  return (
    <ManualJournalsManager
      store={store}
      defaultDate={getTodayWib()}
      initialAccounts={(accounts ?? []) as FinanceAccount[]}
      initialJournals={(journals ?? []) as ManualJournal[]}
      initialLines={(lines ?? []) as ManualJournalLine[]}
      initialError={initialError}
    />
  );
}
