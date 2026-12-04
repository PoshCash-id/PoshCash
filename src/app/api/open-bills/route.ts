import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { OpenBill, OpenBillItem } from '@/types/database';

interface SaveOpenBillBody {
  store_id?: string;
  customer_name?: string | null;
  table_number?: string | null;
  notes?: string | null;
  discount_amount?: number;
  items?: OpenBillItem[];
}

function generateBillNumber(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `OB-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${rand}`;
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase
      .from('open_bills')
      .select('*')
      .eq('store_id', storeId)
      .eq('status', 'open')
      .order('updated_at', { ascending: false });

    if (error) {
      const msg =
        error.code === '42P01'
          ? 'Tabel open_bills belum tersedia. Jalankan migrasi 014_shifts_open_bills_variants_tax_service.sql.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    return NextResponse.json({ openBills: (data ?? []) as OpenBill[] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as SaveOpenBillBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Keranjang tidak boleh kosong saat menyimpan Open Bill.' },
        { status: 400 }
      );
    }

    const customerName = body.customer_name?.trim() || null;
    const tableNumber = body.table_number?.trim() || null;
    if (!customerName && !tableNumber) {
      return NextResponse.json(
        { error: 'Isi minimal Nama Pelanggan atau Nomor Meja agar pesanan mudah dikenali.' },
        { status: 400 }
      );
    }

    const discountAmount = Math.max(0, Math.floor(Number(body.discount_amount ?? 0) || 0));

    const { data, error } = await supabase
      .from('open_bills')
      .insert({
        store_id: storeId,
        bill_number: generateBillNumber(),
        customer_name: customerName,
        table_number: tableNumber,
        notes: body.notes?.trim() || null,
        items,
        discount_amount: discountAmount,
        status: 'open',
        created_by: auth.userId,
      })
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, openBill: data as OpenBill }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
