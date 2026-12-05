import type { createClient } from '@/lib/supabase/server';
import type { Store, StoreBillingSummary } from '@/types/database';
import { calculatePerTxBilling } from '@/lib/subscription';

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

function getTodayWib(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Mengambil rekap transaksi sukses × per_tx_fee dalam periode berjalan (default: bulan ini WIB).
 * Menggunakan RPC get_store_billing_summary, dengan fallback query langsung bila migrasi 018 belum dijalankan.
 */
export async function fetchStoreBillingSummary(
  supabase: SupabaseServerClient,
  store: Store,
  fromDate?: string,
  toDate?: string
): Promise<StoreBillingSummary> {
  const resolvedTo = toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate) ? toDate : getTodayWib();
  const resolvedFrom =
    fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)
      ? fromDate
      : `${resolvedTo.slice(0, 8)}01`;

  const { data, error } = await supabase.rpc('get_store_billing_summary', {
    p_store_id: store.id,
    p_from_date: resolvedFrom,
    p_to_date: resolvedTo,
  });

  if (!error && data) {
    return data as StoreBillingSummary;
  }

  // Fallback langsung ke tabel transactions jika RPC belum tersedia
  const fromIso = `${resolvedFrom}T00:00:00+07:00`;
  const toIso = `${resolvedTo}T23:59:59.999+07:00`;

  const { data: rows } = await supabase
    .from('transactions')
    .select('id, app_fee_amount')
    .eq('store_id', store.id)
    .eq('status', 'completed')
    .gte('created_at', fromIso)
    .lte('created_at', toIso);

  const txRows = rows ?? [];
  const customerFeeTotal = txRows.reduce(
    (sum, r) => sum + Number((r as { app_fee_amount?: number }).app_fee_amount ?? 0),
    0
  );
  const perTxFee = store.plan_type === 'per_tx' ? Math.max(0, Number(store.per_tx_fee ?? 0)) : 0;
  const calc = calculatePerTxBilling(txRows.length, perTxFee, customerFeeTotal);

  return {
    store_id: store.id,
    plan_type: store.plan_type ?? 'trial',
    subscription_status: store.subscription_status ?? 'trial',
    trial_ends_at: store.trial_ends_at ?? null,
    subscription_ends_at: store.subscription_ends_at ?? null,
    per_tx_fee: Math.max(0, Number(store.per_tx_fee ?? 0)),
    charge_fee_to_customer: Boolean(store.charge_fee_to_customer ?? false),
    period_from: resolvedFrom,
    period_to: resolvedTo,
    completed_tx_count: calc.completedTxCount,
    estimated_bill_amount: calc.estimatedBillAmount,
    customer_charged_fee_total: calc.customerChargedFeeTotal,
    merchant_absorbed_fee_total: calc.merchantAbsorbedFeeTotal,
  };
}
