import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

interface CreateStoreBody {
  name?: string;
  address?: string | null;
  phone?: string | null;
  default_tax_rate?: number;
  receipt_footer?: string | null;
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

    // 4. Panggil RPC create_store_with_owner dengan sesi authenticated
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

    return NextResponse.json(
      {
        ok: true,
        store: createdStore,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
    return NextResponse.json(
      { error: `Gagal memproses pembuatan toko: ${message}`, code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}
