import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { CoaManager } from '@/components/finance/CoaManager';
import type { FinanceAccount } from '@/types/database';

export default async function FinanceAccountsPage() {
  const { store } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  let { data: accounts, error: accErr } = await supabase
    .from('finance_accounts')
    .select('*')
    .eq('store_id', store.id)
    .order('code', { ascending: true });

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
        .order('code', { ascending: true });
      accounts = refreshed.data;
      accErr = refreshed.error;
    }
  }

  const anyErr = seedErr || accErr;
  const initialError =
    anyErr?.code === 'PGRST202' || anyErr?.code === '42P01'
      ? 'Tabel Daftar Akun (COA) belum tersedia. Silakan jalankan migrasi 015 & 016 di Supabase SQL Editor.'
      : anyErr?.message ?? null;

  return (
    <CoaManager
      store={store}
      initialAccounts={(accounts ?? []) as FinanceAccount[]}
      initialError={initialError}
    />
  );
}
