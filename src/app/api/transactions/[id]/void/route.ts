import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface VoidRequestBody {
  store_id?: string;
  void_reason?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login kembali.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as VoidRequestBody;
    const storeId = (body.store_id ?? '').trim();
    const voidReason = (body.void_reason ?? '').trim();

    if (!storeId) {
      return NextResponse.json(
        { error: 'ID toko wajib disertakan.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (voidReason.length < 3) {
      return NextResponse.json(
        { error: 'Alasan void wajib diisi (minimal 3 karakter).', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const { data: updatedTransaction, error: rpcError } = await supabase.rpc('void_transaction', {
      p_store_id: storeId,
      p_transaction_id: id,
      p_void_reason: voidReason,
    });

    if (rpcError) {
      let statusCode = 400;
      let message = rpcError.message || 'Gagal melakukan void transaksi.';

      if (rpcError.code === '42501') {
        statusCode = 403;
      } else if (rpcError.code === 'PGRST202') {
        statusCode = 500;
        message =
          'Fungsi database void_transaction belum tersedia. Jalankan migrasi 006_void_transaction_rpc.sql di Supabase SQL Editor.';
      }

      return NextResponse.json(
        { error: message, code: rpcError.code ?? 'RPC_ERROR' },
        { status: statusCode }
      );
    }

    return NextResponse.json({ ok: true, transaction: updatedTransaction }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json(
      { error: `Gagal memproses void transaksi: ${message}`, code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}
