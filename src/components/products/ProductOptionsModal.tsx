'use client';

import { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Save,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';
import type { Product, ProductOption, ProductOptionType } from '@/types/database';

interface DraftOption {
  localId: string;
  group_name: string;
  name: string;
  option_type: ProductOptionType;
  price_delta: string;
}

interface ProductOptionsModalProps {
  storeId: string;
  product: Product;
  onClose: () => void;
  onSaved: (count: number) => void;
}

function makeLocalId() {
  return `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function ProductOptionsModal({
  storeId,
  product,
  onClose,
  onSaved,
}: ProductOptionsModalProps) {
  const [rows, setRows] = useState<DraftOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch(
          `/api/products/${product.id}/options?store_id=${encodeURIComponent(storeId)}`,
          { credentials: 'same-origin' }
        );
        const json = (await res.json().catch(() => ({}))) as {
          options?: ProductOption[];
          error?: string;
          code?: string;
        };
        if (!active) return;
        if (res.status === 403 && json.code === 'SUBSCRIPTION_EXPIRED') {
          window.location.reload();
          return;
        }
        if (!res.ok) {
          setError(json.error || 'Gagal memuat varian produk.');
          return;
        }
        setRows(
          (json.options ?? []).map((o) => ({
            localId: o.id,
            group_name: o.group_name,
            name: o.name,
            option_type: o.option_type,
            price_delta: String(Number(o.price_delta || 0)),
          }))
        );
      } catch {
        if (active) setError('Gagal menghubungi server.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [product.id, storeId]);

  function handleAddRow(type: ProductOptionType) {
    setRows((prev) => [
      ...prev,
      {
        localId: makeLocalId(),
        group_name: type === 'variant' ? 'Ukuran' : 'Topping / Extra',
        name: '',
        option_type: type,
        price_delta: '0',
      },
    ]);
  }

  function handleUpdate(localId: string, field: keyof DraftOption, value: string) {
    setRows((prev) =>
      prev.map((r) => (r.localId === localId ? { ...r, [field]: value } : r))
    );
  }

  function handleRemove(localId: string) {
    setRows((prev) => prev.filter((r) => r.localId !== localId));
  }

  async function handleSave() {
    setError(null);
    const cleaned = rows
      .map((r) => ({
        group_name: r.group_name.trim() || (r.option_type === 'variant' ? 'Varian' : 'Topping'),
        name: r.name.trim(),
        option_type: r.option_type,
        price_delta: Math.round(Number(r.price_delta) || 0),
      }))
      .filter((r) => r.name.length > 0);

    setSaving(true);
    try {
      const res = await fetch(`/api/products/${product.id}/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          options: cleaned,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        options?: ProductOption[];
        error?: string;
        code?: string;
      };

      if (res.status === 403 && json.code === 'SUBSCRIPTION_EXPIRED') {
        setError(json.error || 'Masa trial / langganan telah berakhir. Mengalihkan...');
        window.location.reload();
        return;
      }

      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal menyimpan varian/modifier.');
        return;
      }

      onSaved((json.options ?? []).length);
    } catch {
      setError('Terjadi gangguan jaringan saat menyimpan.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Varian &amp; Modifier — {product.name}
              </h2>
              <p className="text-xs text-slate-500">
                Opsional. Kosongkan jika produk dijual standar tanpa pilihan tambahan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleAddRow('variant')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Varian (Pilih 1 per Grup)
            </button>
            <button
              type="button"
              onClick={() => handleAddRow('modifier')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Modifier / Topping (Multi-Pilih)
            </button>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              Memuat opsi...
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
              Produk ini belum memiliki varian atau modifier. Klik tombol di atas jika ingin
              menambahkan pilihan seperti <strong>Ukuran (Regular/Large)</strong>,{' '}
              <strong>Suhu (Hot/Ice)</strong>, atau <strong>Topping (+Rp5.000)</strong>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div
                  key={row.localId}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3 items-end"
                >
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tipe
                    </label>
                    <select
                      value={row.option_type}
                      onChange={(e) => handleUpdate(row.localId, 'option_type', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      <option value="variant">Varian (Pilih 1)</option>
                      <option value="modifier">Modifier (Multi)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Grup
                    </label>
                    <input
                      type="text"
                      value={row.group_name}
                      onChange={(e) => handleUpdate(row.localId, 'group_name', e.target.value)}
                      placeholder="Ukuran / Suhu / Topping"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Nama Pilihan
                    </label>
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => handleUpdate(row.localId, 'name', e.target.value)}
                      placeholder="Large / Ice / Extra Shot"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      +/- Harga (Rp)
                    </label>
                    <input
                      type="number"
                      step="500"
                      value={row.price_delta}
                      onChange={(e) => handleUpdate(row.localId, 'price_delta', e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleRemove(row.localId)}
                      className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                      title="Hapus opsi"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Menyimpan...' : 'Simpan Varian & Modifier'}
          </button>
        </div>
      </div>
    </div>
  );
}
