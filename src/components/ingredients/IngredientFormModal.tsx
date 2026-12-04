'use client';

import { useState, type FormEvent } from 'react';
import { X, Layers, Loader2, AlertCircle } from 'lucide-react';
import { formatNumber } from '@/lib/format';
import type { Ingredient } from '@/types/database';

export const INGREDIENT_CATEGORIES = [
  'Kopi & Susu',
  'Bahan Kue',
  'Makanan & Bumbu',
  'Sirup & Pemanis',
  'Kemasan',
  'Lainnya',
];

const BASE_UNITS = ['gram', 'ml', 'pcs', 'butir', 'lembar', 'sachet'];
const PURCHASE_UNITS = ['kg', 'liter', 'pack', 'dus', 'botol', 'kaleng', 'bal', 'pcs'];

interface IngredientFormModalProps {
  storeId: string;
  editingIngredient: Ingredient | null;
  onClose: () => void;
  onSaved: (ingredient: Ingredient, isEdit: boolean) => void;
}

export function IngredientFormModal({
  storeId,
  editingIngredient,
  onClose,
  onSaved,
}: IngredientFormModalProps) {
  const isEdit = Boolean(editingIngredient);

  const [name, setName] = useState(editingIngredient?.name ?? '');
  const [category, setCategory] = useState(editingIngredient?.category ?? 'Kopi & Susu');
  const [purchaseUnit, setPurchaseUnit] = useState(editingIngredient?.purchase_unit ?? 'kg');
  const [baseUnit, setBaseUnit] = useState(editingIngredient?.base_unit ?? 'gram');
  const [conversionFactor, setConversionFactor] = useState(
    editingIngredient ? String(editingIngredient.conversion_factor) : '1000'
  );
  const [currentStock, setCurrentStock] = useState(
    editingIngredient ? String(editingIngredient.current_stock) : '0'
  );
  const [unitCost, setUnitCost] = useState(
    editingIngredient ? String(editingIngredient.unit_cost) : '0'
  );
  const [minStock, setMinStock] = useState(
    editingIngredient ? String(editingIngredient.min_stock) : '0'
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numConversion = Number(conversionFactor) || 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Nama bahan baku wajib diisi.');
      return;
    }
    if (!Number.isFinite(numConversion) || numConversion <= 0) {
      setError('Faktor konversi harus lebih dari 0.');
      return;
    }

    setSaving(true);
    try {
      const endpoint = isEdit
        ? `/api/ingredients/${editingIngredient!.id}`
        : '/api/ingredients';
      const method = isEdit ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          name: name.trim(),
          category: category.trim() || 'Lainnya',
          purchase_unit: purchaseUnit.trim() || baseUnit.trim() || 'pcs',
          base_unit: baseUnit.trim() || 'gram',
          conversion_factor: numConversion,
          current_stock: Math.max(0, Number(currentStock) || 0),
          unit_cost: Math.max(0, Number(unitCost) || 0),
          min_stock: Math.max(0, Number(minStock) || 0),
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        ingredient?: Ingredient;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.ingredient) {
        setError(payload.error || 'Gagal menyimpan bahan baku.');
        return;
      }

      onSaved(payload.ingredient, isEdit);
    } catch {
      setError('Terjadi gangguan jaringan saat menyimpan bahan baku.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              {isEdit ? 'Edit Bahan Baku' : 'Tambah Bahan Baku Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal bahan baku"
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
              Nama Bahan Baku <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Biji Kopi Espresso / Susu UHT / Cup 16oz"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Kategori</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {INGREDIENT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    category === cat
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Atau ketik kategori lain..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Konversi Satuan */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <p className="text-xs font-bold text-slate-800">Konversi Satuan Beli ke Satuan Resep</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Satuan Beli *
                </label>
                <input
                  type="text"
                  list="purchase-unit-options"
                  required
                  value={purchaseUnit}
                  onChange={(e) => setPurchaseUnit(e.target.value)}
                  placeholder="kg / liter / pack"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <datalist id="purchase-unit-options">
                  {PURCHASE_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Faktor Konversi *
                </label>
                <input
                  type="number"
                  min={0.0001}
                  step="any"
                  required
                  value={conversionFactor}
                  onChange={(e) => setConversionFactor(e.target.value)}
                  placeholder="1000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Satuan Terkecil *
                </label>
                <input
                  type="text"
                  list="base-unit-options"
                  required
                  value={baseUnit}
                  onChange={(e) => setBaseUnit(e.target.value)}
                  placeholder="gram / ml / pcs"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <datalist id="base-unit-options">
                  {BASE_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 font-semibold">
              Konversi aktif: 1 {purchaseUnit || '...'} = {formatNumber(numConversion)}{' '}
              {baseUnit || '...'}
            </div>
          </div>

          {/* Stok, HPP, Min Stock */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {!isEdit && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Stok Awal ({baseUnit})
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={currentStock}
                  onChange={(e) => setCurrentStock(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            <div className={isEdit ? 'sm:col-span-2' : ''}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                HPP per {baseUnit} (Rp)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="Mis. 220"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Min. Stok ({baseUnit})
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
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
              {saving ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Bahan Baku'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
