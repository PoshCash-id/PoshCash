import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { CoaManager } from '@/components/finance/CoaManager';
import type { FinanceAccount } from '@/types/database';

export default async function FinanceAccountsPage() {
  const { store } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const { error: seedErr } = await supabase.rpc('seed_default_finance_accounts', {
    p_store_id: store.id,
  });

  const { data: accounts, error: accErr } = await supabase
    .from('finance_accounts')
    .select('*')
    .eq('store_id', store.id)
    .order('code', { ascending: true });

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
