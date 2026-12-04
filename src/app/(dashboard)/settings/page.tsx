import { requireStoreRole } from '@/lib/store';
import { StoreSettingsManager } from '@/components/settings/StoreSettingsManager';

export default async function SettingsPage() {
  const { store, user } = await requireStoreRole(['owner']);

  return <StoreSettingsManager initialStore={store} ownerEmail={user.email} />;
}
