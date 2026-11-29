import { cn } from "../lib/cn";

export interface StatusPillProps {
  /** 状態名（「接続中」「未接続」）。 */
  label: string;
  /** ライブ / 接続中だけ true。 */
  live?: boolean;
  className?: string;
}

export function StatusPill({ label, live = false, className }: StatusPillProps) {
  return (
    <span
      data-testid="status-pill"
      data-live={live || undefined}
      className={cn(
        "inline-flex h-7 items-center gap-2 rounded-full border px-3 font-mono text-micro tracking-meta whitespace-nowrap",
        live
          ? "border-outline-variant bg-surface-lowest text-on-surface"
          : "border-outline-variant bg-surface-low text-on-surface-variant",
        className,
      )}
    >
      {live && (
        <span
          aria-hidden="true"
          data-testid="status-pill-dot"
          className="size-1.5 shrink-0 rounded-full bg-live"
        />
      )}
      {label}
    </span>
  );
}
