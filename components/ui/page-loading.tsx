/** Fallback mostrato da Next.js (via loading.tsx) durante la navigazione tra pagine. */
export function PageLoading() {
  return (
    <div className="animate-fade-in space-y-6" aria-busy="true" aria-label="Caricamento">
      <div className="flex items-center gap-4">
        <div className="skeleton size-12 rounded-2xl" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-7 w-64 max-w-full" />
        </div>
        <div className="skeleton hidden h-10 w-32 sm:block" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-border bg-surface p-5"
            style={{ opacity: 1 - i * 0.12 }}
          >
            <div className="flex items-center gap-3">
              <div className="skeleton size-10 rounded-xl" />
              <div className="skeleton h-4 flex-1" />
            </div>
            <div className="skeleton mt-4 h-3 w-full" />
            <div className="skeleton mt-2 h-3 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}
