'use client';

import { useState, type FormEvent } from 'react';
import { X, Truck, Plus, Trash2, Loader2, AlertCircle, UserPlus } from 'lucide-react';
import { formatNumber, formatRupiah } from '@/lib/format';
import { getBusinessProfile, type BusinessType } from '@/lib/business-profile';
import type {
  Ingredient,
  PaymentMethod,
  Product,
  PurchaseItemType,
  PurchasePaymentType,
  Supplier,
} from '@/types/database';

interface PurchaseFormModalProps {
  storeId: string;
  businessType?: BusinessType;
  defaultDate: string;
  suppliers: Supplier[];
  products: Product[];
  ingredients: Ingredient[];
  onClose: () => void;
  onSupplierCreated: (supplier: Supplier) => void;
  onCreated: () => void;
}

interface DraftLine {
  key: string;
  item_type: PurchaseItemType;
  target_id: string;
  quantity: string;
  unit_cost: string;
}

function formatUnitCost(value: number): string {
  const num = Number(value || 0);
  if (num === 0) return 'Rp 0';
  if (Number.isInteger(num)) {
    return `Rp ${formatNumber(num)}`;
  }
  return `Rp ${num.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function PurchaseFormModal({
  storeId,
  businessType,
  defaultDate,
  suppliers,
  products,
  ingredients,
  onClose,
  onSupplierCreated,
  onCreated,
}: PurchaseFormModalProps) {
  const businessProfile = getBusinessProfile(businessType);
  const allowIngredientPurchase = businessProfile.showRecipesAndMaterials;
  const defaultType: PurchaseItemType =
    !allowIngredientPurchase || products.length > 0 ? 'product' : 'ingredient';
  const defaultFirstId =
    defaultType === 'product' ? (products[0]?.id ?? '') : (ingredients[0]?.id ?? '');
  const defaultFirstCost =
    defaultType === 'product'
      ? products[0]
        ? String(products[0].cost_price)
        : '0'
      : ingredients[0]
        ? String(Math.round(Number(ingredients[0].unit_cost) * Number(ingredients[0].conversion_factor)))
        : '0';

  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const [purchaseDate, setPurchaseDate] = useState(defaultDate);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paymentType, setPaymentType] = useState<PurchasePaymentType>('cash_full');
  const [initialPaidInput, setInitialPaidInput] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('transfer');
  const [notes, setNotes] = useState('');

  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: 'line-1',
      item_type: defaultType,
      target_id: defaultFirstId,
      quantity: '1',
      unit_cost: defaultFirstCost,
    },
  ]);

  // Quick Add Supplier inline state
  const [showAddSupplier, setShowAddSupplier] = useState(suppliers.length === 0);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grandTotal = lines.reduce((acc, line) => {
    const qty = Math.max(0, Math.floor(Number(line.quantity) || 0));
    const cost = Math.max(0, Number(line.unit_cost) || 0);
    return acc + qty * cost;
  }, 0);

  const initialPaid =
    paymentType === 'cash_full' ? grandTotal : Math.max(0, Number(initialPaidInput) || 0);
  const remainingDebt = Math.max(0, grandTotal - initialPaid);

  function handleItemTypeChange(key: string, nextType: PurchaseItemType) {
    const firstId = nextType === 'product' ? (products[0]?.id ?? '') : (ingredients[0]?.id ?? '');
    const firstCost =
      nextType === 'product'
        ? products[0]
          ? String(products[0].cost_price)
          : '0'
        : ingredients[0]
          ? String(
              Math.round(
                Number(ingredients[0].unit_cost) * Number(ingredients[0].conversion_factor)
              )
            )
          : '0';

    setLines((prev) =>
      prev.map((line) =>
        line.key === key
          ? { ...line, item_type: nextType, target_id: firstId, unit_cost: firstCost }
          : line
      )
    );
  }

  function handleTargetChange(key: string, itemType: PurchaseItemType, targetId: string) {
    let suggestedCost = '0';
    if (itemType === 'product') {
      const p = products.find((item) => item.id === targetId);
      if (p) suggestedCost = String(p.cost_price);
    } else {
      const ing = ingredients.find((item) => item.id === targetId);
      if (ing) {
        suggestedCost = String(
          Math.round(Number(ing.unit_cost) * Number(ing.conversion_factor))
        );
      }
    }

    setLines((prev) =>
      prev.map((line) =>
        line.key === key ? { ...line, target_id: targetId, unit_cost: suggestedCost } : line
      )
    );
  }

  function handleAddLine() {
    const type: PurchaseItemType =
      products.length > 0 || !allowIngredientPurchase ? 'product' : 'ingredient';
    const id = type === 'product' ? (products[0]?.id ?? '') : (ingredients[0]?.id ?? '');
    const cost =
      type === 'product'
        ? products[0]
          ? String(products[0].cost_price)
          : '0'
        : ingredients[0]
          ? String(
              Math.round(
                Number(ingredients[0].unit_cost) * Number(ingredients[0].conversion_factor)
              )
            )
          : '0';

    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length + 1}`,
        item_type: type,
        target_id: id,
        quantity: '1',
        unit_cost: cost,
      },
    ]);
  }

  function handleRemoveLine(key: string) {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  }

  async function handleQuickAddSupplier() {
    setError(null);
    if (!newSupplierName.trim()) {
      setError('Nama supplier baru wajib diisi.');
      return;
    }

    setSavingSupplier(true);
    try {
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          name: newSupplierName.trim(),
          phone: newSupplierPhone.trim() || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        supplier?: Supplier;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.supplier) {
        setError(payload.error || 'Gagal menambah supplier.');
        return;
      }

      onSupplierCreated(payload.supplier);
      setSupplierId(payload.supplier.id);
      setNewSupplierName('');
      setNewSupplierPhone('');
      setShowAddSupplier(false);
    } catch {
      setError('Terjadi gangguan jaringan saat menambah supplier.');
    } finally {
      setSavingSupplier(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!supplierId) {
      setError('Silakan pilih atau tambahkan supplier terlebih dahulu.');
      return;
    }

    const validItems = lines
      .map((l) => ({
        product_id: l.item_type === 'product' ? l.target_id : null,
        ingredient_id: l.item_type === 'ingredient' ? l.target_id : null,
        quantity: Math.floor(Number(l.quantity) || 0),
        unit_cost: Math.max(0, Number(l.unit_cost) || 0),
      }))
      .filter((l) => (l.product_id || l.ingredient_id) && l.quantity > 0);

    if (validItems.length === 0) {
      setError('Tambahkan minimal 1 barang (Produk atau Bahan Baku) dengan jumlah lebih dari 0.');
      return;
    }

    if (grandTotal <= 0) {
      setError('Total pembelian harus lebih dari Rp0.');
      return;
    }

    if (paymentType === 'installment' && initialPaid > grandTotal) {
      setError('Pembayaran awal tidak boleh melebihi total pembelian.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          supplier_id: supplierId,
          purchase_date: purchaseDate,
          payment_type: paymentType,
          initial_paid_amount: paymentType === 'cash_full' ? grandTotal : initialPaid,
          payment_method: paymentMethod,
          items: validItems,
          invoice_number: invoiceNumber.trim() || null,
          notes: notes.trim() || null,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };

      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Gagal menyimpan pembelian.');
        return;
      }

      onCreated();
    } catch {
      setError('Terjadi gangguan jaringan saat menyimpan pembelian.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Catat Pembelian / Restock Barang</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal pembelian"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Supplier & Date Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-sm font-medium text-slate-700">
                  Supplier <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddSupplier((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {showAddSupplier ? 'Tutup Form' : '+ Supplier Baru'}
                </button>
              </div>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                required={!showAddSupplier}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="">-- Pilih Supplier --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.phone ? ` (${s.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tanggal <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  No. Nota <span className="text-slate-400 font-normal text-xs">(opsional)</span>
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="Otomatis PO-..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>
          </div>

          {/* Inline Quick Add Supplier */}
          {showAddSupplier && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-emerald-900">Tambah Supplier Cepat</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newSupplierName}
                  onChange={(e) => setNewSupplierName(e.target.value)}
                  placeholder="Nama Supplier (mis. Roastery Bandung)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="tel"
                  value={newSupplierPhone}
                  onChange={(e) => setNewSupplierPhone(e.target.value)}
                  placeholder="No. WA / Telp (opsional)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleQuickAddSupplier()}
                  disabled={savingSupplier}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingSupplier && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Simpan Supplier
                </button>
              </div>
            </div>
          )}

          {/* Multi-Item Lines (Produk atau Bahan Baku) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-slate-800">Daftar Barang Dibeli</label>
              <button
                type="button"
                onClick={handleAddLine}
                disabled={products.length === 0 && ingredients.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris
              </button>
            </div>

            {products.length === 0 && (!allowIngredientPurchase || ingredients.length === 0) ? (
              <p className="text-xs text-red-600">
                {allowIngredientPurchase
                  ? `Belum ada ${businessProfile.terms.itemSingular} maupun ${
                      businessProfile.id === 'manufacturing' ? 'Material' : 'Bahan Baku'
                    } aktif.`
                  : `Belum ada ${businessProfile.terms.itemSingular} aktif. Tambahkan terlebih dahulu di menu ${businessProfile.terms.catalogNav}.`}
              </p>
            ) : (
              <div className="space-y-2.5">
                {lines.map((line) => {
                  const qty = Math.max(0, Math.floor(Number(line.quantity) || 0));
                  const cost = Math.max(0, Number(line.unit_cost) || 0);
                  const lineSub = qty * cost;

                  const selectedIngredient =
                    line.item_type === 'ingredient'
                      ? ingredients.find((i) => i.id === line.target_id)
                      : null;

                  const convertedBaseQty = selectedIngredient
                    ? qty * Number(selectedIngredient.conversion_factor || 1)
                    : 0;
                  const estCostPerBase =
                    convertedBaseQty > 0 ? lineSub / convertedBaseQty : 0;

                  return (
                    <div
                      key={line.key}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                    >
                      <div className="grid grid-cols-12 gap-2 items-center">
                        {/* Tipe Item: Produk / Barang vs Bahan Baku (sesuai bidang usaha) */}
                        {allowIngredientPurchase && (
                          <div className="col-span-5 sm:col-span-3">
                            <select
                              value={line.item_type}
                              onChange={(e) =>
                                handleItemTypeChange(line.key, e.target.value as PurchaseItemType)
                              }
                              aria-label="Tipe barang"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none"
                            >
                              <option value="product">{businessProfile.terms.itemSingular}</option>
                              <option value="ingredient">
                                {businessProfile.id === 'manufacturing'
                                  ? 'Material Baku'
                                  : 'Bahan Baku'}
                              </option>
                            </select>
                          </div>
                        )}

                        {/* Pilihan Produk atau Bahan Baku */}
                        <div
                          className={
                            allowIngredientPurchase
                              ? 'col-span-7 sm:col-span-4'
                              : 'col-span-12 sm:col-span-7'
                          }
                        >
                          <select
                            value={line.target_id}
                            onChange={(e) =>
                              handleTargetChange(line.key, line.item_type, e.target.value)
                            }
                            required
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                          >
                            <option value="">
                              {line.item_type === 'product'
                                ? `Pilih ${businessProfile.terms.itemSingular.toLowerCase()}...`
                                : businessProfile.id === 'manufacturing'
                                  ? 'Pilih material baku...'
                                  : 'Pilih bahan baku...'}
                            </option>
                            {line.item_type === 'product'
                              ? products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.unit})
                                  </option>
                                ))
                              : ingredients.map((ing) => (
                                  <option key={ing.id} value={ing.id}>
                                    {ing.name} ({ing.purchase_unit})
                                  </option>
                                ))}
                          </select>
                        </div>

                        {/* Qty */}
                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            min={1}
                            step="1"
                            required
                            value={line.quantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.key === line.key ? { ...l, quantity: e.target.value } : l
                                )
                              )
                            }
                            placeholder="Qty"
                            aria-label="Jumlah beli"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        {/* Harga Beli Satuan */}
                        <div className="col-span-6 sm:col-span-2">
                          <input
                            type="number"
                            min={0}
                            step="100"
                            required
                            value={line.unit_cost}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.key === line.key ? { ...l, unit_cost: e.target.value } : l
                                )
                              )
                            }
                            placeholder="Harga Beli"
                            aria-label="Harga beli satuan"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        {/* Delete */}
                        <div className="col-span-2 sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.key)}
                            disabled={lines.length === 1}
                            className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 disabled:opacity-30"
                            aria-label="Hapus baris"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Subtotal & Live Conversion Preview for Ingredients */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-200/70">
                        {selectedIngredient ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-800">
                            Konversi: {formatNumber(qty)} {selectedIngredient.purchase_unit} &rarr;{' '}
                            {formatNumber(convertedBaseQty)} {selectedIngredient.base_unit} &bull;
                            Est. HPP: {formatUnitCost(estCostPerBase)}/{selectedIngredient.base_unit}
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            {line.item_type === 'product'
                              ? 'Stok produk akan bertambah otomatis'
                              : 'Pilih bahan baku untuk melihat konversi satuan'}
                          </span>
                        )}
                        <span className="font-bold text-slate-900 tabular-nums">
                          Subtotal: {formatRupiah(lineSub)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl bg-slate-100 px-4 py-2.5 text-sm">
              <span className="font-bold text-slate-700">Grand Total Pembelian</span>
              <span className="text-base font-extrabold text-slate-900 tabular-nums">
                {formatRupiah(grandTotal)}
              </span>
            </div>
          </div>

          {/* Payment Type: Lunas vs Cicilan */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <p className="text-sm font-bold text-slate-800">Skema Pembayaran</p>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setPaymentType('cash_full')}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  paymentType === 'cash_full'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lunas Langsung
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentType('installment');
                  setInitialPaidInput('0');
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  paymentType === 'installment'
                    ? 'bg-white text-amber-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cicilan / Tempo (Hutang)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {paymentType === 'installment' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pembayaran Awal / DP (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={grandTotal}
                    step="1000"
                    value={initialPaidInput}
                    onChange={(e) => setInitialPaidInput(e.target.value)}
                    placeholder="0 jika belum bayar"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              <div className={paymentType === 'cash_full' ? 'sm:col-span-2' : ''}>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Metode Pembayaran
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="transfer">Transfer Bank</option>
                  <option value="cash">Tunai</option>
                  <option value="qris">QRIS</option>
                </select>
              </div>
            </div>

            {paymentType === 'installment' && (
              <div className="flex items-center justify-between rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-amber-900">Estimasi Sisa Hutang Vendor:</span>
                <span className="text-sm font-extrabold text-amber-800 tabular-nums">
                  {formatRupiah(remainingDebt)}
                </span>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Catatan <span className="text-slate-400 font-normal">(opsional)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Jatuh tempo 14 hari / dikirim kurir supplier"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || grandTotal <= 0}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? 'Menyimpan...' : 'Simpan Pembelian & Tambah Stok'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
