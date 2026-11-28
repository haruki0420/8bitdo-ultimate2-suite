import { SidebarControllerSvg, type StickLedStyle } from "../components";
import { COLORS } from "../design/tokens";
import { cn } from "../lib/cn";
import type { ConnectionInfo, TransportKind } from "../lib/connection";
import { TRANSPORT_META, getSlotFlagMeta } from "../data/controller";
import { VIEWS, type ViewId } from "./views";

export interface SideNavProps {
  activeView: ViewId;
  onSelect: (view: ViewId) => void;
  onOpenLicenses: () => void;
  /** 接続中のデバイス。未接続は `null`（Rust 側の接続状態が正） */
  connection: ConnectionInfo | null;
  transport?: TransportKind;
  activeSlotIndex?: number;
  activeSlotName?: string;
  activeSlotFlag?: string;
  ledStyle?: StickLedStyle;
  batteryRaw?: number | null;
}

const NAV_ROW =
  "relative flex min-h-nav-row w-full cursor-pointer items-center rounded-full px-4 text-left text-ui font-medium transition-colors duration-90 ease-standard";

/**
 * M3 ナビゲーションドロワー。
 * 6 画面の並びは用語仕様に一致させ、接続先は Rust の ConnectionInfo のみ表示する。
 */
export function SideNav({
  activeView,
  onSelect,
  onOpenLicenses,
  connection,
  transport = "ble",
  activeSlotIndex = 0,
  activeSlotName,
  activeSlotFlag,
  ledStyle = { mode: "off", color: COLORS["--md-outline-variant"] },
  batteryRaw = null,
}: SideNavProps) {
  const txMeta = TRANSPORT_META[transport];
  const flagMeta = activeSlotFlag ? getSlotFlagMeta(activeSlotFlag) : null;

  return (
    <nav
      aria-label="画面"
      className="flex w-nav shrink-0 flex-col overflow-y-auto border-r border-surface-highest bg-surface-low px-3 py-4"
    >
      <div className="mb-3 rounded-xl border border-surface-highest bg-surface-lowest px-3 py-3">
        <SidebarControllerSvg
          led={ledStyle}
          activeSlotIndex={activeSlotIndex}
          connected={connection !== null}
        />
        <div className="mt-2 flex items-center justify-between gap-2 px-1">
          <span className="truncate text-meta font-semibold text-on-surface">
            {connection ? connection.name : "コントローラ未接続"}
          </span>
          {connection !== null && txMeta.showBattery && batteryRaw !== null && (
            <span
              className="shrink-0 rounded-xs bg-surface-high px-1.5 py-0.5 font-mono text-micro text-on-surface-variant"
              title="入力レポート +0x0A 生値"
            >
              BAT {batteryRaw}
            </span>
          )}
        </div>
      </div>

      <ul className="flex flex-col gap-1">
        {VIEWS.map((view) => {
          const active = view.id === activeView;

          return (
            <li key={view.id}>
              <button
                type="button"
                onClick={() => onSelect(view.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  NAV_ROW,
                  active
                    ? "bg-secondary-container font-semibold text-on-secondary-container"
                    : "text-on-surface-variant hover:bg-surface-high hover:text-on-surface",
                )}
              >
                {view.label}
              </button>
            </li>
          );
        })}
      </ul>

      <div aria-hidden="true" className="mx-1.5 my-4 h-px bg-surface-highest" />

      <p className="mb-1.5 px-3 font-mono text-micro font-semibold tracking-meta text-on-surface-variant uppercase">
        接続先
      </p>
      {connection === null ? (
        <p className="px-3 text-ui text-on-surface-variant">未接続</p>
      ) : (
        <div className="space-y-1 px-3">
          <p className="truncate text-ui font-semibold text-on-surface">{connection.name}</p>
          <p className="truncate font-mono text-meta text-on-surface-variant">{connection.address}</p>
          <p className="font-mono text-meta text-on-surface-variant">MTU {connection.mtu}</p>
          {activeSlotName !== undefined && (
            <div className="pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-xs bg-primary-container px-2 py-0.5 font-mono text-micro font-semibold text-on-primary-container">
                P{activeSlotIndex + 1} {activeSlotName}
                {flagMeta ? ` (${flagMeta.label})` : ""}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="mt-auto pt-4">
        <button
          type="button"
          onClick={onOpenLicenses}
          className={cn(NAV_ROW, "text-on-surface-variant hover:bg-surface-high hover:text-on-surface")}
        >
          ライセンス
        </button>
      </div>
    </nav>
  );
}
