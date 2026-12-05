'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Save,
  RefreshCw,
  ChefHat,
  PackagePlus,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Calculator,
  Boxes,
  Printer,
  X,
} from 'lucide-react';
import { formatNumber, formatRupiah } from '@/lib/format';
import type {
  Ingredient,
  ProductRecipe,
  ProduceFromRecipeResult,
  SaveProductRecipeResult,
  Store,
} from '@/types/database';
import { ProductionSlipModal, type ProductionSlipData } from './ProductionSlipModal';

export interface RecipeProduct {
  id: string;
  store_id: string;
  name: string;
  sku: string | null;
  category: string;
  unit: string;
  cost_price: number;
  stock: number;
  min_stock: number;
}

interface RecipeRowDraft {
  localId: string;
  ingredient_id: string;
  qty_per_unit: string;
  notes: string;
}

interface RecipeBomPanelProps {
  store: Store;
  actorName: string;
  canManage: boolean;
  products: RecipeProduct[];
  ingredients: Ingredient[];
  recipes: ProductRecipe[];
  onDataSynced: (payload: {
    products: RecipeProduct[];
    ingredients: Ingredient[];
    recipes: ProductRecipe[];
  }) => void;
  onProductCreated: (product: RecipeProduct) => void;
}

function formatUnitCost(value: number): string {
  const num = Number(value || 0);
  if (num === 0) return 'Rp 0';
  if (Number.isInteger(num)) {
    return `Rp ${formatNumber(num)}`;
  }
  return `Rp ${num.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatQty(value: number): string {
  const num = Number(value || 0);
  if (Number.isInteger(num)) return formatNumber(num);
  return num.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

function createLocalId(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function RecipeBomPanel({
  store,
  actorName,
  canManage,
  products,
  ingredients,
  recipes,
  onDataSynced,
  onProductCreated,
}: RecipeBomPanelProps) {
  const storeId = store.id;
  const [selectedProductId, setSelectedProductId] = useState<string>(
    products[0]?.id ?? ''
  );
  const [rows, setRows] = useState<RecipeRowDraft[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const [savingRecipe, setSavingRecipe] = useState(false);
  const [syncingHpp, setSyncingHpp] = useState(false);

  // Quick create menu (tanpa input harga jual / margin)
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuUnit, setNewMenuUnit] = useState('porsi');
  const [newMenuCategory, setNewMenuCategory] = useState('Makanan & Minuman');
  const [creatingMenu, setCreatingMenu] = useState(false);

  // Produksi / Masukkan ke Stok
  const [produceQty, setProduceQty] = useState('1');
  const [produceNotes, setProduceNotes] = useState('');
  const [producing, setProducing] = useState(false);
  const [lastProductionSlip, setLastProductionSlip] = useState<ProductionSlipData | null>(null);
  const [showSlipModal, setShowSlipModal] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const ingredientMap = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const ing of ingredients) {
      map.set(ing.id, ing);
    }
    return map;
  }, [ingredients]);

  const recipeCountByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const rec of recipes) {
      map.set(rec.product_id, (map.get(rec.product_id) ?? 0) + 1);
    }
    return map;
  }, [recipes]);

  // Pastikan selectedProductId selalu valid bila daftar produk berubah
  useEffect(() => {
    if (!selectedProductId && products.length > 0) {
      setSelectedProductId(products[0].id);
    } else if (
      selectedProductId &&
      products.length > 0 &&
      !products.some((p) => p.id === selectedProductId)
    ) {
      setSelectedProductId(products[0].id);
    }
  }, [products, selectedProductId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const savedProductRecipes = useMemo(
    () => recipes.filter((r) => r.product_id === selectedProductId),
    [recipes, selectedProductId]
  );

  // Sinkronkan draft baris saat produk dipilih atau data resep dari server berubah
  useEffect(() => {
    setRows(
      savedProductRecipes.map((r) => ({
        localId: r.id,
        ingredient_id: r.ingredient_id,
        qty_per_unit: String(Number(r.qty_per_unit)),
        notes: r.notes ?? '',
      }))
    );
    setHasUnsavedChanges(false);
  }, [selectedProductId, savedProductRecipes]);

  // Hitung total HPP live dari draft baris resep
  const liveRecipeHpp = useMemo(() => {
    return rows.reduce((sum, row) => {
      const ing = ingredientMap.get(row.ingredient_id);
      const qty = Number(row.qty_per_unit);
      if (!ing || !Number.isFinite(qty) || qty <= 0) return sum;
      return sum + qty * Number(ing.unit_cost || 0);
    }, 0);
  }, [rows, ingredientMap]);

  // Hitung HPP dari resep tersimpan
  const savedRecipeHpp = useMemo(() => {
    return savedProductRecipes.reduce((sum, rec) => {
      const ing = ingredientMap.get(rec.ingredient_id);
      if (!ing) return sum;
      return sum + Number(rec.qty_per_unit || 0) * Number(ing.unit_cost || 0);
    }, 0);
  }, [savedProductRecipes, ingredientMap]);

  const parsedProduceQty = useMemo(() => {
    const num = Math.floor(Number(produceQty));
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [produceQty]);

  // Preview pemakaian bahan baku sebelum produksi
  const productionPreview = useMemo(() => {
    return savedProductRecipes.map((rec) => {
      const ing = ingredientMap.get(rec.ingredient_id);
      const qtyPerUnit = Number(rec.qty_per_unit || 0);
      const totalRequired = parsedProduceQty * qtyPerUnit;
      const available = Number(ing?.current_stock ?? 0);
      const shortage = Math.max(0, totalRequired - available);
      const remaining = Math.max(0, available - totalRequired);
      return {
        recipeId: rec.id,
        ingredientId: rec.ingredient_id,
        ingredientName: ing?.name ?? 'Bahan tidak ditemukan',
        baseUnit: ing?.base_unit ?? 'unit',
        unitCost: Number(ing?.unit_cost ?? 0),
        qtyPerUnit,
        totalRequired,
        available,
        shortage,
        remaining,
        isSufficient: Boolean(ing) && available >= totalRequired,
      };
    });
  }, [savedProductRecipes, ingredientMap, parsedProduceQty]);

  const hasShortage = useMemo(
    () => productionPreview.some((item) => !item.isSufficient),
    [productionPreview]
  );

  // Kapasitas batch maksimal yang bisa diproduksi berdasarkan stok bahan baku saat ini
  const maxProducibleQty = useMemo(() => {
    if (savedProductRecipes.length === 0) return 0;
    let maxQty = Infinity;
    for (const rec of savedProductRecipes) {
      const ing = ingredientMap.get(rec.ingredient_id);
      const qtyPerUnit = Number(rec.qty_per_unit || 0);
      if (!ing || qtyPerUnit <= 0) return 0;
      const available = Number(ing.current_stock ?? 0);
      const possible = Math.floor(available / qtyPerUnit);
      if (possible < maxQty) maxQty = possible;
    }
    return Number.isFinite(maxQty) ? Math.max(0, maxQty) : 0;
  }, [savedProductRecipes, ingredientMap]);

  async function refreshAllRecipeData() {
    const res = await fetch(
      `/api/recipes?store_id=${encodeURIComponent(storeId)}`,
      { credentials: 'same-origin' }
    );
    const data = (await res.json().catch(() => ({}))) as {
      products?: RecipeProduct[];
      ingredients?: Ingredient[];
      recipes?: ProductRecipe[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Gagal menyegarkan data resep.');
    }
    onDataSynced({
      products: data.products ?? [],
      ingredients: data.ingredients ?? [],
      recipes: data.recipes ?? [],
    });
  }

  function handleAddRow() {
    if (ingredients.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Belum ada bahan baku aktif. Tambahkan bahan baku terlebih dahulu di tab Daftar Bahan Baku.',
      });
      return;
    }
    const usedIds = new Set(rows.map((r) => r.ingredient_id));
    const firstUnused = ingredients.find((ing) => !usedIds.has(ing.id));
    setRows((prev) => [
      ...prev,
      {
        localId: createLocalId(),
        ingredient_id: firstUnused?.id ?? '',
        qty_per_unit: '',
        notes: '',
      },
    ]);
    setHasUnsavedChanges(true);
  }

  function handleUpdateRow(
    localId: string,
    field: 'ingredient_id' | 'qty_per_unit' | 'notes',
    value: string
  ) {
    setRows((prev) =>
      prev.map((row) =>
        row.localId === localId ? { ...row, [field]: value } : row
      )
    );
    setHasUnsavedChanges(true);
  }

  function handleRemoveRow(localId: string) {
    setRows((prev) => prev.filter((row) => row.localId !== localId));
    setHasUnsavedChanges(true);
  }

  async function handleSaveRecipe() {
    if (!selectedProduct) return;
    setFeedback(null);

    // Validasi setiap baris
    const seen = new Set<string>();
    const payloadItems: {
      ingredient_id: string;
      qty_per_unit: number;
      notes: string | null;
    }[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.ingredient_id) {
        setFeedback({
          type: 'error',
          text: `Baris #${i + 1}: silakan pilih bahan baku terlebih dahulu.`,
        });
        return;
      }
      if (seen.has(r.ingredient_id)) {
        const ingName = ingredientMap.get(r.ingredient_id)?.name ?? 'bahan';
        setFeedback({
          type: 'error',
          text: `Bahan baku "${ingName}" duplikat pada resep ini. Gabungkan takarannya dalam satu baris.`,
        });
        return;
      }
      const qtyNum = Number(r.qty_per_unit);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        const ingName = ingredientMap.get(r.ingredient_id)?.name ?? `Baris #${i + 1}`;
        setFeedback({
          type: 'error',
          text: `Takaran untuk "${ingName}" harus lebih dari 0.`,
        });
        return;
      }
      seen.add(r.ingredient_id);
      payloadItems.push({
        ingredient_id: r.ingredient_id,
        qty_per_unit: qtyNum,
        notes: r.notes.trim() || null,
      });
    }

    setSavingRecipe(true);
    try {
      const res = await fetch('/api/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          product_id: selectedProduct.id,
          items: payloadItems,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: SaveProductRecipeResult;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal menyimpan resep menu.',
        });
        return;
      }

      await refreshAllRecipeData();
      setHasUnsavedChanges(false);
      const updatedHpp = Number(json.data?.calculated_hpp ?? 0);
      setFeedback({
        type: 'success',
        text:
          payloadItems.length > 0
            ? `Resep "${selectedProduct.name}" berhasil disimpan. HPP otomatis diperbarui menjadi ${formatRupiah(updatedHpp)} / ${selectedProduct.unit}.`
            : `Resep "${selectedProduct.name}" dikosongkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Terjadi gangguan jaringan.',
      });
    } finally {
      setSavingRecipe(false);
    }
  }

  async function handleSyncAllHpp() {
    setFeedback(null);
    setSyncingHpp(true);
    try {
      const res = await fetch('/api/recipes/sync-hpp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: storeId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        updated_count?: number;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal menyinkronkan HPP menu.',
        });
        return;
      }

      await refreshAllRecipeData();
      setFeedback({
        type: 'success',
        text: `Sinkronisasi selesai: ${formatNumber(json.updated_count ?? 0)} menu diperbarui sesuai harga bahan baku terbaru.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Terjadi gangguan jaringan.',
      });
    } finally {
      setSyncingHpp(false);
    }
  }

  async function handleQuickCreateMenu(e: React.FormEvent) {
    e.preventDefault();
    if (!newMenuName.trim()) {
      setFeedback({ type: 'error', text: 'Nama menu baru wajib diisi.' });
      return;
    }

    setFeedback(null);
    setCreatingMenu(true);
    try {
      const res = await fetch('/api/recipes/quick-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          name: newMenuName.trim(),
          unit: newMenuUnit.trim() || 'porsi',
          category: newMenuCategory.trim() || 'Umum',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        product?: RecipeProduct;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.product) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal membuat menu baru.',
        });
        return;
      }

      onProductCreated(json.product);
      setSelectedProductId(json.product.id);
      setNewMenuName('');
      setNewMenuUnit('porsi');
      setShowQuickCreate(false);
      setFeedback({
        type: 'success',
        text: `Menu "${json.product.name}" berhasil dibuat. Silakan susun komposisi resepnya di bawah ini.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Terjadi gangguan jaringan saat membuat menu baru.',
      });
    } finally {
      setCreatingMenu(false);
    }
  }

  async function handleProduceStock(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProduct) return;
    if (savedProductRecipes.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Simpan resep terlebih dahulu sebelum memproduksi stok menu jadi.',
      });
      return;
    }
    if (hasUnsavedChanges) {
      setFeedback({
        type: 'error',
        text: 'Ada perubahan resep yang belum disimpan. Klik "Simpan Resep & Update HPP" terlebih dahulu.',
      });
      return;
    }
    if (parsedProduceQty <= 0) {
      setFeedback({
        type: 'error',
        text: 'Jumlah produksi harus berupa bilangan bulat lebih dari 0.',
      });
      return;
    }
    if (hasShortage) {
      setFeedback({
        type: 'error',
        text: 'Stok bahan baku tidak mencukupi untuk jumlah produksi ini. Silakan kurangi jumlah produksi atau beli bahan baku terlebih dahulu.',
      });
      return;
    }

    setFeedback(null);
    setProducing(true);
    try {
      const res = await fetch('/api/recipes/produce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          product_id: selectedProduct.id,
          qty: parsedProduceQty,
          notes: produceNotes.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: ProduceFromRecipeResult;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal memproduksi stok menu.',
        });
        return;
      }

      await refreshAllRecipeData();
      const capturedNotes = produceNotes.trim() || null;
      setProduceQty('1');
      setProduceNotes('');
      const newStock = Number(json.data?.new_stock ?? 0);
      if (json.data) {
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const refNo = `PRD-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        setLastProductionSlip({
          referenceNo: refNo,
          producedAt: now.toISOString(),
          actorName,
          notes: capturedNotes,
          result: json.data,
        });
      }
      setFeedback({
        type: 'success',
        text: `Produksi ${formatNumber(parsedProduceQty)} ${selectedProduct.unit} "${selectedProduct.name}" berhasil! Stok menu jadi sekarang ${formatNumber(newStock)} ${selectedProduct.unit} dan stok bahan baku telah otomatis dikurangi.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Terjadi gangguan jaringan saat produksi.',
      });
    } finally {
      setProducing(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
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

      {/* Selector Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="flex-1 space-y-1.5">
            <label
              htmlFor="recipe-product-select"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Pilih Produk / Menu
            </label>
            <select
              id="recipe-product-select"
              value={selectedProductId}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                setFeedback(null);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
            >
              {products.length === 0 ? (
                <option value="">Belum ada menu/produk aktif</option>
              ) : (
                products.map((prod) => {
                  const count = recipeCountByProduct.get(prod.id) ?? 0;
                  return (
                    <option key={prod.id} value={prod.id}>
                      {prod.name} ({prod.category}) — Stok: {formatNumber(prod.stock)} {prod.unit}{' '}
                      {count > 0 ? `[${count} bahan]` : '[Belum ada resep]'}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowQuickCreate((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
              >
                <Plus className="h-4 w-4" />
                Buat Menu Baru
              </button>
              <button
                type="button"
                onClick={handleSyncAllHpp}
                disabled={syncingHpp}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors"
                title="Hitung ulang HPP semua menu yang memiliki resep berdasarkan harga bahan baku terbaru"
              >
                <RefreshCw className={`h-4 w-4 text-slate-600 ${syncingHpp ? 'animate-spin' : ''}`} />
                {syncingHpp ? 'Menyinkronkan...' : 'Sinkronkan HPP Semua'}
              </button>
            </div>
          )}
        </div>

        {/* Inline Quick Create Menu Form (tanpa harga jual / margin) */}
        {showQuickCreate && canManage && (
          <form
            onSubmit={handleQuickCreateMenu}
            className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">
                Tambah Menu Baru untuk Disusun Resepnya
              </p>
              <button
                type="button"
                onClick={() => setShowQuickCreate(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Menu <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newMenuName}
                  onChange={(e) => setNewMenuName(e.target.value)}
                  placeholder="Contoh: Es Kopi Susu Gula Aren"
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Satuan Menu
                </label>
                <input
                  type="text"
                  value={newMenuUnit}
                  onChange={(e) => setNewMenuUnit(e.target.value)}
                  placeholder="porsi / cup / pcs"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kategori
                </label>
                <input
                  type="text"
                  value={newMenuCategory}
                  onChange={(e) => setNewMenuCategory(e.target.value)}
                  placeholder="Minuman / Kue / Makanan"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <p className="text-xs text-slate-600">
                HPP menu akan otomatis terisi setelah resep disimpan.
              </p>
              <button
                type="submit"
                disabled={creatingMenu}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {creatingMenu ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Simpan Menu Baru
              </button>
            </div>
          </form>
        )}
      </div>

      {!selectedProduct ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
          <ChefHat className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            Belum Ada Menu / Produk
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Klik tombol <strong>Buat Menu Baru</strong> di atas untuk menambahkan menu pertama
            Anda lalu menyusun takaran resep dan HPP bahan bakunya.
          </p>
        </div>
      ) : (
        <>
          {/* 3 Summary Cards (KHUSUS HPP & STOK, TANPA HARGA JUAL / MARGIN) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  HPP Menu Saat Ini (Tersimpan)
                </span>
                <Calculator className="h-4 w-4 text-slate-500" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatRupiah(Number(selectedProduct.cost_price || 0))}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Murni biaya bahan baku / {selectedProduct.unit}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-emerald-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-emerald-700">
                  Total HPP Resep (Real-time)
                </span>
                <ChefHat className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                {formatRupiah(Math.round(liveRecipeHpp))}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {rows.length} bahan baku per 1 {selectedProduct.unit}
                {hasUnsavedChanges ? ' • Belum disimpan' : ''}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Stok Menu Jadi Tersedia
                </span>
                <Boxes className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatNumber(Number(selectedProduct.stock || 0))}{' '}
                <span className="text-base font-medium text-slate-500">
                  {selectedProduct.unit}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Siap dijual di kasir POS
              </p>
            </div>
          </div>

          {/* Section 1: Penyusunan Resep (BOM) */}
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800">
                    1
                  </span>
                  <h2 className="text-base font-bold text-slate-900">
                    Komposisi Resep: {selectedProduct.name}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Isi takaran bahan baku dalam satuan terkecil (gram, ml, pcs) untuk membuat{' '}
                  <strong>1 {selectedProduct.unit}</strong> menu.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Bahan Baku
                </button>
              )}
            </div>

            {rows.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Menu ini belum memiliki komposisi bahan baku.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {canManage
                    ? 'Klik "Tambah Bahan Baku" untuk mulai menyusun resep dan menghitung HPP otomatis.'
                    : 'Hubungi Owner atau Admin untuk menyusun resep menu ini.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3 min-w-[210px]">Bahan Baku</th>
                      <th className="px-4 py-3 w-44">Takaran / 1 {selectedProduct.unit}</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">HPP / Satuan</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Biaya Baris</th>
                      <th className="px-4 py-3 min-w-[150px]">Catatan (Opsional)</th>
                      {canManage && <th className="px-4 py-3 text-right w-14">Hapus</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {rows.map((row) => {
                      const ing = ingredientMap.get(row.ingredient_id);
                      const qtyNum = Number(row.qty_per_unit);
                      const rowCost =
                        ing && Number.isFinite(qtyNum) && qtyNum > 0
                          ? qtyNum * Number(ing.unit_cost || 0)
                          : 0;
                      const usedOtherIds = new Set(
                        rows
                          .filter((other) => other.localId !== row.localId)
                          .map((other) => other.ingredient_id)
                      );

                      return (
                        <tr key={row.localId} className="hover:bg-slate-50/50">
                          <td className="px-4 py-3">
                            <select
                              value={row.ingredient_id}
                              disabled={!canManage}
                              onChange={(e) =>
                                handleUpdateRow(row.localId, 'ingredient_id', e.target.value)
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
                            >
                              <option value="">-- Pilih Bahan Baku --</option>
                              {ingredients.map((item) => {
                                const alreadyUsed = usedOtherIds.has(item.id);
                                return (
                                  <option
                                    key={item.id}
                                    value={item.id}
                                    disabled={alreadyUsed}
                                  >
                                    {item.name} ({item.base_unit}) — Stok:{' '}
                                    {formatQty(Number(item.current_stock))} {item.base_unit}
                                    {alreadyUsed ? ' [Sudah dipilih]' : ''}
                                  </option>
                                );
                              })}
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                disabled={!canManage}
                                value={row.qty_per_unit}
                                onChange={(e) =>
                                  handleUpdateRow(row.localId, 'qty_per_unit', e.target.value)
                                }
                                placeholder="0"
                                className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
                              />
                              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                                {ing?.base_unit ?? '-'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {ing ? (
                              <>
                                {formatUnitCost(ing.unit_cost)} / {ing.base_unit}
                              </>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                            {formatUnitCost(rowCost)}
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              disabled={!canManage}
                              value={row.notes}
                              onChange={(e) =>
                                handleUpdateRow(row.localId, 'notes', e.target.value)
                              }
                              placeholder="Misal: diseduh / topping"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
                            />
                          </td>
                          {canManage && (
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.localId)}
                                className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                                title="Hapus baris bahan"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50/80">
                      <td colSpan={3} className="px-4 py-3 text-right text-sm font-bold text-slate-700">
                        Total HPP Bahan Baku per 1 {selectedProduct.unit}
                      </td>
                      <td className="px-4 py-3 text-right text-base font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatRupiah(Math.round(liveRecipeHpp))}
                      </td>
                      <td colSpan={canManage ? 2 : 1} className="px-4 py-3 text-xs text-slate-500">
                        Di luar gaji &amp; biaya operasional
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {canManage && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-5 py-3.5">
                <p className="text-xs text-slate-500">
                  Menyimpan resep akan otomatis memperbarui HPP produk di database tanpa mengubah
                  riwayat transaksi lama.
                </p>
                <button
                  type="button"
                  onClick={handleSaveRecipe}
                  disabled={savingRecipe}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingRecipe ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {savingRecipe ? 'Menyimpan...' : 'Simpan Resep & Update HPP'}
                </button>
              </div>
            )}
          </div>

          {/* Section 2: Masukkan ke Stok (Produksi Menu Jadi dari Resep) */}
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800">
                    2
                  </span>
                  <PackagePlus className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-base font-bold text-slate-900">
                    Masukkan ke Stok (Produksi Menu Jadi)
                  </h2>
                  {savedProductRecipes.length > 0 && (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                        maxProducibleQty > 0
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {maxProducibleQty > 0
                        ? `Siap produksi maks. ${formatNumber(maxProducibleQty)} ${selectedProduct.unit}`
                        : 'Stok bahan belum cukup'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Masukkan jumlah <strong>{selectedProduct.name}</strong> yang selesai diproduksi.
                  Stok bahan baku akan otomatis terpotong sesuai resep tersimpan dan stok menu jadi
                  bertambah secara atomik.
                </p>
              </div>
              {lastProductionSlip && (
                <button
                  type="button"
                  onClick={() => setShowSlipModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 shrink-0"
                >
                  <Printer className="h-4 w-4" />
                  Cetak Bukti Produksi Terakhir
                </button>
              )}
            </div>

            {savedProductRecipes.length === 0 ? (
              <div className="p-6 text-sm text-slate-600 bg-slate-50/40">
                Menu ini belum memiliki resep tersimpan. Simpan minimal 1 bahan baku pada bagian{' '}
                <strong>Komposisi Resep</strong> di atas untuk mulai memproduksi stok menu jadi.
              </div>
            ) : (
              <form onSubmit={handleProduceStock} className="p-5 space-y-4">
                {hasUnsavedChanges && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Anda memiliki perubahan resep yang belum disimpan. Simpan resep terlebih
                      dahulu sebelum menjalankan produksi.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="produce-qty"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Jumlah Produksi ({selectedProduct.unit}){' '}
                      <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="produce-qty"
                      type="number"
                      min="1"
                      step="1"
                      disabled={!canManage}
                      value={produceQty}
                      onChange={(e) => setProduceQty(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2 text-sm font-semibold text-slate-900 tabular-nums hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-50"
                    />
                    {canManage && maxProducibleQty > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {[5, 10, 20]
                          .filter((preset) => preset <= maxProducibleQty)
                          .map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setProduceQty(String(preset))}
                              className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors ${
                                parsedProduceQty === preset
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        <button
                          type="button"
                          onClick={() => setProduceQty(String(maxProducibleQty))}
                          className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors ${
                            parsedProduceQty === maxProducibleQty
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                              : 'border-emerald-200 bg-emerald-50/50 text-emerald-700 hover:bg-emerald-100/60'
                          }`}
                        >
                          Maks ({formatNumber(maxProducibleQty)})
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="produce-notes"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Catatan Produksi (Opsional)
                    </label>
                    <input
                      id="produce-notes"
                      type="text"
                      disabled={!canManage}
                      value={produceNotes}
                      onChange={(e) => setProduceNotes(e.target.value)}
                      placeholder="Contoh: Batch produksi pagi / persiapan akhir pekan"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                </div>

                {/* Live Preview Total Bahan Baku Terpakai */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="flex items-center justify-between bg-slate-50 px-4 py-2.5 border-b border-slate-200">
                    <span className="text-xs font-bold text-slate-700">
                      Pratinjau Pemakaian Bahan Baku untuk {formatNumber(parsedProduceQty)}{' '}
                      {selectedProduct.unit}
                    </span>
                    <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                      Est. Total Biaya Bahan:{' '}
                      {formatRupiah(Math.round(parsedProduceQty * savedRecipeHpp))}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500">
                          <th className="px-4 py-2 font-semibold">Bahan Baku</th>
                          <th className="px-4 py-2 font-semibold text-right">Per 1 Unit</th>
                          <th className="px-4 py-2 font-semibold text-right">Total Terpakai</th>
                          <th className="px-4 py-2 font-semibold text-right">Stok Tersedia</th>
                          <th className="px-4 py-2 font-semibold text-right">Sisa Setelahnya</th>
                          <th className="px-4 py-2 font-semibold text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {productionPreview.map((item) => (
                          <tr key={item.recipeId}>
                            <td className="px-4 py-2.5 font-semibold text-slate-900">
                              {item.ingredientName}
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums whitespace-nowrap">
                              {formatQty(item.qtyPerUnit)} {item.baseUnit}
                            </td>
                            <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatQty(item.totalRequired)} {item.baseUnit}
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums whitespace-nowrap">
                              {formatQty(item.available)} {item.baseUnit}
                            </td>
                            <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums whitespace-nowrap">
                              {item.isSufficient
                                ? `${formatQty(item.remaining)} ${item.baseUnit}`
                                : '-'}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              {item.isSufficient ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-700">
                                  Cukup
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 font-semibold text-red-700">
                                  Kurang {formatQty(item.shortage)} {item.baseUnit}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {canManage && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-slate-500">
                      {hasShortage
                        ? 'Sebagian bahan baku kurang. Beli bahan baku di menu Pembelian atau kurangi jumlah produksi.'
                        : `Stok "${selectedProduct.name}" akan bertambah dari ${formatNumber(
                            selectedProduct.stock
                          )} menjadi ${formatNumber(
                            selectedProduct.stock + parsedProduceQty
                          )} ${selectedProduct.unit}.`}
                    </p>
                    <button
                      type="submit"
                      disabled={
                        producing ||
                        hasUnsavedChanges ||
                        hasShortage ||
                        parsedProduceQty <= 0
                      }
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50"
                    >
                      {producing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <PackagePlus className="h-4 w-4" />
                      )}
                      {producing
                        ? 'Memproses Produksi...'
                        : `Produksi ${formatNumber(parsedProduceQty)} ${selectedProduct.unit} ke Stok`}
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </>
      )}

      {showSlipModal && lastProductionSlip && (
        <ProductionSlipModal
          store={store}
          slip={lastProductionSlip}
          onClose={() => setShowSlipModal(false)}
        />
      )}
    </div>
  );
}
