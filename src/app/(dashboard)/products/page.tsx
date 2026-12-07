import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { ProductsManager } from '@/components/products/ProductsManager';

export default async function ProductsPage() {
  const { store, role, user } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const [{ data: categories }, { data: products }] = await Promise.all([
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
      .order('created_at', { ascending: false }),
  ]);

  return (
    <ProductsManager
      storeId={store.id}
      userId={user.id}
      role={role}
      businessType={store.business_type}
      initialCategories={categories ?? []}
      initialProducts={products ?? []}
    />
  );
}
