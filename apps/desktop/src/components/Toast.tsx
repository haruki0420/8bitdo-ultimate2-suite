import { useEffect, useRef, useState } from "react";

import { cn } from "../lib/cn";
import { CloseIcon } from "./icons";

export type ToastTone = "success" | "warning" | "danger";

export interface ToastProps {
  tone: ToastTone;
  title: string;
  meta?: string;
  onClose: () => void;
  duration?: number;
}

const TONE_LABEL: Record<ToastTone, string> = {
  success: "完了",
  warning: "注意",
  danger: "失敗",
};

export function Toast({ tone, title, meta, onClose, duration }: ToastProps) {
  const [paused, setPaused] = useState(false);
  const lifetime = duration ?? (tone === "danger" ? 8000 : 4000);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (paused) {
      return;
    }
    const timer = window.setTimeout(() => onCloseRef.current(), lifetime);
    return () => window.clearTimeout(timer);
  }, [paused, lifetime, title, meta, tone]);

  const isDanger = tone === "danger";

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        "toast-enter pointer-events-auto flex w-80 items-start gap-3 rounded-sm border px-4 py-3",
        isDanger
          ? "border-error bg-error text-on-error"
          : "border-outline-variant bg-inverse-surface text-inverse-on-surface",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="font-mono text-micro tracking-meta uppercase opacity-80">
          {TONE_LABEL[tone]}
        </p>
        <p className="mt-1 text-ui font-medium">{title}</p>
        {meta !== undefined && <p className="mt-0.5 font-mono text-micro opacity-80">{meta}</p>}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="通知を閉じる"
        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-90 ease-standard hover:bg-surface-lowest/15"
      >
        <CloseIcon />
      </button>
    </div>
  );
}
