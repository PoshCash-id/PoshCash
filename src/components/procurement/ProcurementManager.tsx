'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ClipboardPlus,
  FileCheck2,
  PackageCheck,
  Truck,
  Plus,
  Download,
  Printer,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ArrowRight,
  Check,
  X,
  Loader2,
  Database,
  ExternalLink,
} from 'lucide-react';
import { formatDateID, formatDateShortID, formatDateTimeWIB, formatRupiah } from '@/lib/format';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { getBusinessProfile } from '@/lib/business-profile';
import { downloadStandardExcel } from '@/lib/excel-client';
import { formatStaffName } from '@/lib/staff-name';
import {
  addDaysIso,
  generateDocNumber,
  readStoreCollection,
  writeStoreCollection,
} from '@/lib/enterprise-storage';
import type { CanonicalStoreRole, Store, Supplier } from '@/types/database';
import type {
  PoStatus,
  ProcurementItem,
  ProcurementOrder,
  ProcurementReceipt,
  ProcurementRequest,
  StockDistribution,
} from '@/types/enterprise';
import {
  ProcurementPrintModal,
  type PrintableProcurementPayload,
} from './ProcurementPrintModal';

export interface CatalogOption {
  id: string;
  item_type: 'ingredient' | 'product';
  name: string;
  unit: string;
  unit_price: number;
}

interface ProcurementManagerProps {
  store: Store;
  role: CanonicalStoreRole;
  userEmail: string;
  todayIso: string;
  suppliers: Supplier[];
  catalog: CatalogOption[];
  initialStorageMode: 'supabase' | 'local_fallback';
  initialRequests: ProcurementRequest[];
  initialOrders: ProcurementOrder[];
  initialReceipts: ProcurementReceipt[];
  initialDistributions: StockDistribution[];
}

type StageTab = 'pr' | 'po' | 'grn' | 'dist';

function getProcItemKey(item: ProcurementItem): string {
  if (item.ref_id) {
    return `${item.item_type}:${item.ref_id.toLowerCase()}`;
  }
  return `name:${item.name.trim().toLowerCase()}`;
}

function computePoStatusFromReceipts(
  po: ProcurementOrder,
  allReceipts: ProcurementReceipt[]
): PoStatus {
  const orderedMap = new Map<string, number>();
  for (const it of po.items) {
    const qty = Number(it.qty_ordered ?? it.qty_requested ?? 0);
    if (qty <= 0) continue;
    const key = getProcItemKey(it);
    orderedMap.set(key, (orderedMap.get(key) ?? 0) + qty);
  }

  const receivedMap = new Map<string, number>();
  let totalReceived = 0;
  for (const r of allReceipts) {
    if (r.status === 'voided') continue;
    if (r.po_id !== po.id && r.po_number !== po.po_number) continue;
    for (const it of r.items) {
      const qty = Number(it.qty_received ?? 0);
      if (qty <= 0) continue;
      totalReceived += qty;
      const key = getProcItemKey(it);
      receivedMap.set(key, (receivedMap.get(key) ?? 0) + qty);
    }
  }

  let fullyReceived = orderedMap.size > 0;
  for (const [key, orderedQty] of orderedMap.entries()) {
    if ((receivedMap.get(key) ?? 0) + 0.0001 < orderedQty) {
      fullyReceived = false;
      break;
    }
  }

  if (fullyReceived) return 'received';
  if (totalReceived > 0) return 'partial_received';
  return po.status;
}

function createEmptyProcItem(): ProcurementItem {
  return {
    id: `pi-${Math.random().toString(36).slice(2, 9)}`,
    item_type: 'custom',
    ref_id: null,
    name: '',
    unit: 'pcs',
    qty_requested: 1,
    qty_ordered: 1,
    qty_received: 1,
    qty_rejected: 0,
    qty_distributed: 1,
    unit_price: 0,
    subtotal: 0,
  };
}

export function ProcurementManager({
  store,
  role,
  userEmail,
  todayIso,
  suppliers,
  catalog,
  initialStorageMode,
  initialRequests,
  initialOrders,
  initialReceipts,
  initialDistributions,
}: ProcurementManagerProps) {
  const isOwner = role === 'owner';
  const businessProfile = getBusinessProfile(store.business_type);
  const unitLocations = businessProfile.terms.procurementUnits;

  const [activeTab, setActiveTab] = useState<StageTab>('pr');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local_fallback'>(initialStorageMode);
  const [requests, setRequests] = useState<ProcurementRequest[]>(initialRequests);
  const [orders, setOrders] = useState<ProcurementOrder[]>(initialOrders);
  const [receipts, setReceipts] = useState<ProcurementReceipt[]>(initialReceipts);
  const [distributions, setDistributions] = useState<StockDistribution[]>(initialDistributions);

  // Form visibility
  const [showPrForm, setShowPrForm] = useState(false);
  const [showPoForm, setShowPoForm] = useState(false);
  const [showGrnForm, setShowGrnForm] = useState(false);
  const [showDistForm, setShowDistForm] = useState(false);

  // PR Form
  const [prDate, setPrDate] = useState(todayIso);
  const [prNeededDate, setPrNeededDate] = useState(addDaysIso(todayIso, 3));
  const [prUnit, setPrUnit] = useState(businessProfile.terms.defaultRequesterUnit);
  const [prPriority, setPrPriority] = useState<'normal' | 'segera' | 'mendesak'>('normal');
  const [prNotes, setPrNotes] = useState('');
  const [prItems, setPrItems] = useState<ProcurementItem[]>([createEmptyProcItem()]);

  // PO Form
  const [poDate, setPoDate] = useState(todayIso);
  const [poExpectedDate, setPoExpectedDate] = useState(addDaysIso(todayIso, 5));
  const [poPrId, setPoPrId] = useState<string | null>(null);
  const [poPrNumber, setPoPrNumber] = useState<string | null>(null);
  const [poSupplierId, setPoSupplierId] = useState<string>('');
  const [poSupplierName, setPoSupplierName] = useState('');
  const [poTerms, setPoTerms] = useState('TOP 30 Hari');
  const [poTaxRate, setPoTaxRate] = useState('11');
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState<ProcurementItem[]>([createEmptyProcItem()]);

  // GRN Form
  const [grnDate, setGrnDate] = useState(todayIso);
  const [grnPoId, setGrnPoId] = useState<string | null>(null);
  const [grnPoNumber, setGrnPoNumber] = useState<string | null>(null);
  const [grnSupplierId, setGrnSupplierId] = useState<string>('');
  const [grnSupplierName, setGrnSupplierName] = useState('');
  const [grnDeliveryNote, setGrnDeliveryNote] = useState('');
  const [grnInvoiceNo, setGrnInvoiceNo] = useState('');
  const [grnWarehouse, setGrnWarehouse] = useState(unitLocations[0] ?? 'Gudang Utama');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnItems, setGrnItems] = useState<ProcurementItem[]>([createEmptyProcItem()]);

  // Distribution Form
  const [distDate, setDistDate] = useState(todayIso);
  const [distFrom, setDistFrom] = useState(unitLocations[0] ?? 'Gudang Utama');
  const [distTo, setDistTo] = useState(businessProfile.terms.defaultTargetUnit);
  const [distGrnRef, setDistGrnRef] = useState('');
  const [distPrRef, setDistPrRef] = useState('');
  const [distNotes, setDistNotes] = useState('');
  const [distItems, setDistItems] = useState<ProcurementItem[]>([createEmptyProcItem()]);

  const [printPayload, setPrintPayload] = useState<PrintableProcurementPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Load local_fallback collections
  useEffect(() => {
    if (storageMode === 'local_fallback') {
      setRequests(readStoreCollection<ProcurementRequest>(store.id, 'procurement_requests', []));
      setOrders(readStoreCollection<ProcurementOrder>(store.id, 'procurement_orders', []));
      setReceipts(readStoreCollection<ProcurementReceipt>(store.id, 'procurement_receipts', []));
      setDistributions(readStoreCollection<StockDistribution>(store.id, 'stock_distributions', []));
    }
  }, [storageMode, store.id]);

  function persistLocal(
    nextPr = requests,
    nextPo = orders,
    nextGrn = receipts,
    nextDist = distributions
  ) {
    setRequests(nextPr);
    setOrders(nextPo);
    setReceipts(nextGrn);
    setDistributions(nextDist);
    writeStoreCollection(store.id, 'procurement_requests', nextPr);
    writeStoreCollection(store.id, 'procurement_orders', nextPo);
    writeStoreCollection(store.id, 'procurement_receipts', nextGrn);
    writeStoreCollection(store.id, 'stock_distributions', nextDist);
  }

  function applyCatalogToList(
    setter: React.Dispatch<React.SetStateAction<ProcurementItem[]>>,
    index: number,
    catalogId: string
  ) {
    if (!catalogId) {
      setter((prev) =>
        prev.map((it, idx) =>
          idx !== index
            ? it
            : {
                ...it,
                item_type: 'custom',
                ref_id: null,
              }
        )
      );
      return;
    }
    const found = catalog.find((c) => c.id === catalogId);
    if (!found) return;
    setter((prev) =>
      prev.map((it, idx) =>
        idx !== index
          ? it
          : {
              ...it,
              item_type: found.item_type,
              ref_id: found.id,
              name: found.name,
              unit: found.unit,
              unit_price: found.unit_price,
              subtotal:
                Number(it.qty_received ?? it.qty_ordered ?? it.qty_requested ?? 1) *
                found.unit_price,
            }
      )
    );
  }

  // Konversi 1-klik: PR -> PO
  function startPoFromPr(pr: ProcurementRequest) {
    setPoPrId(pr.id);
    setPoPrNumber(pr.pr_number);
    setPoDate(todayIso);
    setPoExpectedDate(pr.needed_date || addDaysIso(todayIso, 5));
    setPoNotes(`Pesanan dari PR ${pr.pr_number} (${pr.requester_unit})`);
    setPoItems(
      pr.items.map((it) => ({
        ...it,
        qty_ordered: it.qty_requested,
        subtotal: it.qty_requested * it.unit_price,
      }))
    );
    setActiveTab('po');
    setShowPoForm(true);
  }

  // Konversi 1-klik: PO -> GRN (hitung sisa kuantitas jika sebelumnya sudah diterima sebagian)
  function startGrnFromPo(po: ProcurementOrder) {
    const receivedByKey = new Map<string, number>();
    for (const r of receipts) {
      if (r.status === 'voided') continue;
      if (r.po_id !== po.id && r.po_number !== po.po_number) continue;
      for (const item of r.items) {
        const key = getProcItemKey(item);
        receivedByKey.set(key, (receivedByKey.get(key) ?? 0) + Number(item.qty_received ?? 0));
      }
    }

    setGrnPoId(po.id);
    setGrnPoNumber(po.po_number);
    setGrnSupplierId(po.supplier_id ?? '');
    setGrnSupplierName(po.supplier_name);
    setGrnDate(todayIso);
    setGrnNotes(
      po.status === 'partial_received'
        ? `Penerimaan lanjutan atas PO ${po.po_number}`
        : `Penerimaan atas PO ${po.po_number}`
    );
    setGrnItems(
      po.items.map((it) => {
        const ordered = Number(it.qty_ordered ?? it.qty_requested ?? 1);
        const alreadyReceived = receivedByKey.get(getProcItemKey(it)) ?? 0;
        const remaining = Math.max(0, Math.round((ordered - alreadyReceived) * 1000) / 1000);
        const suggestedQty = remaining > 0 ? remaining : ordered;
        return {
          ...it,
          qty_ordered: ordered,
          qty_received: suggestedQty,
          qty_rejected: 0,
          subtotal: suggestedQty * it.unit_price,
        };
      })
    );
    setActiveTab('grn');
    setShowGrnForm(true);
  }

  // Konversi 1-klik: GRN -> Distribusi Barang
  function startDistFromGrn(grn: ProcurementReceipt) {
    setDistGrnRef(grn.grn_number);
    setDistPrRef('');
    setDistFrom(grn.warehouse_name || unitLocations[0] || 'Gudang Utama');
    setDistTo(businessProfile.terms.defaultTargetUnit);
    setDistDate(todayIso);
    setDistNotes(`Distribusi stok dari penerimaan ${grn.grn_number}`);
    setDistItems(
      grn.items.map((it) => {
        const qty = Number(it.qty_received ?? it.qty_ordered ?? it.qty_requested ?? 1);
        return {
          ...it,
          qty_requested: qty,
          qty_ordered: qty,
          qty_distributed: qty,
          subtotal: qty * it.unit_price,
        };
      })
    );
    setActiveTab('dist');
    setShowDistForm(true);
  }

  // Submit PR
  async function handleCreatePr(e: React.FormEvent) {
    e.preventDefault();
    const valid = prItems
      .filter((i) => i.name.trim() && i.qty_requested > 0)
      .map((i) => ({ ...i, subtotal: i.qty_requested * i.unit_price }));
    if (valid.length === 0) {
      setFeedback({ type: 'error', text: 'Tambahkan minimal 1 item permintaan pembelian.' });
      return;
    }

    const total = valid.reduce((s, i) => s + i.subtotal, 0);
    const newPr: ProcurementRequest = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `pr-${Date.now()}`,
      store_id: store.id,
      pr_number: generateDocNumber('PR', prDate),
      pr_date: prDate,
      needed_date: prNeededDate || null,
      requester_unit: prUnit,
      priority: prPriority,
      notes: prNotes.trim() || null,
      items: valid,
      estimated_total: total,
      status: isOwner ? 'approved' : 'pending_approval',
      created_by_email: userEmail,
      approved_by: isOwner ? userEmail : null,
      approved_at: isOwner ? new Date().toISOString() : null,
      created_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: store.id, action: 'create_pr', pr: newPr }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        pr?: ProcurementRequest;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membuat Purchase Request.' });
        return;
      }
      const saved = json.pr ?? newPr;
      const nextPr = [saved, ...requests];
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        persistLocal(nextPr, orders, receipts, distributions);
      } else {
        setRequests(nextPr);
      }
      setShowPrForm(false);
      setPrNotes('');
      setPrItems([createEmptyProcItem()]);
      setFeedback({
        type: 'success',
        text: `Purchase Request ${saved.pr_number} berhasil dibuat.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdatePrStatus(pr: ProcurementRequest, status: 'approved' | 'rejected') {
    setSaving(true);
    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'update_pr_status',
          pr_id: pr.id,
          status,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal memperbarui status PR.' });
        return;
      }
      const nextPr = requests.map((row) =>
        row.id === pr.id
          ? {
              ...row,
              status,
              approved_by: status === 'approved' ? userEmail : row.approved_by,
              approved_at: status === 'approved' ? new Date().toISOString() : row.approved_at,
            }
          : row
      );
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        persistLocal(nextPr, orders, receipts, distributions);
      } else {
        setRequests(nextPr);
      }
      setFeedback({
        type: 'success',
        text: `PR ${pr.pr_number} ${status === 'approved' ? 'disetujui' : 'ditolak'}.`,
      });
    } finally {
      setSaving(false);
    }
  }

  // Submit PO
  const poSubtotal = useMemo(
    () =>
      poItems.reduce(
        (s, i) => s + Number(i.qty_ordered ?? i.qty_requested ?? 0) * Number(i.unit_price || 0),
        0
      ),
    [poItems]
  );
  const poTaxAmt = Math.round((poSubtotal * (Math.max(0, Number(poTaxRate) || 0))) / 100);
  const poTotal = poSubtotal + poTaxAmt;

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    if (!poSupplierName.trim()) {
      setFeedback({ type: 'error', text: 'Supplier tujuan PO wajib dipilih.' });
      return;
    }
    const valid = poItems
      .filter((i) => i.name.trim() && (i.qty_ordered ?? i.qty_requested) > 0)
      .map((i) => {
        const qty = Number(i.qty_ordered ?? i.qty_requested ?? 1);
        return { ...i, qty_ordered: qty, subtotal: qty * i.unit_price };
      });
    if (valid.length === 0) {
      setFeedback({ type: 'error', text: 'Tambahkan minimal 1 item pada Purchase Order.' });
      return;
    }

    const newPo: ProcurementOrder = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `po-${Date.now()}`,
      store_id: store.id,
      po_number: generateDocNumber('PO', poDate),
      po_date: poDate,
      expected_date: poExpectedDate || null,
      pr_id: poPrId,
      pr_number: poPrNumber,
      supplier_id: poSupplierId || null,
      supplier_name: poSupplierName.trim(),
      payment_terms: poTerms,
      notes: poNotes.trim() || null,
      items: valid,
      subtotal: poSubtotal,
      tax_rate: Math.max(0, Number(poTaxRate) || 0),
      tax_amount: poTaxAmt,
      total_amount: poTotal,
      status: 'sent',
      created_by_email: userEmail,
      created_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: store.id, action: 'create_po', po: newPo }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        po?: ProcurementOrder;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membuat Purchase Order.' });
        return;
      }
      const saved = json.po ?? newPo;
      const nextPo = [saved, ...orders];
      const nextPr = poPrId
        ? requests.map((r) =>
            r.id === poPrId
              ? { ...r, status: 'converted_po' as const, po_number: saved.po_number }
              : r
          )
        : requests;

      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        persistLocal(nextPr, nextPo, receipts, distributions);
      } else {
        setRequests(nextPr);
        setOrders(nextPo);
      }
      setShowPoForm(false);
      setPoPrId(null);
      setPoPrNumber(null);
      setPoNotes('');
      setPoItems([createEmptyProcItem()]);
      setFeedback({
        type: 'success',
        text: `Purchase Order ${saved.po_number} (${saved.supplier_name}) berhasil diterbitkan.`,
      });
    } finally {
      setSaving(false);
    }
  }

  // Submit GRN
  const grnTotal = useMemo(
    () =>
      grnItems.reduce(
        (s, i) => s + Number(i.qty_received ?? 0) * Number(i.unit_price || 0),
        0
      ),
    [grnItems]
  );

  async function handleCreateGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!grnSupplierName.trim()) {
      setFeedback({ type: 'error', text: 'Supplier pengirim barang wajib diisi.' });
      return;
    }
    const valid = grnItems
      .filter((i) => i.name.trim() && (i.qty_received ?? 0) > 0)
      .map((i) => ({
        ...i,
        subtotal: Number(i.qty_received ?? 0) * Number(i.unit_price || 0),
      }));
    if (valid.length === 0) {
      setFeedback({ type: 'error', text: 'Masukkan minimal 1 item dengan Qty Diterima > 0.' });
      return;
    }

    const newGrn: ProcurementReceipt = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `grn-${Date.now()}`,
      store_id: store.id,
      grn_number: generateDocNumber('GRN', grnDate),
      receipt_date: grnDate,
      po_id: grnPoId,
      po_number: grnPoNumber,
      supplier_id: grnSupplierId || null,
      supplier_name: grnSupplierName.trim(),
      delivery_note_no: grnDeliveryNote.trim() || null,
      supplier_invoice_no: grnInvoiceNo.trim() || null,
      warehouse_name: grnWarehouse,
      notes: grnNotes.trim() || null,
      items: valid,
      total_amount: grnTotal,
      status: 'received',
      received_by_email: userEmail,
      created_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: store.id, action: 'create_grn', grn: newGrn }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        grn?: ProcurementReceipt;
        po_status?: PoStatus | null;
        stock_sync?: {
          synced_products: number;
          synced_ingredients: number;
          skipped_custom: number;
          warnings: string[];
        };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mencatat Penerimaan Barang.' });
        return;
      }
      const saved = json.grn ?? newGrn;
      const nextGrn = [saved, ...receipts];
      const nextPo = grnPoId
        ? orders.map((o) => {
            if (o.id !== grnPoId) return o;
            const resolvedStatus =
              json.po_status ?? computePoStatusFromReceipts(o, nextGrn);
            return { ...o, status: resolvedStatus };
          })
        : orders;

      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        persistLocal(requests, nextPo, nextGrn, distributions);
      } else {
        setOrders(nextPo);
        setReceipts(nextGrn);
      }
      setShowGrnForm(false);
      setGrnPoId(null);
      setGrnPoNumber(null);
      setGrnDeliveryNote('');
      setGrnInvoiceNo('');
      setGrnNotes('');
      setGrnItems([createEmptyProcItem()]);

      const syncedTotal =
        (json.stock_sync?.synced_products ?? 0) + (json.stock_sync?.synced_ingredients ?? 0);
      const syncMsg =
        syncedTotal > 0
          ? ` ${syncedTotal} item katalog otomatis masuk stok fisik & kartu stok.`
          : json.stock_sync && json.stock_sync.skipped_custom > 0
            ? ' Item manual (non-katalog) tidak menambah stok katalog.'
            : '';
      const poStatusLabel =
        json.po_status === 'partial_received'
          ? ' Status PO: Diterima Sebagian.'
          : json.po_status === 'received'
            ? ' Status PO: Diterima Penuh.'
            : '';
      const warnMsg =
        json.stock_sync?.warnings && json.stock_sync.warnings.length > 0
          ? ` Catatan: ${json.stock_sync.warnings[0]}`
          : '';

      setFeedback({
        type: 'success',
        text: `Penerimaan Barang ${saved.grn_number} dicatat & siap ditarik menjadi Hutang A/P.${syncMsg}${poStatusLabel}${warnMsg}`,
      });
    } finally {
      setSaving(false);
    }
  }

  // Submit Distribusi Barang
  const distTotal = useMemo(
    () =>
      distItems.reduce(
        (s, i) => s + Number(i.qty_distributed ?? 0) * Number(i.unit_price || 0),
        0
      ),
    [distItems]
  );

  async function handleCreateDist(e: React.FormEvent) {
    e.preventDefault();
    if (distFrom === distTo) {
      setFeedback({ type: 'error', text: 'Gudang/unit asal dan tujuan distribusi harus berbeda.' });
      return;
    }
    const valid = distItems
      .filter((i) => i.name.trim() && (i.qty_distributed ?? 0) > 0)
      .map((i) => ({
        ...i,
        subtotal: Number(i.qty_distributed ?? 0) * Number(i.unit_price || 0),
      }));
    if (valid.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Tambahkan minimal 1 item dengan Jumlah Didistribusi > 0.',
      });
      return;
    }

    const newDist: StockDistribution = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `dist-${Date.now()}`,
      store_id: store.id,
      dist_number: generateDocNumber('DIST', distDate),
      dist_date: distDate,
      from_location: distFrom,
      to_location: distTo,
      grn_reference: distGrnRef.trim() || null,
      pr_reference: distPrRef.trim() || null,
      notes: distNotes.trim() || null,
      items: valid,
      total_amount: distTotal,
      status: 'pending_verify',
      sent_by_email: userEmail,
      verified_by_email: null,
      verified_at: null,
      created_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'create_distribution',
          distribution: newDist,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        distribution?: StockDistribution;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mencatat distribusi barang.' });
        return;
      }
      const saved = json.distribution ?? newDist;
      const nextDist = [saved, ...distributions];
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        setStorageMode('local_fallback');
        persistLocal(requests, orders, receipts, nextDist);
      } else {
        setDistributions(nextDist);
      }
      setShowDistForm(false);
      setDistGrnRef('');
      setDistPrRef('');
      setDistNotes('');
      setDistItems([createEmptyProcItem()]);
      setFeedback({
        type: 'success',
        text: `Distribusi ${saved.dist_number} (${saved.from_location} → ${saved.to_location}) dibuat. Menunggu verifikasi penerima.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyDistribution(dist: StockDistribution) {
    setSaving(true);
    try {
      const res = await fetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          action: 'verify_distribution',
          dist_id: dist.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        storageMode?: 'supabase' | 'local_fallback';
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal memverifikasi distribusi.' });
        return;
      }
      const nextDist = distributions.map((d) =>
        d.id === dist.id
          ? {
              ...d,
              status: 'verified' as const,
              verified_by_email: userEmail,
              verified_at: new Date().toISOString(),
            }
          : d
      );
      if (json.storageMode === 'local_fallback' || storageMode === 'local_fallback') {
        persistLocal(requests, orders, receipts, nextDist);
      } else {
        setDistributions(nextDist);
      }
      setFeedback({
        type: 'success',
        text: `Distribusi ${dist.dist_number} telah diverifikasi oleh ${formatStaffName(userEmail, 'Petugas')}.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      if (activeTab === 'pr') {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `rekap-purchase-request-${todayIso}.xlsx`,
          sheets: [
            {
              name: 'Purchase Request',
              title: `${store.name} — Rekap Purchase Request (PR)`,
              columns: [
                { header: 'No. PR', key: 'no', width: 20 },
                { header: 'Tanggal', key: 'tgl', width: 14, align: 'center' },
                { header: 'Unit Peminta', key: 'unit', width: 24 },
                { header: 'Prioritas', key: 'prio', width: 12, align: 'center' },
                { header: 'Jml Item', key: 'cnt', width: 10, align: 'right' },
                { header: 'Estimasi Nilai', key: 'est', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Status', key: 'status', width: 16, align: 'center' },
                { header: 'No. PO', key: 'po', width: 18 },
              ],
              rows: requests.map((r) => ({
                no: r.pr_number,
                tgl: r.pr_date,
                unit: r.requester_unit,
                prio: r.priority.toUpperCase(),
                cnt: r.items.length,
                est: Number(r.estimated_total || 0),
                status: r.status.toUpperCase(),
                po: r.po_number || '-',
              })),
            },
          ],
        });
      } else if (activeTab === 'po') {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `rekap-purchase-order-${todayIso}.xlsx`,
          sheets: [
            {
              name: 'Purchase Order',
              title: `${store.name} — Rekap Purchase Order (PO / SP)`,
              columns: [
                { header: 'No. PO', key: 'no', width: 20 },
                { header: 'Tanggal', key: 'tgl', width: 14, align: 'center' },
                { header: 'Supplier', key: 'sup', width: 26 },
                { header: 'Ref. PR', key: 'pr', width: 18 },
                { header: 'Termin', key: 'top', width: 14 },
                { header: 'Total PO', key: 'total', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Status', key: 'status', width: 16, align: 'center' },
              ],
              rows: orders.map((o) => ({
                no: o.po_number,
                tgl: o.po_date,
                sup: o.supplier_name,
                pr: o.pr_number || '-',
                top: o.payment_terms,
                total: Number(o.total_amount || 0),
                status: o.status.toUpperCase(),
              })),
            },
          ],
        });
      } else if (activeTab === 'grn') {
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `rekap-penerimaan-grn-${todayIso}.xlsx`,
          sheets: [
            {
              name: 'Penerimaan GRN',
              title: `${store.name} — Rekap Penerimaan Barang (GRN)`,
              columns: [
                { header: 'No. GRN', key: 'no', width: 20 },
                { header: 'Tanggal', key: 'tgl', width: 14, align: 'center' },
                { header: 'Supplier', key: 'sup', width: 24 },
                { header: 'Ref. PO', key: 'po', width: 18 },
                { header: 'Surat Jalan', key: 'sj', width: 18 },
                { header: 'Invoice Supplier', key: 'inv', width: 18 },
                { header: 'Gudang', key: 'wh', width: 18 },
                { header: 'Total Nilai', key: 'total', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Status A/P', key: 'ap', width: 18, align: 'center' },
              ],
              rows: receipts.map((g) => ({
                no: g.grn_number,
                tgl: g.receipt_date,
                sup: g.supplier_name,
                po: g.po_number || '-',
                sj: g.delivery_note_no || '-',
                inv: g.supplier_invoice_no || '-',
                wh: g.warehouse_name,
                total: Number(g.total_amount || 0),
                ap: g.ap_bill_number || g.status.toUpperCase(),
              })),
            },
          ],
        });
      } else {
        // Distribusi Barang — rinci per item sesuai kolom jumlah dipesan vs didistribusi, harga satuan, nominal
        const flatRows: Record<string, string | number>[] = [];
        for (const d of distributions) {
          for (const it of d.items) {
            const ordered = Number(it.qty_ordered ?? it.qty_requested ?? 0);
            const sent = Number(it.qty_distributed ?? 0);
            flatRows.push({
              no: d.dist_number,
              tgl: d.dist_date,
              asal: d.from_location,
              tujuan: d.to_location,
              barang: it.name,
              dipesan: ordered,
              didistribusi: sent,
              satuan: it.unit,
              harga: Number(it.unit_price || 0),
              nominal: sent * Number(it.unit_price || 0),
              status: d.status === 'verified' ? 'TERVERIFIKASI' : 'MENUNGGU VERIFIKASI',
              verifikator: d.verified_by_email ? formatStaffName(d.verified_by_email, 'Petugas') : '-',
            });
          }
        }
        await downloadStandardExcel({
          storeId: store.id,
          storeName: store.name,
          filename: `rekap-distribusi-barang-${todayIso}.xlsx`,
          sheets: [
            {
              name: 'Distribusi Barang',
              title: `${store.name} — Rekapitulasi Distribusi Barang Antar Gudang / Unit`,
              columns: [
                { header: 'No. Distribusi', key: 'no', width: 18 },
                { header: 'Tanggal', key: 'tgl', width: 12, align: 'center' },
                { header: 'Dari Lokasi', key: 'asal', width: 18 },
                { header: 'Ke Lokasi', key: 'tujuan', width: 20 },
                { header: 'Nama Barang', key: 'barang', width: 26 },
                { header: 'Jml Dipesan', key: 'dipesan', width: 13, align: 'right', numFmt: '#,##0' },
                {
                  header: 'Jml Didistribusi',
                  key: 'didistribusi',
                  width: 15,
                  align: 'right',
                  numFmt: '#,##0',
                },
                { header: 'Satuan', key: 'satuan', width: 10, align: 'center' },
                {
                  header: 'Harga Satuan',
                  key: 'harga',
                  width: 16,
                  align: 'right',
                  numFmt: '#,##0',
                },
                { header: 'Nominal', key: 'nominal', width: 18, align: 'right', numFmt: '#,##0' },
                { header: 'Status', key: 'status', width: 18, align: 'center' },
                { header: 'Verifikator', key: 'verifikator', width: 20 },
              ],
              rows: flatRows,
              summaryRows: [
                {
                  accent: 'total',
                  values: {
                    no: 'TOTAL NILAI DISTRIBUSI',
                    nominal: distributions.reduce((s, d) => s + Number(d.total_amount || 0), 0),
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

  const pipelineSteps = [
    {
      id: 'pr' as const,
      step: '01',
      label: 'Purchase Request',
      sub: `${requests.length} permintaan`,
      icon: ClipboardPlus,
      visible: true,
    },
    {
      id: 'po' as const,
      step: '02',
      label: 'Purchase Order (SP)',
      sub: `${orders.length} pesanan supplier`,
      icon: FileCheck2,
      visible: isOwner,
    },
    {
      id: 'grn' as const,
      step: '03',
      label: 'Penerimaan (GRN)',
      sub: `${receipts.length} penerimaan → A/P`,
      icon: PackageCheck,
      visible: isOwner,
    },
    {
      id: 'dist' as const,
      step: '04',
      label: 'Distribusi Barang',
      sub: `${distributions.length} mutasi unit`,
      icon: Truck,
      visible: true,
    },
  ].filter((s) => s.visible);

  return (
    <div className="space-y-5 animate-posh-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">
              Pengadaan Hulu &amp; Distribusi Barang
            </h1>
            {storageMode === 'local_fallback' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                <Database className="h-3 w-3" />
                Penyimpanan Lokal (Jalankan migrasi 019 untuk sinkron DB)
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            {isOwner
              ? 'Alur terhubung: Purchase Request (PR) → Purchase Order (PO) → Penerimaan (GRN) → Hutang A/P & Distribusi antar unit.'
              : 'Ajukan Purchase Request kebutuhan produksi dan verifikasi Distribusi Barang masuk ke unit Anda.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-600" />
            Cetak Rekap A4
          </button>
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
          {isOwner && (
            <Link
              href="/finance/payables"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Modul Hutang (A/P)
              <ExternalLink className="h-3.5 w-3.5 text-emerald-600" />
            </Link>
          )}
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

      {/* Visual 4-Stage Pipeline Stepper */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isOwner ? 'lg:grid-cols-4' : 'lg:grid-cols-2'
        } gap-3 print:hidden`}
      >
        {pipelineSteps.map((st) => {
          const Icon = st.icon;
          const active = activeTab === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setActiveTab(st.id)}
              className={`text-left rounded-2xl border p-4 transition-all ${
                active
                  ? 'border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/15 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
                    active ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="font-mono text-[11px] font-bold text-slate-400">
                  TAHAP {st.step}
                </span>
              </div>
              <p className="mt-3 text-sm font-bold text-slate-900">{st.label}</p>
              <p className="mt-0.5 text-xs text-slate-500">{st.sub}</p>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* STAGE 1: PURCHASE REQUEST (PR)                                      */}
      {/* =================================================================== */}
      {activeTab === 'pr' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between print:hidden">
            <h2 className="text-base font-bold text-slate-900">
              1. Daftar Permintaan Pembelian (Purchase Request)
            </h2>
            <button
              type="button"
              onClick={() => setShowPrForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Buat Purchase Request
            </button>
          </div>

          {showPrForm && (
            <form
              onSubmit={handleCreatePr}
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">Form Purchase Request (PR) Baru</h3>
                <button
                  type="button"
                  onClick={() => setShowPrForm(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal PR *
                  </label>
                  <input
                    type="date"
                    required
                    value={prDate}
                    onChange={(e) => setPrDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Dibutuhkan
                  </label>
                  <input
                    type="date"
                    value={prNeededDate}
                    min={prDate}
                    onChange={(e) => setPrNeededDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit / Bagian Peminta
                  </label>
                  <select
                    value={prUnit}
                    onChange={(e) => setPrUnit(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {unitLocations.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Prioritas
                  </label>
                  <select
                    value={prPriority}
                    onChange={(e) =>
                      setPrPriority(e.target.value as 'normal' | 'segera' | 'mendesak')
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="normal">Normal</option>
                    <option value="segera">Segera</option>
                    <option value="mendesak">Mendesak</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Item Diminta</span>
                  <button
                    type="button"
                    onClick={() => setPrItems((prev) => [...prev, createEmptyProcItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah Baris
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2 w-44">Ambil dari Katalog</th>
                        <th className="px-2 py-2">Nama Barang / Bahan</th>
                        <th className="px-2 py-2 w-20 text-right">Qty</th>
                        <th className="px-2 py-2 w-20">Satuan</th>
                        <th className="px-2 py-2 w-32 text-right">Est. Harga</th>
                        <th className="px-3 py-2 w-28 text-right">Subtotal</th>
                        <th className="px-2 py-2 w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {prItems.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <select
                              value={it.ref_id ?? ''}
                              onChange={(e) => applyCatalogToList(setPrItems, idx, e.target.value)}
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                            >
                              <option value="">-- Input manual --</option>
                              {catalog.map((c) => (
                                <option key={c.id} value={c.id}>
                                  [{c.item_type === 'ingredient' ? 'Bahan' : 'Produk'}] {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.name}
                              onChange={(e) =>
                                setPrItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, name: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="Nama bahan baku / barang..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              value={it.qty_requested}
                              onChange={(e) =>
                                setPrItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, qty_requested: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) =>
                                setPrItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, unit: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.unit_price}
                              onChange={(e) =>
                                setPrItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unit_price: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupiah(it.qty_requested * it.unit_price)}
                          </td>
                          <td className="p-2 text-center">
                            {prItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPrItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-slate-400 hover:text-red-600"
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

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="text"
                  value={prNotes}
                  onChange={(e) => setPrNotes(e.target.value)}
                  placeholder="Catatan kebutuhan produksi / pengadaan..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPrForm(false)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Ajukan PR
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* PR Table (Printable) */}
          <div id="printable-procurement-report" className="space-y-4">
            <PrintDocumentHeader title="Rekap Permintaan Pembelian (Purchase Request)" store={store}>
              <p>
                Per Tanggal: <strong>{formatDateID(`${todayIso}T00:00:00+07:00`)}</strong> &middot;
                Total Dokumen: <strong>{requests.length} PR</strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              {requests.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Belum ada Purchase Request. Klik &ldquo;Buat Purchase Request&rdquo; untuk memulai
                  siklus pengadaan hulu.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-3">No. PR &amp; Tgl</th>
                        <th className="px-3 py-3">Unit Peminta</th>
                        <th className="px-3 py-3">Ringkasan Item</th>
                        <th className="px-3 py-3 text-right">Estimasi</th>
                        <th className="px-3 py-3 text-center">Status</th>
                        <th className="px-4 py-3 text-right print:hidden">Aksi Lanjutan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {requests.map((pr) => (
                        <tr key={pr.id} className="hover:bg-slate-50/60 break-inside-avoid">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-slate-900">{pr.pr_number}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShortID(pr.pr_date)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">{pr.requester_unit}</p>
                            <p className="text-[11px] text-slate-500">
                              <span className="capitalize">Prioritas: {pr.priority}</span> ·{' '}
                              {formatStaffName(pr.created_by_email, 'Petugas')}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-slate-700">
                            {pr.items.slice(0, 2).map((it) => (
                              <p key={it.id}>
                                • {it.name} ({it.qty_requested} {it.unit})
                              </p>
                            ))}
                            {pr.items.length > 2 && (
                              <p className="text-[11px] text-slate-400">
                                +{pr.items.length - 2} item lainnya
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap">
                            {formatRupiah(pr.estimated_total)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                pr.status === 'converted_po'
                                  ? 'bg-blue-100 text-blue-800'
                                  : pr.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : pr.status === 'rejected'
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {pr.status === 'converted_po'
                                ? `PO: ${pr.po_number}`
                                : pr.status === 'approved'
                                  ? 'Disetujui'
                                  : pr.status === 'rejected'
                                    ? 'Ditolak'
                                    : 'Menunggu Approval'}
                            </span>
                          </td>
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPrintPayload({ kind: 'pr', doc: pr })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Printer className="h-3 w-3" />
                                Cetak PR
                              </button>
                              {isOwner && pr.status === 'pending_approval' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleUpdatePrStatus(pr, 'approved')}
                                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                  >
                                    Setujui
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleUpdatePrStatus(pr, 'rejected')}
                                    className="rounded-lg border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                                  >
                                    Tolak
                                  </button>
                                </>
                              )}
                              {isOwner && pr.status === 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => startPoFromPr(pr)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  Konversi ke PO
                                  <ArrowRight className="h-3 w-3" />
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

            <PrintDocumentFooter store={store} printedBy={userEmail} />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STAGE 2: PURCHASE ORDER (PO / SP KE SUPPLIER) — OWNER ONLY          */}
      {/* =================================================================== */}
      {activeTab === 'po' && isOwner && (
        <div className="space-y-4">
          <div className="flex items-center justify-between print:hidden">
            <h2 className="text-base font-bold text-slate-900">
              2. Purchase Order (Pesanan / SP ke Supplier)
            </h2>
            <button
              type="button"
              onClick={() => setShowPoForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Buat Purchase Order
            </button>
          </div>

          {showPoForm && (
            <form
              onSubmit={handleCreatePo}
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Form Purchase Order (PO / Surat Pesanan)
                  </h3>
                  {poPrNumber && (
                    <p className="text-xs text-emerald-700 font-medium">
                      Tarik otomatis dari PR: {poPrNumber}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowPoForm(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal PO *
                  </label>
                  <input
                    type="date"
                    required
                    value={poDate}
                    onChange={(e) => setPoDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Estimasi Tiba
                  </label>
                  <input
                    type="date"
                    value={poExpectedDate}
                    min={poDate}
                    onChange={(e) => setPoExpectedDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier *
                  </label>
                  <input
                    type="text"
                    required
                    list="po-suppliers-list"
                    value={poSupplierName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPoSupplierName(val);
                      const found = suppliers.find(
                        (s) => s.name.toLowerCase() === val.trim().toLowerCase()
                      );
                      setPoSupplierId(found?.id ?? '');
                    }}
                    placeholder="Pilih supplier..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <datalist id="po-suppliers-list">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Termin Pembayaran
                  </label>
                  <select
                    value={poTerms}
                    onChange={(e) => setPoTerms(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Tunai / COD">Tunai / COD</option>
                    <option value="TOP 14 Hari">TOP 14 Hari</option>
                    <option value="TOP 30 Hari">TOP 30 Hari</option>
                    <option value="TOP 45 Hari">TOP 45 Hari</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PPN (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={poTaxRate}
                    onChange={(e) => setPoTaxRate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Rincian Pesanan</span>
                  <button
                    type="button"
                    onClick={() => setPoItems((prev) => [...prev, createEmptyProcItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah Baris
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2 w-44">Katalog</th>
                        <th className="px-2 py-2">Nama Barang</th>
                        <th className="px-2 py-2 w-24 text-right">Qty Pesan</th>
                        <th className="px-2 py-2 w-24">Satuan</th>
                        <th className="px-2 py-2 w-36 text-right">Harga Satuan</th>
                        <th className="px-3 py-2 w-32 text-right">Subtotal</th>
                        <th className="px-2 py-2 w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {poItems.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <select
                              value={it.ref_id ?? ''}
                              onChange={(e) => applyCatalogToList(setPoItems, idx, e.target.value)}
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                            >
                              <option value="">-- Input manual --</option>
                              {catalog.map((c) => (
                                <option key={c.id} value={c.id}>
                                  [{c.item_type === 'ingredient' ? 'Bahan' : 'Produk'}] {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.name}
                              onChange={(e) =>
                                setPoItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, name: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="Nama item..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              value={it.qty_ordered ?? it.qty_requested}
                              onChange={(e) =>
                                setPoItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, qty_ordered: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) =>
                                setPoItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, unit: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.unit_price}
                              onChange={(e) =>
                                setPoItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unit_price: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupiah((it.qty_ordered ?? it.qty_requested) * it.unit_price)}
                          </td>
                          <td className="p-2 text-center">
                            {poItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPoItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-slate-400 hover:text-red-600"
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

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="text"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Catatan pesanan ke supplier..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <div className="flex items-center gap-4">
                  <div className="text-right text-xs">
                    <p className="text-slate-500">
                      Subtotal {formatRupiah(poSubtotal)} + PPN {formatRupiah(poTaxAmt)}
                    </p>
                    <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                      Total PO: {formatRupiah(poTotal)}
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Terbitkan PO
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* PO Table (Printable) */}
          <div id="printable-procurement-report" className="space-y-4">
            <PrintDocumentHeader title="Rekap Purchase Order (PO / Surat Pesanan)" store={store}>
              <p>
                Per Tanggal: <strong>{formatDateID(`${todayIso}T00:00:00+07:00`)}</strong> &middot;
                Total Dokumen: <strong>{orders.length} PO</strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              {orders.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Belum ada Purchase Order. Konversi dari PR yang disetujui atau buat PO baru.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-3">No. PO &amp; Tgl</th>
                        <th className="px-3 py-3">Supplier &amp; Ref PR</th>
                        <th className="px-3 py-3">Termin</th>
                        <th className="px-3 py-3 text-right">Total PO</th>
                        <th className="px-3 py-3 text-center">Status</th>
                        <th className="px-4 py-3 text-right print:hidden">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {orders.map((po) => (
                        <tr key={po.id} className="hover:bg-slate-50/60 break-inside-avoid">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-slate-900">{po.po_number}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShortID(po.po_date)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">{po.supplier_name}</p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {po.pr_number ? `Ref: ${po.pr_number}` : `${po.items.length} item`}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-slate-700">{po.payment_terms}</td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                            {formatRupiah(po.total_amount)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                po.status === 'received'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : po.status === 'partial_received'
                                    ? 'bg-amber-100 text-amber-800'
                                    : po.status === 'cancelled'
                                      ? 'bg-slate-100 text-slate-500'
                                      : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {po.status === 'received'
                                ? 'Sudah Diterima (GRN)'
                                : po.status === 'partial_received'
                                  ? 'Diterima Sebagian'
                                  : po.status === 'cancelled'
                                    ? 'Dibatalkan'
                                    : 'Dikirim ke Supplier'}
                            </span>
                          </td>
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPrintPayload({ kind: 'po', doc: po })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Printer className="h-3 w-3" />
                                Cetak SP
                              </button>
                              {po.status !== 'received' && po.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => startGrnFromPo(po)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  {po.status === 'partial_received'
                                    ? 'Terima Sisa (GRN)'
                                    : 'Terima Barang (GRN)'}
                                  <ArrowRight className="h-3 w-3" />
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

            <PrintDocumentFooter store={store} printedBy={userEmail} />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STAGE 3: PENERIMAAN BARANG (GRN / DASAR HUTANG A/P) — OWNER ONLY    */}
      {/* =================================================================== */}
      {activeTab === 'grn' && isOwner && (
        <div className="space-y-4">
          <div className="flex items-center justify-between print:hidden">
            <h2 className="text-base font-bold text-slate-900">
              3. Penerimaan Barang (GRN — Dasar Hutang A/P)
            </h2>
            <button
              type="button"
              onClick={() => setShowGrnForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Catat Penerimaan (GRN)
            </button>
          </div>

          {showGrnForm && (
            <form
              onSubmit={handleCreateGrn}
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Form Penerimaan Barang (Goods Receipt Note / GRN)
                  </h3>
                  {grnPoNumber && (
                    <p className="text-xs text-emerald-700 font-medium">
                      Penerimaan atas PO: {grnPoNumber}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowGrnForm(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tgl Penerimaan *
                  </label>
                  <input
                    type="date"
                    required
                    value={grnDate}
                    onChange={(e) => setGrnDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier *
                  </label>
                  <input
                    type="text"
                    required
                    list="grn-suppliers-list"
                    value={grnSupplierName}
                    onChange={(e) => setGrnSupplierName(e.target.value)}
                    placeholder="Nama supplier..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <datalist id="grn-suppliers-list">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Surat Jalan
                  </label>
                  <input
                    type="text"
                    value={grnDeliveryNote}
                    onChange={(e) => setGrnDeliveryNote(e.target.value)}
                    placeholder="SJ-001"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Invoice Supplier
                  </label>
                  <input
                    type="text"
                    value={grnInvoiceNo}
                    onChange={(e) => setGrnInvoiceNo(e.target.value)}
                    placeholder="INV-SUP-..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Gudang Penerima
                  </label>
                  <select
                    value={grnWarehouse}
                    onChange={(e) => setGrnWarehouse(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {unitLocations.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-lg px-2.5 py-1.5">
                    Item yang terhubung ke <strong>Katalog (Produk / Bahan Baku)</strong> otomatis menambah stok fisik, memperbarui harga pokok/beli (WAC), dan tercatat di Kartu Stok saat GRN disimpan.
                  </p>
                  <button
                    type="button"
                    onClick={() => setGrnItems((prev) => [...prev, createEmptyProcItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah Baris
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2 w-44">Katalog (Sinkron Stok)</th>
                        <th className="px-2 py-2">Nama Barang</th>
                        <th className="px-2 py-2 w-20 text-right">Qty PO</th>
                        <th className="px-2 py-2 w-24 text-right">Qty Diterima</th>
                        <th className="px-2 py-2 w-20 text-right">Retur</th>
                        <th className="px-2 py-2 w-20">Satuan</th>
                        <th className="px-2 py-2 w-32 text-right">Harga Beli</th>
                        <th className="px-3 py-2 w-32 text-right">Nominal</th>
                        <th className="px-2 py-2 w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {grnItems.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <select
                              value={it.ref_id ?? ''}
                              onChange={(e) => applyCatalogToList(setGrnItems, idx, e.target.value)}
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                            >
                              <option value="">-- Non-katalog --</option>
                              {catalog.map((c) => (
                                <option key={c.id} value={c.id}>
                                  [{c.item_type === 'ingredient' ? 'Bahan' : 'Produk'}] {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.name}
                              onChange={(e) =>
                                setGrnItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, name: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="Nama barang..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2 text-right tabular-nums text-slate-500">
                            {it.qty_ordered ?? it.qty_requested}
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.qty_received ?? 0}
                              onChange={(e) =>
                                setGrnItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, qty_received: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-right font-semibold tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.qty_rejected ?? 0}
                              onChange={(e) =>
                                setGrnItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, qty_rejected: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) =>
                                setGrnItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, unit: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.unit_price}
                              onChange={(e) =>
                                setGrnItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unit_price: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupiah((it.qty_received ?? 0) * it.unit_price)}
                          </td>
                          <td className="p-2 text-center">
                            {grnItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setGrnItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-slate-400 hover:text-red-600"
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

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="text"
                  value={grnNotes}
                  onChange={(e) => setGrnNotes(e.target.value)}
                  placeholder="Catatan kondisi barang diterima..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <div className="flex items-center gap-4">
                  <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                    Total GRN: {formatRupiah(grnTotal)}
                  </p>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Simpan Penerimaan (GRN)
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* GRN Table (Printable) */}
          <div id="printable-procurement-report" className="space-y-4">
            <PrintDocumentHeader title="Rekap Penerimaan Barang (GRN)" store={store}>
              <p>
                Per Tanggal: <strong>{formatDateID(`${todayIso}T00:00:00+07:00`)}</strong> &middot;
                Total Dokumen: <strong>{receipts.length} GRN</strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              {receipts.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Belum ada Penerimaan Barang (GRN). Proses penerimaan dari PO agar otomatis menjadi
                  dasar Hutang A/P dan Distribusi Barang.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-3">No. GRN &amp; Tgl</th>
                        <th className="px-3 py-3">Supplier &amp; Ref PO</th>
                        <th className="px-3 py-3">Surat Jalan / Invoice</th>
                        <th className="px-3 py-3 text-right">Total Nilai</th>
                        <th className="px-3 py-3 text-center">Status A/P</th>
                        <th className="px-4 py-3 text-right print:hidden">Aksi Terintegrasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {receipts.map((grn) => (
                        <tr key={grn.id} className="hover:bg-slate-50/60 break-inside-avoid">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-slate-900">{grn.grn_number}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShortID(grn.receipt_date)} · {grn.warehouse_name}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">{grn.supplier_name}</p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {grn.po_number ? `PO: ${grn.po_number}` : '-'}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-[11px] text-slate-600">
                            <p>SJ: {grn.delivery_note_no || '-'}</p>
                            <p>Inv: {grn.supplier_invoice_no || '-'}</p>
                          </td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                            {formatRupiah(grn.total_amount)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {grn.status === 'billed_ap' ? (
                              <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                A/P: {grn.ap_bill_number || 'Tercatat'}
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                                Siap Dibuat A/P
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setPrintPayload({ kind: 'grn', doc: grn })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Printer className="h-3 w-3" />
                                GRN
                              </button>
                              <button
                                type="button"
                                onClick={() => startDistFromGrn(grn)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                              >
                                <Truck className="h-3 w-3" />
                                Distribusi
                              </button>
                              {grn.status !== 'billed_ap' && (
                                <Link
                                  href={`/finance/payables?from_grn=${encodeURIComponent(grn.grn_number)}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  Buat Hutang A/P
                                  <ArrowRight className="h-3 w-3" />
                                </Link>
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

            <PrintDocumentFooter store={store} printedBy={userEmail} />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STAGE 4: DISTRIBUSI BARANG (ANTAR GUDANG / UNIT + VERIFIKASI)       */}
      {/* =================================================================== */}
      {activeTab === 'dist' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 print:hidden">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                4. Distribusi Barang (Pengiriman &amp; Verifikasi Antar Gudang / Unit)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mencatat perpindahan &amp; verifikasi serah-terima internal antar lokasi tanpa menggandakan penambahan stok yang sudah masuk dari GRN.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDistForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 self-start sm:self-auto"
            >
              <Plus className="h-4 w-4" />
              Buat Distribusi Barang
            </button>
          </div>

          {showDistForm && (
            <form
              onSubmit={handleCreateDist}
              className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4 print:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Form Distribusi / Pemindahan Stok Antar Gudang &amp; Unit
                </h3>
                <button
                  type="button"
                  onClick={() => setShowDistForm(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tgl Distribusi *
                  </label>
                  <input
                    type="date"
                    required
                    value={distDate}
                    onChange={(e) => setDistDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dari Gudang / Unit *
                  </label>
                  <select
                    value={distFrom}
                    onChange={(e) => setDistFrom(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {unitLocations.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ke Gudang / Unit *
                  </label>
                  <select
                    value={distTo}
                    onChange={(e) => setDistTo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {unitLocations.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ref. GRN (Opsional)
                  </label>
                  <input
                    type="text"
                    value={distGrnRef}
                    onChange={(e) => setDistGrnRef(e.target.value)}
                    placeholder="GRN-..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ref. PR (Opsional)
                  </label>
                  <input
                    type="text"
                    value={distPrRef}
                    onChange={(e) => setDistPrRef(e.target.value)}
                    placeholder="PR-..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Rincian Barang (Jumlah Dipesan vs Jumlah Didistribusi, Harga Satuan &amp; Nominal)
                  </span>
                  <button
                    type="button"
                    onClick={() => setDistItems((prev) => [...prev, createEmptyProcItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah Baris
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2 w-40">Katalog</th>
                        <th className="px-2 py-2">Nama Barang</th>
                        <th className="px-2 py-2 w-24 text-right">Jml Dipesan</th>
                        <th className="px-2 py-2 w-28 text-right">Jml Didistribusi</th>
                        <th className="px-2 py-2 w-20">Satuan</th>
                        <th className="px-2 py-2 w-32 text-right">Harga Satuan</th>
                        <th className="px-3 py-2 w-32 text-right">Nominal</th>
                        <th className="px-2 py-2 w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {distItems.map((it, idx) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <select
                              value={it.ref_id ?? ''}
                              onChange={(e) =>
                                applyCatalogToList(setDistItems, idx, e.target.value)
                              }
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                            >
                              <option value="">-- Manual --</option>
                              {catalog.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.name}
                              onChange={(e) =>
                                setDistItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, name: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="Nama barang..."
                              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.qty_ordered ?? it.qty_requested}
                              onChange={(e) =>
                                setDistItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? {
                                          ...row,
                                          qty_requested: Number(e.target.value) || 0,
                                          qty_ordered: Number(e.target.value) || 0,
                                        }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.qty_distributed ?? 0}
                              onChange={(e) =>
                                setDistItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, qty_distributed: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-right font-semibold tabular-nums text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) =>
                                setDistItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, unit: e.target.value } : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              value={it.unit_price}
                              onChange={(e) =>
                                setDistItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unit_price: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums text-xs"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupiah((it.qty_distributed ?? 0) * it.unit_price)}
                          </td>
                          <td className="p-2 text-center">
                            {distItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDistItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-slate-400 hover:text-red-600"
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

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="text"
                  value={distNotes}
                  onChange={(e) => setDistNotes(e.target.value)}
                  placeholder="Catatan serah terima antar unit..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <div className="flex items-center gap-4">
                  <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                    Total Nominal: {formatRupiah(distTotal)}
                  </p>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Kirim Distribusi
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Distribution Table (Printable) */}
          <div id="printable-procurement-report" className="space-y-4">
            <PrintDocumentHeader
              title="Rekap Distribusi Barang Antar Gudang / Unit"
              store={store}
            >
              <p>
                Per Tanggal: <strong>{formatDateID(`${todayIso}T00:00:00+07:00`)}</strong> &middot;
                Total Dokumen: <strong>{distributions.length} Distribusi</strong>
              </p>
            </PrintDocumentHeader>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
              {distributions.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Belum ada catatan Distribusi Barang antar gudang/unit.
                </div>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-600 print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                        <th className="px-4 py-3">No. Distribusi &amp; Tgl</th>
                        <th className="px-3 py-3">Rute Gudang / Unit</th>
                        <th className="px-3 py-3">Item (Dipesan vs Didistribusi)</th>
                        <th className="px-3 py-3 text-right">Total Nominal</th>
                        <th className="px-3 py-3 text-center">Verifikasi</th>
                        <th className="px-4 py-3 text-right print:hidden">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {distributions.map((dist) => (
                        <tr key={dist.id} className="hover:bg-slate-50/60 break-inside-avoid">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-slate-900">{dist.dist_number}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShortID(dist.dist_date)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">
                              {dist.from_location} → {dist.to_location}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {[dist.grn_reference, dist.pr_reference].filter(Boolean).join(' · ') ||
                                `Pengirim: ${formatStaffName(dist.sent_by_email, 'Petugas')}`}
                            </p>
                          </td>
                          <td className="px-3 py-3 space-y-0.5 text-slate-700">
                            {dist.items.slice(0, 3).map((it) => (
                              <p key={it.id}>
                                • <strong>{it.name}</strong>: dipesan{' '}
                                {it.qty_ordered ?? it.qty_requested} / didistribusi{' '}
                                <span className="font-bold text-emerald-700 print:text-slate-900">
                                  {it.qty_distributed ?? 0} {it.unit}
                                </span>{' '}
                                @ {formatRupiah(it.unit_price)}
                              </p>
                            ))}
                            {dist.items.length > 3 && (
                              <p className="text-[11px] text-slate-400">
                                +{dist.items.length - 3} item lainnya
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                            {formatRupiah(dist.total_amount)}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {dist.status === 'verified' ? (
                              <div>
                                <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                  Terverifikasi
                                </span>
                                <p className="mt-0.5 text-[10px] text-slate-500">
                                  {formatStaffName(dist.verified_by_email, 'Petugas')}
                                  {dist.verified_at ? ` · ${formatDateTimeWIB(dist.verified_at)}` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                                Menunggu Verifikasi
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 print:hidden">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPrintPayload({ kind: 'dist', doc: dist })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Printer className="h-3 w-3" />
                                Cetak
                              </button>
                              {dist.status === 'pending_verify' && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleVerifyDistribution(dist)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  <Check className="h-3 w-3" />
                                  Verifikasi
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

            <PrintDocumentFooter store={store} printedBy={userEmail} />
          </div>
        </div>
      )}

      {/* Printable Procurement Document Modal */}
      {printPayload && (
        <ProcurementPrintModal
          store={store}
          payload={printPayload}
          onClose={() => setPrintPayload(null)}
        />
      )}
    </div>
  );
}
