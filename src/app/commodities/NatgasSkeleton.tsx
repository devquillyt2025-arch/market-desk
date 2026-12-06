import styles from "./natgas.module.css";

export default function NatgasSkeleton({ label }: { label?: string }) {
  if (!label) {
    return (
      <div aria-busy="true" className="space-y-3 sm:space-y-4">
        <p role="status" className="sr-only">Loading natural gas…</p>
        <div aria-hidden="true" className={styles.hero}>
          <div className={styles.heroMain}>
            <div className="space-y-3 motion-safe:animate-pulse">
              <div className="h-3 w-24 rounded-full bg-indigo-200/20" />
              <div className="h-10 w-52 max-w-full rounded-lg bg-indigo-200/15 sm:h-14 sm:w-72" />
            </div>
            <div className="space-y-3 motion-safe:animate-pulse">
              <div className="h-3 w-36 rounded-full bg-indigo-200/20" />
              <div className="h-11 w-44 max-w-full rounded-lg bg-indigo-200/15 sm:h-16 sm:w-64" />
            </div>
          </div>
        </div>
        <div aria-hidden="true" className={styles.panel + " h-56 motion-safe:animate-pulse"} />
      </div>
    );
  }

  return (
    <div aria-busy="true" className="space-y-4 sm:space-y-5">
      <p role="status" className="sr-only">{label}…</p>
      <div className="h-14 w-64 max-w-full rounded-2xl bg-muted/60 motion-safe:animate-pulse" />
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <div className="h-64 rounded-2xl border border-border bg-card motion-safe:animate-pulse" />
        <div className="h-64 rounded-2xl border border-border bg-card motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
