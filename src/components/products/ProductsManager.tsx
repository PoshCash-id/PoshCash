'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Tag,
  Pencil,
  Trash2,
  ArrowUpDown,
  AlertTriangle,
  Package,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ClipboardList,
  Layers,
  Truck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { formatNumber, formatPercent, formatRupiah } from '@/lib/format';
import { getBusinessProfile, type BusinessType } from '@/lib/business-profile';
import type { Category, Product, StoreRole } from '@/types/database';
import { CategoryModal } from './CategoryModal';
import { ProductFormModal } from './ProductFormModal';
import { StockAdjustModal } from './StockAdjustModal';
import { ProductOptionsModal } from './ProductOptionsModal';

interface ProductsManagerProps {
  storeId: string;
  userId: string;
  role: StoreRole;
  businessType?: BusinessType;
  initialCategories: Category[];
  initialProducts: Product[];
}

export function ProductsManager({
  storeId,
  userId,
  role,
  businessType,
  initialCategories,
  initialProducts,
}: ProductsManagerProps) {
  const canManage = role === 'owner' || role === 'admin';
  const businessProfile = getBusinessProfile(businessType);
  const itemLabel = businessProfile.terms.itemSingular;
  const itemLabelLower = itemLabel.toLowerCase();

  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [products, setProducts] = useState<Product[]>(initialProducts);

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [optionsProduct, setOptionsProduct] = useState<Product | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock <= (p.min_stock ?? 5)).length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q);
      const matchCategory =
        selectedCategoryId === 'all' ||
        (selectedCategoryId === 'uncategorized'
          ? !p.category_id
          : p.category_id === selectedCategoryId);
      const matchLowStock = !onlyLowStock || p.stock <= (p.min_stock ?? 5);
      return matchSearch && matchCategory && matchLowStock;
    });
  }, [products, search, selectedCategoryId, onlyLowStock]);

  function notify(type: 'success' | 'error', text: string) {
    setFeedback({ type, text });
  }

  function getCategoryLabel(product: Product): string {
    if (product.category_id && categoryMap.has(product.category_id)) {
      return categoryMap.get(product.category_id)!;
    }
    return product.category || 'Umum';
  }

  function renderStockBadge(product: Product) {
    const minStock = product.min_stock ?? 5;
    if (product.stock === 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
          <AlertTriangle className="h-3 w-3" />
          Habis (0 {product.unit})
        </span>
      );
    }
    if (product.stock <= minStock) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
          <AlertTriangle className="h-3 w-3" />
          Menipis ({formatNumber(product.stock)} {product.unit})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
        {formatNumber(product.stock)} {product.unit}
      </span>
    );
  }

  async function handleSoftDelete(product: Product) {
    const confirmed = window.confirm(
      `Hapus ${itemLabelLower} "${product.name}" dari daftar jual? Riwayat transaksi lama tetap aman.`
    );
    if (!confirmed) return;

    setDeletingId(product.id);
    try {
      const res = await fetch(
        `/api/products/${product.id}?store_id=${encodeURIComponent(storeId)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        code?: string;
      };

      if (res.status === 403 && payload.code === 'SUBSCRIPTION_EXPIRED') {
        notify('error', payload.error || 'Masa trial / langganan telah berakhir. Mengalihkan...');
        window.location.reload();
        return;
      }

      if (!res.ok || !payload.ok) {
        notify('error', `Gagal menghapus ${itemLabelLower}: ${payload.error || 'Terjadi kesalahan.'}`);
        return;
      }

      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      notify('success', `${itemLabel} "${product.name}" berhasil dinonaktifkan.`);
    } catch {
      notify('error', `Terjadi kesalahan saat menghapus ${itemLabelLower}.`);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5 animate-posh-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {businessProfile.terms.catalogTitle}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{businessProfile.terms.catalogDesc}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/products/stock-card"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <ClipboardList className="h-4 w-4 text-emerald-600" />
            Kartu Stok &amp; Opname
          </Link>
          {businessProfile.showRecipesAndMaterials && (
            <Link
              href="/ingredients"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Layers className="h-4 w-4 text-emerald-600" />
              {businessProfile.id === 'manufacturing' ? 'Material & BOM' : 'Bahan Baku'}
            </Link>
          )}
          <Link
            href="/purchases"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Truck className="h-4 w-4 text-emerald-600" />
            Pembelian Supplier
          </Link>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setShowCategoryModal(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Tag className="h-4 w-4 text-emerald-600" />
                Kelola Kategori ({categories.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setShowProductModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
              >
                <Plus className="h-4 w-4" />
                {businessProfile.terms.addItemLabel}
              </button>
            </>
          )}
        </div>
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
            className="text-xs font-semibold underline opacity-80 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {!canManage && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800">
          Anda masuk sebagai <strong>Kasir</strong> (hanya lihat). Hubungi Owner/Admin untuk
          menambah {itemLabelLower} atau restock.
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={businessProfile.terms.searchPlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Hapus pencarian produk"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="sm:w-52 rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2 text-sm text-slate-800 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
          >
            <option value="all">Semua Kategori</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
            <option value="uncategorized">Tanpa Kategori</option>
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

      {/* Empty State */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-slate-900">
            {products.length === 0 ? `Belum Ada ${itemLabel}` : `${itemLabel} Tidak Ditemukan`}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {products.length === 0
              ? `Klik tombol "${businessProfile.terms.addItemLabel}" di atas untuk mulai mengisi katalog toko Anda.`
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
                  <th className="px-4 py-3">{itemLabel} &amp; SKU</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3 text-right">Modal (HPP)</th>
                  <th className="px-4 py-3 text-right">Harga Jual</th>
                  <th className="px-4 py-3 text-right">Est. Margin</th>
                  <th className="px-4 py-3">Stok</th>
                  {canManage && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredProducts.map((product) => {
                  const marginRp = Number(product.selling_price) - Number(product.cost_price);
                  const marginPct =
                    Number(product.selling_price) > 0
                      ? marginRp / Number(product.selling_price)
                      : 0;

                  return (
                    <tr key={product.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{product.name}</p>
                        <p className="text-xs text-slate-500">
                          {product.sku ? `SKU: ${product.sku}` : 'Tanpa SKU'} &middot; Satuan:{' '}
                          {product.unit}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                          {getCategoryLabel(product)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                        {formatRupiah(product.cost_price)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(product.selling_price)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        <p
                          className={`font-semibold ${
                            marginRp < 0 ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {formatRupiah(marginRp)}
                        </p>
                        <p className="text-xs text-slate-500">{formatPercent(marginPct)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div>{renderStockBadge(product)}</div>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Min: {formatNumber(product.min_stock ?? 5)} {product.unit}
                        </p>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <Link
                              href={`/products/stock-card?product=${product.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                              title="Lihat Kartu Stok"
                            >
                              <ClipboardList className="h-3.5 w-3.5 text-emerald-600" />
                              Kartu
                            </Link>
                            <button
                              type="button"
                              onClick={() => setOptionsProduct(product)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                              title="Atur Varian & Modifier"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              Varian
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdjustingProduct(product)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                              title="Tambah Stok / Koreksi"
                            >
                              <ArrowUpDown className="h-3.5 w-3.5" />
                              + Stok
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(product);
                                setShowProductModal(true);
                              }}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                              title={`Edit ${itemLabel}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSoftDelete(product)}
                              disabled={deletingId === product.id}
                              className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                              title={`Hapus ${itemLabel}`}
                            >
                              {deletingId === product.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {filteredProducts.map((product) => {
              const marginRp = Number(product.selling_price) - Number(product.cost_price);
              const marginPct =
                Number(product.selling_price) > 0
                  ? marginRp / Number(product.selling_price)
                  : 0;

              return (
                <div
                  key={product.id}
                  className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{product.name}</p>
                      <p className="text-xs text-slate-500">
                        {getCategoryLabel(product)}
                        {product.sku ? ` • ${product.sku}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0">{renderStockBadge(product)}</div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs tabular-nums">
                    <div>
                      <p className="text-slate-500">Modal (HPP)</p>
                      <p className="font-semibold text-slate-700">
                        {formatRupiah(product.cost_price)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Harga Jual</p>
                      <p className="font-bold text-slate-900">
                        {formatRupiah(product.selling_price)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Margin</p>
                      <p
                        className={`font-semibold ${
                          marginRp < 0 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatPercent(marginPct)}
                      </p>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAdjustingProduct(product)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <ArrowUpDown className="h-3.5 w-3.5" />
                        + Stok / Koreksi
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProduct(product);
                          setShowProductModal(true);
                        }}
                        className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSoftDelete(product)}
                        disabled={deletingId === product.id}
                        className="inline-flex items-center justify-center rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        {deletingId === product.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Modals */}
      {showCategoryModal && (
        <CategoryModal
          storeId={storeId}
          categories={categories}
          onClose={() => setShowCategoryModal(false)}
          onChanged={(nextCategories, msg) => {
            setCategories(nextCategories);
            notify('success', msg);
          }}
        />
      )}

      {showProductModal && (
        <ProductFormModal
          storeId={storeId}
          userId={userId}
          categories={categories}
          editingProduct={editingProduct}
          itemLabel={itemLabel}
          onClose={() => {
            setShowProductModal(false);
            setEditingProduct(null);
          }}
          onSaved={(saved, isEdit) => {
            if (isEdit) {
              setProducts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
              notify('success', `${itemLabel} "${saved.name}" berhasil diperbarui.`);
            } else {
              setProducts((prev) => [saved, ...prev]);
              notify('success', `${itemLabel} "${saved.name}" berhasil ditambahkan.`);
            }
            setShowProductModal(false);
            setEditingProduct(null);
          }}
        />
      )}

      {adjustingProduct && (
        <StockAdjustModal
          storeId={storeId}
          product={adjustingProduct}
          onClose={() => setAdjustingProduct(null)}
          onAdjusted={(updated, msg) => {
            setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setAdjustingProduct(null);
            notify('success', msg);
          }}
        />
      )}

      {optionsProduct && (
        <ProductOptionsModal
          storeId={storeId}
          product={optionsProduct}
          onClose={() => setOptionsProduct(null)}
          onSaved={(count) => {
            notify(
              'success',
              count > 0
                ? `Varian & modifier untuk "${optionsProduct.name}" (${count} opsi) berhasil disimpan.`
                : `Varian & modifier untuk "${optionsProduct.name}" dikosongkan (produk standar).`
            );
            setOptionsProduct(null);
          }}
        />
      )}
    </div>
  );
}
