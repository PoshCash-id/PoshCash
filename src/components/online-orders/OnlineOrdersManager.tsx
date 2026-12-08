'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  BellRing,
  Plus,
  Sparkles,
  CheckCircle2,
  XCircle,
  Printer,
  AlertCircle,
  AlertTriangle,
  Loader2,
  RefreshCw,
  Webhook,
  Copy,
  KeyRound,
  Trash2,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatDateTimeWIB, formatNumber, formatRupiah } from '@/lib/format';
import { getBusinessProfile } from '@/lib/business-profile';
import type {
  CanonicalStoreRole,
  OnlineOrder,
  OnlineOrderChannel,
  OnlineOrderItem,
  OnlineOrderSaleReceipt,
  OnlineOrderStatus,
  Product,
  Store,
} from '@/types/database';
import { emitOnlineOrdersSync } from './OnlineOrderNotifier';
import { OnlineOrderPrintModal } from './OnlineOrderPrintModal';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';

interface OnlineOrdersManagerProps {
  store: Store;
  role: CanonicalStoreRole;
  cashierName: string;
  initialOrders: OnlineOrder[];
  initialProducts: Product[];
  initialError?: string | null;
}

interface ManualItemDraft {
  localId: string;
  product_id: string;
  quantity: string;
  unit_price: string;
  variant_summary: string;
}

const CHANNEL_META: Record<OnlineOrderChannel, { label: string; badgeClass: string }> = {
  gofood: { label: 'GOFOOD', badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  grabfood: { label: 'GRABFOOD', badgeClass: 'bg-green-100 text-green-800 border-green-300' },
  shopeefood: { label: 'SHOPEEFOOD', badgeClass: 'bg-orange-100 text-orange-800 border-orange-300' },
  online_web: { label: 'ONLINE WEB', badgeClass: 'bg-blue-100 text-blue-800 border-blue-300' },
  other: { label: 'LAINNYA', badgeClass: 'bg-slate-100 text-slate-700 border-slate-300' },
};

const STATUS_META: Record<OnlineOrderStatus, { label: string; badgeClass: string }> = {
  incoming: { label: 'Baru Masuk', badgeClass: 'bg-amber-100 text-amber-900 border-amber-300' },
  accepted: { label: 'Diproses', badgeClass: 'bg-blue-100 text-blue-800 border-blue-300' },
  completed: { label: 'Selesai', badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  rejected: { label: 'Ditolak', badgeClass: 'bg-red-100 text-red-700 border-red-200' },
};

function makeLocalId() {
  return `mi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function OnlineOrdersManager({
  store,
  role,
  cashierName,
  initialOrders,
  initialProducts,
  initialError,
}: OnlineOrdersManagerProps) {
  const isOwner = role === 'owner';
  const businessProfile = getBusinessProfile(store.business_type);

  const [orders, setOrders] = useState<OnlineOrder[]>(initialOrders);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [statusFilter, setStatusFilter] = useState<'incoming' | 'all' | 'completed' | 'rejected'>(
    'incoming'
  );
  const [channelFilter, setChannelFilter] = useState<'all' | OnlineOrderChannel>('all');

  // Mapping manual per order jika item webhook belum terpetakan ke product_id
  const [mappingOverrides, setMappingOverrides] = useState<Record<string, Record<number, string>>>(
    {}
  );

  // Loading & feedback states
  const [refreshing, setRefreshing] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  // Modal Cetak Struk 80mm / Invoice A4
  const [printingReceipt, setPrintingReceipt] = useState<OnlineOrderSaleReceipt | null>(null);

  // Modal Input Order Online Manual
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualChannel, setManualChannel] = useState<OnlineOrderChannel>('gofood');
  const [manualExtId, setManualExtId] = useState('');
  const [manualCustomer, setManualCustomer] = useState('');
  const [manualCustomerPhone, setManualCustomerPhone] = useState('');
  const [manualDriver, setManualDriver] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualDiscount, setManualDiscount] = useState('0');
  const [manualDeliveryFee, setManualDeliveryFee] = useState('0');
  const [manualCommission, setManualCommission] = useState('0');
  const [manualItems, setManualItems] = useState<ManualItemDraft[]>([
    { localId: makeLocalId(), product_id: initialProducts[0]?.id ?? '', quantity: '1', unit_price: String(initialProducts[0]?.selling_price ?? 0), variant_summary: '' },
  ]);
  const [creatingManual, setCreatingManual] = useState(false);

  // Modal Webhook Integration (khusus Owner)
  const [showWebhookModal, setShowWebhookModal] = useState(false);
  const [webhookSecret, setWebhookSecret] = useState<string>(store.webhook_secret ?? '');
  const [generatingSecret, setGeneratingSecret] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const incomingCount = useMemo(
    () => orders.filter((o) => o.status === 'incoming').length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (channelFilter !== 'all' && o.channel !== channelFilter) return false;
      return true;
    });
  }, [orders, statusFilter, channelFilter]);

  const fetchOrdersAndProducts = useCallback(async () => {
    setRefreshing(true);
    try {
      const supabase = createClient();
      const [ordersRes, prodRes] = await Promise.all([
        fetch(`/api/online-orders?store_id=${encodeURIComponent(store.id)}`, {
          credentials: 'same-origin',
        }),
        supabase
          .from('products')
          .select('*')
          .eq('store_id', store.id)
          .eq('is_active', true)
          .order('name', { ascending: true }),
      ]);

      const ordersJson = (await ordersRes.json().catch(() => ({}))) as {
        orders?: OnlineOrder[];
      };
      if (ordersRes.ok && ordersJson.orders) {
        setOrders(ordersJson.orders);
      }
      if (prodRes.data) {
        setProducts(prodRes.data);
      }
      emitOnlineOrdersSync();
    } finally {
      setRefreshing(false);
    }
  }, [store.id]);

  // Realtime sync di halaman antrean + resync saat tab aktif
  useEffect(() => {
    const supabase = createClient();
    const ch = supabase
      .channel(`online-orders-page-${store.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'online_orders',
          filter: `store_id=eq.${store.id}`,
        },
        () => {
          void fetchOrdersAndProducts();
        }
      )
      .subscribe();

    function handleVisible() {
      if (document.visibilityState === 'visible') {
        void fetchOrdersAndProducts();
      }
    }
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      void supabase.removeChannel(ch);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [store.id, fetchOrdersAndProducts]);

  function getResolvedItems(order: OnlineOrder): OnlineOrderItem[] {
    const rawItems = Array.isArray(order.items) ? order.items : [];
    const overrides = mappingOverrides[order.id] ?? {};
    return rawItems.map((item, idx) => ({
      ...item,
      product_id: overrides[idx] !== undefined ? overrides[idx] || null : item.product_id,
    }));
  }

  async function handleSimulateOrder(channel: OnlineOrderChannel) {
    setFeedback(null);
    const availableProducts = products.filter((p) => p.stock > 0);
    if (availableProducts.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Belum ada produk aktif dengan stok > 0 untuk disimulasikan. Tambah stok produk terlebih dahulu.',
      });
      return;
    }

    const picked = availableProducts[Math.floor(Math.random() * availableProducts.length)];
    const qty = Math.min(picked.stock, 2);
    // Simulasi harga online sedikit markup (+20%) dan komisi platform 20%
    const onlineUnitPrice = Math.round((Number(picked.selling_price) * 1.2) / 500) * 500 || Number(picked.selling_price);
    const estSubtotal = onlineUnitPrice * qty;
    const estCommission = Math.round(estSubtotal * 0.2);

    setSimulating(true);
    try {
      const res = await fetch('/api/online-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          channel,
          external_order_id: '',
          source_type: 'simulator',
          customer_name: channel === 'gofood' ? 'Rina (Simulasi)' : 'Dimas (Simulasi)',
          customer_phone: '0812-0000-1234',
          driver_name: channel === 'gofood' ? 'Pak Joko (Gojek)' : 'Mas Arif (Grab)',
          driver_phone: '0857-9999-8888',
          delivery_address: 'Jl. Melati No. 88 (Order Simulasi)',
          notes: 'Tolong pisahkan es & tambahkan sendok',
          discount_amount: 0,
          delivery_fee: 0,
          platform_commission: estCommission,
          items: [
            {
              product_id: picked.id,
              product_name: picked.name,
              variant_summary: 'Regular, Ice',
              quantity: qty,
              unit_price: onlineUnitPrice,
            },
          ],
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: OnlineOrder;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.order) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membuat simulasi order.' });
        return;
      }
      setStatusFilter('incoming');
      setOrders((prev) => [json.order!, ...prev]);
      emitOnlineOrdersSync();
      setFeedback({
        type: 'success',
        text: `Simulasi order ${CHANNEL_META[channel].label} #${json.order.external_order_id} berhasil masuk antrean!`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Gangguan jaringan saat membuat simulasi order.' });
    } finally {
      setSimulating(false);
    }
  }

  async function handleConfirmOrder(order: OnlineOrder) {
    setFeedback(null);
    const resolvedItems = getResolvedItems(order);

    if (resolvedItems.some((i) => !i.product_id)) {
      setFeedback({
        type: 'error',
        text: 'Masih ada item yang belum dipetakan ke produk Warsita. Pilih produk pada dropdown item terlebih dahulu.',
      });
      return;
    }

    // Cek stok ketat di UI (sebagai pravalidasi sebelum RPC DB yang juga ketat)
    const qtyByProd = new Map<string, number>();
    for (const item of resolvedItems) {
      if (item.product_id) {
        qtyByProd.set(item.product_id, (qtyByProd.get(item.product_id) ?? 0) + Number(item.quantity));
      }
    }
    for (const [pid, needed] of qtyByProd.entries()) {
      const prod = productMap.get(pid);
      if (!prod || prod.stock < needed) {
        setFeedback({
          type: 'error',
          text: `Stok "${prod?.name ?? 'Produk'}" tidak mencukupi (tersedia: ${prod?.stock ?? 0}, diminta: ${needed}). Tambah/produksi stok terlebih dahulu.`,
        });
        return;
      }
    }

    setProcessingId(order.id);
    try {
      const res = await fetch(`/api/online-orders/${order.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          mapped_items: resolvedItems,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: OnlineOrder;
        receipt?: OnlineOrderSaleReceipt;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.order || !json.receipt) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mengonfirmasi order.' });
        void fetchOrdersAndProducts();
        return;
      }

      setOrders((prev) => prev.map((o) => (o.id === json.order!.id ? json.order! : o)));
      setPrintingReceipt(json.receipt);
      setFeedback({
        type: 'success',
        text: `Order #${json.order.external_order_id} dikonfirmasi menjadi penjualan (${json.receipt.receipt_number}) & stok terpotong otomatis.`,
      });
      void fetchOrdersAndProducts();
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat konfirmasi order.' });
    } finally {
      setProcessingId(null);
    }
  }

  async function handleRejectOrder(order: OnlineOrder) {
    const reason = window.prompt(
      `Masukkan alasan penolakan order #${order.external_order_id}:`,
      'Stok menu sedang habis'
    );
    if (reason === null) return;

    setProcessingId(order.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/online-orders/${order.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          reason: reason.trim() || 'Ditolak oleh kasir',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: OnlineOrder;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.order) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menolak order.' });
        return;
      }
      setOrders((prev) => prev.map((o) => (o.id === json.order!.id ? json.order! : o)));
      emitOnlineOrdersSync();
      setFeedback({
        type: 'success',
        text: `Order #${json.order.external_order_id} telah ditolak (stok tidak terpotong).`,
      });
    } finally {
      setProcessingId(null);
    }
  }

  function openPrintForCompletedOrder(order: OnlineOrder) {
    const rawItems = Array.isArray(order.items) ? order.items : [];
    const receipt: OnlineOrderSaleReceipt = {
      transaction_id: order.transaction_id ?? order.id,
      store_id: store.id,
      receipt_number: order.transaction_id
        ? `TRX-${order.transaction_id.slice(0, 8).toUpperCase()}`
        : `ONL-${order.external_order_id}`,
      order_channel: order.channel,
      external_order_id: order.external_order_id,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      driver_name: order.driver_name,
      driver_phone: order.driver_phone,
      delivery_address: order.delivery_address,
      subtotal: Number(order.subtotal || 0),
      discount_amount: Number(order.discount_amount || 0),
      delivery_fee: Number(order.delivery_fee || 0),
      platform_commission: Number(order.platform_commission || 0),
      total_amount: Number(order.total_amount || 0),
      notes: order.notes,
      created_at: order.processed_at || order.created_at,
      items: rawItems.map((it) => {
        const prod = it.product_id ? productMap.get(it.product_id) : null;
        return {
          product_id: it.product_id ?? '',
          product_name: prod?.name ?? it.product_name,
          variant_summary: it.variant_summary,
          quantity: Number(it.quantity || 1),
          unit_price: Number(it.unit_price || 0),
          unit_cost: Number(prod?.cost_price || 0),
          line_subtotal: Number(it.quantity || 1) * Number(it.unit_price || 0),
          line_cogs: Number(it.quantity || 1) * Number(prod?.cost_price || 0),
        };
      }),
    };
    setPrintingReceipt(receipt);
  }

  async function handleCreateManualOrder(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const payloadItems: OnlineOrderItem[] = manualItems
      .map((row) => {
        const prod = productMap.get(row.product_id);
        return {
          product_id: row.product_id || null,
          product_name: prod?.name ?? 'Item Online',
          variant_summary: row.variant_summary.trim() || null,
          quantity: Math.floor(Number(row.quantity) || 0),
          unit_price: Math.max(0, Number(row.unit_price) || 0),
        };
      })
      .filter((i) => i.product_id && i.quantity > 0);

    if (payloadItems.length === 0) {
      setFeedback({ type: 'error', text: 'Pilih minimal 1 produk dengan jumlah > 0.' });
      return;
    }

    setCreatingManual(true);
    try {
      const res = await fetch('/api/online-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          channel: manualChannel,
          external_order_id: manualExtId.trim(),
          source_type: 'manual',
          customer_name: manualCustomer.trim() || null,
          customer_phone: manualCustomerPhone.trim() || null,
          driver_name: manualDriver.trim() || null,
          notes: manualNotes.trim() || null,
          discount_amount: Math.max(0, Number(manualDiscount) || 0),
          delivery_fee: Math.max(0, Number(manualDeliveryFee) || 0),
          platform_commission: Math.max(0, Number(manualCommission) || 0),
          items: payloadItems,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: OnlineOrder;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.order) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menyimpan order online manual.' });
        return;
      }

      setOrders((prev) => [json.order!, ...prev]);
      setShowManualModal(false);
      setManualExtId('');
      setManualCustomer('');
      setManualCustomerPhone('');
      setManualDriver('');
      setManualNotes('');
      setManualDiscount('0');
      setManualDeliveryFee('0');
      setManualCommission('0');
      setStatusFilter('incoming');
      emitOnlineOrdersSync();
      setFeedback({
        type: 'success',
        text: `Order manual #${json.order.external_order_id} masuk antrean. Klik "Terima & Proses" untuk menyelesaikan penjualan.`,
      });
    } finally {
      setCreatingManual(false);
    }
  }

  async function handleGenerateWebhookSecret() {
    if (
      webhookSecret &&
      !window.confirm(
        'Buat kunci webhook baru? Kunci lama akan langsung tidak berlaku pada aggregator / n8n yang sudah terpasang.'
      )
    ) {
      return;
    }

    setGeneratingSecret(true);
    try {
      const res = await fetch('/api/store/webhook-secret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: store.id }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        webhook_secret?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.webhook_secret) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membuat kunci webhook.' });
        return;
      }
      setWebhookSecret(json.webhook_secret);
    } finally {
      setGeneratingSecret(false);
    }
  }

  function copyText(key: string, text: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    }
  }

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/integrations/orders/webhook`
      : '/api/integrations/orders/webhook';

  const sampleWebhookPayload = JSON.stringify(
    {
      store_id: store.id,
      channel: 'gofood',
      external_order_id: 'GF-2026-0001',
      customer_name: 'Budi Santoso',
      customer_phone: '081234567890',
      driver_name: 'Andi (Driver)',
      notes: 'Less sugar',
      discount_amount: 0,
      delivery_fee: 0,
      platform_commission: 6000,
      items: [
        {
          external_sku: products[0]?.sku || 'SKU-001',
          product_name: products[0]?.name || 'Es Kopi Susu',
          variant_summary: 'Large, Ice',
          quantity: 1,
          unit_price: Number(products[0]?.selling_price || 30000),
        },
      ],
    },
    null,
    2
  );

  return (
    <div className="space-y-5">
      {/* Info Kontekstual bila Profil Usaha Non-F&B (Order Online disembunyikan dari navigasi utama) */}
      {!businessProfile.showOnlineOrders && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 print:hidden">
          <span>
            Profil usaha Anda saat ini adalah <strong>{businessProfile.label}</strong> (menu Order
            Online tidak aktif di navigasi utama). Anda tetap dapat meninjau riwayat order lama atau
            mengaktifkan profil F&amp;B di Pengaturan Toko.
          </span>
          {isOwner && (
            <Link
              href="/settings"
              className="shrink-0 font-semibold text-emerald-700 hover:underline"
            >
              Atur Bidang Usaha &rarr;
            </Link>
          )}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            Order Online &amp; Integrasi Channel
            {incomingCount > 0 && (
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-500 px-2 text-xs font-extrabold text-white tabular-nums">
                {incomingCount}
              </span>
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Terima order masuk dari GoFood, GrabFood, ShopeeFood, atau Web Order, potong stok ketat,
            dan cetak Struk 80mm / Invoice A4.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={simulating}
            onClick={() => handleSimulateOrder('gofood')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            {simulating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Simulasi GoFood
          </button>

          <button
            type="button"
            disabled={simulating}
            onClick={() => handleSimulateOrder('grabfood')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-800 hover:bg-green-100 disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simulasi GrabFood
          </button>

          <button
            type="button"
            onClick={() => setShowManualModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Input Order Manual
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={() => setShowWebhookModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Webhook className="h-3.5 w-3.5 text-blue-600" />
              Webhook API
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5 text-emerald-600" />
            Cetak Daftar A4
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => fetchOrdersAndProducts()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            title="Segarkan antrean"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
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

      {/* Filter Tabs */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { value: 'incoming', label: `Baru Masuk (${incomingCount})` },
              { value: 'all', label: `Semua (${orders.length})` },
              {
                value: 'completed',
                label: `Selesai (${orders.filter((o) => o.status === 'completed').length})`,
              },
              {
                value: 'rejected',
                label: `Ditolak (${orders.filter((o) => o.status === 'rejected').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === tab.value
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as 'all' | OnlineOrderChannel)}
          className="sm:w-48 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
        >
          <option value="all">Semua Channel</option>
          <option value="gofood">GoFood</option>
          <option value="grabfood">GrabFood</option>
          <option value="shopeefood">ShopeeFood</option>
          <option value="online_web">Online Web</option>
          <option value="other">Lainnya</option>
        </select>
      </div>

      {/* PRINTABLE REPORT AREA */}
      <div id="printable-online-orders-report" className="space-y-4">
        <PrintDocumentHeader title="Laporan Daftar Order Online" store={store}>
          <p>
            Filter Status:{' '}
            <strong className="uppercase">
              {statusFilter === 'all' ? 'Semua' : STATUS_META[statusFilter].label}
            </strong>
            {channelFilter !== 'all' ? ` · Channel: ${CHANNEL_META[channelFilter].label}` : ''} ·
            Total Order: <strong>{filteredOrders.length}</strong>
          </p>
        </PrintDocumentHeader>

      {/* Daftar Antrean Order Online */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
          <BellRing className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            {statusFilter === 'incoming'
              ? 'Tidak Ada Order Online Baru yang Menunggu'
              : 'Belum Ada Order Online pada Filter Ini'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Coba klik <strong>Simulasi GoFood</strong> atau <strong>Input Order Manual</strong> di
            atas untuk menguji notifikasi suara, konfirmasi stok, dan cetak Struk/Invoice.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const chMeta = CHANNEL_META[order.channel] ?? CHANNEL_META.other;
            const stMeta = STATUS_META[order.status] ?? STATUS_META.incoming;
            const resolvedItems = getResolvedItems(order);
            const isIncoming = order.status === 'incoming' || order.status === 'accepted';
            const busy = processingId === order.id;

            // Validasi pemetaan & kecukupan stok untuk tombol Konfirmasi
            const qtyByProd = new Map<string, number>();
            let hasUnmapped = false;
            for (const item of resolvedItems) {
              if (!item.product_id) {
                hasUnmapped = true;
              } else {
                qtyByProd.set(
                  item.product_id,
                  (qtyByProd.get(item.product_id) ?? 0) + Number(item.quantity || 0)
                );
              }
            }
            let hasStockShortage = false;
            qtyByProd.forEach((needed, pid) => {
              const p = productMap.get(pid);
              if (!p || p.stock < needed) hasStockShortage = true;
            });

            const netStore = Math.max(
              0,
              Number(order.total_amount || 0) - Number(order.platform_commission || 0)
            );

            return (
              <div
                key={order.id}
                className={`rounded-2xl bg-white border shadow-xs overflow-hidden ${
                  order.status === 'incoming'
                    ? 'border-amber-300 ring-1 ring-amber-200'
                    : 'border-slate-200'
                }`}
              >
                {/* Header Kartu Order */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-extrabold ${chMeta.badgeClass}`}
                    >
                      {chMeta.label}
                    </span>
                    <span className="font-mono text-sm font-bold text-slate-900">
                      #{order.external_order_id}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stMeta.badgeClass}`}
                    >
                      {stMeta.label}
                    </span>
                    <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                      {order.source_type}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatDateTimeWIB(order.created_at)}
                  </p>
                </div>

                <div className="p-5 space-y-4">
                  {/* Info Pelanggan & Driver */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[11px] text-slate-500">Pelanggan</p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {order.customer_name || 'Pelanggan Online'}
                      </p>
                      {order.customer_phone && (
                        <p className="text-slate-600">{order.customer_phone}</p>
                      )}
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[11px] text-slate-500">Driver / Pengantaran</p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {order.driver_name || '-'}
                      </p>
                      {order.driver_phone && <p className="text-slate-600">{order.driver_phone}</p>}
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                      <p className="text-[11px] text-emerald-700">Total Order Online</p>
                      <p className="text-base font-extrabold text-emerald-800 tabular-nums mt-0.5">
                        {formatRupiah(order.total_amount)}
                      </p>
                      {Number(order.platform_commission) > 0 && (
                        <p className="text-[11px] text-slate-600 tabular-nums">
                          Komisi: -{formatRupiah(order.platform_commission)} &bull; Net:{' '}
                          <strong>{formatRupiah(netStore)}</strong>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Daftar Item & Validasi Stok Ketat */}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 bg-slate-50 text-slate-600">
                          <th className="px-3.5 py-2 font-semibold">Item Order Online</th>
                          <th className="px-3.5 py-2 font-semibold">Pemetaan Produk Warsita</th>
                          <th className="px-3.5 py-2 font-semibold text-right">Qty</th>
                          <th className="px-3.5 py-2 font-semibold text-right">Harga Online</th>
                          <th className="px-3.5 py-2 font-semibold text-right">Status Stok</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {resolvedItems.map((item, idx) => {
                          const mappedProd = item.product_id
                            ? productMap.get(item.product_id) ?? null
                            : null;
                          const totalNeeded = item.product_id
                            ? qtyByProd.get(item.product_id) ?? item.quantity
                            : item.quantity;
                          const stockOk = Boolean(mappedProd && mappedProd.stock >= totalNeeded);

                          return (
                            <tr key={`${order.id}-item-${idx}`}>
                              <td className="px-3.5 py-2.5">
                                <p className="font-semibold text-slate-900">{item.product_name}</p>
                                {item.variant_summary && (
                                  <p className="text-[11px] text-slate-500">
                                    {item.variant_summary}
                                  </p>
                                )}
                                {item.external_sku && (
                                  <p className="text-[10px] font-mono text-slate-400">
                                    SKU: {item.external_sku}
                                  </p>
                                )}
                              </td>

                              <td className="px-3.5 py-2.5">
                                {isIncoming ? (
                                  <select
                                    value={item.product_id ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setMappingOverrides((prev) => ({
                                        ...prev,
                                        [order.id]: {
                                          ...(prev[order.id] ?? {}),
                                          [idx]: val,
                                        },
                                      }));
                                    }}
                                    className={`w-full max-w-[220px] rounded-lg border px-2 py-1 text-xs ${
                                      item.product_id
                                        ? 'border-slate-300 bg-white text-slate-900'
                                        : 'border-amber-400 bg-amber-50 font-semibold text-amber-900'
                                    }`}
                                  >
                                    <option value="">-- Pilih Produk Warsita --</option>
                                    {products.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name} (Stok: {formatNumber(p.stock)})
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="font-medium text-slate-700">
                                    {mappedProd?.name ?? item.product_name}
                                  </span>
                                )}
                              </td>

                              <td className="px-3.5 py-2.5 text-right font-bold tabular-nums">
                                {item.quantity}x
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">
                                {formatRupiah(Number(item.unit_price) * Number(item.quantity))}
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                {!isIncoming ? (
                                  <span className="text-slate-400">-</span>
                                ) : !mappedProd ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 font-semibold text-amber-800">
                                    Perlu Dipetakan
                                  </span>
                                ) : stockOk ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-700">
                                    Cukup ({formatNumber(mappedProd.stock)})
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 font-semibold text-red-700">
                                    <AlertTriangle className="h-3 w-3" />
                                    Stok Kurang ({formatNumber(mappedProd.stock)})
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {order.notes && (
                    <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
                      <strong>Catatan:</strong> {order.notes}
                    </p>
                  )}

                  {order.status === 'rejected' && order.rejection_reason && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                      <strong>Alasan Penolakan:</strong> {order.rejection_reason}
                    </p>
                  )}

                  {/* Footer Aksi Kartu */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 print:hidden">
                    <div className="text-xs text-slate-500">
                      {isIncoming && hasStockShortage && (
                        <span className="font-semibold text-red-600">
                          Stok kurang — konfirmasi diblokir ketat sampai stok produk ditambah.
                        </span>
                      )}
                      {isIncoming && !hasStockShortage && hasUnmapped && (
                        <span className="font-semibold text-amber-700">
                          Petakan semua item ke produk Warsita sebelum konfirmasi.
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isIncoming && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRejectOrder(order)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" />
                            Tolak Order
                          </button>
                          <button
                            type="button"
                            disabled={busy || hasUnmapped || hasStockShortage}
                            onClick={() => handleConfirmOrder(order)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4" />
                            )}
                            Terima &amp; Proses Penjualan
                          </button>
                        </>
                      )}

                      {order.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => openPrintForCompletedOrder(order)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          <Printer className="h-4 w-4" />
                          Cetak Struk 80mm / Invoice A4
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

        <PrintDocumentFooter store={store} printedBy={cashierName} />
      </div>

      {/* Modal Input Order Online Manual */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:hidden">
          <form
            onSubmit={handleCreateManualOrder}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">Input Order Online Cepat</h2>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Channel</label>
                  <select
                    value={manualChannel}
                    onChange={(e) => setManualChannel(e.target.value as OnlineOrderChannel)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="gofood">GoFood</option>
                    <option value="grabfood">GrabFood</option>
                    <option value="shopeefood">ShopeeFood</option>
                    <option value="online_web">Online Web</option>
                    <option value="other">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Order Eksternal (Opsional)
                  </label>
                  <input
                    type="text"
                    value={manualExtId}
                    onChange={(e) => setManualExtId(e.target.value)}
                    placeholder="Auto jika dikosongkan"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Pelanggan
                  </label>
                  <input
                    type="text"
                    value={manualCustomer}
                    onChange={(e) => setManualCustomer(e.target.value)}
                    placeholder="Contoh: Ibu Sari"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    HP Pelanggan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={manualCustomerPhone}
                    onChange={(e) => setManualCustomerPhone(e.target.value)}
                    placeholder="08xx..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Driver (Opsional)
                  </label>
                  <input
                    type="text"
                    value={manualDriver}
                    onChange={(e) => setManualDriver(e.target.value)}
                    placeholder="Nama driver"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Order
                  </label>
                  <input
                    type="text"
                    value={manualNotes}
                    onChange={(e) => setManualNotes(e.target.value)}
                    placeholder="Pedas / pisah saus"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Daftar Item Order */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Daftar Menu / Produk</span>
                  <button
                    type="button"
                    onClick={() =>
                      setManualItems((prev) => [
                        ...prev,
                        {
                          localId: makeLocalId(),
                          product_id: products[0]?.id ?? '',
                          quantity: '1',
                          unit_price: String(products[0]?.selling_price ?? 0),
                          variant_summary: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah Baris
                  </button>
                </div>

                {manualItems.map((row) => (
                  <div
                    key={row.localId}
                    className="grid grid-cols-12 gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 items-end"
                  >
                    <div className="col-span-5">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Produk
                      </label>
                      <select
                        value={row.product_id}
                        onChange={(e) => {
                          const pid = e.target.value;
                          const prod = productMap.get(pid);
                          setManualItems((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId
                                ? {
                                    ...r,
                                    product_id: pid,
                                    unit_price: prod ? String(prod.selling_price) : r.unit_price,
                                  }
                                : r
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="">-- Pilih Produk --</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Stok: {p.stock})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Qty
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={row.quantity}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId ? { ...r, quantity: e.target.value } : r
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div className="col-span-4">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Harga Online / Unit (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={row.unit_price}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId ? { ...r, unit_price: e.target.value } : r
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={manualItems.length <= 1}
                        onClick={() =>
                          setManualItems((prev) => prev.filter((r) => r.localId !== row.localId))
                        }
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Diskon (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={manualDiscount}
                    onChange={(e) => setManualDiscount(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ongkir / Biaya Antar (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={manualDeliveryFee}
                    onChange={(e) => setManualDeliveryFee(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Biaya / Komisi Platform (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={manualCommission}
                    onChange={(e) => setManualCommission(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingManual}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {creatingManual && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Masukkan ke Antrean Order
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pengaturan & Dokumentasi Webhook (khusus Owner) */}
      {showWebhookModal && isOwner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:hidden">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Webhook className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Integrasi Webhook Order Online (Khusus Owner)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowWebhookModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Sambungkan aggregator (Deliverect, Otter, Jubelio), n8n/Make, atau toko web Anda ke
                endpoint di bawah ini. Order yang masuk otomatis memicu notifikasi layar &amp; suara
                realtime di perangkat kasir Warsita.
              </p>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700">Endpoint Webhook (POST)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('url', webhookUrl)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedKey === 'url' ? 'Disalin!' : 'Salin'}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700">
                  Header Rahasia: <code className="font-mono">x-warsita-secret</code>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookSecret || 'Belum dibuat — klik Generate Secret'}
                    className="flex-1 min-w-[200px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
                  />
                  {webhookSecret && (
                    <button
                      type="button"
                      onClick={() => copyText('secret', webhookSecret)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedKey === 'secret' ? 'Disalin!' : 'Salin'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={generatingSecret}
                    onClick={handleGenerateWebhookSecret}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {generatingSecret ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    {webhookSecret ? 'Buat Ulang' : 'Generate Secret'}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Contoh Body JSON Payload</label>
                  <button
                    type="button"
                    onClick={() => copyText('payload', sampleWebhookPayload)}
                    className="text-emerald-700 font-semibold hover:underline"
                  >
                    {copiedKey === 'payload' ? 'Payload Disalin!' : 'Salin JSON'}
                  </button>
                </div>
                <pre className="rounded-xl bg-slate-900 text-emerald-300 p-3.5 overflow-x-auto text-[11px] font-mono leading-relaxed">
                  {sampleWebhookPayload}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cetak Dual-Mode (Thermal 80mm / Invoice A4) */}
      {printingReceipt && (
        <OnlineOrderPrintModal
          store={store}
          cashierName={cashierName}
          receipt={printingReceipt}
          onClose={() => setPrintingReceipt(null)}
        />
      )}
    </div>
  );
}
