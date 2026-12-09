import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { ConfirmOnlineOrderResult, OnlineOrderItem } from '@/types/database';

interface ConfirmOrderBody {
  store_id?: string;
  mapped_items?: OnlineOrderItem[] | null;
  notes?: string | null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: orderId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as ConfirmOrderBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const mappedItems = Array.isArray(body.mapped_items)
      ? body.mapped_items.map((item) => ({
          product_id: item.product_id?.trim() || null,
          external_sku: item.external_sku?.trim() || null,
          product_name: (item.product_name ?? 'Item').trim() || 'Item',
          variant_summary: item.variant_summary?.trim() || null,
          quantity: Math.floor(Number(item.quantity) || 0),
          unit_price: Math.max(0, Number(item.unit_price) || 0),
        }))
      : null;

    const { data, error } = await supabase.rpc('confirm_online_order_sale', {
      p_store_id: storeId,
      p_order_id: orderId,
      p_mapped_items: mappedItems,
      p_notes: body.notes?.trim() || null,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    const result = data as ConfirmOnlineOrderResult;
    const safeOrder = result.order ? { ...result.order, raw_payload: null } : result.order;
    const safeReceipt =
      auth.role === 'owner' || !result.receipt
        ? result.receipt
        : {
            ...result.receipt,
            items: Array.isArray(result.receipt.items)
              ? result.receipt.items.map((it) => ({
                  ...it,
                  unit_cost: 0,
                  line_cogs: 0,
                }))
              : result.receipt.items,
          };

    return NextResponse.json({ ok: true, order: safeOrder, receipt: safeReceipt });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
