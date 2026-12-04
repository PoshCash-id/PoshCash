-- =============================================================================
-- 006_void_transaction_rpc.sql
-- Fungsi PostgreSQL / RPC Atomik: void_transaction
-- - Hanya dapat dijalankan oleh owner atau admin toko terkait
-- - Mengunci baris transaksi (FOR UPDATE) & mencegah double-void
-- - Mengubah status transaksi menjadi 'voided' beserta void_reason, voided_by, voided_at
-- - Mengembalikan stok seluruh item transaksi (dengan lock FOR UPDATE berurutan)
-- - Mencatat pergerakan stok ke stock_logs (change_type = 'adjustment')
-- =============================================================================

CREATE OR REPLACE FUNCTION public.void_transaction(
    p_store_id UUID,
    p_transaction_id UUID,
    p_void_reason TEXT
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_role public.store_role;
    v_trx public.transactions;
    v_item RECORD;
    v_product public.products;
    v_reason TEXT := trim(COALESCE(p_void_reason, ''));
    v_stock_after INTEGER;
BEGIN
    -- 1. Validasi otentikasi & hak akses (owner / admin)
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: pengguna harus login terlebih dahulu.'
            USING ERRCODE = '42501';
    END IF;

    v_role := public.get_user_store_role(p_store_id);
    IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: hanya Owner atau Admin yang berhak melakukan void transaksi.'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Validasi alasan void wajib diisi
    IF char_length(v_reason) < 3 THEN
        RAISE EXCEPTION 'Alasan void wajib diisi (minimal 3 karakter).'
            USING ERRCODE = '22023';
    END IF;

    -- 3. Kunci baris transaksi agar tidak bisa di-void ganda secara bersamaan
    SELECT * INTO v_trx
    FROM public.transactions
    WHERE id = p_transaction_id
      AND store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transaksi tidak ditemukan di toko ini.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_trx.status = 'voided' THEN
        RAISE EXCEPTION 'Transaksi % sudah di-void sebelumnya dan tidak dapat di-void ulang.', v_trx.receipt_number
            USING ERRCODE = '22023';
    END IF;

    -- 4. Update status transaksi menjadi 'voided' beserta audit trail
    UPDATE public.transactions
    SET
        status = 'voided',
        void_reason = v_reason,
        voided_by = v_user_id,
        voided_at = NOW()
    WHERE id = v_trx.id
    RETURNING * INTO v_trx;

    -- 5. Kembalikan stok seluruh item terkait secara berurutan (anti-deadlock) + tulis stock_logs
    FOR v_item IN
        SELECT
            product_id,
            SUM(quantity)::INTEGER AS total_qty
        FROM public.transaction_items
        WHERE transaction_id = v_trx.id
        GROUP BY product_id
        ORDER BY product_id
    LOOP
        SELECT * INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
          AND store_id = p_store_id
        FOR UPDATE;

        IF FOUND THEN
            v_stock_after := v_product.stock + v_item.total_qty;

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
                v_trx.id,
                'adjustment',
                v_item.total_qty,
                v_product.stock,
                v_stock_after,
                'Pemulihan stok (Void ' || v_trx.receipt_number || '): ' || v_reason,
                v_user_id
            );
        END IF;
    END LOOP;

    RETURN v_trx;
END;
$$;

REVOKE ALL ON FUNCTION public.void_transaction(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_transaction(UUID, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
