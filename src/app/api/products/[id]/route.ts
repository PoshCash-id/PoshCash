import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { Product } from '@/types/database';

interface UpdateProductBody {
  store_id?: string;
  name?: string;
  sku?: string | null;
  category_id?: string | null;
  category?: string;
  unit?: string;
  cost_price?: number;
  selling_price?: number;
  min_stock?: number;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as UpdateProductBody;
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

    const numericMinStock = Math.max(0, Math.floor(Number(body.min_stock ?? 5) || 0));
    const categoryId = body.category_id?.trim() || null;
    const categoryName = (body.category ?? '').trim() || 'Umum';
    const unit = (body.unit ?? '').trim() || 'pcs';
    const sku = body.sku?.trim() || null;

    const { data, error } = await supabase
      .from('products')
      .update({
        name,
        sku,
        category_id: categoryId,
        category: categoryName,
        unit,
        cost_price: costPrice,
        selling_price: sellingPrice,
        min_stock: numericMinStock,
      })
      .eq('id', id)
      .eq('store_id', storeId)
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Gagal memperbarui produk.' },
        { status: error?.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true, product: data as Product });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { error } = await supabase
      .from('products')
      .update({ is_active: false })
      .eq('id', id)
      .eq('store_id', storeId);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: error.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
