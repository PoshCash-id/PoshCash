import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  BUSINESS_TYPE_VALUES,
  getBusinessTypeCookieName,
  normalizeBusinessType,
  type BusinessType,
} from '@/lib/business-profile';
import { formatStaffName } from '@/lib/staff-name';

interface CreateStoreBody {
  name?: string;
  address?: string | null;
  phone?: string | null;
  business_type?: string | null;
  default_tax_rate?: number;
  receipt_footer?: string | null;
}

function isMissingBusinessTypeColumn(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    /column .*business_type.* does not exist|could not find the 'business_type' column.*schema cache/i.test(
      err.message ?? ''
    )
  );
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // 1. Pastikan sesi user valid di sisi server
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          error: 'Sesi login Anda tidak ditemukan atau sudah berakhir. Silakan login kembali.',
          code: 'UNAUTHORIZED',
        },
        { status: 401 }
      );
    }

    // 2. Cek apakah user sebenarnya sudah memiliki toko (mencegah duplikasi saat klik ulang)
    const { data: existingMembership } = await supabase
      .from('store_members')
      .select('store_id')
      .eq('user_id', user.id)
      .limit(1)
      .maybeSingle();

    if (existingMembership?.store_id) {
      return NextResponse.json(
        {
          ok: true,
          alreadyExists: true,
          store_id: existingMembership.store_id,
        },
        { status: 200 }
      );
    }

    // 3. Parse & validasi payload
    const body = (await request.json().catch(() => ({}))) as CreateStoreBody;
    const storeName = (body.name ?? '').trim();

    if (!storeName) {
      return NextResponse.json(
        { error: 'Nama toko wajib diisi.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const taxRate = Number(body.default_tax_rate ?? 0);
    if (Number.isNaN(taxRate) || taxRate < 0 || taxRate > 100) {
      return NextResponse.json(
        { error: 'Tarif pajak default harus antara 0 sampai 100%.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    let selectedBusinessType: BusinessType = 'fnb';
    if (body.business_type !== undefined && body.business_type !== null && String(body.business_type).trim() !== '') {
      const cleanBt = String(body.business_type).toLowerCase().trim();
      if (!BUSINESS_TYPE_VALUES.includes(cleanBt as BusinessType)) {
        return NextResponse.json(
          { error: 'Pilihan bidang usaha tidak valid.', code: 'VALIDATION_ERROR' },
          { status: 400 }
        );
      }
      selectedBusinessType = cleanBt as BusinessType;
    }

    // 4. Panggil RPC create_store_with_owner dengan sesi authenticated (tanda tangan RPC tetap utuh)
    const { data: createdStore, error: rpcError } = await supabase.rpc('create_store_with_owner', {
      p_name: storeName,
      p_address: body.address?.trim() || null,
      p_phone: body.phone?.trim() || null,
      p_default_tax_rate: taxRate,
      p_receipt_footer: body.receipt_footer?.trim() || 'Terima kasih atas kunjungan Anda!',
    });

    if (rpcError) {
      let friendlyMessage = rpcError.message || 'Gagal membuat toko.';
      let statusCode = 400;

      if (rpcError.code === '42501') {
        statusCode = 403;
        friendlyMessage =
          'Akses ditolak saat membuat toko (42501). Pastikan migrasi SQL 003_rpc_functions.sql & 005_onboarding_grants_fix.sql sudah dijalankan di Supabase.';
      } else if (rpcError.code === 'PGRST202') {
        statusCode = 500;
        friendlyMessage =
          'Fungsi database create_store_with_owner belum ditemukan. Silakan jalankan 003_rpc_functions.sql di Supabase SQL Editor.';
      }

      return NextResponse.json(
        {
          error: friendlyMessage,
          code: rpcError.code ?? 'RPC_ERROR',
          details: rpcError.details ?? rpcError.message,
        },
        { status: statusCode }
      );
    }

    // 5. Simpan business_type secara aditif segera setelah toko terbentuk
    const createdStoreRecord = (createdStore ?? {}) as Record<string, unknown>;
    const createdStoreId =
      typeof createdStoreRecord.id === 'string' ? createdStoreRecord.id : null;
    let finalStore: Record<string, unknown> = {
      ...createdStoreRecord,
      business_type: selectedBusinessType,
    };
    let businessTypeStorageMode: 'supabase' | 'cookie_fallback' = 'supabase';

    if (createdStoreId) {
      const metadataName =
        typeof user.user_metadata?.full_name === 'string'
          ? user.user_metadata.full_name
          : typeof user.user_metadata?.name === 'string'
            ? user.user_metadata.name
            : null;
      const ownerDisplayName = formatStaffName(metadataName || user.email, 'Owner');

      const [{ data: updatedStore, error: btErr }] = await Promise.all([
        supabase
          .from('stores')
          .update({ business_type: selectedBusinessType })
          .eq('id', createdStoreId)
          .select('*')
          .single(),
        // Aditif & non-blocking: simpan display_name & email owner ke store_members
        supabase
          .from('store_members')
          .update({
            display_name: ownerDisplayName,
            email: user.email ?? null,
          })
          .eq('store_id', createdStoreId)
          .eq('user_id', user.id),
      ]);

      if (!btErr && updatedStore) {
        finalStore = {
          ...(updatedStore as Record<string, unknown>),
          business_type: normalizeBusinessType(
            (updatedStore as { business_type?: string | null }).business_type
          ),
        };
      } else if (isMissingBusinessTypeColumn(btErr)) {
        businessTypeStorageMode = 'cookie_fallback';
      }
    }

    const response = NextResponse.json(
      {
        ok: true,
        store: finalStore,
        businessTypeStorageMode,
      },
      { status: 201 }
    );

    if (createdStoreId) {
      response.cookies.set(getBusinessTypeCookieName(createdStoreId), selectedBusinessType, {
        path: '/',
        maxAge: 60 * 60 * 24 * 365,
        sameSite: 'lax',
        httpOnly: false,
      });
    }

    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
    return NextResponse.json(
      { error: `Gagal memproses pembuatan toko: ${message}`, code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}
