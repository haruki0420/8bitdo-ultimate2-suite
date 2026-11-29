import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "../lib/cn";

export interface TabItem {
  id: string;
  label: string;
  panelId: string;
}

export interface TabsProps {
  ariaLabel: string;
  items: readonly TabItem[];
  selectedId: string;
  onChange: (id: string) => void;
}

export function Tabs({ ariaLabel, items, selectedId, onChange }: TabsProps) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = items.findIndex((item) => item.id === selectedId);
    let nextIndex: number;

    switch (event.key) {
      case "ArrowRight":
        nextIndex = (index + 1) % items.length;
        break;
      case "ArrowLeft":
        nextIndex = (index - 1 + items.length) % items.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = items.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const next = items[nextIndex];
    if (next === undefined) {
      return;
    }
    onChange(next.id);
    event.currentTarget.querySelector<HTMLElement>(`[data-tab-id="${next.id}"]`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={move}
      className="flex gap-2 overflow-x-auto border-b border-surface-highest"
    >
      {items.map((item) => {
        const selected = item.id === selectedId;

        return (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            data-tab-id={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={item.panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative h-tab cursor-pointer px-4 text-ui font-semibold whitespace-nowrap transition-colors duration-90 ease-standard",
              selected
                ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-t-full after:bg-primary"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  id: string;
  labelledBy: string;
  children: ReactNode;
}

export function TabPanel({ id, labelledBy, children }: TabPanelProps) {
  return (
    <div id={id} role="tabpanel" aria-labelledby={labelledBy} tabIndex={0} className="pt-5">
      {children}
    </div>
  );
}
