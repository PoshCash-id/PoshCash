import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { fetchStoreBillingSummary } from '@/lib/subscription-server';
import { StoreSettingsManager } from '@/components/settings/StoreSettingsManager';

export default async function SettingsPage() {
  const [{ store, user, displayName, access }, supabase] = await Promise.all([
    requireStoreRole(['owner']),
    createClient(),
  ]);

  const billingSummary = await fetchStoreBillingSummary(supabase, store);

  return (
    <StoreSettingsManager
      initialStore={store}
      ownerEmail={user.email}
      ownerDisplayName={displayName}
      access={access}
      billingSummary={billingSummary}
    />
  );
}
