import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { PosTerminal } from '@/components/pos/PosTerminal';
import type { CashierShift, OpenBill, ProductOption } from '@/types/database';

export default async function PosPage() {
  const { store, user, role, displayName } = await requireStoreRole(['owner', 'kasir']);
  const supabase = await createClient();

  const [
    { data: categories },
    { data: products },
    { data: options },
    { data: openBills },
    { data: activeShift },
  ] = await Promise.all([
    supabase
      .from('categories')
      .select('*')
      .eq('store_id', store.id)
      .order('name', { ascending: true }),
    supabase
      .from('products')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('product_options')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('open_bills')
      .select('*')
      .eq('store_id', store.id)
      .eq('status', 'open')
      .order('updated_at', { ascending: false }),
    supabase
      .from('cashier_shifts')
      .select('*')
      .eq('store_id', store.id)
      .eq('cashier_id', user.id)
      .eq('status', 'open')
      .maybeSingle(),
  ]);

  const isOwner = role === 'owner';
  const safeProducts = (products ?? []).map((p) => (isOwner ? p : { ...p, cost_price: 0 }));

  return (
    <PosTerminal
      store={store}
      isOwner={isOwner}
      cashierName={displayName}
      initialCategories={categories ?? []}
      initialProducts={safeProducts}
      initialProductOptions={(options ?? []) as ProductOption[]}
      initialOpenBills={(openBills ?? []) as OpenBill[]}
      initialActiveShift={(activeShift ?? null) as CashierShift | null}
    />
  );
}
