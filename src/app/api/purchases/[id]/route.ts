import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { resolveMemberDisplayName } from '@/lib/staff-name';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test((id ?? '').trim())) {
      return NextResponse.json({ error: 'ID nota pembelian tidak valid.' }, { status: 400 });
    }
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const { data: purchase, error: purchaseError } = await supabase
      .from('purchases')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (purchaseError) {
      return NextResponse.json({ error: purchaseError.message }, { status: 400 });
    }
    if (!purchase) {
      return NextResponse.json({ error: 'Nota pembelian tidak ditemukan.' }, { status: 404 });
    }

    const auth = await requireApiRole(supabase, purchase.store_id, ['owner']);
    if (!auth.ok) return auth.response;

    const staffIds = Array.from(
      new Set(
        [purchase.created_by, purchase.voided_by].filter(
          (val): val is string => typeof val === 'string' && val.trim().length > 0
        )
      )
    );

    const [{ data: supplier }, { data: items }, { data: payments }, membersRes] =
      await Promise.all([
        supabase
          .from('suppliers')
          .select('*')
          .eq('id', purchase.supplier_id)
          .eq('store_id', purchase.store_id)
          .maybeSingle(),
        supabase
          .from('purchase_items')
          .select('*')
          .eq('purchase_id', purchase.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('purchase_payments')
          .select('*')
          .eq('purchase_id', purchase.id)
          .eq('store_id', purchase.store_id)
          .order('payment_date', { ascending: false })
          .order('created_at', { ascending: false }),
        staffIds.length > 0
          ? supabase
              .from('store_members')
              .select('user_id, display_name, email, role')
              .eq('store_id', purchase.store_id)
              .in('user_id', staffIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

    const memberMap = new Map<
      string,
      { display_name: string | null; email: string | null; role: string | null }
    >();
    for (const m of membersRes.data ?? []) {
      memberMap.set(m.user_id, {
        display_name: m.display_name ?? null,
        email: m.email ?? null,
        role: m.role ?? null,
      });
    }

    const createdByName = purchase.created_by
      ? resolveMemberDisplayName(
          memberMap.get(purchase.created_by) ?? null,
          purchase.created_by === auth.userId ? auth.displayName : 'Owner'
        )
      : auth.displayName;

    const voidedByName = purchase.voided_by
      ? resolveMemberDisplayName(
          memberMap.get(purchase.voided_by) ?? null,
          purchase.voided_by === auth.userId ? auth.displayName : 'Owner'
        )
      : null;

    return NextResponse.json({
      purchase,
      supplier: supplier ?? null,
      items: items ?? [],
      payments: payments ?? [],
      created_by_name: createdByName,
      voided_by_name: voidedByName,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
