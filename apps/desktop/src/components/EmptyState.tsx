import type { ReactNode } from "react";

import { VOCAB } from "../design/tokens";

export interface EmptyStateProps {
  message: string;
  instruction: string;
  action?: ReactNode;
}

export function EmptyState({ message, instruction, action }: EmptyStateProps) {
  return (
    <section className="rounded-xl border border-surface-highest bg-surface-lowest p-6">
      <h2 className="text-heading font-medium text-on-surface text-pretty">{message}</h2>
      <p className="mt-4 font-mono text-micro font-semibold tracking-meta text-on-surface-variant uppercase">
        {VOCAB.nextAction}
      </p>
      <p className="mt-2 mb-5 max-w-prose text-body text-on-surface-variant text-pretty">
        {instruction}
      </p>
      {action}
    </section>
  );
}
