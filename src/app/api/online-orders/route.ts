import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { OnlineOrder, OnlineOrderItem, OnlineOrderStatus } from '@/types/database';

interface CreateInternalOrderBody {
  store_id?: string;
  channel?: string;
  external_order_id?: string;
  source_type?: 'manual' | 'simulator';
  customer_name?: string | null;
  customer_phone?: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  delivery_address?: string | null;
  notes?: string | null;
  discount_amount?: number;
  delivery_fee?: number;
  platform_commission?: number;
  items?: OnlineOrderItem[];
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const statusFilter = (searchParams.get('status') ?? 'all').trim();
    const countOnly = searchParams.get('count_only') === '1';

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    if (countOnly) {
      const { count, error } = await supabase
        .from('online_orders')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', storeId)
        .eq('status', 'incoming');

      if (error) {
        if (error.code === '42P01') {
          return NextResponse.json({ incomingCount: 0, migrationMissing: true });
        }
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ incomingCount: count ?? 0 });
    }

    let query = supabase
      .from('online_orders')
      .select('*')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(60);

    const VALID_STATUSES: OnlineOrderStatus[] = ['incoming', 'accepted', 'completed', 'rejected'];
    if (VALID_STATUSES.includes(statusFilter as OnlineOrderStatus)) {
      query = query.eq('status', statusFilter as OnlineOrderStatus);
    }

    const [{ data: orders, error: listErr }, { count: incomingCount }] = await Promise.all([
      query,
      supabase
        .from('online_orders')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', storeId)
        .eq('status', 'incoming'),
    ]);

    if (listErr) {
      const msg =
        listErr.code === '42P01'
          ? 'Tabel online_orders belum tersedia. Jalankan migrasi 017_online_orders_and_webhooks.sql di Supabase SQL Editor.'
          : listErr.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    // Jangan kirim raw_payload mentah ke klien untuk mencegah eksposur payload/secret historis
    const safeOrders = ((orders ?? []) as OnlineOrder[]).map((ord) => ({
      ...ord,
      raw_payload: null,
    }));

    return NextResponse.json({
      orders: safeOrders,
      incomingCount: incomingCount ?? 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as CreateInternalOrderBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Daftar item order online tidak boleh kosong.' },
        { status: 400 }
      );
    }

    const sanitizedItems: OnlineOrderItem[] = items.map((item) => ({
      product_id: item.product_id?.trim() || null,
      external_sku: item.external_sku?.trim() || null,
      product_name: (item.product_name ?? 'Item Online').trim() || 'Item Online',
      variant_summary: item.variant_summary?.trim() || null,
      quantity: Math.floor(Number(item.quantity) || 0),
      unit_price: Math.max(0, Number(item.unit_price) || 0),
    }));

    const { data, error } = await supabase.rpc('create_online_order_internal', {
      p_store_id: storeId,
      p_channel: (body.channel ?? 'gofood').trim().toLowerCase(),
      p_external_order_id: (body.external_order_id ?? '').trim(),
      p_items: sanitizedItems,
      p_source_type: body.source_type === 'simulator' ? 'simulator' : 'manual',
      p_customer_name: body.customer_name?.trim() || null,
      p_customer_phone: body.customer_phone?.trim() || null,
      p_driver_name: body.driver_name?.trim() || null,
      p_driver_phone: body.driver_phone?.trim() || null,
      p_delivery_address: body.delivery_address?.trim() || null,
      p_notes: body.notes?.trim() || null,
      p_discount_amount: Math.max(0, Number(body.discount_amount ?? 0) || 0),
      p_delivery_fee: Math.max(0, Number(body.delivery_fee ?? 0) || 0),
      p_platform_commission: Math.max(0, Number(body.platform_commission ?? 0) || 0),
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi create_online_order_internal belum tersedia. Jalankan migrasi 017_online_orders_and_webhooks.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json(
        { error: msg },
        { status: error.code === '42501' ? 403 : error.code === '23505' ? 409 : 400 }
      );
    }

    return NextResponse.json({ ok: true, order: data as OnlineOrder }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
