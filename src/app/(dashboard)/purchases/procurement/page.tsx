import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { getBusinessProfile } from '@/lib/business-profile';
import type { Supplier } from '@/types/database';
import type {
  ProcurementOrder,
  ProcurementReceipt,
  ProcurementRequest,
  StockDistribution,
} from '@/types/enterprise';
import {
  ProcurementManager,
  type CatalogOption,
} from '@/components/procurement/ProcurementManager';

function getWibDateString(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export default async function ProcurementPage() {
  const { store, role, user, displayName } = await requireStoreRole(['owner', 'produksi']);
  const supabase = await createClient();
  const todayIso = getWibDateString();
  const isOwner = role === 'owner';
  const businessProfile = getBusinessProfile(store.business_type);

  const [
    { data: suppliers },
    { data: products },
    ingredientsRes,
    { data: requests, error: prErr },
    { data: distributions, error: distErr },
    poRes,
    grnRes,
  ] = await Promise.all([
    supabase
      .from('suppliers')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('products')
      .select('id, name, unit, cost_price')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true })
      .limit(1000),
    businessProfile.showRecipesAndMaterials
      ? supabase
          .from('ingredients')
          .select('id, name, base_unit, unit_cost')
          .eq('store_id', store.id)
          .eq('is_active', true)
          .order('name', { ascending: true })
          .limit(1000)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('procurement_requests')
      .select('*')
      .eq('store_id', store.id)
      .order('pr_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('stock_distributions')
      .select('*')
      .eq('store_id', store.id)
      .order('dist_date', { ascending: false })
      .order('created_at', { ascending: false }),
    isOwner
      ? supabase
          .from('procurement_orders')
          .select('*')
          .eq('store_id', store.id)
          .order('po_date', { ascending: false })
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    isOwner
      ? supabase
          .from('procurement_receipts')
          .select('*')
          .eq('store_id', store.id)
          .order('receipt_date', { ascending: false })
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const ingredients = ingredientsRes.data;
  const catalog: CatalogOption[] = [
    ...(businessProfile.showRecipesAndMaterials
      ? (
          (ingredients ?? []) as {
            id: string;
            name: string;
            base_unit?: string;
            unit_cost?: number;
          }[]
        ).map((ing) => ({
          id: ing.id,
          item_type: 'ingredient' as const,
          name: ing.name,
          unit: ing.base_unit || 'gr',
          unit_price: Number(ing.unit_cost || 0),
        }))
      : []),
    ...((products ?? []) as { id: string; name: string; unit?: string; cost_price?: number }[]).map(
      (prod) => ({
        id: prod.id,
        item_type: 'product' as const,
        name: prod.name,
        unit: prod.unit || 'pcs',
        unit_price: Number(prod.cost_price || 0),
      })
    ),
  ];

  const tableMissing =
    prErr?.code === '42P01' ||
    prErr?.code === 'PGRST205' ||
    distErr?.code === '42P01' ||
    distErr?.code === 'PGRST205' ||
    poRes.error?.code === '42P01' ||
    poRes.error?.code === 'PGRST205' ||
    grnRes.error?.code === '42P01' ||
    grnRes.error?.code === 'PGRST205';

  return (
    <ProcurementManager
      store={store}
      role={role}
      userEmail={user.email || displayName}
      todayIso={todayIso}
      suppliers={(suppliers ?? []) as Supplier[]}
      catalog={catalog}
      initialStorageMode={tableMissing ? 'local_fallback' : 'supabase'}
      initialRequests={tableMissing ? [] : ((requests ?? []) as ProcurementRequest[])}
      initialOrders={tableMissing ? [] : ((poRes.data ?? []) as ProcurementOrder[])}
      initialReceipts={tableMissing ? [] : ((grnRes.data ?? []) as ProcurementReceipt[])}
      initialDistributions={tableMissing ? [] : ((distributions ?? []) as StockDistribution[])}
    />
  );
}
