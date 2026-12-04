import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import { IngredientsManager } from '@/components/ingredients/IngredientsManager';

export default async function IngredientsPage() {
  const { store, role, displayName, user } = await requireStoreRole(['owner', 'produksi']);
  const supabase = await createClient();

  // Sengaja TIDAK mengambil selling_price dari tabel products agar harga jual & margin tidak tampil di modul Bahan Baku & Resep
  const [
    { data: ingredients, error: ingError },
    { data: products, error: prodError },
    { data: recipes, error: recipeError },
  ] = await Promise.all([
    supabase
      .from('ingredients')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('products')
      .select('id, store_id, name, sku, category, unit, cost_price, stock, min_stock')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('product_recipes')
      .select('*')
      .eq('store_id', store.id)
      .order('created_at', { ascending: true }),
  ]);

  let initialError: string | null = null;
  if (ingError?.code === '42P01') {
    initialError =
      'Tabel ingredients belum tersedia. Silakan jalankan migrasi 010_ingredients_and_purchase_support.sql di Supabase SQL Editor.';
  } else if (recipeError?.code === '42P01') {
    initialError =
      'Tabel product_recipes belum tersedia. Silakan jalankan migrasi 011_product_recipes_and_production.sql di Supabase SQL Editor.';
  } else {
    initialError = ingError?.message ?? prodError?.message ?? recipeError?.message ?? null;
  }

  return (
    <IngredientsManager
      store={store}
      actorName={displayName || user.email}
      role={role}
      initialIngredients={ingredients ?? []}
      initialProducts={products ?? []}
      initialRecipes={recipes ?? []}
      initialError={initialError}
    />
  );
}
