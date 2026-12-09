/**
 * Instant placeholder shown while a page's server data loads (route `loading.tsx`).
 * It also lets Next.js prefetch the loading shell for sidebar links, so a click
 * changes the screen immediately instead of waiting for the whole page.
 */
export function PageSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="grid gap-6 motion-safe:animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="grid gap-2">
        <div className="h-7 w-48 rounded-md bg-muted" />
        <div className="h-4 w-80 max-w-full rounded-md bg-muted" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 rounded-xl border bg-background" />
        ))}
      </div>
      <div className="grid gap-3 rounded-xl border bg-background p-4">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-5 rounded-md bg-muted" />
        ))}
      </div>
    </div>
  );
}
