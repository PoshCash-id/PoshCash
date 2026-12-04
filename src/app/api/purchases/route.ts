import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type {
  PaymentMethod,
  PurchaseItemInput,
  PurchasePaymentStatus,
  PurchasePaymentType,
} from '@/types/database';

const VALID_PAYMENT_STATUSES: PurchasePaymentStatus[] = ['paid', 'partial', 'unpaid'];
const VALID_PAYMENT_TYPES: PurchasePaymentType[] = ['cash_full', 'installment'];
const VALID_METHODS: PaymentMethod[] = ['cash', 'qris', 'transfer'];

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

interface CreatePurchaseBody {
  store_id?: string;
  supplier_id?: string;
  purchase_date?: string;
  payment_type?: PurchasePaymentType;
  initial_paid_amount?: number;
  payment_method?: PaymentMethod;
  items?: PurchaseItemInput[];
  invoice_number?: string | null;
  notes?: string | null;
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();
    const supplierId = (searchParams.get('supplier_id') ?? 'all').trim();
    const paymentStatus = (searchParams.get('payment_status') ?? 'all').trim();
    const search = (searchParams.get('search') ?? '').trim();
    const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = Math.min(
      50,
      Math.max(5, Number.parseInt(searchParams.get('pageSize') ?? '15', 10) || 15)
    );

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    let listQuery = supabase
      .from('purchases')
      .select('*', { count: 'exact' })
      .eq('store_id', storeId)
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false });

    let metricsQuery = supabase
      .from('purchases')
      .select('status, total_amount, paid_amount, remaining_amount')
      .eq('store_id', storeId);

    if (isValidDate(fromDate)) {
      listQuery = listQuery.gte('purchase_date', fromDate);
      metricsQuery = metricsQuery.gte('purchase_date', fromDate);
    }
    if (isValidDate(toDate)) {
      listQuery = listQuery.lte('purchase_date', toDate);
      metricsQuery = metricsQuery.lte('purchase_date', toDate);
    }
    if (supplierId && supplierId !== 'all') {
      listQuery = listQuery.eq('supplier_id', supplierId);
      metricsQuery = metricsQuery.eq('supplier_id', supplierId);
    }
    if (VALID_PAYMENT_STATUSES.includes(paymentStatus as PurchasePaymentStatus)) {
      const typedStatus = paymentStatus as PurchasePaymentStatus;
      listQuery = listQuery.eq('payment_status', typedStatus);
      metricsQuery = metricsQuery.eq('payment_status', typedStatus);
    }
    if (search) {
      listQuery = listQuery.ilike('invoice_number', `%${search}%`);
      metricsQuery = metricsQuery.ilike('invoice_number', `%${search}%`);
    }

    const rangeFrom = (page - 1) * pageSize;
    const rangeTo = rangeFrom + pageSize - 1;
    listQuery = listQuery.range(rangeFrom, rangeTo);

    const [
      { data: purchases, count, error: listError },
      { data: metricRows, error: metricsError },
    ] = await Promise.all([listQuery, metricsQuery]);

    if (listError || metricsError) {
      return NextResponse.json(
        { error: listError?.message || metricsError?.message || 'Gagal memuat pembelian.' },
        { status: 400 }
      );
    }

    let totalPurchases = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let completedCount = 0;

    for (const row of metricRows ?? []) {
      if (row.status === 'completed') {
        completedCount += 1;
        totalPurchases += Number(row.total_amount || 0);
        totalPaid += Number(row.paid_amount || 0);
        totalRemaining += Number(row.remaining_amount || 0);
      }
    }

    const totalCount = count ?? 0;

    return NextResponse.json({
      purchases: purchases ?? [],
      summary: {
        totalPurchases,
        totalPaid,
        totalRemaining,
        completedCount,
      },
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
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

    const body = (await request.json().catch(() => ({}))) as CreatePurchaseBody;
    const storeId = (body.store_id ?? '').trim();
    const supplierId = (body.supplier_id ?? '').trim();
    const purchaseDate = (body.purchase_date ?? '').trim();
    const paymentType = body.payment_type;
    const paymentMethod = body.payment_method ?? 'transfer';
    const items = body.items ?? [];

    if (!storeId || !supplierId) {
      return NextResponse.json({ error: 'Toko dan supplier wajib dipilih.' }, { status: 400 });
    }
    if (!isValidDate(purchaseDate)) {
      return NextResponse.json({ error: 'Tanggal pembelian tidak valid.' }, { status: 400 });
    }
    if (!paymentType || !VALID_PAYMENT_TYPES.includes(paymentType)) {
      return NextResponse.json({ error: 'Tipe pembayaran tidak valid.' }, { status: 400 });
    }
    if (!VALID_METHODS.includes(paymentMethod)) {
      return NextResponse.json({ error: 'Metode pembayaran tidak valid.' }, { status: 400 });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Minimal harus ada 1 barang pembelian.' }, { status: 400 });
    }

    const sanitizedItems: PurchaseItemInput[] = items.map((item) => ({
      product_id: item.product_id ? String(item.product_id) : null,
      ingredient_id: item.ingredient_id ? String(item.ingredient_id) : null,
      quantity: Math.floor(Number(item.quantity) || 0),
      unit_cost: Math.max(0, Number(item.unit_cost) || 0),
    }));

    const { data, error } = await supabase.rpc('create_purchase', {
      p_store_id: storeId,
      p_supplier_id: supplierId,
      p_purchase_date: purchaseDate,
      p_payment_type: paymentType,
      p_initial_paid_amount: Math.max(0, Number(body.initial_paid_amount) || 0),
      p_payment_method: paymentMethod,
      p_items: sanitizedItems,
      p_invoice_number: body.invoice_number?.trim() || null,
      p_notes: body.notes?.trim() || null,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database create_purchase belum tersedia. Jalankan 009_purchases_and_suppliers.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status });
    }

    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
