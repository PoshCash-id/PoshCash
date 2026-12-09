import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { formatStaffName, resolveMemberDisplayName } from '@/lib/staff-name';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test((id ?? '').trim())) {
      return NextResponse.json({ error: 'ID transaksi tidak valid.' }, { status: 400 });
    }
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

    const { data: transaction, error: trxError } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (trxError) {
      return NextResponse.json({ error: trxError.message }, { status: 400 });
    }

    if (!transaction) {
      return NextResponse.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    const auth = await requireApiRole(supabase, transaction.store_id, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const staffIds = Array.from(
      new Set(
        [transaction.cashier_id, transaction.voided_by].filter(
          (val): val is string => typeof val === 'string' && val.trim().length > 0
        )
      )
    );

    const [{ data: items, error: itemsError }, membersRes, shiftRes] = await Promise.all([
      supabase
        .from('transaction_items')
        .select('*')
        .eq('transaction_id', transaction.id)
        .order('created_at', { ascending: true }),
      staffIds.length > 0
        ? supabase
            .from('store_members')
            .select('user_id, display_name, email, role')
            .eq('store_id', transaction.store_id)
            .in('user_id', staffIds)
        : Promise.resolve({ data: [], error: null }),
      transaction.shift_id
        ? supabase
            .from('cashier_shifts')
            .select('cashier_name')
            .eq('id', transaction.shift_id)
            .eq('store_id', transaction.store_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (itemsError) {
      return NextResponse.json({ error: itemsError.message }, { status: 400 });
    }

    const memberByUserId = new Map<
      string,
      { display_name: string | null; email: string | null; role: string | null }
    >();
    for (const m of membersRes.data ?? []) {
      memberByUserId.set(m.user_id, {
        display_name: m.display_name ?? null,
        email: m.email ?? null,
        role: m.role ?? null,
      });
    }

    const cashierMember = transaction.cashier_id
      ? memberByUserId.get(transaction.cashier_id) ?? null
      : null;
    const shiftCashierName =
      shiftRes.data && typeof shiftRes.data.cashier_name === 'string'
        ? formatStaffName(shiftRes.data.cashier_name, '')
        : '';

    const cashierName = cashierMember
      ? resolveMemberDisplayName(cashierMember, 'Petugas Kasir')
      : shiftCashierName ||
        (transaction.cashier_id === auth.userId ? auth.displayName : 'Petugas Kasir');

    let voidedByName: string | null = null;
    if (transaction.voided_by) {
      const voidMember = memberByUserId.get(transaction.voided_by) ?? null;
      voidedByName = voidMember
        ? resolveMemberDisplayName(voidMember, 'Owner / Admin')
        : transaction.voided_by === auth.userId
          ? auth.displayName
          : 'Owner / Admin';
    }

    // Sembunyikan data HPP/COGS pada rincian item jika peran bukan owner
    const safeItems = (items ?? []).map((item) =>
      auth.role === 'owner'
        ? item
        : {
            ...item,
            unit_cost: 0,
            line_cogs: 0,
          }
    );

    return NextResponse.json({
      transaction,
      items: safeItems,
      cashier_name: cashierName,
      voided_by_name: voidedByName,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
