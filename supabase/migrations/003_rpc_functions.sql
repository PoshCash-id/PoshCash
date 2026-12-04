-- =============================================================================
-- 003_rpc_functions.sql
-- Fungsi PostgreSQL / RPC Atomik & Aman:
-- 1. create_store_with_owner: onboarding toko baru tanpa terblokir RLS
-- 2. process_checkout: transaksi kasir atomik dengan validasi penuh di server
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. RPC: create_store_with_owner
-- Membuat toko baru dan langsung mendaftarkan pemanggil (auth.uid()) sebagai owner
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_store_with_owner(
    p_name TEXT,
    p_address TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_default_tax_rate NUMERIC DEFAULT 0,
    p_receipt_footer TEXT DEFAULT 'Terima kasih atas kunjungan Anda!'
)
RETURNS public.stores
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_store public.stores;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login terlebih dahulu.'
            USING ERRCODE = '42501';
    END IF;

    IF p_name IS NULL OR char_length(trim(p_name)) = 0 THEN
        RAISE EXCEPTION 'Nama toko wajib diisi.'
            USING ERRCODE = '22023';
    END IF;

    IF p_default_tax_rate < 0 OR p_default_tax_rate > 100 THEN
        RAISE EXCEPTION 'Tarif pajak default harus antara 0 sampai 100 persen.'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.stores (name, address, phone, default_tax_rate, receipt_footer)
    VALUES (
        trim(p_name),
        NULLIF(trim(COALESCE(p_address, '')), ''),
        NULLIF(trim(COALESCE(p_phone, '')), ''),
        ROUND(COALESCE(p_default_tax_rate, 0)::NUMERIC, 2),
        COALESCE(NULLIF(trim(COALESCE(p_receipt_footer, '')), ''), 'Terima kasih atas kunjungan Anda!')
    )
    RETURNING * INTO v_store;

    INSERT INTO public.store_members (store_id, user_id, role)
    VALUES (v_store.id, v_user_id, 'owner');

    RETURN v_store;
END;
$$;

REVOKE ALL ON FUNCTION public.create_store_with_owner(TEXT, TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_store_with_owner(TEXT, TEXT, TEXT, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. RPC: process_checkout
-- Memproses checkout kasir secara atomik dalam satu transaksi database:
-- - Validasi otorisasi member toko
-- - Lock baris produk (FOR UPDATE) berurutan berdasarkan product_id (anti-deadlock)
-- - Validasi produk aktif & ketersediaan stok
-- - Hitung subtotal, diskon, pajak, total, dan kembalian 100% di sisi server
-- - Simpan transactions, transaction_items (snapshot harga & HPP),
--   kurangi products.stock, dan catat stock_logs ('sale')
--
-- Format p_items (JSONB array):
-- [{"product_id": "uuid", "quantity": 2}, ...]
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_checkout(
    p_store_id UUID,
    p_items JSONB,
    p_payment_method public.payment_method,
    p_amount_paid NUMERIC DEFAULT NULL,
    p_discount_amount NUMERIC DEFAULT 0,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_store public.stores;
    v_item RECORD;
    v_product public.products;
    v_subtotal NUMERIC(14, 2) := 0;
    v_discount NUMERIC(14, 2) := ROUND(COALESCE(p_discount_amount, 0)::NUMERIC, 2);
    v_taxable_amount NUMERIC(14, 2);
    v_tax_amount NUMERIC(14, 2);
    v_total_amount NUMERIC(14, 2);
    v_amount_paid NUMERIC(14, 2);
    v_change_amount NUMERIC(14, 2);
    v_receipt_number TEXT;
    v_transaction_id UUID;
    v_created_at TIMESTAMPTZ;
    v_items_payload JSONB := '[]'::JSONB;
    v_item_count INTEGER;
    v_line_subtotal NUMERIC(14, 2);
    v_line_cogs NUMERIC(14, 2);
    v_stock_after INTEGER;
BEGIN
    -- 1. Validasi otentikasi & keanggotaan toko
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_store_member(p_store_id) THEN
        RAISE EXCEPTION 'Forbidden: Anda bukan anggota toko ini.'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Validasi input dasar
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Daftar item keranjang tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    SELECT jsonb_array_length(p_items) INTO v_item_count;
    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Keranjang belanja tidak boleh kosong.'
            USING ERRCODE = '22023';
    END IF;

    IF v_discount < 0 THEN
        RAISE EXCEPTION 'Diskon tidak boleh bernilai negatif.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Toko tidak ditemukan.'
            USING ERRCODE = 'P0002';
    END IF;

    -- 3. Gabungkan item duplikat berdasarkan product_id, validasi qty > 0,
    --    lalu kunci baris produk secara berurutan (ORDER BY product_id) untuk mencegah deadlock
    CREATE TEMP TABLE tmp_checkout_lines (
        product_id UUID PRIMARY KEY,
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_price NUMERIC(14, 2) NOT NULL,
        unit_cost NUMERIC(14, 2) NOT NULL,
        line_subtotal NUMERIC(14, 2) NOT NULL,
        line_cogs NUMERIC(14, 2) NOT NULL,
        stock_before INTEGER NOT NULL
    ) ON COMMIT DROP;

    FOR v_item IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS quantity
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY (elem->>'product_id')::UUID
        ORDER BY (elem->>'product_id')::UUID
    LOOP
        IF v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Setiap item harus memiliki product_id valid dan quantity > 0.'
                USING ERRCODE = '22023';
        END IF;

        -- Lock produk milik toko ini
        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
          AND store_id = p_store_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produk (%) tidak ditemukan di toko ini.', v_item.product_id
                USING ERRCODE = 'P0002';
        END IF;

        IF NOT v_product.is_active THEN
            RAISE EXCEPTION 'Produk "%" sudah tidak aktif dan tidak dapat dijual.', v_product.name
                USING ERRCODE = '22023';
        END IF;

        IF v_product.stock < v_item.quantity THEN
            RAISE EXCEPTION 'Stok "%" tidak mencukupi (tersedia: %, diminta: %).',
                v_product.name, v_product.stock, v_item.quantity
                USING ERRCODE = '22023';
        END IF;

        v_line_subtotal := ROUND((v_product.selling_price * v_item.quantity)::NUMERIC, 2);
        v_line_cogs := ROUND((v_product.cost_price * v_item.quantity)::NUMERIC, 2);
        v_subtotal := v_subtotal + v_line_subtotal;

        INSERT INTO tmp_checkout_lines (
            product_id, product_name, quantity,
            unit_price, unit_cost, line_subtotal, line_cogs, stock_before
        )
        VALUES (
            v_product.id, v_product.name, v_item.quantity,
            v_product.selling_price, v_product.cost_price,
            v_line_subtotal, v_line_cogs, v_product.stock
        );
    END LOOP;

    -- 4. Hitung & validasi diskon, pajak, total, pembayaran, dan kembalian di server
    IF v_discount > v_subtotal THEN
        RAISE EXCEPTION 'Diskon (Rp%) tidak boleh melebihi subtotal (Rp%).', v_discount, v_subtotal
            USING ERRCODE = '22023';
    END IF;

    v_taxable_amount := v_subtotal - v_discount;
    v_tax_amount := ROUND((v_taxable_amount * (v_store.default_tax_rate / 100.0))::NUMERIC, 2);
    v_total_amount := v_taxable_amount + v_tax_amount;

    IF p_payment_method = 'cash' THEN
        IF p_amount_paid IS NULL THEN
            RAISE EXCEPTION 'Nominal uang diterima (amount_paid) wajib diisi untuk pembayaran tunai.'
                USING ERRCODE = '22023';
        END IF;

        v_amount_paid := ROUND(p_amount_paid::NUMERIC, 2);
        IF v_amount_paid < v_total_amount THEN
            RAISE EXCEPTION 'Uang diterima (Rp%) kurang dari total tagihan (Rp%).',
                v_amount_paid, v_total_amount
                USING ERRCODE = '22023';
        END IF;

        v_change_amount := v_amount_paid - v_total_amount;
    ELSE
        -- Pembayaran non-tunai (QRIS / Transfer): dibayar pas tanpa kembalian
        v_amount_paid := v_total_amount;
        v_change_amount := 0;
    END IF;

    -- 5. Generate nomor struk unik: INV-YYYYMMDD-XXXXXX
    v_receipt_number := 'INV-'
        || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD')
        || '-'
        || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6));

    -- 6. Simpan header transaksi
    INSERT INTO public.transactions (
        store_id,
        cashier_id,
        receipt_number,
        subtotal,
        discount_amount,
        tax_rate,
        tax_amount,
        total_amount,
        payment_method,
        amount_paid,
        change_amount,
        status,
        notes
    )
    VALUES (
        p_store_id,
        v_user_id,
        v_receipt_number,
        v_subtotal,
        v_discount,
        v_store.default_tax_rate,
        v_tax_amount,
        v_total_amount,
        p_payment_method,
        v_amount_paid,
        v_change_amount,
        'completed',
        NULLIF(trim(COALESCE(p_notes, '')), '')
    )
    RETURNING id, created_at INTO v_transaction_id, v_created_at;

    -- 7. Simpan detail item, kurangi stok, dan tulis stock_logs secara atomik
    FOR v_item IN SELECT * FROM tmp_checkout_lines LOOP
        INSERT INTO public.transaction_items (
            transaction_id,
            product_id,
            product_name_snapshot,
            quantity,
            unit_price,
            unit_cost,
            line_subtotal,
            line_cogs
        )
        VALUES (
            v_transaction_id,
            v_item.product_id,
            v_item.product_name,
            v_item.quantity,
            v_item.unit_price,
            v_item.unit_cost,
            v_item.line_subtotal,
            v_item.line_cogs
        );

        v_stock_after := v_item.stock_before - v_item.quantity;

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
            v_transaction_id,
            'sale',
            -v_item.quantity,
            v_item.stock_before,
            v_stock_after,
            'Penjualan ' || v_receipt_number,
            v_user_id
        );

        v_items_payload := v_items_payload || jsonb_build_object(
            'product_id', v_item.product_id,
            'product_name', v_item.product_name,
            'quantity', v_item.quantity,
            'unit_price', v_item.unit_price,
            'unit_cost', v_item.unit_cost,
            'line_subtotal', v_item.line_subtotal,
            'line_cogs', v_item.line_cogs
        );
    END LOOP;

    -- 8. Kembalikan data struk lengkap untuk ditampilkan/dicetak di frontend
    RETURN jsonb_build_object(
        'transaction_id', v_transaction_id,
        'store_id', p_store_id,
        'receipt_number', v_receipt_number,
        'status', 'completed',
        'subtotal', v_subtotal,
        'discount_amount', v_discount,
        'tax_rate', v_store.default_tax_rate,
        'tax_amount', v_tax_amount,
        'total_amount', v_total_amount,
        'payment_method', p_payment_method,
        'amount_paid', v_amount_paid,
        'change_amount', v_change_amount,
        'notes', NULLIF(trim(COALESCE(p_notes, '')), ''),
        'created_at', v_created_at,
        'items', v_items_payload
    );
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_checkout(UUID, JSONB, public.payment_method, NUMERIC, NUMERIC, TEXT) TO authenticated;
