'use client';

import { useMemo, useState } from 'react';
import { X, Plus } from 'lucide-react';
import { formatRupiah } from '@/lib/format';
import type { Product, ProductOption } from '@/types/database';

interface VariantPickerModalProps {
  product: Product;
  options: ProductOption[];
  onClose: () => void;
  onConfirm: (selectedOptions: ProductOption[]) => void;
}

export function VariantPickerModal({
  product,
  options,
  onClose,
  onConfirm,
}: VariantPickerModalProps) {
  // Kelompokkan berdasarkan group_name + option_type
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { groupName: string; type: 'variant' | 'modifier'; items: ProductOption[] }
    >();
    for (const opt of options) {
      const key = `${opt.option_type}::${opt.group_name}`;
      let grp = map.get(key);
      if (!grp) {
        grp = { groupName: opt.group_name, type: opt.option_type, items: [] };
        map.set(key, grp);
      }
      grp.items.push(opt);
    }
    return Array.from(map.values());
  }, [options]);

  // Default pilih opsi pertama untuk setiap grup bertipe 'variant'
  const [selectedVariantByGroup, setSelectedVariantByGroup] = useState<Record<string, string>>(
    () => {
      const init: Record<string, string> = {};
      for (const grp of groups) {
        if (grp.type === 'variant' && grp.items.length > 0) {
          init[grp.groupName] = grp.items[0].id;
        }
      }
      return init;
    }
  );
  const [selectedModifierIds, setSelectedModifierIds] = useState<string[]>([]);

  const selectedOptions = useMemo(() => {
    const pickedIds = new Set<string>([
      ...Object.values(selectedVariantByGroup),
      ...selectedModifierIds,
    ]);
    return options.filter((o) => pickedIds.has(o.id));
  }, [options, selectedVariantByGroup, selectedModifierIds]);

  const totalDelta = useMemo(
    () => selectedOptions.reduce((sum, o) => sum + Number(o.price_delta || 0), 0),
    [selectedOptions]
  );

  const finalUnitPrice = Math.max(0, Number(product.selling_price) + totalDelta);

  function toggleModifier(id: string) {
    setSelectedModifierIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">{product.name}</h2>
            <p className="text-xs text-slate-500">
              Harga dasar: {formatRupiah(product.selling_price)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
          {groups.map((grp) => (
            <div key={`${grp.type}-${grp.groupName}`} className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  {grp.groupName}
                </p>
                <span className="text-[11px] text-slate-400">
                  {grp.type === 'variant' ? 'Pilih 1' : 'Opsional (boleh lebih dari 1)'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {grp.items.map((opt) => {
                  const active =
                    grp.type === 'variant'
                      ? selectedVariantByGroup[grp.groupName] === opt.id
                      : selectedModifierIds.includes(opt.id);
                  const delta = Number(opt.price_delta || 0);

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (grp.type === 'variant') {
                          setSelectedVariantByGroup((prev) => ({
                            ...prev,
                            [grp.groupName]: opt.id,
                          }));
                        } else {
                          toggleModifier(opt.id);
                        }
                      }}
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                        active
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{opt.name}</span>
                      <span className="text-xs tabular-nums">
                        {delta === 0
                          ? 'Standar'
                          : delta > 0
                          ? `+${formatRupiah(delta)}`
                          : `-${formatRupiah(Math.abs(delta))}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-4 border-t border-slate-100 bg-slate-50/70">
          <div>
            <p className="text-[11px] text-slate-500">Harga Satuan</p>
            <p className="text-base font-bold text-emerald-700 tabular-nums">
              {formatRupiah(finalUnitPrice)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onConfirm(selectedOptions)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Tambah ke Keranjang
          </button>
        </div>
      </div>
    </div>
  );
}
