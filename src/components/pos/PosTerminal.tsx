'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Banknote,
  QrCode,
  Landmark,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Package,
  RefreshCw,
  Clock,
  ClipboardList,
  PauseCircle,
  SlidersHorizontal,
  X,
  ChevronDown,
  ChevronUp,
  UserRound,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatNumber, formatRupiah } from '@/lib/format';
import { getCustomerAppFee } from '@/lib/subscription';
import type {
  CashierShift,
  Category,
  CheckoutReceiptResult,
  OpenBill,
  PaymentMethod,
  Product,
  ProductOption,
  Store,
} from '@/types/database';
import { ReceiptModal } from './ReceiptModal';
import { ShiftModal } from './ShiftModal';
import { OpenBillsModal } from './OpenBillsModal';
import { VariantPickerModal } from './VariantPickerModal';

interface PosTerminalProps {
  store: Store;
  isOwner?: boolean;
  cashierName: string;
  initialCategories: Category[];
  initialProducts: Product[];
  initialProductOptions?: ProductOption[];
  initialOpenBills?: OpenBill[];
  initialActiveShift?: CashierShift | null;
}

interface CartItem {
  lineKey: string;
  productId: string;
  quantity: number;
  optionIds: string[];
  variantSummary: string | null;
  priceDelta: number;
}

const PAYMENT_OPTIONS: {
  value: PaymentMethod;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: 'cash', label: 'Tunai', icon: Banknote },
  { value: 'qris', label: 'QRIS', icon: QrCode },
  { value: 'transfer', label: 'Transfer', icon: Landmark },
];

const QUICK_CASH_AMOUNTS = [10000, 20000, 50000, 100000];

function buildLineKey(productId: string, optionIds: string[]): string {
  const sorted = [...optionIds].sort();
  return sorted.length > 0 ? `${productId}::${sorted.join(',')}` : productId;
}

export function PosTerminal({
  store,
  isOwner = false,
  cashierName,
  initialCategories,
  initialProducts,
  initialProductOptions = [],
  initialOpenBills = [],
  initialActiveShift = null,
}: PosTerminalProps) {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [openBills, setOpenBills] = useState<OpenBill[]>(initialOpenBills);
  const [activeShift, setActiveShift] = useState<CashierShift | null>(initialActiveShift);

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [tableNumber, setTableNumber] = useState('');
  const [notes, setNotes] = useState('');

  // Open Bill yang sedang dimuat ke keranjang (bila ada)
  const [activeOpenBill, setActiveOpenBill] = useState<OpenBill | null>(null);
  const [holdingBill, setHoldingBill] = useState(false);
  const [deletingBillId, setDeletingBillId] = useState<string | null>(null);

  // Modals
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [showOpenBillsModal, setShowOpenBillsModal] = useState(false);
  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);

  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [showOrderExtras, setShowOrderExtras] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshingStock, setRefreshingStock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<CheckoutReceiptResult | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Pintasan keyboard '/' untuk langsung fokus ke kolom cari produk di desktop
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === '/' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && mobileCartOpen) {
        setMobileCartOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileCartOpen]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const optionsByProductMap = useMemo(() => {
    const map = new Map<string, ProductOption[]>();
    for (const opt of initialProductOptions) {
      const list = map.get(opt.product_id) ?? [];
      list.push(opt);
      map.set(opt.product_id, list);
    }
    return map;
  }, [initialProductOptions]);

  const optionByIdMap = useMemo(() => {
    const map = new Map<string, ProductOption>();
    initialProductOptions.forEach((o) => map.set(o.id, o));
    return map;
  }, [initialProductOptions]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    initialCategories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [initialCategories]);

  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    let uncategorized = 0;
    for (const p of products) {
      if (p.category_id) {
        map.set(p.category_id, (map.get(p.category_id) ?? 0) + 1);
      } else {
        uncategorized += 1;
      }
    }
    map.set('uncategorized', uncategorized);
    return map;
  }, [products]);

  // Total qty di keranjang per productId (agregat semua varian untuk validasi stok)
  const cartQtyByProductMap = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((item) => {
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    });
    return map;
  }, [cart]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchSearch =
        !q || p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q);
      const matchCategory =
        selectedCategoryId === 'all' ||
        (selectedCategoryId === 'uncategorized'
          ? !p.category_id
          : p.category_id === selectedCategoryId);
      return matchSearch && matchCategory;
    });
  }, [products, search, selectedCategoryId]);

  const detailedCart = useMemo(() => {
    return cart
      .map((item) => {
        const product = productMap.get(item.productId);
        if (!product) return null;
        const unitPrice = Math.max(0, Number(product.selling_price) + Number(item.priceDelta || 0));
        return {
          ...item,
          product,
          unitPrice,
          lineSubtotal: unitPrice * item.quantity,
          lineCogs: Number(product.cost_price) * item.quantity,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [cart, productMap]);

  const totalItemsInCart = useMemo(
    () => detailedCart.reduce((acc, item) => acc + item.quantity, 0),
    [detailedCart]
  );

  const subtotal = useMemo(
    () => detailedCart.reduce((acc, item) => acc + item.lineSubtotal, 0),
    [detailedCart]
  );

  // Perhitungan diskon, service charge, dan pajak (eksklusif/inklusif) selaras dengan RPC process_checkout
  const discountAmount = Math.max(0, Math.min(subtotal, Math.floor(Number(discountInput) || 0)));
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const serviceChargeRate = Number(store.service_charge_rate ?? 0);
  const serviceChargeAmount = Math.round(afterDiscount * (serviceChargeRate / 100));
  const baseBeforeTax = afterDiscount + serviceChargeAmount;

  const taxRate = Number(store.default_tax_rate ?? 0);
  const taxInclusive = Boolean(store.tax_inclusive ?? false);

  const taxAmount = taxInclusive
    ? taxRate > 0
      ? Math.round(baseBeforeTax - baseBeforeTax / (1 + taxRate / 100))
      : 0
    : Math.round(baseBeforeTax * (taxRate / 100));

  const configuredAppFee = getCustomerAppFee(store);
  const appFeeAmount = detailedCart.length > 0 ? configuredAppFee : 0;

  const totalAmount =
    (taxInclusive ? baseBeforeTax : baseBeforeTax + taxAmount) + appFeeAmount;

  const amountPaid = paymentMethod === 'cash' ? Number(amountPaidInput) || 0 : totalAmount;
  const changeAmount = paymentMethod === 'cash' ? amountPaid - totalAmount : 0;
  const isCashInsufficient = paymentMethod === 'cash' && amountPaid < totalAmount;

  const smartQuickCashAmounts = useMemo(() => {
    if (totalAmount <= 0) return QUICK_CASH_AMOUNTS;
    const candidates = new Set<number>();
    for (const preset of QUICK_CASH_AMOUNTS) {
      if (preset > totalAmount) candidates.add(preset);
    }
    const roundUnits = [10000, 20000, 50000, 100000];
    for (const unit of roundUnits) {
      const rounded = Math.ceil(totalAmount / unit) * unit;
      if (rounded > totalAmount) candidates.add(rounded);
    }
    return Array.from(candidates)
      .sort((a, b) => a - b)
      .slice(0, 4);
  }, [totalAmount]);

  const hasOrderExtrasFilled = Boolean(
    customerName.trim() || tableNumber.trim() || discountAmount > 0 || notes.trim()
  );

  function getCategoryLabel(product: Product): string {
    if (product.category_id && categoryMap.has(product.category_id)) {
      return categoryMap.get(product.category_id)!;
    }
    return product.category || 'Umum';
  }

  function addCartLine(product: Product, pickedOptions: ProductOption[]) {
    setError(null);
    setSuccessMsg(null);

    const currentProductQty = cartQtyByProductMap.get(product.id) ?? 0;
    if (product.stock <= 0) {
      setError(`Stok "${product.name}" sedang habis.`);
      return;
    }
    if (currentProductQty >= product.stock) {
      setError(`Stok "${product.name}" hanya tersedia ${product.stock} ${product.unit}.`);
      return;
    }

    const optionIds = pickedOptions.map((o) => o.id);
    const lineKey = buildLineKey(product.id, optionIds);
    const variantSummary =
      pickedOptions.length > 0 ? pickedOptions.map((o) => o.name).join(', ') : null;
    const priceDelta = pickedOptions.reduce((sum, o) => sum + Number(o.price_delta || 0), 0);

    setCart((prev) => {
      const exists = prev.find((i) => i.lineKey === lineKey);
      if (exists) {
        return prev.map((i) =>
          i.lineKey === lineKey ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          lineKey,
          productId: product.id,
          quantity: 1,
          optionIds,
          variantSummary,
          priceDelta,
        },
      ];
    });
  }

  function handleProductClick(product: Product) {
    setError(null);
    if (product.stock <= 0) {
      setError(`Stok "${product.name}" sedang habis.`);
      return;
    }
    const opts = optionsByProductMap.get(product.id) ?? [];
    if (opts.length > 0) {
      setVariantModalProduct(product);
      return;
    }
    addCartLine(product, []);
  }

  function handleUpdateQty(lineKey: string, nextQty: number) {
    setError(null);
    const target = cart.find((i) => i.lineKey === lineKey);
    if (!target) return;
    const product = productMap.get(target.productId);
    if (!product) return;

    if (nextQty <= 0) {
      setCart((prev) => prev.filter((i) => i.lineKey !== lineKey));
      return;
    }

    const otherQtySameProduct = (cartQtyByProductMap.get(target.productId) ?? 0) - target.quantity;
    if (otherQtySameProduct + nextQty > product.stock) {
      setError(
        `Jumlah melebihi stok tersedia (${product.stock} ${product.unit}) untuk "${product.name}".`
      );
      return;
    }

    setCart((prev) =>
      prev.map((i) => (i.lineKey === lineKey ? { ...i, quantity: nextQty } : i))
    );
  }

  function handleRemoveItem(lineKey: string) {
    setError(null);
    setCart((prev) => prev.filter((i) => i.lineKey !== lineKey));
  }

  function handleClearCart() {
    setError(null);
    setSuccessMsg(null);
    setCart([]);
    setDiscountInput('');
    setAmountPaidInput('');
    setCustomerName('');
    setTableNumber('');
    setNotes('');
    setActiveOpenBill(null);
  }

  async function refreshProductsFromDb() {
    setRefreshingStock(true);
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from('products')
        .select('*')
        .eq('store_id', store.id)
        .eq('is_active', true)
        .order('name', { ascending: true });

      if (data) {
        setProducts(data);
      }
    } finally {
      setRefreshingStock(false);
    }
  }

  async function handleSaveOpenBill() {
    setError(null);
    setSuccessMsg(null);

    if (detailedCart.length === 0) {
      setError('Keranjang masih kosong. Tambahkan produk sebelum menyimpan Open Bill.');
      return;
    }

    if (!customerName.trim() && !tableNumber.trim()) {
      setShowOrderExtras(true);
      setError('Isi Nama Pelanggan atau Nomor Meja agar Open Bill mudah dikenali.');
      return;
    }

    const itemsPayload = detailedCart.map((entry) => ({
      product_id: entry.product.id,
      quantity: entry.quantity,
      option_ids: entry.optionIds,
      variant_summary: entry.variantSummary,
      product_name: entry.product.name,
      unit_price: entry.unitPrice,
    }));

    setHoldingBill(true);
    try {
      const isUpdating = Boolean(activeOpenBill);
      const url = isUpdating ? `/api/open-bills/${activeOpenBill!.id}` : '/api/open-bills';
      const method = isUpdating ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          customer_name: customerName.trim() || null,
          table_number: tableNumber.trim() || null,
          notes: notes.trim() || null,
          discount_amount: discountAmount,
          items: itemsPayload,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        openBill?: OpenBill;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.openBill) {
        setError(json.error || 'Gagal menyimpan Open Bill.');
        return;
      }

      if (isUpdating) {
        setOpenBills((prev) =>
          prev.map((b) => (b.id === json.openBill!.id ? json.openBill! : b))
        );
      } else {
        setOpenBills((prev) => [json.openBill!, ...prev]);
      }

      const label = [
        json.openBill.customer_name,
        json.openBill.table_number ? `Meja ${json.openBill.table_number}` : null,
      ]
        .filter(Boolean)
        .join(' • ');

      handleClearCart();
      setMobileCartOpen(false);
      setSuccessMsg(
        isUpdating
          ? `Open Bill ${json.openBill.bill_number} (${label}) berhasil diperbarui.`
          : `Pesanan ${json.openBill.bill_number} (${label}) disimpan sebagai Open Bill.`
      );
    } catch {
      setError('Terjadi gangguan jaringan saat menyimpan Open Bill.');
    } finally {
      setHoldingBill(false);
    }
  }

  function handleLoadOpenBill(bill: OpenBill) {
    setError(null);
    setSuccessMsg(null);
    const items = Array.isArray(bill.items) ? bill.items : [];
    const nextCart: CartItem[] = [];

    for (const raw of items) {
      const prod = productMap.get(raw.product_id);
      if (!prod) continue;
      const optionIds = Array.isArray(raw.option_ids) ? raw.option_ids : [];
      const resolvedOpts = optionIds
        .map((oid) => optionByIdMap.get(oid))
        .filter((o): o is ProductOption => Boolean(o));
      const priceDelta = resolvedOpts.reduce((sum, o) => sum + Number(o.price_delta || 0), 0);
      const variantSummary =
        resolvedOpts.length > 0
          ? resolvedOpts.map((o) => o.name).join(', ')
          : raw.variant_summary ?? null;

      nextCart.push({
        lineKey: buildLineKey(prod.id, optionIds),
        productId: prod.id,
        quantity: Math.max(1, Number(raw.quantity || 1)),
        optionIds,
        variantSummary,
        priceDelta,
      });
    }

    setCart(nextCart);
    setActiveOpenBill(bill);
    setCustomerName(bill.customer_name ?? '');
    setTableNumber(bill.table_number ?? '');
    setNotes(bill.notes ?? '');
    setDiscountInput(bill.discount_amount > 0 ? String(bill.discount_amount) : '');
    setShowOrderExtras(true);
    setShowOpenBillsModal(false);
    setMobileCartOpen(true);
  }

  async function handleCancelOpenBill(bill: OpenBill) {
    const confirmed = window.confirm(
      `Batalkan pesanan terbuka ${bill.bill_number}? Pesanan ini tidak akan tercatat sebagai transaksi.`
    );
    if (!confirmed) return;

    setDeletingBillId(bill.id);
    try {
      const res = await fetch(
        `/api/open-bills/${bill.id}?store_id=${encodeURIComponent(store.id)}`,
        { method: 'DELETE', credentials: 'same-origin' }
      );
      if (res.ok) {
        setOpenBills((prev) => prev.filter((b) => b.id !== bill.id));
        if (activeOpenBill?.id === bill.id) {
          handleClearCart();
        }
      }
    } finally {
      setDeletingBillId(null);
    }
  }

  async function handleCheckout() {
    setError(null);
    setSuccessMsg(null);

    if (detailedCart.length === 0) {
      setError('Keranjang masih kosong. Pilih produk terlebih dahulu.');
      return;
    }

    if (paymentMethod === 'cash' && (!amountPaidInput || amountPaid < totalAmount)) {
      setError(
        `Uang bayar kurang dari total belanja (${formatRupiah(totalAmount)}). Silakan periksa nominal.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/pos/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          items: detailedCart.map((entry) => ({
            product_id: entry.product.id,
            quantity: entry.quantity,
            option_ids: entry.optionIds,
          })),
          payment_method: paymentMethod,
          amount_paid: paymentMethod === 'cash' ? amountPaid : null,
          discount_amount: discountAmount,
          customer_name: customerName.trim() || null,
          table_number: tableNumber.trim() || null,
          open_bill_id: activeOpenBill?.id ?? null,
          notes: notes.trim() || null,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        receipt?: CheckoutReceiptResult;
        error?: string;
      };

      if (!response.ok || !payload.ok || !payload.receipt) {
        setError(payload.error || 'Checkout gagal diproses. Silakan coba lagi.');
        void refreshProductsFromDb();
        return;
      }

      const soldMap = new Map<string, number>();
      payload.receipt.items.forEach((item) => {
        soldMap.set(item.product_id, (soldMap.get(item.product_id) ?? 0) + item.quantity);
      });

      // 1. Update stok instan di UI
      setProducts((prev) =>
        prev.map((p) => {
          const soldQty = soldMap.get(p.id);
          if (!soldQty) return p;
          return { ...p, stock: Math.max(0, p.stock - soldQty) };
        })
      );

      // 2. Jika berasal dari Open Bill, hapus dari daftar Open Bill aktif
      if (activeOpenBill) {
        setOpenBills((prev) => prev.filter((b) => b.id !== activeOpenBill.id));
      }

      // 3. Reset keranjang & tampilkan struk
      setCart([]);
      setDiscountInput('');
      setAmountPaidInput('');
      setCustomerName('');
      setTableNumber('');
      setNotes('');
      setActiveOpenBill(null);
      setMobileCartOpen(false);
      setCompletedReceipt(payload.receipt);

      // 4. Sinkronkan stok di background
      void refreshProductsFromDb();
    } catch {
      setError('Terjadi gangguan jaringan saat memproses transaksi.');
    } finally {
      setSubmitting(false);
    }
  }

  const cartPanelContent = (
    <div className="flex flex-col h-full">
      {/* Cart Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <ShoppingCart className="h-4 w-4 text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 truncate">
              Keranjang ({formatNumber(totalItemsInCart)} item)
            </h2>
            {activeOpenBill && (
              <p className="text-[11px] font-semibold text-amber-700 truncate">
                Memuat {activeOpenBill.bill_number}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {detailedCart.length > 0 && (
            <button
              type="button"
              onClick={handleClearCart}
              className="text-xs font-semibold text-red-600 hover:text-red-700 hover:underline"
            >
              Kosongkan
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            className="lg:hidden rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup keranjang"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto thin-scrollbar px-4 py-3 space-y-2 max-h-[34vh] lg:max-h-[38vh]">
        {detailedCart.length === 0 ? (
          <div className="py-10 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <ShoppingCart className="h-5 w-5" />
            </div>
            <p className="mt-2.5 text-xs font-medium text-slate-600">Keranjang masih kosong</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Ketuk produk di sebelah kiri atau muat Open Bill.
            </p>
          </div>
        ) : (
          detailedCart.map((entry) => {
            const totalQtySameProduct = cartQtyByProductMap.get(entry.product.id) ?? 0;
            return (
              <div
                key={entry.lineKey}
                className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-2.5 space-y-2 transition-colors hover:border-slate-300/80"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {entry.product.name}
                    </p>
                    {entry.variantSummary && (
                      <p className="text-[11px] font-medium text-emerald-700 truncate">
                        {entry.variantSummary}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatRupiah(entry.unitPrice)} / {entry.product.unit} &middot; Sisa:{' '}
                      {formatNumber(entry.product.stock)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(entry.lineKey)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label={`Hapus ${entry.product.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white shadow-2xs">
                    <button
                      type="button"
                      onClick={() => handleUpdateQty(entry.lineKey, entry.quantity - 1)}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 active:bg-slate-200 rounded-l-lg"
                      aria-label="Kurangi jumlah"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[2.25rem] text-center text-xs font-bold text-slate-900 tabular-nums">
                      {entry.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateQty(entry.lineKey, entry.quantity + 1)}
                      disabled={totalQtySameProduct >= entry.product.stock}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 active:bg-slate-200 rounded-r-lg disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label="Tambah jumlah"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-xs font-bold text-slate-900 tabular-nums">
                    {formatRupiah(entry.lineSubtotal)}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Checkout Details */}
      <div className="border-t border-slate-200/90 p-4 space-y-3 bg-white">
        {/* Accordion Opsi Tambahan: Pelanggan, Meja, Diskon & Catatan */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowOrderExtras((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100/70 transition-colors"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <UserRound className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="truncate">
                Pelanggan, Meja, Diskon &amp; Catatan
              </span>
              {hasOrderExtrasFilled && !showOrderExtras && (
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                  Terisi
                </span>
              )}
            </span>
            {showOrderExtras ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            )}
          </button>

          {showOrderExtras && (
            <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-200/70 bg-white animate-posh-in">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Nama Pelanggan
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Opsional / Open Bill"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-1.5 text-xs text-slate-900 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    No. Meja
                  </label>
                  <input
                    type="text"
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                    placeholder="04 / Takeaway"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-1.5 text-xs text-slate-900 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Diskon (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={subtotal}
                    step="500"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Catatan
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Less ice / bungkus"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-1.5 text-xs text-slate-900 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Summary Numbers */}
        <div className="space-y-1 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs tabular-nums">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span>{formatRupiah(subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="flex justify-between text-red-600">
              <span>Diskon</span>
              <span>-{formatRupiah(discountAmount)}</span>
            </div>
          )}
          {serviceChargeRate > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Service Charge ({serviceChargeRate}%)</span>
              <span>{formatRupiah(serviceChargeAmount)}</span>
            </div>
          )}
          {taxRate > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>
                Pajak ({taxRate}%{taxInclusive ? ' - Inklusif' : ''})
              </span>
              <span>{formatRupiah(taxAmount)}</span>
            </div>
          )}
          {appFeeAmount > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Biaya Layanan Aplikasi</span>
              <span>{formatRupiah(appFeeAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
            <span>Total Belanja</span>
            <span className="text-emerald-700">{formatRupiah(totalAmount)}</span>
          </div>
        </div>

        {/* Payment Method Selector */}
        <div>
          <p className="text-[11px] font-medium text-slate-600 mb-1.5">Metode Pembayaran</p>
          <div className="grid grid-cols-3 gap-1.5">
            {PAYMENT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = paymentMethod === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setPaymentMethod(opt.value);
                    setError(null);
                  }}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Cash Input & Change */}
        {paymentMethod === 'cash' && (
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Uang Diterima (Rp)
              </label>
              <input
                type="number"
                min={0}
                step="500"
                value={amountPaidInput}
                onChange={(e) => setAmountPaidInput(e.target.value)}
                placeholder={totalAmount > 0 ? String(totalAmount) : '0'}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {totalAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setAmountPaidInput(String(totalAmount))}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 active:scale-95"
                >
                  Uang Pas
                </button>
              )}
              {smartQuickCashAmounts.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountPaidInput(String(amt))}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 tabular-nums hover:bg-slate-100 active:scale-95"
                >
                  {formatRupiah(amt)}
                </button>
              ))}
            </div>

            {totalAmount > 0 && amountPaidInput !== '' && (
              <div
                className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold tabular-nums ${
                  isCashInsufficient
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                }`}
              >
                <span>{isCashInsufficient ? 'Uang Kurang' : 'Kembalian'}</span>
                <span className="text-sm font-bold">
                  {formatRupiah(Math.abs(changeAmount))}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Action Buttons: Hold Bill + Checkout */}
        <div className="grid grid-cols-12 gap-2">
          <button
            type="button"
            onClick={handleSaveOpenBill}
            disabled={holdingBill || detailedCart.length === 0}
            className="col-span-5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            title="Simpan sebagai pesanan terbuka (bayar nanti)"
          >
            {holdingBill ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PauseCircle className="h-4 w-4" />
            )}
            {activeOpenBill ? 'Update Bill' : 'Hold Bill'}
          </button>

          <button
            type="button"
            onClick={handleCheckout}
            disabled={
              submitting ||
              detailedCart.length === 0 ||
              (paymentMethod === 'cash' && (!amountPaidInput || isCashInsufficient))
            }
            className="col-span-7 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting
              ? 'Memproses...'
              : `Bayar ${totalAmount > 0 ? formatRupiah(totalAmount) : ''}`}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Kasir (POS)</h1>
          <p className="text-sm text-slate-600">
            Klik produk untuk masuk keranjang, simpan Open Bill, atau langsung checkout.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowShiftModal(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              activeShift
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            {activeShift ? 'Shift Aktif' : 'Buka Shift'}
          </button>

          <button
            type="button"
            onClick={() => setShowOpenBillsModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ClipboardList className="h-3.5 w-3.5 text-amber-600" />
            Open Bill
            {openBills.length > 0 && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                {openBills.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={refreshProductsFromDb}
            disabled={refreshingStock}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingStock ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Product Catalog */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5 shadow-2xs space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim() && filteredProducts.length === 1) {
                    const onlyMatch = filteredProducts[0];
                    if (onlyMatch && onlyMatch.stock > 0) {
                      e.preventDefault();
                      handleProductClick(onlyMatch);
                      setSearch('');
                    }
                  }
                }}
                placeholder="Cari nama produk atau SKU... (tekan / untuk fokus)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-9 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Bersihkan pencarian"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedCategoryId === 'all'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-slate-100/90 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                Semua ({formatNumber(products.length)})
              </button>
              {initialCategories.map((cat) => {
                const count = categoryCountMap.get(cat.id) ?? 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedCategoryId === cat.id
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-slate-100/90 text-slate-700 hover:bg-slate-200/80'
                    }`}
                  >
                    {cat.name}{' '}
                    <span className="opacity-75 tabular-nums">({formatNumber(count)})</span>
                  </button>
                );
              })}
              {(categoryCountMap.get('uncategorized') ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('uncategorized')}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selectedCategoryId === 'uncategorized'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-slate-100/90 text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  Umum ({formatNumber(categoryCountMap.get('uncategorized') ?? 0)})
                </button>
              )}
            </div>
          </div>

          {/* Product Grid */}
          {products.length === 0 ? (
            <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
              <Package className="mx-auto h-10 w-10 text-slate-400" />
              <h2 className="mt-3 text-base font-bold text-slate-900">Belum Ada Produk Aktif</h2>
              <p className="mt-1 text-sm text-slate-600">
                Tambahkan produk dan stok awal di halaman Produk &amp; Stok untuk mulai berjualan.
              </p>
              <Link
                href="/products"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Buka Produk &amp; Stok
              </Link>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
              Produk tidak ditemukan. Coba kata kunci atau kategori lain.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredProducts.map((product) => {
                const inCartQty = cartQtyByProductMap.get(product.id) ?? 0;
                const isOutOfStock = product.stock <= 0;
                const isLowStock = !isOutOfStock && product.stock <= (product.min_stock ?? 5);
                const hasOptions = (optionsByProductMap.get(product.id)?.length ?? 0) > 0;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleProductClick(product)}
                    disabled={isOutOfStock}
                    className={`relative text-left rounded-2xl border p-3.5 transition-all flex flex-col justify-between gap-2.5 ${
                      isOutOfStock
                        ? 'border-slate-200 bg-slate-100/70 opacity-60 cursor-not-allowed'
                        : inCartQty > 0
                          ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/20 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-emerald-400 hover:shadow-sm active:scale-[0.99]'
                    }`}
                  >
                    {inCartQty > 0 && (
                      <span className="absolute -top-2 -right-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-xs font-bold text-white shadow-sm">
                        {inCartQty}x
                      </span>
                    )}

                    <div>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {getCategoryLabel(product)}
                        </span>
                        {hasOptions && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                            <SlidersHorizontal className="h-2.5 w-2.5" />
                            Varian
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-slate-900 line-clamp-2">
                        {product.name}
                      </p>
                      {product.sku && (
                        <p className="text-[11px] text-slate-400 font-mono">{product.sku}</p>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-slate-100">
                      <p className="text-sm font-extrabold text-emerald-700 tabular-nums">
                        {formatRupiah(product.selling_price)}
                      </p>
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-slate-400 truncate">
                          {product.unit}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 font-semibold shrink-0 ${
                            isOutOfStock
                              ? 'text-red-600'
                              : isLowStock
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {(isOutOfStock || isLowStock) && (
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                          )}
                          {isOutOfStock ? 'Habis' : `${formatNumber(product.stock)} ${product.unit}`}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Desktop Sticky Cart Panel */}
        <div className="hidden lg:block lg:col-span-5 xl:col-span-4 lg:sticky lg:top-6">
          <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
            {cartPanelContent}
          </div>
        </div>
      </div>

      {/* Mobile Floating Cart Bar */}
      {totalItemsInCart > 0 && (
        <div className="lg:hidden fixed bottom-[4.4rem] inset-x-3.5 z-30 animate-posh-in">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="w-full flex items-center justify-between rounded-2xl bg-emerald-600 px-4 py-3 text-white shadow-[0_10px_25px_rgba(5,150,105,0.3)] hover:bg-emerald-700 active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-7 min-w-7 px-1.5 items-center justify-center rounded-xl bg-white/20 text-xs font-bold tabular-nums">
                {totalItemsInCart}
              </span>
              <span className="text-sm font-semibold">Lihat Keranjang &amp; Bayar</span>
            </div>
            <span className="text-sm font-extrabold tabular-nums">{formatRupiah(totalAmount)}</span>
          </button>
        </div>
      )}

      {/* Mobile Cart Drawer */}
      {mobileCartOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-900/45 backdrop-blur-[2px]"
          onClick={() => setMobileCartOpen(false)}
        >
          <div
            className="w-full max-h-[90vh] rounded-t-3xl bg-white shadow-2xl overflow-hidden flex flex-col animate-posh-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2 pb-0.5">
              <span className="h-1 w-10 rounded-full bg-slate-200" />
            </div>
            {cartPanelContent}
          </div>
        </div>
      )}

      {/* Modals */}
      {showShiftModal && (
        <ShiftModal
          storeId={store.id}
          onClose={() => setShowShiftModal(false)}
          onShiftChanged={(nextShift) => setActiveShift(nextShift)}
        />
      )}

      {showOpenBillsModal && (
        <OpenBillsModal
          openBills={openBills}
          deletingId={deletingBillId}
          onSelect={handleLoadOpenBill}
          onCancelBill={handleCancelOpenBill}
          onClose={() => setShowOpenBillsModal(false)}
        />
      )}

      {variantModalProduct && (
        <VariantPickerModal
          product={variantModalProduct}
          options={optionsByProductMap.get(variantModalProduct.id) ?? []}
          onClose={() => setVariantModalProduct(null)}
          onConfirm={(picked) => {
            addCartLine(variantModalProduct, picked);
            setVariantModalProduct(null);
          }}
        />
      )}

      {completedReceipt && (
        <ReceiptModal
          store={store}
          isOwner={isOwner}
          cashierName={cashierName}
          receipt={completedReceipt}
          onClose={() => setCompletedReceipt(null)}
        />
      )}
    </div>
  );
}
