-- =============================================================================
-- 020_business_profile_and_customization_requests.sql
-- Penambahan Profil / Preset Bidang Usaha per toko & riwayat Request Penyesuaian
-- Bidang Usaha pada PoshCash (aditif, aman untuk data & RPC yang sudah berjalan).
-- =============================================================================

-- 1. Tambah kolom business_type pada public.stores (bawaan 'fnb' agar toko lama tetap aman)
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS business_type TEXT NOT NULL DEFAULT 'fnb'
    CHECK (business_type IN ('fnb', 'retail', 'manufacturing', 'general'));

-- 2. Tabel riwayat Request Penyesuaian Bidang Usaha per toko
CREATE TABLE IF NOT EXISTS public.business_customization_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    current_business_type TEXT NOT NULL DEFAULT 'fnb',
    target_business_type TEXT NOT NULL CHECK (char_length(trim(target_business_type)) > 0),
    requested_needs JSONB NOT NULL DEFAULT '[]'::JSONB,
    notes TEXT,
    contact_phone TEXT,
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed', 'completed')),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_biz_custom_req_store_created
    ON public.business_customization_requests(store_id, created_at DESC);

ALTER TABLE public.business_customization_requests ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.business_customization_requests TO authenticated;

DROP POLICY IF EXISTS "biz_custom_req_member_select" ON public.business_customization_requests;
CREATE POLICY "biz_custom_req_member_select"
    ON public.business_customization_requests FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "biz_custom_req_member_insert" ON public.business_customization_requests;
CREATE POLICY "biz_custom_req_member_insert"
    ON public.business_customization_requests FOR INSERT
    TO authenticated
    WITH CHECK (public.is_store_member(store_id));

DROP POLICY IF EXISTS "biz_custom_req_owner_update" ON public.business_customization_requests;
CREATE POLICY "biz_custom_req_owner_update"
    ON public.business_customization_requests FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

NOTIFY pgrst, 'reload schema';
