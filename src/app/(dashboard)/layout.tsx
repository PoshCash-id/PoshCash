import type { ReactNode } from 'react';
import { getActiveStoreContext } from '@/lib/store';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { SubscriptionLockedScreen } from '@/components/subscription/SubscriptionLockedScreen';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { store, user, role, displayName, access } = await getActiveStoreContext();

  // Full Lock: blokir seluruh rute operasional (/pos, /online-orders, /products, /finance, /settings, dll.)
  // bila masa trial 14 hari atau paket berlangganan telah berakhir / ditangguhkan.
  if (!access.isValid) {
    return (
      <SubscriptionLockedScreen
        key={store.id}
        store={store}
        userEmail={user.email}
        displayName={displayName}
        role={role}
        access={access}
      />
    );
  }

  return (
    <DashboardShell
      key={store.id}
      storeId={store.id}
      storeName={store.name}
      userEmail={user.email}
      displayName={displayName}
      role={role}
      businessType={store.business_type}
      access={access}
    >
      {children}
    </DashboardShell>
  );
}
