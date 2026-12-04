import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { OpenBill, OpenBillItem } from '@/types/database';

interface UpdateOpenBillBody {
  store_id?: string;
  customer_name?: string | null;
  table_number?: string | null;
  notes?: string | null;
  discount_amount?: number;
  items?: OpenBillItem[];
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as UpdateOpenBillBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Item pesanan tidak boleh kosong.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('open_bills')
      .update({
        customer_name: body.customer_name?.trim() || null,
        table_number: body.table_number?.trim() || null,
        notes: body.notes?.trim() || null,
        discount_amount: Math.max(0, Math.floor(Number(body.discount_amount ?? 0) || 0)),
        items,
      })
      .eq('id', id)
      .eq('store_id', storeId)
      .eq('status', 'open')
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Pesanan terbuka tidak ditemukan atau sudah selesai.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, openBill: data as OpenBill });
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

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const { error } = await supabase
      .from('open_bills')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('store_id', storeId)
      .eq('status', 'open');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
