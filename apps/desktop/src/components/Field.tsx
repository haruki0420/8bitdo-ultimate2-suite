import type { InputHTMLAttributes } from "react";

import { cn } from "../lib/cn";

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  id: string;
  label: string;
  hint?: string;
  error?: string;
}

export function Field({ id, label, hint, error, className, ...rest }: FieldProps) {
  const describedBy =
    [
      hint === undefined ? null : `${id}-hint`,
      error === undefined ? null : `${id}-error`,
    ]
      .filter((value): value is string => value !== null)
      .join(" ") || undefined;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-mono text-micro font-semibold text-on-surface-variant">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={describedBy}
        className={cn(
          "h-control w-full rounded-md border border-outline-variant bg-surface-low px-4 text-ui text-on-surface transition-colors duration-90 ease-standard hover:border-outline focus:border-primary focus:outline-hidden disabled:cursor-not-allowed disabled:text-on-surface-variant aria-invalid:border-error",
          className,
        )}
        {...rest}
      />
      {hint !== undefined && (
        <p id={`${id}-hint`} className="text-meta text-on-surface-variant">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${id}-error`} role="alert" className="text-meta font-semibold text-error">
          {error}
        </p>
      )}
    </div>
  );
}
