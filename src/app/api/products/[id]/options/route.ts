import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { ProductOption, ProductOptionType } from '@/types/database';

interface OptionInput {
  group_name?: string;
  name?: string;
  option_type?: ProductOptionType;
  price_delta?: number;
}

interface SaveOptionsBody {
  store_id?: string;
  options?: OptionInput[];
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await context.params;
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir', 'produksi']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase
      .from('product_options')
      .select('*')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (error) {
      if (error.code === '42P01') {
        return NextResponse.json({ options: [] });
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ options: (data ?? []) as ProductOption[] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as SaveOptionsBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const rawOptions = Array.isArray(body.options) ? body.options : [];
    const cleaned = rawOptions
      .map((opt, idx) => ({
        store_id: storeId,
        product_id: productId,
        group_name: (opt.group_name ?? 'Varian').trim() || 'Varian',
        name: (opt.name ?? '').trim(),
        option_type: (opt.option_type === 'modifier' ? 'modifier' : 'variant') as ProductOptionType,
        price_delta: Math.round(Number(opt.price_delta ?? 0) || 0),
        is_active: true,
        sort_order: idx,
      }))
      .filter((opt) => opt.name.length > 0);

    // Ganti seluruh opsi aktif produk ini secara bersih
    const { error: delError } = await supabase
      .from('product_options')
      .delete()
      .eq('store_id', storeId)
      .eq('product_id', productId);

    if (delError) {
      const msg =
        delError.code === '42P01'
          ? 'Tabel product_options belum tersedia. Jalankan migrasi 014_shifts_open_bills_variants_tax_service.sql.'
          : delError.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    if (cleaned.length === 0) {
      return NextResponse.json({ ok: true, options: [] });
    }

    const { data, error: insError } = await supabase
      .from('product_options')
      .insert(cleaned)
      .select('*')
      .order('sort_order', { ascending: true });

    if (insError) {
      return NextResponse.json({ error: insError.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, options: (data ?? []) as ProductOption[] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
