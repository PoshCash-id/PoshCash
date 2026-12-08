import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { Product } from '@/types/database';

interface CreateProductBody {
  store_id?: string;
  name?: string;
  sku?: string | null;
  category_id?: string | null;
  category?: string;
  unit?: string;
  cost_price?: number;
  selling_price?: number;
  stock?: number;
  min_stock?: number;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as CreateProductBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const name = (body.name ?? '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Nama produk wajib diisi.' }, { status: 400 });
    }

    const costPrice = Number(body.cost_price ?? 0);
    const sellingPrice = Number(body.selling_price ?? 0);
    if (
      !Number.isFinite(costPrice) ||
      !Number.isFinite(sellingPrice) ||
      costPrice < 0 ||
      sellingPrice < 0
    ) {
      return NextResponse.json(
        { error: 'Harga jual dan harga modal tidak boleh negatif.' },
        { status: 400 }
      );
    }

    const numericStock = Math.max(0, Math.floor(Number(body.stock ?? 0) || 0));
    const numericMinStock = Math.max(0, Math.floor(Number(body.min_stock ?? 5) || 0));
    const categoryId = body.category_id?.trim() || null;
    const categoryName = (body.category ?? '').trim() || 'Umum';
    const unit = (body.unit ?? '').trim() || 'pcs';
    const sku = body.sku?.trim() || null;

    const { data, error } = await supabase
      .from('products')
      .insert({
        store_id: storeId,
        name,
        sku,
        category_id: categoryId,
        category: categoryName,
        unit,
        cost_price: costPrice,
        selling_price: sellingPrice,
        stock: numericStock,
        min_stock: numericMinStock,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Gagal menyimpan produk baru.' },
        { status: error?.code === '42501' ? 403 : 400 }
      );
    }

    if (numericStock > 0) {
      await supabase.from('stock_logs').insert({
        store_id: storeId,
        product_id: data.id,
        change_type: 'initial',
        quantity_change: numericStock,
        stock_before: 0,
        stock_after: numericStock,
        notes: 'Stok awal produk baru',
        created_by: auth.userId,
      });
    }

    return NextResponse.json({ ok: true, product: data as Product }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
