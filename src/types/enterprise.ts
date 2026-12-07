// =============================================================================
// Domain types untuk Modul Piutang (AR), Hutang (AP), Pengadaan Hulu (PR->PO->GRN->Distribusi),
// dan Laporan Laba Rugi Format Terbaru 2027 (PSAK 118 / IFRS 18) pada PoshCash.
// Menggunakan `type` alias (bukan `interface`) agar kompatibel penuh dengan
// GenericSchema Supabase (`Record<string, unknown>`).
// =============================================================================

export type ArPartyType = 'perusahaan' | 'asuransi' | 'mitra' | 'pribadi';
export type ArInvoiceStatus = 'draft' | 'open' | 'partial' | 'paid' | 'voided';

export type ArInvoiceItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  subtotal: number;
  ref_receipt?: string | null;
};

export type ArInvoice = {
  id: string;
  store_id: string;
  invoice_number: string;
  invoice_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  party_name: string;
  party_type: ArPartyType;
  party_contact?: string | null;
  document_checklist: string[];
  notes: string | null;
  items: ArInvoiceItem[];
  subtotal: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: ArInvoiceStatus;
  created_by_email: string;
  created_at: string;
  updated_at: string;
};

export type ArPaymentMethod = 'transfer' | 'cash' | 'giro' | 'qris';

export type ArPaymentAllocation = {
  invoice_id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  invoice_total: number;
  previous_remaining: number;
  discount_amount: number;
  received_amount: number;
};

export type ArPayment = {
  id: string;
  store_id: string;
  receipt_number: string; // Nomor Kwitansi resmi (KW-AR-...)
  payment_date: string; // YYYY-MM-DD
  party_name: string;
  account_id: string | null;
  account_label: string;
  payment_method: ArPaymentMethod;
  reference_no: string | null;
  notes: string | null;
  total_received: number;
  total_discount: number;
  allocations: ArPaymentAllocation[];
  status: 'posted' | 'voided';
  void_reason?: string | null;
  created_by_email: string;
  created_at: string;
};

// -----------------------------------------------------------------------------
// Modul Hutang (A/P Purchasing) & Pembayaran Hutang ke Supplier
// -----------------------------------------------------------------------------
export type ApBillStatus = 'open' | 'partial' | 'paid' | 'voided';
export type ApPaymentType = 'transfer' | 'cash' | 'giro' | 'virtual_account';
export type ApApprovalStatus = 'pending' | 'approved' | 'paid' | 'voided';

export type ApBillItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unit_cost: number;
  subtotal: number;
  grn_ref?: string | null;
};

export type ApBill = {
  id: string;
  store_id: string;
  ap_number: string;
  ap_date: string;
  due_date: string;
  supplier_id: string | null;
  supplier_name: string;
  invoice_number: string;
  tax_invoice_number: string | null;
  tax_invoice_date: string | null;
  grn_reference: string | null;
  po_reference: string | null;
  purchase_id: string | null;
  document_checklist: string[];
  notes: string | null;
  items: ApBillItem[];
  subtotal: number;
  discount_amount: number;
  discount_account_id: string | null;
  discount_account_label: string | null;
  return_amount: number;
  down_payment_amount: number;
  installment_deduction: number;
  ppn_rate: number;
  ppn_amount: number;
  pph_rate: number;
  pph_amount: number;
  stamp_duty: number; // Materai
  extra_cost: number; // Biaya tambahan / ongkir
  total_ap_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: ApBillStatus;
  created_by_email: string;
  created_at: string;
  updated_at: string;
};

export type ApPaymentAllocation = {
  ap_bill_id: string;
  ap_number: string;
  invoice_number: string;
  due_date: string;
  bill_total: number;
  previous_remaining: number;
  deduction_amount: number;
  paid_amount: number;
};

export type ApApprovalStep = {
  step: string;
  actor: string;
  status: 'done' | 'pending' | 'voided';
  timestamp: string;
  note?: string;
};

export type ApPayment = {
  id: string;
  store_id: string;
  payment_number: string;
  payment_date: string;
  supplier_id: string | null;
  supplier_name: string;
  account_id: string | null;
  account_label: string;
  payment_type: ApPaymentType;
  giro_or_transfer_no: string | null;
  giro_or_transfer_date: string | null;
  target_bank_name: string | null;
  target_account_number: string | null;
  target_account_holder: string | null;
  total_billed_selected: number;
  total_deduction: number;
  total_paid: number;
  notes: string | null;
  allocations: ApPaymentAllocation[];
  approval_status: ApApprovalStatus;
  approval_history: ApApprovalStep[];
  created_by_email: string;
  created_at: string;
};

// -----------------------------------------------------------------------------
// Alur Pengadaan Hulu (PR -> PO -> GRN -> Distribusi Barang)
// -----------------------------------------------------------------------------
export type PrStatus = 'draft' | 'pending_approval' | 'approved' | 'converted_po' | 'rejected';
export type PoStatus = 'draft' | 'sent' | 'partial_received' | 'received' | 'cancelled';
export type GrnStatus = 'received' | 'billed_ap' | 'voided';
export type DistributionStatus = 'pending_verify' | 'verified' | 'cancelled';

export type ProcurementItem = {
  id: string;
  item_type: 'ingredient' | 'product' | 'custom';
  ref_id: string | null;
  name: string;
  unit: string;
  qty_requested: number;
  qty_ordered?: number;
  qty_received?: number;
  qty_rejected?: number;
  qty_distributed?: number;
  unit_price: number;
  subtotal: number;
  notes?: string | null;
};

export type ProcurementRequest = {
  id: string;
  store_id: string;
  pr_number: string;
  pr_date: string;
  needed_date: string | null;
  requester_unit: string;
  priority: 'normal' | 'segera' | 'mendesak';
  notes: string | null;
  items: ProcurementItem[];
  estimated_total: number;
  status: PrStatus;
  po_number?: string | null;
  created_by_email: string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at: string;
};

export type ProcurementOrder = {
  id: string;
  store_id: string;
  po_number: string;
  po_date: string;
  expected_date: string | null;
  pr_id: string | null;
  pr_number: string | null;
  supplier_id: string | null;
  supplier_name: string;
  payment_terms: string;
  notes: string | null;
  items: ProcurementItem[];
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  status: PoStatus;
  created_by_email: string;
  created_at: string;
};

export type ProcurementReceipt = {
  id: string;
  store_id: string;
  grn_number: string;
  receipt_date: string;
  po_id: string | null;
  po_number: string | null;
  supplier_id: string | null;
  supplier_name: string;
  delivery_note_no: string | null;
  supplier_invoice_no: string | null;
  warehouse_name: string;
  notes: string | null;
  items: ProcurementItem[];
  total_amount: number;
  status: GrnStatus;
  ap_bill_number?: string | null;
  received_by_email: string;
  created_at: string;
};

export type StockDistribution = {
  id: string;
  store_id: string;
  dist_number: string;
  dist_date: string;
  from_location: string;
  to_location: string;
  grn_reference: string | null;
  pr_reference: string | null;
  notes: string | null;
  items: ProcurementItem[];
  total_amount: number;
  status: DistributionStatus;
  sent_by_email: string;
  verified_by_email: string | null;
  verified_at: string | null;
  created_at: string;
};

// -----------------------------------------------------------------------------
// Data Tambahan Laba Rugi Format Terbaru 2027 (PSAK 118 / IFRS 18)
// -----------------------------------------------------------------------------
export type JournalPnlLineSummary = {
  account_code: string;
  account_name: string;
  account_type: 'revenue' | 'expense';
  net_amount: number;
};

// -----------------------------------------------------------------------------
// Request Penyesuaian Bidang Usaha
// -----------------------------------------------------------------------------
export type BusinessCustomizationRequest = {
  id: string;
  store_id: string;
  current_business_type: string;
  target_business_type: string;
  requested_needs: string[];
  notes: string | null;
  contact_phone: string | null;
  status: 'submitted' | 'reviewed' | 'completed';
  created_by_email: string;
  created_at: string;
};
