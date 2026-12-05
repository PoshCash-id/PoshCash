import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface QuickProductBody {
  store_id?: string;
  name?: string;
  unit?: string;
  category?: string;
}

/**
 * Membuat menu/produk baru dari panel Resep tanpa meminta atau menampilkan harga jual/margin.
 * Harga jual diset 0 terlebih dahulu agar Owner dapat mengaturnya nanti di halaman Produk & Stok.
 */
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

    const body = (await request.json().catch(() => ({}))) as QuickProductBody;
    const storeId = (body.store_id ?? '').trim();
    const name = (body.name ?? '').trim();
    const unit = (body.unit ?? 'porsi').trim() || 'porsi';
    const category = (body.category ?? 'Umum').trim() || 'Umum';

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;
    if (!name) {
      return NextResponse.json({ error: 'Nama menu wajib diisi.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('products')
      .insert({
        store_id: storeId,
        name,
        category,
        unit,
        selling_price: 0,
        cost_price: 0,
        stock: 0,
        min_stock: 5,
        is_active: true,
      })
      .select('id, store_id, name, sku, category, unit, cost_price, stock, min_stock')
      .single();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ ok: true, product: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
