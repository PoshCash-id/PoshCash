-- =============================================================================
-- 019_ar_ap_procurement_modules.sql
-- Perluasan Modul Keuangan & Pengadaan Hulu PoshCash (Standar PSAK 118 / IFRS 18):
-- - Piutang (AR): ar_invoices & ar_payments
-- - Hutang Purchasing (AP): ap_bills & ap_payments
-- - Pengadaan Hulu: procurement_requests (PR), procurement_orders (PO),
--   procurement_receipts (GRN), & stock_distributions (Distribusi Barang)
-- - Isolasi penuh multi-tenant per store_id + RLS berdasarkan peran aktif.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. MODUL PIUTANG (AR): ar_invoices & ar_payments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ar_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    invoice_number TEXT NOT NULL,
    invoice_date DATE NOT NULL,
    due_date DATE NOT NULL,
    party_name TEXT NOT NULL CHECK (char_length(trim(party_name)) > 0),
    party_type TEXT NOT NULL DEFAULT 'perusahaan' CHECK (party_type IN ('perusahaan', 'asuransi', 'mitra', 'pribadi')),
    party_contact TEXT,
    document_checklist JSONB NOT NULL DEFAULT '[]'::JSONB,
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'partial', 'paid', 'voided')),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_ar_invoices_store_date
    ON public.ar_invoices(store_id, invoice_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ar_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    receipt_number TEXT NOT NULL,
    payment_date DATE NOT NULL,
    party_name TEXT NOT NULL,
    account_id UUID REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
    account_label TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL DEFAULT 'transfer' CHECK (payment_method IN ('transfer', 'cash', 'giro', 'qris')),
    reference_no TEXT,
    notes TEXT,
    total_received NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_discount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    allocations JSONB NOT NULL DEFAULT '[]'::JSONB,
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
    void_reason TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, receipt_number)
);

CREATE INDEX IF NOT EXISTS idx_ar_payments_store_date
    ON public.ar_payments(store_id, payment_date DESC, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. MODUL HUTANG (A/P PURCHASING) & PEMBAYARAN HUTANG: ap_bills & ap_payments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ap_bills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    ap_number TEXT NOT NULL,
    ap_date DATE NOT NULL,
    due_date DATE NOT NULL,
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT NOT NULL,
    invoice_number TEXT NOT NULL,
    tax_invoice_number TEXT,
    tax_invoice_date DATE,
    grn_reference TEXT,
    po_reference TEXT,
    purchase_id UUID REFERENCES public.purchases(id) ON DELETE SET NULL,
    document_checklist JSONB NOT NULL DEFAULT '[]'::JSONB,
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    discount_account_id UUID REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
    discount_account_label TEXT,
    return_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    down_payment_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    installment_deduction NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ppn_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
    ppn_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    pph_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
    pph_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    stamp_duty NUMERIC(14, 2) NOT NULL DEFAULT 0,
    extra_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_ap_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'paid', 'voided')),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, ap_number)
);

CREATE INDEX IF NOT EXISTS idx_ap_bills_store_date
    ON public.ap_bills(store_id, ap_date DESC, due_date ASC);

CREATE TABLE IF NOT EXISTS public.ap_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    payment_number TEXT NOT NULL,
    payment_date DATE NOT NULL,
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT NOT NULL,
    account_id UUID REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
    account_label TEXT NOT NULL DEFAULT '',
    payment_type TEXT NOT NULL DEFAULT 'transfer' CHECK (payment_type IN ('transfer', 'cash', 'giro', 'virtual_account')),
    giro_or_transfer_no TEXT,
    giro_or_transfer_date DATE,
    target_bank_name TEXT,
    target_account_number TEXT,
    target_account_holder TEXT,
    total_billed_selected NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_deduction NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_paid NUMERIC(14, 2) NOT NULL DEFAULT 0,
    notes TEXT,
    allocations JSONB NOT NULL DEFAULT '[]'::JSONB,
    approval_status TEXT NOT NULL DEFAULT 'paid' CHECK (approval_status IN ('pending', 'approved', 'paid', 'voided')),
    approval_history JSONB NOT NULL DEFAULT '[]'::JSONB,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, payment_number)
);

CREATE INDEX IF NOT EXISTS idx_ap_payments_store_date
    ON public.ap_payments(store_id, payment_date DESC, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. MODUL PENGADAAN HULU: PR -> PO -> GRN -> DISTRIBUSI BARANG
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.procurement_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    pr_number TEXT NOT NULL,
    pr_date DATE NOT NULL,
    needed_date DATE,
    requester_unit TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'segera', 'mendesak')),
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    estimated_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('draft', 'pending_approval', 'approved', 'converted_po', 'rejected')),
    po_number TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, pr_number)
);

CREATE TABLE IF NOT EXISTS public.procurement_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    po_number TEXT NOT NULL,
    po_date DATE NOT NULL,
    expected_date DATE,
    pr_id UUID REFERENCES public.procurement_requests(id) ON DELETE SET NULL,
    pr_number TEXT,
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT NOT NULL,
    payment_terms TEXT NOT NULL DEFAULT 'TOP 30 Hari',
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
    tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('draft', 'sent', 'partial_received', 'received', 'cancelled')),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, po_number)
);

CREATE TABLE IF NOT EXISTS public.procurement_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    grn_number TEXT NOT NULL,
    receipt_date DATE NOT NULL,
    po_id UUID REFERENCES public.procurement_orders(id) ON DELETE SET NULL,
    po_number TEXT,
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT NOT NULL,
    delivery_note_no TEXT,
    supplier_invoice_no TEXT,
    warehouse_name TEXT NOT NULL DEFAULT 'Gudang Utama',
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'billed_ap', 'voided')),
    ap_bill_number TEXT,
    received_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    received_by_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, grn_number)
);

CREATE TABLE IF NOT EXISTS public.stock_distributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    dist_number TEXT NOT NULL,
    dist_date DATE NOT NULL,
    from_location TEXT NOT NULL,
    to_location TEXT NOT NULL,
    grn_reference TEXT,
    pr_reference TEXT,
    notes TEXT,
    items JSONB NOT NULL DEFAULT '[]'::JSONB,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_verify' CHECK (status IN ('pending_verify', 'verified', 'cancelled')),
    sent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    sent_by_email TEXT NOT NULL DEFAULT '',
    verified_by_email TEXT,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, dist_number)
);

-- -----------------------------------------------------------------------------
-- 4. RLS & GRANTS (ISOLASI PER STORE_ID)
-- -----------------------------------------------------------------------------
ALTER TABLE public.ar_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ar_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ap_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ap_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_distributions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.ar_invoices,
    public.ar_payments,
    public.ap_bills,
    public.ap_payments,
    public.procurement_requests,
    public.procurement_orders,
    public.procurement_receipts,
    public.stock_distributions
TO authenticated;

-- AR & AP: khusus Owner aktif
DROP POLICY IF EXISTS "ar_invoices_owner_all" ON public.ar_invoices;
CREATE POLICY "ar_invoices_owner_all" ON public.ar_invoices FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "ar_payments_owner_all" ON public.ar_payments;
CREATE POLICY "ar_payments_owner_all" ON public.ar_payments FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "ap_bills_owner_all" ON public.ap_bills;
CREATE POLICY "ap_bills_owner_all" ON public.ap_bills FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "ap_payments_owner_all" ON public.ap_payments;
CREATE POLICY "ap_payments_owner_all" ON public.ap_payments FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

-- Pengadaan Hulu: PR & Distribusi dapat diakses Owner & Produksi; PO & GRN khusus Owner
DROP POLICY IF EXISTS "procurement_requests_role_all" ON public.procurement_requests;
CREATE POLICY "procurement_requests_role_all" ON public.procurement_requests FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));

DROP POLICY IF EXISTS "procurement_orders_owner_all" ON public.procurement_orders;
CREATE POLICY "procurement_orders_owner_all" ON public.procurement_orders FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "procurement_receipts_owner_all" ON public.procurement_receipts;
CREATE POLICY "procurement_receipts_owner_all" ON public.procurement_receipts FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin'));

DROP POLICY IF EXISTS "stock_distributions_role_all" ON public.stock_distributions;
CREATE POLICY "stock_distributions_role_all" ON public.stock_distributions FOR ALL TO authenticated
    USING (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'))
    WITH CHECK (public.get_user_store_role(store_id)::text IN ('owner', 'admin', 'produksi'));
