import { Button, StickLedRingSvg, Switch } from "../../components";
import { COLORS, LED_PRESETS } from "../../design/tokens";
import {
  RGB_DEFAULT_PRESETS,
  effectiveProfileLed,
  type UiLedConfig,
  type UiProfile,
} from "../../data/controller";

export function RgbSubTab({
  profile,
  onUpdateLed,
  onWrite,
  writing = false,
  writeDisabled = false,
  writeDisabledReason,
}: {
  profile: UiProfile;
  onUpdateLed: (next: UiLedConfig) => void;
  onWrite?: () => void;
  writing?: boolean;
  writeDisabled?: boolean;
  writeDisabledReason?: string;
}) {
  const l = profile.led;
  const eff = effectiveProfileLed(profile);
  const isDefault = l.category === "default";
  const selectedIds = l.selectedLedIndices.length > 0 ? l.selectedLedIndices : [0];
  const primaryCustomColor = l.colors24[selectedIds[0] ?? 0] ?? COLORS["--md-primary"];

  const applyCustomColor = (hexColor: string) => {
    const normalized = hexColor.toUpperCase();
    const nextColors = [...l.colors24];
    for (const idx of selectedIds) {
      if (idx >= 0 && idx < 24) {
        nextColors[idx] = normalized;
        if (l.syncLR) {
          const pair = idx < 12 ? idx + 12 : idx - 12;
          nextColors[pair] = normalized;
        }
      }
    }
    onUpdateLed({ ...l, colors24: nextColors, color: normalized });
  };

  const renderCustomRing = (sideLabel: "L" | "R", offset: number) => {
    const cx = 72;
    const cy = 72;
    const r = 52;
    return (
      <div className="flex flex-col items-center">
        <svg viewBox="0 0 144 144" className="size-36 select-none">
          <circle
            cx={cx}
            cy={cy}
            r="34"
            fill="var(--md-stage-well)"
            stroke="var(--md-stage-border)"
            strokeWidth="1.2"
          />
          <text
            x={cx}
            y={cy + 4}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fill="var(--md-stage-on-surface)"
          >
            {sideLabel}
          </text>
          {Array.from({ length: 12 }, (_, i) => {
            const idx = offset + i;
            const angle = ((i * 30 - 90) * Math.PI) / 180;
            const x = cx + r * Math.cos(angle);
            const y = cy + r * Math.sin(angle);
            const color = l.colors24[idx] ?? COLORS["--md-primary"];
            const selected = selectedIds.includes(idx);
            return (
              <g
                key={idx}
                className="cursor-pointer"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    const exists = selectedIds.includes(idx);
                    const nextSel = exists && selectedIds.length > 1
                      ? selectedIds.filter((x) => x !== idx)
                      : exists
                        ? selectedIds
                        : [...selectedIds, idx];
                    onUpdateLed({ ...l, selectedLedIndices: nextSel });
                  } else {
                    onUpdateLed({ ...l, selectedLedIndices: [idx] });
                  }
                }}
              >
                {selected && (
                  <circle
                    cx={x.toFixed(1)}
                    cy={y.toFixed(1)}
                    r="10.5"
                    fill="none"
                    stroke="var(--md-on-primary)"
                    strokeWidth="2"
                  />
                )}
                <circle
                  cx={x.toFixed(1)}
                  cy={y.toFixed(1)}
                  r="7.5"
                  fill={color}
                  stroke={selected ? "var(--md-primary)" : "var(--md-on-surface-variant)"}
                  strokeWidth={selected ? 2 : 1}
                />
                <title>{`LED ${idx + 1} (${color})`}</title>
              </g>
            );
          })}
        </svg>
        <span className="mt-1 text-micro text-stage-muted">
          {sideLabel === "L" ? "LED 1〜12" : "LED 13〜24"}
        </span>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="mx-auto grid max-w-sm grid-cols-2 overflow-hidden rounded-full border border-outline bg-surface-lowest">
        <button
          type="button"
          onClick={() => onUpdateLed({ ...l, category: "default" })}
          className={`h-10 cursor-pointer border-r border-outline text-meta font-semibold ${
            isDefault
              ? "bg-secondary-container text-on-secondary-container"
              : "text-on-surface-variant hover:bg-surface-low"
          }`}
        >
          デフォルト (0x0040)
        </button>
        <button
          type="button"
          onClick={() => onUpdateLed({ ...l, category: "custom" })}
          className={`h-10 cursor-pointer text-meta font-semibold ${
            !isDefault
              ? "bg-secondary-container text-on-secondary-container"
              : "text-on-surface-variant hover:bg-surface-low"
          }`}
        >
          カスタム (24 LED)
        </button>
      </div>

      {isDefault ? (
        <>
          <div className="flex items-center justify-center gap-12 rounded-xl bg-stage-surface p-6 text-stage-on-surface">
            {(["left", "right"] as const).map((side) => (
              <div key={side} className="relative flex size-20 items-center justify-center">
                <svg viewBox="0 0 88 88" className="size-20">
                  <StickLedRingSvg cx={44} cy={44} r={34} strokeWidth={5.5} led={eff} side={side} />
                </svg>
                <span className="absolute text-meta font-semibold text-stage-on-surface">
                  {side === "left" ? "L" : "R"}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-4 rounded-xl border border-surface-highest bg-surface-lowest p-5">
            <div>
              <div className="text-ui font-medium text-on-surface">
                RGB Effect プリセット (cmd=0x0040)
              </div>
              <div className="mt-0.5 text-meta text-on-surface-variant">
                設定ブロックへ書き込み、プリセットやカスタム色を反映します。
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {RGB_DEFAULT_PRESETS.map((p) => {
                const active = l.defaultPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onUpdateLed({ ...l, category: "default", defaultPreset: p.id })}
                    className={`cursor-pointer rounded-lg border p-4 text-left transition-colors ${
                      active
                        ? "border-primary bg-primary-container/75"
                        : "border-surface-highest bg-surface hover:border-outline"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span
                        className={`text-meta font-semibold ${
                          active ? "text-on-primary-container" : "text-on-surface"
                        }`}
                      >
                        {p.label}
                      </span>
                      <span className="rounded-xs bg-surface-container px-1.5 py-0.5 font-mono text-micro text-on-surface-variant">
                        {p.subcmd}
                      </span>
                    </div>
                    <p className="text-micro text-on-surface-variant">{p.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="space-y-4 rounded-xl bg-stage-surface p-6 text-stage-on-surface">
            <div className="flex flex-wrap items-center justify-center gap-10">
              {renderCustomRing("L", 0)}
              {renderCustomRing("R", 12)}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                size="sm"
                variant="tonal"
                onClick={() =>
                  onUpdateLed({ ...l, selectedLedIndices: Array.from({ length: 24 }, (_, i) => i) })
                }
              >
                全 24 LED 選択
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  onUpdateLed({ ...l, selectedLedIndices: Array.from({ length: 12 }, (_, i) => i) })
                }
              >
                左 12 LED
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  onUpdateLed({
                    ...l,
                    selectedLedIndices: Array.from({ length: 12 }, (_, i) => i + 12),
                  })
                }
              >
                右 12 LED
              </Button>
            </div>
          </div>

          <div className="space-y-5 rounded-xl border border-surface-highest bg-surface-lowest p-5">
            <div className="border-b border-surface-container pb-4">
              <Switch
                id="rgb-sync-lr"
                label="左右 RGB を同期 (Sync left/right RGB)"
                checked={l.syncLR}
                onCheckedChange={(checked) => {
                  const nextColors = [...l.colors24];
                  if (checked) {
                    for (let i = 0; i < 12; i += 1) {
                      nextColors[12 + i] = nextColors[i] ?? COLORS["--md-primary"];
                    }
                  }
                  onUpdateLed({ ...l, syncLR: checked, colors24: nextColors });
                }}
              />
            </div>

            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-meta font-medium text-on-surface-variant">
                  選択中 LED（{selectedIds.length} 個）のカラー設定 (Single_Theme.colors[24])
                </span>
                <span className="font-mono text-micro text-on-surface-variant">
                  {primaryCustomColor}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 p-1">
                {LED_PRESETS.map((p) => (
                  <button
                    key={p.color}
                    type="button"
                    title={p.name}
                    aria-label={p.name}
                    onClick={() => applyCustomColor(p.color)}
                    className={`size-8 cursor-pointer rounded-full border-2 transition-transform hover:scale-105 ${
                      primaryCustomColor.toUpperCase() === p.color
                        ? "border-on-surface"
                        : "border-outline-variant"
                    }`}
                    style={{ backgroundColor: p.color }}
                  />
                ))}
                <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border border-outline-variant px-3 text-meta font-medium text-on-surface hover:bg-surface-low">
                  <span>色を選択</span>
                  <input
                    type="color"
                    value={primaryCustomColor}
                    onChange={(e) => applyCustomColor(e.target.value)}
                    className="size-4 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="px-1 text-micro text-on-surface-variant">
          0x600F 公式 RGB タブ準拠（独立した明るさ調整スライダは非搭載、色は 0xAARRGGBB で表現されます）。
        </p>
        {onWrite && (
          <Button
            size="sm"
            loading={writing}
            disabled={writeDisabled}
            disabledReason={writeDisabledReason}
            onClick={onWrite}
          >
            LED 設定を書き込む
          </Button>
        )}
      </div>
    </div>
  );
}
