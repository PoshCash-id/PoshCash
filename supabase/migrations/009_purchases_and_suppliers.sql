-- =============================================================================
-- 009_purchases_and_suppliers.sql
-- Fitur Pembelian Barang dari Supplier (Purchase / Restock + Lunas & Cicilan)
-- 1. Tabel suppliers, purchases, purchase_items, purchase_payments + RLS
-- 2. RPC atomik: create_purchase, record_purchase_payment, void_purchase
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL: suppliers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    phone TEXT,
    address TEXT,
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_store_active ON public.suppliers(store_id, is_active);

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON public.suppliers;
CREATE TRIGGER trg_suppliers_updated_at
    BEFORE UPDATE ON public.suppliers
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON TABLE public.suppliers TO authenticated;

DROP POLICY IF EXISTS "suppliers_select_member" ON public.suppliers;
CREATE POLICY "suppliers_select_member"
    ON public.suppliers FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

DROP POLICY IF EXISTS "suppliers_insert_manager" ON public.suppliers;
CREATE POLICY "suppliers_insert_manager"
    ON public.suppliers FOR INSERT
    TO authenticated
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

DROP POLICY IF EXISTS "suppliers_update_manager" ON public.suppliers;
CREATE POLICY "suppliers_update_manager"
    ON public.suppliers FOR UPDATE
    TO authenticated
    USING (public.get_user_store_role(store_id) IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id) IN ('owner', 'admin'));

-- -----------------------------------------------------------------------------
-- 2. TABEL: purchases
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
    supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
    invoice_number TEXT NOT NULL,
    purchase_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE,
    payment_type TEXT NOT NULL CHECK (payment_type IN ('cash_full', 'installment')),
    payment_status TEXT NOT NULL CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
    total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount > 0),
    paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
    remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (remaining_amount >= 0),
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
    void_reason TEXT,
    voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    voided_at TIMESTAMPTZ,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, invoice_number),
    CONSTRAINT chk_purchase_amounts CHECK (
        ROUND(paid_amount + remaining_amount, 2) = ROUND(total_amount, 2)
    )
);

CREATE INDEX IF NOT EXISTS idx_purchases_store_date ON public.purchases(store_id, purchase_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_store_supplier ON public.purchases(store_id, supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchases_store_pay_status ON public.purchases(store_id, payment_status);

DROP TRIGGER IF EXISTS trg_purchases_updated_at ON public.purchases;
CREATE TRIGGER trg_purchases_updated_at
    BEFORE UPDATE ON public.purchases
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.purchases TO authenticated;

DROP POLICY IF EXISTS "purchases_select_member" ON public.purchases;
CREATE POLICY "purchases_select_member"
    ON public.purchases FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

-- -----------------------------------------------------------------------------
-- 3. TABEL: purchase_items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(14, 2) NOT NULL CHECK (unit_cost >= 0),
    subtotal NUMERIC(14, 2) NOT NULL CHECK (subtotal >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase_id ON public.purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product_id ON public.purchase_items(product_id);

ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.purchase_items TO authenticated;

DROP POLICY IF EXISTS "purchase_items_select_member" ON public.purchase_items;
CREATE POLICY "purchase_items_select_member"
    ON public.purchase_items FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.purchases p
            WHERE p.id = purchase_items.purchase_id
              AND public.is_store_member(p.store_id)
        )
    );

-- -----------------------------------------------------------------------------
-- 4. TABEL: purchase_payments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
    purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    payment_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE,
    payment_method TEXT NOT NULL DEFAULT 'transfer' CHECK (payment_method IN ('cash', 'qris', 'transfer')),
    notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase_id ON public.purchase_payments(purchase_id, payment_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_payments_store_id ON public.purchase_payments(store_id);

ALTER TABLE public.purchase_payments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.purchase_payments TO authenticated;

DROP POLICY IF EXISTS "purchase_payments_select_member" ON public.purchase_payments;
CREATE POLICY "purchase_payments_select_member"
    ON public.purchase_payments FOR SELECT
    TO authenticated
    USING (public.is_store_member(store_id));

-- -----------------------------------------------------------------------------
-- 5. RPC ATOMIK: create_purchase
-- Format p_items JSONB: [{"product_id":"uuid","quantity":10,"unit_cost":8000}]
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

    CREATE TEMP TABLE tmp_purchase_lines (
        product_id UUID NOT NULL,
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_cost NUMERIC(14, 2) NOT NULL,
        subtotal NUMERIC(14, 2) NOT NULL,
        stock_before INTEGER NOT NULL
    ) ON COMMIT DROP;

    -- Kunci produk berurutan berdasarkan product_id (anti-deadlock)
    FOR v_item IN
        SELECT
            (elem->>'product_id')::UUID AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS quantity,
            ROUND(AVG((elem->>'unit_cost')::NUMERIC), 2) AS unit_cost
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY (elem->>'product_id')::UUID
        ORDER BY (elem->>'product_id')::UUID
    LOOP
        IF v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Setiap barang harus memiliki produk valid dan jumlah > 0.'
                USING ERRCODE = '22023';
        END IF;

        IF v_item.unit_cost IS NULL OR v_item.unit_cost < 0 THEN
            RAISE EXCEPTION 'Harga beli satuan tidak boleh bernilai negatif.'
                USING ERRCODE = '22023';
        END IF;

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

        INSERT INTO tmp_purchase_lines (
            product_id, product_name, quantity, unit_cost, subtotal, stock_before
        )
        VALUES (
            v_product.id, v_product.name, v_item.quantity,
            v_item.unit_cost, v_line_subtotal, v_product.stock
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

    -- Simpan detail item, tambah stok produk, dan tulis stock_logs ('restock')
    FOR v_item IN SELECT * FROM tmp_purchase_lines LOOP
        INSERT INTO public.purchase_items (
            purchase_id,
            product_id,
            product_name_snapshot,
            quantity,
            unit_cost,
            subtotal
        )
        VALUES (
            v_purchase.id,
            v_item.product_id,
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

REVOKE ALL ON FUNCTION public.create_purchase(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_purchase(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, JSONB, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. RPC ATOMIK: record_purchase_payment
-- Mencatat cicilan / pelunasan hutang supplier pada nota pembelian
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_purchase_payment(
    p_store_id UUID,
    p_purchase_id UUID,
    p_amount NUMERIC,
    p_payment_date DATE DEFAULT NULL,
    p_payment_method TEXT DEFAULT 'transfer',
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
    v_purchase public.purchases;
    v_payment public.purchase_payments;
    v_amount NUMERIC(14, 2) := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
    v_new_paid NUMERIC(14, 2);
    v_new_remaining NUMERIC(14, 2);
    v_new_status TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang dapat mencatat pembayaran pembelian.'
            USING ERRCODE = '42501';
    END IF;

    IF p_payment_method NOT IN ('cash', 'qris', 'transfer') THEN
        RAISE EXCEPTION 'Metode pembayaran tidak valid.'
            USING ERRCODE = '22023';
    END IF;

    IF v_amount <= 0 THEN
        RAISE EXCEPTION 'Nominal pembayaran harus lebih dari Rp0.'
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

    IF v_purchase.status <> 'completed' THEN
        RAISE EXCEPTION 'Nota pembelian ini sudah di-void sehingga tidak dapat dibayar.'
            USING ERRCODE = '22023';
    END IF;

    IF v_purchase.remaining_amount <= 0 THEN
        RAISE EXCEPTION 'Nota pembelian % sudah lunas.', v_purchase.invoice_number
            USING ERRCODE = '22023';
    END IF;

    IF v_amount > v_purchase.remaining_amount THEN
        RAISE EXCEPTION 'Nominal pembayaran (Rp%) melebihi sisa hutang (Rp%).',
            v_amount, v_purchase.remaining_amount
            USING ERRCODE = '22023';
    END IF;

    v_new_paid := ROUND((v_purchase.paid_amount + v_amount)::NUMERIC, 2);
    v_new_remaining := ROUND((v_purchase.remaining_amount - v_amount)::NUMERIC, 2);
    v_new_status := CASE WHEN v_new_remaining = 0 THEN 'paid' ELSE 'partial' END;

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
        v_amount,
        COALESCE(p_payment_date, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
        p_payment_method,
        NULLIF(trim(COALESCE(p_notes, '')), ''),
        v_user_id
    )
    RETURNING * INTO v_payment;

    UPDATE public.purchases
    SET
        paid_amount = v_new_paid,
        remaining_amount = v_new_remaining,
        payment_status = v_new_status
    WHERE id = v_purchase.id
    RETURNING * INTO v_purchase;

    RETURN jsonb_build_object(
        'purchase', to_jsonb(v_purchase),
        'payment', to_jsonb(v_payment)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_purchase_payment(UUID, UUID, NUMERIC, DATE, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_purchase_payment(UUID, UUID, NUMERIC, DATE, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC ATOMIK: void_purchase
-- Membatalkan nota pembelian, mengurangi kembali stok produk secara aman
-- (cegah stok minus), dan mencatat mutasi pembalikan di stock_logs.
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
    v_reason TEXT := trim(COALESCE(p_void_reason, ''));
    v_stock_after INTEGER;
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

    -- Validasi & kembalikan stok seluruh item terkait secara berurutan (anti-deadlock & anti-minus)
    FOR v_item IN
        SELECT
            product_id,
            SUM(quantity)::INTEGER AS total_qty
        FROM public.purchase_items
        WHERE purchase_id = v_purchase.id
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
                RAISE EXCEPTION 'Void gagal: stok "%" saat ini (%) lebih kecil dari jumlah pembelian (%). Sebagian barang mungkin sudah terjual.',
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

REVOKE ALL ON FUNCTION public.void_purchase(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_purchase(UUID, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
