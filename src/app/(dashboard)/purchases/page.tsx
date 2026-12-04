import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { PurchasesManager } from '@/components/purchases/PurchasesManager';

const DEFAULT_PAGE_SIZE = 15;

function getWibDateString(offsetDays = 0): string {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export default async function PurchasesPage() {
  const { store, role } = await requireStoreRole(['owner']);
  const supabase = await createClient();

  const initialToDate = getWibDateString(0);
  const initialFromDate = getWibDateString(-29);

  const [
    { data: suppliers, error: supError },
    { data: products },
    { data: ingredients },
    { data: purchases, count, error: purError },
    { data: metricRows },
  ] = await Promise.all([
    supabase
      .from('suppliers')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('products')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('ingredients')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('purchases')
      .select('*', { count: 'exact' })
      .eq('store_id', store.id)
      .gte('purchase_date', initialFromDate)
      .lte('purchase_date', initialToDate)
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(0, DEFAULT_PAGE_SIZE - 1),
    supabase
      .from('purchases')
      .select('status, total_amount, paid_amount, remaining_amount')
      .eq('store_id', store.id)
      .gte('purchase_date', initialFromDate)
      .lte('purchase_date', initialToDate),
  ]);

  let setupError: string | null = null;
  if (supError?.code === '42P01' || purError?.code === '42P01') {
    setupError =
      'Tabel suppliers/purchases belum tersedia. Silakan jalankan migrasi 009_purchases_and_suppliers.sql di Supabase SQL Editor.';
  } else if (supError || purError) {
    setupError = supError?.message || purError?.message || null;
  }

  let totalPurchases = 0;
  let totalPaid = 0;
  let totalRemaining = 0;
  let completedCount = 0;

  for (const row of metricRows ?? []) {
    if (row.status === 'completed') {
      completedCount += 1;
      totalPurchases += Number(row.total_amount || 0);
      totalPaid += Number(row.paid_amount || 0);
      totalRemaining += Number(row.remaining_amount || 0);
    }
  }

  const totalCount = count ?? 0;

  return (
    <PurchasesManager
      store={store}
      role={role}
      initialSuppliers={suppliers ?? []}
      initialProducts={products ?? []}
      initialIngredients={ingredients ?? []}
      initialFromDate={initialFromDate}
      initialToDate={initialToDate}
      initialPurchases={purchases ?? []}
      initialSummary={{
        totalPurchases,
        totalPaid,
        totalRemaining,
        completedCount,
      }}
      initialPagination={{
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / DEFAULT_PAGE_SIZE)),
      }}
      initialError={setupError}
    />
  );
}
