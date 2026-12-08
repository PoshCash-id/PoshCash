import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { TeamManager } from '@/components/team/TeamManager';
import type { TeamMemberItem } from '@/types/database';

export default async function TeamPage() {
  const { store, user } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('list_store_team_members', {
    p_store_id: store.id,
  });

  const initialError =
    error?.code === 'PGRST202'
      ? 'Fungsi database manajemen tim belum tersedia. Silakan jalankan migrasi 012_rbac_team_accounts.sql di Supabase SQL Editor.'
      : error?.message ?? null;

  const initialMembers = Array.isArray(data) ? (data as TeamMemberItem[]) : [];
  const canCreateDirectAccount = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  return (
    <TeamManager
      storeId={store.id}
      storeName={store.name}
      businessType={store.business_type}
      currentUserId={user.id}
      initialMembers={initialMembers}
      canCreateDirectAccount={canCreateDirectAccount}
      initialError={initialError}
    />
  );
}
