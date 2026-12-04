-- =============================================================================
-- 017_online_orders_and_webhooks.sql
-- Integrasi Order Masuk Online (GoFood, GrabFood, ShopeeFood, Web Order, dll.)
-- - Kolom webhook_secret pada stores (khusus owner)
-- - Kolom order_channel, external_order_id, platform_commission pada transactions
-- - Tabel online_orders multi-tenant dengan idempotency (store_id, channel, external_order_id)
-- - Publikasi Supabase Realtime untuk notifikasi layar & suara realtime
-- - RPC: regenerate_store_webhook_secret, ingest_online_order_via_webhook,
--        create_online_order_internal, confirm_online_order_sale (stok ketat & atomik),
--        reject_online_order
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PERLUASAN TABEL stores & transactions (NON-BREAKING)
-- -----------------------------------------------------------------------------
ALTER TABLE public.stores
    ADD COLUMN IF NOT EXISTS webhook_secret TEXT;

ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS order_channel TEXT NOT NULL DEFAULT 'pos',
    ADD COLUMN IF NOT EXISTS external_order_id TEXT,
    ADD COLUMN IF NOT EXISTS platform_commission NUMERIC(14, 2) NOT NULL DEFAULT 0.00
        CHECK (platform_commission >= 0);

CREATE INDEX IF NOT EXISTS idx_transactions_store_channel
    ON public.transactions(store_id, order_channel, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. TABEL: online_orders (Antrean Order Masuk Channel Online)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.online_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('gofood', 'grabfood', 'shopeefood', 'online_web', 'other')),
    external_order_id TEXT NOT NULL CHECK (char_length(trim(external_order_id)) > 0),
    customer_name TEXT,
    customer_phone TEXT,
    driver_name TEXT,
    driver_phone TEXT,
    delivery_address TEXT,
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
    delivery_fee NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (delivery_fee >= 0),
    platform_commission NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (platform_commission >= 0),
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
    status TEXT NOT NULL DEFAULT 'incoming' CHECK (status IN ('incoming', 'accepted', 'completed', 'rejected')),
    rejection_reason TEXT,
    transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
    source_type TEXT NOT NULL DEFAULT 'webhook' CHECK (source_type IN ('webhook', 'manual', 'simulator')),
    raw_payload JSONB,
    processed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    processed_at TIMESTAMPTZ,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, channel, external_order_id)
);

CREATE INDEX IF NOT EXISTS idx_online_orders_store_status
    ON public.online_orders(store_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_online_orders_updated_at ON public.online_orders;
CREATE TRIGGER trg_online_orders_updated_at
    BEFORE UPDATE ON public.online_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 3. RLS, GRANTS & SUPABASE REALTIME PUBLICATION
-- Khusus peran owner & kasir aktif (produksi tidak mengakses order kasir)
-- -----------------------------------------------------------------------------
ALTER TABLE public.online_orders ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON TABLE public.online_orders TO authenticated;

DROP POLICY IF EXISTS "online_orders_select_pos" ON public.online_orders;
CREATE POLICY "online_orders_select_pos"
    ON public.online_orders FOR SELECT
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

DROP POLICY IF EXISTS "online_orders_insert_pos" ON public.online_orders;
CREATE POLICY "online_orders_insert_pos"
    ON public.online_orders FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

DROP POLICY IF EXISTS "online_orders_update_pos" ON public.online_orders;
CREATE POLICY "online_orders_update_pos"
    ON public.online_orders FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'kasir', 'cashier'));

-- Daftarkan online_orders ke publikasi Supabase Realtime (idempoten)
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.online_orders;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- 4. RPC: regenerate_store_webhook_secret (KHUSUS OWNER AKTIF)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.regenerate_store_webhook_secret(
    p_store_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_secret TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengelola kunci webhook toko.' USING ERRCODE = '42501';
    END IF;

    v_secret := 'whsec_' || encode(gen_random_bytes(20), 'hex');

    UPDATE public.stores
    SET webhook_secret = v_secret
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Toko tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    RETURN v_secret;
END;
$$;

REVOKE ALL ON FUNCTION public.regenerate_store_webhook_secret(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.regenerate_store_webhook_secret(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. HELPER INTERNAL: Normalisasi & Auto-Mapping Item Order Online
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._normalize_online_order_items(
    p_store_id UUID,
    p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_elem RECORD;
    v_prod public.products;
    v_resolved_id UUID;
    v_prod_name TEXT;
    v_unit_price NUMERIC(14, 2);
    v_qty INTEGER;
    v_result JSONB := '[]'::JSONB;
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Daftar item order online tidak boleh kosong.' USING ERRCODE = '22023';
    END IF;

    FOR v_elem IN
        SELECT
            NULLIF(trim(COALESCE(elem->>'product_id', '')), '') AS raw_product_id,
            NULLIF(trim(COALESCE(elem->>'external_sku', '')), '') AS external_sku,
            NULLIF(trim(COALESCE(elem->>'product_name', '')), '') AS product_name,
            NULLIF(trim(COALESCE(elem->>'variant_summary', '')), '') AS variant_summary,
            COALESCE((elem->>'quantity')::INTEGER, 0) AS quantity,
            (elem->>'unit_price')::NUMERIC AS unit_price
        FROM jsonb_array_elements(p_items) AS elem
    LOOP
        v_qty := v_elem.quantity;
        IF v_qty <= 0 THEN
            RAISE EXCEPTION 'Setiap item order harus memiliki quantity lebih dari 0.' USING ERRCODE = '22023';
        END IF;

        v_resolved_id := NULL;
        v_prod := NULL;

        -- 1) Cocokkan via product_id jika UUID valid
        IF v_elem.raw_product_id IS NOT NULL AND v_elem.raw_product_id ~* '^[0-9a-f-]{36}$' THEN
            SELECT * INTO v_prod
            FROM public.products
            WHERE id = v_elem.raw_product_id::UUID
              AND store_id = p_store_id
              AND is_active = TRUE
            LIMIT 1;
            IF FOUND THEN
                v_resolved_id := v_prod.id;
            END IF;
        END IF;

        -- 2) Jika belum cocok, coba auto-map via SKU
        IF v_resolved_id IS NULL AND v_elem.external_sku IS NOT NULL THEN
            SELECT * INTO v_prod
            FROM public.products
            WHERE store_id = p_store_id
              AND is_active = TRUE
              AND lower(COALESCE(sku, '')) = lower(v_elem.external_sku)
            LIMIT 1;
            IF FOUND THEN
                v_resolved_id := v_prod.id;
            END IF;
        END IF;

        -- 3) Jika belum cocok, coba auto-map via nama produk persis (case-insensitive)
        IF v_resolved_id IS NULL AND v_elem.product_name IS NOT NULL THEN
            SELECT * INTO v_prod
            FROM public.products
            WHERE store_id = p_store_id
              AND is_active = TRUE
              AND lower(trim(name)) = lower(v_elem.product_name)
            LIMIT 1;
            IF FOUND THEN
                v_resolved_id := v_prod.id;
            END IF;
        END IF;

        v_prod_name := COALESCE(v_elem.product_name, v_prod.name, 'Item Online');
        v_unit_price := ROUND(COALESCE(v_elem.unit_price, v_prod.selling_price, 0)::NUMERIC, 2);
        IF v_unit_price < 0 THEN
            RAISE EXCEPTION 'Harga satuan item "%" tidak boleh negatif.', v_prod_name USING ERRCODE = '22023';
        END IF;

        v_result := v_result || jsonb_build_object(
            'product_id', v_resolved_id,
            'external_sku', v_elem.external_sku,
            'product_name', v_prod_name,
            'variant_summary', v_elem.variant_summary,
            'quantity', v_qty,
            'unit_price', v_unit_price
        );
    END LOOP;

    RETURN v_result;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC: ingest_online_order_via_webhook
-- Dipanggil oleh POST /api/integrations/orders/webhook (aman untuk anon & authenticated,
-- memverifikasi webhook_secret milik store_id + idempotent per external_order_id)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ingest_online_order_via_webhook(
    p_store_id UUID,
    p_secret TEXT,
    p_channel TEXT,
    p_external_order_id TEXT,
    p_items JSONB,
    p_customer_name TEXT DEFAULT NULL,
    p_customer_phone TEXT DEFAULT NULL,
    p_driver_name TEXT DEFAULT NULL,
    p_driver_phone TEXT DEFAULT NULL,
    p_delivery_address TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_discount_amount NUMERIC DEFAULT 0,
    p_delivery_fee NUMERIC DEFAULT 0,
    p_platform_commission NUMERIC DEFAULT 0,
    p_raw_payload JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_store_secret TEXT;
    v_channel TEXT := lower(trim(COALESCE(p_channel, 'other')));
    v_ext_id TEXT := trim(COALESCE(p_external_order_id, ''));
    v_existing public.online_orders;
    v_normalized_items JSONB;
    v_subtotal NUMERIC(14, 2) := 0;
    v_discount NUMERIC(14, 2) := GREATEST(0, ROUND(COALESCE(p_discount_amount, 0)::NUMERIC, 2));
    v_delivery NUMERIC(14, 2) := GREATEST(0, ROUND(COALESCE(p_delivery_fee, 0)::NUMERIC, 2));
    v_commission NUMERIC(14, 2) := GREATEST(0, ROUND(COALESCE(p_platform_commission, 0)::NUMERIC, 2));
    v_total NUMERIC(14, 2) := 0;
    v_inserted public.online_orders;
BEGIN
    IF p_store_id IS NULL OR trim(COALESCE(p_secret, '')) = '' THEN
        RAISE EXCEPTION 'Unauthorized: store_id dan webhook secret wajib disertakan.' USING ERRCODE = '42501';
    END IF;

    SELECT webhook_secret INTO v_store_secret
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND OR v_store_secret IS NULL OR v_store_secret <> trim(p_secret) THEN
        RAISE EXCEPTION 'Unauthorized: webhook secret tidak valid untuk toko ini.' USING ERRCODE = '42501';
    END IF;

    IF v_channel NOT IN ('gofood', 'grabfood', 'shopeefood', 'online_web', 'other') THEN
        v_channel := 'other';
    END IF;

    IF char_length(v_ext_id) = 0 THEN
        RAISE EXCEPTION 'external_order_id wajib diisi.' USING ERRCODE = '22023';
    END IF;

    -- Idempotency check: jika order yang sama sudah masuk sebelumnya, kembalikan tanpa duplikasi
    SELECT * INTO v_existing
    FROM public.online_orders
    WHERE store_id = p_store_id
      AND channel = v_channel
      AND external_order_id = v_ext_id
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'duplicated', TRUE,
            'order', to_jsonb(v_existing)
        );
    END IF;

    v_normalized_items := public._normalize_online_order_items(p_store_id, p_items);

    SELECT COALESCE(SUM(((elem->>'quantity')::NUMERIC) * ((elem->>'unit_price')::NUMERIC)), 0)
    INTO v_subtotal
    FROM jsonb_array_elements(v_normalized_items) AS elem;

    v_subtotal := ROUND(v_subtotal, 2);
    v_discount := LEAST(v_discount, v_subtotal);
    v_total := GREATEST(0, ROUND((v_subtotal - v_discount + v_delivery)::NUMERIC, 2));

    INSERT INTO public.online_orders (
        store_id, channel, external_order_id,
        customer_name, customer_phone, driver_name, driver_phone, delivery_address, notes,
        items, subtotal, discount_amount, delivery_fee, platform_commission, total_amount,
        status, source_type, raw_payload
    )
    VALUES (
        p_store_id, v_channel, v_ext_id,
        NULLIF(trim(COALESCE(p_customer_name, '')), ''),
        NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
        NULLIF(trim(COALESCE(p_driver_name, '')), ''),
        NULLIF(trim(COALESCE(p_driver_phone, '')), ''),
        NULLIF(trim(COALESCE(p_delivery_address, '')), ''),
        NULLIF(trim(COALESCE(p_notes, '')), ''),
        v_normalized_items, v_subtotal, v_discount, v_delivery, v_commission, v_total,
        'incoming', 'webhook', p_raw_payload
    )
    RETURNING * INTO v_inserted;

    RETURN jsonb_build_object(
        'duplicated', FALSE,
        'order', to_jsonb(v_inserted)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_online_order_via_webhook(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ingest_online_order_via_webhook(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, JSONB) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC: create_online_order_internal (Simulator / Input Order Online Manual)
-- Khusus owner & kasir aktif
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_online_order_internal(
    p_store_id UUID,
    p_channel TEXT,
    p_external_order_id TEXT,
    p_items JSONB,
    p_source_type TEXT DEFAULT 'manual',
    p_customer_name TEXT DEFAULT NULL,
    p_customer_phone TEXT DEFAULT NULL,
    p_driver_name TEXT DEFAULT NULL,
    p_driver_phone TEXT DEFAULT NULL,
    p_delivery_address TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_discount_amount NUMERIC DEFAULT 0,
    p_delivery_fee NUMERIC DEFAULT 0,
    p_platform_commission NUMERIC DEFAULT 0
)
RETURNS public.online_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_channel TEXT := lower(trim(COALESCE(p_channel, 'gofood')));
    v_source TEXT := lower(trim(COALESCE(p_source_type, 'manual')));
    v_ext_id TEXT := trim(COALESCE(p_external_order_id, ''));
    v_normalized_items JSONB;
    v_subtotal NUMERIC(14, 2) := 0;
    v_discount NUMERIC(14, 2) := GREATEST(0, ROUND(COALESCE(p_discount_amount, 0)::NUMERIC, 2));
    v_delivery NUMERIC(14, 2) := GREATEST(0, ROUND(COALESCE(p_delivery_fee, 0)::NUMERIC, 2));
    v_commission NUMERIC(14, 2) := GREATEST(0, ROUND(COALESCE(p_platform_commission, 0)::NUMERIC, 2));
    v_total NUMERIC(14, 2) := 0;
    v_inserted public.online_orders;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir aktif yang dapat mencatat order online.' USING ERRCODE = '42501';
    END IF;

    IF v_channel NOT IN ('gofood', 'grabfood', 'shopeefood', 'online_web', 'other') THEN
        v_channel := 'other';
    END IF;

    IF v_source NOT IN ('manual', 'simulator') THEN
        v_source := 'manual';
    END IF;

    IF char_length(v_ext_id) = 0 THEN
        v_ext_id := upper(substr(v_channel, 1, 2)) || '-'
            || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD')
            || '-'
            || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4));
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.online_orders
        WHERE store_id = p_store_id AND channel = v_channel AND external_order_id = v_ext_id
    ) THEN
        RAISE EXCEPTION 'Nomor order "%" pada channel % sudah ada di antrean.', v_ext_id, upper(v_channel)
            USING ERRCODE = '23505';
    END IF;

    v_normalized_items := public._normalize_online_order_items(p_store_id, p_items);

    SELECT COALESCE(SUM(((elem->>'quantity')::NUMERIC) * ((elem->>'unit_price')::NUMERIC)), 0)
    INTO v_subtotal
    FROM jsonb_array_elements(v_normalized_items) AS elem;

    v_subtotal := ROUND(v_subtotal, 2);
    v_discount := LEAST(v_discount, v_subtotal);
    v_total := GREATEST(0, ROUND((v_subtotal - v_discount + v_delivery)::NUMERIC, 2));

    INSERT INTO public.online_orders (
        store_id, channel, external_order_id,
        customer_name, customer_phone, driver_name, driver_phone, delivery_address, notes,
        items, subtotal, discount_amount, delivery_fee, platform_commission, total_amount,
        status, source_type, created_by
    )
    VALUES (
        p_store_id, v_channel, v_ext_id,
        NULLIF(trim(COALESCE(p_customer_name, '')), ''),
        NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
        NULLIF(trim(COALESCE(p_driver_name, '')), ''),
        NULLIF(trim(COALESCE(p_driver_phone, '')), ''),
        NULLIF(trim(COALESCE(p_delivery_address, '')), ''),
        NULLIF(trim(COALESCE(p_notes, '')), ''),
        v_normalized_items, v_subtotal, v_discount, v_delivery, v_commission, v_total,
        'incoming', v_source, v_user_id
    )
    RETURNING * INTO v_inserted;

    RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.create_online_order_internal(UUID, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_online_order_internal(UUID, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPC ATOMIK: confirm_online_order_sale
-- - Validasi stok ketat (tolak bila products.stock < qty)
-- - Nominal transaksi mengikuti harga order online (selaras nota pelanggan)
-- - Mencatat transaksi ke transactions (payment_method = 'transfer', non-tunai)
-- - Potong stok + tulis stock_logs + tautkan shift kasir aktif + status = 'completed'
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_online_order_sale(
    p_store_id UUID,
    p_order_id UUID,
    p_mapped_items JSONB DEFAULT NULL,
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
    v_order public.online_orders;
    v_items JSONB;
    v_active_shift_id UUID;
    v_stock_req RECORD;
    v_elem RECORD;
    v_product public.products;
    v_subtotal NUMERIC(14, 2) := 0;
    v_discount NUMERIC(14, 2) := 0;
    v_delivery NUMERIC(14, 2) := 0;
    v_total_amount NUMERIC(14, 2) := 0;
    v_receipt_number TEXT;
    v_transaction_id UUID;
    v_created_at TIMESTAMPTZ;
    v_line_subtotal NUMERIC(14, 2);
    v_line_cogs NUMERIC(14, 2);
    v_stock_before INTEGER;
    v_stock_after INTEGER;
    v_items_payload JSONB := '[]'::JSONB;
    v_final_notes TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir aktif yang dapat memproses order online.' USING ERRCODE = '42501';
    END IF;

    -- Kunci baris order online untuk mencegah double confirm
    SELECT * INTO v_order
    FROM public.online_orders
    WHERE id = p_order_id AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order online tidak ditemukan di toko ini.' USING ERRCODE = 'P0002';
    END IF;

    IF v_order.status IN ('completed', 'rejected') THEN
        RAISE EXCEPTION 'Order "%" sudah berstatus % dan tidak dapat diproses ulang.',
            v_order.external_order_id, v_order.status
            USING ERRCODE = '22023';
    END IF;

    IF p_mapped_items IS NOT NULL THEN
        v_items := public._normalize_online_order_items(p_store_id, p_mapped_items);
    ELSE
        v_items := v_order.items;
    END IF;

    IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
        RAISE EXCEPTION 'Daftar item order online kosong.' USING ERRCODE = '22023';
    END IF;

    -- Pastikan semua item sudah terpetakan ke product_id valid
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_items) AS elem
        WHERE NULLIF(trim(COALESCE(elem->>'product_id', '')), '') IS NULL
    ) THEN
        RAISE EXCEPTION 'Masih ada item order yang belum dipetakan ke produk Warsita. Pilih pemetaan produk terlebih dahulu sebelum konfirmasi.'
            USING ERRCODE = '22023';
    END IF;

    -- Validasi & kunci seluruh produk terlibat secara berurutan (anti-deadlock) + cek stok KETAT
    FOR v_stock_req IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS total_qty
        FROM jsonb_array_elements(v_items) AS elem
        GROUP BY (elem->>'product_id')::UUID
        ORDER BY (elem->>'product_id')::UUID
    LOOP
        IF v_stock_req.total_qty IS NULL OR v_stock_req.total_qty <= 0 THEN
            RAISE EXCEPTION 'Kuantitas item harus lebih dari 0.' USING ERRCODE = '22023';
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
            RAISE EXCEPTION 'Stok "%" tidak mencukupi untuk order ini (tersedia: %, diminta: %). Tambah/produksi stok terlebih dahulu.',
                v_product.name, v_product.stock, v_stock_req.total_qty
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- Hitung subtotal & total mengikuti harga order online
    SELECT COALESCE(SUM(((elem->>'quantity')::NUMERIC) * ((elem->>'unit_price')::NUMERIC)), 0)
    INTO v_subtotal
    FROM jsonb_array_elements(v_items) AS elem;

    v_subtotal := ROUND(v_subtotal, 2);
    v_discount := LEAST(COALESCE(v_order.discount_amount, 0), v_subtotal);
    v_delivery := COALESCE(v_order.delivery_fee, 0);
    v_total_amount := GREATEST(0, ROUND((v_subtotal - v_discount + v_delivery)::NUMERIC, 2));

    -- Tautkan shift kasir aktif milik user saat ini (opsional)
    SELECT id INTO v_active_shift_id
    FROM public.cashier_shifts
    WHERE store_id = p_store_id
      AND cashier_id = v_user_id
      AND status = 'open'
    LIMIT 1;

    v_receipt_number := 'INV-'
        || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD')
        || '-'
        || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6));

    v_final_notes := CONCAT_WS(
        ' | ',
        '[' || upper(v_order.channel) || ' #' || v_order.external_order_id || ']',
        CASE WHEN v_order.driver_name IS NOT NULL THEN 'Driver: ' || v_order.driver_name ELSE NULL END,
        NULLIF(trim(COALESCE(p_notes, v_order.notes, '')), '')
    );

    -- Simpan transaksi resmi (payment_method = 'transfer' agar masuk non-tunai di Shift & Bank/QRIS di Buku Besar)
    INSERT INTO public.transactions (
        store_id, cashier_id, receipt_number,
        subtotal, discount_amount,
        service_charge_rate, service_charge_amount,
        tax_rate, tax_inclusive, tax_amount,
        total_amount, payment_method, amount_paid, change_amount,
        status, notes, customer_name, table_number, shift_id,
        order_channel, external_order_id, platform_commission
    )
    VALUES (
        p_store_id, v_user_id, v_receipt_number,
        v_subtotal, v_discount,
        0, 0,
        0, FALSE, 0,
        v_total_amount, 'transfer', v_total_amount, 0,
        'completed', v_final_notes, v_order.customer_name, upper(v_order.channel), v_active_shift_id,
        v_order.channel, v_order.external_order_id, COALESCE(v_order.platform_commission, 0)
    )
    RETURNING id, created_at INTO v_transaction_id, v_created_at;

    -- Simpan detail item transaksi
    FOR v_elem IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            COALESCE(NULLIF(trim(elem->>'product_name'), ''), 'Item') AS product_name,
            NULLIF(trim(COALESCE(elem->>'variant_summary', '')), '') AS variant_summary,
            (elem->>'quantity')::INTEGER AS quantity,
            ROUND((elem->>'unit_price')::NUMERIC, 2) AS unit_price
        FROM jsonb_array_elements(v_items) AS elem
    LOOP
        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_elem.product_id AND store_id = p_store_id;

        v_line_subtotal := ROUND((v_elem.unit_price * v_elem.quantity)::NUMERIC, 2);
        v_line_cogs := ROUND((v_product.cost_price * v_elem.quantity)::NUMERIC, 2);

        INSERT INTO public.transaction_items (
            transaction_id, product_id, product_name_snapshot, variant_summary,
            quantity, price_adjustment, unit_price, unit_cost, line_subtotal, line_cogs
        )
        VALUES (
            v_transaction_id, v_product.id, v_product.name, v_elem.variant_summary,
            v_elem.quantity, ROUND((v_elem.unit_price - v_product.selling_price)::NUMERIC, 2),
            v_elem.unit_price, v_product.cost_price, v_line_subtotal, v_line_cogs
        );

        v_items_payload := v_items_payload || jsonb_build_object(
            'product_id', v_product.id,
            'product_name', v_product.name,
            'variant_summary', v_elem.variant_summary,
            'quantity', v_elem.quantity,
            'unit_price', v_elem.unit_price,
            'unit_cost', v_product.cost_price,
            'line_subtotal', v_line_subtotal,
            'line_cogs', v_line_cogs
        );
    END LOOP;

    -- Potong stok & tulis stock_logs agregat per produk
    FOR v_stock_req IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS total_qty
        FROM jsonb_array_elements(v_items) AS elem
        GROUP BY (elem->>'product_id')::UUID
        ORDER BY (elem->>'product_id')::UUID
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
            'Order Online ' || upper(v_order.channel) || ' #' || v_order.external_order_id || ' (' || v_receipt_number || ')',
            v_user_id
        );
    END LOOP;

    -- Perbarui status online_orders -> completed
    UPDATE public.online_orders
    SET
        items = v_items,
        subtotal = v_subtotal,
        total_amount = v_total_amount,
        status = 'completed',
        transaction_id = v_transaction_id,
        processed_by = v_user_id,
        processed_at = NOW()
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    RETURN jsonb_build_object(
        'order', to_jsonb(v_order),
        'receipt', jsonb_build_object(
            'transaction_id', v_transaction_id,
            'store_id', p_store_id,
            'receipt_number', v_receipt_number,
            'order_channel', v_order.channel,
            'external_order_id', v_order.external_order_id,
            'customer_name', v_order.customer_name,
            'customer_phone', v_order.customer_phone,
            'driver_name', v_order.driver_name,
            'driver_phone', v_order.driver_phone,
            'delivery_address', v_order.delivery_address,
            'subtotal', v_subtotal,
            'discount_amount', v_discount,
            'delivery_fee', v_delivery,
            'platform_commission', COALESCE(v_order.platform_commission, 0),
            'total_amount', v_total_amount,
            'notes', v_order.notes,
            'created_at', v_created_at,
            'items', v_items_payload
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_online_order_sale(UUID, UUID, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_online_order_sale(UUID, UUID, JSONB, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. RPC: reject_online_order (Tolak order tanpa potong stok / tanpa transaksi)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_online_order(
    p_store_id UUID,
    p_order_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS public.online_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_order public.online_orders;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir aktif yang dapat menolak order online.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.online_orders
    SET
        status = 'rejected',
        rejection_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Ditolak oleh kasir'),
        processed_by = v_user_id,
        processed_at = NOW()
    WHERE id = p_order_id
      AND store_id = p_store_id
      AND status IN ('incoming', 'accepted')
    RETURNING * INTO v_order;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order online tidak ditemukan atau sudah selesai/ditolak sebelumnya.' USING ERRCODE = 'P0002';
    END IF;

    RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.reject_online_order(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_online_order(UUID, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
