-- =============================================================================
-- 001_initial_schema.sql
-- Skema Database Inti POS Full-Stack UMKM (Kuliner & Retail)
-- Multi-tenant via store_id, Rupiah (NUMERIC 14,2), Soft Delete & Audit Trail
-- =============================================================================

-- Aktifkan ekstensi UUID jika belum aktif
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. ENUM TYPES
-- -----------------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE public.store_role AS ENUM ('owner', 'admin', 'cashier');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.payment_method AS ENUM ('cash', 'qris', 'transfer');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.stock_change_type AS ENUM ('initial', 'sale', 'restock', 'adjustment');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.transaction_status AS ENUM ('completed', 'voided');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- 2. TRIGGER HELPER: AUTO-UPDATE updated_at
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. TABEL: stores
-- Menyimpan profil toko, tarif pajak default (%), dan footer struk
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    address TEXT,
    phone TEXT,
    default_tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00
        CHECK (default_tax_rate >= 0 AND default_tax_rate <= 100),
    receipt_footer TEXT DEFAULT 'Terima kasih atas kunjungan Anda!',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_stores_updated_at ON public.stores;
CREATE TRIGGER trg_stores_updated_at
    BEFORE UPDATE ON public.stores
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4. TABEL: store_members
-- Relasi multi-tenant antara auth.users dan stores beserta role
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role public.store_role NOT NULL DEFAULT 'cashier',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_store_members_user_id ON public.store_members(user_id);
CREATE INDEX IF NOT EXISTS idx_store_members_store_id ON public.store_members(store_id);

-- -----------------------------------------------------------------------------
-- 5. TABEL: products
-- Katalog produk (kuliner & retail) dengan HPP (cost_price) & soft delete
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    category TEXT NOT NULL DEFAULT 'Umum',
    selling_price NUMERIC(14, 2) NOT NULL CHECK (selling_price >= 0),
    cost_price NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (cost_price >= 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_store_id ON public.products(store_id);
CREATE INDEX IF NOT EXISTS idx_products_store_active ON public.products(store_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_store_category ON public.products(store_id, category);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON public.products
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 6. TABEL: transactions
-- Header transaksi kasir + audit trail pembatalan (void) tanpa hapus data
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
    cashier_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    receipt_number TEXT NOT NULL,
    subtotal NUMERIC(14, 2) NOT NULL CHECK (subtotal >= 0),
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (tax_rate >= 0 AND tax_rate <= 100),
    tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
    total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount >= 0),
    payment_method public.payment_method NOT NULL,
    amount_paid NUMERIC(14, 2) NOT NULL CHECK (amount_paid >= 0),
    change_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (change_amount >= 0),
    status public.transaction_status NOT NULL DEFAULT 'completed',
    void_reason TEXT,
    voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    voided_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, receipt_number),
    CONSTRAINT chk_void_metadata CHECK (
        (status = 'completed' AND voided_at IS NULL AND voided_by IS NULL)
        OR (status = 'voided' AND voided_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_transactions_store_created ON public.transactions(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_store_status ON public.transactions(store_id, status);
CREATE INDEX IF NOT EXISTS idx_transactions_cashier ON public.transactions(cashier_id);

-- -----------------------------------------------------------------------------
-- 7. TABEL: transaction_items
-- Detail item per transaksi dengan snapshot harga jual & HPP saat transaksi
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transaction_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(14, 2) NOT NULL CHECK (unit_price >= 0),
    unit_cost NUMERIC(14, 2) NOT NULL CHECK (unit_cost >= 0),
    line_subtotal NUMERIC(14, 2) NOT NULL CHECK (line_subtotal >= 0),
    line_cogs NUMERIC(14, 2) NOT NULL CHECK (line_cogs >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transaction_items_trx_id ON public.transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_transaction_items_product_id ON public.transaction_items(product_id);

-- -----------------------------------------------------------------------------
-- 8. TABEL: stock_logs
-- Audit trail setiap perubahan stok (initial, sale, restock, adjustment)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
    change_type public.stock_change_type NOT NULL,
    quantity_change INTEGER NOT NULL CHECK (quantity_change <> 0),
    stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
    stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
    notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_logs_store_created ON public.stock_logs(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_logs_product_id ON public.stock_logs(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_logs_trx_id ON public.stock_logs(transaction_id);
