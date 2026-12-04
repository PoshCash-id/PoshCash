-- =============================================================================
-- 013_store_settings_and_print_standards.sql
-- Pengaturan Identitas Merchant (stores) & RPC Update Khusus Owner Aktif
-- - Tambah kolom opsional tagline & tax_id (NPWP/NIB) tanpa breaking change
-- - Pastikan RLS stores: SELECT semua member aktif; UPDATE/DELETE khusus owner aktif
-- - RPC update_store_settings dengan validasi ketat nama toko tidak boleh kosong
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TAMBAH KOLOM IDENTITAS MERCHANT OPSIONAL PADA public.stores
-- -----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS tagline TEXT,
    ADD COLUMN IF NOT EXISTS tax_id TEXT;

-- -----------------------------------------------------------------------------
-- 2. PERKETAT KEBIJAKAN RLS PADA public.stores
-- is_store_member() dan get_user_store_role() sudah memvalidasi is_active = TRUE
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
    USING (public.get_user_store_role(id)::text = 'owner')
    WITH CHECK (public.get_user_store_role(id)::text = 'owner');

DROP POLICY IF EXISTS "stores_delete_owner" ON public.stores;
CREATE POLICY "stores_delete_owner"
    ON public.stores FOR DELETE
    TO authenticated
    USING (public.get_user_store_role(id)::text = 'owner');

-- -----------------------------------------------------------------------------
-- 3. RPC AMAN: update_store_settings (KHUSUS OWNER AKTIF)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_store_settings(
    p_store_id UUID,
    p_name TEXT,
    p_address TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_receipt_footer TEXT DEFAULT NULL,
    p_tagline TEXT DEFAULT NULL,
    p_tax_id TEXT DEFAULT NULL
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
    v_clean_address TEXT := NULLIF(trim(COALESCE(p_address, '')), '');
    v_clean_phone TEXT := NULLIF(trim(COALESCE(p_phone, '')), '');
    v_clean_footer TEXT := NULLIF(trim(COALESCE(p_receipt_footer, '')), '');
    v_clean_tagline TEXT := NULLIF(trim(COALESCE(p_tagline, '')), '');
    v_clean_tax_id TEXT := NULLIF(trim(COALESCE(p_tax_id, '')), '');
    v_updated public.stores;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengubah pengaturan toko.'
            USING ERRCODE = '42501';
    END IF;

    IF char_length(v_clean_name) = 0 THEN
        RAISE EXCEPTION 'Nama toko tidak boleh kosong.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(v_clean_name) > 120 THEN
        RAISE EXCEPTION 'Nama toko maksimal 120 karakter.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.stores
    SET
        name = v_clean_name,
        address = v_clean_address,
        phone = v_clean_phone,
        receipt_footer = COALESCE(v_clean_footer, 'Terima kasih atas kunjungan Anda!'),
        tagline = v_clean_tagline,
        tax_id = v_clean_tax_id
    WHERE id = p_store_id
    RETURNING * INTO v_updated;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Data toko tidak ditemukan.'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
