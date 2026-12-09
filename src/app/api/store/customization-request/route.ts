import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { BusinessCustomizationRequest } from '@/types/enterprise';

function isTableMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /relation .*business_customization_requests.* does not exist|could not find the table .*business_customization_requests.* in the schema cache/i.test(
      err.message ?? ''
    )
  );
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir', 'produksi']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase
      .from('business_customization_requests')
      .select('*')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (isTableMissing(error)) {
      return NextResponse.json({ storageMode: 'local_fallback', requests: [] });
    }

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({
      storageMode: 'supabase',
      requests: (data ?? []) as BusinessCustomizationRequest[],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as {
      store_id?: string;
      current_business_type?: string;
      target_business_type?: string;
      requested_needs?: string[];
      notes?: string | null;
      contact_phone?: string | null;
    };

    const storeId = (body.store_id ?? '').trim();
    const auth = await requireApiRole(supabase, storeId, ['owner', 'kasir', 'produksi']);
    if (!auth.ok) return auth.response;

    const targetBusiness = (body.target_business_type ?? '').trim();
    if (!targetBusiness) {
      return NextResponse.json(
        { error: 'Silakan pilih atau tuliskan bidang usaha yang diinginkan.' },
        { status: 400 }
      );
    }

    const needs = Array.isArray(body.requested_needs)
      ? body.requested_needs.map((n) => String(n).trim()).filter(Boolean)
      : [];
    const notes = body.notes?.trim() || null;
    const contactPhone = body.contact_phone?.trim() || null;
    const currentBusiness = (body.current_business_type ?? 'fnb').trim() || 'fnb';

    const fallbackRecord: BusinessCustomizationRequest = {
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `req-${Date.now()}`,
      store_id: storeId,
      current_business_type: currentBusiness,
      target_business_type: targetBusiness,
      requested_needs: needs,
      notes,
      contact_phone: contactPhone,
      status: 'submitted',
      created_by_email: auth.userEmail || '',
      created_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('business_customization_requests')
      .insert({
        store_id: storeId,
        current_business_type: currentBusiness,
        target_business_type: targetBusiness,
        requested_needs: needs,
        notes,
        contact_phone: contactPhone,
        status: 'submitted',
        created_by: auth.userId,
        created_by_email: auth.userEmail || '',
      })
      .select('*')
      .single();

    if (isTableMissing(error)) {
      return NextResponse.json({
        ok: true,
        storageMode: 'local_fallback',
        request: fallbackRecord,
      });
    }

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      storageMode: 'supabase',
      request: data as BusinessCustomizationRequest,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
