-- =============================================================================
-- 011_product_recipes_and_production.sql
-- Fase 2: Resep Menu (BOM), HPP Otomatis, & Produksi Stok Barang Jadi dari Resep
-- 1. Tabel public.product_recipes + RLS multi-tenant & RBAC
-- 2. Helper & Trigger sinkronisasi HPP otomatis saat ingredients.unit_cost berubah
-- 3. RPC atomik: save_product_recipe, produce_product_from_recipe, sync_recipe_hpp_for_store
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: product_recipes
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    ingredient_id UUID NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
    qty_per_unit NUMERIC(14, 4) NOT NULL CHECK (qty_per_unit > 0),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, product_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_product_recipes_store_product
    ON public.product_recipes(store_id, product_id);
CREATE INDEX IF NOT EXISTS idx_product_recipes_store_ingredient
    ON public.product_recipes(store_id, ingredient_id);

DROP TRIGGER IF EXISTS trg_product_recipes_updated_at ON public.product_recipes;
CREATE TRIGGER trg_product_recipes_updated_at
    BEFORE UPDATE ON public.product_recipes
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.product_recipes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_recipes TO authenticated;

DROP POLICY IF EXISTS "product_recipes_select_member" ON public.product_recipes;
CREATE POLICY "product_recipes_select_member"
    ON public.product_recipes FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "product_recipes_insert_manager" ON public.product_recipes;
CREATE POLICY "product_recipes_insert_manager"
    ON public.product_recipes FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "product_recipes_update_manager" ON public.product_recipes;
CREATE POLICY "product_recipes_update_manager"
    ON public.product_recipes FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "product_recipes_delete_manager" ON public.product_recipes;
CREATE POLICY "product_recipes_delete_manager"
    ON public.product_recipes FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 2. HELPER INTERNAL: recalculate_product_recipe_hpp
-- Menghitung ulang HPP murni bahan baku = SUM(qty_per_unit * ingredients.unit_cost)
-- dan memperbarui products.cost_price tanpa mengubah transaksi historis lama.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_product_recipe_hpp(
    p_store_id UUID,
    p_product_id UUID
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_recipe_count INTEGER := 0;
    v_total_hpp NUMERIC(14, 2) := 0;
BEGIN
    SELECT
        COUNT(*)::INTEGER,
        COALESCE(ROUND(SUM(pr.qty_per_unit * i.unit_cost)::NUMERIC, 2), 0)
    INTO v_recipe_count, v_total_hpp
    FROM public.product_recipes pr
    INNER JOIN public.ingredients i ON i.id = pr.ingredient_id
    WHERE pr.store_id = p_store_id
      AND pr.product_id = p_product_id;

    IF v_recipe_count > 0 THEN
        UPDATE public.products
        SET cost_price = v_total_hpp
        WHERE id = p_product_id
          AND store_id = p_store_id;
    END IF;

    RETURN v_total_hpp;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. TRIGGER OTOMATIS: Sinkronisasi HPP saat ingredients.unit_cost berubah
-- (Misal otomatis terpanggil ketika pembelian bahan baku baru di /purchases
--  memperbarui ingredients.unit_cost lewat WAC)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_sync_hpp_on_ingredient_cost_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rec RECORD;
BEGIN
    IF OLD.unit_cost IS DISTINCT FROM NEW.unit_cost THEN
        FOR v_rec IN
            SELECT DISTINCT product_id
            FROM public.product_recipes
            WHERE store_id = NEW.store_id
              AND ingredient_id = NEW.id
        LOOP
            PERFORM public.recalculate_product_recipe_hpp(NEW.store_id, v_rec.product_id);
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ingredients_sync_recipe_hpp ON public.ingredients;
CREATE TRIGGER trg_ingredients_sync_recipe_hpp
    AFTER UPDATE OF unit_cost ON public.ingredients
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_fn_sync_hpp_on_ingredient_cost_change();

-- -----------------------------------------------------------------------------
-- 4. RPC ATOMIK: save_product_recipe
-- Menyimpan/memperbarui seluruh komposisi resep untuk 1 produk & update HPP
-- Format p_items JSONB: [{"ingredient_id":"uuid","qty_per_unit":18,"notes":"..."}]
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_product_recipe(
    p_store_id UUID,
    p_product_id UUID,
    p_items JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role public.store_role;
    v_item RECORD;
    v_ing_exists BOOLEAN;
    v_calculated_hpp NUMERIC(14, 2) := 0;
    v_recipe_count INTEGER := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat mengatur resep.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.products
        WHERE id = p_product_id AND store_id = p_store_id
    ) THEN
        RAISE EXCEPTION 'Produk tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Format daftar bahan resep tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    -- Hapus komposisi resep lama produk ini lalu masukkan yang baru secara atomik
    DELETE FROM public.product_recipes
    WHERE store_id = p_store_id
      AND product_id = p_product_id;

    FOR v_item IN
        SELECT
            NULLIF(elem->>'ingredient_id', '')::UUID AS ingredient_id,
            SUM((elem->>'qty_per_unit')::NUMERIC)::NUMERIC(14, 4) AS qty_per_unit,
            MAX(NULLIF(trim(COALESCE(elem->>'notes', '')), '')) AS notes
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY NULLIF(elem->>'ingredient_id', '')::UUID
    LOOP
        IF v_item.ingredient_id IS NULL OR v_item.qty_per_unit IS NULL OR v_item.qty_per_unit <= 0 THEN
            RAISE EXCEPTION 'Setiap baris resep harus memiliki bahan baku valid dan takaran > 0.'
                USING ERRCODE = '22023';
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.ingredients
            WHERE id = v_item.ingredient_id
              AND store_id = p_store_id
              AND is_active = TRUE
        ) INTO v_ing_exists;

        IF NOT v_ing_exists THEN
            RAISE EXCEPTION 'Bahan baku (%) tidak ditemukan atau sudah nonaktif.', v_item.ingredient_id
                USING ERRCODE = 'P0002';
        END IF;

        INSERT INTO public.product_recipes (
            store_id,
            product_id,
            ingredient_id,
            qty_per_unit,
            notes
        )
        VALUES (
            p_store_id,
            p_product_id,
            v_item.ingredient_id,
            v_item.qty_per_unit,
            v_item.notes
        );

        v_recipe_count := v_recipe_count + 1;
    END LOOP;

    IF v_recipe_count > 0 THEN
        v_calculated_hpp := public.recalculate_product_recipe_hpp(p_store_id, p_product_id);
    ELSE
        SELECT cost_price INTO v_calculated_hpp
        FROM public.products
        WHERE id = p_product_id AND store_id = p_store_id;
    END IF;

    RETURN jsonb_build_object(
        'product_id', p_product_id,
        'calculated_hpp', v_calculated_hpp,
        'recipe_count', v_recipe_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.save_product_recipe(UUID, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_product_recipe(UUID, UUID, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. RPC ATOMIK: produce_product_from_recipe
-- Memproduksi / mencetak p_qty unit menu jadi dari resep:
-- - Validasi resep ada & seluruh stok bahan baku mencukupi (lock FOR UPDATE)
-- - Kurangi ingredients.current_stock & catat ingredient_stock_logs ('recipe_usage')
-- - Tambah products.stock, update products.cost_price, & catat stock_logs ('restock')
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.produce_product_from_recipe(
    p_store_id UUID,
    p_product_id UUID,
    p_qty INTEGER,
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
    v_rec RECORD;
    v_ing public.ingredients;
    v_recipe_count INTEGER := 0;
    v_recipe_hpp NUMERIC(14, 2) := 0;
    v_needed_qty NUMERIC(14, 3);
    v_ing_after NUMERIC(14, 3);
    v_prod_after INTEGER;
    v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
    v_consumed JSONB := '[]'::JSONB;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat memproduksi stok dari resep.'
            USING ERRCODE = '42501';
    END IF;

    IF p_qty IS NULL OR p_qty <= 0 THEN
        RAISE EXCEPTION 'Jumlah produksi menu harus lebih dari 0.'
            USING ERRCODE = '22023';
    END IF;

    -- Kunci produk
    SELECT * INTO v_product
    FROM public.products
    WHERE id = p_product_id
      AND store_id = p_store_id
      AND is_active = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Produk tidak ditemukan atau sudah nonaktif.'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_recipe_count
    FROM public.product_recipes
    WHERE store_id = p_store_id
      AND product_id = p_product_id;

    IF v_recipe_count = 0 THEN
        RAISE EXCEPTION 'Produk "%" belum memiliki resep bahan baku. Susun resepnya terlebih dahulu.', v_product.name
            USING ERRCODE = '22023';
    END IF;

    -- Kunci & validasi seluruh bahan baku secara berurutan (anti-deadlock)
    FOR v_rec IN
        SELECT pr.ingredient_id, pr.qty_per_unit
        FROM public.product_recipes pr
        WHERE pr.store_id = p_store_id
          AND pr.product_id = p_product_id
        ORDER BY pr.ingredient_id
    LOOP
        SELECT * INTO v_ing
        FROM public.ingredients
        WHERE id = v_rec.ingredient_id
          AND store_id = p_store_id
          AND is_active = TRUE
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Salah satu bahan baku pada resep sudah tidak aktif atau tidak ditemukan.'
                USING ERRCODE = 'P0002';
        END IF;

        v_needed_qty := ROUND((p_qty * v_rec.qty_per_unit)::NUMERIC, 3);

        IF v_ing.current_stock < v_needed_qty THEN
            RAISE EXCEPTION 'Stok bahan baku "%" tidak mencukupi (dibutuhkan: % %, tersedia: % %).',
                v_ing.name, v_needed_qty, v_ing.base_unit, v_ing.current_stock, v_ing.base_unit
                USING ERRCODE = '22023';
        END IF;

        v_recipe_hpp := v_recipe_hpp + ROUND((v_rec.qty_per_unit * v_ing.unit_cost)::NUMERIC, 2);
        v_ing_after := ROUND((v_ing.current_stock - v_needed_qty)::NUMERIC, 3);

        UPDATE public.ingredients
        SET current_stock = v_ing_after
        WHERE id = v_ing.id;

        INSERT INTO public.ingredient_stock_logs (
            store_id,
            ingredient_id,
            change_qty,
            balance_after,
            unit_cost,
            reference_type,
            reference_id,
            notes,
            created_by
        )
        VALUES (
            p_store_id,
            v_ing.id,
            -v_needed_qty,
            v_ing_after,
            v_ing.unit_cost,
            'recipe_usage',
            v_product.id,
            'Produksi ' || p_qty || ' ' || v_product.unit || ' ' || v_product.name
                || CASE WHEN v_clean_notes IS NOT NULL THEN ' — ' || v_clean_notes ELSE '' END,
            v_user_id
        );

        v_consumed := v_consumed || jsonb_build_object(
            'ingredient_id', v_ing.id,
            'ingredient_name', v_ing.name,
            'base_unit', v_ing.base_unit,
            'consumed_qty', v_needed_qty,
            'balance_after', v_ing_after
        );
    END LOOP;

    -- Tambah stok produk jadi + perbarui HPP produk sesuai HPP resep terbaru
    v_prod_after := v_product.stock + p_qty;

    UPDATE public.products
    SET
        stock = v_prod_after,
        cost_price = v_recipe_hpp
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
        'restock',
        p_qty,
        v_prod_after - p_qty,
        v_prod_after,
        'Produksi dari resep (' || p_qty || ' ' || v_product.unit || ')'
            || CASE WHEN v_clean_notes IS NOT NULL THEN ' — ' || v_clean_notes ELSE '' END,
        v_user_id
    );

    RETURN jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'unit', v_product.unit,
        'produced_qty', p_qty,
        'new_stock', v_product.stock,
        'recipe_hpp', v_recipe_hpp,
        'consumed_ingredients', v_consumed
    );
END;
$$;

REVOKE ALL ON FUNCTION public.produce_product_from_recipe(UUID, UUID, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.produce_product_from_recipe(UUID, UUID, INTEGER, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC: sync_recipe_hpp_for_store
-- Menyinkronkan ulang HPP seluruh produk yang memiliki resep di toko
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_recipe_hpp_for_store(
    p_store_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role public.store_role;
    v_rec RECORD;
    v_updated_count INTEGER := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat menyinkronkan HPP.'
            USING ERRCODE = '42501';
    END IF;

    FOR v_rec IN
        SELECT DISTINCT product_id
        FROM public.product_recipes
        WHERE store_id = p_store_id
    LOOP
        PERFORM public.recalculate_product_recipe_hpp(p_store_id, v_rec.product_id);
        v_updated_count := v_updated_count + 1;
    END LOOP;

    RETURN v_updated_count;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_recipe_hpp_for_store(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_recipe_hpp_for_store(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
