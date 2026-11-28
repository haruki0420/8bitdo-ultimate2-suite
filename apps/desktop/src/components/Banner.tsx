import type { ReactNode } from "react";

import { cn } from "../lib/cn";

export type BannerTone = "warning" | "danger" | "info";

export interface BannerProps {
  tone: BannerTone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

const TONE_CLASS: Record<BannerTone, string> = {
  info: "border-primary/30 bg-primary-container text-on-primary-container",
  warning: "border-outline-variant bg-warning-container text-on-warning-container",
  danger: "border-error bg-error-container text-on-error-container",
};

export function Banner({ tone, title, children, action }: BannerProps) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-start justify-between gap-4 rounded-xl border px-5 py-4",
        TONE_CLASS[tone],
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-ui font-semibold">{title}</p>
        {children !== undefined && <div className="mt-1 text-meta opacity-90">{children}</div>}
      </div>
      {action}
    </div>
  );
}
