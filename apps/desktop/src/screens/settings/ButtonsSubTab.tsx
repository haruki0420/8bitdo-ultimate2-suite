import { useEffect, useRef, useState } from "react";

import {
  Button,
  ControllerSchematicSvg,
  DiagramIcon,
  Dialog,
  ListIcon,
  ResetIcon,
} from "../../components";
import {
  BUTTON_DEFS,
  LEFT_CALLOUT_IDS,
  LIST_ORDER,
  PICKER_GROUPS,
  RIGHT_CALLOUT_IDS,
  SCHEMATIC_ANCHORS,
  buttonDef,
  effectiveProfileLed,
  roleLabel,
  type UiProfile,
} from "../../data/controller";

interface OverlayPath {
  id: string;
  d: string;
  ax: number;
  ay: number;
  isHovered: boolean;
  modified: boolean;
  dimmed: boolean;
}

export interface ButtonsSubTabProps {
  profile: UiProfile;
  activeSlotIndex: number;
  onUpdateButton: (buttonId: string, role: string) => void;
  onResetButtons: () => void;
  onCycleProfile: () => void;
  onWrite?: () => void;
  writing?: boolean;
  writeDisabled?: boolean;
  writeDisabledReason?: string;
}

export function ButtonsSubTab({
  profile,
  activeSlotIndex,
  onUpdateButton,
  onResetButtons,
  onCycleProfile,
  onWrite,
  writing = false,
  writeDisabled = false,
  writeDisabledReason,
}: ButtonsSubTabProps) {
  const [viewMode, setViewMode] = useState<"schematic" | "list">("schematic");
  const [hoveredButton, setHoveredButton] = useState<string | null>(null);
  const [pickerButtonId, setPickerButtonId] = useState<string | null>(null);
  const [overlayPaths, setOverlayPaths] = useState<OverlayPath[]>([]);

  const stageRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (viewMode !== "schematic") {
      setOverlayPaths([]);
      return;
    }

    const computeLines = () => {
      const stage = stageRef.current;
      const padWrap = padRef.current;
      const padSvg = padWrap?.querySelector("svg");
      if (!stage || !padSvg) return;

      const stageRect = stage.getBoundingClientRect();
      const padRect = padSvg.getBoundingClientRect();
      if (stageRect.width === 0 || padRect.width === 0) return;

      const next: OverlayPath[] = [];
      for (const def of BUTTON_DEFS) {
        const anchor = SCHEMATIC_ANCHORS[def.id];
        const pill = pillRefs.current[def.id];
        if (!anchor || !pill) continue;

        const pillRect = pill.getBoundingClientRect();
        const ax = padRect.left - stageRect.left + (anchor.x / 440) * padRect.width;
        const ay = padRect.top - stageRect.top + (anchor.y / 465) * padRect.height;
        const isLeft = def.side === "left";
        const px = isLeft ? pillRect.right - stageRect.left : pillRect.left - stageRect.left;
        const py = pillRect.top - stageRect.top + pillRect.height / 2;
        const stubX = isLeft ? px + 12 : px - 12;
        const d = `M ${px.toFixed(1)} ${py.toFixed(1)} L ${stubX.toFixed(1)} ${py.toFixed(1)} L ${ax.toFixed(1)} ${ay.toFixed(1)}`;
        const modified = profile.buttons[def.id] !== def.defaultRole;
        const isHovered = hoveredButton === def.id;
        const dimmed = hoveredButton !== null && !isHovered;
        next.push({ id: def.id, d, ax, ay, isHovered, modified, dimmed });
      }
      next.sort((a, b) => Number(a.isHovered) - Number(b.isHovered));
      setOverlayPaths(next);
    };

    computeLines();
    window.addEventListener("resize", computeLines);
    return () => window.removeEventListener("resize", computeLines);
  }, [viewMode, profile, hoveredButton]);

  const pickerDef = pickerButtonId ? buttonDef(pickerButtonId) : undefined;
  const currentRole = pickerButtonId ? (profile.buttons[pickerButtonId] ?? "None") : "None";

  const renderCalloutPill = (id: string) => {
    const def = buttonDef(id);
    if (!def) return null;
    const role = profile.buttons[id] ?? def.defaultRole;
    const modified = role !== def.defaultRole;
    const hovered = hoveredButton === id;
    const dimmed = hoveredButton !== null && !hovered;
    const isLeft = def.side === "left";

    return (
      <button
        key={id}
        ref={(el) => {
          pillRefs.current[id] = el;
        }}
        type="button"
        onMouseEnter={() => setHoveredButton(id)}
        onMouseLeave={() => setHoveredButton(null)}
        onClick={() => setPickerButtonId(id)}
        className={`flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-sm border px-2.5 text-left transition-colors ${
          hovered
            ? "border-primary bg-primary-container"
            : modified
              ? "border-primary/40 bg-primary-container/60"
              : "border-transparent bg-surface-low hover:border-outline-variant"
        } ${dimmed ? "opacity-40" : "opacity-100"}`}
      >
        {isLeft ? (
          <>
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={`inline-flex h-5 min-w-7 shrink-0 items-center justify-center rounded-xs px-1.5 text-micro font-semibold ${
                  modified || hovered ? "bg-primary text-on-primary" : "bg-on-surface text-on-primary"
                }`}
              >
                {def.label}
              </span>
              {def.note && <span className="truncate text-micro text-on-surface-variant">{def.note}</span>}
            </span>
            <span className="truncate text-meta font-medium text-on-surface">
              {roleLabel(role, true)}
            </span>
          </>
        ) : (
          <>
            <span className="truncate text-meta font-medium text-on-surface">
              {roleLabel(role, true)}
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              {def.note && <span className="truncate text-micro text-on-surface-variant">{def.note}</span>}
              <span
                className={`inline-flex h-5 min-w-7 shrink-0 items-center justify-center rounded-xs px-1.5 text-micro font-semibold ${
                  modified || hovered ? "bg-primary text-on-primary" : "bg-on-surface text-on-primary"
                }`}
              >
                {def.label}
              </span>
            </span>
          </>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex overflow-hidden rounded-full border border-outline bg-surface-lowest">
          <button
            type="button"
            onClick={() => setViewMode("schematic")}
            className={`flex h-9 cursor-pointer items-center gap-1.5 border-r border-outline px-4 text-meta font-semibold transition-colors ${
              viewMode === "schematic"
                ? "bg-secondary-container text-on-secondary-container"
                : "text-on-surface-variant hover:bg-surface-low"
            }`}
          >
            <DiagramIcon />
            <span>コントローラ図</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`flex h-9 cursor-pointer items-center gap-1.5 px-4 text-meta font-semibold transition-colors ${
              viewMode === "list"
                ? "bg-secondary-container text-on-secondary-container"
                : "text-on-surface-variant hover:bg-surface-low"
            }`}
          >
            <ListIcon />
            <span>リスト表示</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onResetButtons}>
            <ResetIcon />
            <span>既定に戻す</span>
          </Button>
          {onWrite && (
            <Button
              size="sm"
              loading={writing}
              disabled={writeDisabled}
              disabledReason={writeDisabledReason}
              onClick={onWrite}
            >
              ボタン設定を書き込む
            </Button>
          )}
        </div>
      </div>

      {viewMode === "schematic" ? (
        <div className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
          <div ref={stageRef} className="relative flex flex-col items-center gap-4 lg:flex-row">
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 hidden h-full w-full overflow-visible lg:block"
            >
              {overlayPaths.map((p) => (
                <g key={p.id} opacity={p.dimmed ? 0.2 : p.isHovered ? 1 : 0.85}>
                  <path
                    d={p.d}
                    fill="none"
                    stroke={
                      p.isHovered || p.modified ? "var(--md-primary)" : "var(--md-outline-variant)"
                    }
                    strokeWidth={p.isHovered ? 2.2 : p.modified ? 1.5 : 1.15}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={p.ax}
                    cy={p.ay}
                    r={p.isHovered ? 3.5 : 2.5}
                    fill={
                      p.isHovered || p.modified ? "var(--md-primary)" : "var(--md-outline-variant)"
                    }
                  />
                </g>
              ))}
            </svg>

            <div className="z-20 flex w-full flex-col gap-1.5 lg:w-44 lg:shrink-0">
              {LEFT_CALLOUT_IDS.map((id) => renderCalloutPill(id))}
            </div>

            <div ref={padRef} className="z-20 flex min-w-0 flex-1 items-center justify-center">
              <ControllerSchematicSvg
                profile={profile}
                led={effectiveProfileLed(profile)}
                activeProfileIndex={activeSlotIndex}
                hoveredButton={hoveredButton}
                onHoverButton={setHoveredButton}
                onSelectButton={setPickerButtonId}
                onCycleProfile={onCycleProfile}
              />
            </div>

            <div className="z-20 flex w-full flex-col gap-1.5 lg:w-44 lg:shrink-0">
              {RIGHT_CALLOUT_IDS.map((id) => renderCalloutPill(id))}
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-2xl divide-y divide-surface-container overflow-hidden rounded-xl border border-surface-highest bg-surface-lowest">
          {LIST_ORDER.map((id) => {
            const def = buttonDef(id);
            if (!def) return null;
            const role = profile.buttons[id] ?? def.defaultRole;
            const modified = role !== def.defaultRole;
            const isTurbo = role === "Turbo" || role === "Turbo_Auto" || role === "Turbo_3";

            return (
              <div key={id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface">
                <div
                  className={`flex h-9 w-14 shrink-0 flex-col items-center justify-center rounded-md text-meta font-semibold text-on-primary ${
                    modified ? "bg-primary" : "bg-on-surface"
                  }`}
                >
                  <span>{def.label}</span>
                  {def.note && <span className="text-micro font-normal opacity-80">{def.note}</span>}
                </div>

                <button
                  type="button"
                  onClick={() => setPickerButtonId(id)}
                  className="flex h-9 flex-1 cursor-pointer items-center justify-between rounded-md bg-surface-low px-3.5 text-left transition-colors hover:bg-surface-high"
                >
                  <span
                    className={`text-ui ${
                      modified ? "font-semibold text-on-primary-container" : "font-medium text-on-surface"
                    }`}
                  >
                    {roleLabel(role, false)}
                  </span>
                  <span className="text-meta text-on-surface-variant">変更</span>
                </button>

                <button
                  type="button"
                  onClick={() => onUpdateButton(id, isTurbo ? def.defaultRole : "Turbo")}
                  className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-meta font-medium transition-colors ${
                    isTurbo
                      ? "bg-primary-container text-on-primary-container"
                      : "text-on-surface-variant hover:bg-surface-low"
                  }`}
                >
                  <span>連射</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={pickerButtonId !== null}
        title={pickerDef ? `${pickerDef.label} ボタンの割り当て` : "ボタン割り当て"}
        subtitle={`現在: ${roleLabel(currentRole, false)}`}
        onClose={() => setPickerButtonId(null)}
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {pickerDef ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onUpdateButton(pickerDef.id, pickerDef.defaultRole);
                  setPickerButtonId(null);
                }}
              >
                既定（{roleLabel(pickerDef.defaultRole, true)}）に戻す
              </Button>
            ) : (
              <span />
            )}
            <Button variant="tonal" size="sm" onClick={() => setPickerButtonId(null)}>
              閉じる
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {PICKER_GROUPS.map((grp) => (
            <div key={grp.title}>
              <div className="mb-2 text-micro font-semibold text-on-surface-variant">
                {grp.title}
              </div>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                {grp.items.map((item) => {
                  const selected = currentRole === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        if (pickerButtonId) {
                          onUpdateButton(pickerButtonId, item);
                        }
                        setPickerButtonId(null);
                      }}
                      className={`h-9 cursor-pointer rounded-md px-2 text-meta font-semibold transition-colors ${
                        selected
                          ? "bg-primary text-on-primary"
                          : "border border-surface-highest bg-surface-lowest text-on-surface hover:bg-primary-container"
                      }`}
                    >
                      {roleLabel(item, true)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Dialog>
    </div>
  );
}
