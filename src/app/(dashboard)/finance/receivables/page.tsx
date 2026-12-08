import { requireStoreRole } from '@/lib/store';
import { createClient } from '@/lib/supabase/server';
import type { FinanceAccount } from '@/types/database';
import type { ArInvoice, ArPayment } from '@/types/enterprise';
import { ReceivablesManager, type PosQuickOrder } from '@/components/finance/ReceivablesManager';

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

export default async function FinanceReceivablesPage() {
  const { store, user, displayName } = await requireStoreRole(['owner']);
  const supabase = await createClient();
  const todayIso = getWibDateString();

  const [
    { data: accounts },
    { data: recentTx },
    { data: invoices, error: invErr },
    { data: payments, error: payErr },
  ] = await Promise.all([
    supabase
      .from('finance_accounts')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('code', { ascending: true }),
    supabase
      .from('transactions')
      .select('id, receipt_number, customer_name, total_amount, payment_method, status, created_at')
      .eq('store_id', store.id)
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('ar_invoices')
      .select('*')
      .eq('store_id', store.id)
      .order('invoice_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('ar_payments')
      .select('*')
      .eq('store_id', store.id)
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ]);

  const tableMissing =
    invErr?.code === '42P01' ||
    invErr?.code === 'PGRST205' ||
    payErr?.code === '42P01' ||
    payErr?.code === 'PGRST205';

  const cashBankAccounts = ((accounts ?? []) as FinanceAccount[]).filter(
    (acc) => acc.account_type === 'asset' && (acc.code.startsWith('11') || /kas|bank|qris/i.test(acc.name))
  );

  return (
    <ReceivablesManager
      store={store}
      userEmail={user.email || displayName}
      todayIso={todayIso}
      cashBankAccounts={cashBankAccounts}
      recentPosOrders={(recentTx ?? []) as PosQuickOrder[]}
      initialStorageMode={tableMissing ? 'local_fallback' : 'supabase'}
      initialInvoices={tableMissing ? [] : ((invoices ?? []) as ArInvoice[])}
      initialPayments={tableMissing ? [] : ((payments ?? []) as ArPayment[])}
    />
  );
}
