-- =============================================================================
-- 007_expenses_and_finance_rpc.sql
-- Tahap 4: Pengeluaran Operasional & Laporan Laba Rugi (P&L)
-- 1. Tabel public.expenses + trigger updated_at + RLS multi-tenant & RBAC
-- 2. RPC public.get_finance_summary(store_id, from_date, to_date) untuk agregasi
--    Omzet Bersih, HPP/COGS, Laba Kotor, Total Pengeluaran, dan Breakdown Kategori
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: expenses
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    expense_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE,
    category TEXT NOT NULL CHECK (char_length(trim(category)) > 0),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    description TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_store_date ON public.expenses(store_id, expense_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_store_category ON public.expenses(store_id, category);

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at
    BEFORE UPDATE ON public.expenses
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. RLS & GRANT: expenses
-- - Seluruh member toko dapat melihat pengeluaran
-- - Hanya owner & admin yang dapat menambah, mengubah, atau menghapus pengeluaran
-- -----------------------------------------------------------------------------
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expenses TO authenticated;

DROP POLICY IF EXISTS "expenses_select_member" ON public.expenses;
CREATE POLICY "expenses_select_member"
    ON public.expenses FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "expenses_insert_manager" ON public.expenses;
CREATE POLICY "expenses_insert_manager"
    ON public.expenses FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "expenses_update_manager" ON public.expenses;
CREATE POLICY "expenses_update_manager"
    ON public.expenses FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "expenses_delete_manager" ON public.expenses;
CREATE POLICY "expenses_delete_manager"
    ON public.expenses FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 3. RPC: get_finance_summary
-- Menghitung Laporan Laba Rugi (P&L) secara efisien di sisi database PostgreSQL
-- hanya untuk transaksi berstatus 'completed' (tidak termasuk 'voided')
-- pada rentang tanggal WIB [p_from_date .. p_to_date].
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_finance_summary(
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
    v_from_ts TIMESTAMPTZ;
    v_to_ts TIMESTAMPTZ;
    v_trx_count INTEGER := 0;
    v_net_sales NUMERIC(14, 2) := 0;
    v_total_tax NUMERIC(14, 2) := 0;
    v_total_discount NUMERIC(14, 2) := 0;
    v_total_cogs NUMERIC(14, 2) := 0;
    v_gross_profit NUMERIC(14, 2) := 0;
    v_total_expenses NUMERIC(14, 2) := 0;
    v_expense_count INTEGER := 0;
    v_net_profit NUMERIC(14, 2) := 0;
    v_category_breakdown JSONB := '[]'::JSONB;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_store_member(p_store_id) THEN
        RAISE EXCEPTION 'Forbidden: Anda bukan anggota toko ini.'
            USING ERRCODE = '42501';
    END IF;

    IF p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date THEN
        RAISE EXCEPTION 'Rentang tanggal laporan tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    -- Konversi batas tanggal ke zona waktu WIB (+07:00)
    v_from_ts := (p_from_date::TEXT || ' 00:00:00+07')::TIMESTAMPTZ;
    v_to_ts := (p_to_date::TEXT || ' 23:59:59.999+07')::TIMESTAMPTZ;

    -- 1. Agregasi Omzet Bersih dari transaksi non-void
    SELECT
        COUNT(*)::INTEGER,
        COALESCE(SUM(total_amount - tax_amount), 0),
        COALESCE(SUM(tax_amount), 0),
        COALESCE(SUM(discount_amount), 0)
    INTO v_trx_count, v_net_sales, v_total_tax, v_total_discount
    FROM public.transactions
    WHERE store_id = p_store_id
      AND status = 'completed'
      AND created_at >= v_from_ts
      AND created_at <= v_to_ts;

    -- 2. Agregasi HPP / COGS dari item transaksi non-void pada periode tersebut
    SELECT COALESCE(SUM(ti.line_cogs), 0)
    INTO v_total_cogs
    FROM public.transaction_items ti
    INNER JOIN public.transactions t ON t.id = ti.transaction_id
    WHERE t.store_id = p_store_id
      AND t.status = 'completed'
      AND t.created_at >= v_from_ts
      AND t.created_at <= v_to_ts;

    -- 3. Agregasi Total Pengeluaran Operasional
    SELECT
        COALESCE(SUM(amount), 0),
        COUNT(*)::INTEGER
    INTO v_total_expenses, v_expense_count
    FROM public.expenses
    WHERE store_id = p_store_id
      AND expense_date >= p_from_date
      AND expense_date <= p_to_date;

    -- 4. Rincian Pengeluaran per Kategori
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'category', sub.category,
                'total', sub.total_amount,
                'count', sub.item_count
            )
            ORDER BY sub.total_amount DESC, sub.category ASC
        ),
        '[]'::JSONB
    )
    INTO v_category_breakdown
    FROM (
        SELECT
            category,
            SUM(amount) AS total_amount,
            COUNT(*)::INTEGER AS item_count
        FROM public.expenses
        WHERE store_id = p_store_id
          AND expense_date >= p_from_date
          AND expense_date <= p_to_date
        GROUP BY category
    ) AS sub;

    v_gross_profit := v_net_sales - v_total_cogs;
    v_net_profit := v_gross_profit - v_total_expenses;

    RETURN jsonb_build_object(
        'completed_transactions', v_trx_count,
        'net_sales', v_net_sales,
        'total_tax', v_total_tax,
        'total_discount', v_total_discount,
        'total_cogs', v_total_cogs,
        'gross_profit', v_gross_profit,
        'total_expenses', v_total_expenses,
        'expense_count', v_expense_count,
        'net_profit', v_net_profit,
        'expenses_by_category', v_category_breakdown
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_finance_summary(UUID, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_finance_summary(UUID, DATE, DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
