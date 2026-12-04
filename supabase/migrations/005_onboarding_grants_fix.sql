-- =============================================================================
-- 005_onboarding_grants_fix.sql
-- Pengaman izin (GRANT) & policy untuk mencegah error 403 (42501)
-- saat onboarding buat toko dan query store_members oleh user authenticated.
-- Aman dijalankan berulang (idempotent).
-- =============================================================================

-- 1. Pastikan role authenticated memiliki akses schema & tabel (tetap dibatasi oleh RLS)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.stores,
    public.store_members,
    public.categories,
    public.products,
    public.transactions,
    public.transaction_items,
    public.stock_logs
TO authenticated;

-- 2. Pastikan role authenticated dapat mengeksekusi helper RLS & RPC onboarding/POS
GRANT EXECUTE ON FUNCTION public.get_user_store_role(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_store_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_store_with_owner(TEXT, TEXT, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_product_stock(UUID, UUID, public.stock_change_type, INTEGER, TEXT) TO authenticated;

-- 3. Pastikan policy SELECT pada store_members selalu mengizinkan user membaca keanggotaannya sendiri
DROP POLICY IF EXISTS "store_members_select" ON public.store_members;
CREATE POLICY "store_members_select"
    ON public.store_members FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR public.get_user_store_role(store_id) IN ('owner', 'admin')
    );

-- 4. Refresh schema cache PostgREST agar perubahan GRANT langsung aktif
NOTIFY pgrst, 'reload schema';
