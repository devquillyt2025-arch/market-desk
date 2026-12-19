"use client";

import { useEffect } from "react";

import { AlertCircleIcon } from "@/components/icons";
import { logEvent } from "@/lib/activityLog";

export default function Error({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    const location = window.location.pathname;
    const frames = error.stack?.split("\n").slice(1, 9).join(" | ").slice(0, 1200);
    logEvent(`App error at ${location}: ${error.name}: ${error.message || "Unknown error"}${frames ? ` | ${frames}` : ""}`);
    console.error("MarketDesk page error:", location, error);
  }, [error]);

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-loss/40 bg-background p-12 text-center">
      <AlertCircleIcon className="size-8 text-danger-fg" />
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          An unexpected error occurred. Try again or reload the page.
        </p>
      </div>
      <button
        type="button"
        onClick={retry}
        className="rounded-lg bg-accent-solid px-4 py-2 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90"
      >
        Try again
      </button>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-lg border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
      >
        Reload page
      </button>
    </div>
  );
}
