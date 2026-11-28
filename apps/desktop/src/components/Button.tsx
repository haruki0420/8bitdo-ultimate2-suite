import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";

import { cn } from "../lib/cn";
import { Spinner } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "tonal" | "danger";
export type ButtonSize = "md" | "sm";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary:
    "border-transparent rounded-full bg-primary px-6 text-on-primary hover:bg-primary-hover disabled:bg-surface-highest disabled:text-on-surface-variant",
  secondary:
    "rounded-full border-outline bg-surface-lowest px-5 text-on-surface hover:bg-surface-low disabled:border-outline-variant disabled:text-on-surface-variant",
  tonal:
    "border-transparent rounded-full bg-secondary-container px-5 text-on-secondary-container hover:bg-primary-container disabled:bg-surface-high disabled:text-on-surface-variant",
  danger:
    "border-transparent rounded-full bg-error-container px-5 text-on-error-container hover:bg-error hover:text-on-error disabled:bg-surface-high disabled:text-on-surface-variant",
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  md: "h-control",
  sm: "h-control-sm text-meta px-4",
};

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 処理中はラベルを変えず、スピナーと aria-busy だけを足す。 */
  loading?: boolean;
  /** 無効の理由をボタンの直下に 1 行で出す。 */
  disabledReason?: string;
  children: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabledReason,
  className,
  children,
  disabled = false,
  type = "button",
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const isDisabled = disabled || loading;

  const button = (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-describedby={disabledReason === undefined ? undefined : reasonId}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-2 border text-ui font-semibold whitespace-nowrap transition-colors duration-90 ease-standard disabled:cursor-not-allowed disabled:opacity-60",
        VARIANT_CLASS[variant],
        SIZE_CLASS[size],
        className,
      )}
      {...rest}
    >
      {loading && <Spinner className="size-3.5" />}
      {children}
    </button>
  );

  if (disabledReason === undefined) {
    return button;
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      {button}
      <span id={reasonId} className="text-meta text-on-surface-variant">
        {disabledReason}
      </span>
    </span>
  );
}
