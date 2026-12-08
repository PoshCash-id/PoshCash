import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { CashierShift, CashierShiftMovement, ShiftLiveSummary } from '@/types/database';

interface OpenShiftBody {
  store_id?: string;
  opening_cash?: number;
  notes?: string | null;
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const { data: shifts, error } = await supabase
      .from('cashier_shifts')
      .select('*')
      .eq('store_id', storeId)
      .order('opened_at', { ascending: false })
      .limit(30);

    if (error) {
      const msg =
        error.code === '42P01'
          ? 'Tabel cashier_shifts belum tersedia. Jalankan migrasi 014_shifts_open_bills_variants_tax_service.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const shiftList = (shifts ?? []) as CashierShift[];
    const myActiveShift =
      shiftList.find((s) => s.cashier_id === auth.userId && s.status === 'open') ?? null;

    let activeSummary: ShiftLiveSummary | null = null;
    let activeMovements: CashierShiftMovement[] = [];

    if (myActiveShift) {
      const [{ data: sumData }, { data: movData }] = await Promise.all([
        supabase.rpc('get_shift_live_summary', {
          p_store_id: storeId,
          p_shift_id: myActiveShift.id,
        }),
        supabase
          .from('cashier_shift_movements')
          .select('*')
          .eq('store_id', storeId)
          .eq('shift_id', myActiveShift.id)
          .order('created_at', { ascending: false }),
      ]);
      if (sumData) {
        activeSummary = sumData as ShiftLiveSummary;
      }
      activeMovements = (movData ?? []) as CashierShiftMovement[];
    }

    return NextResponse.json({
      activeShift: myActiveShift,
      activeSummary,
      activeMovements,
      shifts: shiftList,
      role: auth.role,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as OpenShiftBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir']);
    if (!auth.ok) return auth.response;

    const openingCash = Number(body.opening_cash ?? 0);
    if (!Number.isFinite(openingCash) || openingCash < 0) {
      return NextResponse.json(
        { error: 'Modal awal kasir harus berupa angka >= 0.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('open_cashier_shift', {
      p_store_id: storeId,
      p_opening_cash: openingCash,
      p_notes: body.notes?.trim() || null,
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database open_cashier_shift belum tersedia. Jalankan migrasi 014_shifts_open_bills_variants_tax_service.sql.'
          : error.message;
      return NextResponse.json(
        { error: msg },
        { status: error.code === '42501' ? 403 : error.code === '23505' ? 409 : 400 }
      );
    }

    return NextResponse.json({ ok: true, shift: data as CashierShift }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
