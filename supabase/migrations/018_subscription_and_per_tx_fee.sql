-- =============================================================================
-- 018_subscription_and_per_tx_fee.sql
-- Sistem Paket Berlangganan, Masa Trial 14 Hari (Full Lock), & Biaya Per Transaksi
-- Skema paket komersial PoshCash:
--   - trial    : Masa uji coba gratis 14 hari
--   - monthly  : Paket langganan bulanan
--   - yearly   : Paket langganan tahunan
--   - per_tx   : Paket bayar per transaksi (Rp500 atau Rp1.000 / transaksi)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TAMBAH KOLOM LANGGANAN PADA public.stores & GRANDFATHER TOKO EKSISTING
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_is_first_run BOOLEAN := NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'stores'
          AND column_name = 'plan_type'
    );
BEGIN
    ALTER TABLE public.stores
        ADD COLUMN IF NOT EXISTS plan_type TEXT NOT NULL DEFAULT 'trial'
            CHECK (plan_type IN ('trial', 'monthly', 'yearly', 'per_tx')),
        ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'trial'
            CHECK (subscription_status IN ('trial', 'active', 'expired', 'suspended')),
        ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '14 days'),
        ADD COLUMN IF NOT EXISTS subscription_ends_at TIMESTAMPTZ NULL,
        ADD COLUMN IF NOT EXISTS per_tx_fee INTEGER NOT NULL DEFAULT 0
            CHECK (per_tx_fee >= 0),
        ADD COLUMN IF NOT EXISTS charge_fee_to_customer BOOLEAN NOT NULL DEFAULT FALSE;

    -- Pastikan seluruh akun toko/demo yang sudah ada sebelumnya langsung aktif penuh
    -- (plan_type = 'yearly', subscription_status = 'active', subscription_ends_at = NULL)
    -- agar tidak ikut terkunci saat migrasi pertama kali dijalankan.
    IF v_is_first_run THEN
        UPDATE public.stores
        SET
            plan_type = 'yearly',
            subscription_status = 'active',
            subscription_ends_at = NULL;
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. PROTEKSI ANTI-TAMPERING KOLOM LANGGANAN DARI ROLE authenticated
-- Owner hanya boleh mengubah profil toko & charge_fee_to_customer;
-- perubahan paket/masa aktif dilakukan oleh Admin melalui Supabase Dashboard/SQL.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_client_subscription_tampering()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF COALESCE(auth.role(), '') = 'authenticated' AND (
        NEW.plan_type IS DISTINCT FROM OLD.plan_type
        OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
        OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
        OR NEW.subscription_ends_at IS DISTINCT FROM OLD.subscription_ends_at
        OR NEW.per_tx_fee IS DISTINCT FROM OLD.per_tx_fee
    ) THEN
        RAISE EXCEPTION 'Forbidden: paket dan masa aktif langganan hanya dapat diubah oleh Admin PoshCash.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stores_protect_subscription ON public.stores;
CREATE TRIGGER trg_stores_protect_subscription
    BEFORE UPDATE ON public.stores
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_client_subscription_tampering();

-- -----------------------------------------------------------------------------
-- 3. KOLOM BIAYA LAYANAN APLIKASI PADA public.transactions
-- Menyimpan nominal Biaya Layanan Aplikasi (Rp500/Rp1.000) yang dibebankan
-- ke pembeli pada struk (0 bila ditanggung pemilik usaha / non-per_tx).
-- -----------------------------------------------------------------------------
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS app_fee_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00
        CHECK (app_fee_amount >= 0);

-- -----------------------------------------------------------------------------
-- 4. HELPER SQL: is_store_subscription_active
-- Valid HANYA JIKA:
--   (subscription_status = 'active' AND (subscription_ends_at IS NULL OR NOW() <= subscription_ends_at))
--   ATAU
--   (subscription_status = 'trial' AND NOW() <= trial_ends_at)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_store_subscription_active(p_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.stores s
        WHERE s.id = p_store_id
          AND (
              (
                  s.subscription_status = 'active'
                  AND (s.subscription_ends_at IS NULL OR NOW() <= s.subscription_ends_at)
              )
              OR (
                  s.subscription_status = 'trial'
                  AND NOW() <= s.trial_ends_at
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.is_store_subscription_active(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_subscription_active(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. PERBARUI RPC: update_store_settings
-- Mendukung opsi p_charge_fee_to_customer (khusus paket per_tx) + guard langganan aktif
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, NUMERIC);
CREATE OR REPLACE FUNCTION public.update_store_settings(
    p_store_id UUID,
    p_name TEXT,
    p_address TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_receipt_footer TEXT DEFAULT NULL,
    p_tagline TEXT DEFAULT NULL,
    p_tax_id TEXT DEFAULT NULL,
    p_default_tax_rate NUMERIC DEFAULT NULL,
    p_tax_inclusive BOOLEAN DEFAULT NULL,
    p_service_charge_rate NUMERIC DEFAULT NULL,
    p_charge_fee_to_customer BOOLEAN DEFAULT NULL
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
    v_updated public.stores;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role <> 'owner' THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat mengubah pengaturan toko.' USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_store_subscription_active(p_store_id) THEN
        RAISE EXCEPTION 'Akses toko terkunci: masa trial atau langganan telah berakhir.' USING ERRCODE = '42501';
    END IF;

    IF char_length(v_clean_name) = 0 THEN
        RAISE EXCEPTION 'Nama toko tidak boleh kosong.' USING ERRCODE = '22023';
    END IF;

    IF p_default_tax_rate IS NOT NULL AND (p_default_tax_rate < 0 OR p_default_tax_rate > 100) THEN
        RAISE EXCEPTION 'Tarif pajak harus antara 0%% sampai 100%%.' USING ERRCODE = '22023';
    END IF;

    IF p_service_charge_rate IS NOT NULL AND (p_service_charge_rate < 0 OR p_service_charge_rate > 100) THEN
        RAISE EXCEPTION 'Tarif service charge harus antara 0%% sampai 100%%.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.stores
    SET
        name = v_clean_name,
        address = NULLIF(trim(COALESCE(p_address, '')), ''),
        phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
        receipt_footer = COALESCE(NULLIF(trim(COALESCE(p_receipt_footer, '')), ''), 'Terima kasih atas kunjungan Anda!'),
        tagline = NULLIF(trim(COALESCE(p_tagline, '')), ''),
        tax_id = NULLIF(trim(COALESCE(p_tax_id, '')), ''),
        default_tax_rate = COALESCE(ROUND(p_default_tax_rate::NUMERIC, 2), default_tax_rate),
        tax_inclusive = COALESCE(p_tax_inclusive, tax_inclusive),
        service_charge_rate = COALESCE(ROUND(p_service_charge_rate::NUMERIC, 2), service_charge_rate),
        charge_fee_to_customer = COALESCE(p_charge_fee_to_customer, charge_fee_to_customer)
    WHERE id = p_store_id
    RETURNING * INTO v_updated;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Data toko tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, NUMERIC, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, NUMERIC, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. PERBARUI RPC ATOMIK: process_checkout
-- - Guard langganan/trial aktif (is_store_subscription_active)
-- - Otomatis tambahkan "Biaya Layanan Aplikasi" sebesar per_tx_fee bila
--   plan_type = 'per_tx' AND charge_fee_to_customer = TRUE
-- - Simpan app_fee_amount pada transactions & kembalikan di payload struk JSONB
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_checkout(
    p_store_id UUID,
    p_items JSONB,
    p_payment_method public.payment_method,
    p_amount_paid NUMERIC DEFAULT NULL,
    p_discount_amount NUMERIC DEFAULT 0,
    p_notes TEXT DEFAULT NULL,
    p_customer_name TEXT DEFAULT NULL,
    p_table_number TEXT DEFAULT NULL,
    p_open_bill_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role TEXT;
    v_store public.stores;
    v_open_bill public.open_bills;
    v_active_shift_id UUID;
    v_elem RECORD;
    v_stock_req RECORD;
    v_line RECORD;
    v_product public.products;
    v_opt_delta NUMERIC(14, 2);
    v_opt_summary TEXT;
    v_unit_price NUMERIC(14, 2);
    v_line_subtotal NUMERIC(14, 2);
    v_line_cogs NUMERIC(14, 2);
    v_subtotal NUMERIC(14, 2) := 0;
    v_discount NUMERIC(14, 2) := ROUND(COALESCE(p_discount_amount, 0)::NUMERIC, 2);
    v_after_discount NUMERIC(14, 2);
    v_service_rate NUMERIC(5, 2) := 0;
    v_service_amount NUMERIC(14, 2) := 0;
    v_base_before_tax NUMERIC(14, 2);
    v_tax_rate NUMERIC(5, 2) := 0;
    v_tax_inclusive BOOLEAN := FALSE;
    v_tax_amount NUMERIC(14, 2) := 0;
    v_app_fee_amount NUMERIC(14, 2) := 0;
    v_total_amount NUMERIC(14, 2) := 0;
    v_amount_paid NUMERIC(14, 2);
    v_change_amount NUMERIC(14, 2);
    v_receipt_number TEXT;
    v_transaction_id UUID;
    v_created_at TIMESTAMPTZ;
    v_items_payload JSONB := '[]'::JSONB;
    v_item_count INTEGER;
    v_stock_before INTEGER;
    v_stock_after INTEGER;
    v_clean_customer TEXT := NULLIF(trim(COALESCE(p_customer_name, '')), '');
    v_clean_table TEXT := NULLIF(trim(COALESCE(p_table_number, '')), '');
    v_clean_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
BEGIN
    -- 1. Validasi otentikasi, hak akses, & status langganan aktif
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'kasir', 'cashier') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Kasir aktif yang dapat memproses transaksi kasir.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_store_subscription_active(p_store_id) THEN
        RAISE EXCEPTION 'Akses toko terkunci: masa trial atau langganan telah berakhir. Silakan hubungi admin PoshCash untuk perpanjangan.'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Validasi input dasar
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Daftar item keranjang tidak valid.' USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_array_length(p_items) INTO v_item_count;
    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Keranjang belanja tidak boleh kosong.' USING ERRCODE = '22023';
    END IF;

    IF v_discount < 0 THEN
        RAISE EXCEPTION 'Diskon tidak boleh bernilai negatif.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Toko tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    -- 3. Jika berasal dari open_bill, kunci baris open_bill untuk mencegah double checkout
    IF p_open_bill_id IS NOT NULL THEN
        SELECT * INTO v_open_bill
        FROM public.open_bills
        WHERE id = p_open_bill_id AND store_id = p_store_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pesanan terbuka (Open Bill) tidak ditemukan.' USING ERRCODE = 'P0002';
        END IF;

        IF v_open_bill.status <> 'open' THEN
            RAISE EXCEPTION 'Pesanan % sudah dibayar atau dibatalkan sebelumnya.', v_open_bill.bill_number
                USING ERRCODE = '22023';
        END IF;

        v_clean_customer := COALESCE(v_clean_customer, v_open_bill.customer_name);
        v_clean_table := COALESCE(v_clean_table, v_open_bill.table_number);
    END IF;

    -- 4. Cari shift kasir aktif milik user saat ini (opsional, otomatis tertaut bila ada)
    SELECT id INTO v_active_shift_id
    FROM public.cashier_shifts
    WHERE store_id = p_store_id
      AND cashier_id = v_user_id
      AND status = 'open'
    LIMIT 1;

    -- 5. Kunci seluruh produk terlibat secara berurutan (anti-deadlock) & validasi total stok
    CREATE TEMP TABLE tmp_checkout_lines (
        line_no SERIAL PRIMARY KEY,
        product_id UUID NOT NULL,
        product_name TEXT NOT NULL,
        variant_summary TEXT,
        quantity INTEGER NOT NULL,
        price_adjustment NUMERIC(14, 2) NOT NULL,
        unit_price NUMERIC(14, 2) NOT NULL,
        unit_cost NUMERIC(14, 2) NOT NULL,
        line_subtotal NUMERIC(14, 2) NOT NULL,
        line_cogs NUMERIC(14, 2) NOT NULL
    ) ON COMMIT DROP;

    FOR v_stock_req IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS total_qty
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY (elem->>'product_id')::UUID
        ORDER BY (elem->>'product_id')::UUID
    LOOP
        IF v_stock_req.product_id IS NULL OR v_stock_req.total_qty IS NULL OR v_stock_req.total_qty <= 0 THEN
            RAISE EXCEPTION 'Setiap item harus memiliki product_id valid dan quantity > 0.' USING ERRCODE = '22023';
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
            RAISE EXCEPTION 'Stok "%" tidak mencukupi (tersedia: %, diminta: %).',
                v_product.name, v_product.stock, v_stock_req.total_qty
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- 6. Hitung tiap baris termasuk varian/modifier (verifikasi harga di server)
    FOR v_elem IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            (elem->>'quantity')::INTEGER AS quantity,
            COALESCE(elem->'option_ids', '[]'::JSONB) AS option_ids
        FROM jsonb_array_elements(p_items) AS elem
    LOOP
        IF v_elem.quantity IS NULL OR v_elem.quantity <= 0 THEN
            RAISE EXCEPTION 'Kuantitas setiap item harus lebih dari 0.' USING ERRCODE = '22023';
        END IF;

        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_elem.product_id AND store_id = p_store_id;

        v_opt_delta := 0;
        v_opt_summary := NULL;

        IF jsonb_typeof(v_elem.option_ids) = 'array' AND jsonb_array_length(v_elem.option_ids) > 0 THEN
            SELECT
                COALESCE(SUM(po.price_delta), 0),
                string_agg(po.name, ', ' ORDER BY po.sort_order ASC, po.group_name ASC, po.name ASC)
            INTO v_opt_delta, v_opt_summary
            FROM public.product_options po
            WHERE po.store_id = p_store_id
              AND po.product_id = v_product.id
              AND po.is_active = TRUE
              AND po.id IN (
                  SELECT (val)::UUID
                  FROM jsonb_array_elements_text(v_elem.option_ids) AS val
                  WHERE val ~* '^[0-9a-f-]{36}$'
              );
        END IF;

        v_unit_price := GREATEST(0, ROUND((v_product.selling_price + COALESCE(v_opt_delta, 0))::NUMERIC, 2));
        v_line_subtotal := ROUND((v_unit_price * v_elem.quantity)::NUMERIC, 2);
        v_line_cogs := ROUND((v_product.cost_price * v_elem.quantity)::NUMERIC, 2);
        v_subtotal := v_subtotal + v_line_subtotal;

        INSERT INTO tmp_checkout_lines (
            product_id, product_name, variant_summary, quantity,
            price_adjustment, unit_price, unit_cost, line_subtotal, line_cogs
        )
        VALUES (
            v_product.id, v_product.name, v_opt_summary, v_elem.quantity,
            COALESCE(v_opt_delta, 0), v_unit_price, v_product.cost_price, v_line_subtotal, v_line_cogs
        );
    END LOOP;

    -- 7. Hitung diskon, service charge, pajak, biaya layanan aplikasi (per_tx), & total
    IF v_discount > v_subtotal THEN
        RAISE EXCEPTION 'Diskon (Rp%) tidak boleh melebihi subtotal (Rp%).', v_discount, v_subtotal
            USING ERRCODE = '22023';
    END IF;

    v_after_discount := v_subtotal - v_discount;
    v_service_rate := COALESCE(v_store.service_charge_rate, 0);
    v_service_amount := ROUND((v_after_discount * (v_service_rate / 100.0))::NUMERIC, 2);
    v_base_before_tax := v_after_discount + v_service_amount;

    v_tax_rate := COALESCE(v_store.default_tax_rate, 0);
    v_tax_inclusive := COALESCE(v_store.tax_inclusive, FALSE);

    -- Tambahkan Biaya Layanan Aplikasi ke struk pembeli bila plan_type = 'per_tx' & charge_fee_to_customer = TRUE
    IF COALESCE(v_store.plan_type, 'trial') = 'per_tx'
       AND COALESCE(v_store.charge_fee_to_customer, FALSE) = TRUE
       AND COALESCE(v_store.per_tx_fee, 0) > 0 THEN
        v_app_fee_amount := ROUND(v_store.per_tx_fee::NUMERIC, 2);
    ELSE
        v_app_fee_amount := 0;
    END IF;

    IF v_tax_inclusive THEN
        IF v_tax_rate > 0 THEN
            v_tax_amount := ROUND((v_base_before_tax - (v_base_before_tax / (1.0 + (v_tax_rate / 100.0))))::NUMERIC, 2);
        ELSE
            v_tax_amount := 0;
        END IF;
        v_total_amount := v_base_before_tax + v_app_fee_amount;
    ELSE
        v_tax_amount := ROUND((v_base_before_tax * (v_tax_rate / 100.0))::NUMERIC, 2);
        v_total_amount := v_base_before_tax + v_tax_amount + v_app_fee_amount;
    END IF;

    IF p_payment_method = 'cash' THEN
        IF p_amount_paid IS NULL THEN
            RAISE EXCEPTION 'Nominal uang diterima (amount_paid) wajib diisi untuk pembayaran tunai.' USING ERRCODE = '22023';
        END IF;

        v_amount_paid := ROUND(p_amount_paid::NUMERIC, 2);
        IF v_amount_paid < v_total_amount THEN
            RAISE EXCEPTION 'Uang diterima (Rp%) kurang dari total tagihan (Rp%).', v_amount_paid, v_total_amount
                USING ERRCODE = '22023';
        END IF;

        v_change_amount := v_amount_paid - v_total_amount;
    ELSE
        v_amount_paid := v_total_amount;
        v_change_amount := 0;
    END IF;

    -- 8. Generate nomor struk unik
    v_receipt_number := 'INV-'
        || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD')
        || '-'
        || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6));

    -- 9. Simpan header transaksi
    INSERT INTO public.transactions (
        store_id, cashier_id, receipt_number,
        subtotal, discount_amount,
        service_charge_rate, service_charge_amount,
        tax_rate, tax_inclusive, tax_amount,
        app_fee_amount,
        total_amount, payment_method, amount_paid, change_amount,
        status, notes, customer_name, table_number, shift_id, open_bill_id
    )
    VALUES (
        p_store_id, v_user_id, v_receipt_number,
        v_subtotal, v_discount,
        v_service_rate, v_service_amount,
        v_tax_rate, v_tax_inclusive, v_tax_amount,
        v_app_fee_amount,
        v_total_amount, p_payment_method, v_amount_paid, v_change_amount,
        'completed', v_clean_notes, v_clean_customer, v_clean_table, v_active_shift_id, p_open_bill_id
    )
    RETURNING id, created_at INTO v_transaction_id, v_created_at;

    -- 10. Simpan detail item transaksi
    FOR v_line IN SELECT * FROM tmp_checkout_lines ORDER BY line_no ASC LOOP
        INSERT INTO public.transaction_items (
            transaction_id, product_id, product_name_snapshot, variant_summary,
            quantity, price_adjustment, unit_price, unit_cost, line_subtotal, line_cogs
        )
        VALUES (
            v_transaction_id, v_line.product_id, v_line.product_name, v_line.variant_summary,
            v_line.quantity, v_line.price_adjustment, v_line.unit_price, v_line.unit_cost,
            v_line.line_subtotal, v_line.line_cogs
        );

        v_items_payload := v_items_payload || jsonb_build_object(
            'product_id', v_line.product_id,
            'product_name', v_line.product_name,
            'variant_summary', v_line.variant_summary,
            'quantity', v_line.quantity,
            'price_adjustment', v_line.price_adjustment,
            'unit_price', v_line.unit_price,
            'unit_cost', v_line.unit_cost,
            'line_subtotal', v_line.line_subtotal,
            'line_cogs', v_line.line_cogs
        );
    END LOOP;

    -- 11. Kurangi stok & catat stock_logs secara agregat per product_id
    FOR v_stock_req IN
        SELECT product_id, SUM(quantity)::INTEGER AS total_qty
        FROM tmp_checkout_lines
        GROUP BY product_id
        ORDER BY product_id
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
            'Penjualan ' || v_receipt_number, v_user_id
        );
    END LOOP;

    -- 12. Tandai open_bill sebagai 'paid' bila checkout berasal dari open_bill
    IF p_open_bill_id IS NOT NULL THEN
        UPDATE public.open_bills
        SET
            status = 'paid',
            transaction_id = v_transaction_id
        WHERE id = p_open_bill_id;
    END IF;

    RETURN jsonb_build_object(
        'transaction_id', v_transaction_id,
        'store_id', p_store_id,
        'receipt_number', v_receipt_number,
        'status', 'completed',
        'subtotal', v_subtotal,
        'discount_amount', v_discount,
        'service_charge_rate', v_service_rate,
        'service_charge_amount', v_service_amount,
        'tax_rate', v_tax_rate,
        'tax_inclusive', v_tax_inclusive,
        'tax_amount', v_tax_amount,
        'app_fee_amount', v_app_fee_amount,
        'total_amount', v_total_amount,
        'payment_method', p_payment_method,
        'amount_paid', v_amount_paid,
        'change_amount', v_change_amount,
        'customer_name', v_clean_customer,
        'table_number', v_clean_table,
        'shift_id', v_active_shift_id,
        'open_bill_id', p_open_bill_id,
        'notes', v_clean_notes,
        'created_at', v_created_at,
        'items', v_items_payload
    );
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC BARU: get_store_billing_summary
-- Menghitung total transaksi sukses dalam periode berjalan x per_tx_fee
-- untuk memudahkan rekap tagihan bulanan paket Per Transaksi (per_tx).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_billing_summary(
    p_store_id UUID,
    p_from_date DATE DEFAULT NULL,
    p_to_date DATE DEFAULT NULL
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
    v_store public.stores;
    v_today_wib DATE := (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;
    v_from_date DATE;
    v_to_date DATE;
    v_start_ts TIMESTAMPTZ;
    v_end_ts TIMESTAMPTZ;
    v_tx_count INTEGER := 0;
    v_customer_fee_total NUMERIC(14, 2) := 0;
    v_estimated_bill NUMERIC(14, 2) := 0;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.' USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id)::text;
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner aktif yang dapat melihat rekap tagihan paket.'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Toko tidak ditemukan.' USING ERRCODE = 'P0002';
    END IF;

    v_from_date := COALESCE(p_from_date, date_trunc('month', v_today_wib)::DATE);
    v_to_date := COALESCE(p_to_date, v_today_wib);

    IF v_from_date > v_to_date THEN
        RAISE EXCEPTION 'Tanggal mulai tidak boleh melebihi tanggal akhir.' USING ERRCODE = '22023';
    END IF;

    v_start_ts := (v_from_date::TIMESTAMP AT TIME ZONE 'Asia/Jakarta');
    v_end_ts := ((v_to_date + 1)::TIMESTAMP AT TIME ZONE 'Asia/Jakarta');

    SELECT
        COUNT(*)::INTEGER,
        COALESCE(SUM(app_fee_amount), 0)
    INTO v_tx_count, v_customer_fee_total
    FROM public.transactions
    WHERE store_id = p_store_id
      AND status = 'completed'
      AND created_at >= v_start_ts
      AND created_at < v_end_ts;

    IF v_store.plan_type = 'per_tx' AND COALESCE(v_store.per_tx_fee, 0) > 0 THEN
        v_estimated_bill := ROUND((v_tx_count * v_store.per_tx_fee)::NUMERIC, 2);
    ELSE
        v_estimated_bill := 0;
    END IF;

    RETURN jsonb_build_object(
        'store_id', v_store.id,
        'plan_type', v_store.plan_type,
        'subscription_status', v_store.subscription_status,
        'trial_ends_at', v_store.trial_ends_at,
        'subscription_ends_at', v_store.subscription_ends_at,
        'per_tx_fee', COALESCE(v_store.per_tx_fee, 0),
        'charge_fee_to_customer', COALESCE(v_store.charge_fee_to_customer, FALSE),
        'period_from', to_char(v_from_date, 'YYYY-MM-DD'),
        'period_to', to_char(v_to_date, 'YYYY-MM-DD'),
        'completed_tx_count', v_tx_count,
        'estimated_bill_amount', v_estimated_bill,
        'customer_charged_fee_total', v_customer_fee_total,
        'merchant_absorbed_fee_total', GREATEST(0, v_estimated_bill - v_customer_fee_total)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_billing_summary(UUID, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_store_billing_summary(UUID, DATE, DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
