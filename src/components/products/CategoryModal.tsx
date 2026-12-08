'use client';

import { useState, type FormEvent } from 'react';
import { X, Plus, Trash2, Loader2, Tag, AlertCircle } from 'lucide-react';
import type { Category } from '@/types/database';

interface CategoryModalProps {
  storeId: string;
  categories: Category[];
  onClose: () => void;
  onChanged: (nextCategories: Category[], message: string) => void;
}

export function CategoryModal({ storeId, categories, onClose, onChanged }: CategoryModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError('Nama kategori wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: storeId, name: trimmed }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        category?: Category;
        error?: string;
        code?: string;
      };

      if (res.status === 403 && payload.code === 'SUBSCRIPTION_EXPIRED') {
        setError(payload.error || 'Masa trial / langganan telah berakhir. Mengalihkan...');
        window.location.reload();
        return;
      }

      if (!res.ok || !payload.ok || !payload.category) {
        setError(payload.error || 'Gagal menambahkan kategori.');
        return;
      }

      const next = [...categories, payload.category].sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      setName('');
      onChanged(next, `Kategori "${payload.category.name}" berhasil ditambahkan.`);
    } catch {
      setError('Gagal menambahkan kategori. Periksa koneksi Anda.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(category: Category) {
    setError(null);
    const confirmed = window.confirm(
      `Hapus kategori "${category.name}"? Item yang memakai kategori ini tidak akan terhapus.`
    );
    if (!confirmed) return;

    setDeletingId(category.id);
    try {
      const res = await fetch(
        `/api/categories/${category.id}?store_id=${encodeURIComponent(storeId)}`,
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
        setError(payload.error || 'Masa trial / langganan telah berakhir. Mengalihkan...');
        window.location.reload();
        return;
      }

      if (!res.ok || !payload.ok) {
        setError(payload.error || 'Gagal menghapus kategori.');
        return;
      }

      const next = categories.filter((c) => c.id !== category.id);
      onChanged(next, `Kategori "${category.name}" berhasil dihapus.`);
    } catch {
      setError('Gagal menghapus kategori.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Tag className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Kelola Kategori Produk</h2>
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

        <div className="p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleAdd} className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kopi, Non-Kopi, Makanan, Sembako"
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Tambah
            </button>
          </form>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
            {categories.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500">
                Belum ada kategori. Tambahkan kategori pertama di atas.
              </div>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between px-3.5 py-2.5 hover:bg-slate-50"
                >
                  <span className="text-sm font-medium text-slate-800">{cat.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDelete(cat)}
                    disabled={deletingId === cat.id}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {deletingId === cat.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Hapus
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
