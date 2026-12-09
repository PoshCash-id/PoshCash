import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { OnlineOrdersManager } from '@/components/online-orders/OnlineOrdersManager';
import type { OnlineOrder, Product } from '@/types/database';

export default async function OnlineOrdersPage() {
  const { store, role, displayName } = await requireStoreRole(['owner', 'kasir']);
  const supabase = await createClient();

  const [{ data: orders, error: orderErr }, { data: products, error: prodErr }] =
    await Promise.all([
      supabase
        .from('online_orders')
        .select('*')
        .eq('store_id', store.id)
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('products')
        .select('*')
        .eq('store_id', store.id)
        .eq('is_active', true)
        .order('name', { ascending: true }),
    ]);

  const anyErr = orderErr || prodErr;
  const initialError =
    anyErr?.code === '42P01'
      ? 'Tabel online_orders belum tersedia. Silakan jalankan migrasi 017_online_orders_and_webhooks.sql di Supabase SQL Editor.'
      : anyErr?.message ?? null;

  const safeOrders = ((orders ?? []) as OnlineOrder[]).map((ord) => ({
    ...ord,
    raw_payload: null,
  }));
  const safeProducts = ((products ?? []) as Product[]).map((p) =>
    role === 'owner' ? p : { ...p, cost_price: 0 }
  );

  return (
    <OnlineOrdersManager
      store={store}
      role={role}
      cashierName={displayName}
      initialOrders={safeOrders}
      initialProducts={safeProducts}
      initialError={initialError}
    />
  );
}
