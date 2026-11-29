import { useEffect, useId, useRef, type ReactNode } from "react";

import { CloseIcon } from "./icons";

export interface DialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
}

export function Dialog({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = "md",
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const dialog = dialogRef.current;
    if (dialog === null) {
      return;
    }

    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      dialog.setAttribute("open", "");
    }

    const handleCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    dialog.addEventListener("cancel", handleCancel);

    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      if (typeof dialog.close === "function" && dialog.open) {
        dialog.close();
      }
      previousFocus.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      data-size={size}
      aria-labelledby={titleId}
    >
      <div className="dialog-enter flex max-h-full flex-col overflow-hidden rounded-2xl border border-surface-highest bg-surface">
        <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-dialog font-medium text-on-surface">
              {title}
            </h2>
            {subtitle !== undefined && (
              <p className="mt-0.5 text-meta text-on-surface-variant">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors duration-90 ease-standard hover:bg-surface-high"
          >
            <CloseIcon />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 text-body text-on-surface-variant">
          {children}
        </div>
        {footer !== undefined && (
          <footer className="flex justify-end gap-2 border-t border-surface-highest px-6 py-4">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}
