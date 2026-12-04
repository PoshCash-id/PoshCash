-- =============================================================================
-- 014_shifts_open_bills_variants_tax_service.sql
-- Paket Operasional Inti POS & Pengaturan Toko Sebelum Go-Live Vercel:
-- 1. Pengaturan Pajak (inklusif/eksklusif) & Service Charge (%) pada stores & transactions
-- 2. Varian & Modifier Produk (product_options) + snapshot di transaction_items
-- 3. Hold Bill / Open Bill (open_bills) + anti-duplikasi checkout atomik
-- 4. Buka / Tutup Shift Kasir & Rekap Laci Tunai (cashier_shifts + cashier_shift_movements)
-- 5. Pembaruan RPC process_checkout & update_store_settings (100% backward-compatible)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PENGATURAN PAJAK & SERVICE CHARGE PADA stores
-- -----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00
        CHECK (service_charge_rate >= 0 AND service_charge_rate <= 100);

-- -----------------------------------------------------------------------------
-- 2. TABEL: cashier_shifts & cashier_shift_movements
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cashier_shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    cashier_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    cashier_name TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    opening_cash NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (opening_cash >= 0),
    cash_sales_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    non_cash_sales_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    cash_in_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    cash_out_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    expected_cash NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    actual_cash NUMERIC(14, 2),
    variance NUMERIC(14, 2),
    notes TEXT,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cashier_shifts_store_opened
    ON public.cashier_shifts(store_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_cashier_shifts_cashier
    ON public.cashier_shifts(store_id, cashier_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cashier_shifts_one_open_per_user
    ON public.cashier_shifts(store_id, cashier_id)
    WHERE status = 'open';

DROP TRIGGER IF EXISTS trg_cashier_shifts_updated_at ON public.cashier_shifts;
CREATE TRIGGER trg_cashier_shifts_updated_at
    BEFORE UPDATE ON public.cashier_shifts
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE IF NOT EXISTS public.cashier_shift_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    shift_id UUID NOT NULL REFERENCES public.cashier_shifts(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('cash_in', 'cash_out')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shift_movements_shift_id
    ON public.cashier_shift_movements(shift_id, created_at ASC);

-- -----------------------------------------------------------------------------
-- 3. TABEL: open_bills (Hold Bill / Pesanan Terbuka)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.open_bills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    bill_number TEXT NOT NULL,
    customer_name TEXT,
    table_number TEXT,
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled')),
    transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, bill_number)
);

CREATE INDEX IF NOT EXISTS idx_open_bills_store_status
    ON public.open_bills(store_id, status, updated_at DESC);

DROP TRIGGER IF EXISTS trg_open_bills_updated_at ON public.open_bills;
CREATE TRIGGER trg_open_bills_updated_at
    BEFORE UPDATE ON public.open_bills
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4. TABEL: product_options (Varian & Modifier Opsional per Produk)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    group_name TEXT NOT NULL DEFAULT 'Varian' CHECK (char_length(trim(group_name)) > 0),
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    option_type TEXT NOT NULL DEFAULT 'variant' CHECK (option_type IN ('variant', 'modifier')),
    price_delta NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_options_product
    ON public.product_options(store_id, product_id, is_active, sort_order);

DROP TRIGGER IF EXISTS trg_product_options_updated_at ON public.product_options;
CREATE TRIGGER trg_product_options_updated_at
    BEFORE UPDATE ON public.product_options
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 5. PERLUASAN KOLOM transactions & transaction_items
-- -----------------------------------------------------------------------------
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS service_charge_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS customer_name TEXT,
    ADD COLUMN IF NOT EXISTS table_number TEXT,
    ADD COLUMN IF NOT EXISTS shift_id UUID REFERENCES public.cashier_shifts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS open_bill_id UUID REFERENCES public.open_bills(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_shift_id ON public.transactions(shift_id);

ALTER TABLE public.transaction_items
    ADD COLUMN IF NOT EXISTS variant_summary TEXT,
    ADD COLUMN IF NOT EXISTS price_adjustment NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

-- -----------------------------------------------------------------------------
-- 6. RLS & GRANTS UNTUK TABEL BARU
-- -----------------------------------------------------------------------------
ALTER TABLE public.cashier_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashier_shift_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.open_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_options ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.cashier_shifts,
    public.cashier_shift_movements,
    public.open_bills,
    public.product_options
TO authenticated;

-- 6A. cashier_shifts: owner lihat/kelola semua; kasir hanya shift miliknya
DROP POLICY IF EXISTS "cashier_shifts_select" ON public.cashier_shifts;
CREATE POLICY "cashier_shifts_select"
    ON public.cashier_shifts FOR SELECT
    TO authenticated
    USING (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin')
        OR (
            public.get_user_store_role(store_id)::text IN ('kasir', 'cashier')
            AND cashier_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "cashier_shifts_insert" ON public.cashier_shifts;
CREATE POLICY "cashier_shifts_insert"
    ON public.cashier_shifts FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier')
        AND cashier_id = auth.uid()
    );

DROP POLICY IF EXISTS "cashier_shifts_update" ON public.cashier_shifts;
CREATE POLICY "cashier_shifts_update"
    ON public.cashier_shifts FOR UPDATE
    TO authenticated
    USING (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin')
        OR (
            public.get_user_store_role(store_id)::text IN ('kasir', 'cashier')
            AND cashier_id = auth.uid()
        )
    )
    WITH CHECK (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin')
        OR (
            public.get_user_store_role(store_id)::text IN ('kasir', 'cashier')
            AND cashier_id = auth.uid()
        )
    );

-- 6B. cashier_shift_movements: owner semua; kasir hanya pada shift miliknya
DROP POLICY IF EXISTS "shift_movements_select" ON public.cashier_shift_movements;
CREATE POLICY "shift_movements_select"
    ON public.cashier_shift_movements FOR SELECT
    TO authenticated
    USING (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin')
        OR EXISTS (
            SELECT 1 FROM public.cashier_shifts cs
            WHERE cs.id = cashier_shift_movements.shift_id
              AND cs.cashier_id = auth.uid()
              AND public.get_user_store_role(cs.store_id)::text IN ('kasir', 'cashier')
        )
    );

DROP POLICY IF EXISTS "shift_movements_insert" ON public.cashier_shift_movements;
CREATE POLICY "shift_movements_insert"
    ON public.cashier_shift_movements FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin')
        OR EXISTS (
            SELECT 1 FROM public.cashier_shifts cs
            WHERE cs.id = cashier_shift_movements.shift_id
              AND cs.cashier_id = auth.uid()
              AND cs.status = 'open'
              AND public.get_user_store_role(cs.store_id)::text IN ('kasir', 'cashier')
        )
    );

-- 6C. open_bills: owner & kasir aktif
DROP POLICY IF EXISTS "open_bills_select" ON public.open_bills;
CREATE POLICY "open_bills_select"
    ON public.open_bills FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

DROP POLICY IF EXISTS "open_bills_insert" ON public.open_bills;
CREATE POLICY "open_bills_insert"
    ON public.open_bills FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

DROP POLICY IF EXISTS "open_bills_update" ON public.open_bills;
CREATE POLICY "open_bills_update"
    ON public.open_bills FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

DROP POLICY IF EXISTS "open_bills_delete" ON public.open_bills;
CREATE POLICY "open_bills_delete"
    ON public.open_bills FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

-- 6D. product_options: SELECT semua member aktif; INSERT/UPDATE/DELETE khusus owner
DROP POLICY IF EXISTS "product_options_select" ON public.product_options;
CREATE POLICY "product_options_select"
    ON public.product_options FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "product_options_insert_owner" ON public.product_options;
CREATE POLICY "product_options_insert_owner"
    ON public.product_options FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "product_options_update_owner" ON public.product_options;
CREATE POLICY "product_options_update_owner"
    ON public.product_options FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "product_options_delete_owner" ON public.product_options;
CREATE POLICY "product_options_delete_owner"
    ON public.product_options FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 7. PERBARUI RPC: update_store_settings (tambah pajak & service charge)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.update_store_settings(
    p_store_id UUID,
    p_name TEXT,
    p_address TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_receipt_footer TEXT DEFAULT NULL,
    p_tagline TEXT DEFAULT NULL,
    p_tax_id TEXT DEFAULT NULL,
    p_default_tax_rate NUMERIC DEFAULT NULL,
    p_tax_inclusive BOOLEAN DEFAULT NULL,
    p_service_charge_rate NUMERIC DEFAULT NULL
)
RETURNS public.stores
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_clean_name TEXT := trim(COALESCE(p_name, ''));
    v_updated public.stores;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengubah pengaturan toko.' USING ERRCODE = '42501';
    END IF;

    IF char_length(v_clean_name) = 0 THEN
        RAISE EXCEPTION 'Nama toko tidak boleh kosong.' USING ERRCODE = '22023';
    END IF;

    IF p_default_tax_rate IS NOT NULL AND (p_default_tax_rate < 0 OR p_default_tax_rate > 100) THEN
        RAISE EXCEPTION 'Tarif pajak harus antara 0%% sampai 100%%.' USING ERRCODE = '22023';
    END IF;

    IF p_service_charge_rate IS NOT NULL AND (p_service_charge_rate < 0 OR p_service_charge_rate > 100) THEN
        RAISE EXCEPTION 'Tarif service charge harus antara 0%% sampai 100%%.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.stores
    SET
        name = v_clean_name,
        address = NULLIF(trim(COALESCE(p_address, '')), ''),
        phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
        receipt_footer = COALESCE(NULLIF(trim(COALESCE(p_receipt_footer, '')), ''), 'Terima kasih atas kunjungan Anda!'),
        tagline = NULLIF(trim(COALESCE(p_tagline, '')), ''),
        tax_id = NULLIF(trim(COALESCE(p_tax_id, '')), ''),
        default_tax_rate = COALESCE(ROUND(p_default_tax_rate::NUMERIC, 2), default_tax_rate),
        tax_inclusive = COALESCE(p_tax_inclusive, tax_inclusive),
        service_charge_rate = COALESCE(ROUND(p_service_charge_rate::NUMERIC, 2), service_charge_rate)
    WHERE id = p_store_id
    RETURNING * INTO v_updated;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Data toko tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, NUMERIC) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPC SHIFT KASIR: open_cashier_shift, add_shift_cash_movement,
--    get_shift_live_summary, close_cashier_shift
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_cashier_shift(
    p_store_id UUID,
    p_opening_cash NUMERIC DEFAULT 0,
    p_notes TEXT DEFAULT NULL
)
RETURNS public.cashier_shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_opening NUMERIC(14, 2) := ROUND(COALESCE(p_opening_cash, 0)::NUMERIC, 2);
    v_display_name TEXT;
    v_shift public.cashier_shifts;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir yang dapat membuka shift kasir.' USING ERRCODE = '42501';
    END IF;

    IF v_opening < 0 THEN
        RAISE EXCEPTION 'Modal awal kasir tidak boleh bernilai negatif.' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.cashier_shifts
        WHERE store_id = p_store_id AND cashier_id = v_user_id AND status = 'open'
    ) THEN
        RAISE EXCEPTION 'Anda masih memiliki shift kasir yang sedang aktif. Tutup shift tersebut terlebih dahulu.'
            USING ERRCODE = '23505';
    END IF;

    SELECT COALESCE(NULLIF(trim(sm.display_name), ''), sm.email, au.email, 'Kasir')
    INTO v_display_name
    FROM public.store_members sm
    LEFT JOIN auth.users au ON au.id = sm.user_id
    WHERE sm.store_id = p_store_id AND sm.user_id = v_user_id
    LIMIT 1;

    INSERT INTO public.cashier_shifts (
        store_id, cashier_id, cashier_name, status,
        opening_cash, expected_cash, notes
    )
    VALUES (
        p_store_id, v_user_id, COALESCE(v_display_name, 'Kasir'), 'open',
        v_opening, v_opening, NULLIF(trim(COALESCE(p_notes, '')), '')
    )
    RETURNING * INTO v_shift;

    RETURN v_shift;
END;
$$;

REVOKE ALL ON FUNCTION public.open_cashier_shift(UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_cashier_shift(UUID, NUMERIC, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_shift_cash_movement(
    p_store_id UUID,
    p_shift_id UUID,
    p_movement_type TEXT,
    p_amount NUMERIC,
    p_reason TEXT
)
RETURNS public.cashier_shift_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_shift public.cashier_shifts;
    v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_movement public.cashier_shift_movements;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir yang dapat mencatat kas laci.' USING ERRCODE = '42501';
    END IF;

    IF p_movement_type NOT IN ('cash_in', 'cash_out') THEN
        RAISE EXCEPTION 'Jenis mutasi kas harus cash_in atau cash_out.' USING ERRCODE = '22023';
    END IF;

    IF v_amount <= 0 THEN
        RAISE EXCEPTION 'Nominal kas harus lebih dari 0.' USING ERRCODE = '22023';
    END IF;

    IF char_length(v_reason) < 2 THEN
        RAISE EXCEPTION 'Keterangan mutasi kas wajib diisi.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_shift
    FROM public.cashier_shifts
    WHERE id = p_shift_id AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shift kasir tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    IF v_shift.status <> 'open' THEN
        RAISE EXCEPTION 'Shift ini sudah ditutup dan tidak dapat ditambah mutasi kas.' USING ERRCODE = '22023';
    END IF;

    IF v_role NOT IN ('owner', 'admin') AND v_shift.cashier_id <> v_user_id THEN
        RAISE EXCEPTION 'Forbidden: Anda hanya dapat mencatat mutasi pada shift milik Anda sendiri.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.cashier_shift_movements (
        store_id, shift_id, movement_type, amount, reason, created_by
    )
    VALUES (
        p_store_id, p_shift_id, p_movement_type, v_amount, v_reason, v_user_id
    )
    RETURNING * INTO v_movement;

    RETURN v_movement;
END;
$$;

REVOKE ALL ON FUNCTION public.add_shift_cash_movement(UUID, UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_shift_cash_movement(UUID, UUID, TEXT, NUMERIC, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_shift_live_summary(
    p_store_id UUID,
    p_shift_id UUID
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
    v_shift public.cashier_shifts;
    v_end_ts TIMESTAMPTZ;
    v_cash_sales NUMERIC(14, 2) := 0;
    v_non_cash_sales NUMERIC(14, 2) := 0;
    v_trx_count INTEGER := 0;
    v_cash_in NUMERIC(14, 2) := 0;
    v_cash_out NUMERIC(14, 2) := 0;
    v_expected NUMERIC(14, 2) := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: Anda tidak memiliki akses ke data shift kasir.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_shift
    FROM public.cashier_shifts
    WHERE id = p_shift_id AND store_id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shift kasir tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    IF v_role NOT IN ('owner', 'admin') AND v_shift.cashier_id <> v_user_id THEN
        RAISE EXCEPTION 'Forbidden: Anda hanya dapat melihat rekap shift milik Anda sendiri.' USING ERRCODE = '42501';
    END IF;

    v_end_ts := COALESCE(v_shift.closed_at, NOW());

    SELECT
        COUNT(*)::INTEGER,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN payment_method <> 'cash' THEN total_amount ELSE 0 END), 0)
    INTO v_trx_count, v_cash_sales, v_non_cash_sales
    FROM public.transactions
    WHERE store_id = p_store_id
      AND status = 'completed'
      AND (
          shift_id = v_shift.id
          OR (
              shift_id IS NULL
              AND cashier_id = v_shift.cashier_id
              AND created_at >= v_shift.opened_at
              AND created_at <= v_end_ts
          )
      );

    SELECT
        COALESCE(SUM(CASE WHEN movement_type = 'cash_in' THEN amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN movement_type = 'cash_out' THEN amount ELSE 0 END), 0)
    INTO v_cash_in, v_cash_out
    FROM public.cashier_shift_movements
    WHERE shift_id = v_shift.id;

    v_expected := ROUND((v_shift.opening_cash + v_cash_sales + v_cash_in - v_cash_out)::NUMERIC, 2);

    RETURN jsonb_build_object(
        'shift_id', v_shift.id,
        'status', v_shift.status,
        'opening_cash', v_shift.opening_cash,
        'transaction_count', v_trx_count,
        'cash_sales_total', v_cash_sales,
        'non_cash_sales_total', v_non_cash_sales,
        'cash_in_total', v_cash_in,
        'cash_out_total', v_cash_out,
        'expected_cash', v_expected,
        'actual_cash', v_shift.actual_cash,
        'variance', v_shift.variance
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_shift_live_summary(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shift_live_summary(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_cashier_shift(
    p_store_id UUID,
    p_shift_id UUID,
    p_actual_cash NUMERIC,
    p_notes TEXT DEFAULT NULL
)
RETURNS public.cashier_shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_shift public.cashier_shifts;
    v_actual NUMERIC(14, 2) := ROUND(COALESCE(p_actual_cash, 0)::NUMERIC, 2);
    v_summary JSONB;
    v_cash_sales NUMERIC(14, 2);
    v_non_cash_sales NUMERIC(14, 2);
    v_cash_in NUMERIC(14, 2);
    v_cash_out NUMERIC(14, 2);
    v_expected NUMERIC(14, 2);
    v_variance NUMERIC(14, 2);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir yang dapat menutup shift.' USING ERRCODE = '42501';
    END IF;

    IF v_actual < 0 THEN
        RAISE EXCEPTION 'Nominal uang tunai aktual tidak boleh negatif.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_shift
    FROM public.cashier_shifts
    WHERE id = p_shift_id AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shift kasir tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    IF v_shift.status = 'closed' THEN
        RAISE EXCEPTION 'Shift kasir ini sudah ditutup sebelumnya.' USING ERRCODE = '22023';
    END IF;

    IF v_role NOT IN ('owner', 'admin') AND v_shift.cashier_id <> v_user_id THEN
        RAISE EXCEPTION 'Forbidden: Anda hanya dapat menutup shift milik Anda sendiri.' USING ERRCODE = '42501';
    END IF;

    v_summary := public.get_shift_live_summary(p_store_id, p_shift_id);
    v_cash_sales := (v_summary->>'cash_sales_total')::NUMERIC;
    v_non_cash_sales := (v_summary->>'non_cash_sales_total')::NUMERIC;
    v_cash_in := (v_summary->>'cash_in_total')::NUMERIC;
    v_cash_out := (v_summary->>'cash_out_total')::NUMERIC;
    v_expected := (v_summary->>'expected_cash')::NUMERIC;
    v_variance := ROUND((v_actual - v_expected)::NUMERIC, 2);

    UPDATE public.cashier_shifts
    SET
        status = 'closed',
        cash_sales_total = v_cash_sales,
        non_cash_sales_total = v_non_cash_sales,
        cash_in_total = v_cash_in,
        cash_out_total = v_cash_out,
        expected_cash = v_expected,
        actual_cash = v_actual,
        variance = v_variance,
        notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), notes),
        closed_at = NOW(),
        closed_by = v_user_id
    WHERE id = v_shift.id
    RETURNING * INTO v_shift;

    RETURN v_shift;
END;
$$;

REVOKE ALL ON FUNCTION public.close_cashier_shift(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.close_cashier_shift(UUID, UUID, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. PERBARUI RPC ATOMIK: process_checkout
-- Mendukung:
-- - Varian/modifier per item (option_ids diverifikasi server dari product_options)
-- - Pajak inklusif/eksklusif + service charge (%) dari stores
-- - Customer name, table number, auto-link shift kasir aktif, & penyelesaian open_bill atomik
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT);
CREATE OR REPLACE FUNCTION public.process_checkout(
    p_store_id UUID,
    p_items JSONB,
    p_payment_method public.payment_method,
    p_amount_paid NUMERIC DEFAULT NULL,
    p_discount_amount NUMERIC DEFAULT 0,
    p_notes TEXT DEFAULT NULL,
    p_customer_name TEXT DEFAULT NULL,
    p_table_number TEXT DEFAULT NULL,
    p_open_bill_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_store public.stores;
    v_open_bill public.open_bills;
    v_active_shift_id UUID;
    v_elem RECORD;
    v_stock_req RECORD;
    v_line RECORD;
    v_product public.products;
    v_opt_delta NUMERIC(14, 2);
    v_opt_summary TEXT;
    v_unit_price NUMERIC(14, 2);
    v_line_subtotal NUMERIC(14, 2);
    v_line_cogs NUMERIC(14, 2);
    v_subtotal NUMERIC(14, 2) := 0;
    v_discount NUMERIC(14, 2) := ROUND(COALESCE(p_discount_amount, 0)::NUMERIC, 2);
    v_after_discount NUMERIC(14, 2);
    v_service_rate NUMERIC(5, 2) := 0;
    v_service_amount NUMERIC(14, 2) := 0;
    v_base_before_tax NUMERIC(14, 2);
    v_tax_rate NUMERIC(5, 2) := 0;
    v_tax_inclusive BOOLEAN := FALSE;
    v_tax_amount NUMERIC(14, 2) := 0;
    v_total_amount NUMERIC(14, 2) := 0;
    v_amount_paid NUMERIC(14, 2);
    v_change_amount NUMERIC(14, 2);
    v_receipt_number TEXT;
    v_transaction_id UUID;
    v_created_at TIMESTAMPTZ;
    v_items_payload JSONB := '[]'::JSONB;
    v_item_count INTEGER;
    v_stock_before INTEGER;
    v_stock_after INTEGER;
    v_clean_customer TEXT := NULLIF(trim(COALESCE(p_customer_name, '')), '');
    v_clean_table TEXT := NULLIF(trim(COALESCE(p_table_number, '')), '');
    v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
BEGIN
    -- 1. Validasi otentikasi & hak akses (owner atau kasir aktif)
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir aktif yang dapat memproses transaksi kasir.'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Validasi input dasar
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Daftar item keranjang tidak valid.' USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_array_length(p_items) INTO v_item_count;
    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Keranjang belanja tidak boleh kosong.' USING ERRCODE = '22023';
    END IF;

    IF v_discount < 0 THEN
        RAISE EXCEPTION 'Diskon tidak boleh bernilai negatif.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Toko tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    -- 3. Jika berasal dari open_bill, kunci baris open_bill untuk mencegah double checkout
    IF p_open_bill_id IS NOT NULL THEN
        SELECT * INTO v_open_bill
        FROM public.open_bills
        WHERE id = p_open_bill_id AND store_id = p_store_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pesanan terbuka (Open Bill) tidak ditemukan.' USING ERRCODE = 'P0002';
        END IF;

        IF v_open_bill.status <> 'open' THEN
            RAISE EXCEPTION 'Pesanan % sudah dibayar atau dibatalkan sebelumnya.', v_open_bill.bill_number
                USING ERRCODE = '22023';
        END IF;

        v_clean_customer := COALESCE(v_clean_customer, v_open_bill.customer_name);
        v_clean_table := COALESCE(v_clean_table, v_open_bill.table_number);
    END IF;

    -- 4. Cari shift kasir aktif milik user saat ini (opsional, otomatis tertaut bila ada)
    SELECT id INTO v_active_shift_id
    FROM public.cashier_shifts
    WHERE store_id = p_store_id
      AND cashier_id = v_user_id
      AND status = 'open'
    LIMIT 1;

    -- 5. Kunci seluruh produk terlibat secara berurutan (anti-deadlock) & validasi total stok
    CREATE TEMP TABLE tmp_checkout_lines (
        line_no SERIAL PRIMARY KEY,
        product_id UUID NOT NULL,
        product_name TEXT NOT NULL,
        variant_summary TEXT,
        quantity INTEGER NOT NULL,
        price_adjustment NUMERIC(14, 2) NOT NULL,
        unit_price NUMERIC(14, 2) NOT NULL,
        unit_cost NUMERIC(14, 2) NOT NULL,
        line_subtotal NUMERIC(14, 2) NOT NULL,
        line_cogs NUMERIC(14, 2) NOT NULL
    ) ON COMMIT DROP;

    FOR v_stock_req IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS total_qty
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY (elem->>'product_id')::UUID
        ORDER BY (elem->>'product_id')::UUID
    LOOP
        IF v_stock_req.product_id IS NULL OR v_stock_req.total_qty IS NULL OR v_stock_req.total_qty <= 0 THEN
            RAISE EXCEPTION 'Setiap item harus memiliki product_id valid dan quantity > 0.' USING ERRCODE = '22023';
        END IF;

        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_stock_req.product_id AND store_id = p_store_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produk (%) tidak ditemukan di toko ini.', v_stock_req.product_id USING ERRCODE = 'P0002';
        END IF;

        IF NOT v_product.is_active THEN
            RAISE EXCEPTION 'Produk "%" sudah tidak aktif dan tidak dapat dijual.', v_product.name USING ERRCODE = '22023';
        END IF;

        IF v_product.stock < v_stock_req.total_qty THEN
            RAISE EXCEPTION 'Stok "%" tidak mencukupi (tersedia: %, diminta: %).',
                v_product.name, v_product.stock, v_stock_req.total_qty
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- 6. Hitung tiap baris termasuk varian/modifier (verifikasi harga di server)
    FOR v_elem IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            (elem->>'quantity')::INTEGER AS quantity,
            COALESCE(elem->'option_ids', '[]'::JSONB) AS option_ids
        FROM jsonb_array_elements(p_items) AS elem
    LOOP
        IF v_elem.quantity IS NULL OR v_elem.quantity <= 0 THEN
            RAISE EXCEPTION 'Kuantitas setiap item harus lebih dari 0.' USING ERRCODE = '22023';
        END IF;

        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_elem.product_id AND store_id = p_store_id;

        v_opt_delta := 0;
        v_opt_summary := NULL;

        IF jsonb_typeof(v_elem.option_ids) = 'array' AND jsonb_array_length(v_elem.option_ids) > 0 THEN
            SELECT
                COALESCE(SUM(po.price_delta), 0),
                string_agg(po.name, ', ' ORDER BY po.sort_order ASC, po.group_name ASC, po.name ASC)
            INTO v_opt_delta, v_opt_summary
            FROM public.product_options po
            WHERE po.store_id = p_store_id
              AND po.product_id = v_product.id
              AND po.is_active = TRUE
              AND po.id IN (
                  SELECT (val)::UUID
                  FROM jsonb_array_elements_text(v_elem.option_ids) AS val
                  WHERE val ~* '^[0-9a-f-]{36}$'
              );
        END IF;

        v_unit_price := GREATEST(0, ROUND((v_product.selling_price + COALESCE(v_opt_delta, 0))::NUMERIC, 2));
        v_line_subtotal := ROUND((v_unit_price * v_elem.quantity)::NUMERIC, 2);
        v_line_cogs := ROUND((v_product.cost_price * v_elem.quantity)::NUMERIC, 2);
        v_subtotal := v_subtotal + v_line_subtotal;

        INSERT INTO tmp_checkout_lines (
            product_id, product_name, variant_summary, quantity,
            price_adjustment, unit_price, unit_cost, line_subtotal, line_cogs
        )
        VALUES (
            v_product.id, v_product.name, v_opt_summary, v_elem.quantity,
            COALESCE(v_opt_delta, 0), v_unit_price, v_product.cost_price, v_line_subtotal, v_line_cogs
        );
    END LOOP;

    -- 7. Hitung diskon, service charge, pajak (inklusif/eksklusif), dan total
    IF v_discount > v_subtotal THEN
        RAISE EXCEPTION 'Diskon (Rp%) tidak boleh melebihi subtotal (Rp%).', v_discount, v_subtotal
            USING ERRCODE = '22023';
    END IF;

    v_after_discount := v_subtotal - v_discount;
    v_service_rate := COALESCE(v_store.service_charge_rate, 0);
    v_service_amount := ROUND((v_after_discount * (v_service_rate / 100.0))::NUMERIC, 2);
    v_base_before_tax := v_after_discount + v_service_amount;

    v_tax_rate := COALESCE(v_store.default_tax_rate, 0);
    v_tax_inclusive := COALESCE(v_store.tax_inclusive, FALSE);

    IF v_tax_inclusive THEN
        v_total_amount := v_base_before_tax;
        IF v_tax_rate > 0 THEN
            v_tax_amount := ROUND((v_base_before_tax - (v_base_before_tax / (1.0 + (v_tax_rate / 100.0))))::NUMERIC, 2);
        ELSE
            v_tax_amount := 0;
        END IF;
    ELSE
        v_tax_amount := ROUND((v_base_before_tax * (v_tax_rate / 100.0))::NUMERIC, 2);
        v_total_amount := v_base_before_tax + v_tax_amount;
    END IF;

    IF p_payment_method = 'cash' THEN
        IF p_amount_paid IS NULL THEN
            RAISE EXCEPTION 'Nominal uang diterima (amount_paid) wajib diisi untuk pembayaran tunai.' USING ERRCODE = '22023';
        END IF;

        v_amount_paid := ROUND(p_amount_paid::NUMERIC, 2);
        IF v_amount_paid < v_total_amount THEN
            RAISE EXCEPTION 'Uang diterima (Rp%) kurang dari total tagihan (Rp%).', v_amount_paid, v_total_amount
                USING ERRCODE = '22023';
        END IF;

        v_change_amount := v_amount_paid - v_total_amount;
    ELSE
        v_amount_paid := v_total_amount;
        v_change_amount := 0;
    END IF;

    -- 8. Generate nomor struk unik
    v_receipt_number := 'INV-'
        || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD')
        || '-'
        || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6));

    -- 9. Simpan header transaksi
    INSERT INTO public.transactions (
        store_id, cashier_id, receipt_number,
        subtotal, discount_amount,
        service_charge_rate, service_charge_amount,
        tax_rate, tax_inclusive, tax_amount,
        total_amount, payment_method, amount_paid, change_amount,
        status, notes, customer_name, table_number, shift_id, open_bill_id
    )
    VALUES (
        p_store_id, v_user_id, v_receipt_number,
        v_subtotal, v_discount,
        v_service_rate, v_service_amount,
        v_tax_rate, v_tax_inclusive, v_tax_amount,
        v_total_amount, p_payment_method, v_amount_paid, v_change_amount,
        'completed', v_clean_notes, v_clean_customer, v_clean_table, v_active_shift_id, p_open_bill_id
    )
    RETURNING id, created_at INTO v_transaction_id, v_created_at;

    -- 10. Simpan detail item transaksi
    FOR v_line IN SELECT * FROM tmp_checkout_lines ORDER BY line_no ASC LOOP
        INSERT INTO public.transaction_items (
            transaction_id, product_id, product_name_snapshot, variant_summary,
            quantity, price_adjustment, unit_price, unit_cost, line_subtotal, line_cogs
        )
        VALUES (
            v_transaction_id, v_line.product_id, v_line.product_name, v_line.variant_summary,
            v_line.quantity, v_line.price_adjustment, v_line.unit_price, v_line.unit_cost,
            v_line.line_subtotal, v_line.line_cogs
        );

        v_items_payload := v_items_payload || jsonb_build_object(
            'product_id', v_line.product_id,
            'product_name', v_line.product_name,
            'variant_summary', v_line.variant_summary,
            'quantity', v_line.quantity,
            'price_adjustment', v_line.price_adjustment,
            'unit_price', v_line.unit_price,
            'unit_cost', v_line.unit_cost,
            'line_subtotal', v_line.line_subtotal,
            'line_cogs', v_line.line_cogs
        );
    END LOOP;

    -- 11. Kurangi stok & catat stock_logs secara agregat per product_id
    FOR v_stock_req IN
        SELECT product_id, SUM(quantity)::INTEGER AS total_qty
        FROM tmp_checkout_lines
        GROUP BY product_id
        ORDER BY product_id
    LOOP
        SELECT stock INTO v_stock_before
        FROM public.products
        WHERE id = v_stock_req.product_id;

        v_stock_after := v_stock_before - v_stock_req.total_qty;

        UPDATE public.products
        SET stock = v_stock_after
        WHERE id = v_stock_req.product_id;

        INSERT INTO public.stock_logs (
            store_id, product_id, transaction_id, change_type,
            quantity_change, stock_before, stock_after, notes, created_by
        )
        VALUES (
            p_store_id, v_stock_req.product_id, v_transaction_id, 'sale',
            -v_stock_req.total_qty, v_stock_before, v_stock_after,
            'Penjualan ' || v_receipt_number, v_user_id
        );
    END LOOP;

    -- 12. Tandai open_bill sebagai 'paid' bila checkout berasal dari open_bill
    IF p_open_bill_id IS NOT NULL THEN
        UPDATE public.open_bills
        SET
            status = 'paid',
            transaction_id = v_transaction_id
        WHERE id = p_open_bill_id;
    END IF;

    RETURN jsonb_build_object(
        'transaction_id', v_transaction_id,
        'store_id', p_store_id,
        'receipt_number', v_receipt_number,
        'status', 'completed',
        'subtotal', v_subtotal,
        'discount_amount', v_discount,
        'service_charge_rate', v_service_rate,
        'service_charge_amount', v_service_amount,
        'tax_rate', v_tax_rate,
        'tax_inclusive', v_tax_inclusive,
        'tax_amount', v_tax_amount,
        'total_amount', v_total_amount,
        'payment_method', p_payment_method,
        'amount_paid', v_amount_paid,
        'change_amount', v_change_amount,
        'customer_name', v_clean_customer,
        'table_number', v_clean_table,
        'shift_id', v_active_shift_id,
        'open_bill_id', p_open_bill_id,
        'notes', v_clean_notes,
        'created_at', v_created_at,
        'items', v_items_payload
    );
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
