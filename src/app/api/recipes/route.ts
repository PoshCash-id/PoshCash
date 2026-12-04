import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { RecipeItemInput } from '@/types/database';

interface SaveRecipeBody {
  store_id?: string;
  product_id?: string;
  items?: RecipeItemInput[];
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    // Sengaja TIDAK mengambil selling_price agar harga jual & margin tidak terekspos di modul resep
    const [{ data: products, error: prodErr }, { data: ingredients, error: ingErr }, { data: recipes, error: recErr }] =
      await Promise.all([
        supabase
          .from('products')
          .select('id, store_id, name, sku, category, unit, cost_price, stock, min_stock')
          .eq('store_id', storeId)
          .eq('is_active', true)
          .order('name', { ascending: true }),
        supabase
          .from('ingredients')
          .select('*')
          .eq('store_id', storeId)
          .eq('is_active', true)
          .order('name', { ascending: true }),
        supabase
          .from('product_recipes')
          .select('*')
          .eq('store_id', storeId)
          .order('created_at', { ascending: true }),
      ]);

    if (prodErr || ingErr || recErr) {
      const err = prodErr || ingErr || recErr;
      return NextResponse.json({ error: err?.message || 'Gagal memuat data resep.' }, { status: 400 });
    }

    return NextResponse.json({
      products: products ?? [],
      ingredients: ingredients ?? [],
      recipes: recipes ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as SaveRecipeBody;
    const storeId = (body.store_id ?? '').trim();
    const productId = (body.product_id ?? '').trim();
    const items = body.items ?? [];

    if (!storeId || !productId) {
      return NextResponse.json({ error: 'ID toko dan produk wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    if (!Array.isArray(items)) {
      return NextResponse.json({ error: 'Daftar bahan resep tidak valid.' }, { status: 400 });
    }

    const sanitizedItems: RecipeItemInput[] = items.map((item) => ({
      ingredient_id: String(item.ingredient_id),
      qty_per_unit: Number(item.qty_per_unit) || 0,
      notes: item.notes?.trim() || null,
    }));

    const { data, error } = await supabase.rpc('save_product_recipe', {
      p_store_id: storeId,
      p_product_id: productId,
      p_items: sanitizedItems,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database save_product_recipe belum tersedia. Jalankan 011_product_recipes_and_production.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status });
    }

    return NextResponse.json({ ok: true, data }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
