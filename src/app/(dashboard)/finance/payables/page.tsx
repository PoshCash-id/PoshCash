import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import type { FinanceAccount, Purchase, Supplier } from '@/types/database';
import type { ApBill, ApPayment, ProcurementReceipt } from '@/types/enterprise';
import { PayablesManager, type PurchasePullSource } from '@/components/finance/PayablesManager';

function getWibDateString(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export default async function FinancePayablesPage({
  searchParams,
}: {
  searchParams: Promise<{ from_grn?: string }>;
}) {
  const { store, user, displayName } = await requireStoreRole(['owner']);
  const supabase = await createClient();
  const resolvedParams = await searchParams;
  const todayIso = getWibDateString();

  const [
    { data: suppliers },
    { data: purchases },
    { data: accounts },
    { data: bills, error: billErr },
    { data: payments, error: payErr },
    { data: receipts, error: grnErr },
  ] = await Promise.all([
    supabase
      .from('suppliers')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('purchases')
      .select('id, supplier_id, invoice_number, purchase_date, total_amount, remaining_amount, notes, status')
      .eq('store_id', store.id)
      .eq('status', 'completed')
      .order('purchase_date', { ascending: false })
      .limit(30),
    supabase
      .from('finance_accounts')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('code', { ascending: true }),
    supabase
      .from('ap_bills')
      .select('*')
      .eq('store_id', store.id)
      .order('ap_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('ap_payments')
      .select('*')
      .eq('store_id', store.id)
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('procurement_receipts')
      .select('*')
      .eq('store_id', store.id)
      .order('receipt_date', { ascending: false }),
  ]);

  const supplierList = (suppliers ?? []) as Supplier[];
  const supplierMap = new Map(supplierList.map((s) => [s.id, s.name]));

  const purchasePullList: PurchasePullSource[] = ((purchases ?? []) as Partial<Purchase>[]).map(
    (p) => ({
      id: String(p.id ?? ''),
      supplier_id: String(p.supplier_id ?? ''),
      supplier_name: supplierMap.get(String(p.supplier_id ?? '')) ?? 'Supplier',
      invoice_number: String(p.invoice_number ?? ''),
      purchase_date: String(p.purchase_date ?? todayIso),
      total_amount: Number(p.total_amount ?? 0),
      remaining_amount: Number(p.remaining_amount ?? 0),
      notes: p.notes ?? null,
    })
  );

  const allAccounts = (accounts ?? []) as FinanceAccount[];
  const cashBankAccounts = allAccounts.filter(
    (acc) => acc.account_type === 'asset' && (acc.code.startsWith('11') || /kas|bank|qris/i.test(acc.name))
  );
  const discountAccounts = allAccounts.filter(
    (acc) => acc.account_type === 'revenue' || acc.account_type === 'expense'
  );

  const tableMissing =
    billErr?.code === '42P01' ||
    billErr?.code === 'PGRST205' ||
    payErr?.code === '42P01' ||
    payErr?.code === 'PGRST205';

  return (
    <PayablesManager
      store={store}
      userEmail={user.email || displayName}
      todayIso={todayIso}
      suppliers={supplierList}
      purchaseSources={purchasePullList}
      cashBankAccounts={cashBankAccounts}
      discountAccounts={discountAccounts}
      initialGrnNumber={resolvedParams.from_grn ?? null}
      initialStorageMode={tableMissing ? 'local_fallback' : 'supabase'}
      initialBills={tableMissing ? [] : ((bills ?? []) as ApBill[])}
      initialPayments={tableMissing ? [] : ((payments ?? []) as ApPayment[])}
      initialReceipts={
        grnErr?.code === '42P01' || grnErr?.code === 'PGRST205'
          ? []
          : ((receipts ?? []) as ProcurementReceipt[])
      }
    />
  );
}
