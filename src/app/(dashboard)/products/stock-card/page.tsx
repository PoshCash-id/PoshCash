import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { StockCardManager } from '@/components/products/StockCardManager';
import type { StockCardRow, StockCardSummary } from '@/types/database';

const DEFAULT_PAGE_SIZE = 25;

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

export default async function StockCardPage({
  searchParams,
}: {
  searchParams: Promise<{ product?: string }>;
}) {
  const { store, role } = await requireStoreRole(['owner', 'produksi']);
  const supabase = await createClient();
  const resolvedParams = await searchParams;

  const { data: productsData } = await supabase
    .from('products')
    .select('*')
    .eq('store_id', store.id)
    .eq('is_active', true)
    .order('name', { ascending: true });

  const products = productsData ?? [];
  const requestedId = resolvedParams.product;
  const initialProduct =
    products.find((p) => p.id === requestedId) ?? products[0] ?? null;

  const initialToDate = getWibDateString(0);
  const initialFromDate = getWibDateString(-29);

  let initialSummary: StockCardSummary | null = null;
  let initialRows: StockCardRow[] = [];
  let initialError: string | null = null;

  if (initialProduct) {
    const { data, error } = await supabase.rpc('get_stock_card', {
      p_store_id: store.id,
      p_product_id: initialProduct.id,
      p_from_date: initialFromDate,
      p_to_date: initialToDate,
      p_mutation_type: 'all',
      p_limit: DEFAULT_PAGE_SIZE,
      p_offset: 0,
    });

    if (error) {
      initialError =
        error.code === 'PGRST202'
          ? 'Fungsi database get_stock_card belum tersedia. Silakan jalankan migrasi 008_stock_card_and_opname.sql di Supabase SQL Editor.'
          : error.message;
    } else if (data) {
      initialSummary = data.summary;
      initialRows = data.rows ?? [];
    }
  }

  const totalCount = initialSummary?.total_mutations ?? 0;

  return (
    <StockCardManager
      store={store}
      role={role}
      products={products}
      initialProductId={initialProduct?.id ?? null}
      initialFromDate={initialFromDate}
      initialToDate={initialToDate}
      initialSummary={initialSummary}
      initialRows={initialRows}
      initialPagination={{
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / DEFAULT_PAGE_SIZE)),
      }}
      initialError={initialError}
    />
  );
}
