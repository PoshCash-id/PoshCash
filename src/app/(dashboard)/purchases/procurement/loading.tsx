export default function ProcurementLoading() {
  return (
    <div
      className="space-y-5 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Memuat modul Pengadaan Hulu & Distribusi..."
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-64 rounded-lg bg-slate-200/80" />
          <div className="h-4 w-96 max-w-full rounded-md bg-slate-200/60" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-36 rounded-xl bg-emerald-100/80" />
          <div className="h-9 w-32 rounded-xl bg-slate-200/70" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-8 w-8 rounded-xl bg-slate-200/80" />
              <div className="h-3 w-14 rounded bg-slate-100" />
            </div>
            <div className="h-4 w-32 rounded bg-slate-200/80" />
            <div className="h-3 w-24 rounded bg-slate-100" />
          </div>
        ))}
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs overflow-hidden divide-y divide-slate-100">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="px-4 py-4 flex items-center justify-between gap-4">
            <div className="h-4 w-28 rounded bg-slate-200/80" />
            <div className="h-4 flex-1 max-w-sm rounded bg-slate-100" />
            <div className="h-4 w-24 rounded bg-slate-200/70" />
          </div>
        ))}
      </div>
    </div>
  );
}
