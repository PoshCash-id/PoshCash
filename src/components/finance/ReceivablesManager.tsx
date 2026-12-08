'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Printer,
  FileText,
  Receipt,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Trash2,
  Ban,
  Clock,
  CreditCard,
  ClipboardList,
  Loader2,
  X,
  Database,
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
import type { FinanceAccount, Store } from '@/types/database';
import type {
  ArInvoice,
  ArInvoiceItem,
  ArPartyType,
  ArPayment,
  ArPaymentAllocation,
  ArPaymentMethod,
} from '@/types/enterprise';
import { FinanceSubNav } from './FinanceSubNav';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { ArInvoiceRecapModal, ArKwitansiModal } from './ArPrintModals';

export interface PosQuickOrder {
  id: string;
  receipt_number: string;
  customer_name: string | null;
  total_amount: number;
  payment_method?: string | null;
  status?: string | null;
  created_at: string;
}

function formatPosMethodLabel(method?: string | null): string {
  const m = (method ?? '').toLowerCase();
  if (m === 'cash') return 'Tunai';
  if (m === 'qris') return 'QRIS';
  if (m === 'transfer') return 'Transfer';
  return 'Lunas';
}

interface ReceivablesManagerProps {
  store: Store;
  userEmail: string;
  todayIso: string;
  cashBankAccounts: FinanceAccount[];
  recentPosOrders: PosQuickOrder[];
  initialStorageMode: 'supabase' | 'local_fallback';
  initialInvoices: ArInvoice[];
  initialPayments: ArPayment[];
}

type ArTab = 'billing' | 'payment' | 'settlement';

const DOC_CHECKLIST_OPTIONS = [
  'Kwitansi Resmi',
  'Rekap Rincian Tagihan',
  'Faktur Pajak',
  'Surat Pengantar',
  'Bukti Serah Terima',
];

const FALLBACK_ACCOUNTS = [
  { id: '1101', code: '1101', name: 'Kas Tunai' },
  { id: '1102', code: '1102', name: 'Bank / QRIS / Transfer' },
];

function createEmptyItem(): ArInvoiceItem {
  return {
    id: `item-${Math.random().toString(36).slice(2, 9)}`,
    description: '',
    quantity: 1,
    unit: 'paket',
    unit_price: 0,
    subtotal: 0,
    ref_receipt: null,
  };
}

function getAgingBadge(dueDate: string, remaining: number, status: string) {
  if (status === 'voided') {
    return { label: 'Dibatalkan', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
  }
  if (remaining <= 0 || status === 'paid') {
    return { label: 'Lunas', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  const overdueDays = diffDaysFromToday(dueDate);
  if (overdueDays > 0) {
    return {
      label: `Lewat ${overdueDays} hari`,
      cls: 'bg-red-50 text-red-700 border-red-200 font-bold',
    };
  }
  if (overdueDays === 0) {
    return {
      label: 'Jatuh Tempo Hari Ini',
      cls: 'bg-amber-50 text-amber-800 border-amber-200 font-semibold',
    };
  }
  return {
    label: `Sisa ${Math.abs(overdueDays)} hari`,
    cls: 'bg-sky-50 text-sky-700 border-sky-200',
  };
}

export function ReceivablesManager({
  store,
  userEmail,
  todayIso,
  cashBankAccounts,
  recentPosOrders,
  initialStorageMode,
  initialInvoices,
  initialPayments,
}: ReceivablesManagerProps) {
  const monthStartIso = `${todayIso.slice(0, 8)}01`;

  const [activeTab, setActiveTab] = useState<ArTab>('billing');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local_fallback'>(initialStorageMode);
  const [invoices, setInvoices] = useState<ArInvoice[]>(initialInvoices);
  const [payments, setPayments] = useState<ArPayment[]>(initialPayments);

  // Filter umum
  const [fromDate, setFromDate] = useState(monthStartIso);
  const [toDate, setToDate] = useState(todayIso);
  const [partyFilter, setPartyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // State form tagihan baru
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [invDate, setInvDate] = useState(todayIso);
  const [invDueDate, setInvDueDate] = useState(addDaysIso(todayIso, 30));
  const [invPartyName, setInvPartyName] = useState('');
  const [invPartyType, setInvPartyType] = useState<ArPartyType>('perusahaan');
  const [invPartyContact, setInvPartyContact] = useState('');
  const [invChecklist, setInvChecklist] = useState<string[]>([
    'Kwitansi Resmi',
    'Rekap Rincian Tagihan',
  ]);
  const [invNotes, setInvNotes] = useState('');
  const [invDiscount, setInvDiscount] = useState<string>('0');
  const [invTaxRate, setInvTaxRate] = useState<string>('0');
  const [invItems, setInvItems] = useState<ArInvoiceItem[]>([createEmptyItem()]);

  // State form pembayaran piutang (Receive Payment)
  const accountOptions = useMemo(
    () =>
      cashBankAccounts.length > 0
        ? cashBankAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))
        : FALLBACK_ACCOUNTS,
    [cashBankAccounts]
  );

  const [payDate, setPayDate] = useState(todayIso);
  const [payPartyFilter, setPayPartyFilter] = useState('');
  const [payAccountId, setPayAccountId] = useState(accountOptions[0]?.id ?? '1102');
  const [payMethod, setPayMethod] = useState<ArPaymentMethod>('transfer');
  const [payRefNo, setPayRefNo] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [allocInputs, setAllocInputs] = useState<
    Record<string, { selected: boolean; received: string; discount: string }>
  >({});

  // State cetak & status
  const [kwitansiTarget, setKwitansiTarget] = useState<{
    payment: ArPayment | null;
    invoice: ArInvoice | null;
  } | null>(null);
  const [recapInvoice, setRecapInvoice] = useState<ArInvoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Muat dari localStorage jika dalam mode local_fallback
  useEffect(() => {
    if (storageMode === 'local_fallback') {
      const localInv = readStoreCollection<ArInvoice>(store.id, 'ar_invoices', []);
      const localPay = readStoreCollection<ArPayment>(store.id, 'ar_payments', []);
      setInvoices(localInv);
      setPayments(localPay);
    }
  }, [storageMode, store.id]);

  // Helper simpan lokal sekaligus sinkron state
  function syncLocal(nextInvoices: ArInvoice[], nextPayments: ArPayment[]) {
    setInvoices(nextInvoices);
    setPayments(nextPayments);
    writeStoreCollection(store.id, 'ar_invoices', nextInvoices);
    writeStoreCollection(store.id, 'ar_payments', nextPayments);
  }

  // Daftar nama pihak unik untuk filter dropdown
  const uniqueParties = useMemo(() => {
    const set = new Set<string>();
    for (const inv of invoices) if (inv.party_name) set.add(inv.party_name);
    for (const pay of payments) if (pay.party_name) set.add(pay.party_name);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [invoices, payments]);

  // KPI Ringkasan Piutang
  const kpi = useMemo(() => {
    const active = invoices.filter((i) => i.status !== 'voided');
    const totalBilled = active.reduce((s, i) => s + Number(i.total_amount || 0), 0);
    const totalPaid = active.reduce((s, i) => s + Number(i.paid_amount || 0), 0);
    const totalRemaining = active.reduce((s, i) => s + Number(i.remaining_amount || 0), 0);
    const overdueCount = active.filter(
      (i) => Number(i.remaining_amount || 0) > 0 && diffDaysFromToday(i.due_date) > 0
    ).length;
    const overdueAmount = active
      .filter((i) => Number(i.remaining_amount || 0) > 0 && diffDaysFromToday(i.due_date) > 0)
      .reduce((s, i) => s + Number(i.remaining_amount || 0), 0);
    return { totalBilled, totalPaid, totalRemaining, overdueCount, overdueAmount };
  }, [invoices]);

  // Filter daftar tagihan (Tab 1)
  const filteredInvoices = useMemo(() => {
    const q = partyFilter.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (fromDate && inv.invoice_date < fromDate) return false;
      if (toDate && inv.invoice_date > toDate) return false;
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (
        q &&
        !inv.party_name.toLowerCase().includes(q) &&
        !inv.invoice_number.toLowerCase().includes(q) &&
        !(inv.notes ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [invoices, fromDate, toDate, statusFilter, partyFilter]);

  // Invoice yang masih memiliki sisa tagihan (Tab 2)
  const outstandingInvoices = useMemo(() => {
    const q = payPartyFilter.trim().toLowerCase();
    return invoices
      .filter((inv) => inv.status !== 'voided' && Number(inv.remaining_amount || 0) > 0.01)
      .filter((inv) => (!q ? true : inv.party_name.toLowerCase().includes(q)))
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [invoices, payPartyFilter]);

  // Riwayat pembayaran terfilter (Tab 2)
  const filteredPayments = useMemo(() => {
    const q = payPartyFilter.trim().toLowerCase();
    return payments.filter((p) => {
      if (fromDate && p.payment_date < fromDate) return false;
      if (toDate && p.payment_date > toDate) return false;
      if (
        q &&
        !p.party_name.toLowerCase().includes(q) &&
        !p.receipt_number.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [payments, fromDate, toDate, payPartyFilter]);

  // Daftar Penyelesaian Piutang (Tab 3: Beginning Balance -> Mutasi -> Ending Balance)
  const settlementData = useMemo(() => {
    const q = partyFilter.trim().toLowerCase();
    const matchParty = (name: string) => (!q ? true : name.toLowerCase().includes(q));

    let beginningBalance = 0;
    for (const inv of invoices) {
      if (inv.status === 'voided' || !matchParty(inv.party_name)) continue;
      if (inv.invoice_date < fromDate) {
        beginningBalance += Number(inv.total_amount || 0);
      }
    }
    for (const pay of payments) {
      if (pay.status === 'voided' || !matchParty(pay.party_name)) continue;
      if (pay.payment_date < fromDate) {
        beginningBalance -= Number(pay.total_received || 0) + Number(pay.total_discount || 0);
      }
    }

    interface LedgerEvent {
      id: string;
      date: string;
      docNumber: string;
      typeLabel: string;
      partyOrAccount: string;
      debit: number;
      credit: number;
      runningBalance: number;
      inputAt: string;
      userEmail: string;
      note: string;
    }

    const rawEvents: Omit<LedgerEvent, 'runningBalance'>[] = [];
    for (const inv of invoices) {
      if (inv.status === 'voided' || !matchParty(inv.party_name)) continue;
      if (inv.invoice_date >= fromDate && inv.invoice_date <= toDate) {
        rawEvents.push({
          id: `inv-${inv.id}`,
          date: inv.invoice_date,
          docNumber: inv.invoice_number,
          typeLabel: 'Tagihan Piutang',
          partyOrAccount: `${inv.party_name} (${inv.party_type})`,
          debit: Number(inv.total_amount || 0),
          credit: 0,
          inputAt: inv.created_at,
          userEmail: inv.created_by_email || userEmail,
          note: inv.notes || `Jatuh tempo ${formatDateShortID(inv.due_date)}`,
        });
      }
    }

    for (const pay of payments) {
      if (pay.status === 'voided' || !matchParty(pay.party_name)) continue;
      if (pay.payment_date >= fromDate && pay.payment_date <= toDate) {
        const creditTotal = Number(pay.total_received || 0) + Number(pay.total_discount || 0);
        rawEvents.push({
          id: `pay-${pay.id}`,
          date: pay.payment_date,
          docNumber: pay.receipt_number,
          typeLabel:
            pay.total_discount > 0
              ? `Pelunasan (${pay.payment_method.toUpperCase()} + Diskon)`
              : `Pembayaran (${pay.payment_method.toUpperCase()})`,
          partyOrAccount: `${pay.party_name} → ${pay.account_label}`,
          debit: 0,
          credit: creditTotal,
          inputAt: pay.created_at,
          userEmail: pay.created_by_email || userEmail,
          note:
            pay.notes ||
            `Alokasi: ${pay.allocations.map((a) => a.invoice_number).join(', ')}`,
        });
      }
    }

    rawEvents.sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return a.inputAt.localeCompare(b.inputAt);
    });

    let running = beginningBalance;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows: LedgerEvent[] = rawEvents.map((ev) => {
      running = running + ev.debit - ev.credit;
      totalDebit += ev.debit;
      totalCredit += ev.credit;
      return { ...ev, runningBalance: running };
    });

    return {
      beginningBalance,
      rows,
      totalDebit,
      totalCredit,
      endingBalance: running,
    };
  }, [invoices, payments, fromDate, toDate, partyFilter, userEmail]);

  // Kalkulasi live form tagihan baru
  const newInvCalc = useMemo(() => {
    const subtotal = invItems.reduce(
      (sum, item) => sum + Math.max(0, Number(item.quantity || 0) * Number(item.unit_price || 0)),
      0
    );
    const discount = Math.max(0, Number(invDiscount) || 0);
    const taxable = Math.max(0, subtotal - discount);
    const taxRate = Math.max(0, Number(invTaxRate) || 0);
    const taxAmount = Math.round((taxable * taxRate) / 100);
    const total = taxable + taxAmount;
    return { subtotal, discount, taxRate, taxAmount, total };
  }, [invItems, invDiscount, invTaxRate]);

  function handleUpdateItem(
    index: number,
    patch: Partial<Pick<ArInvoiceItem, 'description' | 'quantity' | 'unit' | 'unit_price' | 'ref_receipt'>>
  ) {
    setInvItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const next = { ...item, ...patch };
        next.subtotal = Math.max(0, Number(next.quantity || 0) * Number(next.unit_price || 0));
        return next;
      })
    );
  }

  function handlePullPosOrder(orderId: string) {
    const order = recentPosOrders.find((o) => o.id === orderId);
    if (!order) return;

    const isPaidPosOrder = !order.status || order.status === 'completed';
    if (isPaidPosOrder) {
      const methodLabel = formatPosMethodLabel(order.payment_method);
      const proceed = window.confirm(
        `Perhatian: Struk POS ${order.receipt_number} (${formatRupiah(order.total_amount)}) sudah berstatus LUNAS (${methodLabel}) di Kasir & Laporan Keuangan.\n\n` +
          `Menarik struk POS yang sudah lunas ke Piutang (A/R) dapat menduplikasi pencatatan omzet dan kas.\n\n` +
          `Lanjutkan menambahkan struk ini hanya jika transaksi tersebut memang perlu ditagihkan ulang ke penjamin/korporat?`
      );
      if (!proceed) return;
    }

    if (!invPartyName.trim() && order.customer_name) {
      setInvPartyName(order.customer_name);
    }
    const pulled: ArInvoiceItem = {
      id: `item-${Math.random().toString(36).slice(2, 9)}`,
      description: `Tagihan Transaksi POS ${order.receipt_number}${
        order.customer_name ? ` (${order.customer_name})` : ''
      }`,
      quantity: 1,
      unit: 'transaksi',
      unit_price: Number(order.total_amount || 0),
      subtotal: Number(order.total_amount || 0),
      ref_receipt: order.receipt_number,
    };
    setInvItems((prev) => {
      if (prev.length === 1 && !prev[0].description.trim() && prev[0].unit_price === 0) {
        return [pulled];
      }
      return [...prev, pulled];
    });
  }

  const pulledPosItems = useMemo(
    () => invItems.filter((item) => Boolean(item.ref_receipt)),
    [invItems]
  );

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!invPartyName.trim()) {
      setFeedback({ type: 'error', text: 'Nama penjamin / pelanggan / mitra wajib diisi.' });
      return;
    }
    const validItems = invItems
      .filter((i) => i.description.trim() && i.quantity > 0 && i.unit_price > 0)
      .map((i) => ({ ...i, subtotal: i.quantity * i.unit_price }));
    if (validItems.length === 0 || newInvCalc.total <= 0) {
      setFeedback({
        type: 'error',
        text: 'Tambahkan minimal 1 rincian tagihan dengan nominal lebih dari Rp0.',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    const nowIso = new Date().toISOString();
    const newInvoice: ArInvoice = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ar-${Date.now()}`,
      store_id: store.id,
      invoice_number: generateDocNumber('INV-AR', invDate),
      invoice_date: invDate,
      due_date: invDueDate,
      party_name: invPartyName.trim(),
      party_type: invPartyType,
      party_contact: invPartyContact.trim() || null,
      document_checklist: invChecklist,
      notes: invNotes.trim() || null,
      items: validItems,
      subtotal: newInvCalc.subtotal,
      discount_amount: newInvCalc.discount,
      tax_rate: newInvCalc.taxRate,
      tax_amount: newInvCalc.taxAmount,
      total_amount: newInvCalc.total,
      paid_amount: 0,
      remaining_amount: newInvCalc.total,
      status: 'open',
      created_by_email: userEmail,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      const res = await fetch('/api/finance/receivables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'create_invoice',
          invoice: newInvoice,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        invoice?: ArInvoice;
        warning?: string | null;
        error?: string;
      };

      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menyimpan tagihan piutang.' });
        return;
      }

      const saved = json.invoice ?? newInvoice;
      if (json.storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        syncLocal([saved, ...invoices], payments);
      } else {
        setInvoices((prev) => [saved, ...prev]);
      }

      setShowCreateForm(false);
      setInvPartyName('');
      setInvPartyContact('');
      setInvNotes('');
      setInvDiscount('0');
      setInvTaxRate('0');
      setInvItems([createEmptyItem()]);
      setFeedback({
        type: 'success',
        text: json.warning
          ? `Tagihan piutang ${saved.invoice_number} berhasil dibuat. Catatan: ${json.warning}`
          : `Tagihan piutang ${saved.invoice_number} berhasil dibuat & terjurnal otomatis ke Piutang Usaha (1103).`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Gangguan jaringan saat menyimpan tagihan.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleVoidInvoice(inv: ArInvoice) {
    if (inv.paid_amount > 0) {
      setFeedback({
        type: 'error',
        text: 'Tagihan yang sudah memiliki pembayaran harus dibatalkan pembayarannya terlebih dahulu.',
      });
      return;
    }
    if (!window.confirm(`Batalkan tagihan piutang ${inv.invoice_number} (${inv.party_name})?`)) {
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/finance/receivables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'void_invoice',
          invoice_id: inv.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membatalkan tagihan.' });
        return;
      }

      const nextInvoices = invoices.map((row) =>
        row.id === inv.id ? { ...row, status: 'voided' as const, remaining_amount: 0 } : row
      );
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        syncLocal(nextInvoices, payments);
      } else {
        setInvoices(nextInvoices);
      }
      setFeedback({ type: 'success', text: `Tagihan ${inv.invoice_number} berhasil dibatalkan.` });
    } finally {
      setSaving(false);
    }
  }

  // Ringkasan pembayaran terpilih (Tab 2)
  const paymentSelectionSummary = useMemo(() => {
    let selectedCount = 0;
    let totalReceived = 0;
    let totalDiscount = 0;
    const allocations: ArPaymentAllocation[] = [];

    for (const inv of outstandingInvoices) {
      const state = allocInputs[inv.id];
      if (!state?.selected) continue;
      const received = Math.max(0, Number(state.received) || 0);
      const discount = Math.max(0, Number(state.discount) || 0);
      if (received + discount <= 0) continue;
      selectedCount += 1;
      totalReceived += received;
      totalDiscount += discount;
      allocations.push({
        invoice_id: inv.id,
        invoice_number: inv.invoice_number,
        invoice_date: inv.invoice_date,
        due_date: inv.due_date,
        invoice_total: Number(inv.total_amount || 0),
        previous_remaining: Number(inv.remaining_amount || 0),
        discount_amount: discount,
        received_amount: received,
      });
    }
    return { selectedCount, totalReceived, totalDiscount, allocations };
  }, [outstandingInvoices, allocInputs]);

  async function handleReceivePayment(e: React.FormEvent) {
    e.preventDefault();
    if (paymentSelectionSummary.allocations.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Pilih minimal 1 tagihan piutang dan masukkan nominal pembayaran.',
      });
      return;
    }

    const firstInv = outstandingInvoices.find(
      (i) => i.id === paymentSelectionSummary.allocations[0].invoice_id
    );
    const chosenAcc = accountOptions.find((a) => a.id === payAccountId) ?? accountOptions[0];
    const nowIso = new Date().toISOString();

    const newPayment: ArPayment = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `arp-${Date.now()}`,
      store_id: store.id,
      receipt_number: generateDocNumber('KW-AR', payDate),
      payment_date: payDate,
      party_name: payPartyFilter.trim() || firstInv?.party_name || 'Pelanggan / Mitra',
      account_id: chosenAcc?.id ?? '',
      account_label: chosenAcc ? `${chosenAcc.code} - ${chosenAcc.name}` : 'Kas / Bank',
      payment_method: payMethod,
      reference_no: payRefNo.trim() || null,
      notes: payNotes.trim() || null,
      total_received: paymentSelectionSummary.totalReceived,
      total_discount: paymentSelectionSummary.totalDiscount,
      allocations: paymentSelectionSummary.allocations,
      status: 'posted',
      created_by_email: userEmail,
      created_at: nowIso,
    };

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/finance/receivables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'receive_payment',
          payment: newPayment,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        payment?: ArPayment;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mencatat pembayaran piutang.' });
        return;
      }

      const savedPay = json.payment ?? newPayment;
      const allocMap = new Map(savedPay.allocations.map((a) => [a.invoice_id, a]));
      const nextInvoices = invoices.map((inv) => {
        const alloc = allocMap.get(inv.id);
        if (!alloc) return inv;
        const nextPaid = Math.min(
          Number(inv.total_amount || 0),
          Number(inv.paid_amount || 0) + alloc.received_amount + alloc.discount_amount
        );
        const nextRemaining = Math.max(0, Number(inv.total_amount || 0) - nextPaid);
        return {
          ...inv,
          paid_amount: nextPaid,
          remaining_amount: nextRemaining,
          status:
            nextRemaining <= 0.01
              ? ('paid' as const)
              : nextPaid > 0
                ? ('partial' as const)
                : ('open' as const),
          updated_at: nowIso,
        };
      });

      const nextPayments = [savedPay, ...payments];
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        syncLocal(nextInvoices, nextPayments);
      } else {
        setInvoices(nextInvoices);
        setPayments(nextPayments);
      }

      setAllocInputs({});
      setPayRefNo('');
      setPayNotes('');
      setFeedback({
        type: 'success',
        text: `Pembayaran ${savedPay.receipt_number} (${formatRupiah(savedPay.total_received)}) berhasil dicatat.`,
      });
      setKwitansiTarget({ payment: savedPay, invoice: null });
    } catch {
      setFeedback({ type: 'error', text: 'Gangguan jaringan saat menyimpan pembayaran piutang.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleVoidPayment(pay: ArPayment) {
    const reason = window.prompt(
      `Masukkan alasan pembatalan kwitansi ${pay.receipt_number} (${formatRupiah(pay.total_received)}):`,
      'Koreksi nominal pembayaran'
    );
    if (reason === null) return;

    setSaving(true);
    try {
      const res = await fetch('/api/finance/receivables', {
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
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membatalkan pembayaran.' });
        return;
      }

      const allocMap = new Map(pay.allocations.map((a) => [a.invoice_id, a]));
      const nextInvoices = invoices.map((inv) => {
        const alloc = allocMap.get(inv.id);
        if (!alloc) return inv;
        const reverted = alloc.received_amount + alloc.discount_amount;
        const nextPaid = Math.max(0, Number(inv.paid_amount || 0) - reverted);
        const nextRemaining = Math.max(0, Number(inv.total_amount || 0) - nextPaid);
        return {
          ...inv,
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
          ? { ...p, status: 'voided' as const, void_reason: reason.trim() || 'Dibatalkan' }
          : p
      );

      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        syncLocal(nextInvoices, nextPayments);
      } else {
        setInvoices(nextInvoices);
        setPayments(nextPayments);
      }

      setFeedback({
        type: 'success',
        text: `Pembayaran ${pay.receipt_number} dibatalkan dan saldo tagihan dikembalikan.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      if (activeTab === 'billing') {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `rekap-tagihan-piutang-${fromDate}_sd_${toDate}.xlsx`,
          sheets: [
            {
              name: 'Tagihan Piutang',
              title: `${store.name} — Rekapitulasi Tagihan Piutang (AR)`,
              meta: [
                { label: 'Periode', value: `${fromDate} s/d ${toDate}` },
                { label: 'Filter Pihak', value: partyFilter || 'Semua Penjamin / Mitra' },
              ],
              columns: [
                { header: 'No. Tagihan', key: 'no', width: 20 },
                { header: 'Tgl Tagihan', key: 'tgl', width: 14, align: 'center' },
                { header: 'Jatuh Tempo', key: 'tempo', width: 14, align: 'center' },
                { header: 'Penjamin / Mitra', key: 'pihak', width: 28 },
                { header: 'Kategori', key: 'kategori', width: 14, align: 'center' },
                { header: 'Kelengkapan Dokumen', key: 'dokumen', width: 26 },
                { header: 'Total Tagihan', key: 'total', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Terbayar', key: 'bayar', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Sisa Piutang', key: 'sisa', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Status', key: 'status', width: 14, align: 'center' },
              ],
              rows: filteredInvoices.map((inv) => ({
                no: inv.invoice_number,
                tgl: inv.invoice_date,
                tempo: inv.due_date,
                pihak: inv.party_name,
                kategori: inv.party_type,
                dokumen: inv.document_checklist.join(', ') || '-',
                total: Number(inv.total_amount || 0),
                bayar: Number(inv.paid_amount || 0),
                sisa: Number(inv.remaining_amount || 0),
                status: inv.status.toUpperCase(),
              })),
              summaryRows: [
                {
                  accent: 'total',
                  values: {
                    no: 'TOTAL',
                    pihak: `${filteredInvoices.length} tagihan`,
                    total: filteredInvoices.reduce((s, i) => s + Number(i.total_amount || 0), 0),
                    bayar: filteredInvoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0),
                    sisa: filteredInvoices.reduce((s, i) => s + Number(i.remaining_amount || 0), 0),
                  },
                },
              ],
            },
          ],
        });
      } else if (activeTab === 'payment') {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `pembayaran-piutang-${fromDate}_sd_${toDate}.xlsx`,
          sheets: [
            {
              name: 'Pembayaran Piutang',
              title: `${store.name} — Rekap Penerimaan Pembayaran Piutang`,
              meta: [{ label: 'Periode', value: `${fromDate} s/d ${toDate}` }],
              columns: [
                { header: 'No. Kwitansi', key: 'kw', width: 20 },
                { header: 'Tgl Bayar', key: 'tgl', width: 14, align: 'center' },
                { header: 'Penjamin / Pelanggan', key: 'pihak', width: 26 },
                { header: 'Akun Kas / Bank', key: 'akun', width: 24 },
                { header: 'Metode', key: 'metode', width: 12, align: 'center' },
                { header: 'No. Referensi', key: 'ref', width: 18 },
                { header: 'Diskon', key: 'diskon', width: 16, align: 'right', numFmt: '#,##0' },
                {
                  header: 'Nominal Diterima',
                  key: 'terima',
                  width: 18,
                  align: 'right',
                  numFmt: '#,##0',
                },
                { header: 'Status', key: 'status', width: 12, align: 'center' },
              ],
              rows: filteredPayments.map((p) => ({
                kw: p.receipt_number,
                tgl: p.payment_date,
                pihak: p.party_name,
                akun: p.account_label,
                metode: p.payment_method.toUpperCase(),
                ref: p.reference_no || '-',
                diskon: Number(p.total_discount || 0),
                terima: Number(p.total_received || 0),
                status: p.status.toUpperCase(),
              })),
              summaryRows: [
                {
                  accent: 'total',
                  values: {
                    kw: 'TOTAL POSTED',
                    diskon: filteredPayments
                      .filter((p) => p.status === 'posted')
                      .reduce((s, p) => s + Number(p.total_discount || 0), 0),
                    terima: filteredPayments
                      .filter((p) => p.status === 'posted')
                      .reduce((s, p) => s + Number(p.total_received || 0), 0),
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
          filename: `daftar-penyelesaian-piutang-${fromDate}_sd_${toDate}.xlsx`,
          sheets: [
            {
              name: 'Penyelesaian Piutang',
              title: `${store.name} — Daftar Penyelesaian Piutang`,
              meta: [
                { label: 'Periode', value: `${fromDate} s/d ${toDate}` },
                { label: 'Filter Pihak', value: partyFilter || 'Semua Pihak' },
                {
                  label: 'Beginning Balance',
                  value: formatRupiah(settlementData.beginningBalance),
                },
                { label: 'Ending Balance', value: formatRupiah(settlementData.endingBalance) },
              ],
              columns: [
                { header: 'Tanggal', key: 'tgl', width: 14, align: 'center' },
                { header: 'No. Dokumen', key: 'doc', width: 20 },
                { header: 'Tipe', key: 'tipe', width: 22 },
                { header: 'Pihak / Akun', key: 'pihak', width: 32 },
                { header: 'Debit (Tagihan)', key: 'debit', width: 18, align: 'right', numFmt: '#,##0' },
                {
                  header: 'Kredit (Pelunasan)',
                  key: 'kredit',
                  width: 18,
                  align: 'right',
                  numFmt: '#,##0',
                },
                { header: 'Saldo', key: 'saldo', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Waktu Input', key: 'waktu', width: 20 },
                { header: 'User', key: 'user', width: 22 },
              ],
              rows: [
                {
                  tgl: fromDate,
                  doc: '-',
                  tipe: 'BEGINNING BALANCE',
                  pihak: 'Saldo Awal Piutang Periode',
                  debit: '',
                  kredit: '',
                  saldo: settlementData.beginningBalance,
                  waktu: '-',
                  user: '-',
                },
                ...settlementData.rows.map((r) => ({
                  tgl: r.date,
                  doc: r.docNumber,
                  tipe: r.typeLabel,
                  pihak: r.partyOrAccount,
                  debit: r.debit || '',
                  kredit: r.credit || '',
                  saldo: r.runningBalance,
                  waktu: formatDateTimeWIB(r.inputAt),
                  user: formatStaffName(r.userEmail, 'Owner'),
                })),
              ],
              summaryRows: [
                {
                  accent: 'subtotal',
                  values: {
                    tipe: 'SUBTOTAL MUTASI PERIODE',
                    debit: settlementData.totalDebit,
                    kredit: settlementData.totalCredit,
                    saldo: settlementData.totalDebit - settlementData.totalCredit,
                  },
                },
                {
                  accent: 'total',
                  values: {
                    tipe: 'ENDING BALANCE (SALDO AKHIR)',
                    saldo: settlementData.endingBalance,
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

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">Modul Piutang (A/R)</h1>
            {storageMode === 'local_fallback' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                <Database className="h-3 w-3" />
                Penyimpanan Lokal (Jalankan migrasi 019 untuk sinkron DB)
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Pembuatan tagihan piutang, penerimaan pembayaran (Receive Payment), daftar penyelesaian
            piutang, kwitansi resmi &amp; rekap cetak A4.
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
            Cetak Daftar A4
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('billing');
              setShowCreateForm(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Buat Tagihan Piutang
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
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

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Total Tagihan Aktif</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
            {formatRupiah(kpi.totalBilled)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {invoices.filter((i) => i.status !== 'voided').length} dokumen tagihan
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Total Terbayar</p>
          <p className="mt-1.5 text-lg font-bold text-emerald-700 tabular-nums">
            {formatRupiah(kpi.totalPaid)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {payments.filter((p) => p.status === 'posted').length} kwitansi pembayaran
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Sisa Piutang (Outstanding)</p>
          <p className="mt-1.5 text-lg font-bold text-blue-700 tabular-nums">
            {formatRupiah(kpi.totalRemaining)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Menunggu pelunasan</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Jatuh Tempo (Overdue)</p>
          <p
            className={`mt-1.5 text-lg font-bold tabular-nums ${
              kpi.overdueCount > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {formatRupiah(kpi.overdueAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {kpi.overdueCount} tagihan melewati jatuh tempo
          </p>
        </div>
      </div>

      {/* Sub-Tabs Modul Piutang */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs print:hidden">
        {[
          { id: 'billing' as const, label: '1. Pembuatan Tagihan Piutang', icon: FileText },
          { id: 'payment' as const, label: '2. Pembayaran Piutang (Receive Payment)', icon: CreditCard },
          { id: 'settlement' as const, label: '3. Daftar Penyelesaian Piutang', icon: ClipboardList },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: PEMBUATAN TAGIHAN PIUTANG                                    */}
      {/* =================================================================== */}
      {activeTab === 'billing' && (
        <div className="space-y-4">
          {/* Form Pembuatan Tagihan Baru */}
          {showCreateForm && (
            <form
              onSubmit={handleCreateInvoice}
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Form Pembuatan Tagihan Piutang Baru
                  </h2>
                  <p className="text-xs text-slate-500">
                    Lengkapi penjamin/pelanggan, jatuh tempo, kelengkapan dokumen, dan rincian tagihan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Penjamin / Pelanggan / Mitra *
                  </label>
                  <input
                    type="text"
                    required
                    value={invPartyName}
                    onChange={(e) => setInvPartyName(e.target.value)}
                    placeholder="Contoh: PT Sejahtera / Asuransi Mandiri / BPJS"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Pihak
                  </label>
                  <select
                    value={invPartyType}
                    onChange={(e) => setInvPartyType(e.target.value as ArPartyType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="perusahaan">Perusahaan</option>
                    <option value="asuransi">Asuransi / Penjamin</option>
                    <option value="mitra">Mitra Bisnis</option>
                    <option value="pribadi">Pribadi</option>
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kontak / PIC
                  </label>
                  <input
                    type="text"
                    value={invPartyContact}
                    onChange={(e) => setInvPartyContact(e.target.value)}
                    placeholder="No. Telp / Email PIC"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tarik Struk POS (Opsional · Sudah Lunas)
                  </label>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        handlePullPosOrder(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="w-full rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2 text-xs text-slate-700 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">+ Pilih Struk POS (status Lunas)...</option>
                    {recentPosOrders.map((tx) => (
                      <option key={tx.id} value={tx.id}>
                        [LUNAS · {formatPosMethodLabel(tx.payment_method)}] {tx.receipt_number} —{' '}
                        {tx.customer_name || 'Umum'} ({formatRupiah(tx.total_amount)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Tagihan *
                  </label>
                  <input
                    type="date"
                    required
                    value={invDate}
                    onChange={(e) => setInvDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-4">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Jatuh Tempo *
                    </label>
                    <div className="flex items-center gap-1">
                      {[14, 30, 45].map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setInvDueDate(addDaysIso(invDate, days))}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          +{days}hr
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="date"
                    required
                    value={invDueDate}
                    min={invDate}
                    onChange={(e) => setInvDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan / Perihal Tagihan
                  </label>
                  <input
                    type="text"
                    value={invNotes}
                    onChange={(e) => setInvNotes(e.target.value)}
                    placeholder="Contoh: Penagihan periode bulan berjalan / pengadaan katering"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Kelengkapan Dokumen */}
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1.5">Kelengkapan Dokumen</p>
                <div className="flex flex-wrap gap-2">
                  {DOC_CHECKLIST_OPTIONS.map((doc) => {
                    const checked = invChecklist.includes(doc);
                    return (
                      <label
                        key={doc}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                          checked
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setInvChecklist((prev) =>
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

              {/* Rincian Item Tagihan */}
              <div className="space-y-2">
                {pulledPosItems.length > 0 && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Peringatan Duplikasi: {pulledPosItems.length} baris ditarik dari transaksi POS
                        berstatus LUNAS ({pulledPosItems.map((i) => i.ref_receipt).join(', ')}).
                      </p>
                      <p className="text-[11px] text-amber-800">
                        Transaksi POS yang sudah selesai otomatis masuk omzet &amp; kas kasir.
                        Pastikan penarikan ini memang ditagihkan ulang ke penjamin/korporat agar
                        tidak menggandakan pendapatan dan kas.
                      </p>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">Rincian Item Tagihan</p>
                  <button
                    type="button"
                    onClick={() => setInvItems((prev) => [...prev, createEmptyItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Baris
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2">Uraian Layanan / Barang</th>
                        <th className="px-2 py-2 w-20 text-right">Qty</th>
                        <th className="px-2 py-2 w-24">Satuan</th>
                        <th className="px-2 py-2 w-36 text-right">Harga Satuan (Rp)</th>
                        <th className="px-3 py-2 w-32 text-right">Subtotal</th>
                        <th className="px-2 py-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {invItems.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="p-2">
                            <input
                              type="text"
                              value={item.description}
                              onChange={(e) =>
                                handleUpdateItem(idx, { description: e.target.value })
                              }
                              placeholder="Deskripsi item / layanan..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                            />
                            {item.ref_receipt && (
                              <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                POS Lunas: {item.ref_receipt}
                              </span>
                            )}
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={1}
                              value={item.quantity}
                              onChange={(e) =>
                                handleUpdateItem(idx, { quantity: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs focus:border-emerald-500 focus:outline-none"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={item.unit}
                              onChange={(e) => handleUpdateItem(idx, { unit: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={item.unit_price}
                              onChange={(e) =>
                                handleUpdateItem(idx, { unit_price: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-right tabular-nums text-xs focus:border-emerald-500 focus:outline-none"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                            {formatRupiah(item.quantity * item.unit_price)}
                          </td>
                          <td className="p-2 text-center">
                            {invItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setInvItems((prev) => prev.filter((_, i) => i !== idx))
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

              {/* Ringkasan & Simpan */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-t border-slate-100 pt-3">
                <div className="grid grid-cols-2 gap-3 max-w-sm">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Diskon (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={invDiscount}
                      onChange={(e) => setInvDiscount(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Pajak / PPN (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={invTaxRate}
                      onChange={(e) => setInvTaxRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">Total Tagihan Piutang</p>
                    <p className="text-xl font-extrabold text-emerald-700 tabular-nums">
                      {formatRupiah(newInvCalc.total)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCreateForm(false)}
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
                      Simpan Tagihan
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}

          {/* Filter Bar Tab 1 */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 print:hidden">
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="lg:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Cari Penjamin / Pelanggan / No. Tagihan
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={partyFilter}
                  onChange={(e) => setPartyFilter(e.target.value)}
                  placeholder="Ketik nama pihak atau nomor..."
                  className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="all">Semua Status</option>
                <option value="open">Belum Lunas</option>
                <option value="partial">Sebagian</option>
                <option value="paid">Lunas</option>
                <option value="voided">Dibatalkan</option>
              </select>
            </div>
          </div>

          {/* Tabel Daftar Tagihan Piutang (Printable) */}
          <div id="printable-ar-billing" className="space-y-4">
            <PrintDocumentHeader title="Daftar Tagihan Piutang (A/R Billing)" store={store}>
              <p>
                Periode:{' '}
                <strong>
                  {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                  {formatDateID(`${toDate}T00:00:00+07:00`)}
                </strong>
                {partyFilter ? ` · Pihak: ${partyFilter}` : ''}
                {statusFilter !== 'all' ? ` · Status: ${statusFilter.toUpperCase()}` : ''}
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              {filteredInvoices.length === 0 ? (
                <div className="p-10 text-center">
                  <FileText className="mx-auto h-10 w-10 text-slate-300 print:hidden" />
                  <h3 className="mt-3 text-sm font-bold text-slate-800">
                    Belum Ada Tagihan Piutang
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Klik &ldquo;Buat Tagihan Piutang&rdquo; untuk menerbitkan tagihan baru kepada
                    penjamin, pelanggan, atau mitra.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-xs font-semibold text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-3">No. Tagihan &amp; Tgl</th>
                        <th className="px-4 py-3">Penjamin / Mitra</th>
                        <th className="px-4 py-3">Jatuh Tempo &amp; Umur</th>
                        <th className="px-4 py-3 text-right">Total</th>
                        <th className="px-4 py-3 text-right">Sisa Piutang</th>
                        <th className="px-4 py-3 text-right print:hidden">Aksi &amp; Cetak</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs print:divide-slate-200">
                      {filteredInvoices.map((inv) => {
                        const aging = getAgingBadge(inv.due_date, inv.remaining_amount, inv.status);
                        return (
                          <tr key={inv.id} className="hover:bg-slate-50/70 break-inside-avoid">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-mono font-bold text-slate-900">
                                {inv.invoice_number}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {formatDateShortID(inv.invoice_date)}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">{inv.party_name}</p>
                              <p className="text-[11px] text-slate-500 capitalize">
                                {inv.party_type}
                                {inv.document_checklist.length > 0
                                  ? ` · ${inv.document_checklist.length} dok`
                                  : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="text-slate-700 font-medium">
                                {formatDateShortID(inv.due_date)}
                              </p>
                              <span
                                className={`mt-1 inline-flex rounded-md border px-2 py-0.5 text-[10px] ${aging.cls}`}
                              >
                                {aging.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                              {formatRupiah(inv.total_amount)}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatRupiah(inv.remaining_amount)}
                            </td>
                            <td className="px-4 py-3 print:hidden">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {inv.status !== 'voided' && inv.remaining_amount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPayPartyFilter(inv.party_name);
                                      setAllocInputs({
                                        [inv.id]: {
                                          selected: true,
                                          received: String(inv.remaining_amount),
                                          discount: '0',
                                        },
                                      });
                                      setActiveTab('payment');
                                    }}
                                    className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                  >
                                    Bayar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setRecapInvoice(inv)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  title="Cetak Rekap Rincian Tagihan"
                                >
                                  <Printer className="h-3 w-3" />
                                  Rekap
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setKwitansiTarget({ payment: null, invoice: inv })}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                  title="Cetak Kwitansi"
                                >
                                  <Receipt className="h-3 w-3" />
                                  Kwitansi
                                </button>
                                {inv.status !== 'voided' && inv.paid_amount === 0 && (
                                  <button
                                    type="button"
                                    onClick={() => void handleVoidInvoice(inv)}
                                    className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                                    title="Batalkan Tagihan"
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
      {/* TAB 2: PEMBAYARAN PIUTANG (RECEIVE PAYMENT)                         */}
      {/* =================================================================== */}
      {activeTab === 'payment' && (
        <div className="space-y-5">
          <form
            onSubmit={handleReceivePayment}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Penerimaan Pembayaran Piutang (Receive Payment)
                </h2>
                <p className="text-xs text-slate-500">
                  Pilih pihak penjamin/pelanggan, akun kas/bank penerima, lalu alokasikan nominal ke
                  tagihan terbuka.
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-700">
                {outstandingInvoices.length} tagihan belum lunas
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
                  Filter Pihak Penjamin / Pelanggan
                </label>
                <input
                  type="text"
                  list="ar-parties-list"
                  value={payPartyFilter}
                  onChange={(e) => setPayPartyFilter(e.target.value)}
                  placeholder="Semua pihak / pilih..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <datalist id="ar-parties-list">
                  {uniqueParties.map((party) => (
                    <option key={party} value={party} />
                  ))}
                </datalist>
              </div>
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Akun Kas / Bank Penerima *
                </label>
                <select
                  value={payAccountId}
                  onChange={(e) => setPayAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {accountOptions.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} - {acc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Metode Bayar
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as ArPaymentMethod)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="transfer">Transfer Bank</option>
                  <option value="cash">Tunai</option>
                  <option value="giro">Giro / Cek</option>
                  <option value="qris">QRIS</option>
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. Referensi / Giro
                </label>
                <input
                  type="text"
                  value={payRefNo}
                  onChange={(e) => setPayRefNo(e.target.value)}
                  placeholder="TRF / No. Bukti"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Daftar Tagihan Terbuka untuk Dialokasikan */}
            {outstandingInvoices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Tidak ada tagihan piutang terbuka untuk filter pihak saat ini.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="px-3 py-2.5 w-10 text-center">Pilih</th>
                      <th className="px-3 py-2.5">No. Tagihan &amp; Pihak</th>
                      <th className="px-3 py-2.5">Jatuh Tempo &amp; Aging</th>
                      <th className="px-3 py-2.5 text-right">Sisa Invoice</th>
                      <th className="px-3 py-2.5 w-32 text-right">Diskon (Rp)</th>
                      <th className="px-3 py-2.5 w-40 text-right">Nominal Diterima (Rp)</th>
                      <th className="px-3 py-2.5 w-20 text-center">Cepat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {outstandingInvoices.map((inv) => {
                      const st = allocInputs[inv.id] ?? {
                        selected: false,
                        received: '',
                        discount: '0',
                      };
                      const aging = getAgingBadge(inv.due_date, inv.remaining_amount, inv.status);
                      return (
                        <tr
                          key={inv.id}
                          className={st.selected ? 'bg-emerald-50/40' : 'hover:bg-slate-50/60'}
                        >
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={st.selected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [inv.id]: {
                                    selected: checked,
                                    received: checked
                                      ? st.received || String(inv.remaining_amount)
                                      : '',
                                    discount: st.discount || '0',
                                  },
                                }));
                              }}
                              className="h-4 w-4 accent-emerald-600"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-mono font-bold text-slate-900">
                              {inv.invoice_number}
                            </p>
                            <p className="text-[11px] text-slate-600">{inv.party_name}</p>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <p className="text-slate-700">{formatDateShortID(inv.due_date)}</p>
                            <span
                              className={`mt-0.5 inline-flex rounded border px-1.5 py-0.5 text-[10px] ${aging.cls}`}
                            >
                              {aging.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(inv.remaining_amount)}
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min={0}
                              max={inv.remaining_amount}
                              value={st.discount}
                              onChange={(e) =>
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [inv.id]: {
                                    selected: true,
                                    received: st.received,
                                    discount: e.target.value,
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
                              max={inv.remaining_amount}
                              value={st.received}
                              onChange={(e) =>
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [inv.id]: {
                                    selected: true,
                                    received: e.target.value,
                                    discount: st.discount || '0',
                                  },
                                }))
                              }
                              placeholder="0"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-semibold tabular-nums focus:border-emerald-500 focus:outline-none"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [inv.id]: {
                                    selected: true,
                                    received: String(inv.remaining_amount),
                                    discount: '0',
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

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="flex-1 max-w-md">
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Catatan pembayaran / keterangan kwitansi (opsional)..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <div className="text-right text-xs">
                  <p className="text-slate-500">
                    {paymentSelectionSummary.selectedCount} tagihan · Diskon:{' '}
                    <strong className="tabular-nums">
                      {formatRupiah(paymentSelectionSummary.totalDiscount)}
                    </strong>
                  </p>
                  <p className="text-lg font-extrabold text-emerald-700 tabular-nums">
                    Diterima: {formatRupiah(paymentSelectionSummary.totalReceived)}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={saving || paymentSelectionSummary.allocations.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Simpan &amp; Terbitkan Kwitansi
                </button>
              </div>
            </div>
          </form>

          {/* Riwayat Pembayaran Piutang (Printable) */}
          <div id="printable-ar-payments" className="space-y-4">
            <PrintDocumentHeader title="Riwayat Pembayaran Piutang (A/R Payments)" store={store}>
              <p>
                Periode:{' '}
                <strong>
                  {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                  {formatDateID(`${toDate}T00:00:00+07:00`)}
                </strong>{' '}
                &middot; Jumlah Kwitansi: <strong>{filteredPayments.length}</strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3 flex items-center justify-between print:border-slate-300">
                <h3 className="text-sm font-bold text-slate-900">Riwayat Pembayaran Piutang</h3>
                <span className="text-xs text-slate-500">{filteredPayments.length} kwitansi</span>
              </div>
              {filteredPayments.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada riwayat pembayaran piutang pada periode ini.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-2.5">No. Kwitansi &amp; Tgl</th>
                        <th className="px-4 py-2.5">Pihak &amp; Tagihan</th>
                        <th className="px-4 py-2.5">Akun Penerima</th>
                        <th className="px-4 py-2.5 text-right">Diskon</th>
                        <th className="px-4 py-2.5 text-right">Nominal Diterima</th>
                        <th className="px-4 py-2.5 text-right print:hidden">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {filteredPayments.map((pay) => (
                        <tr
                          key={pay.id}
                          className={`break-inside-avoid ${
                            pay.status === 'voided' ? 'bg-slate-50/70 opacity-60' : ''
                          }`}
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-slate-900">
                              {pay.receipt_number}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShortID(pay.payment_date)}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">{pay.party_name}</p>
                            <p className="text-[11px] text-slate-500">
                              {pay.allocations.map((a) => a.invoice_number).join(', ')}
                            </p>
                            {pay.status === 'voided' && (
                              <span className="inline-flex mt-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                DIBATALKAN: {pay.void_reason}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-800">{pay.account_label}</p>
                            <p className="text-[11px] text-slate-500 uppercase">
                              {pay.payment_method}
                              {pay.reference_no ? ` · ${pay.reference_no}` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                            {formatRupiah(pay.total_discount)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-emerald-700 print:text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(pay.total_received)}
                          </td>
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setKwitansiTarget({ payment: pay, invoice: null })}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                <Printer className="h-3 w-3" />
                                Kwitansi
                              </button>
                              {pay.status === 'posted' && (
                                <button
                                  type="button"
                                  onClick={() => void handleVoidPayment(pay)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                                >
                                  <Ban className="h-3 w-3" />
                                  Void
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

      {/* =================================================================== */}
      {/* TAB 3: DAFTAR PENYELESAIAN PIUTANG (SETTLEMENT LEDGER)              */}
      {/* =================================================================== */}
      {activeTab === 'settlement' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-3 gap-3 print:hidden">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Filter Penjamin / Pelanggan
              </label>
              <input
                type="text"
                list="ar-parties-list-settlement"
                value={partyFilter}
                onChange={(e) => setPartyFilter(e.target.value)}
                placeholder="Semua pihak..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <datalist id="ar-parties-list-settlement">
                {uniqueParties.map((party) => (
                  <option key={party} value={party} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Printable Settlement Ledger */}
          <div id="printable-ar-settlement" className="space-y-4">
            <PrintDocumentHeader title="Daftar Penyelesaian Piutang (A/R Settlement)" store={store}>
              <p>
                Periode:{' '}
                <strong>
                  {formatDateID(`${fromDate}T00:00:00+07:00`)} s/d{' '}
                  {formatDateID(`${toDate}T00:00:00+07:00`)}
                </strong>
                {partyFilter ? ` · Pihak: ${partyFilter}` : ''}
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:border-slate-300 print:shadow-none print:rounded-lg">
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold text-slate-600 print:bg-slate-100">
                      <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                      <th className="px-3 py-3 whitespace-nowrap">No. Dokumen</th>
                      <th className="px-3 py-3">Tipe</th>
                      <th className="px-3 py-3">Pihak / Akun</th>
                      <th className="px-3 py-3 text-right whitespace-nowrap">Debit (Tagihan)</th>
                      <th className="px-3 py-3 text-right whitespace-nowrap">Kredit (Bayar)</th>
                      <th className="px-3 py-3 text-right whitespace-nowrap">Saldo</th>
                      <th className="px-3 py-3 whitespace-nowrap">Waktu Input</th>
                      <th className="px-4 py-3 whitespace-nowrap">User</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {/* BEGINNING BALANCE */}
                    <tr className="bg-slate-50/70 font-bold text-slate-800">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {formatDateShortID(fromDate)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-400">-</td>
                      <td className="px-3 py-2.5 uppercase tracking-wide text-[11px]">
                        Beginning Balance
                      </td>
                      <td className="px-3 py-2.5">Saldo Awal Piutang Sebelum Periode</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-400">-</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-400">-</td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(settlementData.beginningBalance)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-400">-</td>
                      <td className="px-4 py-2.5 text-slate-400">-</td>
                    </tr>

                    {settlementData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                          <Clock className="mx-auto h-6 w-6 text-slate-300 mb-1" />
                          Tidak ada mutasi penyelesaian piutang pada periode ini.
                        </td>
                      </tr>
                    ) : (
                      settlementData.rows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                            {formatDateShortID(row.date)}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {row.docNumber}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 text-[10px] font-semibold ${
                                row.debit > 0
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {row.typeLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-800">
                            <p className="font-medium">{row.partyOrAccount}</p>
                            {row.note && (
                              <p className="text-[11px] text-slate-400 truncate max-w-xs">
                                {row.note}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {row.debit > 0 ? formatRupiah(row.debit) : '-'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                            {row.credit > 0 ? formatRupiah(row.credit) : '-'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.runningBalance)}
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                            {formatDateTimeWIB(row.inputAt)}
                          </td>
                          <td className="px-4 py-2.5 text-[11px] text-slate-600 whitespace-nowrap">
                            {formatStaffName(row.userEmail, 'Owner')}
                          </td>
                        </tr>
                      ))
                    )}

                    {/* SUBTOTAL MUTASI */}
                    <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-800">
                      <td colSpan={4} className="px-4 py-2.5 text-right uppercase text-[11px]">
                        Subtotal Mutasi Periode
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(settlementData.totalDebit)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatRupiah(settlementData.totalCredit)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(settlementData.totalDebit - settlementData.totalCredit)}
                      </td>
                      <td colSpan={2} />
                    </tr>

                    {/* ENDING BALANCE */}
                    <tr className="border-t-2 border-slate-300 bg-emerald-50/70 font-extrabold text-slate-900">
                      <td colSpan={6} className="px-4 py-3 text-right uppercase text-xs">
                        Ending Balance (Saldo Akhir Piutang)
                      </td>
                      <td className="px-3 py-3 text-right text-sm text-emerald-800 print:text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(settlementData.endingBalance)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <PrintDocumentFooter store={store} />
          </div>
        </div>
      )}

      {/* Printable Modals */}
      {kwitansiTarget && (
        <ArKwitansiModal
          store={store}
          payment={kwitansiTarget.payment}
          invoice={kwitansiTarget.invoice}
          onClose={() => setKwitansiTarget(null)}
        />
      )}

      {recapInvoice && (
        <ArInvoiceRecapModal
          store={store}
          invoice={recapInvoice}
          onClose={() => setRecapInvoice(null)}
        />
      )}
    </div>
  );
}
