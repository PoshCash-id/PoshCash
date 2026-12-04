import type { ReactNode } from 'react';
import { getActiveStoreContext } from '@/lib/store';
import { DashboardShell } from '@/components/layout/DashboardShell';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { store, user, role } = await getActiveStoreContext();

  return (
    <DashboardShell
      storeId={store.id}
      storeName={store.name}
      userEmail={user.email}
      role={role}
    >
      {children}
    </DashboardShell>
  );
}
