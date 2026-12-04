import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { CashierShiftMovement } from '@/types/database';

interface MovementBody {
  store_id?: string;
  movement_type?: 'cash_in' | 'cash_out';
  amount?: number;
  reason?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: shiftId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as MovementBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const movementType = body.movement_type;
    const amount = Number(body.amount ?? 0);
    const reason = (body.reason ?? '').trim();

    if (movementType !== 'cash_in' && movementType !== 'cash_out') {
      return NextResponse.json(
        { error: 'Jenis mutasi harus kas masuk (cash_in) atau kas keluar (cash_out).' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Nominal kas harus lebih dari Rp0.' }, { status: 400 });
    }
    if (reason.length < 2) {
      return NextResponse.json({ error: 'Keterangan mutasi kas wajib diisi.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('add_shift_cash_movement', {
      p_store_id: storeId,
      p_shift_id: shiftId,
      p_movement_type: movementType,
      p_amount: amount,
      p_reason: reason,
    });

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: error.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true, movement: data as CashierShiftMovement }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
