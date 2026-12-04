import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { CashierShift } from '@/types/database';

interface CloseShiftBody {
  store_id?: string;
  actual_cash?: number;
  notes?: string | null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: shiftId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as CloseShiftBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const actualCash = Number(body.actual_cash);
    if (!Number.isFinite(actualCash) || actualCash < 0) {
      return NextResponse.json(
        { error: 'Nominal uang tunai aktual wajib diisi (>= 0).' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('close_cashier_shift', {
      p_store_id: storeId,
      p_shift_id: shiftId,
      p_actual_cash: actualCash,
      p_notes: body.notes?.trim() || null,
    });

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: error.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true, shift: data as CashierShift });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
