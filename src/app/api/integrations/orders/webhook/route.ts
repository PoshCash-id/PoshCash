import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { evaluateStoreAccess } from '@/lib/subscription';
import { SUBSCRIPTION_LOCKED_ERROR } from '@/lib/api-auth';
import type { Database, IngestWebhookResult, OnlineOrderItem } from '@/types/database';

function isConstantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

interface WebhookOrderBody {
  store_id?: string;
  secret?: string;
  channel?: string;
  external_order_id?: string;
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

/**
 * Webhook Receiver Publik Ber-Secret per Toko:
 * POST /api/integrations/orders/webhook
 * Header: x-warsita-secret: whsec_... (atau field `secret` di body JSON)
 * Mendukung idempotency via (store_id, channel, external_order_id).
 */
export async function POST(request: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: 'Konfigurasi Supabase belum lengkap di server.' },
        { status: 500 }
      );
    }

    const body = (await request.json().catch(() => null)) as WebhookOrderBody | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Body JSON webhook tidak valid.' },
        { status: 400 }
      );
    }

    const storeId = (body.store_id ?? '').trim();
    const headerSecret = request.headers.get('x-warsita-secret') ?? '';
    const secret = (headerSecret || body.secret || '').trim();
    const channel = (body.channel ?? 'other').trim().toLowerCase();
    const externalOrderId = (body.external_order_id ?? '').trim();
    const items = Array.isArray(body.items) ? body.items : [];

    if (!storeId || !secret) {
      return NextResponse.json(
        { error: 'Unauthorized: store_id dan header x-warsita-secret wajib disertakan.' },
        { status: 401 }
      );
    }

    if (!externalOrderId) {
      return NextResponse.json(
        { error: 'external_order_id wajib diisi untuk idempotency.' },
        { status: 400 }
      );
    }

    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Daftar items order tidak boleh kosong.' },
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

    const supabase = createSupabaseClient<Database>(supabaseUrl, supabaseKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Jika service role tersedia, validasi secret secara timing-safe TERLEBIH DAHULU
    // sebelum mengecek status langganan agar tidak memunculkan subscription status oracle pra-autentikasi.
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const { data: storeRow } = await supabase
        .from('stores')
        .select('*')
        .eq('id', storeId)
        .maybeSingle();

      const expectedSecret = (storeRow?.webhook_secret ?? '').trim();
      if (!storeRow || !expectedSecret || !isConstantTimeEqual(secret, expectedSecret)) {
        return NextResponse.json(
          { error: 'Unauthorized: webhook secret tidak valid untuk toko ini.' },
          { status: 401 }
        );
      }

      const access = evaluateStoreAccess(storeRow);
      if (!access.isValid) {
        return NextResponse.json(
          { error: SUBSCRIPTION_LOCKED_ERROR, code: 'SUBSCRIPTION_EXPIRED' },
          { status: 403 }
        );
      }
    }

    // Hapus field secret dari raw_payload sebelum disimpan ke database agar tidak pernah bocor ke klien
    const sanitizedRawPayload: Record<string, unknown> = {
      ...(body as unknown as Record<string, unknown>),
    };
    delete sanitizedRawPayload.secret;

    const { data, error } = await supabase.rpc('ingest_online_order_via_webhook', {
      p_store_id: storeId,
      p_secret: secret,
      p_channel: channel,
      p_external_order_id: externalOrderId,
      p_items: sanitizedItems,
      p_customer_name: body.customer_name?.trim() || null,
      p_customer_phone: body.customer_phone?.trim() || null,
      p_driver_name: body.driver_name?.trim() || null,
      p_driver_phone: body.driver_phone?.trim() || null,
      p_delivery_address: body.delivery_address?.trim() || null,
      p_notes: body.notes?.trim() || null,
      p_discount_amount: Math.max(0, Number(body.discount_amount ?? 0) || 0),
      p_delivery_fee: Math.max(0, Number(body.delivery_fee ?? 0) || 0),
      p_platform_commission: Math.max(0, Number(body.platform_commission ?? 0) || 0),
      p_raw_payload: sanitizedRawPayload,
    });

    if (error) {
      if (error.code === '42501') {
        return NextResponse.json({ error: error.message }, { status: 401 });
      }
      if (error.code === 'PGRST202') {
        return NextResponse.json(
          {
            error:
              'Fungsi database ingest_online_order_via_webhook belum tersedia. Jalankan migrasi 017_online_orders_and_webhooks.sql.',
          },
          { status: 500 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const result = data as IngestWebhookResult;
    return NextResponse.json(
      {
        ok: true,
        duplicated: Boolean(result.duplicated),
        order: result.order,
      },
      { status: result.duplicated ? 200 : 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server webhook.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
