export default function TeamLoading() {
  return (
    <div
      className="space-y-6 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Memuat Manajemen Tim..."
    >
      <div className="space-y-2">
        <div className="h-7 w-64 rounded-lg bg-slate-200/80" />
        <div className="h-4 w-80 max-w-full rounded-md bg-slate-200/60" />
      </div>

      {/* 3 Role Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-5 w-16 rounded-md bg-slate-200/80" />
              <div className="h-6 w-12 rounded bg-slate-200/80" />
            </div>
            <div className="space-y-1.5">
              <div className="h-3 w-full rounded bg-slate-100" />
              <div className="h-3 w-4/5 rounded bg-slate-100" />
            </div>
          </div>
        ))}
      </div>

      {/* Add Member Form Card */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-4">
        <div className="h-5 w-52 rounded bg-slate-200/80" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((col) => (
            <div key={col} className="h-10 rounded-xl bg-slate-100" />
          ))}
        </div>
      </div>

      {/* Members Table Card */}
      <div className="rounded-2xl bg-white border border-slate-200/90 overflow-hidden divide-y divide-slate-100">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1">
              <div className="h-9 w-9 rounded-xl bg-slate-100 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="h-4 w-40 rounded bg-slate-200/80" />
                <div className="h-3 w-52 max-w-[70%] rounded bg-slate-100" />
              </div>
            </div>
            <div className="h-7 w-24 rounded-lg bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
