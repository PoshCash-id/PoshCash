'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Layers,
  Pencil,
  Trash2,
  History,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Truck,
  Wallet,
  ChefHat,
  ClipboardList,
  X,
} from 'lucide-react';
import { formatNumber, formatRupiah } from '@/lib/format';
import { getBusinessProfile } from '@/lib/business-profile';
import type { Ingredient, ProductRecipe, Store, StoreRole } from '@/types/database';
import { INGREDIENT_CATEGORIES, IngredientFormModal } from './IngredientFormModal';
import { IngredientLogsModal } from './IngredientLogsModal';
import { RecipeBomPanel, type RecipeProduct } from './RecipeBomPanel';

interface IngredientsManagerProps {
  store: Store;
  actorName: string;
  role: StoreRole;
  initialIngredients: Ingredient[];
  initialProducts: RecipeProduct[];
  initialRecipes: ProductRecipe[];
  initialError?: string | null;
}

type ActiveTab = 'ingredients' | 'recipes';

function formatUnitCost(value: number): string {
  const num = Number(value || 0);
  if (num === 0) return 'Rp 0';
  if (Number.isInteger(num)) {
    return `Rp ${formatNumber(num)}`;
  }
  return `Rp ${num.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function IngredientsManager({
  store,
  actorName,
  role,
  initialIngredients,
  initialProducts,
  initialRecipes,
  initialError,
}: IngredientsManagerProps) {
  const storeId = store.id;
  const businessProfile = getBusinessProfile(store.business_type);
  const canManage = role === 'owner' || role === 'admin' || role === 'produksi';
  const canBuyFromSupplier = role === 'owner' || role === 'admin';
  const isProduksi = role === 'produksi';

  const [activeTab, setActiveTab] = useState<ActiveTab>('ingredients');
  const [ingredients, setIngredients] = useState<Ingredient[]>(initialIngredients);
  const [products, setProducts] = useState<RecipeProduct[]>(initialProducts);
  const [recipes, setRecipes] = useState<ProductRecipe[]>(initialRecipes);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [logsIngredient, setLogsIngredient] = useState<Ingredient | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  // Jumlah menu unik yang memakai setiap bahan baku
  const menuUsageCountMap = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    for (const rec of recipes) {
      let prodSet = sets.get(rec.ingredient_id);
      if (!prodSet) {
        prodSet = new Set<string>();
        sets.set(rec.ingredient_id, prodSet);
      }
      prodSet.add(rec.product_id);
    }
    const counts = new Map<string, number>();
    sets.forEach((prodSet, ingredientId) => {
      counts.set(ingredientId, prodSet.size);
    });
    return counts;
  }, [recipes]);

  const menusWithRecipeCount = useMemo(() => {
    const set = new Set<string>();
    for (const rec of recipes) {
      set.add(rec.product_id);
    }
    return set.size;
  }, [recipes]);

  const lowStockCount = useMemo(
    () => ingredients.filter((i) => Number(i.current_stock) <= Number(i.min_stock)).length,
    [ingredients]
  );

  const totalInventoryValue = useMemo(
    () =>
      ingredients.reduce(
        (acc, i) => acc + Number(i.current_stock || 0) * Number(i.unit_cost || 0),
        0
      ),
    [ingredients]
  );

  const categoryOptions = useMemo(
    () =>
      Array.from(
        new Set([...INGREDIENT_CATEGORIES, ...ingredients.map((i) => i.category || 'Lainnya')])
      ),
    [ingredients]
  );

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((item) => {
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      const matchCat = categoryFilter === 'all' || item.category === categoryFilter;
      const matchLow =
        !onlyLowStock || Number(item.current_stock) <= Number(item.min_stock);
      return matchSearch && matchCat && matchLow;
    });
  }, [ingredients, search, categoryFilter, onlyLowStock]);

  function renderStockBadge(item: Ingredient) {
    const stock = Number(item.current_stock || 0);
    const min = Number(item.min_stock || 0);
    if (stock <= 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
          <AlertTriangle className="h-3 w-3" />
          Habis (0 {item.base_unit})
        </span>
      );
    }
    if (stock <= min) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
          <AlertTriangle className="h-3 w-3" />
          Menipis ({formatNumber(stock)} {item.base_unit})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
        {formatNumber(stock)} {item.base_unit}
      </span>
    );
  }

  function renderUsageBadge(ingredientId: string) {
    const count = menuUsageCountMap.get(ingredientId) ?? 0;
    if (count > 0) {
      return (
        <button
          type="button"
          onClick={() => setActiveTab('recipes')}
          className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
          title="Lihat atau atur resep menu yang menggunakan bahan baku ini"
        >
          <ChefHat className="h-3 w-3" />
          Dipakai di {count} menu
        </button>
      );
    }
    return (
      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
        Belum dipakai di resep
      </span>
    );
  }

  async function handleSoftDelete(item: Ingredient) {
    const confirmed = window.confirm(
      `Nonaktifkan bahan baku "${item.name}"? Riwayat pembelian dan mutasi lama tetap aman.`
    );
    if (!confirmed) return;

    setDeletingId(item.id);
    try {
      const res = await fetch(
        `/api/ingredients/${item.id}?store_id=${encodeURIComponent(storeId)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };

      if (!res.ok || !data.ok) {
        setFeedback({ type: 'error', text: data.error || 'Gagal menghapus bahan baku.' });
        return;
      }

      setIngredients((prev) => prev.filter((i) => i.id !== item.id));
      setFeedback({ type: 'success', text: `Bahan baku "${item.name}" berhasil dinonaktifkan.` });
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat menghapus.' });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5 animate-posh-in">
      {/* Info Kontekstual bila Bidang Usaha adalah Ritel / Umum */}
      {!businessProfile.showRecipesAndMaterials && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          <span>
            Profil usaha saat ini adalah <strong>{businessProfile.label}</strong> (menu Resep &amp;
            Bahan disembunyikan dari navigasi utama).{' '}
            {isProduksi
              ? 'Silakan gunakan modul Pengadaan & Distribusi atau Kartu Stok Jadi untuk operasional stok harian.'
              : 'Anda tetap dapat melihat data lama atau mengubah profil usaha di Pengaturan Toko.'}
          </span>
          {isProduksi ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/purchases/procurement"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                Pengadaan &amp; Distribusi &rarr;
              </Link>
              <Link
                href="/products/stock-card"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
              >
                Kartu Stok Jadi &rarr;
              </Link>
            </div>
          ) : (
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {businessProfile.terms.materialsTitle}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isProduksi
              ? businessProfile.terms.materialsDescProduksi
              : businessProfile.terms.materialsDescOwner}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isProduksi && (
            <Link
              href="/products/stock-card"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <ClipboardList className="h-4 w-4 text-emerald-600" />
              Kartu Stok Jadi
            </Link>
          )}
          {canBuyFromSupplier && (
            <Link
              href="/purchases"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Truck className="h-4 w-4 text-emerald-600" />
              {businessProfile.terms.buyMaterialLabel}
            </Link>
          )}
          {canManage && activeTab === 'ingredients' && (
            <button
              type="button"
              onClick={() => {
                setEditingIngredient(null);
                setShowFormModal(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.99] transition-colors"
            >
              <Plus className="h-4 w-4" />
              {businessProfile.terms.addMaterialLabel}
            </button>
          )}
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="inline-flex flex-wrap rounded-2xl border border-slate-200 bg-white p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTab('ingredients')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === 'ingredients'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Layers className="h-4 w-4" />
          {businessProfile.terms.materialsTabLabel}
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              activeTab === 'ingredients'
                ? 'bg-emerald-500 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {formatNumber(ingredients.length)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recipes')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === 'recipes'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <ChefHat className="h-4 w-4" />
          {businessProfile.terms.bomTabLabel}
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              activeTab === 'recipes'
                ? 'bg-emerald-500 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {formatNumber(menusWithRecipeCount)} {businessProfile.terms.bomCountUnit}
          </span>
        </button>
      </div>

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

      {activeTab === 'recipes' ? (
        <RecipeBomPanel
          store={store}
          actorName={actorName}
          canManage={canManage}
          products={products}
          ingredients={ingredients}
          recipes={recipes}
          onDataSynced={({ products: nextProducts, ingredients: nextIngredients, recipes: nextRecipes }) => {
            setProducts(nextProducts);
            setIngredients(nextIngredients);
            setRecipes(nextRecipes);
          }}
          onProductCreated={(created) => {
            setProducts((prev) =>
              [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
            );
          }}
        />
      ) : (
        <>
          {/* 3 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Total Bahan Baku Aktif</span>
                <Layers className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatNumber(ingredients.length)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Item bahan mentah &amp; kemasan</p>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Stok Menipis / Habis</span>
                <AlertTriangle
                  className={`h-4 w-4 ${lowStockCount > 0 ? 'text-amber-500' : 'text-slate-400'}`}
                />
              </div>
              <p
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  lowStockCount > 0 ? 'text-amber-600' : 'text-slate-900'
                }`}
              >
                {formatNumber(lowStockCount)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Stok &le; batas minimal stok</p>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Nilai Persediaan Bahan</span>
                <Wallet className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatRupiah(totalInventoryValue)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Estimasi nilai stok bahan aktif</p>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="rounded-2xl bg-white border border-slate-200/90 p-4 shadow-2xs">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama bahan baku..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Hapus pencarian bahan baku"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="sm:w-52 rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2 text-sm text-slate-800 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              >
                <option value="all">Semua Kategori</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setOnlyLowStock((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${
                  onlyLowStock
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Stok Menipis ({lowStockCount})
              </button>
            </div>
          </div>

          {/* Empty State / Table */}
          {filteredIngredients.length === 0 ? (
            <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
              <Layers className="mx-auto h-10 w-10 text-slate-400" />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                {ingredients.length === 0 ? 'Belum Ada Bahan Baku' : 'Bahan Baku Tidak Ditemukan'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {ingredients.length === 0
                  ? 'Tambahkan bahan baku pertama Anda (misal: Biji Kopi 1 kg = 1.000 gram, Susu 1 liter = 1.000 ml).'
                  : 'Coba ubah kata kunci pencarian atau filter kategori.'}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-2xl bg-white border border-slate-200 shadow-xs">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3">Nama Bahan &amp; Penggunaan Resep</th>
                      <th className="px-4 py-3">Konversi Satuan</th>
                      <th className="px-4 py-3">Stok Saat Ini</th>
                      <th className="px-4 py-3 text-right">Est. HPP / Satuan</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredIngredients.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{item.name}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {item.category}
                            </span>
                            {renderUsageBadge(item.id)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          1 {item.purchase_unit} ={' '}
                          <strong className="text-slate-900">
                            {formatNumber(Number(item.conversion_factor))} {item.base_unit}
                          </strong>
                        </td>
                        <td className="px-4 py-3">
                          <div>{renderStockBadge(item)}</div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            Min: {formatNumber(Number(item.min_stock))} {item.base_unit}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatUnitCost(item.unit_cost)}
                          <span className="text-xs font-normal text-slate-500">
                            {' '}
                            / {item.base_unit}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setLogsIngredient(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <History className="h-3.5 w-3.5 text-emerald-600" />
                              Mutasi
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingIngredient(item);
                                    setShowFormModal(true);
                                  }}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                                  title="Edit Bahan Baku"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSoftDelete(item)}
                                  disabled={deletingId === item.id}
                                  className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                                  title="Nonaktifkan Bahan Baku"
                                >
                                  {deletingId === item.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3">
                {filteredIngredients.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          {item.category} &middot; 1 {item.purchase_unit} ={' '}
                          {formatNumber(Number(item.conversion_factor))} {item.base_unit}
                        </p>
                        <div className="mt-1.5">{renderUsageBadge(item.id)}</div>
                      </div>
                      {renderStockBadge(item)}
                    </div>

                    <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span className="text-slate-500">Est. HPP / {item.base_unit}</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatUnitCost(item.unit_cost)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLogsIngredient(item)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <History className="h-3.5 w-3.5 text-emerald-600" />
                        Riwayat Mutasi
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingIngredient(item);
                              setShowFormModal(true);
                            }}
                            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSoftDelete(item)}
                            disabled={deletingId === item.id}
                            className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* Modals */}
      {showFormModal && (
        <IngredientFormModal
          storeId={storeId}
          editingIngredient={editingIngredient}
          onClose={() => {
            setShowFormModal(false);
            setEditingIngredient(null);
          }}
          onSaved={(saved, isEdit) => {
            if (isEdit) {
              setIngredients((prev) => prev.map((i) => (i.id === saved.id ? saved : i)));
              setFeedback({
                type: 'success',
                text: `Bahan baku "${saved.name}" berhasil diperbarui.`,
              });
            } else {
              setIngredients((prev) =>
                [...prev, saved].sort((a, b) => a.name.localeCompare(b.name))
              );
              setFeedback({
                type: 'success',
                text: `Bahan baku "${saved.name}" berhasil ditambahkan.`,
              });
            }
            setShowFormModal(false);
            setEditingIngredient(null);
          }}
        />
      )}

      {logsIngredient && (
        <IngredientLogsModal
          store={store}
          storeId={storeId}
          ingredient={logsIngredient}
          onClose={() => setLogsIngredient(null)}
        />
      )}
    </div>
  );
}
