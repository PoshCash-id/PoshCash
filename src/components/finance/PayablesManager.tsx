'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Printer,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Trash2,
  Ban,
  CreditCard,
  FileSpreadsheet,
  Loader2,
  X,
  Database,
  History,
  Check,
  PackageCheck,
} from 'lucide-react';
import {
  formatDateID,
  formatDateShortID,
  formatDateTimeWIB,
  formatRupiah,
} from '@/lib/format';
import { downloadStandardExcel } from '@/lib/excel-client';
import { formatStaffName } from '@/lib/staff-name';
import {
  addDaysIso,
  diffDaysFromToday,
  generateDocNumber,
  readStoreCollection,
  writeStoreCollection,
} from '@/lib/enterprise-storage';
import type { FinanceAccount, Store, Supplier } from '@/types/database';
import type {
  ApApprovalStep,
  ApBill,
  ApBillItem,
  ApPayment,
  ApPaymentAllocation,
  ApPaymentType,
  ProcurementReceipt,
} from '@/types/enterprise';
import { FinanceSubNav } from './FinanceSubNav';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';

export interface PurchasePullSource {
  id: string;
  supplier_id: string;
  supplier_name: string;
  invoice_number: string;
  purchase_date: string;
  total_amount: number;
  remaining_amount: number;
  notes: string | null;
}

interface PayablesManagerProps {
  store: Store;
  userEmail: string;
  todayIso: string;
  suppliers: Supplier[];
  purchaseSources: PurchasePullSource[];
  cashBankAccounts: FinanceAccount[];
  discountAccounts: FinanceAccount[];
  initialGrnNumber: string | null;
  initialStorageMode: 'supabase' | 'local_fallback';
  initialBills: ApBill[];
  initialPayments: ApPayment[];
  initialReceipts: ProcurementReceipt[];
}

type ApTab = 'bills' | 'payments';

const AP_DOC_CHECKLIST = [
  'Invoice Asli Supplier',
  'Faktur Pajak (e-Faktur)',
  'Surat Jalan / GRN',
  'Purchase Order (PO)',
  'Berita Acara Penerimaan',
];

const FALLBACK_CASH_ACCOUNTS = [
  { id: '1102', code: '1102', name: 'Bank / QRIS / Transfer' },
  { id: '1101', code: '1101', name: 'Kas Tunai' },
];

const FALLBACK_DISCOUNT_ACCOUNTS = [
  { id: '4201', code: '4201', name: 'Potongan Pembelian / Pendapatan Lain-lain' },
  { id: '5101', code: '5101', name: 'Pengurang Harga Pokok Pembelian (HPP)' },
];

function createEmptyApItem(): ApBillItem {
  return {
    id: `apitem-${Math.random().toString(36).slice(2, 9)}`,
    description: '',
    quantity: 1,
    unit: 'pcs',
    unit_cost: 0,
    subtotal: 0,
    grn_ref: null,
  };
}

export function PayablesManager({
  store,
  userEmail,
  todayIso,
  suppliers,
  purchaseSources,
  cashBankAccounts,
  discountAccounts,
  initialGrnNumber,
  initialStorageMode,
  initialBills,
  initialPayments,
  initialReceipts,
}: PayablesManagerProps) {
  const monthStartIso = `${todayIso.slice(0, 8)}01`;

  const [activeTab, setActiveTab] = useState<ApTab>('bills');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local_fallback'>(initialStorageMode);
  const [bills, setBills] = useState<ApBill[]>(initialBills);
  const [payments, setPayments] = useState<ApPayment[]>(initialPayments);
  const [receipts, setReceipts] = useState<ProcurementReceipt[]>(initialReceipts);

  // Filters
  const [fromDate, setFromDate] = useState(monthStartIso);
  const [toDate, setToDate] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Form Hutang A/P Baru
  const [showBillForm, setShowBillForm] = useState(Boolean(initialGrnNumber));
  const [apDate, setApDate] = useState(todayIso);
  const [dueDate, setDueDate] = useState(addDaysIso(todayIso, 30));
  const [supplierId, setSupplierId] = useState<string>('');
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [taxInvoiceNo, setTaxInvoiceNo] = useState('');
  const [taxInvoiceDate, setTaxInvoiceDate] = useState('');
  const [grnRef, setGrnRef] = useState('');
  const [poRef, setPoRef] = useState('');
  const [purchaseId, setPurchaseId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<string[]>([
    'Invoice Asli Supplier',
    'Surat Jalan / GRN',
  ]);
  const [billNotes, setBillNotes] = useState('');
  const [apItems, setApItems] = useState<ApBillItem[]>([createEmptyApItem()]);

  // Rincian Kalkulasi Hutang (subtotal, diskon + CoA, retur, DP, cicilan, PPN, PPh, materai, biaya tambahan)
  const discountAccountOptions = useMemo(
    () =>
      discountAccounts.length > 0
        ? discountAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))
        : FALLBACK_DISCOUNT_ACCOUNTS,
    [discountAccounts]
  );

  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountAccountId, setDiscountAccountId] = useState(discountAccountOptions[0]?.id ?? '');
  const [returnAmount, setReturnAmount] = useState('0');
  const [dpAmount, setDpAmount] = useState('0');
  const [installmentAmount, setInstallmentAmount] = useState('0');
  const [ppnRate, setPpnRate] = useState('11');
  const [pphRate, setPphRate] = useState('0');
  const [stampDuty, setStampDuty] = useState('0');
  const [extraCost, setExtraCost] = useState('0');

  // Form Pembayaran Hutang ke Supplier
  const cashAccountOptions = useMemo(
    () =>
      cashBankAccounts.length > 0
        ? cashBankAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))
        : FALLBACK_CASH_ACCOUNTS,
    [cashBankAccounts]
  );

  const [payDate, setPayDate] = useState(todayIso);
  const [paySupplierFilter, setPaySupplierFilter] = useState('');
  const [payAccountId, setPayAccountId] = useState(cashAccountOptions[0]?.id ?? '1102');
  const [payType, setPayType] = useState<ApPaymentType>('transfer');
  const [giroNo, setGiroNo] = useState('');
  const [giroDate, setGiroDate] = useState('');
  const [targetBank, setTargetBank] = useState('');
  const [targetAccNo, setTargetAccNo] = useState('');
  const [targetAccHolder, setTargetAccHolder] = useState('');
  const [payInitialApproval, setPayInitialApproval] = useState<'paid' | 'pending'>('paid');
  const [payNotes, setPayNotes] = useState('');
  const [payAllocs, setPayAllocs] = useState<
    Record<string, { selected: boolean; paid: string; deduction: string }>
  >({});

  // Detail / Approval Modal & Status
  const [viewingPayment, setViewingPayment] = useState<ApPayment | null>(null);
  const [viewingBill, setViewingBill] = useState<ApBill | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Sinkronisasi local_fallback (termasuk GRN dari modul Pengadaan Hulu)
  useEffect(() => {
    if (storageMode === 'local_fallback') {
      setBills(readStoreCollection<ApBill>(store.id, 'ap_bills', []));
      setPayments(readStoreCollection<ApPayment>(store.id, 'ap_payments', []));
    }
    const localGrns = readStoreCollection<ProcurementReceipt>(
      store.id,
      'procurement_receipts',
      []
    );
    if (localGrns.length > 0) {
      setReceipts((prev) => {
        const map = new Map<string, ProcurementReceipt>();
        for (const r of prev) map.set(r.grn_number, r);
        for (const r of localGrns) if (!map.has(r.grn_number)) map.set(r.grn_number, r);
        return Array.from(map.values());
      });
    }
  }, [storageMode, store.id]);

  function applyGrnToForm(grn: ProcurementReceipt) {
    setShowBillForm(true);
    setActiveTab('bills');
    setSupplierId(grn.supplier_id ?? '');
    setSupplierName(grn.supplier_name);
    setInvoiceNo(grn.supplier_invoice_no || `INV-${grn.grn_number}`);
    setGrnRef(grn.grn_number);
    setPoRef(grn.po_number || '');
    setPurchaseId(null);
    setApDate(todayIso);
    setDueDate(addDaysIso(todayIso, 30));
    setBillNotes(`Hutang A/P dari Penerimaan Barang ${grn.grn_number}${grn.po_number ? ` (PO ${grn.po_number})` : ''}`);
    setApItems(
      grn.items.map((it) => {
        const qty = Number(it.qty_received ?? it.qty_ordered ?? it.qty_requested ?? 1);
        return {
          id: `apitem-${Math.random().toString(36).slice(2, 9)}`,
          description: it.name,
          quantity: qty,
          unit: it.unit || 'pcs',
          unit_cost: Number(it.unit_price || 0),
          subtotal: qty * Number(it.unit_price || 0),
          grn_ref: grn.grn_number,
        };
      })
    );
  }

  // Jika datang dari Pengadaan Hulu (?from_grn=...) otomatis isi form AP
  useEffect(() => {
    if (!initialGrnNumber || receipts.length === 0) return;
    const target = receipts.find((r) => r.grn_number === initialGrnNumber);
    if (target) {
      applyGrnToForm(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGrnNumber, receipts.length]);

  function syncLocal(nextBills: ApBill[], nextPayments: ApPayment[]) {
    setBills(nextBills);
    setPayments(nextPayments);
    writeStoreCollection(store.id, 'ap_bills', nextBills);
    writeStoreCollection(store.id, 'ap_payments', nextPayments);
  }

  function applyPurchaseSourceToForm(sourceId: string) {
    const src = purchaseSources.find((p) => p.id === sourceId);
    if (!src) return;
    const alreadyPaid = Math.max(0, Number(src.total_amount || 0) - Number(src.remaining_amount || 0));
    setSupplierId(src.supplier_id);
    setSupplierName(src.supplier_name);
    setInvoiceNo(src.invoice_number);
    setPurchaseId(src.id);
    setGrnRef('');
    setPoRef(src.invoice_number);
    setApDate(src.purchase_date);
    setDueDate(addDaysIso(src.purchase_date, 30));
    setPpnRate('0');
    setPphRate('0');
    setDpAmount(String(alreadyPaid));
    setBillNotes(src.notes || `Penarikan data Pembelian ${src.invoice_number}`);
    setApItems([
      {
        id: `apitem-${Math.random().toString(36).slice(2, 9)}`,
        description: `Faktur Pembelian ${src.invoice_number} — ${src.supplier_name}`,
        quantity: 1,
        unit: 'faktur',
        unit_cost: Number(src.total_amount || 0),
        subtotal: Number(src.total_amount || 0),
        grn_ref: src.invoice_number,
      },
    ]);
  }

  // Kalkulasi live AP
  const calc = useMemo(() => {
    const subtotal = apItems.reduce(
      (s, it) => s + Math.max(0, Number(it.quantity || 0) * Number(it.unit_cost || 0)),
      0
    );
    const disc = Math.max(0, Number(discountAmount) || 0);
    const ret = Math.max(0, Number(returnAmount) || 0);
    const dp = Math.max(0, Number(dpAmount) || 0);
    const inst = Math.max(0, Number(installmentAmount) || 0);
    const dpp = Math.max(0, subtotal - disc - ret);
    const ppnPct = Math.max(0, Number(ppnRate) || 0);
    const ppnAmt = Math.round((dpp * ppnPct) / 100);
    const pphPct = Math.max(0, Number(pphRate) || 0);
    const pphAmt = Math.round((dpp * pphPct) / 100);
    const materai = Math.max(0, Number(stampDuty) || 0);
    const extra = Math.max(0, Number(extraCost) || 0);
    const totalAp = Math.max(0, dpp + ppnAmt - pphAmt - dp - inst + materai + extra);
    return { subtotal, disc, ret, dp, inst, dpp, ppnPct, ppnAmt, pphPct, pphAmt, materai, extra, totalAp };
  }, [
    apItems,
    discountAmount,
    returnAmount,
    dpAmount,
    installmentAmount,
    ppnRate,
    pphRate,
    stampDuty,
    extraCost,
  ]);

  // KPI Hutang
  const kpi = useMemo(() => {
    const active = bills.filter((b) => b.status !== 'voided');
    const totalAp = active.reduce((s, b) => s + Number(b.total_ap_amount || 0), 0);
    const totalPaid = active.reduce((s, b) => s + Number(b.paid_amount || 0), 0);
    const totalOutstanding = active.reduce((s, b) => s + Number(b.remaining_amount || 0), 0);
    const overdueBills = active.filter(
      (b) => Number(b.remaining_amount || 0) > 0 && diffDaysFromToday(b.due_date) > 0
    );
    const overdueAmount = overdueBills.reduce((s, b) => s + Number(b.remaining_amount || 0), 0);
    return {
      totalAp,
      totalPaid,
      totalOutstanding,
      overdueCount: overdueBills.length,
      overdueAmount,
    };
  }, [bills]);

  const supplierNames = useMemo(() => {
    const set = new Set<string>();
    for (const s of suppliers) set.add(s.name);
    for (const b of bills) if (b.supplier_name) set.add(b.supplier_name);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [suppliers, bills]);

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bills.filter((b) => {
      if (fromDate && b.ap_date < fromDate) return false;
      if (toDate && b.ap_date > toDate) return false;
      if (supplierFilter !== 'all' && b.supplier_name !== supplierFilter) return false;
      if (statusFilter === 'overdue') {
        if (b.status === 'voided' || b.remaining_amount <= 0 || diffDaysFromToday(b.due_date) <= 0) {
          return false;
        }
      } else if (statusFilter !== 'all' && b.status !== statusFilter) {
        return false;
      }
      if (
        q &&
        !b.ap_number.toLowerCase().includes(q) &&
        !b.invoice_number.toLowerCase().includes(q) &&
        !b.supplier_name.toLowerCase().includes(q) &&
        !(b.grn_reference ?? '').toLowerCase().includes(q) &&
        !(b.tax_invoice_number ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [bills, fromDate, toDate, supplierFilter, statusFilter, searchQuery]);

  // Outstanding bills untuk pembayaran supplier (Tab 2), urut paling lama jatuh tempo di atas
  const outstandingBills = useMemo(() => {
    const q = paySupplierFilter.trim().toLowerCase();
    return bills
      .filter((b) => b.status !== 'voided' && Number(b.remaining_amount || 0) > 0.01)
      .filter((b) => (!q ? true : b.supplier_name.toLowerCase().includes(q)))
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [bills, paySupplierFilter]);

  const paySummary = useMemo(() => {
    let totalBilledSelected = 0;
    let totalDeduction = 0;
    let totalPaid = 0;
    const allocations: ApPaymentAllocation[] = [];

    for (const bill of outstandingBills) {
      const st = payAllocs[bill.id];
      if (!st?.selected) continue;
      const paid = Math.max(0, Number(st.paid) || 0);
      const deduction = Math.max(0, Number(st.deduction) || 0);
      if (paid + deduction <= 0) continue;
      totalBilledSelected += Number(bill.remaining_amount || 0);
      totalDeduction += deduction;
      totalPaid += paid;
      allocations.push({
        ap_bill_id: bill.id,
        ap_number: bill.ap_number,
        invoice_number: bill.invoice_number,
        due_date: bill.due_date,
        bill_total: Number(bill.total_ap_amount || 0),
        previous_remaining: Number(bill.remaining_amount || 0),
        deduction_amount: deduction,
        paid_amount: paid,
      });
    }
    return { totalBilledSelected, totalDeduction, totalPaid, allocations };
  }, [outstandingBills, payAllocs]);

  const filteredPayments = useMemo(() => {
    const q = paySupplierFilter.trim().toLowerCase();
    return payments.filter((p) => {
      if (fromDate && p.payment_date < fromDate) return false;
      if (toDate && p.payment_date > toDate) return false;
      if (
        q &&
        !p.supplier_name.toLowerCase().includes(q) &&
        !p.payment_number.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [payments, fromDate, toDate, paySupplierFilter]);

  function handleUpdateApItem(
    index: number,
    patch: Partial<Pick<ApBillItem, 'description' | 'quantity' | 'unit' | 'unit_cost'>>
  ) {
    setApItems((prev) =>
      prev.map((it, idx) => {
        if (idx !== index) return it;
        const next = { ...it, ...patch };
        next.subtotal = Math.max(0, Number(next.quantity || 0) * Number(next.unit_cost || 0));
        return next;
      })
    );
  }

  async function handleCreateBill(e: React.FormEvent) {
    e.preventDefault();
    if (!supplierName.trim()) {
      setFeedback({ type: 'error', text: 'Nama supplier wajib dipilih atau diisi.' });
      return;
    }
    if (!invoiceNo.trim()) {
      setFeedback({ type: 'error', text: 'Nomor invoice supplier wajib diisi.' });
      return;
    }
    const validItems = apItems
      .filter((i) => i.description.trim() && i.quantity > 0 && i.unit_cost > 0)
      .map((i) => ({ ...i, subtotal: i.quantity * i.unit_cost }));
    if (validItems.length === 0 || calc.totalAp <= 0) {
      setFeedback({
        type: 'error',
        text: 'Tambahkan minimal 1 item barang dengan nilai hutang lebih dari Rp0.',
      });
      return;
    }

    const discAcc = discountAccountOptions.find((a) => a.id === discountAccountId);
    const nowIso = new Date().toISOString();
    const newBill: ApBill = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ap-${Date.now()}`,
      store_id: store.id,
      ap_number: generateDocNumber('AP', apDate),
      ap_date: apDate,
      due_date: dueDate,
      supplier_id: supplierId || null,
      supplier_name: supplierName.trim(),
      invoice_number: invoiceNo.trim(),
      tax_invoice_number: taxInvoiceNo.trim() || null,
      tax_invoice_date: taxInvoiceDate || null,
      grn_reference: grnRef.trim() || null,
      po_reference: poRef.trim() || null,
      purchase_id: purchaseId,
      document_checklist: checklist,
      notes: billNotes.trim() || null,
      items: validItems,
      subtotal: calc.subtotal,
      discount_amount: calc.disc,
      discount_account_id: calc.disc > 0 ? discAcc?.id ?? null : null,
      discount_account_label:
        calc.disc > 0 && discAcc ? `${discAcc.code} - ${discAcc.name}` : null,
      return_amount: calc.ret,
      down_payment_amount: calc.dp,
      installment_deduction: calc.inst,
      ppn_rate: calc.ppnPct,
      ppn_amount: calc.ppnAmt,
      pph_rate: calc.pphPct,
      pph_amount: calc.pphAmt,
      stamp_duty: calc.materai,
      extra_cost: calc.extra,
      total_ap_amount: calc.totalAp,
      paid_amount: 0,
      remaining_amount: calc.totalAp,
      status: 'open',
      created_by_email: userEmail,
      created_at: nowIso,
      updated_at: nowIso,
    };

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/finance/payables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'create_bill',
          bill: newBill,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        bill?: ApBill;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mencatat hutang A/P.' });
        return;
      }

      const saved = json.bill ?? newBill;
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        syncLocal([saved, ...bills], payments);
        // Sinkron status GRN di localStorage jika berasal dari GRN
        if (saved.grn_reference) {
          const localGrns = readStoreCollection<ProcurementReceipt>(
            store.id,
            'procurement_receipts',
            []
          );
          if (localGrns.length > 0) {
            const updatedGrns = localGrns.map((g) =>
              g.grn_number === saved.grn_reference
                ? { ...g, status: 'billed_ap' as const, ap_bill_number: saved.ap_number }
                : g
            );
            writeStoreCollection(store.id, 'procurement_receipts', updatedGrns);
            setReceipts(updatedGrns);
          }
        }
      } else {
        setBills((prev) => [saved, ...prev]);
        if (saved.grn_reference) {
          setReceipts((prev) =>
            prev.map((g) =>
              g.grn_number === saved.grn_reference
                ? { ...g, status: 'billed_ap', ap_bill_number: saved.ap_number }
                : g
            )
          );
        }
      }

      setShowBillForm(false);
      setInvoiceNo('');
      setTaxInvoiceNo('');
      setTaxInvoiceDate('');
      setGrnRef('');
      setPoRef('');
      setPurchaseId(null);
      setBillNotes('');
      setDiscountAmount('0');
      setReturnAmount('0');
      setDpAmount('0');
      setInstallmentAmount('0');
      setStampDuty('0');
      setExtraCost('0');
      setApItems([createEmptyApItem()]);
      setFeedback({
        type: 'success',
        text: `Hutang A/P ${saved.ap_number} (${saved.supplier_name}) sebesar ${formatRupiah(saved.total_ap_amount)} berhasil dicatat.`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Gangguan jaringan saat menyimpan hutang A/P.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleVoidBill(bill: ApBill) {
    if (bill.paid_amount > 0) {
      setFeedback({
        type: 'error',
        text: 'Hutang yang sudah dibayar sebagian/penuh harus dibatalkan pembayarannya terlebih dahulu.',
      });
      return;
    }
    if (!window.confirm(`Batalkan hutang A/P ${bill.ap_number} (${bill.supplier_name})?`)) return;

    setSaving(true);
    try {
      const res = await fetch('/api/finance/payables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'void_bill',
          bill_id: bill.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        grn_restored?: boolean;
        warning?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membatalkan hutang.' });
        return;
      }

      const nextBills = bills.map((b) =>
        b.id === bill.id ? { ...b, status: 'voided' as const, remaining_amount: 0 } : b
      );
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        syncLocal(nextBills, payments);
        if (bill.grn_reference) {
          const localGrns = readStoreCollection<ProcurementReceipt>(
            store.id,
            'procurement_receipts',
            []
          );
          if (localGrns.length > 0) {
            const restoredGrns = localGrns.map((g) =>
              g.grn_number === bill.grn_reference && g.status === 'billed_ap'
                ? { ...g, status: 'received' as const, ap_bill_number: null }
                : g
            );
            writeStoreCollection(store.id, 'procurement_receipts', restoredGrns);
            setReceipts(restoredGrns);
          }
        }
      } else {
        setBills(nextBills);
        if (bill.grn_reference) {
          setReceipts((prev) =>
            prev.map((g) =>
              g.grn_number === bill.grn_reference && g.status === 'billed_ap'
                ? { ...g, status: 'received' as const, ap_bill_number: null }
                : g
            )
          );
        }
      }
      const grnInfo = bill.grn_reference
        ? ` GRN ${bill.grn_reference} dipulihkan ke status siap ditagihkan ulang.`
        : '';
      const warnInfo = json.warning ? ` Catatan: ${json.warning}` : '';
      setFeedback({
        type: 'success',
        text: `Hutang ${bill.ap_number} dibatalkan.${grnInfo}${warnInfo}`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreatePayment(e: React.FormEvent) {
    e.preventDefault();
    if (paySummary.allocations.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Pilih minimal 1 tagihan hutang dan isi nominal pembayaran ke supplier.',
      });
      return;
    }

    const firstBill = outstandingBills.find(
      (b) => b.id === paySummary.allocations[0].ap_bill_id
    );
    const chosenAcc = cashAccountOptions.find((a) => a.id === payAccountId) ?? cashAccountOptions[0];
    const nowIso = new Date().toISOString();

    const history: ApApprovalStep[] =
      payInitialApproval === 'paid'
        ? [
            {
              step: 'Pengajuan Pembayaran Dibuat',
              actor: userEmail,
              status: 'done',
              timestamp: nowIso,
            },
            {
              step: 'Verifikasi Keuangan & Disetujui Owner',
              actor: userEmail,
              status: 'done',
              timestamp: nowIso,
              note: `Dibayarkan melalui ${chosenAcc?.name ?? 'Kas/Bank'}`,
            },
          ]
        : [
            {
              step: 'Pengajuan Pembayaran Dibuat',
              actor: userEmail,
              status: 'done',
              timestamp: nowIso,
              note: 'Menunggu persetujuan & eksekusi pembayaran',
            },
            {
              step: 'Persetujuan Keuangan / Owner',
              actor: 'Menunggu Otorisasi',
              status: 'pending',
              timestamp: nowIso,
            },
          ];

    const newPayment: ApPayment = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `app-${Date.now()}`,
      store_id: store.id,
      payment_number: generateDocNumber('PAY-AP', payDate),
      payment_date: payDate,
      supplier_id: firstBill?.supplier_id ?? null,
      supplier_name: paySupplierFilter.trim() || firstBill?.supplier_name || 'Supplier',
      account_id: chosenAcc?.id ?? '',
      account_label: chosenAcc ? `${chosenAcc.code} - ${chosenAcc.name}` : 'Kas / Bank',
      payment_type: payType,
      giro_or_transfer_no: giroNo.trim() || null,
      giro_or_transfer_date: giroDate || null,
      target_bank_name: targetBank.trim() || null,
      target_account_number: targetAccNo.trim() || null,
      target_account_holder: targetAccHolder.trim() || null,
      total_billed_selected: paySummary.totalBilledSelected,
      total_deduction: paySummary.totalDeduction,
      total_paid: paySummary.totalPaid,
      notes: payNotes.trim() || null,
      allocations: paySummary.allocations,
      approval_status: payInitialApproval,
      approval_history: history,
      created_by_email: userEmail,
      created_at: nowIso,
    };

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/finance/payables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'create_payment',
          payment: newPayment,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        payment?: ApPayment;
        synced_purchase_count?: number;
        warning?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menyimpan pembayaran hutang.' });
        return;
      }

      const savedPay = json.payment ?? newPayment;
      let nextBills = bills;
      if (savedPay.approval_status === 'paid') {
        const allocMap = new Map(savedPay.allocations.map((a) => [a.ap_bill_id, a]));
        nextBills = bills.map((b) => {
          const alloc = allocMap.get(b.id);
          if (!alloc) return b;
          const settled = alloc.paid_amount + alloc.deduction_amount;
          const nextPaid = Math.min(Number(b.total_ap_amount || 0), Number(b.paid_amount || 0) + settled);
          const nextRemaining = Math.max(0, Number(b.total_ap_amount || 0) - nextPaid);
          return {
            ...b,
            paid_amount: nextPaid,
            remaining_amount: nextRemaining,
            status:
              nextRemaining <= 0.01
                ? ('paid' as const)
                : nextPaid > 0
                  ? ('partial' as const)
                  : ('open' as const),
          };
        });
      }

      const nextPayments = [savedPay, ...payments];
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        syncLocal(nextBills, nextPayments);
      } else {
        setBills(nextBills);
        setPayments(nextPayments);
      }

      setPayAllocs({});
      setGiroNo('');
      setGiroDate('');
      setPayNotes('');
      const syncPurchaseInfo =
        (json.synced_purchase_count ?? 0) > 0
          ? ` ${json.synced_purchase_count} nota Pembelian ikut diperbarui.`
          : '';
      const warnText = json.warning ? ` Catatan: ${json.warning}` : '';
      setFeedback({
        type: 'success',
        text:
          savedPay.approval_status === 'paid'
            ? `Pembayaran ${savedPay.payment_number} sebesar ${formatRupiah(savedPay.total_paid)} telah dicatat & terjurnal otomatis.${syncPurchaseInfo}${warnText}`
            : `Pengajuan pembayaran ${savedPay.payment_number} dibuat dan menunggu approval.`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Gangguan jaringan saat menyimpan pembayaran hutang.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleApprovePayment(pay: ApPayment) {
    setSaving(true);
    try {
      const res = await fetch('/api/finance/payables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'approve_payment',
          payment_id: pay.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menyetujui pembayaran.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const nextHistory: ApApprovalStep[] = [
        ...pay.approval_history.filter((s) => s.status !== 'pending'),
        {
          step: 'Disetujui & Dibayar ke Supplier',
          actor: userEmail,
          status: 'done',
          timestamp: nowIso,
          note: 'Otorisasi pembayaran selesai',
        },
      ];

      const allocMap = new Map(pay.allocations.map((a) => [a.ap_bill_id, a]));
      const nextBills = bills.map((b) => {
        const alloc = allocMap.get(b.id);
        if (!alloc) return b;
        const settled = alloc.paid_amount + alloc.deduction_amount;
        const nextPaid = Math.min(Number(b.total_ap_amount || 0), Number(b.paid_amount || 0) + settled);
        const nextRemaining = Math.max(0, Number(b.total_ap_amount || 0) - nextPaid);
        return {
          ...b,
          paid_amount: nextPaid,
          remaining_amount: nextRemaining,
          status:
            nextRemaining <= 0.01
              ? ('paid' as const)
              : nextPaid > 0
                ? ('partial' as const)
                : ('open' as const),
        };
      });
      const nextPayments = payments.map((p) =>
        p.id === pay.id
          ? { ...p, approval_status: 'paid' as const, approval_history: nextHistory }
          : p
      );

      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        syncLocal(nextBills, nextPayments);
      } else {
        setBills(nextBills);
        setPayments(nextPayments);
      }
      if (viewingPayment?.id === pay.id) {
        setViewingPayment({
          ...pay,
          approval_status: 'paid',
          approval_history: nextHistory,
        });
      }
      setFeedback({
        type: 'success',
        text: `Pembayaran ${pay.payment_number} disetujui & saldo hutang supplier telah diperbarui.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVoidPayment(pay: ApPayment) {
    const reason = window.prompt(
      `Alasan pembatalan pembayaran hutang ${pay.payment_number}:`,
      'Koreksi nominal / rekening transfer'
    );
    if (reason === null) return;

    setSaving(true);
    try {
      const res = await fetch('/api/finance/payables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'void_payment',
          payment_id: pay.id,
          reason: reason.trim() || 'Dibatalkan pengguna',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        warning?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membatalkan pembayaran.' });
        return;
      }

      let nextBills = bills;
      if (pay.approval_status === 'paid') {
        const allocMap = new Map(pay.allocations.map((a) => [a.ap_bill_id, a]));
        nextBills = bills.map((b) => {
          const alloc = allocMap.get(b.id);
          if (!alloc) return b;
          const reverted = alloc.paid_amount + alloc.deduction_amount;
          const nextPaid = Math.max(0, Number(b.paid_amount || 0) - reverted);
          const nextRemaining = Math.max(0, Number(b.total_ap_amount || 0) - nextPaid);
          return {
            ...b,
            paid_amount: nextPaid,
            remaining_amount: nextRemaining,
            status:
              nextRemaining <= 0.01
                ? ('paid' as const)
                : nextPaid > 0
                  ? ('partial' as const)
                  : ('open' as const),
          };
        });
      }

      const nextPayments = payments.map((p) =>
        p.id === pay.id
          ? {
              ...p,
              approval_status: 'voided' as const,
              approval_history: [
                ...p.approval_history,
                {
                  step: 'Pembayaran Dibatalkan (Void)',
                  actor: userEmail,
                  status: 'voided' as const,
                  timestamp: new Date().toISOString(),
                  note: reason.trim() || 'Dibatalkan',
                },
              ],
            }
          : p
      );

      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        syncLocal(nextBills, nextPayments);
      } else {
        setBills(nextBills);
        setPayments(nextPayments);
      }
      setFeedback({
        type: 'success',
        text: json.warning
          ? `Pembayaran ${pay.payment_number} dibatalkan. ${json.warning}`
          : `Pembayaran ${pay.payment_number} dibatalkan & jurnal otomatis telah di-void.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      if (activeTab === 'bills') {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `daftar-hutang-ap-${fromDate}_sd_${toDate}.xlsx`,
          sheets: [
            {
              name: 'Daftar Hutang AP',
              title: `${store.name} — Daftar Hutang Pembelian (A/P Purchasing)`,
              meta: [{ label: 'Periode', value: `${fromDate} s/d ${toDate}` }],
              columns: [
                { header: 'No. AP', key: 'ap', width: 18 },
                { header: 'Tgl AP', key: 'tgl', width: 13, align: 'center' },
                { header: 'Jatuh Tempo', key: 'tempo', width: 13, align: 'center' },
                { header: 'Supplier', key: 'supplier', width: 24 },
                { header: 'No. Invoice', key: 'inv', width: 18 },
                { header: 'Faktur Pajak', key: 'fp', width: 20 },
                { header: 'Ref GRN / PO', key: 'ref', width: 18 },
                { header: 'Subtotal', key: 'sub', width: 16, align: 'right', numFmt: '#,##0' },
                { header: 'Diskon', key: 'disc', width: 14, align: 'right', numFmt: '#,##0' },
                { header: 'PPN', key: 'ppn', width: 14, align: 'right', numFmt: '#,##0' },
                { header: 'PPh', key: 'pph', width: 14, align: 'right', numFmt: '#,##0' },
                { header: 'Total Hutang', key: 'total', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Sisa Hutang', key: 'sisa', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Status', key: 'status', width: 12, align: 'center' },
              ],
              rows: filteredBills.map((b) => ({
                ap: b.ap_number,
                tgl: b.ap_date,
                tempo: b.due_date,
                supplier: b.supplier_name,
                inv: b.invoice_number,
                fp: b.tax_invoice_number || '-',
                ref: [b.grn_reference, b.po_reference].filter(Boolean).join(' / ') || '-',
                sub: Number(b.subtotal || 0),
                disc: Number(b.discount_amount || 0),
                ppn: Number(b.ppn_amount || 0),
                pph: Number(b.pph_amount || 0),
                total: Number(b.total_ap_amount || 0),
                sisa: Number(b.remaining_amount || 0),
                status: b.status.toUpperCase(),
              })),
              summaryRows: [
                {
                  accent: 'total',
                  values: {
                    ap: 'TOTAL',
                    supplier: `${filteredBills.length} faktur A/P`,
                    total: filteredBills.reduce((s, b) => s + Number(b.total_ap_amount || 0), 0),
                    sisa: filteredBills.reduce((s, b) => s + Number(b.remaining_amount || 0), 0),
                  },
                },
              ],
            },
          ],
        });
      } else {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `pembayaran-hutang-supplier-${fromDate}_sd_${toDate}.xlsx`,
          sheets: [
            {
              name: 'Pembayaran Hutang',
              title: `${store.name} — Daftar Pembayaran Hutang ke Supplier`,
              meta: [{ label: 'Periode', value: `${fromDate} s/d ${toDate}` }],
              columns: [
                { header: 'No. Pembayaran', key: 'no', width: 20 },
                { header: 'Tanggal', key: 'tgl', width: 13, align: 'center' },
                { header: 'Supplier', key: 'supplier', width: 24 },
                { header: 'Akun Kas/Bank', key: 'akun', width: 24 },
                { header: 'Tipe', key: 'tipe', width: 14, align: 'center' },
                { header: 'No. Giro/Transfer', key: 'giro', width: 20 },
                { header: 'Rekening Tujuan', key: 'rek', width: 28 },
                { header: 'Total Tagihan', key: 'billed', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Potongan', key: 'pot', width: 15, align: 'right', numFmt: '#,##0' },
                { header: 'Total Bayar', key: 'paid', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Approval', key: 'status', width: 14, align: 'center' },
              ],
              rows: filteredPayments.map((p) => ({
                no: p.payment_number,
                tgl: p.payment_date,
                supplier: p.supplier_name,
                akun: p.account_label,
                tipe: p.payment_type.toUpperCase(),
                giro: p.giro_or_transfer_no || '-',
                rek:
                  [p.target_bank_name, p.target_account_number, p.target_account_holder]
                    .filter(Boolean)
                    .join(' · ') || '-',
                billed: Number(p.total_billed_selected || 0),
                pot: Number(p.total_deduction || 0),
                paid: Number(p.total_paid || 0),
                status: p.approval_status.toUpperCase(),
              })),
              summaryRows: [
                {
                  accent: 'total',
                  values: {
                    no: 'TOTAL DIBAYAR',
                    pot: filteredPayments
                      .filter((p) => p.approval_status !== 'voided')
                      .reduce((s, p) => s + Number(p.total_deduction || 0), 0),
                    paid: filteredPayments
                      .filter((p) => p.approval_status !== 'voided')
                      .reduce((s, p) => s + Number(p.total_paid || 0), 0),
                  },
                },
              ],
            },
          ],
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor Excel.',
      });
    } finally {
      setExporting(false);
    }
  }

  const unbilledGrns = useMemo(
    () => receipts.filter((r) => r.status === 'received'),
    [receipts]
  );

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">
              Modul Hutang (A/P) &amp; Pembayaran Supplier
            </h1>
            {storageMode === 'local_fallback' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                <Database className="h-3 w-3" />
                Penyimpanan Lokal (Jalankan migrasi 019 untuk sinkron DB)
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Pencatatan hutang pembelian (A/P) terhubung dengan GRN/PO, faktur pajak, PPN/PPh, serta
            pembayaran supplier berjenjang.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-600" />
            Cetak A4
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('bills');
              setShowBillForm(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Catat Hutang (A/P)
          </button>
        </div>
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm print:hidden ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Total Hutang Tercatat</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
            {formatRupiah(kpi.totalAp)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {bills.filter((b) => b.status !== 'voided').length} faktur A/P aktif
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Sudah Dibayarkan</p>
          <p className="mt-1.5 text-lg font-bold text-emerald-700 tabular-nums">
            {formatRupiah(kpi.totalPaid)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {payments.filter((p) => p.approval_status === 'paid').length} pembayaran selesai
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Sisa Hutang (Outstanding)</p>
          <p className="mt-1.5 text-lg font-bold text-amber-700 tabular-nums">
            {formatRupiah(kpi.totalOutstanding)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Kewajiban berjalan ke supplier</p>
        </div>
        <div
          className={`rounded-2xl border p-4 shadow-2xs ${
            kpi.overdueCount > 0 ? 'border-red-200 bg-red-50/40' : 'border-slate-200 bg-white'
          }`}
        >
          <p className="text-xs font-medium text-slate-600">Hutang Jatuh Tempo (Overdue)</p>
          <p
            className={`mt-1.5 text-lg font-bold tabular-nums ${
              kpi.overdueCount > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {formatRupiah(kpi.overdueAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-red-700/80 font-medium">
            {kpi.overdueCount} tagihan melewati jatuh tempo
          </p>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('bills')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'bills'
              ? 'bg-emerald-600 text-white shadow-2xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          1. Daftar &amp; Form Hutang (A/P Purchasing)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('payments')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'payments'
              ? 'bg-emerald-600 text-white shadow-2xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <CreditCard className="h-3.5 w-3.5" />
          2. Pembayaran Hutang ke Supplier
          {kpi.overdueCount > 0 && (
            <span className="ml-1 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
              {kpi.overdueCount} Jatuh Tempo
            </span>
          )}
        </button>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: DAFTAR & FORM HUTANG (A/P PURCHASING)                        */}
      {/* =================================================================== */}
      {activeTab === 'bills' && (
        <div className="space-y-4">
          {/* Form Input Hutang A/P Lengkap */}
          {showBillForm && (
            <form
              onSubmit={handleCreateBill}
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Form Input Hutang Pembelian (A/P Purchasing)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tarik data dari Penerimaan Barang (GRN) / PO atau isi manual lengkap dengan
                    faktur pajak, diskon (CoA), retur, DP, PPN, PPh, materai, &amp; biaya tambahan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBillForm(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Penarikan Data GRN / PO / Pembelian */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3">
                <div>
                  <label className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-900 mb-1">
                    <PackageCheck className="h-3.5 w-3.5 text-emerald-700" />
                    Tarik dari Penerimaan Barang (GRN Pengadaan Hulu)
                  </label>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const target = receipts.find((r) => r.grn_number === e.target.value);
                      if (target) applyGrnToForm(target);
                      e.target.value = '';
                    }}
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs text-slate-800"
                  >
                    <option value="">
                      {unbilledGrns.length > 0
                        ? `Pilih GRN (${unbilledGrns.length} siap dibuat A/P)...`
                        : 'Belum ada GRN baru dari Pengadaan Hulu'}
                    </option>
                    {unbilledGrns.map((g) => (
                      <option key={g.id} value={g.grn_number}>
                        {g.grn_number} — {g.supplier_name} ({formatRupiah(g.total_amount)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Atau Tarik dari Riwayat Pembelian (Purchases)
                  </label>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        applyPurchaseSourceToForm(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800"
                  >
                    <option value="">Pilih faktur dari menu Pembelian...</option>
                    {purchaseSources.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.invoice_number} — {p.supplier_name} ({formatRupiah(p.total_amount)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Header Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal A/P *
                  </label>
                  <input
                    type="date"
                    required
                    value={apDate}
                    onChange={(e) => setApDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="lg:col-span-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">Jatuh Tempo *</label>
                    <div className="flex gap-1">
                      {[14, 30, 45].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDueDate(addDaysIso(apDate, d))}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          +{d}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    min={apDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Invoice Supplier *
                  </label>
                  <input
                    type="text"
                    required
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value)}
                    placeholder="INV-SUP-001"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier *
                  </label>
                  <input
                    type="text"
                    required
                    list="ap-suppliers-datalist"
                    value={supplierName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSupplierName(val);
                      const found = suppliers.find(
                        (s) => s.name.toLowerCase() === val.trim().toLowerCase()
                      );
                      setSupplierId(found?.id ?? '');
                    }}
                    placeholder="Pilih / ketik nama supplier..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <datalist id="ap-suppliers-datalist">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>

                <div className="lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Faktur Pajak
                  </label>
                  <input
                    type="text"
                    value={taxInvoiceNo}
                    onChange={(e) => setTaxInvoiceNo(e.target.value)}
                    placeholder="010.000-26.00000001"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tgl Faktur Pajak
                  </label>
                  <input
                    type="date"
                    value={taxInvoiceDate}
                    onChange={(e) => setTaxInvoiceDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ref. GRN
                  </label>
                  <input
                    type="text"
                    value={grnRef}
                    onChange={(e) => setGrnRef(e.target.value)}
                    placeholder="GRN-..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ref. PO / SP
                  </label>
                  <input
                    type="text"
                    value={poRef}
                    onChange={(e) => setPoRef(e.target.value)}
                    placeholder="PO-..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan
                  </label>
                  <input
                    type="text"
                    value={billNotes}
                    onChange={(e) => setBillNotes(e.target.value)}
                    placeholder="Catatan pembelian / termin..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Kelengkapan Dokumen */}
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1.5">
                  Kelengkapan Dokumen Supplier
                </p>
                <div className="flex flex-wrap gap-2">
                  {AP_DOC_CHECKLIST.map((doc) => {
                    const checked = checklist.includes(doc);
                    return (
                      <label
                        key={doc}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                          checked
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setChecklist((prev) =>
                              prev.includes(doc) ? prev.filter((d) => d !== doc) : [...prev, doc]
                            )
                          }
                          className="accent-emerald-600"
                        />
                        {doc}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Tabel Rincian Barang */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">
                    Rincian Barang / Penerimaan (GRN)
                  </p>
                  <button
                    type="button"
                    onClick={() => setApItems((prev) => [...prev, createEmptyApItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Item
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2">Nama Barang / Deskripsi</th>
                        <th className="px-2 py-2 w-20 text-right">Qty</th>
                        <th className="px-2 py-2 w-24">Satuan</th>
                        <th className="px-2 py-2 w-36 text-right">Harga Beli (Rp)</th>
                        <th className="px-3 py-2 w-32 text-right">Subtotal</th>
                        <th className="px-2 py-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {apItems.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.description}
                              onChange={(e) =>
                                handleUpdateApItem(idx, { description: e.target.value })
                              }
                              placeholder="Nama bahan baku / produk..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              value={it.quantity}
                              onChange={(e) =>
                                handleUpdateApItem(idx, { quantity: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) => handleUpdateApItem(idx, { unit: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.unit_cost}
                              onChange={(e) =>
                                handleUpdateApItem(idx, { unit_cost: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                            {formatRupiah(it.quantity * it.unit_cost)}
                          </td>
                          <td className="p-2 text-center">
                            {apItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setApItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Kalkulasi Rinci: Diskon + Akun, Retur, DP, Cicilan, PPN, PPh, Materai, Biaya Tambahan */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Diskon (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2 md:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Akun Diskon (CoA)
                    </label>
                    <select
                      value={discountAccountId}
                      onChange={(e) => setDiscountAccountId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {discountAccountOptions.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.code} - {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Retur Pembelian (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={returnAmount}
                      onChange={(e) => setReturnAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Uang Muka / DP (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={dpAmount}
                      onChange={(e) => setDpAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Potongan Cicilan (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={installmentAmount}
                      onChange={(e) => setInstallmentAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-600">PPN (%)</label>
                      <div className="flex gap-1">
                        {[0, 11].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setPpnRate(String(r))}
                            className="rounded bg-white border border-slate-200 px-1 text-[10px] font-semibold text-slate-600"
                          >
                            {r}%
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={ppnRate}
                      onChange={(e) => setPpnRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      PPh Dipotong (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={pphRate}
                      onChange={(e) => setPphRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-600">Materai (Rp)</label>
                      <button
                        type="button"
                        onClick={() => setStampDuty('10000')}
                        className="text-[10px] font-semibold text-emerald-700 hover:underline"
                      >
                        10rb
                      </button>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={stampDuty}
                      onChange={(e) => setStampDuty(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Biaya Tambahan / Ongkir (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={extraCost}
                      onChange={(e) => setExtraCost(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                </div>

                {/* Live Summary */}
                <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Subtotal Barang</span>
                    <span className="font-semibold tabular-nums">{formatRupiah(calc.subtotal)}</span>
                  </div>
                  {calc.disc > 0 && (
                    <div className="flex justify-between text-red-600">
                      <span>Diskon</span>
                      <span className="tabular-nums">-{formatRupiah(calc.disc)}</span>
                    </div>
                  )}
                  {calc.ret > 0 && (
                    <div className="flex justify-between text-red-600">
                      <span>Retur</span>
                      <span className="tabular-nums">-{formatRupiah(calc.ret)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-700">
                    <span>PPN ({calc.ppnPct}%)</span>
                    <span className="tabular-nums">+{formatRupiah(calc.ppnAmt)}</span>
                  </div>
                  {calc.pphAmt > 0 && (
                    <div className="flex justify-between text-red-600">
                      <span>PPh ({calc.pphPct}%)</span>
                      <span className="tabular-nums">-{formatRupiah(calc.pphAmt)}</span>
                    </div>
                  )}
                  {calc.dp + calc.inst > 0 && (
                    <div className="flex justify-between text-red-600">
                      <span>DP &amp; Cicilan</span>
                      <span className="tabular-nums">-{formatRupiah(calc.dp + calc.inst)}</span>
                    </div>
                  )}
                  {calc.materai + calc.extra > 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>Materai &amp; Biaya Lain</span>
                      <span className="tabular-nums">
                        +{formatRupiah(calc.materai + calc.extra)}
                      </span>
                    </div>
                  )}
                  <div className="border-t border-slate-200 pt-2 mt-2 flex items-center justify-between">
                    <span className="font-bold text-slate-900">Total Hutang (Net A/P)</span>
                    <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                      {formatRupiah(calc.totalAp)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBillForm(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Simpan Hutang A/P
                </button>
              </div>
            </form>
          )}

          {/* Filter Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 print:hidden">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Dari Tgl</label>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Sampai Tgl
              </label>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Supplier</label>
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="all">Semua Supplier</option>
                {supplierNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="all">Semua</option>
                <option value="overdue">Jatuh Tempo</option>
                <option value="open">Belum Lunas</option>
                <option value="partial">Sebagian</option>
                <option value="paid">Lunas</option>
                <option value="voided">Dibatalkan</option>
              </select>
            </div>
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Cari</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="No. AP, Invoice, Faktur Pajak, GRN..."
                  className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Printable Daftar Hutang A/P */}
          <div id="printable-ap-report" className="space-y-4">
            <PrintDocumentHeader title="Daftar Hutang Pembelian (A/P Purchasing)" store={store}>
              <p>
                Periode:{' '}
                <strong>
                  {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                  {formatDateID(`${toDate}T00:00:00+07:00`)}
                </strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:border-slate-300 print:shadow-none">
              {filteredBills.length === 0 ? (
                <div className="p-10 text-center">
                  <FileSpreadsheet className="mx-auto h-10 w-10 text-slate-300" />
                  <h3 className="mt-3 text-sm font-bold text-slate-800">
                    Belum Ada Hutang A/P Tercatat
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Klik &ldquo;Catat Hutang (A/P)&rdquo; atau tarik data dari Penerimaan Barang
                    (GRN) pada modul Pengadaan Hulu.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 font-semibold text-slate-600">
                        <th className="px-4 py-3">No. A/P &amp; Tgl</th>
                        <th className="px-3 py-3">Supplier &amp; Invoice</th>
                        <th className="px-3 py-3">Jatuh Tempo</th>
                        <th className="px-3 py-3">GRN / PO &amp; Pajak</th>
                        <th className="px-3 py-3 text-right">Total A/P</th>
                        <th className="px-3 py-3 text-right">Sisa Hutang</th>
                        <th className="px-4 py-3 text-right print:hidden">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredBills.map((b) => {
                        const overdueDays = diffDaysFromToday(b.due_date);
                        const isOverdue =
                          b.status !== 'voided' && b.remaining_amount > 0 && overdueDays > 0;
                        return (
                          <tr
                            key={b.id}
                            className={
                              isOverdue
                                ? 'bg-red-50/30 hover:bg-red-50/50'
                                : 'hover:bg-slate-50/60'
                            }
                          >
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-mono font-bold text-slate-900">{b.ap_number}</p>
                              <p className="text-[11px] text-slate-500">
                                {formatDateShortID(b.ap_date)}
                              </p>
                            </td>
                            <td className="px-3 py-3">
                              <p className="font-semibold text-slate-900">{b.supplier_name}</p>
                              <p className="text-[11px] text-slate-500 font-mono">
                                Inv: {b.invoice_number}
                              </p>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <p className="font-medium text-slate-800">
                                {formatDateShortID(b.due_date)}
                              </p>
                              {isOverdue ? (
                                <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-red-100 border border-red-200 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                  <AlertTriangle className="h-3 w-3" />
                                  JATUH TEMPO ({overdueDays} hr)
                                </span>
                              ) : b.status === 'paid' ? (
                                <span className="mt-0.5 inline-flex rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  Lunas
                                </span>
                              ) : b.status === 'voided' ? (
                                <span className="mt-0.5 inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                                  Void
                                </span>
                              ) : (
                                <span className="mt-0.5 inline-flex rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] text-sky-700">
                                  Sisa {Math.max(0, Math.abs(overdueDays))} hari
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-[11px] text-slate-600">
                              <p className="font-mono">
                                {[b.grn_reference, b.po_reference].filter(Boolean).join(' · ') ||
                                  '-'}
                              </p>
                              {b.tax_invoice_number && (
                                <p className="text-slate-400">FP: {b.tax_invoice_number}</p>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                              {formatRupiah(b.total_ap_amount)}
                            </td>
                            <td className="px-3 py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatRupiah(b.remaining_amount)}
                            </td>
                            <td className="px-4 py-3 print:hidden">
                              <div className="flex items-center justify-end gap-1.5">
                                {b.status !== 'voided' && b.remaining_amount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPaySupplierFilter(b.supplier_name);
                                      setPayAllocs({
                                        [b.id]: {
                                          selected: true,
                                          paid: String(b.remaining_amount),
                                          deduction: '0',
                                        },
                                      });
                                      setActiveTab('payments');
                                    }}
                                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                  >
                                    Bayar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setViewingBill(b)}
                                  className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Rincian
                                </button>
                                {b.status !== 'voided' && b.paid_amount === 0 && (
                                  <button
                                    type="button"
                                    onClick={() => void handleVoidBill(b)}
                                    className="rounded-lg border border-red-200 p-1 text-red-600 hover:bg-red-50"
                                    title="Batalkan A/P"
                                  >
                                    <Ban className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <PrintDocumentFooter store={store} />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: DAFTAR & FORM PEMBAYARAN HUTANG KE SUPPLIER                  */}
      {/* =================================================================== */}
      {activeTab === 'payments' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreatePayment}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Form Pembayaran Hutang ke Supplier
                </h2>
                <p className="text-xs text-slate-500">
                  Pilih supplier, akun kas/bank, info giro/transfer &amp; rekening tujuan, lalu pilih
                  tagihan outstanding (yang jatuh tempo ditandai merah).
                </p>
              </div>
              <span className="text-xs font-semibold text-amber-700">
                {outstandingBills.length} tagihan A/P belum lunas
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tgl Pembayaran *
                </label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Supplier
                </label>
                <input
                  type="text"
                  list="ap-pay-supplier-list"
                  value={paySupplierFilter}
                  onChange={(e) => setPaySupplierFilter(e.target.value)}
                  placeholder="Semua / pilih supplier..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="ap-pay-supplier-list">
                  {supplierNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Akun Kas / Bank Pembayar *
                </label>
                <select
                  value={payAccountId}
                  onChange={(e) => setPayAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {cashAccountOptions.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} - {acc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tipe Pembayaran
                </label>
                <select
                  value={payType}
                  onChange={(e) => setPayType(e.target.value as ApPaymentType)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="transfer">Transfer Bank</option>
                  <option value="giro">Giro / Cek</option>
                  <option value="cash">Tunai</option>
                  <option value="virtual_account">Virtual Account</option>
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Alur Approval
                </label>
                <select
                  value={payInitialApproval}
                  onChange={(e) => setPayInitialApproval(e.target.value as 'paid' | 'pending')}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="paid">Langsung Setujui &amp; Bayar</option>
                  <option value="pending">Ajukan Approval Dulu</option>
                </select>
              </div>

              <div className="lg:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. Giro / Referensi Transfer
                </label>
                <input
                  type="text"
                  value={giroNo}
                  onChange={(e) => setGiroNo(e.target.value)}
                  placeholder="BG-00123 / TRF-..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tgl Giro / Transfer
                </label>
                <input
                  type="date"
                  value={giroDate}
                  onChange={(e) => setGiroDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Bank Tujuan Supplier
                </label>
                <input
                  type="text"
                  value={targetBank}
                  onChange={(e) => setTargetBank(e.target.value)}
                  placeholder="BCA / Mandiri / BRI"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. Rekening Tujuan
                </label>
                <input
                  type="text"
                  value={targetAccNo}
                  onChange={(e) => setTargetAccNo(e.target.value)}
                  placeholder="1234567890"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Atas Nama Rekening
                </label>
                <input
                  type="text"
                  value={targetAccHolder}
                  onChange={(e) => setTargetAccHolder(e.target.value)}
                  placeholder="PT Supplier Utama"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Daftar Tagihan Outstanding dengan Penanda Jatuh Tempo Jelas */}
            {outstandingBills.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Tidak ada tagihan hutang (outstanding) untuk supplier ini.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="px-3 py-2.5 w-10 text-center">Pilih</th>
                      <th className="px-3 py-2.5">No. AP / Invoice &amp; Supplier</th>
                      <th className="px-3 py-2.5">Jatuh Tempo</th>
                      <th className="px-3 py-2.5 text-right">Sisa Hutang</th>
                      <th className="px-3 py-2.5 w-32 text-right">Potongan (Rp)</th>
                      <th className="px-3 py-2.5 w-40 text-right">Nominal Bayar (Rp)</th>
                      <th className="px-3 py-2.5 w-20 text-center">Cepat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {outstandingBills.map((bill) => {
                      const st = payAllocs[bill.id] ?? {
                        selected: false,
                        paid: '',
                        deduction: '0',
                      };
                      const overdueDays = diffDaysFromToday(bill.due_date);
                      const isOverdue = overdueDays > 0;
                      return (
                        <tr
                          key={bill.id}
                          className={
                            st.selected
                              ? 'bg-emerald-50/40'
                              : isOverdue
                                ? 'bg-red-50/40 hover:bg-red-50/60'
                                : 'hover:bg-slate-50/60'
                          }
                        >
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={st.selected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setPayAllocs((prev) => ({
                                  ...prev,
                                  [bill.id]: {
                                    selected: checked,
                                    paid: checked ? st.paid || String(bill.remaining_amount) : '',
                                    deduction: st.deduction || '0',
                                  },
                                }));
                              }}
                              className="h-4 w-4 accent-emerald-600"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-mono font-bold text-slate-900">
                              {bill.ap_number}{' '}
                              <span className="font-normal text-slate-500">
                                ({bill.invoice_number})
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-600">{bill.supplier_name}</p>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <p
                              className={
                                isOverdue ? 'font-bold text-red-700' : 'font-medium text-slate-700'
                              }
                            >
                              {formatDateShortID(bill.due_date)}
                            </p>
                            {isOverdue ? (
                              <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                JATUH TEMPO · Lewat {overdueDays} hr
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500">
                                Sisa {Math.abs(overdueDays)} hari
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(bill.remaining_amount)}
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min={0}
                              max={bill.remaining_amount}
                              value={st.deduction}
                              onChange={(e) =>
                                setPayAllocs((prev) => ({
                                  ...prev,
                                  [bill.id]: {
                                    selected: true,
                                    paid: st.paid,
                                    deduction: e.target.value,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min={0}
                              max={bill.remaining_amount}
                              value={st.paid}
                              onChange={(e) =>
                                setPayAllocs((prev) => ({
                                  ...prev,
                                  [bill.id]: {
                                    selected: true,
                                    paid: e.target.value,
                                    deduction: st.deduction || '0',
                                  },
                                }))
                              }
                              placeholder="0"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-semibold tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setPayAllocs((prev) => ({
                                  ...prev,
                                  [bill.id]: {
                                    selected: true,
                                    paid: String(bill.remaining_amount),
                                    deduction: '0',
                                  },
                                }))
                              }
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              Lunasi
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Total Tagihan vs Total Bayar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t border-slate-100 pt-3">
              <div className="flex-1 max-w-md">
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Catatan pembayaran supplier (opsional)..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="grid grid-cols-3 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2 text-right text-xs">
                  <div>
                    <p className="text-[10px] text-slate-500">Total Tagihan Dipilih</p>
                    <p className="font-bold text-slate-800 tabular-nums">
                      {formatRupiah(paySummary.totalBilledSelected)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">Total Potongan</p>
                    <p className="font-bold text-amber-700 tabular-nums">
                      {formatRupiah(paySummary.totalDeduction)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">Total Bayar</p>
                    <p className="text-sm font-extrabold text-emerald-700 tabular-nums">
                      {formatRupiah(paySummary.totalPaid)}
                    </p>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving || paySummary.allocations.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {payInitialApproval === 'paid' ? 'Simpan Pembayaran' : 'Ajukan Approval'}
                </button>
              </div>
            </div>
          </form>

          {/* Daftar Riwayat Pembayaran Hutang & Approval (Printable) */}
          <div id="printable-ap-payments" className="space-y-4">
            <PrintDocumentHeader title="Daftar Pembayaran Hutang Supplier (A/P)" store={store}>
              <p>
                Periode:{' '}
                <strong>
                  {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                  {formatDateID(`${toDate}T00:00:00+07:00`)}
                </strong>{' '}
                &middot; Total Transaksi: <strong>{filteredPayments.length}</strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3 flex items-center justify-between print:border-slate-300">
                <h3 className="text-sm font-bold text-slate-900">
                  Daftar Pembayaran Hutang &amp; Riwayat Approval
                </h3>
                <span className="text-xs text-slate-500">{filteredPayments.length} transaksi</span>
              </div>

              {filteredPayments.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada pembayaran hutang tercatat pada periode ini.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-2.5">No. Pembayaran &amp; Tgl</th>
                        <th className="px-3 py-2.5">Supplier &amp; Rekening</th>
                        <th className="px-3 py-2.5">Akun &amp; Giro/Transfer</th>
                        <th className="px-3 py-2.5 text-right">Total Bayar</th>
                        <th className="px-3 py-2.5 text-center">Status Approval</th>
                        <th className="px-4 py-2.5 text-right print:hidden">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {filteredPayments.map((pay) => (
                        <tr
                          key={pay.id}
                          className={`break-inside-avoid ${
                            pay.approval_status === 'voided' ? 'opacity-60 bg-slate-50' : ''
                          }`}
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-slate-900">{pay.payment_number}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShortID(pay.payment_date)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">{pay.supplier_name}</p>
                            <p className="text-[11px] text-slate-500">
                              {[pay.target_bank_name, pay.target_account_number]
                                .filter(Boolean)
                                .join(' · ') || 'Rekening standar'}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-medium text-slate-800">{pay.account_label}</p>
                            <p className="text-[11px] text-slate-500 uppercase">
                              {pay.payment_type}
                              {pay.giro_or_transfer_no ? ` · ${pay.giro_or_transfer_no}` : ''}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-right font-bold text-emerald-700 print:text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(pay.total_paid)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                pay.approval_status === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : pay.approval_status === 'pending'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-red-100 text-red-700'
                              }`}
                            >
                              {pay.approval_status === 'paid'
                                ? 'Disetujui / Dibayar'
                                : pay.approval_status === 'pending'
                                  ? 'Menunggu Approval'
                                  : 'Void'}
                            </span>
                          </td>
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5">
                              {pay.approval_status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => void handleApprovePayment(pay)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  <Check className="h-3 w-3" />
                                  Setujui
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setViewingPayment(pay)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <History className="h-3 w-3" />
                                Detail / Cetak
                              </button>
                              {pay.approval_status !== 'voided' && (
                                <button
                                  type="button"
                                  onClick={() => void handleVoidPayment(pay)}
                                  className="rounded-lg border border-red-200 p-1 text-red-600 hover:bg-red-50"
                                  title="Void Pembayaran"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <PrintDocumentFooter store={store} />
          </div>
        </div>
      )}

      {/* Modal Detail Rincian Hutang A/P (Printable A4) */}
      {viewingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 print:static print:bg-white print:p-0">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3.5 print:hidden">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Detail Hutang A/P — {viewingBill.ap_number}
                </h3>
                <p className="text-xs text-slate-500">
                  {viewingBill.supplier_name} · Inv {viewingBill.invoice_number}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak A4
                </button>
                <button
                  type="button"
                  onClick={() => setViewingBill(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                  aria-label="Tutup detail hutang A/P"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              id="printable-ap-bill-detail"
              data-print-modal="a4"
              className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto print:p-0 print:max-h-none print:overflow-visible"
            >
              <PrintDocumentHeader title="Detail Tagihan Hutang Pembelian (A/P)" store={store}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p>
                    No. A/P: <strong className="font-mono">{viewingBill.ap_number}</strong> &middot;
                    Invoice: <strong className="font-mono">{viewingBill.invoice_number}</strong>
                  </p>
                  <p>
                    Status: <strong className="uppercase">{viewingBill.status}</strong>
                  </p>
                </div>
              </PrintDocumentHeader>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5 print:bg-white print:border-slate-300">
                <div>
                  <span className="text-slate-500">Supplier:</span>
                  <p className="font-bold text-slate-900">{viewingBill.supplier_name}</p>
                </div>
                <div>
                  <span className="text-slate-500">No. Invoice Supplier:</span>
                  <p className="font-mono font-semibold text-slate-900">
                    {viewingBill.invoice_number}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Tgl AP / Jatuh Tempo:</span>
                  <p className="font-semibold text-slate-900">
                    {formatDateShortID(viewingBill.ap_date)} /{' '}
                    {formatDateShortID(viewingBill.due_date)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Faktur Pajak:</span>
                  <p className="font-semibold text-slate-900">
                    {viewingBill.tax_invoice_number || '-'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Ref GRN / PO:</span>
                  <p className="font-mono font-semibold text-slate-900">
                    {[viewingBill.grn_reference, viewingBill.po_reference]
                      .filter(Boolean)
                      .join(' · ') || '-'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Akun Diskon:</span>
                  <p className="font-semibold text-slate-900">
                    {viewingBill.discount_account_label || '-'}
                  </p>
                </div>
              </div>

              {viewingBill.items && viewingBill.items.length > 0 && (
                <div className="overflow-x-auto print:overflow-visible rounded-xl border border-slate-200 print:border-slate-300">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                        <th className="px-3 py-2 w-8 text-center">No</th>
                        <th className="px-3 py-2">Uraian Item / Pembelian</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Harga Satuan</th>
                        <th className="px-3 py-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {viewingBill.items.map((item, idx) => (
                        <tr key={item.id} className="break-inside-avoid">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {item.description}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            {item.quantity} {item.unit}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            {formatRupiah(item.unit_cost)}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap">
                            {formatRupiah(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="space-y-1.5 border-t border-slate-200 pt-3">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="tabular-nums font-medium">
                    {formatRupiah(viewingBill.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Diskon / Retur / DP / Cicilan</span>
                  <span className="tabular-nums text-red-600 print:text-slate-900">
                    -
                    {formatRupiah(
                      viewingBill.discount_amount +
                        viewingBill.return_amount +
                        viewingBill.down_payment_amount +
                        viewingBill.installment_deduction
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    PPN ({viewingBill.ppn_rate}%) / PPh ({viewingBill.pph_rate}%)
                  </span>
                  <span className="tabular-nums">
                    +{formatRupiah(viewingBill.ppn_amount)} / -{formatRupiah(viewingBill.pph_amount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Materai &amp; Biaya Tambahan</span>
                  <span className="tabular-nums">
                    +{formatRupiah(viewingBill.stamp_duty + viewingBill.extra_cost)}
                  </span>
                </div>
                <div className="flex justify-between border-t-2 border-slate-800 pt-2 font-bold text-sm">
                  <span>Total Hutang A/P</span>
                  <span className="tabular-nums text-emerald-700 print:text-slate-900">
                    {formatRupiah(viewingBill.total_ap_amount)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Sudah Dibayarkan</span>
                  <span className="tabular-nums">{formatRupiah(viewingBill.paid_amount)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Sisa Hutang</span>
                  <span className="tabular-nums">{formatRupiah(viewingBill.remaining_amount)}</span>
                </div>
              </div>

              {viewingBill.notes && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 print:bg-white">
                  <strong>Catatan:</strong> {viewingBill.notes}
                </p>
              )}

              <PrintDocumentFooter store={store} />
            </div>
          </div>
        </div>
      )}

      {/* Modal Detail Pembayaran & Riwayat Approval (Printable A4) */}
      {viewingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 print:static print:bg-white print:p-0">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3.5 print:hidden">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Bukti Pembayaran &amp; Approval — {viewingPayment.payment_number}
                </h3>
                <p className="text-xs text-slate-500">
                  {viewingPayment.supplier_name} · {formatRupiah(viewingPayment.total_paid)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak Bukti A4
                </button>
                <button
                  type="button"
                  onClick={() => setViewingPayment(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                  aria-label="Tutup bukti pembayaran A/P"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              id="printable-ap-payment-detail"
              data-print-modal="a4"
              className="p-5 space-y-4 text-xs max-h-[78vh] overflow-y-auto print:p-0 print:max-h-none print:overflow-visible"
            >
              <PrintDocumentHeader title="Bukti Pembayaran Hutang Supplier (A/P)" store={store}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p>
                    No. Pembayaran:{' '}
                    <strong className="font-mono">{viewingPayment.payment_number}</strong> &middot;
                    Tanggal:{' '}
                    <strong>{formatDateID(`${viewingPayment.payment_date}T00:00:00+07:00`)}</strong>
                  </p>
                  <p>
                    Status: <strong className="uppercase">{viewingPayment.approval_status}</strong>
                  </p>
                </div>
              </PrintDocumentHeader>

              {/* Metadata Pembayaran */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 print:bg-white print:border-slate-300">
                <div>
                  <span className="text-slate-500">Supplier Penerima:</span>
                  <p className="font-bold text-slate-900">{viewingPayment.supplier_name}</p>
                  {(viewingPayment.target_bank_name || viewingPayment.target_account_number) && (
                    <p className="text-slate-600 mt-0.5">
                      {[
                        viewingPayment.target_bank_name,
                        viewingPayment.target_account_number,
                        viewingPayment.target_account_holder,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-slate-500">Akun Pembayar &amp; Metode:</span>
                  <p className="font-semibold text-slate-900">{viewingPayment.account_label}</p>
                  <p className="text-slate-600 uppercase mt-0.5">
                    {viewingPayment.payment_type}
                    {viewingPayment.giro_or_transfer_no
                      ? ` · ${viewingPayment.giro_or_transfer_no}`
                      : ''}
                  </p>
                </div>
              </div>

              {/* Alokasi Tagihan A/P */}
              {viewingPayment.allocations && viewingPayment.allocations.length > 0 && (
                <div className="overflow-x-auto print:overflow-visible rounded-xl border border-slate-200 print:border-slate-300">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                        <th className="px-3 py-2">No. A/P &amp; Invoice</th>
                        <th className="px-3 py-2">Jatuh Tempo</th>
                        <th className="px-3 py-2 text-right">Potongan</th>
                        <th className="px-3 py-2 text-right">Dibayar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200 tabular-nums">
                      {viewingPayment.allocations.map((al) => (
                        <tr key={al.ap_bill_id} className="break-inside-avoid">
                          <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                            {al.ap_number} ({al.invoice_number})
                          </td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                            {formatDateShortID(al.due_date)}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-600 whitespace-nowrap">
                            {formatRupiah(al.deduction_amount)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900 whitespace-nowrap">
                            {formatRupiah(al.paid_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-800 bg-slate-50 font-bold text-slate-900">
                        <td colSpan={2} className="px-3 py-2 text-right uppercase">
                          Total Pembayaran
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(viewingPayment.total_deduction)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm tabular-nums whitespace-nowrap">
                          {formatRupiah(viewingPayment.total_paid)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {viewingPayment.notes && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 print:bg-white">
                  <strong>Catatan:</strong> {viewingPayment.notes}
                </p>
              )}

              {/* Riwayat Approval */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 print:text-slate-800">
                  Jejak Approval Pembayaran
                </p>
                {viewingPayment.approval_history.map((step, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 print:border-slate-300 print:bg-white break-inside-avoid"
                  >
                    <span
                      className={`mt-0.5 h-2.5 w-2.5 rounded-full shrink-0 ${
                        step.status === 'done'
                          ? 'bg-emerald-500'
                          : step.status === 'pending'
                            ? 'bg-amber-500'
                            : 'bg-red-500'
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-900">{step.step}</p>
                        <span className="text-[10px] text-slate-500">
                          {formatDateTimeWIB(step.timestamp)}
                        </span>
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        Oleh: {formatStaffName(step.actor, 'Owner')}
                      </p>
                      {step.note && <p className="text-slate-500 italic mt-0.5">{step.note}</p>}
                    </div>
                  </div>
                ))}
              </div>

              {/* Blok Tanda Tangan (Cetak) */}
              <div className="hidden print:grid grid-cols-2 gap-8 pt-6 text-center text-xs text-slate-700 break-inside-avoid">
                <div>
                  <p className="mb-14">Dibayarkan Oleh (Keuangan),</p>
                  <p className="border-t border-slate-400 pt-1 font-semibold text-slate-900 max-w-[200px] mx-auto">
                    {store.name}
                  </p>
                </div>
                <div>
                  <p className="mb-14">Diterima Oleh (Supplier),</p>
                  <p className="border-t border-slate-400 pt-1 font-semibold text-slate-900 max-w-[200px] mx-auto">
                    {viewingPayment.supplier_name}
                  </p>
                </div>
              </div>

              {viewingPayment.approval_status === 'pending' && (
                <div className="flex justify-end pt-2 border-t border-slate-100 print:hidden">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleApprovePayment(viewingPayment)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Setujui &amp; Selesaikan Pembayaran
                  </button>
                </div>
              )}

              <PrintDocumentFooter store={store} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
