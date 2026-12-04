-- =============================================================================
-- 012_rbac_team_accounts.sql
-- Manajemen Akun Tim & Hak Akses Berbasis Peran (RBAC) Warsita
-- Peran utama: owner, kasir, produksi (backward-compatible dgn admin/cashier)
-- - Perluasan store_members: is_active, display_name, email, notes, updated_at
-- - Proteksi anti-lockout: cegah penonaktifan / penurunan owner aktif terakhir
-- - Pembaruan helper RLS, kebijakan RLS per peran, & RPC terkait
-- - RPC manajemen akun tim khusus owner aktif
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TAMBAH NILAI ENUM store_role ('kasir', 'produksi')
-- Catatan: seluruh policy & fungsi di bawah membandingkan role::text agar aman
-- dijalankan dalam satu skrip di Supabase SQL Editor.
-- -----------------------------------------------------------------------------
ALTER TYPE public.store_role ADD VALUE IF NOT EXISTS 'kasir';
ALTER TYPE public.store_role ADD VALUE IF NOT EXISTS 'produksi';

-- -----------------------------------------------------------------------------
-- 2. PERLUASAN TABEL store_members
-- -----------------------------------------------------------------------------
ALTER TABLE public.store_members
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS display_name TEXT,
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_store_members_store_active
    ON public.store_members(store_id, is_active);

DROP TRIGGER IF EXISTS trg_store_members_updated_at ON public.store_members;
CREATE TRIGGER trg_store_members_updated_at
    BEFORE UPDATE ON public.store_members
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- Backfill email & display_name dari auth.users untuk keanggotaan yang sudah ada
UPDATE public.store_members sm
SET
    email = COALESCE(sm.email, au.email),
    display_name = COALESCE(
        NULLIF(trim(sm.display_name), ''),
        NULLIF(trim(COALESCE(au.raw_user_meta_data->>'full_name', au.raw_user_meta_data->>'name', '')), ''),
        split_part(COALESCE(au.email, ''), '@', 1)
    )
FROM auth.users au
WHERE au.id = sm.user_id
  AND (sm.email IS NULL OR sm.display_name IS NULL);

-- -----------------------------------------------------------------------------
-- 3. TRIGGER PROTEKSI: CEGAH PENONAKTIFAN / PENURUNAN OWNER AKTIF TERAKHIR
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_last_active_owner_loss()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_other_active_owners INTEGER := 0;
BEGIN
    -- Hanya perlu cek jika baris lama adalah owner yang sedang aktif
    IF OLD.role::text = 'owner' AND OLD.is_active = TRUE THEN
        IF TG_OP = 'DELETE' THEN
            -- Izinkan jika seluruh toko sedang dihapus via ON DELETE CASCADE
            IF NOT EXISTS (SELECT 1 FROM public.stores WHERE id = OLD.store_id) THEN
                RETURN OLD;
            END IF;

            SELECT COUNT(*)::INTEGER INTO v_other_active_owners
            FROM public.store_members
            WHERE store_id = OLD.store_id
              AND id <> OLD.id
              AND role::text = 'owner'
              AND is_active = TRUE;

            IF v_other_active_owners = 0 THEN
                RAISE EXCEPTION 'Tidak dapat menghapus Owner aktif terakhir pada toko ini.'
                    USING ERRCODE = '22023';
            END IF;
            RETURN OLD;
        ELSIF TG_OP = 'UPDATE' THEN
            IF NEW.role::text <> 'owner' OR NEW.is_active = FALSE THEN
                SELECT COUNT(*)::INTEGER INTO v_other_active_owners
                FROM public.store_members
                WHERE store_id = OLD.store_id
                  AND id <> OLD.id
                  AND role::text = 'owner'
                  AND is_active = TRUE;

                IF v_other_active_owners = 0 THEN
                    RAISE EXCEPTION 'Tidak dapat menonaktifkan atau mengubah peran Owner aktif terakhir pada toko ini.'
                        USING ERRCODE = '22023';
                END IF;
            END IF;
            RETURN NEW;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_last_active_owner ON public.store_members;
CREATE TRIGGER trg_prevent_last_active_owner
    BEFORE UPDATE OR DELETE ON public.store_members
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_last_active_owner_loss();

-- -----------------------------------------------------------------------------
-- 4. PERBARUI HELPER FUNCTIONS RLS (WAJIB is_active = TRUE)
-- Begitu is_active = FALSE, seluruh RLS & RPC otomatis menolak akses user.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_user_store_role(p_store_id UUID)
RETURNS public.store_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT sm.role
    FROM public.store_members sm
    WHERE sm.store_id = p_store_id
      AND sm.user_id = auth.uid()
      AND sm.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_store_member(p_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.store_members sm
        WHERE sm.store_id = p_store_id
          AND sm.user_id = auth.uid()
          AND sm.is_active = TRUE
    );
$$;

GRANT EXECUTE ON FUNCTION public.get_user_store_role(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_store_member(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. PEMBARUAN KEBIJAKAN RLS SESUAI MATRIKS PERAN (owner, kasir, produksi)
-- -----------------------------------------------------------------------------

-- 5A. store_members:
-- - User selalu boleh SELECT baris dirinya (termasuk bila is_active = false agar UI bisa menampilkan pesan akun nonaktif)
-- - Hanya owner aktif yang boleh SELECT seluruh anggota & INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS "store_members_select" ON public.store_members;
CREATE POLICY "store_members_select"
    ON public.store_members FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR public.get_user_store_role(store_id)::text = 'owner'
    );

DROP POLICY IF EXISTS "store_members_insert_owner" ON public.store_members;
CREATE POLICY "store_members_insert_owner"
    ON public.store_members FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text = 'owner');

DROP POLICY IF EXISTS "store_members_update_owner" ON public.store_members;
CREATE POLICY "store_members_update_owner"
    ON public.store_members FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text = 'owner')
    WITH CHECK (public.get_user_store_role(store_id)::text = 'owner');

DROP POLICY IF EXISTS "store_members_delete_owner" ON public.store_members;
CREATE POLICY "store_members_delete_owner"
    ON public.store_members FOR DELETE
    TO authenticated
    USING (
        public.get_user_store_role(store_id)::text = 'owner'
        AND user_id <> auth.uid()
    );

-- 5B. products:
-- - owner/admin: lihat semua produk, tambah & ubah
-- - kasir/cashier/produksi: lihat produk aktif (untuk kasir POS / resep produksi)
-- - produksi juga boleh INSERT produk baru (quick menu dari modul resep)
DROP POLICY IF EXISTS "products_select" ON public.products;
CREATE POLICY "products_select"
    ON public.products FOR SELECT
    TO authenticated
    USING (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin')
        OR (
            public.get_user_store_role(store_id)::text IN ('kasir', 'cashier', 'produksi')
            AND is_active = TRUE
        )
    );

DROP POLICY IF EXISTS "products_insert_manager" ON public.products;
CREATE POLICY "products_insert_manager"
    ON public.products FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi')
    );

DROP POLICY IF EXISTS "products_update_manager" ON public.products;
CREATE POLICY "products_update_manager"
    ON public.products FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

-- 5C. transactions & transaction_items:
-- - Khusus owner/admin/kasir/cashier (peran produksi tidak mengakses kasir/transaksi)
DROP POLICY IF EXISTS "transactions_select_member" ON public.transactions;
CREATE POLICY "transactions_select_member"
    ON public.transactions FOR SELECT
    TO authenticated
    USING (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier')
    );

DROP POLICY IF EXISTS "transactions_update_manager" ON public.transactions;
CREATE POLICY "transactions_update_manager"
    ON public.transactions FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "transaction_items_select_member" ON public.transaction_items;
CREATE POLICY "transaction_items_select_member"
    ON public.transaction_items FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.transactions t
            WHERE t.id = transaction_items.transaction_id
              AND public.get_user_store_role(t.store_id)::text IN ('owner', 'admin', 'kasir', 'cashier')
        )
    );

-- 5D. expenses (sensitif keuangan/laba rugi): KHUSUS owner/admin
DROP POLICY IF EXISTS "expenses_select_member" ON public.expenses;
CREATE POLICY "expenses_select_member"
    ON public.expenses FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "expenses_insert_manager" ON public.expenses;
CREATE POLICY "expenses_insert_manager"
    ON public.expenses FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "expenses_update_manager" ON public.expenses;
CREATE POLICY "expenses_update_manager"
    ON public.expenses FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "expenses_delete_manager" ON public.expenses;
CREATE POLICY "expenses_delete_manager"
    ON public.expenses FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

-- 5E. suppliers, purchases, purchase_items, purchase_payments: KHUSUS owner/admin
DROP POLICY IF EXISTS "suppliers_select_member" ON public.suppliers;
CREATE POLICY "suppliers_select_member"
    ON public.suppliers FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "purchases_select_member" ON public.purchases;
CREATE POLICY "purchases_select_member"
    ON public.purchases FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "purchase_items_select_member" ON public.purchase_items;
CREATE POLICY "purchase_items_select_member"
    ON public.purchase_items FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.purchases p
            WHERE p.id = purchase_items.purchase_id
              AND public.get_user_store_role(p.store_id)::text IN ('owner', 'admin')
        )
    );

DROP POLICY IF EXISTS "purchase_payments_select_member" ON public.purchase_payments;
CREATE POLICY "purchase_payments_select_member"
    ON public.purchase_payments FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

-- 5F. ingredients, ingredient_stock_logs, product_recipes: KHUSUS owner/admin/produksi
DROP POLICY IF EXISTS "ingredients_select_member" ON public.ingredients;
CREATE POLICY "ingredients_select_member"
    ON public.ingredients FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "ingredients_insert_manager" ON public.ingredients;
CREATE POLICY "ingredients_insert_manager"
    ON public.ingredients FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "ingredients_update_manager" ON public.ingredients;
CREATE POLICY "ingredients_update_manager"
    ON public.ingredients FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "ingredients_delete_manager" ON public.ingredients;
CREATE POLICY "ingredients_delete_manager"
    ON public.ingredients FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "ingredient_stock_logs_select_member" ON public.ingredient_stock_logs;
CREATE POLICY "ingredient_stock_logs_select_member"
    ON public.ingredient_stock_logs FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "ingredient_stock_logs_insert_manager" ON public.ingredient_stock_logs;
CREATE POLICY "ingredient_stock_logs_insert_manager"
    ON public.ingredient_stock_logs FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "product_recipes_select_member" ON public.product_recipes;
CREATE POLICY "product_recipes_select_member"
    ON public.product_recipes FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "product_recipes_insert_manager" ON public.product_recipes;
CREATE POLICY "product_recipes_insert_manager"
    ON public.product_recipes FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "product_recipes_update_manager" ON public.product_recipes;
CREATE POLICY "product_recipes_update_manager"
    ON public.product_recipes FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "product_recipes_delete_manager" ON public.product_recipes;
CREATE POLICY "product_recipes_delete_manager"
    ON public.product_recipes FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

-- 5G. stock_logs & stock_adjustments: owner/admin/produksi
DROP POLICY IF EXISTS "stock_logs_select_member" ON public.stock_logs;
CREATE POLICY "stock_logs_select_member"
    ON public.stock_logs FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "stock_logs_insert_manager" ON public.stock_logs;
CREATE POLICY "stock_logs_insert_manager"
    ON public.stock_logs FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi')
        AND change_type IN ('initial', 'restock', 'adjustment')
    );

DROP POLICY IF EXISTS "stock_adjustments_select_member" ON public.stock_adjustments;
CREATE POLICY "stock_adjustments_select_member"
    ON public.stock_adjustments FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "stock_adjustments_insert_manager" ON public.stock_adjustments;
CREATE POLICY "stock_adjustments_insert_manager"
    ON public.stock_adjustments FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

-- -----------------------------------------------------------------------------
-- 6. PERBARUI RPC YANG PERLU PENYESUAIAN PERAN
-- -----------------------------------------------------------------------------

-- 6A. get_finance_summary: perketat hanya untuk owner/admin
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
    v_role TEXT;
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

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner yang berhak mengakses laporan keuangan & laba rugi.'
            USING ERRCODE = '42501';
    END IF;

    IF p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date THEN
        RAISE EXCEPTION 'Rentang tanggal laporan tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    v_from_ts := (p_from_date::TEXT || ' 00:00:00+07')::TIMESTAMPTZ;
    v_to_ts := (p_to_date::TEXT || ' 23:59:59.999+07')::TIMESTAMPTZ;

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

    SELECT COALESCE(SUM(ti.line_cogs), 0)
    INTO v_total_cogs
    FROM public.transaction_items ti
    INNER JOIN public.transactions t ON t.id = ti.transaction_id
    WHERE t.store_id = p_store_id
      AND t.status = 'completed'
      AND t.created_at >= v_from_ts
      AND t.created_at <= v_to_ts;

    SELECT
        COALESCE(SUM(amount), 0),
        COUNT(*)::INTEGER
    INTO v_total_expenses, v_expense_count
    FROM public.expenses
    WHERE store_id = p_store_id
      AND expense_date >= p_from_date
      AND expense_date <= p_to_date;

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

-- 6B. record_stock_opname: izinkan owner, admin, dan produksi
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
    v_role TEXT;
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

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'produksi') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Produksi yang dapat melakukan stok opname.'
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

    UPDATE public.products
    SET stock = v_stock_after
    WHERE id = v_product.id
    RETURNING * INTO v_product;

    INSERT INTO public.stock_adjustments (
        store_id, product_id, adjustment_mode, reason,
        stock_before, quantity_change, stock_after, notes, created_by
    )
    VALUES (
        p_store_id, v_product.id, p_mode, v_reason,
        v_stock_before, v_quantity_change, v_stock_after, v_notes, v_user_id
    )
    RETURNING * INTO v_adjustment;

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
        store_id, product_id, transaction_id, change_type,
        quantity_change, stock_before, stock_after, notes, created_by
    )
    VALUES (
        p_store_id, v_product.id, NULL, v_log_type,
        v_quantity_change, v_stock_before, v_stock_after, v_log_note, v_user_id
    );

    RETURN jsonb_build_object(
        'product', to_jsonb(v_product),
        'adjustment', to_jsonb(v_adjustment)
    );
END;
$$;

-- 6C. save_product_recipe: izinkan owner, admin, dan produksi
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
    v_role TEXT;
    v_item RECORD;
    v_ing_exists BOOLEAN;
    v_calculated_hpp NUMERIC(14, 2) := 0;
    v_recipe_count INTEGER := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'produksi') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Produksi yang dapat mengatur resep.'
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
            store_id, product_id, ingredient_id, qty_per_unit, notes
        )
        VALUES (
            p_store_id, p_product_id, v_item.ingredient_id, v_item.qty_per_unit, v_item.notes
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

-- 6D. produce_product_from_recipe: izinkan owner, admin, dan produksi (mencatat created_by = auth.uid())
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
    v_role TEXT;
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

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'produksi') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Produksi yang dapat memproduksi stok dari resep.'
            USING ERRCODE = '42501';
    END IF;

    IF p_qty IS NULL OR p_qty <= 0 THEN
        RAISE EXCEPTION 'Jumlah produksi menu harus lebih dari 0.'
            USING ERRCODE = '22023';
    END IF;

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
            store_id, ingredient_id, change_qty, balance_after,
            unit_cost, reference_type, reference_id, notes, created_by
        )
        VALUES (
            p_store_id, v_ing.id, -v_needed_qty, v_ing_after,
            v_ing.unit_cost, 'recipe_usage', v_product.id,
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

    v_prod_after := v_product.stock + p_qty;

    UPDATE public.products
    SET
        stock = v_prod_after,
        cost_price = v_recipe_hpp
    WHERE id = v_product.id
    RETURNING * INTO v_product;

    INSERT INTO public.stock_logs (
        store_id, product_id, transaction_id, change_type,
        quantity_change, stock_before, stock_after, notes, created_by
    )
    VALUES (
        p_store_id, v_product.id, NULL, 'restock',
        p_qty, v_prod_after - p_qty, v_prod_after,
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

-- 6E. sync_recipe_hpp_for_store: izinkan owner, admin, dan produksi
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
    v_role TEXT;
    v_rec RECORD;
    v_updated_count INTEGER := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'produksi') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Produksi yang dapat menyinkronkan HPP.'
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

-- -----------------------------------------------------------------------------
-- 7. RPC MANAJEMEN AKUN TIM (KHUSUS OWNER AKTIF)
-- -----------------------------------------------------------------------------

-- 7A. list_store_team_members
CREATE OR REPLACE FUNCTION public.list_store_team_members(
    p_store_id UUID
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
    v_result JSONB;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengelola akun tim.'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', sm.id,
                'store_id', sm.store_id,
                'user_id', sm.user_id,
                'role', CASE
                    WHEN sm.role::text = 'admin' THEN 'owner'
                    WHEN sm.role::text = 'cashier' THEN 'kasir'
                    ELSE sm.role::text
                END,
                'is_active', sm.is_active,
                'display_name', COALESCE(
                    NULLIF(trim(sm.display_name), ''),
                    split_part(COALESCE(au.email, sm.email, ''), '@', 1)
                ),
                'email', COALESCE(au.email, sm.email, ''),
                'notes', sm.notes,
                'created_at', sm.created_at,
                'updated_at', sm.updated_at,
                'last_sign_in_at', au.last_sign_in_at
            )
            ORDER BY
                CASE sm.role::text
                    WHEN 'owner' THEN 1
                    WHEN 'admin' THEN 1
                    WHEN 'kasir' THEN 2
                    WHEN 'cashier' THEN 2
                    ELSE 3
                END,
                sm.is_active DESC,
                sm.created_at ASC
        ),
        '[]'::JSONB
    )
    INTO v_result
    FROM public.store_members sm
    LEFT JOIN auth.users au ON au.id = sm.user_id
    WHERE sm.store_id = p_store_id;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.list_store_team_members(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_store_team_members(UUID) TO authenticated;

-- 7B. add_store_team_member_by_email
CREATE OR REPLACE FUNCTION public.add_store_team_member_by_email(
    p_store_id UUID,
    p_email TEXT,
    p_role TEXT,
    p_display_name TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_caller_role TEXT;
    v_clean_email TEXT := lower(trim(COALESCE(p_email, '')));
    v_clean_role TEXT := lower(trim(COALESCE(p_role, '')));
    v_clean_name TEXT := NULLIF(trim(COALESCE(p_display_name, '')), '');
    v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
    v_target_user RECORD;
    v_existing public.store_members;
    v_member public.store_members;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.get_user_store_role(p_store_id)::text;
    IF v_caller_role IS NULL OR v_caller_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat menambahkan anggota tim.'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR position('@' IN v_clean_email) = 0 THEN
        RAISE EXCEPTION 'Alamat email tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_role NOT IN ('owner', 'kasir', 'produksi') THEN
        RAISE EXCEPTION 'Peran tidak valid. Pilih antara: owner, kasir, atau produksi.'
            USING ERRCODE = '22023';
    END IF;

    SELECT id, email, raw_user_meta_data, last_sign_in_at
    INTO v_target_user
    FROM auth.users
    WHERE lower(email) = v_clean_email
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'USER_NOT_FOUND: Email "%" belum terdaftar sebagai akun login. Minta anggota mendaftar di halaman Daftar (/register) terlebih dahulu, lalu tautkan di sini.', v_clean_email
            USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_existing
    FROM public.store_members
    WHERE store_id = p_store_id
      AND user_id = v_target_user.id;

    IF FOUND THEN
        RAISE EXCEPTION 'Akun "%" sudah tergabung di toko ini (status: %). Ubah peran atau aktifkan langsung dari daftar anggota.',
            v_target_user.email,
            CASE WHEN v_existing.is_active THEN 'Aktif' ELSE 'Nonaktif' END
            USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.store_members (
        store_id,
        user_id,
        role,
        is_active,
        display_name,
        email,
        notes
    )
    VALUES (
        p_store_id,
        v_target_user.id,
        v_clean_role::public.store_role,
        TRUE,
        COALESCE(
            v_clean_name,
            NULLIF(trim(COALESCE(v_target_user.raw_user_meta_data->>'full_name', '')), ''),
            split_part(v_target_user.email, '@', 1)
        ),
        v_target_user.email,
        v_clean_notes
    )
    RETURNING * INTO v_member;

    RETURN jsonb_build_object(
        'id', v_member.id,
        'store_id', v_member.store_id,
        'user_id', v_member.user_id,
        'role', v_member.role::text,
        'is_active', v_member.is_active,
        'display_name', v_member.display_name,
        'email', v_member.email,
        'notes', v_member.notes,
        'created_at', v_member.created_at,
        'updated_at', v_member.updated_at,
        'last_sign_in_at', v_target_user.last_sign_in_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.add_store_team_member_by_email(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_store_team_member_by_email(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 7C. update_store_team_member
CREATE OR REPLACE FUNCTION public.update_store_team_member(
    p_store_id UUID,
    p_member_id UUID,
    p_role TEXT DEFAULT NULL,
    p_is_active BOOLEAN DEFAULT NULL,
    p_display_name TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_caller_role TEXT;
    v_member public.store_members;
    v_next_role TEXT;
    v_next_active BOOLEAN;
    v_other_active_owners INTEGER := 0;
    v_last_sign_in TIMESTAMPTZ;
    v_auth_email TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.get_user_store_role(p_store_id)::text;
    IF v_caller_role IS NULL OR v_caller_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat memperbarui akun tim.'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_member
    FROM public.store_members
    WHERE id = p_member_id
      AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Anggota tim tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    v_next_role := COALESCE(NULLIF(lower(trim(COALESCE(p_role, ''))), ''), v_member.role::text);
    IF v_next_role = 'admin' THEN v_next_role := 'owner'; END IF;
    IF v_next_role = 'cashier' THEN v_next_role := 'kasir'; END IF;

    IF v_next_role NOT IN ('owner', 'kasir', 'produksi') THEN
        RAISE EXCEPTION 'Peran tidak valid. Pilih antara: owner, kasir, atau produksi.'
            USING ERRCODE = '22023';
    END IF;

    v_next_active := COALESCE(p_is_active, v_member.is_active);

    -- Cegah menonaktifkan / menurunkan owner aktif terakhir
    IF v_member.role::text = 'owner' AND v_member.is_active = TRUE
       AND (v_next_role <> 'owner' OR v_next_active = FALSE) THEN
        SELECT COUNT(*)::INTEGER INTO v_other_active_owners
        FROM public.store_members
        WHERE store_id = p_store_id
          AND id <> v_member.id
          AND role::text = 'owner'
          AND is_active = TRUE;

        IF v_other_active_owners = 0 THEN
            RAISE EXCEPTION 'Tidak dapat menonaktifkan atau mengubah peran Owner aktif terakhir pada toko ini.'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    UPDATE public.store_members
    SET
        role = v_next_role::public.store_role,
        is_active = v_next_active,
        display_name = CASE
            WHEN p_display_name IS NOT NULL THEN NULLIF(trim(p_display_name), '')
            ELSE display_name
        END,
        notes = CASE
            WHEN p_notes IS NOT NULL THEN NULLIF(trim(p_notes), '')
            ELSE notes
        END
    WHERE id = v_member.id
    RETURNING * INTO v_member;

    SELECT email, last_sign_in_at
    INTO v_auth_email, v_last_sign_in
    FROM auth.users
    WHERE id = v_member.user_id;

    RETURN jsonb_build_object(
        'id', v_member.id,
        'store_id', v_member.store_id,
        'user_id', v_member.user_id,
        'role', v_member.role::text,
        'is_active', v_member.is_active,
        'display_name', COALESCE(v_member.display_name, split_part(COALESCE(v_auth_email, v_member.email, ''), '@', 1)),
        'email', COALESCE(v_auth_email, v_member.email, ''),
        'notes', v_member.notes,
        'created_at', v_member.created_at,
        'updated_at', v_member.updated_at,
        'last_sign_in_at', v_last_sign_in
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_team_member(UUID, UUID, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_team_member(UUID, UUID, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
