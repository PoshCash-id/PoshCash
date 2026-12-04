import { FinanceSubNav } from '@/components/finance/FinanceSubNav';

export default function FinanceLoading() {
  return (
    <div
      className="space-y-5"
      role="status"
      aria-live="polite"
      aria-label="Memuat modul Keuangan..."
    >
      {/* Pertahankan tab sub-menu Keuangan tetap aktif & responsif selama transisi */}
      <FinanceSubNav />

      <div className="space-y-5 animate-pulse">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-2">
            <div className="h-7 w-56 rounded-lg bg-slate-200/80" />
            <div className="h-4 w-80 max-w-full rounded-md bg-slate-200/60" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 w-28 rounded-xl bg-slate-200/70" />
            <div className="h-9 w-32 rounded-xl bg-emerald-100/80" />
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3"
            >
              <div className="h-3.5 w-28 rounded bg-slate-200/80" />
              <div className="h-7 w-36 rounded-md bg-slate-200/90" />
              <div className="h-3 w-24 rounded bg-slate-100" />
            </div>
          ))}
        </div>

        {/* Table Skeleton */}
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="h-9 w-56 rounded-xl bg-slate-100" />
            <div className="h-9 w-32 rounded-xl bg-slate-100" />
          </div>
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="h-4 w-24 rounded bg-slate-200/70" />
                <div className="h-4 flex-1 max-w-xs rounded bg-slate-200/80" />
                <div className="h-4 w-28 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
