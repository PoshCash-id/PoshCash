-- =============================================================================
-- 008_stock_card_and_opname.sql
-- Fitur Kartu Stok (Stock Card / Mutasi Barang) & Stok Opname (Penyesuaian Stok)
-- 1. Tabel public.stock_adjustments + RLS multi-tenant & RBAC
-- 2. RPC atomik public.record_stock_opname (update products.stock + insert
--    stock_adjustments + insert stock_logs dalam 1 transaksi database)
-- 3. RPC public.get_stock_card untuk menyusun riwayat mutasi stok kronologis WIB
--    per produk lengkap dengan filter tanggal, jenis mutasi, dan ringkasan stok
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: stock_adjustments
-- Mencatat riwayat stok opname & penyesuaian manual (tambah/kurang/set fisik)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    adjustment_mode TEXT NOT NULL CHECK (adjustment_mode IN ('add', 'subtract', 'set_physical')),
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
    stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
    quantity_change INTEGER NOT NULL CHECK (quantity_change <> 0),
    stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
    notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_store_created
    ON public.stock_adjustments(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_store_product
    ON public.stock_adjustments(store_id, product_id, created_at DESC);

ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON TABLE public.stock_adjustments TO authenticated;

DROP POLICY IF EXISTS "stock_adjustments_select_member" ON public.stock_adjustments;
CREATE POLICY "stock_adjustments_select_member"
    ON public.stock_adjustments FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "stock_adjustments_insert_manager" ON public.stock_adjustments;
CREATE POLICY "stock_adjustments_insert_manager"
    ON public.stock_adjustments FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 2. RPC ATOMIK: record_stock_opname
-- Memperbarui products.stock secara aman (FOR UPDATE), menyimpan catatan ke
-- stock_adjustments, dan menulis mutasi ke stock_logs dalam satu transaksi.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_stock_opname(
    p_store_id UUID,
    p_product_id UUID,
    p_mode TEXT,
    p_value INTEGER,
    p_reason TEXT,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role public.store_role;
    v_product public.products;
    v_adjustment public.stock_adjustments;
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
    v_stock_before INTEGER;
    v_quantity_change INTEGER;
    v_stock_after INTEGER;
    v_log_type public.stock_change_type;
    v_log_note TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat melakukan stok opname.'
            USING ERRCODE = '42501';
    END IF;

    IF p_mode NOT IN ('add', 'subtract', 'set_physical') THEN
        RAISE EXCEPTION 'Mode penyesuaian stok tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(v_reason) = 0 THEN
        RAISE EXCEPTION 'Alasan penyesuaian stok wajib dipilih.'
            USING ERRCODE = '22023';
    END IF;

    IF p_value IS NULL THEN
        RAISE EXCEPTION 'Nilai jumlah/stok fisik wajib diisi.'
            USING ERRCODE = '22023';
    END IF;

    -- Kunci baris produk (anti race condition)
    SELECT * INTO v_product
    FROM public.products
    WHERE id = p_product_id
      AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Produk tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    v_stock_before := v_product.stock;

    IF p_mode = 'add' THEN
        IF p_value <= 0 THEN
            RAISE EXCEPTION 'Jumlah penambahan stok harus lebih dari 0.'
                USING ERRCODE = '22023';
        END IF;
        v_quantity_change := p_value;
        v_stock_after := v_stock_before + p_value;
    ELSIF p_mode = 'subtract' THEN
        IF p_value <= 0 THEN
            RAISE EXCEPTION 'Jumlah pengurangan stok harus lebih dari 0.'
                USING ERRCODE = '22023';
        END IF;
        v_quantity_change := -p_value;
        v_stock_after := v_stock_before - p_value;
    ELSE
        -- set_physical
        IF p_value < 0 THEN
            RAISE EXCEPTION 'Stok fisik tidak boleh kurang dari 0.'
                USING ERRCODE = '22023';
        END IF;
        v_stock_after := p_value;
        v_quantity_change := v_stock_after - v_stock_before;
    END IF;

    IF v_quantity_change = 0 THEN
        RAISE EXCEPTION 'Tidak ada perubahan stok (stok fisik sama dengan stok sistem saat ini: %).', v_stock_before
            USING ERRCODE = '22023';
    END IF;

    IF v_stock_after < 0 THEN
        RAISE EXCEPTION 'Stok akhir tidak boleh kurang dari 0 (stok saat ini: %, perubahan: %).',
            v_stock_before, v_quantity_change
            USING ERRCODE = '22023';
    END IF;

    -- 1. Update stok produk
    UPDATE public.products
    SET stock = v_stock_after
    WHERE id = v_product.id
    RETURNING * INTO v_product;

    -- 2. Catat di tabel stock_adjustments
    INSERT INTO public.stock_adjustments (
        store_id,
        product_id,
        adjustment_mode,
        reason,
        stock_before,
        quantity_change,
        stock_after,
        notes,
        created_by
    )
    VALUES (
        p_store_id,
        v_product.id,
        p_mode,
        v_reason,
        v_stock_before,
        v_quantity_change,
        v_stock_after,
        v_notes,
        v_user_id
    )
    RETURNING * INTO v_adjustment;

    -- 3. Sinkronkan ke stock_logs agar kartu stok selalu utuh
    IF lower(v_reason) LIKE '%restock%' AND v_quantity_change > 0 THEN
        v_log_type := 'restock';
    ELSE
        v_log_type := 'adjustment';
    END IF;

    v_log_note := CASE
        WHEN v_notes IS NOT NULL THEN '[' || v_reason || '] ' || v_notes
        ELSE '[' || v_reason || '] Penyesuaian stok (' || v_stock_before || ' -> ' || v_stock_after || ')'
    END;

    INSERT INTO public.stock_logs (
        store_id,
        product_id,
        transaction_id,
        change_type,
        quantity_change,
        stock_before,
        stock_after,
        notes,
        created_by
    )
    VALUES (
        p_store_id,
        v_product.id,
        NULL,
        v_log_type,
        v_quantity_change,
        v_stock_before,
        v_stock_after,
        v_log_note,
        v_user_id
    );

    RETURN jsonb_build_object(
        'product', to_jsonb(v_product),
        'adjustment', to_jsonb(v_adjustment)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_stock_opname(UUID, UUID, TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_stock_opname(UUID, UUID, TEXT, INTEGER, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. RPC: get_stock_card
-- Mengambil riwayat mutasi stok per produk secara kronologis (WIB)
-- dengan filter rentang tanggal, jenis mutasi, pagination, dan ringkasan stok.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_stock_card(
    p_store_id UUID,
    p_product_id UUID,
    p_from_date DATE,
    p_to_date DATE,
    p_mutation_type TEXT DEFAULT 'all',
    p_limit INTEGER DEFAULT 50,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_product public.products;
    v_from_ts TIMESTAMPTZ;
    v_to_ts TIMESTAMPTZ;
    v_total_count INTEGER := 0;
    v_total_in INTEGER := 0;
    v_total_out INTEGER := 0;
    v_opening_stock INTEGER := 0;
    v_closing_stock INTEGER := 0;
    v_rows JSONB := '[]'::JSONB;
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
        RAISE EXCEPTION 'Rentang tanggal tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = p_product_id
      AND store_id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Produk tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    v_from_ts := (p_from_date::TEXT || ' 00:00:00+07')::TIMESTAMPTZ;
    v_to_ts := (p_to_date::TEXT || ' 23:59:59.999+07')::TIMESTAMPTZ;

    -- Ringkasan stok pada filter aktif
    WITH classified AS (
        SELECT
            sl.id,
            sl.created_at,
            sl.change_type,
            sl.transaction_id,
            sl.quantity_change,
            sl.stock_before,
            sl.stock_after,
            sl.notes,
            t.receipt_number,
            CASE
                WHEN sl.change_type = 'sale' THEN 'sale'
                WHEN sl.change_type = 'adjustment' AND sl.transaction_id IS NOT NULL THEN 'void'
                WHEN sl.change_type = 'restock' THEN 'restock'
                WHEN sl.change_type = 'initial' THEN 'initial'
                ELSE 'opname'
            END AS activity_type
        FROM public.stock_logs sl
        LEFT JOIN public.transactions t ON t.id = sl.transaction_id
        WHERE sl.store_id = p_store_id
          AND sl.product_id = p_product_id
          AND sl.created_at >= v_from_ts
          AND sl.created_at <= v_to_ts
    ),
    filtered AS (
        SELECT *
        FROM classified
        WHERE p_mutation_type = 'all' OR activity_type = p_mutation_type
    )
    SELECT
        COUNT(*)::INTEGER,
        COALESCE(SUM(CASE WHEN quantity_change > 0 THEN quantity_change ELSE 0 END), 0)::INTEGER,
        COALESCE(SUM(CASE WHEN quantity_change < 0 THEN ABS(quantity_change) ELSE 0 END), 0)::INTEGER
    INTO v_total_count, v_total_in, v_total_out
    FROM filtered;

    -- Stok awal periode = stock_before dari mutasi pertama pada periode (atau stok saat ini jika kosong)
    SELECT sl.stock_before
    INTO v_opening_stock
    FROM public.stock_logs sl
    WHERE sl.store_id = p_store_id
      AND sl.product_id = p_product_id
      AND sl.created_at >= v_from_ts
      AND sl.created_at <= v_to_ts
    ORDER BY sl.created_at ASC, sl.id ASC
    LIMIT 1;

    IF v_opening_stock IS NULL THEN
        -- Cek saldo terakhir sebelum periode dimulai
        SELECT sl.stock_after
        INTO v_opening_stock
        FROM public.stock_logs sl
        WHERE sl.store_id = p_store_id
          AND sl.product_id = p_product_id
          AND sl.created_at < v_from_ts
        ORDER BY sl.created_at DESC, sl.id DESC
        LIMIT 1;
    END IF;

    IF v_opening_stock IS NULL THEN
        v_opening_stock := v_product.stock;
    END IF;

    -- Stok akhir periode = stock_after dari mutasi terakhir s/d akhir periode (atau stok produk saat ini)
    SELECT sl.stock_after
    INTO v_closing_stock
    FROM public.stock_logs sl
    WHERE sl.store_id = p_store_id
      AND sl.product_id = p_product_id
      AND sl.created_at <= v_to_ts
    ORDER BY sl.created_at DESC, sl.id DESC
    LIMIT 1;

    IF v_closing_stock IS NULL THEN
        v_closing_stock := v_product.stock;
    END IF;

    -- Ambil baris terpaginasi secara kronologis (ASC)
    WITH classified AS (
        SELECT
            sl.id,
            sl.created_at,
            sl.change_type,
            sl.transaction_id,
            sl.quantity_change,
            sl.stock_before,
            sl.stock_after,
            sl.notes,
            t.receipt_number,
            CASE
                WHEN sl.change_type = 'sale' THEN 'sale'
                WHEN sl.change_type = 'adjustment' AND sl.transaction_id IS NOT NULL THEN 'void'
                WHEN sl.change_type = 'restock' THEN 'restock'
                WHEN sl.change_type = 'initial' THEN 'initial'
                ELSE 'opname'
            END AS activity_type
        FROM public.stock_logs sl
        LEFT JOIN public.transactions t ON t.id = sl.transaction_id
        WHERE sl.store_id = p_store_id
          AND sl.product_id = p_product_id
          AND sl.created_at >= v_from_ts
          AND sl.created_at <= v_to_ts
    ),
    filtered AS (
        SELECT *
        FROM classified
        WHERE p_mutation_type = 'all' OR activity_type = p_mutation_type
        ORDER BY created_at ASC, id ASC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 5000))
        OFFSET GREATEST(0, COALESCE(p_offset, 0))
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', f.id,
                'created_at', f.created_at,
                'activity_type', f.activity_type,
                'change_type', f.change_type,
                'transaction_id', f.transaction_id,
                'receipt_number', f.receipt_number,
                'stock_before', f.stock_before,
                'quantity_change', f.quantity_change,
                'stock_after', f.stock_after,
                'notes', f.notes
            )
            ORDER BY f.created_at ASC, f.id ASC
        ),
        '[]'::JSONB
    )
    INTO v_rows
    FROM filtered f;

    RETURN jsonb_build_object(
        'product', to_jsonb(v_product),
        'summary', jsonb_build_object(
            'opening_stock', v_opening_stock,
            'total_in', v_total_in,
            'total_out', v_total_out,
            'closing_stock', v_closing_stock,
            'current_stock', v_product.stock,
            'total_mutations', v_total_count
        ),
        'rows', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_stock_card(UUID, UUID, DATE, DATE, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_stock_card(UUID, UUID, DATE, DATE, TEXT, INTEGER, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
