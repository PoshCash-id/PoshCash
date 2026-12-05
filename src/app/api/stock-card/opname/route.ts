import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { StockAdjustmentMode } from '@/types/database';

interface OpnameBody {
  store_id?: string;
  product_id?: string;
  mode?: StockAdjustmentMode;
  value?: number;
  reason?: string;
  notes?: string | null;
}

const VALID_MODES: StockAdjustmentMode[] = ['add', 'subtract', 'set_physical'];

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login kembali.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as OpnameBody;
    const storeId = (body.store_id ?? '').trim();
    const productId = (body.product_id ?? '').trim();
    const mode = body.mode;
    const value = Math.floor(Number(body.value));
    const reason = (body.reason ?? '').trim();
    const notes = body.notes?.trim() || null;

    if (!storeId || !productId) {
      return NextResponse.json({ error: 'ID toko dan produk wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    if (!mode || !VALID_MODES.includes(mode)) {
      return NextResponse.json({ error: 'Mode penyesuaian stok tidak valid.' }, { status: 400 });
    }

    if (!Number.isFinite(value)) {
      return NextResponse.json({ error: 'Nilai jumlah/stok fisik wajib berupa angka.' }, { status: 400 });
    }

    if (!reason) {
      return NextResponse.json({ error: 'Alasan penyesuaian stok wajib diisi.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('record_stock_opname', {
      p_store_id: storeId,
      p_product_id: productId,
      p_mode: mode,
      p_value: value,
      p_reason: reason,
      p_notes: notes,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database record_stock_opname belum tersedia. Jalankan migrasi 008_stock_card_and_opname.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status });
    }

    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
