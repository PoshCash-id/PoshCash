import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface ProduceBody {
  store_id?: string;
  product_id?: string;
  qty?: number;
  notes?: string | null;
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

    const body = (await request.json().catch(() => ({}))) as ProduceBody;
    const storeId = (body.store_id ?? '').trim();
    const productId = (body.product_id ?? '').trim();
    const qty = Math.floor(Number(body.qty) || 0);
    const notes = body.notes?.trim() || null;

    if (!storeId || !productId) {
      return NextResponse.json({ error: 'ID toko dan menu wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    if (qty <= 0) {
      return NextResponse.json({ error: 'Jumlah produksi harus lebih dari 0.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('produce_product_from_recipe', {
      p_store_id: storeId,
      p_product_id: productId,
      p_qty: qty,
      p_notes: notes,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database produce_product_from_recipe belum tersedia. Jalankan 011_product_recipes_and_production.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status });
    }

    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
