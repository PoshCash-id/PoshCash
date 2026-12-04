-- =============================================================================
-- 002_rls_policies.sql
-- Kebijakan Row Level Security (RLS) Multi-Tenant & Role-Based Access Control
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. HELPER FUNCTIONS (SECURITY DEFINER untuk mencegah infinite recursion RLS)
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
    );
$$;

GRANT EXECUTE ON FUNCTION public.get_user_store_role(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_store_member(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. AKTIFKAN RLS DI SELURUH TABEL INTI
-- -----------------------------------------------------------------------------
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_logs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 3. POLICIES: stores
-- - Member toko dapat melihat profil tokonya
-- - Hanya owner yang dapat mengubah / menghapus toko
-- - Pembuatan toko baru dilakukan via RPC create_store_with_owner
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "stores_select_member" ON public.stores;
CREATE POLICY "stores_select_member"
    ON public.stores FOR SELECT
    TO authenticated
    USING (public.is_store_member(id));

DROP POLICY IF EXISTS "stores_update_owner" ON public.stores;
CREATE POLICY "stores_update_owner"
    ON public.stores FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(id) = 'owner')
    WITH CHECK (public.get_user_store_role(id) = 'owner');

DROP POLICY IF EXISTS "stores_delete_owner" ON public.stores;
CREATE POLICY "stores_delete_owner"
    ON public.stores FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(id) = 'owner');

-- -----------------------------------------------------------------------------
-- 4. POLICIES: store_members
-- - Owner & Admin dapat melihat daftar member di tokonya; Cashier melihat dirinya
-- - Hanya Owner yang dapat menambah, mengubah role, atau mengeluarkan member
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "store_members_select" ON public.store_members;
CREATE POLICY "store_members_select"
    ON public.store_members FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR public.get_user_store_role(store_id) IN ('owner', 'admin')
    );

DROP POLICY IF EXISTS "store_members_insert_owner" ON public.store_members;
CREATE POLICY "store_members_insert_owner"
    ON public.store_members FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) = 'owner');

DROP POLICY IF EXISTS "store_members_update_owner" ON public.store_members;
CREATE POLICY "store_members_update_owner"
    ON public.store_members FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) = 'owner')
    WITH CHECK (public.get_user_store_role(store_id) = 'owner');

DROP POLICY IF EXISTS "store_members_delete_owner" ON public.store_members;
CREATE POLICY "store_members_delete_owner"
    ON public.store_members FOR DELETE
    TO authenticated
    USING (
        public.get_user_store_role(store_id) = 'owner'
        AND user_id <> auth.uid()
    );

-- -----------------------------------------------------------------------------
-- 5. POLICIES: products
-- - Owner & Admin: lihat semua produk (aktif/nonaktif), tambah, ubah (soft delete)
-- - Cashier: hanya melihat produk aktif di tokonya
-- - Hard DELETE dibatasi (gunakan soft delete is_active = false)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "products_select" ON public.products;
CREATE POLICY "products_select"
    ON public.products FOR SELECT
    TO authenticated
    USING (
        (public.get_user_store_role(store_id) IN ('owner', 'admin'))
        OR (public.get_user_store_role(store_id) = 'cashier' AND is_active = TRUE)
    );

DROP POLICY IF EXISTS "products_insert_manager" ON public.products;
CREATE POLICY "products_insert_manager"
    ON public.products FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "products_update_manager" ON public.products;
CREATE POLICY "products_update_manager"
    ON public.products FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 6. POLICIES: transactions
-- - Seluruh member toko dapat melihat riwayat transaksi tokonya
-- - INSERT transaksi wajib lewat RPC process_checkout (SECURITY DEFINER)
-- - UPDATE hanya untuk owner/admin (misalnya menandai status = 'voided')
-- - Tidak ada kebijakan DELETE demi integritas audit keuangan
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "transactions_select_member" ON public.transactions;
CREATE POLICY "transactions_select_member"
    ON public.transactions FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "transactions_update_manager" ON public.transactions;
CREATE POLICY "transactions_update_manager"
    ON public.transactions FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 7. POLICIES: transaction_items
-- - Member toko dapat melihat detail item dari transaksi milik tokonya
-- - INSERT dilakukan secara atomik melalui RPC process_checkout
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "transaction_items_select_member" ON public.transaction_items;
CREATE POLICY "transaction_items_select_member"
    ON public.transaction_items FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.transactions t
            WHERE t.id = transaction_items.transaction_id
              AND public.is_store_member(t.store_id)
        )
    );

-- -----------------------------------------------------------------------------
-- 8. POLICIES: stock_logs
-- - Member toko dapat melihat log stok tokonya
-- - Owner & Admin dapat mencatat log restock / adjustment / initial manual
-- - Log 'sale' dicatat otomatis melalui RPC process_checkout
-- - Tidak ada kebijakan UPDATE / DELETE (immutable audit trail)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "stock_logs_select_member" ON public.stock_logs;
CREATE POLICY "stock_logs_select_member"
    ON public.stock_logs FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "stock_logs_insert_manager" ON public.stock_logs;
CREATE POLICY "stock_logs_insert_manager"
    ON public.stock_logs FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_user_store_role(store_id) IN ('owner', 'admin')
        AND change_type IN ('initial', 'restock', 'adjustment')
    );
