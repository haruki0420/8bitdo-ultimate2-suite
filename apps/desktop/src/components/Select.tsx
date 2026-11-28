import type { SelectHTMLAttributes } from "react";

import { cn } from "../lib/cn";
import { ChevronDownIcon } from "./icons";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "children"> {
  id: string;
  label: string;
  options: readonly SelectOption[];
  hint?: string;
}

export function Select({ id, label, options, hint, className, ...rest }: SelectProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-mono text-micro font-semibold text-on-surface-variant">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          aria-describedby={hint === undefined ? undefined : `${id}-hint`}
          className={cn(
            "h-control w-full appearance-none rounded-md border border-outline bg-surface-lowest pr-9 pl-4 text-ui font-semibold text-on-surface transition-colors duration-90 ease-standard hover:border-primary focus:border-primary focus:outline-hidden disabled:cursor-not-allowed disabled:text-on-surface-variant",
            className,
          )}
          {...rest}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-on-surface" />
      </div>
      {hint !== undefined && (
        <p id={`${id}-hint`} className="text-meta text-on-surface-variant">
          {hint}
        </p>
      )}
    </div>
  );
}
