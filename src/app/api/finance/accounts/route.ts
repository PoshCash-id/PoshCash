import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { FinanceAccount, FinanceAccountType } from '@/types/database';

interface CreateAccountBody {
  store_id?: string;
  code?: string;
  name?: string;
  account_type?: FinanceAccountType;
  normal_balance?: 'debit' | 'credit';
  parent_id?: string | null;
  is_postable?: boolean;
  is_pl_account?: boolean;
  is_active?: boolean;
}

const DEFAULT_NORMAL_BALANCE: Record<FinanceAccountType, 'debit' | 'credit'> = {
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  revenue: 'credit',
};

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const includeInactive = searchParams.get('include_inactive') === '1';

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const buildQuery = () => {
      let query = supabase
        .from('finance_accounts')
        .select('*')
        .eq('store_id', storeId)
        .order('code', { ascending: true });

      if (!includeInactive) {
        query = query.eq('is_active', true);
      }
      return query;
    };

    let { data, error } = await buildQuery();

    if (
      !error &&
      (!data || data.length === 0 || !data.some((acc) => acc.code === '1000'))
    ) {
      const { error: seedError } = await supabase.rpc('seed_default_finance_accounts', {
        p_store_id: storeId,
      });
      if (!seedError) {
        const refreshed = await buildQuery();
        data = refreshed.data;
        error = refreshed.error;
      }
    }

    if (error) {
      const msg =
        error.code === '42P01'
          ? 'Tabel finance_accounts belum tersedia. Jalankan migrasi 015 & 016 di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    return NextResponse.json({ accounts: (data ?? []) as FinanceAccount[] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as CreateAccountBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const code = (body.code ?? '').trim();
    const name = (body.name ?? '').trim();
    const accountType = body.account_type;

    if (!code) {
      return NextResponse.json({ error: 'Kode akun wajib diisi.' }, { status: 400 });
    }
    if (!name) {
      return NextResponse.json({ error: 'Nama akun wajib diisi.' }, { status: 400 });
    }
    if (!accountType || !DEFAULT_NORMAL_BALANCE[accountType]) {
      return NextResponse.json({ error: 'Kategori akun tidak valid.' }, { status: 400 });
    }

    const normalBalance =
      body.normal_balance === 'debit' || body.normal_balance === 'credit'
        ? body.normal_balance
        : DEFAULT_NORMAL_BALANCE[accountType];

    const isPlAccount =
      typeof body.is_pl_account === 'boolean'
        ? body.is_pl_account
        : accountType === 'revenue' || accountType === 'expense';

    const { data, error } = await supabase
      .from('finance_accounts')
      .insert({
        store_id: storeId,
        code,
        name,
        account_type: accountType,
        normal_balance: normalBalance,
        parent_id: body.parent_id?.trim() || null,
        is_postable: typeof body.is_postable === 'boolean' ? body.is_postable : true,
        is_pl_account: isPlAccount,
        is_system: false,
        is_active: typeof body.is_active === 'boolean' ? body.is_active : true,
      })
      .select('*')
      .single();

    if (error) {
      const msg =
        error.code === '23505'
          ? `Kode akun "${code}" sudah digunakan pada toko ini.`
          : error.message;
      return NextResponse.json({ error: msg }, { status: error.code === '23505' ? 409 : 400 });
    }

    return NextResponse.json({ ok: true, account: data as FinanceAccount }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
