import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import {
  BUSINESS_TYPE_VALUES,
  getBusinessTypeCookieName,
  normalizeBusinessType,
  type BusinessType,
} from '@/lib/business-profile';
import type { Store } from '@/types/database';

interface UpdateStoreSettingsBody {
  store_id?: string;
  name?: string;
  address?: string | null;
  phone?: string | null;
  receipt_footer?: string | null;
  tagline?: string | null;
  tax_id?: string | null;
  business_type?: string | null;
  default_tax_rate?: number;
  tax_inclusive?: boolean;
  service_charge_rate?: number;
  charge_fee_to_customer?: boolean;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    /column .*business_type.* does not exist|could not find the 'business_type' column.*schema cache/i.test(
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
      .from('stores')
      .select('*')
      .eq('id', storeId)
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Data profil toko tidak ditemukan.' },
        { status: 404 }
      );
    }

    const rawStore = data as Store;
    let resolvedBusinessType = rawStore.business_type;
    if (!resolvedBusinessType) {
      const cookieStore = await cookies();
      resolvedBusinessType = normalizeBusinessType(
        cookieStore.get(getBusinessTypeCookieName(storeId))?.value
      );
    }

    return NextResponse.json({
      store: {
        ...rawStore,
        business_type: normalizeBusinessType(resolvedBusinessType),
        webhook_secret: auth.role === 'owner' ? rawStore.webhook_secret : null,
      } as Store,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as UpdateStoreSettingsBody;

    const storeId = (body.store_id ?? '').trim();
    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const name = (body.name ?? '').trim();
    const address = body.address?.trim() || null;
    const phone = body.phone?.trim() || null;
    const receiptFooter = body.receipt_footer?.trim() || 'Terima kasih atas kunjungan Anda!';
    const tagline = body.tagline?.trim() || null;
    const taxId = body.tax_id?.trim() || null;
    const defaultTaxRate =
      body.default_tax_rate !== undefined ? Number(body.default_tax_rate) : null;
    const taxInclusive =
      typeof body.tax_inclusive === 'boolean' ? body.tax_inclusive : null;
    const serviceChargeRate =
      body.service_charge_rate !== undefined ? Number(body.service_charge_rate) : null;
    const chargeFeeToCustomer =
      typeof body.charge_fee_to_customer === 'boolean' ? body.charge_fee_to_customer : null;

    let requestedBusinessType: BusinessType | null = null;
    if (body.business_type !== undefined && body.business_type !== null) {
      const cleanBt = String(body.business_type).toLowerCase().trim();
      if (!BUSINESS_TYPE_VALUES.includes(cleanBt as BusinessType)) {
        return NextResponse.json(
          { error: 'Pilihan bidang usaha tidak valid.' },
          { status: 400 }
        );
      }
      requestedBusinessType = cleanBt as BusinessType;
    }

    if (
      defaultTaxRate !== null &&
      (!Number.isFinite(defaultTaxRate) || defaultTaxRate < 0 || defaultTaxRate > 100)
    ) {
      return NextResponse.json(
        { error: 'Tarif pajak harus antara 0% sampai 100%.' },
        { status: 400 }
      );
    }

    if (
      serviceChargeRate !== null &&
      (!Number.isFinite(serviceChargeRate) || serviceChargeRate < 0 || serviceChargeRate > 100)
    ) {
      return NextResponse.json(
        { error: 'Tarif service charge harus antara 0% sampai 100%.' },
        { status: 400 }
      );
    }

    if (!name) {
      return NextResponse.json(
        { error: 'Nama toko tidak boleh kosong.' },
        { status: 400 }
      );
    }

    if (name.length > 120) {
      return NextResponse.json(
        { error: 'Nama toko maksimal 120 karakter.' },
        { status: 400 }
      );
    }

    let { data, error } = await supabase.rpc('update_store_settings', {
      p_store_id: storeId,
      p_name: name,
      p_address: address,
      p_phone: phone,
      p_receipt_footer: receiptFooter,
      p_tagline: tagline,
      p_tax_id: taxId,
      p_default_tax_rate: defaultTaxRate,
      p_tax_inclusive: taxInclusive,
      p_service_charge_rate: serviceChargeRate,
      p_charge_fee_to_customer: chargeFeeToCustomer,
    });

    // Fallback aman bila migrasi 018 (parameter ke-11) belum dijalankan di Supabase
    if (error?.code === 'PGRST202') {
      const legacyRes = await supabase.rpc('update_store_settings', {
        p_store_id: storeId,
        p_name: name,
        p_address: address,
        p_phone: phone,
        p_receipt_footer: receiptFooter,
        p_tagline: tagline,
        p_tax_id: taxId,
        p_default_tax_rate: defaultTaxRate,
        p_tax_inclusive: taxInclusive,
        p_service_charge_rate: serviceChargeRate,
      });
      data = legacyRes.data;
      error = legacyRes.error;
    }

    let warningMsg: string | undefined;
    let savedStore: Store | null = null;

    if (error) {
      // Fallback aman bila migrasi 013 belum dijalankan di Supabase
      if (error.code === 'PGRST202') {
        const { data: fallbackStore, error: fallbackError } = await supabase
          .from('stores')
          .update({
            name,
            address,
            phone,
            receipt_footer: receiptFooter,
          })
          .eq('id', storeId)
          .select('*')
          .single();

        if (fallbackError || !fallbackStore) {
          return NextResponse.json(
            { error: fallbackError?.message || 'Gagal memperbarui pengaturan toko.' },
            { status: 400 }
          );
        }

        savedStore = fallbackStore as Store;
        warningMsg =
          'Profil utama tersimpan. Jalankan migrasi 013_store_settings_and_print_standards.sql di Supabase agar kolom opsional (Tagline & NPWP/NIB) juga aktif.';
      } else {
        const status = error.code === '42501' ? 403 : 400;
        return NextResponse.json({ error: error.message }, { status });
      }
    } else {
      savedStore = data as Store;
    }

    // Simpan profil bidang usaha secara aditif (tanpa mengubah signature RPC inti)
    let businessTypeStorageMode: 'supabase' | 'cookie_fallback' = 'supabase';
    let finalBusinessType = normalizeBusinessType(
      requestedBusinessType ?? savedStore?.business_type
    );

    if (requestedBusinessType) {
      const { data: btUpdated, error: btErr } = await supabase
        .from('stores')
        .update({ business_type: requestedBusinessType })
        .eq('id', storeId)
        .select('*')
        .single();

      if (!btErr && btUpdated) {
        savedStore = btUpdated as Store;
        finalBusinessType = normalizeBusinessType(savedStore.business_type);
      } else if (isMissingColumnError(btErr)) {
        businessTypeStorageMode = 'cookie_fallback';
      } else if (btErr) {
        return NextResponse.json(
          {
            error: `Profil utama tersimpan, namun gagal memperbarui bidang usaha: ${btErr.message}`,
          },
          { status: btErr.code === '42501' ? 403 : 400 }
        );
      }
    }

    const responseStore: Store = {
      ...(savedStore as Store),
      business_type: finalBusinessType,
    };

    const response = NextResponse.json({
      ok: true,
      store: responseStore,
      businessTypeStorageMode,
      ...(warningMsg ? { warning: warningMsg } : {}),
    });

    // Sinkronkan cookie per toko agar SSR & Client konsisten bahkan sebelum migrasi 020 dijalankan
    response.cookies.set(getBusinessTypeCookieName(storeId), finalBusinessType, {
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      sameSite: 'lax',
      httpOnly: false,
    });

    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
