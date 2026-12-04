import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { PaymentMethod, TransactionStatus } from '@/types/database';

const VALID_STATUSES: TransactionStatus[] = ['completed', 'voided'];
const VALID_PAYMENTS: PaymentMethod[] = ['cash', 'qris', 'transfer'];

function toWibStartIso(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return `${dateStr}T00:00:00+07:00`;
}

function toWibEndIso(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return `${dateStr}T23:59:59.999+07:00`;
}

export async function GET(request: Request) {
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

    const { searchParams } = new URL(request.url);
    const storeId = searchParams.get('store_id') ?? '';

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;
    const fromParam = searchParams.get('from') ?? '';
    const toParam = searchParams.get('to') ?? '';
    const statusParam = searchParams.get('status') ?? 'all';
    const paymentParam = searchParams.get('payment_method') ?? 'all';
    const searchParam = (searchParams.get('search') ?? '').trim();
    const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = Math.min(
      50,
      Math.max(5, Number.parseInt(searchParams.get('pageSize') ?? '15', 10) || 15)
    );

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    const fromIso = toWibStartIso(fromParam);
    const toIso = toWibEndIso(toParam);
    const filterStatus = VALID_STATUSES.includes(statusParam as TransactionStatus)
      ? (statusParam as TransactionStatus)
      : null;
    const filterPayment = VALID_PAYMENTS.includes(paymentParam as PaymentMethod)
      ? (paymentParam as PaymentMethod)
      : null;

    // 1. Query terpaginasi untuk tabel riwayat
    let listQuery = supabase
      .from('transactions')
      .select('*', { count: 'exact' })
      .eq('store_id', storeId)
      .order('created_at', { ascending: false });

    // 2. Query ringan (hanya status & total_amount) untuk metrik ringkasan pada filter aktif
    let metricsQuery = supabase
      .from('transactions')
      .select('status, total_amount')
      .eq('store_id', storeId);

    if (fromIso) {
      listQuery = listQuery.gte('created_at', fromIso);
      metricsQuery = metricsQuery.gte('created_at', fromIso);
    }
    if (toIso) {
      listQuery = listQuery.lte('created_at', toIso);
      metricsQuery = metricsQuery.lte('created_at', toIso);
    }
    if (filterStatus) {
      listQuery = listQuery.eq('status', filterStatus);
      metricsQuery = metricsQuery.eq('status', filterStatus);
    }
    if (filterPayment) {
      listQuery = listQuery.eq('payment_method', filterPayment);
      metricsQuery = metricsQuery.eq('payment_method', filterPayment);
    }
    if (searchParam) {
      listQuery = listQuery.ilike('receipt_number', `%${searchParam}%`);
      metricsQuery = metricsQuery.ilike('receipt_number', `%${searchParam}%`);
    }

    const rangeFrom = (page - 1) * pageSize;
    const rangeTo = rangeFrom + pageSize - 1;
    listQuery = listQuery.range(rangeFrom, rangeTo);

    const [{ data: transactions, count, error: listError }, { data: metricRows, error: metricsError }] =
      await Promise.all([listQuery, metricsQuery]);

    if (listError || metricsError) {
      return NextResponse.json(
        { error: listError?.message || metricsError?.message || 'Gagal memuat riwayat transaksi.' },
        { status: 400 }
      );
    }

    const rows = metricRows ?? [];
    let netSales = 0;
    let completedCount = 0;
    let voidedCount = 0;

    for (const row of rows) {
      if (row.status === 'completed') {
        completedCount += 1;
        netSales += Number(row.total_amount || 0);
      } else if (row.status === 'voided') {
        voidedCount += 1;
      }
    }

    const totalCount = count ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return NextResponse.json({
      transactions: transactions ?? [],
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
      },
      summary: {
        netSales,
        completedCount,
        voidedCount,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
