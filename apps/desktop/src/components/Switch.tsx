import { cn } from "../lib/cn";
import { CheckIcon } from "./icons";

export interface SwitchProps {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** M3 スイッチ（52×32 ピル型トラック + 状態ラベル）。 */
export function Switch({
  id,
  label,
  checked,
  onCheckedChange,
  disabled = false,
}: SwitchProps) {
  const labelId = `${id}-label`;

  return (
    <div className="flex min-h-control items-center gap-3">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative inline-flex h-8 w-13 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors duration-160 ease-standard disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "border-primary bg-primary" : "border-outline bg-surface-high",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex items-center justify-center rounded-full transition-all duration-160 ease-standard",
            checked
              ? "size-6 translate-x-5 bg-on-primary text-primary"
              : "size-4 translate-x-1 bg-outline text-transparent",
          )}
        >
          {checked && <CheckIcon className="size-3.5" />}
        </span>
      </button>
      <span id={labelId} className="text-ui text-on-surface">
        {label}
      </span>
      <span className="font-mono text-micro tracking-meta text-on-surface-variant">
        {checked ? "オン" : "オフ"}
      </span>
    </div>
  );
}
