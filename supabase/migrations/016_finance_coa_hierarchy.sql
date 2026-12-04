-- =============================================================================
-- 016_finance_coa_hierarchy.sql
-- Manajemen Daftar Akun / Chart of Accounts (COA) Hierarki Induk-Anak
-- - Tambah kolom parent_id, is_postable, is_pl_account pada finance_accounts
-- - Perbarui seed_default_finance_accounts dengan 5 akun grup induk + relasi parent_id
-- - Tambah RPC update_finance_account (edit nama, parent, postable, is_active) khusus owner
-- - Perbarui create_manual_journal agar hanya mengizinkan akun is_postable = TRUE
-- - Perbarui get_balance_sheet agar nama akun otomatis sinkron dengan finance_accounts
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PERLUASAN KOLOM finance_accounts
-- -----------------------------------------------------------------------------
ALTER TABLE public.finance_accounts
    ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_postable BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS is_pl_account BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_finance_accounts_parent
    ON public.finance_accounts(store_id, parent_id);

-- Set is_pl_account otomatis untuk akun yang sudah ada
UPDATE public.finance_accounts
SET is_pl_account = (account_type IN ('revenue', 'expense'))
WHERE is_pl_account IS DISTINCT FROM (account_type IN ('revenue', 'expense'));

-- -----------------------------------------------------------------------------
-- 2. PERBARUI RPC: seed_default_finance_accounts (Induk-Anak Idempoten)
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
    v_row_count INTEGER := 0;
    v_p_asset UUID;
    v_p_liab UUID;
    v_p_equity UUID;
    v_p_rev UUID;
    v_p_exp UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengakses modul Keuangan.' USING ERRCODE = '42501';
    END IF;

    -- 1. Seed 5 akun induk / header (is_postable = FALSE)
    INSERT INTO public.finance_accounts (
        store_id, code, name, account_type, normal_balance,
        is_system, is_active, is_postable, is_pl_account
    )
    VALUES
        (p_store_id, '1000', 'ASET', 'asset', 'debit', TRUE, TRUE, FALSE, FALSE),
        (p_store_id, '2000', 'KEWAJIBAN', 'liability', 'credit', TRUE, TRUE, FALSE, FALSE),
        (p_store_id, '3000', 'EKUITAS', 'equity', 'credit', TRUE, TRUE, FALSE, FALSE),
        (p_store_id, '4000', 'PENDAPATAN', 'revenue', 'credit', TRUE, TRUE, FALSE, TRUE),
        (p_store_id, '5000', 'BEBAN & HPP', 'expense', 'debit', TRUE, TRUE, FALSE, TRUE)
    ON CONFLICT (store_id, code) DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_inserted := v_inserted + v_row_count;

    SELECT id INTO v_p_asset FROM public.finance_accounts WHERE store_id = p_store_id AND code = '1000' LIMIT 1;
    SELECT id INTO v_p_liab FROM public.finance_accounts WHERE store_id = p_store_id AND code = '2000' LIMIT 1;
    SELECT id INTO v_p_equity FROM public.finance_accounts WHERE store_id = p_store_id AND code = '3000' LIMIT 1;
    SELECT id INTO v_p_rev FROM public.finance_accounts WHERE store_id = p_store_id AND code = '4000' LIMIT 1;
    SELECT id INTO v_p_exp FROM public.finance_accounts WHERE store_id = p_store_id AND code = '5000' LIMIT 1;

    -- 2. Seed 14 akun rincian standar UMKM (is_postable = TRUE)
    INSERT INTO public.finance_accounts (
        store_id, code, name, account_type, normal_balance,
        parent_id, is_system, is_active, is_postable, is_pl_account
    )
    VALUES
        (p_store_id, '1101', 'Kas Tunai', 'asset', 'debit', v_p_asset, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '1102', 'Bank / QRIS / Transfer', 'asset', 'debit', v_p_asset, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '1201', 'Persediaan Barang & Bahan Baku', 'asset', 'debit', v_p_asset, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '1301', 'Peralatan & Perlengkapan Usaha', 'asset', 'debit', v_p_asset, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '2101', 'Hutang Supplier', 'liability', 'credit', v_p_liab, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '2102', 'Hutang Pajak (PB1 / PPN)', 'liability', 'credit', v_p_liab, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '2103', 'Kewajiban Lainnya', 'liability', 'credit', v_p_liab, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '3101', 'Modal Pemilik', 'equity', 'credit', v_p_equity, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '3201', 'Prive / Penarikan Pemilik', 'equity', 'debit', v_p_equity, TRUE, TRUE, TRUE, FALSE),
        (p_store_id, '4101', 'Pendapatan Penjualan', 'revenue', 'credit', v_p_rev, TRUE, TRUE, TRUE, TRUE),
        (p_store_id, '4201', 'Pendapatan Lain-lain', 'revenue', 'credit', v_p_rev, TRUE, TRUE, TRUE, TRUE),
        (p_store_id, '5101', 'Harga Pokok Penjualan (HPP)', 'expense', 'debit', v_p_exp, TRUE, TRUE, TRUE, TRUE),
        (p_store_id, '5201', 'Beban Operasional', 'expense', 'debit', v_p_exp, TRUE, TRUE, TRUE, TRUE),
        (p_store_id, '5202', 'Beban Lain-lain', 'expense', 'debit', v_p_exp, TRUE, TRUE, TRUE, TRUE)
    ON CONFLICT (store_id, code) DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_inserted := v_inserted + v_row_count;

    -- 3. Backfill parent_id untuk akun eksisting yang belum punya parent_id (kecuali 5 akun header)
    UPDATE public.finance_accounts
    SET parent_id = CASE account_type
        WHEN 'asset' THEN v_p_asset
        WHEN 'liability' THEN v_p_liab
        WHEN 'equity' THEN v_p_equity
        WHEN 'revenue' THEN v_p_rev
        WHEN 'expense' THEN v_p_exp
        ELSE parent_id
    END
    WHERE store_id = p_store_id
      AND parent_id IS NULL
      AND code NOT IN ('1000', '2000', '3000', '4000', '5000');

    RETURN v_inserted;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC BARU: update_finance_account (Edit Nama, Status, Postable, Induk)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_finance_account(
    p_store_id UUID,
    p_account_id UUID,
    p_name TEXT DEFAULT NULL,
    p_is_postable BOOLEAN DEFAULT NULL,
    p_is_active BOOLEAN DEFAULT NULL,
    p_parent_id UUID DEFAULT NULL,
    p_clear_parent BOOLEAN DEFAULT FALSE
)
RETURNS public.finance_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_existing public.finance_accounts;
    v_next_name TEXT;
    v_updated public.finance_accounts;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengubah Daftar Akun (COA).' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_existing
    FROM public.finance_accounts
    WHERE id = p_account_id AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Akun COA tidak ditemukan di toko ini.' USING ERRCODE = 'P0002';
    END IF;

    IF p_name IS NOT NULL THEN
        v_next_name := trim(p_name);
        IF char_length(v_next_name) = 0 THEN
            RAISE EXCEPTION 'Nama akun tidak boleh kosong.' USING ERRCODE = '22023';
        END IF;
    ELSE
        v_next_name := v_existing.name;
    END IF;

    IF p_parent_id IS NOT NULL THEN
        IF p_parent_id = p_account_id THEN
            RAISE EXCEPTION 'Akun tidak boleh menjadi induk bagi dirinya sendiri.' USING ERRCODE = '22023';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.finance_accounts
            WHERE id = p_parent_id AND store_id = p_store_id
        ) THEN
            RAISE EXCEPTION 'Akun induk tidak ditemukan di toko ini.' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    UPDATE public.finance_accounts
    SET
        name = v_next_name,
        is_postable = COALESCE(p_is_postable, is_postable),
        is_active = COALESCE(p_is_active, is_active),
        parent_id = CASE
            WHEN p_clear_parent THEN NULL
            WHEN p_parent_id IS NOT NULL THEN p_parent_id
            ELSE parent_id
        END
    WHERE id = v_existing.id
    RETURNING * INTO v_updated;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_finance_account(UUID, UUID, TEXT, BOOLEAN, BOOLEAN, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_finance_account(UUID, UUID, TEXT, BOOLEAN, BOOLEAN, UUID, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. PERBARUI create_manual_journal: Pastikan hanya akun is_postable = TRUE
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
    v_acc public.finance_accounts;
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

        SELECT * INTO v_acc
        FROM public.finance_accounts
        WHERE id = v_elem.account_id AND store_id = p_store_id AND is_active = TRUE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Akun pada baris jurnal tidak ditemukan atau sedang nonaktif.' USING ERRCODE = 'P0002';
        END IF;

        IF NOT v_acc.is_postable THEN
            RAISE EXCEPTION 'Akun "% - %" adalah akun grup/header (non-postable). Pilih akun anak/rincian.',
                v_acc.code, v_acc.name
                USING ERRCODE = '22023';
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

-- -----------------------------------------------------------------------------
-- 5. PERBARUI get_balance_sheet: Tarik Nama Akun Terbaru dari finance_accounts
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
    v_n_1101 TEXT;
    v_n_1102 TEXT;
    v_n_1201 TEXT;
    v_n_1301 TEXT;
    v_n_2101 TEXT;
    v_n_2102 TEXT;
    v_n_2103 TEXT;
    v_n_3101 TEXT;
    v_n_3201 TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengakses Neraca.' USING ERRCODE = '42501';
    END IF;

    -- Ambil nama akun terbaru dari finance_accounts agar perubahan nama COA langsung tercermin
    SELECT COALESCE(MAX(CASE WHEN code = '1101' THEN name END), 'Kas Tunai'),
           COALESCE(MAX(CASE WHEN code = '1102' THEN name END), 'Bank / QRIS / Transfer'),
           COALESCE(MAX(CASE WHEN code = '1201' THEN name END), 'Persediaan Barang & Bahan Baku'),
           COALESCE(MAX(CASE WHEN code = '1301' THEN name END), 'Peralatan & Perlengkapan Usaha'),
           COALESCE(MAX(CASE WHEN code = '2101' THEN name END), 'Hutang Supplier'),
           COALESCE(MAX(CASE WHEN code = '2102' THEN name END), 'Hutang Pajak (PB1 / PPN)'),
           COALESCE(MAX(CASE WHEN code = '2103' THEN name END), 'Kewajiban Lainnya'),
           COALESCE(MAX(CASE WHEN code = '3101' THEN name END), 'Modal Pemilik'),
           COALESCE(MAX(CASE WHEN code = '3201' THEN name END), 'Prive / Penarikan Pemilik')
    INTO v_n_1101, v_n_1102, v_n_1201, v_n_1301, v_n_2101, v_n_2102, v_n_2103, v_n_3101, v_n_3201
    FROM public.finance_accounts
    WHERE store_id = p_store_id;

    v_as_of_ts := (p_as_of_date::TEXT || ' 23:59:59.999+07')::TIMESTAMPTZ;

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

    SELECT COALESCE(SUM(ti.line_cogs), 0)
    INTO v_total_cogs
    FROM public.transaction_items ti
    INNER JOIN public.transactions t ON t.id = ti.transaction_id
    WHERE t.store_id = p_store_id
      AND t.status = 'completed'
      AND t.created_at <= v_as_of_ts;

    SELECT COALESCE(SUM(amount), 0)
    INTO v_total_expenses
    FROM public.expenses
    WHERE store_id = p_store_id
      AND expense_date <= p_as_of_date;

    SELECT
        COALESCE(SUM(CASE WHEN pp.payment_method = 'cash' THEN pp.amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN pp.payment_method <> 'cash' THEN pp.amount ELSE 0 END), 0)
    INTO v_cash_purchase_paid, v_bank_purchase_paid
    FROM public.purchase_payments pp
    INNER JOIN public.purchases p ON p.id = pp.purchase_id
    WHERE p.store_id = p_store_id
      AND p.status = 'completed'
      AND pp.payment_date <= p_as_of_date;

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

    SELECT
        COALESCE((SELECT SUM(stock * cost_price) FROM public.products WHERE store_id = p_store_id AND is_active = TRUE), 0)
        + COALESCE((SELECT SUM(current_stock * unit_cost) FROM public.ingredients WHERE store_id = p_store_id AND is_active = TRUE), 0)
    INTO v_inventory_value;

    SELECT
        COALESCE(SUM(CASE WHEN fa.code = '1101' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '1102' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '1301' THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.account_type = 'asset' AND fa.code NOT IN ('1000', '1101', '1102', '1201', '1301') THEN mjl.debit - mjl.credit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.code = '2102' THEN mjl.credit - mjl.debit ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN fa.account_type = 'liability' AND fa.code NOT IN ('2000', '2101', '2102') THEN mjl.credit - mjl.debit ELSE 0 END), 0),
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
            jsonb_build_object('code', '1101', 'name', v_n_1101, 'amount', v_cash_balance),
            jsonb_build_object('code', '1102', 'name', v_n_1102, 'amount', v_bank_balance),
            jsonb_build_object('code', '1201', 'name', v_n_1201, 'amount', ROUND(v_inventory_value, 2)),
            jsonb_build_object('code', '1301', 'name', v_n_1301, 'amount', ROUND(v_manual_equip + v_manual_other_assets, 2))
        ),
        'liabilities', jsonb_build_array(
            jsonb_build_object('code', '2101', 'name', v_n_2101, 'amount', ROUND(v_supplier_payable, 2)),
            jsonb_build_object('code', '2102', 'name', v_n_2102, 'amount', ROUND(v_tax_collected + v_manual_tax_liab, 2)),
            jsonb_build_object('code', '2103', 'name', v_n_2103, 'amount', ROUND(v_manual_liab_other, 2))
        ),
        'equity', jsonb_build_array(
            jsonb_build_object('code', '3101', 'name', v_n_3101, 'amount', ROUND(v_manual_capital, 2)),
            jsonb_build_object('code', '3201', 'name', v_n_3201, 'amount', ROUND(-v_manual_prive, 2)),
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

NOTIFY pgrst, 'reload schema';
