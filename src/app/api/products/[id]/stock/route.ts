import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { Product, StockLog } from '@/types/database';

interface AdjustStockBody {
  store_id?: string;
  change_type?: 'restock' | 'adjustment';
  quantity_change?: number;
  notes?: string | null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase
      .from('stock_logs')
      .select('*')
      .eq('store_id', storeId)
      .eq('product_id', id)
      .order('created_at', { ascending: false })
      .limit(5);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, logs: (data ?? []) as StockLog[] });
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
    const { id } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as AdjustStockBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const changeType = body.change_type;
    if (changeType !== 'restock' && changeType !== 'adjustment') {
      return NextResponse.json({ error: 'Jenis penyesuaian stok tidak valid.' }, { status: 400 });
    }

    const quantityChange = Math.trunc(Number(body.quantity_change ?? 0));
    if (!Number.isFinite(quantityChange) || quantityChange === 0) {
      return NextResponse.json(
        { error: 'Perubahan jumlah stok harus bernilai selain 0.' },
        { status: 400 }
      );
    }

    if (changeType === 'restock' && quantityChange <= 0) {
      return NextResponse.json(
        { error: 'Jumlah penambahan stok harus lebih dari 0.' },
        { status: 400 }
      );
    }

    const { data, error: rpcError } = await supabase.rpc('adjust_product_stock', {
      p_store_id: storeId,
      p_product_id: id,
      p_change_type: changeType,
      p_quantity_change: quantityChange,
      p_notes: body.notes?.trim() || null,
    });

    if (rpcError || !data) {
      return NextResponse.json(
        { error: rpcError?.message || 'Gagal memperbarui stok produk.' },
        { status: rpcError?.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true, product: data as Product });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
