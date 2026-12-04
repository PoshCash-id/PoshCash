-- =============================================================================
-- 015_finance_accounting_module.sql
-- Modul Keuangan Terintegrasi UMKM Warsita:
-- - Daftar Akun (Chart of Accounts / finance_accounts) dengan auto-seed UMKM
-- - Jurnal Manual (manual_journals & manual_journal_lines) dengan validasi Debit = Kredit
-- - RPC: seed_default_finance_accounts, create_manual_journal, void_manual_journal,
--        get_general_ledger (Buku Besar), get_balance_sheet (Neraca), get_cash_flow_report (Arus Kas)
-- - Isolasi penuh per store_id & khusus peran owner aktif
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: finance_accounts (Chart of Accounts per store_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (char_length(trim(code)) > 0),
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
    normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, code)
);

CREATE INDEX IF NOT EXISTS idx_finance_accounts_store
    ON public.finance_accounts(store_id, account_type, code);

DROP TRIGGER IF EXISTS trg_finance_accounts_updated_at ON public.finance_accounts;
CREATE TRIGGER trg_finance_accounts_updated_at
    BEFORE UPDATE ON public.finance_accounts
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. TABEL: manual_journals & manual_journal_lines
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manual_journals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    journal_number TEXT NOT NULL,
    journal_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE,
    description TEXT NOT NULL CHECK (char_length(trim(description)) > 0),
    reference TEXT,
    total_debit NUMERIC(14, 2) NOT NULL CHECK (total_debit > 0),
    total_credit NUMERIC(14, 2) NOT NULL CHECK (total_credit > 0),
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, journal_number),
    CONSTRAINT chk_manual_journal_balanced CHECK (ROUND(total_debit, 2) = ROUND(total_credit, 2))
);

CREATE INDEX IF NOT EXISTS idx_manual_journals_store_date
    ON public.manual_journals(store_id, journal_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_manual_journals_updated_at ON public.manual_journals;
CREATE TRIGGER trg_manual_journals_updated_at
    BEFORE UPDATE ON public.manual_journals
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE IF NOT EXISTS public.manual_journal_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    journal_id UUID NOT NULL REFERENCES public.manual_journals(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    description TEXT,
    debit NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (debit >= 0),
    credit NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_journal_line_side CHECK (
        (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_manual_journal_lines_journal
    ON public.manual_journal_lines(journal_id);
CREATE INDEX IF NOT EXISTS idx_manual_journal_lines_account
    ON public.manual_journal_lines(store_id, account_id);

-- -----------------------------------------------------------------------------
-- 3. RLS & GRANTS (KHUSUS OWNER AKTIF)
-- -----------------------------------------------------------------------------
ALTER TABLE public.finance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_journal_lines ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.finance_accounts,
    public.manual_journals,
    public.manual_journal_lines
TO authenticated;

DROP POLICY IF EXISTS "finance_accounts_owner_all" ON public.finance_accounts;
CREATE POLICY "finance_accounts_owner_all"
    ON public.finance_accounts FOR ALL
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "manual_journals_owner_all" ON public.manual_journals;
CREATE POLICY "manual_journals_owner_all"
    ON public.manual_journals FOR ALL
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "manual_journal_lines_owner_all" ON public.manual_journal_lines;
CREATE POLICY "manual_journal_lines_owner_all"
    ON public.manual_journal_lines FOR ALL
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 4. RPC: seed_default_finance_accounts (Idempoten, khusus owner aktif)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_default_finance_accounts(
    p_store_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_inserted INTEGER := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengakses modul Keuangan.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.finance_accounts (store_id, code, name, account_type, normal_balance, is_system)
    VALUES
        (p_store_id, '1101', 'Kas Tunai', 'asset', 'debit', TRUE),
        (p_store_id, '1102', 'Bank / QRIS / Transfer', 'asset', 'debit', TRUE),
        (p_store_id, '1201', 'Persediaan Barang & Bahan Baku', 'asset', 'debit', TRUE),
        (p_store_id, '1301', 'Peralatan & Perlengkapan Usaha', 'asset', 'debit', TRUE),
        (p_store_id, '2101', 'Hutang Supplier', 'liability', 'credit', TRUE),
        (p_store_id, '2102', 'Hutang Pajak (PB1 / PPN)', 'liability', 'credit', TRUE),
        (p_store_id, '2103', 'Kewajiban Lainnya', 'liability', 'credit', TRUE),
        (p_store_id, '3101', 'Modal Pemilik', 'equity', 'credit', TRUE),
        (p_store_id, '3201', 'Prive / Penarikan Pemilik', 'equity', 'debit', TRUE),
        (p_store_id, '4101', 'Pendapatan Penjualan', 'revenue', 'credit', TRUE),
        (p_store_id, '4201', 'Pendapatan Lain-lain', 'revenue', 'credit', TRUE),
        (p_store_id, '5101', 'Harga Pokok Penjualan (HPP)', 'expense', 'debit', TRUE),
        (p_store_id, '5201', 'Beban Operasional', 'expense', 'debit', TRUE),
        (p_store_id, '5202', 'Beban Lain-lain', 'expense', 'debit', TRUE)
    ON CONFLICT (store_id, code) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.seed_default_finance_accounts(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.seed_default_finance_accounts(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. RPC ATOMIK: create_manual_journal & void_manual_journal
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_manual_journal(
    p_store_id UUID,
    p_journal_date DATE,
    p_description TEXT,
    p_reference TEXT DEFAULT NULL,
    p_lines JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_desc TEXT := trim(COALESCE(p_description, ''));
    v_ref TEXT := NULLIF(trim(COALESCE(p_reference, '')), '');
    v_line_count INTEGER := 0;
    v_total_debit NUMERIC(14, 2) := 0;
    v_total_credit NUMERIC(14, 2) := 0;
    v_elem RECORD;
    v_acc_exists BOOLEAN;
    v_journal_number TEXT;
    v_journal public.manual_journals;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat membuat Jurnal Manual.' USING ERRCODE = '42501';
    END IF;

    IF p_journal_date IS NULL THEN
        RAISE EXCEPTION 'Tanggal jurnal wajib diisi.' USING ERRCODE = '22023';
    END IF;

    IF char_length(v_desc) < 2 THEN
        RAISE EXCEPTION 'Keterangan / memo jurnal wajib diisi.' USING ERRCODE = '22023';
    END IF;

    IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
        RAISE EXCEPTION 'Baris jurnal tidak valid.' USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_array_length(p_lines) INTO v_line_count;
    IF v_line_count < 2 THEN
        RAISE EXCEPTION 'Jurnal manual minimal memiliki 2 baris (Debit dan Kredit).' USING ERRCODE = '22023';
    END IF;

    FOR v_elem IN
        SELECT
            NULLIF(elem->>'account_id', '')::UUID AS account_id,
            ROUND(COALESCE((elem->>'debit')::NUMERIC, 0), 2) AS debit,
            ROUND(COALESCE((elem->>'credit')::NUMERIC, 0), 2) AS credit,
            NULLIF(trim(COALESCE(elem->>'description', '')), '') AS line_desc
        FROM jsonb_array_elements(p_lines) AS elem
    LOOP
        IF v_elem.account_id IS NULL THEN
            RAISE EXCEPTION 'Setiap baris jurnal harus memilih akun yang valid.' USING ERRCODE = '22023';
        END IF;

        IF NOT ((v_elem.debit > 0 AND v_elem.credit = 0) OR (v_elem.credit > 0 AND v_elem.debit = 0)) THEN
            RAISE EXCEPTION 'Setiap baris jurnal harus mengisi salah satu sisi Debit atau Kredit (> 0).' USING ERRCODE = '22023';
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.finance_accounts
            WHERE id = v_elem.account_id AND store_id = p_store_id AND is_active = TRUE
        ) INTO v_acc_exists;

        IF NOT v_acc_exists THEN
            RAISE EXCEPTION 'Akun pada baris jurnal tidak ditemukan di toko ini.' USING ERRCODE = 'P0002';
        END IF;

        v_total_debit := v_total_debit + v_elem.debit;
        v_total_credit := v_total_credit + v_elem.credit;
    END LOOP;

    IF v_total_debit <= 0 OR ROUND(v_total_debit, 2) <> ROUND(v_total_credit, 2) THEN
        RAISE EXCEPTION 'Jurnal tidak seimbang: Total Debit (Rp%) harus sama dengan Total Kredit (Rp%).',
            v_total_debit, v_total_credit
            USING ERRCODE = '22023';
    END IF;

    v_journal_number := 'JU-'
        || to_char(p_journal_date, 'YYYYMMDD')
        || '-'
        || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 5));

    INSERT INTO public.manual_journals (
        store_id, journal_number, journal_date, description, reference,
        total_debit, total_credit, status, created_by
    )
    VALUES (
        p_store_id, v_journal_number, p_journal_date, v_desc, v_ref,
        v_total_debit, v_total_credit, 'posted', v_user_id
    )
    RETURNING * INTO v_journal;

    INSERT INTO public.manual_journal_lines (
        store_id, journal_id, account_id, description, debit, credit
    )
    SELECT
        p_store_id,
        v_journal.id,
        (elem->>'account_id')::UUID,
        NULLIF(trim(COALESCE(elem->>'description', '')), ''),
        ROUND(COALESCE((elem->>'debit')::NUMERIC, 0), 2),
        ROUND(COALESCE((elem->>'credit')::NUMERIC, 0), 2)
    FROM jsonb_array_elements(p_lines) AS elem;

    RETURN to_jsonb(v_journal);
END;
$$;

REVOKE ALL ON FUNCTION public.create_manual_journal(UUID, DATE, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_manual_journal(UUID, DATE, TEXT, TEXT, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.void_manual_journal(
    p_store_id UUID,
    p_journal_id UUID
)
RETURNS public.manual_journals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_journal public.manual_journals;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat membatalkan Jurnal Manual.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.manual_journals
    SET status = 'voided'
    WHERE id = p_journal_id
      AND store_id = p_store_id
      AND status = 'posted'
    RETURNING * INTO v_journal;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Jurnal tidak ditemukan atau sudah dibatalkan sebelumnya.' USING ERRCODE = 'P0002';
    END IF;

    RETURN v_journal;
END;
$$;

REVOKE ALL ON FUNCTION public.void_manual_journal(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_manual_journal(UUID, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC: get_general_ledger (Buku Besar per Akun & Periode)
-- Menggabungkan Jurnal Manual + mutasi operasional toko sesuai akun sistem
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_general_ledger(
    p_store_id UUID,
    p_account_id UUID,
    p_from_date DATE,
    p_to_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_acc public.finance_accounts;
    v_opening_balance NUMERIC(14, 2) := 0;
    v_total_debit NUMERIC(14, 2) := 0;
    v_total_credit NUMERIC(14, 2) := 0;
    v_running NUMERIC(14, 2) := 0;
    v_entries JSONB := '[]'::JSONB;
    v_row RECORD;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengakses Buku Besar.' USING ERRCODE = '42501';
    END IF;

    IF p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date THEN
        RAISE EXCEPTION 'Rentang tanggal Buku Besar tidak valid.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_acc
    FROM public.finance_accounts
    WHERE id = p_account_id AND store_id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Akun tidak ditemukan di toko ini.' USING ERRCODE = 'P0002';
    END IF;

    -- Bangun seluruh mutasi akun (sebelum p_from_date untuk saldo awal, dan dalam periode)
    WITH raw_entries AS (
        -- 1. Jurnal Manual (semua akun)
        SELECT
            mj.journal_date AS entry_date,
            mj.created_at AS sort_ts,
            mj.journal_number AS ref_no,
            'Jurnal Manual'::TEXT AS source,
            COALESCE(mjl.description, mj.description) AS description,
            mjl.debit,
            mjl.credit
        FROM public.manual_journal_lines mjl
        INNER JOIN public.manual_journals mj ON mj.id = mjl.journal_id
        WHERE mjl.store_id = p_store_id
          AND mjl.account_id = v_acc.id
          AND mj.status = 'posted'
          AND mj.journal_date <= p_to_date

        UNION ALL

        -- 2. Penjualan Tunai -> 1101 Kas Tunai (Debit)
        SELECT
            (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
            t.created_at,
            t.receipt_number,
            'Penjualan POS',
            'Penjualan Tunai ' || t.receipt_number,
            t.total_amount,
            0::NUMERIC(14, 2)
        FROM public.transactions t
        WHERE v_acc.code = '1101'
          AND t.store_id = p_store_id
          AND t.status = 'completed'
          AND t.payment_method = 'cash'
          AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE <= p_to_date

        UNION ALL

        -- 3. Penjualan Non-Tunai -> 1102 Bank/QRIS (Debit)
        SELECT
            (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
            t.created_at,
            t.receipt_number,
            'Penjualan POS',
            'Penjualan ' || upper(t.payment_method::text) || ' ' || t.receipt_number,
            t.total_amount,
            0::NUMERIC(14, 2)
        FROM public.transactions t
        WHERE v_acc.code = '1102'
          AND t.store_id = p_store_id
          AND t.status = 'completed'
          AND t.payment_method <> 'cash'
          AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE <= p_to_date

        UNION ALL

        -- 4. Pembayaran Pengeluaran Operasional -> 1101 Kas Tunai (Kredit)
        SELECT
            e.expense_date,
            e.created_at,
            'EXP-' || upper(substr(replace(e.id::TEXT, '-', ''), 1, 6)),
            'Pengeluaran',
            e.category || COALESCE(' — ' || e.description, ''),
            0::NUMERIC(14, 2),
            e.amount
        FROM public.expenses e
        WHERE v_acc.code = '1101'
          AND e.store_id = p_store_id
          AND e.expense_date <= p_to_date

        UNION ALL

        -- 5. Pembayaran Pembelian Supplier -> 1101 (cash) / 1102 (qris/transfer) (Kredit)
        SELECT
            pp.payment_date,
            pp.created_at,
            p.invoice_number,
            'Pembelian Supplier',
            'Bayar Supplier (' || upper(pp.payment_method::text) || ') ' || p.invoice_number,
            0::NUMERIC(14, 2),
            pp.amount
        FROM public.purchase_payments pp
        INNER JOIN public.purchases p ON p.id = pp.purchase_id
        WHERE p.store_id = p_store_id
          AND p.status = 'completed'
          AND pp.payment_date <= p_to_date
          AND (
              (v_acc.code = '1101' AND pp.payment_method = 'cash')
              OR (v_acc.code = '1102' AND pp.payment_method <> 'cash')
          )

        UNION ALL

        -- 6. Pendapatan Penjualan -> 4101 (Kredit, omzet bersih non-pajak)
        SELECT
            (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
            t.created_at,
            t.receipt_number,
            'Penjualan POS',
            'Omzet Penjualan ' || t.receipt_number,
            0::NUMERIC(14, 2),
            GREATEST(0, t.total_amount - t.tax_amount)
        FROM public.transactions t
        WHERE v_acc.code = '4101'
          AND t.store_id = p_store_id
          AND t.status = 'completed'
          AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE <= p_to_date

        UNION ALL

        -- 7. HPP Penjualan -> 5101 (Debit)
        SELECT
            (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
            t.created_at,
            t.receipt_number,
            'HPP Penjualan',
            'HPP Transaksi ' || t.receipt_number,
            COALESCE((SELECT SUM(ti.line_cogs) FROM public.transaction_items ti WHERE ti.transaction_id = t.id), 0),
            0::NUMERIC(14, 2)
        FROM public.transactions t
        WHERE v_acc.code = '5101'
          AND t.store_id = p_store_id
          AND t.status = 'completed'
          AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE <= p_to_date

        UNION ALL

        -- 8. Beban Operasional -> 5201 (Debit)
        SELECT
            e.expense_date,
            e.created_at,
            'EXP-' || upper(substr(replace(e.id::TEXT, '-', ''), 1, 6)),
            'Pengeluaran',
            e.category || COALESCE(' — ' || e.description, ''),
            e.amount,
            0::NUMERIC(14, 2)
        FROM public.expenses e
        WHERE v_acc.code = '5201'
          AND e.store_id = p_store_id
          AND e.expense_date <= p_to_date

        UNION ALL

        -- 9. Hutang Supplier -> 2101 (Pembelian Kredit, Pembayaran Debit)
        SELECT
            p.purchase_date,
            p.created_at,
            p.invoice_number,
            'Pembelian Supplier',
            'Nota Pembelian ' || p.invoice_number,
            0::NUMERIC(14, 2),
            p.total_amount
        FROM public.purchases p
        WHERE v_acc.code = '2101'
          AND p.store_id = p_store_id
          AND p.status = 'completed'
          AND p.purchase_date <= p_to_date

        UNION ALL

        SELECT
            pp.payment_date,
            pp.created_at,
            p.invoice_number,
            'Pelunasan Supplier',
            'Pembayaran Nota ' || p.invoice_number,
            pp.amount,
            0::NUMERIC(14, 2)
        FROM public.purchase_payments pp
        INNER JOIN public.purchases p ON p.id = pp.purchase_id
        WHERE v_acc.code = '2101'
          AND p.store_id = p_store_id
          AND p.status = 'completed'
          AND pp.payment_date <= p_to_date
    )
    SELECT COALESCE(
        SUM(
            CASE
                WHEN v_acc.normal_balance = 'debit' THEN (debit - credit)
                ELSE (credit - debit)
            END
        ),
        0
    )
    INTO v_opening_balance
    FROM raw_entries
    WHERE entry_date < p_from_date;

    v_running := v_opening_balance;

    FOR v_row IN
        WITH raw_entries AS (
            SELECT
                mj.journal_date AS entry_date,
                mj.created_at AS sort_ts,
                mj.journal_number AS ref_no,
                'Jurnal Manual'::TEXT AS source,
                COALESCE(mjl.description, mj.description) AS description,
                mjl.debit,
                mjl.credit
            FROM public.manual_journal_lines mjl
            INNER JOIN public.manual_journals mj ON mj.id = mjl.journal_id
            WHERE mjl.store_id = p_store_id
              AND mjl.account_id = v_acc.id
              AND mj.status = 'posted'
              AND mj.journal_date >= p_from_date
              AND mj.journal_date <= p_to_date

            UNION ALL

            SELECT
                (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
                t.created_at,
                t.receipt_number,
                'Penjualan POS',
                'Penjualan Tunai ' || t.receipt_number,
                t.total_amount,
                0::NUMERIC(14, 2)
            FROM public.transactions t
            WHERE v_acc.code = '1101'
              AND t.store_id = p_store_id
              AND t.status = 'completed'
              AND t.payment_method = 'cash'
              AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
                t.created_at,
                t.receipt_number,
                'Penjualan POS',
                'Penjualan ' || upper(t.payment_method::text) || ' ' || t.receipt_number,
                t.total_amount,
                0::NUMERIC(14, 2)
            FROM public.transactions t
            WHERE v_acc.code = '1102'
              AND t.store_id = p_store_id
              AND t.status = 'completed'
              AND t.payment_method <> 'cash'
              AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                e.expense_date,
                e.created_at,
                'EXP-' || upper(substr(replace(e.id::TEXT, '-', ''), 1, 6)),
                'Pengeluaran',
                e.category || COALESCE(' — ' || e.description, ''),
                0::NUMERIC(14, 2),
                e.amount
            FROM public.expenses e
            WHERE v_acc.code = '1101'
              AND e.store_id = p_store_id
              AND e.expense_date BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                pp.payment_date,
                pp.created_at,
                p.invoice_number,
                'Pembelian Supplier',
                'Bayar Supplier (' || upper(pp.payment_method::text) || ') ' || p.invoice_number,
                0::NUMERIC(14, 2),
                pp.amount
            FROM public.purchase_payments pp
            INNER JOIN public.purchases p ON p.id = pp.purchase_id
            WHERE p.store_id = p_store_id
              AND p.status = 'completed'
              AND pp.payment_date BETWEEN p_from_date AND p_to_date
              AND (
                  (v_acc.code = '1101' AND pp.payment_method = 'cash')
                  OR (v_acc.code = '1102' AND pp.payment_method <> 'cash')
              )

            UNION ALL

            SELECT
                (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
                t.created_at,
                t.receipt_number,
                'Penjualan POS',
                'Omzet Penjualan ' || t.receipt_number,
                0::NUMERIC(14, 2),
                GREATEST(0, t.total_amount - t.tax_amount)
            FROM public.transactions t
            WHERE v_acc.code = '4101'
              AND t.store_id = p_store_id
              AND t.status = 'completed'
              AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE,
                t.created_at,
                t.receipt_number,
                'HPP Penjualan',
                'HPP Transaksi ' || t.receipt_number,
                COALESCE((SELECT SUM(ti.line_cogs) FROM public.transaction_items ti WHERE ti.transaction_id = t.id), 0),
                0::NUMERIC(14, 2)
            FROM public.transactions t
            WHERE v_acc.code = '5101'
              AND t.store_id = p_store_id
              AND t.status = 'completed'
              AND (t.created_at AT TIME ZONE 'Asia/Jakarta')::DATE BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                e.expense_date,
                e.created_at,
                'EXP-' || upper(substr(replace(e.id::TEXT, '-', ''), 1, 6)),
                'Pengeluaran',
                e.category || COALESCE(' — ' || e.description, ''),
                e.amount,
                0::NUMERIC(14, 2)
            FROM public.expenses e
            WHERE v_acc.code = '5201'
              AND e.store_id = p_store_id
              AND e.expense_date BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                p.purchase_date,
                p.created_at,
                p.invoice_number,
                'Pembelian Supplier',
                'Nota Pembelian ' || p.invoice_number,
                0::NUMERIC(14, 2),
                p.total_amount
            FROM public.purchases p
            WHERE v_acc.code = '2101'
              AND p.store_id = p_store_id
              AND p.status = 'completed'
              AND p.purchase_date BETWEEN p_from_date AND p_to_date

            UNION ALL

            SELECT
                pp.payment_date,
                pp.created_at,
                p.invoice_number,
                'Pelunasan Supplier',
                'Pembayaran Nota ' || p.invoice_number,
                pp.amount,
                0::NUMERIC(14, 2)
            FROM public.purchase_payments pp
            INNER JOIN public.purchases p ON p.id = pp.purchase_id
            WHERE v_acc.code = '2101'
              AND p.store_id = p_store_id
              AND p.status = 'completed'
              AND pp.payment_date BETWEEN p_from_date AND p_to_date
        )
        SELECT * FROM raw_entries
        WHERE (debit > 0 OR credit > 0)
        ORDER BY entry_date ASC, sort_ts ASC
    LOOP
        v_total_debit := v_total_debit + v_row.debit;
        v_total_credit := v_total_credit + v_row.credit;
        IF v_acc.normal_balance = 'debit' THEN
            v_running := v_running + (v_row.debit - v_row.credit);
        ELSE
            v_running := v_running + (v_row.credit - v_row.debit);
        END IF;

        v_entries := v_entries || jsonb_build_object(
            'entry_date', v_row.entry_date,
            'ref_no', v_row.ref_no,
            'source', v_row.source,
            'description', v_row.description,
            'debit', v_row.debit,
            'credit', v_row.credit,
            'running_balance', v_running
        );
    END LOOP;

    RETURN jsonb_build_object(
        'account', to_jsonb(v_acc),
        'from_date', p_from_date,
        'to_date', p_to_date,
        'opening_balance', v_opening_balance,
        'total_debit', v_total_debit,
        'total_credit', v_total_credit,
        'closing_balance', v_running,
        'entries', v_entries
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_general_ledger(UUID, UUID, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_general_ledger(UUID, UUID, DATE, DATE) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC: get_balance_sheet (Neraca per Tanggal)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_balance_sheet(
    p_store_id UUID,
    p_as_of_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_as_of_ts TIMESTAMPTZ;
    v_cash_sales NUMERIC(14, 2) := 0;
    v_non_cash_sales NUMERIC(14, 2) := 0;
    v_tax_collected NUMERIC(14, 2) := 0;
    v_net_sales NUMERIC(14, 2) := 0;
    v_total_cogs NUMERIC(14, 2) := 0;
    v_total_expenses NUMERIC(14, 2) := 0;
    v_cash_purchase_paid NUMERIC(14, 2) := 0;
    v_bank_purchase_paid NUMERIC(14, 2) := 0;
    v_supplier_payable NUMERIC(14, 2) := 0;
    v_inventory_value NUMERIC(14, 2) := 0;
    v_manual_cash NUMERIC(14, 2) := 0;
    v_manual_bank NUMERIC(14, 2) := 0;
    v_manual_equip NUMERIC(14, 2) := 0;
    v_manual_other_assets NUMERIC(14, 2) := 0;
    v_manual_liab_other NUMERIC(14, 2) := 0;
    v_manual_tax_liab NUMERIC(14, 2) := 0;
    v_manual_capital NUMERIC(14, 2) := 0;
    v_manual_prive NUMERIC(14, 2) := 0;
    v_manual_rev NUMERIC(14, 2) := 0;
    v_manual_exp NUMERIC(14, 2) := 0;
    v_cash_balance NUMERIC(14, 2) := 0;
    v_bank_balance NUMERIC(14, 2) := 0;
    v_retained_earnings NUMERIC(14, 2) := 0;
    v_total_assets NUMERIC(14, 2) := 0;
    v_total_liabilities NUMERIC(14, 2) := 0;
    v_total_equity NUMERIC(14, 2) := 0;
    v_diff NUMERIC(14, 2) := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengakses Neraca.' USING ERRCODE = '42501';
    END IF;

    v_as_of_ts := (p_as_of_date::TEXT || ' 23:59:59.999+07')::TIMESTAMPTZ;

    -- Penjualan & Pajak s/d p_as_of_date
    SELECT
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN payment_method <> 'cash' THEN total_amount ELSE 0 END), 0),
        COALESCE(SUM(tax_amount), 0),
        COALESCE(SUM(GREATEST(0, total_amount - tax_amount)), 0)
    INTO v_cash_sales, v_non_cash_sales, v_tax_collected, v_net_sales
    FROM public.transactions
    WHERE store_id = p_store_id
      AND status = 'completed'
      AND created_at <= v_as_of_ts;

    -- HPP s/d p_as_of_date
    SELECT COALESCE(SUM(ti.line_cogs), 0)
    INTO v_total_cogs
    FROM public.transaction_items ti
    INNER JOIN public.transactions t ON t.id = ti.transaction_id
    WHERE t.store_id = p_store_id
      AND t.status = 'completed'
      AND t.created_at <= v_as_of_ts;

    -- Pengeluaran operasional s/d p_as_of_date
    SELECT COALESCE(SUM(amount), 0)
    INTO v_total_expenses
    FROM public.expenses
    WHERE store_id = p_store_id
      AND expense_date <= p_as_of_date;

    -- Pembayaran pembelian supplier s/d p_as_of_date
    SELECT
        COALESCE(SUM(CASE WHEN pp.payment_method = 'cash' THEN pp.amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN pp.payment_method <> 'cash' THEN pp.amount ELSE 0 END), 0)
    INTO v_cash_purchase_paid, v_bank_purchase_paid
    FROM public.purchase_payments pp
    INNER JOIN public.purchases p ON p.id = pp.purchase_id
    WHERE p.store_id = p_store_id
      AND p.status = 'completed'
      AND pp.payment_date <= p_as_of_date;

    -- Sisa Hutang Supplier per tanggal
    SELECT COALESCE(
        SUM(
            GREATEST(
                0,
                p.total_amount - COALESCE((
                    SELECT SUM(pp.amount)
                    FROM public.purchase_payments pp
                    WHERE pp.purchase_id = p.id
                      AND pp.payment_date <= p_as_of_date
                ), 0)
            )
        ),
        0
    )
    INTO v_supplier_payable
    FROM public.purchases p
    WHERE p.store_id = p_store_id
      AND p.status = 'completed'
      AND p.purchase_date <= p_as_of_date;

    -- Estimasi Nilai Persediaan aktif (produk jadi + bahan baku)
    SELECT
        COALESCE((SELECT SUM(stock * cost_price) FROM public.products WHERE store_id = p_store_id AND is_active = TRUE), 0)
        + COALESCE((SELECT SUM(current_stock * unit_cost) FROM public.ingredients WHERE store_id = p_store_id AND is_active = TRUE), 0)
    INTO v_inventory_value;

    -- Agregasi Jurnal Manual (status = posted s/d p_as_of_date)
    SELECT
        COALESCE(SUM(CASE WHEN fa.code = '1101' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '1102' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '1301' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.account_type = 'asset' AND fa.code NOT IN ('1101', '1102', '1201', '1301') THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '2102' THEN mjl.credit - mjl.debit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.account_type = 'liability' AND fa.code NOT IN ('2101', '2102') THEN mjl.credit - mjl.debit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '3101' THEN mjl.credit - mjl.debit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '3201' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.account_type = 'revenue' THEN mjl.credit - mjl.debit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.account_type = 'expense' THEN mjl.debit - mjl.credit ELSE 0 END), 0)
    INTO
        v_manual_cash, v_manual_bank, v_manual_equip, v_manual_other_assets,
        v_manual_tax_liab, v_manual_liab_other,
        v_manual_capital, v_manual_prive,
        v_manual_rev, v_manual_exp
    FROM public.manual_journal_lines mjl
    INNER JOIN public.manual_journals mj ON mj.id = mjl.journal_id
    INNER JOIN public.finance_accounts fa ON fa.id = mjl.account_id
    WHERE mjl.store_id = p_store_id
      AND mj.status = 'posted'
      AND mj.journal_date <= p_as_of_date;

    v_cash_balance := ROUND((v_cash_sales - v_total_expenses - v_cash_purchase_paid + v_manual_cash)::NUMERIC, 2);
    v_bank_balance := ROUND((v_non_cash_sales - v_bank_purchase_paid + v_manual_bank)::NUMERIC, 2);

    v_total_assets := ROUND((v_cash_balance + v_bank_balance + v_inventory_value + v_manual_equip + v_manual_other_assets)::NUMERIC, 2);
    v_total_liabilities := ROUND((v_supplier_payable + v_tax_collected + v_manual_tax_liab + v_manual_liab_other)::NUMERIC, 2);

    v_retained_earnings := ROUND(((v_net_sales + v_manual_rev) - (v_total_cogs + v_total_expenses + v_manual_exp))::NUMERIC, 2);
    v_total_equity := ROUND((v_manual_capital - v_manual_prive + v_retained_earnings)::NUMERIC, 2);
    v_diff := ROUND((v_total_assets - (v_total_liabilities + v_total_equity))::NUMERIC, 2);

    RETURN jsonb_build_object(
        'as_of_date', p_as_of_date,
        'assets', jsonb_build_array(
            jsonb_build_object('code', '1101', 'name', 'Kas Tunai', 'amount', v_cash_balance),
            jsonb_build_object('code', '1102', 'name', 'Bank / QRIS / Transfer', 'amount', v_bank_balance),
            jsonb_build_object('code', '1201', 'name', 'Persediaan Barang & Bahan Baku', 'amount', ROUND(v_inventory_value, 2)),
            jsonb_build_object('code', '1301', 'name', 'Peralatan & Aset Tetap (Jurnal Manual)', 'amount', ROUND(v_manual_equip + v_manual_other_assets, 2))
        ),
        'liabilities', jsonb_build_array(
            jsonb_build_object('code', '2101', 'name', 'Hutang Supplier', 'amount', ROUND(v_supplier_payable, 2)),
            jsonb_build_object('code', '2102', 'name', 'Hutang Pajak (PB1 / PPN)', 'amount', ROUND(v_tax_collected + v_manual_tax_liab, 2)),
            jsonb_build_object('code', '2103', 'name', 'Kewajiban Lainnya (Jurnal Manual)', 'amount', ROUND(v_manual_liab_other, 2))
        ),
        'equity', jsonb_build_array(
            jsonb_build_object('code', '3101', 'name', 'Modal Pemilik (Jurnal Manual)', 'amount', ROUND(v_manual_capital, 2)),
            jsonb_build_object('code', '3201', 'name', 'Prive / Penarikan Pemilik', 'amount', ROUND(-v_manual_prive, 2)),
            jsonb_build_object('code', '3301', 'name', 'Laba / (Rugi) Berjalan', 'amount', v_retained_earnings)
        ),
        'total_assets', v_total_assets,
        'total_liabilities', v_total_liabilities,
        'total_equity', v_total_equity,
        'total_liabilities_and_equity', ROUND(v_total_liabilities + v_total_equity, 2),
        'difference', v_diff,
        'is_balanced', ABS(v_diff) < 1
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_balance_sheet(UUID, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_balance_sheet(UUID, DATE) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPC: get_cash_flow_report (Laporan Arus Kas per Periode)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_cash_flow_report(
    p_store_id UUID,
    p_from_date DATE,
    p_to_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_from_ts TIMESTAMPTZ;
    v_to_ts TIMESTAMPTZ;
    v_sales_cash NUMERIC(14, 2) := 0;
    v_sales_non_cash NUMERIC(14, 2) := 0;
    v_expenses_out NUMERIC(14, 2) := 0;
    v_purchases_out NUMERIC(14, 2) := 0;
    v_manual_in NUMERIC(14, 2) := 0;
    v_manual_out NUMERIC(14, 2) := 0;
    v_total_in NUMERIC(14, 2) := 0;
    v_total_out NUMERIC(14, 2) := 0;
    v_net_cash_flow NUMERIC(14, 2) := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengakses Arus Kas.' USING ERRCODE = '42501';
    END IF;

    IF p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date THEN
        RAISE EXCEPTION 'Rentang tanggal Arus Kas tidak valid.' USING ERRCODE = '22023';
    END IF;

    v_from_ts := (p_from_date::TEXT || ' 00:00:00+07')::TIMESTAMPTZ;
    v_to_ts := (p_to_date::TEXT || ' 23:59:59.999+07')::TIMESTAMPTZ;

    SELECT
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN payment_method <> 'cash' THEN total_amount ELSE 0 END), 0)
    INTO v_sales_cash, v_sales_non_cash
    FROM public.transactions
    WHERE store_id = p_store_id
      AND status = 'completed'
      AND created_at >= v_from_ts
      AND created_at <= v_to_ts;

    SELECT COALESCE(SUM(amount), 0)
    INTO v_expenses_out
    FROM public.expenses
    WHERE store_id = p_store_id
      AND expense_date BETWEEN p_from_date AND p_to_date;

    SELECT COALESCE(SUM(pp.amount), 0)
    INTO v_purchases_out
    FROM public.purchase_payments pp
    INNER JOIN public.purchases p ON p.id = pp.purchase_id
    WHERE p.store_id = p_store_id
      AND p.status = 'completed'
      AND pp.payment_date BETWEEN p_from_date AND p_to_date;

    SELECT
        COALESCE(SUM(mjl.debit), 0),
        COALESCE(SUM(mjl.credit), 0)
    INTO v_manual_in, v_manual_out
    FROM public.manual_journal_lines mjl
    INNER JOIN public.manual_journals mj ON mj.id = mjl.journal_id
    INNER JOIN public.finance_accounts fa ON fa.id = mjl.account_id
    WHERE mjl.store_id = p_store_id
      AND mj.status = 'posted'
      AND mj.journal_date BETWEEN p_from_date AND p_to_date
      AND fa.code IN ('1101', '1102');

    v_total_in := ROUND((v_sales_cash + v_sales_non_cash + v_manual_in)::NUMERIC, 2);
    v_total_out := ROUND((v_expenses_out + v_purchases_out + v_manual_out)::NUMERIC, 2);
    v_net_cash_flow := ROUND((v_total_in - v_total_out)::NUMERIC, 2);

    RETURN jsonb_build_object(
        'from_date', p_from_date,
        'to_date', p_to_date,
        'inflows', jsonb_build_array(
            jsonb_build_object('label', 'Penerimaan Penjualan Tunai (POS)', 'amount', ROUND(v_sales_cash, 2)),
            jsonb_build_object('label', 'Penerimaan Penjualan QRIS & Transfer (POS)', 'amount', ROUND(v_sales_non_cash, 2)),
            jsonb_build_object('label', 'Kas / Bank Masuk dari Jurnal Manual', 'amount', ROUND(v_manual_in, 2))
        ),
        'outflows', jsonb_build_array(
            jsonb_build_object('label', 'Pengeluaran Operasional (Beban Usaha)', 'amount', ROUND(v_expenses_out, 2)),
            jsonb_build_object('label', 'Pembayaran Pembelian & Hutang Supplier', 'amount', ROUND(v_purchases_out, 2)),
            jsonb_build_object('label', 'Kas / Bank Keluar dari Jurnal Manual', 'amount', ROUND(v_manual_out, 2))
        ),
        'total_cash_in', v_total_in,
        'total_cash_out', v_total_out,
        'net_cash_flow', v_net_cash_flow
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_cash_flow_report(UUID, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cash_flow_report(UUID, DATE, DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
