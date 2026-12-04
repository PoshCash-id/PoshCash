-- =============================================================================
-- 010_ingredients_and_purchase_support.sql
-- Fase 1: Master Bahan Baku & Konversi Satuan + Integrasi Pembelian Supplier
-- 1. Tabel public.ingredients + RLS multi-tenant & RBAC
-- 2. Tabel public.ingredient_stock_logs + RLS
-- 3. Perluasan backward-compatible public.purchase_items (produk ATAU bahan baku)
-- 4. Pembaruan RPC atomik create_purchase & void_purchase untuk produk + bahan baku
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: ingredients
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ingredients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    category TEXT NOT NULL DEFAULT 'Lainnya',
    base_unit TEXT NOT NULL DEFAULT 'gram' CHECK (char_length(trim(base_unit)) > 0),
    purchase_unit TEXT NOT NULL DEFAULT 'kg' CHECK (char_length(trim(purchase_unit)) > 0),
    conversion_factor NUMERIC(14, 4) NOT NULL DEFAULT 1 CHECK (conversion_factor > 0),
    current_stock NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    unit_cost NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    min_stock NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingredients_store_active ON public.ingredients(store_id, is_active);
CREATE INDEX IF NOT EXISTS idx_ingredients_store_category ON public.ingredients(store_id, category);

DROP TRIGGER IF EXISTS trg_ingredients_updated_at ON public.ingredients;
CREATE TRIGGER trg_ingredients_updated_at
    BEFORE UPDATE ON public.ingredients
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ingredients TO authenticated;

DROP POLICY IF EXISTS "ingredients_select_member" ON public.ingredients;
CREATE POLICY "ingredients_select_member"
    ON public.ingredients FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "ingredients_insert_manager" ON public.ingredients;
CREATE POLICY "ingredients_insert_manager"
    ON public.ingredients FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "ingredients_update_manager" ON public.ingredients;
CREATE POLICY "ingredients_update_manager"
    ON public.ingredients FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "ingredients_delete_manager" ON public.ingredients;
CREATE POLICY "ingredients_delete_manager"
    ON public.ingredients FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 2. TABEL: ingredient_stock_logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ingredient_stock_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    ingredient_id UUID NOT NULL REFERENCES public.ingredients(id) ON DELETE CASCADE,
    change_qty NUMERIC(14, 3) NOT NULL CHECK (change_qty <> 0),
    balance_after NUMERIC(14, 3) NOT NULL CHECK (balance_after >= 0),
    unit_cost NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    reference_type TEXT NOT NULL CHECK (
        reference_type IN ('initial', 'purchase', 'opname', 'void_purchase', 'recipe_usage', 'adjustment')
    ),
    reference_id UUID,
    notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingredient_logs_store_created
    ON public.ingredient_stock_logs(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ingredient_logs_ingredient
    ON public.ingredient_stock_logs(store_id, ingredient_id, created_at DESC);

ALTER TABLE public.ingredient_stock_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON TABLE public.ingredient_stock_logs TO authenticated;

DROP POLICY IF EXISTS "ingredient_stock_logs_select_member" ON public.ingredient_stock_logs;
CREATE POLICY "ingredient_stock_logs_select_member"
    ON public.ingredient_stock_logs FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "ingredient_stock_logs_insert_manager" ON public.ingredient_stock_logs;
CREATE POLICY "ingredient_stock_logs_insert_manager"
    ON public.ingredient_stock_logs FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 3. PERLUASAN TABEL: purchase_items (Backward-Compatible)
-- Mengizinkan item pembelian berupa Produk (product_id) ATAU Bahan Baku (ingredient_id)
-- -----------------------------------------------------------------------------
ALTER TABLE public.purchase_items
    ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE public.purchase_items
    ADD COLUMN IF NOT EXISTS ingredient_id UUID REFERENCES public.ingredients(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT 'product',
    ADD COLUMN IF NOT EXISTS purchase_unit_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS base_unit_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS conversion_factor_snapshot NUMERIC(14, 4),
    ADD COLUMN IF NOT EXISTS qty_in_base_unit NUMERIC(14, 3);

DO $$ BEGIN
    ALTER TABLE public.purchase_items
        ADD CONSTRAINT chk_purchase_item_type CHECK (item_type IN ('product', 'ingredient'));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.purchase_items
        ADD CONSTRAINT chk_purchase_item_target CHECK (
            (product_id IS NOT NULL AND ingredient_id IS NULL AND item_type = 'product')
            OR (product_id IS NULL AND ingredient_id IS NOT NULL AND item_type = 'ingredient')
        );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_purchase_items_ingredient_id
    ON public.purchase_items(ingredient_id) WHERE ingredient_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. PERBARUI RPC ATOMIK: create_purchase
-- Mendukung item Produk (product_id) DAN/ATAU Bahan Baku (ingredient_id)
-- Format p_items JSONB:
-- [{"product_id":"uuid","quantity":10,"unit_cost":8000}]
-- atau
-- [{"ingredient_id":"uuid","quantity":2,"unit_cost":220000}]
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_purchase(
    p_store_id UUID,
    p_supplier_id UUID,
    p_purchase_date DATE,
    p_payment_type TEXT,
    p_initial_paid_amount NUMERIC DEFAULT 0,
    p_payment_method TEXT DEFAULT 'transfer',
    p_items JSONB DEFAULT '[]'::JSONB,
    p_invoice_number TEXT DEFAULT NULL,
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
    v_supplier public.suppliers;
    v_product public.products;
    v_ingredient public.ingredients;
    v_item RECORD;
    v_item_count INTEGER;
    v_total_amount NUMERIC(14, 2) := 0;
    v_paid_amount NUMERIC(14, 2) := 0;
    v_remaining_amount NUMERIC(14, 2) := 0;
    v_payment_status TEXT;
    v_invoice_number TEXT;
    v_purchase public.purchases;
    v_payment public.purchase_payments;
    v_stock_after INTEGER;
    v_ing_stock_after NUMERIC(14, 3);
    v_qty_base NUMERIC(14, 3);
    v_cost_per_base NUMERIC(14, 4);
    v_new_unit_cost NUMERIC(14, 4);
    v_line_subtotal NUMERIC(14, 2);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat mencatat pembelian.'
            USING ERRCODE = '42501';
    END IF;

    IF p_payment_type NOT IN ('cash_full', 'installment') THEN
        RAISE EXCEPTION 'Tipe pembayaran harus cash_full (Lunas) atau installment (Cicilan).'
            USING ERRCODE = '22023';
    END IF;

    IF p_payment_method NOT IN ('cash', 'qris', 'transfer') THEN
        RAISE EXCEPTION 'Metode pembayaran tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Daftar barang pembelian tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_array_length(p_items) INTO v_item_count;
    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Minimal harus ada 1 barang dalam nota pembelian.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_supplier
    FROM public.suppliers
    WHERE id = p_supplier_id
      AND store_id = p_store_id
      AND is_active = TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier tidak ditemukan atau sudah nonaktif.'
            USING ERRCODE = 'P0002';
    END IF;

    CREATE TEMP TABLE tmp_purchase_product_lines (
        product_id UUID NOT NULL,
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_cost NUMERIC(14, 2) NOT NULL,
        subtotal NUMERIC(14, 2) NOT NULL,
        stock_before INTEGER NOT NULL
    ) ON COMMIT DROP;

    CREATE TEMP TABLE tmp_purchase_ingredient_lines (
        ingredient_id UUID NOT NULL,
        ingredient_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_cost NUMERIC(14, 2) NOT NULL,
        subtotal NUMERIC(14, 2) NOT NULL,
        purchase_unit TEXT NOT NULL,
        base_unit TEXT NOT NULL,
        conversion_factor NUMERIC(14, 4) NOT NULL,
        qty_in_base_unit NUMERIC(14, 3) NOT NULL,
        stock_before NUMERIC(14, 3) NOT NULL,
        old_unit_cost NUMERIC(14, 4) NOT NULL
    ) ON COMMIT DROP;

    -- Validasi setiap elemen punya tepat salah satu: product_id ATAU ingredient_id
    FOR v_item IN
        SELECT
            NULLIF(elem->>'product_id', '')::UUID AS product_id,
            NULLIF(elem->>'ingredient_id', '')::UUID AS ingredient_id,
            (elem->>'quantity')::INTEGER AS quantity,
            (elem->>'unit_cost')::NUMERIC AS unit_cost
        FROM jsonb_array_elements(p_items) AS elem
    LOOP
        IF (v_item.product_id IS NULL AND v_item.ingredient_id IS NULL)
           OR (v_item.product_id IS NOT NULL AND v_item.ingredient_id IS NOT NULL) THEN
            RAISE EXCEPTION 'Setiap item pembelian harus memilih tepat satu: Produk atau Bahan Baku.'
                USING ERRCODE = '22023';
        END IF;

        IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Jumlah beli setiap item harus lebih dari 0.'
                USING ERRCODE = '22023';
        END IF;

        IF v_item.unit_cost IS NULL OR v_item.unit_cost < 0 THEN
            RAISE EXCEPTION 'Harga beli satuan tidak boleh bernilai negatif.'
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- A. Kunci & validasi item PRODUK (urutan product_id anti-deadlock)
    FOR v_item IN
        SELECT
            NULLIF(elem->>'product_id', '')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS quantity,
            ROUND(AVG((elem->>'unit_cost')::NUMERIC), 2) AS unit_cost
        FROM jsonb_array_elements(p_items) AS elem
        WHERE NULLIF(elem->>'product_id', '') IS NOT NULL
        GROUP BY NULLIF(elem->>'product_id', '')::UUID
        ORDER BY NULLIF(elem->>'product_id', '')::UUID
    LOOP
        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
          AND store_id = p_store_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produk (%) tidak ditemukan di toko ini.', v_item.product_id
                USING ERRCODE = 'P0002';
        END IF;

        v_line_subtotal := ROUND((v_item.quantity * v_item.unit_cost)::NUMERIC, 2);
        v_total_amount := v_total_amount + v_line_subtotal;

        INSERT INTO tmp_purchase_product_lines (
            product_id, product_name, quantity, unit_cost, subtotal, stock_before
        )
        VALUES (
            v_product.id, v_product.name, v_item.quantity,
            v_item.unit_cost, v_line_subtotal, v_product.stock
        );
    END LOOP;

    -- B. Kunci & validasi item BAHAN BAKU (urutan ingredient_id anti-deadlock)
    FOR v_item IN
        SELECT
            NULLIF(elem->>'ingredient_id', '')::UUID AS ingredient_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS quantity,
            ROUND(AVG((elem->>'unit_cost')::NUMERIC), 2) AS unit_cost
        FROM jsonb_array_elements(p_items) AS elem
        WHERE NULLIF(elem->>'ingredient_id', '') IS NOT NULL
        GROUP BY NULLIF(elem->>'ingredient_id', '')::UUID
        ORDER BY NULLIF(elem->>'ingredient_id', '')::UUID
    LOOP
        SELECT * INTO v_ingredient
        FROM public.ingredients
        WHERE id = v_item.ingredient_id
          AND store_id = p_store_id
          AND is_active = TRUE
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Bahan baku (%) tidak ditemukan atau nonaktif.', v_item.ingredient_id
                USING ERRCODE = 'P0002';
        END IF;

        v_line_subtotal := ROUND((v_item.quantity * v_item.unit_cost)::NUMERIC, 2);
        v_qty_base := ROUND((v_item.quantity * v_ingredient.conversion_factor)::NUMERIC, 3);
        v_total_amount := v_total_amount + v_line_subtotal;

        INSERT INTO tmp_purchase_ingredient_lines (
            ingredient_id, ingredient_name, quantity, unit_cost, subtotal,
            purchase_unit, base_unit, conversion_factor, qty_in_base_unit,
            stock_before, old_unit_cost
        )
        VALUES (
            v_ingredient.id, v_ingredient.name, v_item.quantity, v_item.unit_cost, v_line_subtotal,
            v_ingredient.purchase_unit, v_ingredient.base_unit, v_ingredient.conversion_factor,
            v_qty_base, v_ingredient.current_stock, v_ingredient.unit_cost
        );
    END LOOP;

    IF v_total_amount <= 0 THEN
        RAISE EXCEPTION 'Total nominal pembelian harus lebih dari Rp0.'
            USING ERRCODE = '22023';
    END IF;

    -- Hitung status pembayaran & sisa hutang
    IF p_payment_type = 'cash_full' THEN
        v_paid_amount := v_total_amount;
        v_remaining_amount := 0;
        v_payment_status := 'paid';
    ELSE
        v_paid_amount := ROUND(COALESCE(p_initial_paid_amount, 0)::NUMERIC, 2);
        IF v_paid_amount < 0 OR v_paid_amount > v_total_amount THEN
            RAISE EXCEPTION 'Pembayaran awal harus antara Rp0 dan total pembelian (Rp%).', v_total_amount
                USING ERRCODE = '22023';
        END IF;
        v_remaining_amount := v_total_amount - v_paid_amount;
        IF v_remaining_amount = 0 THEN
            v_payment_status := 'paid';
        ELSIF v_paid_amount > 0 THEN
            v_payment_status := 'partial';
        ELSE
            v_payment_status := 'unpaid';
        END IF;
    END IF;

    v_invoice_number := NULLIF(trim(COALESCE(p_invoice_number, '')), '');
    IF v_invoice_number IS NULL THEN
        v_invoice_number := 'PO-'
            || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD')
            || '-'
            || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6));
    END IF;

    INSERT INTO public.purchases (
        store_id,
        supplier_id,
        invoice_number,
        purchase_date,
        payment_type,
        payment_status,
        total_amount,
        paid_amount,
        remaining_amount,
        notes,
        status,
        created_by
    )
    VALUES (
        p_store_id,
        v_supplier.id,
        v_invoice_number,
        COALESCE(p_purchase_date, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
        p_payment_type,
        v_payment_status,
        v_total_amount,
        v_paid_amount,
        v_remaining_amount,
        NULLIF(trim(COALESCE(p_notes, '')), ''),
        'completed',
        v_user_id
    )
    RETURNING * INTO v_purchase;

    -- Simpan item PRODUK + update products.stock + tulis stock_logs
    FOR v_item IN SELECT * FROM tmp_purchase_product_lines LOOP
        INSERT INTO public.purchase_items (
            purchase_id,
            item_type,
            product_id,
            ingredient_id,
            product_name_snapshot,
            quantity,
            unit_cost,
            subtotal
        )
        VALUES (
            v_purchase.id,
            'product',
            v_item.product_id,
            NULL,
            v_item.product_name,
            v_item.quantity,
            v_item.unit_cost,
            v_item.subtotal
        );

        v_stock_after := v_item.stock_before + v_item.quantity;

        UPDATE public.products
        SET stock = v_stock_after
        WHERE id = v_item.product_id;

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
            v_item.product_id,
            NULL,
            'restock',
            v_item.quantity,
            v_item.stock_before,
            v_stock_after,
            'Pembelian ' || v_invoice_number || ' — Supplier: ' || v_supplier.name,
            v_user_id
        );
    END LOOP;

    -- Simpan item BAHAN BAKU + konversi satuan terkecil + update unit_cost (WAC) + ingredient_stock_logs
    FOR v_item IN SELECT * FROM tmp_purchase_ingredient_lines LOOP
        INSERT INTO public.purchase_items (
            purchase_id,
            item_type,
            product_id,
            ingredient_id,
            product_name_snapshot,
            quantity,
            unit_cost,
            subtotal,
            purchase_unit_snapshot,
            base_unit_snapshot,
            conversion_factor_snapshot,
            qty_in_base_unit
        )
        VALUES (
            v_purchase.id,
            'ingredient',
            NULL,
            v_item.ingredient_id,
            v_item.ingredient_name,
            v_item.quantity,
            v_item.unit_cost,
            v_item.subtotal,
            v_item.purchase_unit,
            v_item.base_unit,
            v_item.conversion_factor,
            v_item.qty_in_base_unit
        );

        v_ing_stock_after := ROUND((v_item.stock_before + v_item.qty_in_base_unit)::NUMERIC, 3);
        v_cost_per_base := CASE
            WHEN v_item.qty_in_base_unit > 0 THEN ROUND((v_item.subtotal / v_item.qty_in_base_unit)::NUMERIC, 4)
            ELSE v_item.old_unit_cost
        END;

        -- Weighted Average Cost (WAC) per satuan terkecil
        IF v_ing_stock_after > 0 THEN
            v_new_unit_cost := ROUND(
                (((v_item.stock_before * v_item.old_unit_cost) + v_item.subtotal) / v_ing_stock_after)::NUMERIC,
                4
            );
        ELSE
            v_new_unit_cost := v_cost_per_base;
        END IF;

        UPDATE public.ingredients
        SET
            current_stock = v_ing_stock_after,
            unit_cost = v_new_unit_cost
        WHERE id = v_item.ingredient_id;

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
            v_item.ingredient_id,
            v_item.qty_in_base_unit,
            v_ing_stock_after,
            v_cost_per_base,
            'purchase',
            v_purchase.id,
            'Pembelian ' || v_invoice_number || ' — Supplier: ' || v_supplier.name
                || ' (' || v_item.quantity || ' ' || v_item.purchase_unit || ')',
            v_user_id
        );
    END LOOP;

    -- Catat pembayaran awal jika > 0
    IF v_paid_amount > 0 THEN
        INSERT INTO public.purchase_payments (
            store_id,
            purchase_id,
            amount,
            payment_date,
            payment_method,
            notes,
            created_by
        )
        VALUES (
            p_store_id,
            v_purchase.id,
            v_paid_amount,
            v_purchase.purchase_date,
            p_payment_method,
            CASE
                WHEN p_payment_type = 'cash_full' THEN 'Pelunasan penuh saat pembelian'
                ELSE 'Pembayaran awal / DP pembelian'
            END,
            v_user_id
        )
        RETURNING * INTO v_payment;
    END IF;

    RETURN jsonb_build_object(
        'purchase', to_jsonb(v_purchase),
        'supplier_name', v_supplier.name,
        'initial_payment', CASE WHEN v_paid_amount > 0 THEN to_jsonb(v_payment) ELSE NULL END
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. PERBARUI RPC ATOMIK: void_purchase
-- Mendukung pembalikan stok Produk DAN Bahan Baku secara aman (anti-minus)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_purchase(
    p_store_id UUID,
    p_purchase_id UUID,
    p_void_reason TEXT
)
RETURNS public.purchases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role public.store_role;
    v_purchase public.purchases;
    v_supplier_name TEXT;
    v_item RECORD;
    v_product public.products;
    v_ingredient public.ingredients;
    v_reason TEXT := trim(COALESCE(p_void_reason, ''));
    v_stock_after INTEGER;
    v_ing_stock_after NUMERIC(14, 3);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat membatalkan pembelian.'
            USING ERRCODE = '42501';
    END IF;

    IF char_length(v_reason) < 3 THEN
        RAISE EXCEPTION 'Alasan void pembelian wajib diisi minimal 3 karakter.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_purchase
    FROM public.purchases
    WHERE id = p_purchase_id
      AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nota pembelian tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_purchase.status = 'voided' THEN
        RAISE EXCEPTION 'Nota pembelian % sudah di-void sebelumnya.', v_purchase.invoice_number
            USING ERRCODE = '22023';
    END IF;

    SELECT name INTO v_supplier_name FROM public.suppliers WHERE id = v_purchase.supplier_id;

    -- A. Kembalikan stok PRODUK
    FOR v_item IN
        SELECT
            product_id,
            SUM(quantity)::INTEGER AS total_qty
        FROM public.purchase_items
        WHERE purchase_id = v_purchase.id
          AND product_id IS NOT NULL
        GROUP BY product_id
        ORDER BY product_id
    LOOP
        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
          AND store_id = p_store_id
        FOR UPDATE;

        IF FOUND THEN
            IF v_product.stock < v_item.total_qty THEN
                RAISE EXCEPTION 'Void gagal: stok produk "%" saat ini (%) lebih kecil dari jumlah pembelian (%).',
                    v_product.name, v_product.stock, v_item.total_qty
                    USING ERRCODE = '22023';
            END IF;

            v_stock_after := v_product.stock - v_item.total_qty;

            UPDATE public.products
            SET stock = v_stock_after
            WHERE id = v_product.id;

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
                'adjustment',
                -v_item.total_qty,
                v_product.stock,
                v_stock_after,
                'Void Pembelian ' || v_purchase.invoice_number || ' (' || COALESCE(v_supplier_name, '-') || '): ' || v_reason,
                v_user_id
            );
        END IF;
    END LOOP;

    -- B. Kembalikan stok BAHAN BAKU (dalam satuan terkecil)
    FOR v_item IN
        SELECT
            ingredient_id,
            SUM(COALESCE(qty_in_base_unit, quantity * COALESCE(conversion_factor_snapshot, 1)))::NUMERIC(14, 3) AS total_base_qty
        FROM public.purchase_items
        WHERE purchase_id = v_purchase.id
          AND ingredient_id IS NOT NULL
        GROUP BY ingredient_id
        ORDER BY ingredient_id
    LOOP
        SELECT * INTO v_ingredient
        FROM public.ingredients
        WHERE id = v_item.ingredient_id
          AND store_id = p_store_id
        FOR UPDATE;

        IF FOUND THEN
            IF v_ingredient.current_stock < v_item.total_base_qty THEN
                RAISE EXCEPTION 'Void gagal: stok bahan baku "%" saat ini (% %) lebih kecil dari jumlah pembelian (% %).',
                    v_ingredient.name, v_ingredient.current_stock, v_ingredient.base_unit,
                    v_item.total_base_qty, v_ingredient.base_unit
                    USING ERRCODE = '22023';
            END IF;

            v_ing_stock_after := ROUND((v_ingredient.current_stock - v_item.total_base_qty)::NUMERIC, 3);

            UPDATE public.ingredients
            SET current_stock = v_ing_stock_after
            WHERE id = v_ingredient.id;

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
                v_ingredient.id,
                -v_item.total_base_qty,
                v_ing_stock_after,
                v_ingredient.unit_cost,
                'void_purchase',
                v_purchase.id,
                'Void Pembelian ' || v_purchase.invoice_number || ' (' || COALESCE(v_supplier_name, '-') || '): ' || v_reason,
                v_user_id
            );
        END IF;
    END LOOP;

    UPDATE public.purchases
    SET
        status = 'voided',
        void_reason = v_reason,
        voided_by = v_user_id,
        voided_at = NOW()
    WHERE id = v_purchase.id
    RETURNING * INTO v_purchase;

    RETURN v_purchase;
END;
$$;

REVOKE ALL ON FUNCTION public.create_purchase(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_purchase(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, JSONB, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.void_purchase(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_purchase(UUID, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
