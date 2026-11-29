import { BrandRing, StatusPill } from "../components";
import { TRANSPORT_META } from "../data/controller";
import { VOCAB } from "../design/tokens";
import type { AppInfo } from "../lib/app-info";
import type { TransportKind } from "../lib/connection";

export interface TopBarProps {
  appInfo: AppInfo | null;
  connected: boolean;
  transport: TransportKind;
  isDemoPreview: boolean;
}

/**
 * 上部バー 52px。Material Design 3 ライト面。
 */
export function TopBar({ appInfo, connected, transport, isDemoPreview }: TopBarProps) {
  const txMeta = TRANSPORT_META[transport];

  return (
    <header className="flex h-topbar shrink-0 items-center justify-between gap-4 border-b border-surface-highest bg-surface px-6">
      <div className="flex min-w-0 items-baseline gap-3">
        <BrandRing className="self-center text-primary" />
        <span className="text-lead font-medium whitespace-nowrap text-on-surface">Padbench</span>
        <span className="font-mono text-micro tracking-meta whitespace-nowrap text-on-surface-variant">
          {VOCAB.writeCapable}
        </span>
        {isDemoPreview && (
          <span className="rounded-xs bg-warning-container px-2 py-0.5 font-mono text-micro font-semibold text-on-warning-container">
            デモプレビュー
          </span>
        )}
      </div>

      <div className="flex min-w-0 items-center gap-3">
        {(connected || isDemoPreview) && (
          <span className="hidden rounded-full border border-outline-variant bg-surface-low px-2.5 py-0.5 font-mono text-micro text-on-surface-variant sm:inline-flex">
            {txMeta.badgeLabel}
          </span>
        )}
        <StatusPill label={connected ? "接続中" : "未接続"} live={connected} />
        <span
          data-testid="app-version"
          className="font-mono text-micro tracking-meta whitespace-nowrap text-on-surface-variant"
        >
          {appInfo === null ? "v—" : `v${appInfo.version}`}
        </span>
      </div>
    </header>
  );
}
