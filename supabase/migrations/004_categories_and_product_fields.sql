-- =============================================================================
-- 004_categories_and_product_fields.sql
-- Tahap 2:
-- 1. Tabel categories (per toko) + RLS multi-tenant
-- 2. Tambahan kolom pada products: sku, category_id, unit, min_stock
-- 3. RPC atomik adjust_product_stock untuk restock / penyesuaian stok cepat
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: categories
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, name)
);

CREATE INDEX IF NOT EXISTS idx_categories_store_id ON public.categories(store_id);

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "categories_select_member" ON public.categories;
CREATE POLICY "categories_select_member"
    ON public.categories FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "categories_insert_manager" ON public.categories;
CREATE POLICY "categories_insert_manager"
    ON public.categories FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "categories_update_manager" ON public.categories;
CREATE POLICY "categories_update_manager"
    ON public.categories FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "categories_delete_manager" ON public.categories;
CREATE POLICY "categories_delete_manager"
    ON public.categories FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 2. KOLOM TAMBAHAN PADA TABEL: products
-- -----------------------------------------------------------------------------
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS sku TEXT,
    ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'pcs',
    ADD COLUMN IF NOT EXISTS min_stock INTEGER NOT NULL DEFAULT 5 CHECK (min_stock >= 0);

CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_store_sku ON public.products(store_id, sku) WHERE sku IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. RPC ATOMIK: adjust_product_stock
-- Memperbarui products.stock sekaligus mencatat riwayat ke stock_logs
-- dalam satu transaksi database dengan row-level locking (FOR UPDATE).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_product_stock(
    p_store_id UUID,
    p_product_id UUID,
    p_change_type public.stock_change_type,
    p_quantity_change INTEGER,
    p_notes TEXT DEFAULT NULL
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role public.store_role;
    v_product public.products;
    v_stock_after INTEGER;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya owner atau admin yang dapat mengubah stok.'
            USING ERRCODE = '42501';
    END IF;

    IF p_change_type NOT IN ('initial', 'restock', 'adjustment') THEN
        RAISE EXCEPTION 'Tipe perubahan stok tidak valid untuk penyesuaian manual.'
            USING ERRCODE = '22023';
    END IF;

    IF p_quantity_change IS NULL OR p_quantity_change = 0 THEN
        RAISE EXCEPTION 'Jumlah perubahan stok tidak boleh 0.'
            USING ERRCODE = '22023';
    END IF;

    IF p_change_type = 'restock' AND p_quantity_change < 0 THEN
        RAISE EXCEPTION 'Restock harus bernilai positif.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = p_product_id
      AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Produk tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    v_stock_after := v_product.stock + p_quantity_change;
    IF v_stock_after < 0 THEN
        RAISE EXCEPTION 'Stok akhir tidak boleh kurang dari 0 (stok saat ini: %, perubahan: %).',
            v_product.stock, p_quantity_change
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.products
    SET stock = v_stock_after
    WHERE id = v_product.id
    RETURNING * INTO v_product;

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
        p_change_type,
        p_quantity_change,
        v_stock_after - p_quantity_change,
        v_stock_after,
        NULLIF(trim(COALESCE(p_notes, '')), ''),
        v_user_id
    );

    RETURN v_product;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_product_stock(UUID, UUID, public.stock_change_type, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_product_stock(UUID, UUID, public.stock_change_type, INTEGER, TEXT) TO authenticated;
