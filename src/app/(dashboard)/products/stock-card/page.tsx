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
  const [{ store, role }, resolvedParams, supabase] = await Promise.all([
    requireStoreRole(['owner', 'produksi']),
    searchParams,
    createClient(),
  ]);

  const requestedId = resolvedParams.product?.trim() || null;
  const initialToDate = getWibDateString(0);
  const initialFromDate = getWibDateString(-29);

  let initialSummary: StockCardSummary | null = null;
  let initialRows: StockCardRow[] = [];
  let initialError: string | null = null;

  const productsPromise = supabase
    .from('products')
    .select('*')
    .eq('store_id', store.id)
    .eq('is_active', true)
    .order('name', { ascending: true });

  // Bila parameter ?product sudah ada di URL, jalankan fetch daftar produk & RPC kartu stok secara paralel
  let productsData: Awaited<typeof productsPromise>['data'] = null;
  let prefetchedCard: {
    data: { summary: StockCardSummary; rows: StockCardRow[] } | null;
    error: { code?: string; message: string } | null;
  } | null = null;

  if (requestedId) {
    const [prodRes, cardRes] = await Promise.all([
      productsPromise,
      supabase.rpc('get_stock_card', {
        p_store_id: store.id,
        p_product_id: requestedId,
        p_from_date: initialFromDate,
        p_to_date: initialToDate,
        p_mutation_type: 'all',
        p_limit: DEFAULT_PAGE_SIZE,
        p_offset: 0,
      }),
    ]);
    productsData = prodRes.data;
    prefetchedCard = {
      data: cardRes.data as { summary: StockCardSummary; rows: StockCardRow[] } | null,
      error: cardRes.error,
    };
  } else {
    const prodRes = await productsPromise;
    productsData = prodRes.data;
  }

  const products = productsData ?? [];
  const matchedRequested = requestedId ? products.find((p) => p.id === requestedId) : null;
  const initialProduct = matchedRequested ?? products[0] ?? null;

  if (initialProduct) {
    const cardResult =
      matchedRequested && prefetchedCard
        ? prefetchedCard
        : await supabase.rpc('get_stock_card', {
            p_store_id: store.id,
            p_product_id: initialProduct.id,
            p_from_date: initialFromDate,
            p_to_date: initialToDate,
            p_mutation_type: 'all',
            p_limit: DEFAULT_PAGE_SIZE,
            p_offset: 0,
          });

    if (cardResult.error) {
      initialError =
        cardResult.error.code === 'PGRST202'
          ? 'Fungsi database get_stock_card belum tersedia. Silakan jalankan migrasi 008_stock_card_and_opname.sql di Supabase SQL Editor.'
          : cardResult.error.message;
    } else if (cardResult.data) {
      initialSummary = cardResult.data.summary;
      initialRows = cardResult.data.rows ?? [];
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
