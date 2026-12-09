import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { CheckoutItemInput, PaymentMethod } from '@/types/database';

interface CheckoutRequestBody {
  store_id?: string;
  items?: CheckoutItemInput[];
  payment_method?: PaymentMethod;
  amount_paid?: number | null;
  discount_amount?: number;
  notes?: string | null;
  customer_name?: string | null;
  table_number?: string | null;
  open_bill_id?: string | null;
}

const VALID_PAYMENT_METHODS: PaymentMethod[] = ['cash', 'qris', 'transfer'];

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    const body = (await request.json().catch(() => ({}))) as CheckoutRequestBody;
    const {
      store_id,
      items,
      payment_method,
      amount_paid,
      discount_amount,
      notes,
      customer_name,
      table_number,
      open_bill_id,
    } = body;

    if (!store_id) {
      return NextResponse.json(
        { error: 'ID toko tidak ditemukan.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const auth = await requireApiRole(supabase, store_id, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: 'Keranjang belanja tidak boleh kosong.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    if (!payment_method || !VALID_PAYMENT_METHODS.includes(payment_method)) {
      return NextResponse.json(
        { error: 'Metode pembayaran tidak valid.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const sanitizedItems: CheckoutItemInput[] = items.map((item) => ({
      product_id: String(item.product_id),
      quantity: Math.floor(Number(item.quantity)),
      option_ids: Array.isArray(item.option_ids)
        ? item.option_ids.map((oid) => String(oid))
        : [],
    }));

    if (sanitizedItems.some((item) => !item.product_id || item.quantity <= 0)) {
      return NextResponse.json(
        { error: 'Setiap produk di keranjang harus memiliki jumlah minimal 1.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const numericDiscount = Math.max(0, Number(discount_amount ?? 0));
    const numericAmountPaid =
      payment_method === 'cash' ? Number(amount_paid ?? 0) : null;

    const { data, error } = await supabase.rpc('process_checkout', {
      p_store_id: store_id,
      p_items: sanitizedItems,
      p_payment_method: payment_method,
      p_amount_paid: numericAmountPaid,
      p_discount_amount: numericDiscount,
      p_notes: notes?.trim() || null,
      p_customer_name: customer_name?.trim() || null,
      p_table_number: table_number?.trim() || null,
      p_open_bill_id: open_bill_id?.trim() || null,
    });

    if (error) {
      const status =
        error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json(
        {
          error: error.message || 'Gagal memproses checkout.',
          code: error.code,
        },
        { status }
      );
    }

    // Sembunyikan HPP/COGS dari respons checkout bila peran bukan owner
    const receiptPayload =
      auth.role === 'owner' || !data || typeof data !== 'object'
        ? data
        : {
            ...(data as Record<string, unknown>),
            items: Array.isArray((data as { items?: unknown[] }).items)
              ? (data as { items: Record<string, unknown>[] }).items.map((it) => ({
                  ...it,
                  unit_cost: 0,
                  line_cogs: 0,
                }))
              : (data as { items?: unknown }).items,
          };

    return NextResponse.json({ ok: true, receipt: receiptPayload }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Terjadi kesalahan server saat checkout.';
    return NextResponse.json({ error: message, code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
