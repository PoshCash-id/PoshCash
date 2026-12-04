'use client';

import { useState, type FormEvent } from 'react';
import { X, Loader2, AlertCircle, Package } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatPercent, formatRupiah } from '@/lib/format';
import type { Category, Product } from '@/types/database';

interface ProductFormModalProps {
  storeId: string;
  userId: string;
  categories: Category[];
  editingProduct: Product | null;
  onClose: () => void;
  onSaved: (saved: Product, isEdit: boolean) => void;
}

const COMMON_UNITS = ['pcs', 'cup', 'porsi', 'botol', 'bungkus', 'box', 'kg', 'liter'];

export function ProductFormModal({
  storeId,
  userId,
  categories,
  editingProduct,
  onClose,
  onSaved,
}: ProductFormModalProps) {
  const isEdit = Boolean(editingProduct);

  const [name, setName] = useState(editingProduct?.name ?? '');
  const [sku, setSku] = useState(editingProduct?.sku ?? '');
  const [categoryId, setCategoryId] = useState(editingProduct?.category_id ?? '');
  const [unit, setUnit] = useState(editingProduct?.unit ?? 'pcs');
  const [costPrice, setCostPrice] = useState(
    editingProduct ? String(editingProduct.cost_price) : ''
  );
  const [sellingPrice, setSellingPrice] = useState(
    editingProduct ? String(editingProduct.selling_price) : ''
  );
  const [stock, setStock] = useState(editingProduct ? String(editingProduct.stock) : '0');
  const [minStock, setMinStock] = useState(
    editingProduct ? String(editingProduct.min_stock ?? 5) : '5'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numericCost = Number(costPrice) || 0;
  const numericSell = Number(sellingPrice) || 0;
  const marginAmount = numericSell - numericCost;
  const marginPercent = numericSell > 0 ? marginAmount / numericSell : 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Nama produk wajib diisi.');
      return;
    }

    if (numericSell < 0 || numericCost < 0) {
      setError('Harga jual dan harga modal tidak boleh negatif.');
      return;
    }

    const numericStock = Math.max(0, Math.floor(Number(stock) || 0));
    const numericMinStock = Math.max(0, Math.floor(Number(minStock) || 0));
    const selectedCategory = categories.find((c) => c.id === categoryId);

    setSaving(true);
    try {
      const supabase = createClient();

      if (isEdit && editingProduct) {
        const { data, error: updateError } = await supabase
          .from('products')
          .update({
            name: name.trim(),
            sku: sku.trim() || null,
            category_id: selectedCategory?.id ?? null,
            category: selectedCategory?.name ?? 'Umum',
            unit: unit.trim() || 'pcs',
            cost_price: numericCost,
            selling_price: numericSell,
            min_stock: numericMinStock,
          })
          .eq('id', editingProduct.id)
          .eq('store_id', storeId)
          .select('*')
          .single();

        if (updateError) {
          setError(updateError.message);
          return;
        }

        onSaved(data, true);
      } else {
        const { data, error: insertError } = await supabase
          .from('products')
          .insert({
            store_id: storeId,
            name: name.trim(),
            sku: sku.trim() || null,
            category_id: selectedCategory?.id ?? null,
            category: selectedCategory?.name ?? 'Umum',
            unit: unit.trim() || 'pcs',
            cost_price: numericCost,
            selling_price: numericSell,
            stock: numericStock,
            min_stock: numericMinStock,
            is_active: true,
          })
          .select('*')
          .single();

        if (insertError) {
          setError(insertError.message);
          return;
        }

        // Catat log stok awal bila stok awal > 0
        if (numericStock > 0) {
          await supabase.from('stock_logs').insert({
            store_id: storeId,
            product_id: data.id,
            change_type: 'initial',
            quantity_change: numericStock,
            stock_before: 0,
            stock_after: numericStock,
            notes: 'Stok awal produk baru',
            created_by: userId,
          });
        }

        onSaved(data, false);
      }
    } catch {
      setError('Gagal menyimpan produk. Silakan coba lagi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              {isEdit ? 'Edit Produk' : 'Tambah Produk Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Nama Produk <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Es Kopi Susu Aren"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                SKU / Kode <span className="text-slate-400 font-normal">(opsional)</span>
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Contoh: KPI-001"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Kategori</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                <option value="">Umum / Tanpa Kategori</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Satuan</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {COMMON_UNITS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    unit === u
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Atau ketik satuan lain..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Harga Modal / HPP (Rp)
              </label>
              <input
                type="number"
                min={0}
                step="100"
                required
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="8500"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Harga Jual (Rp) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min={0}
                step="100"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="18000"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
          </div>

          {/* Live Margin Preview */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium">Estimasi Margin Kotor:</span>
            <span
              className={`font-bold ${
                marginAmount < 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {formatRupiah(marginAmount)} ({formatPercent(marginPercent)})
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!isEdit && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Stok Awal</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  required
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            )}

            <div className={isEdit ? 'sm:col-span-2' : ''}>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Minimal Stok (Peringatan)
              </label>
              <input
                type="number"
                min={0}
                step="1"
                required
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              {isEdit && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Untuk mengubah jumlah stok produk yang sudah ada, gunakan tombol <strong>+ Stok / Koreksi</strong> agar riwayat tercatat di kartu stok.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Produk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
