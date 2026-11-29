import { useState } from "react";

import { Button, MinusIcon, PlusIcon, Switch } from "../../components";
import type { UiProfile } from "../../data/controller";

export interface SticksSubTabProps {
  profile: UiProfile;
  onUpdateSticks: (next: UiProfile["sticks"]) => void;
  onWrite?: () => void;
  writing?: boolean;
  writeDisabled?: boolean;
  writeDisabledReason?: string;
}

export function SticksSubTab({
  profile,
  onUpdateSticks,
  onWrite,
  writing = false,
  writeDisabled = false,
  writeDisabledReason,
}: SticksSubTabProps) {
  const [side, setSide] = useState<"left" | "right">("left");
  const [previewPos, setPreviewPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const isLeft = side === "left";
  const st = profile.sticks;
  const startVal = isLeft ? st.leftStart : st.rightStart;
  const endVal = isLeft ? st.leftEnd : st.rightEnd;
  const invX = isLeft ? st.invertLX : st.invertRX;
  const invY = isLeft ? st.invertLY : st.invertRY;

  const maxR = 100;
  const innerR = Math.round((startVal / 128) * maxR);
  const outerR = Math.max(8, Math.round((endVal / 128) * maxR));
  const effX = invX ? -previewPos.x : previewPos.x;
  const effY = invY ? -previewPos.y : previewPos.y;
  const dotX = 120 + effX * (maxR - 8);
  const dotY = 120 - effY * (maxR - 8);
  const rawX = Math.max(0, Math.min(255, Math.round(127 + effX * 127)));
  const rawY = Math.max(0, Math.min(255, Math.round(127 - effY * 127)));

  const setStart = (next: number) => {
    const clamped = Math.max(0, Math.min(127, next));
    onUpdateSticks(
      isLeft ? { ...st, leftStart: clamped } : { ...st, rightStart: clamped },
    );
  };

  const setEnd = (next: number) => {
    const clamped = Math.max(0, Math.min(128, next));
    onUpdateSticks(
      isLeft ? { ...st, leftEnd: clamped } : { ...st, rightEnd: clamped },
    );
  };

  const toggleFlags: Array<{
    key: keyof Pick<
      UiProfile["sticks"],
      | "invertLX"
      | "invertLY"
      | "invertRX"
      | "invertRY"
      | "swapSticks"
      | "swapDpadStick"
      | "zeroDeadzone"
    >;
    label: string;
  }> = [
    { key: "invertLX", label: "左スティック X 軸反転" },
    { key: "invertLY", label: "左スティック Y 軸反転" },
    { key: "invertRX", label: "右スティック X 軸反転" },
    { key: "invertRY", label: "右スティック Y 軸反転" },
    { key: "swapSticks", label: "左右スティック入替 (Swap L/R Sticks)" },
    { key: "swapDpadStick", label: "左スティックと十字キー (D-Pad) を入替" },
    { key: "zeroDeadzone", label: "ゼロデッドゾーン" },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="mx-auto grid max-w-sm grid-cols-2 overflow-hidden rounded-full border border-outline bg-surface-lowest">
        <button
          type="button"
          onClick={() => setSide("left")}
          className={`flex h-10 cursor-pointer items-center justify-center border-r border-outline text-meta font-semibold ${
            isLeft
              ? "bg-secondary-container text-on-secondary-container"
              : "text-on-surface-variant hover:bg-surface-low"
          }`}
        >
          左スティック{st.swapSticks ? " (⇄右)" : ""}
        </button>
        <button
          type="button"
          onClick={() => setSide("right")}
          className={`flex h-10 cursor-pointer items-center justify-center text-meta font-semibold ${
            !isLeft
              ? "bg-secondary-container text-on-secondary-container"
              : "text-on-surface-variant hover:bg-surface-low"
          }`}
        >
          右スティック{st.swapSticks ? " (⇄左)" : ""}
        </button>
      </div>

      <div className="flex flex-col items-center rounded-xl border border-surface-highest bg-surface-lowest p-6">
        <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {invX && (
              <span className="rounded-xs bg-primary-container px-2 py-0.5 text-micro font-semibold text-on-primary-container">
                X 軸反転
              </span>
            )}
            {invY && (
              <span className="rounded-xs bg-primary-container px-2 py-0.5 text-micro font-semibold text-on-primary-container">
                Y 軸反転
              </span>
            )}
            {st.swapSticks && (
              <span className="rounded-xs bg-secondary-container px-2 py-0.5 text-micro font-semibold text-on-secondary-container">
                左右スティック入替中
              </span>
            )}
          </div>
          <span className="font-mono text-micro text-on-surface-variant">
            X:{rawX} / Y:{rawY} (0=上左, 255=下右)
          </span>
        </div>

        <svg
          viewBox="0 0 240 240"
          className="mb-5 size-56 cursor-crosshair touch-none select-none"
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
            const len = Math.hypot(nx, ny);
            setPreviewPos(len > 1 ? { x: nx / len, y: ny / len } : { x: nx, y: ny });
          }}
          onPointerUp={() => setPreviewPos({ x: 0, y: 0 })}
        >
          <circle cx="120" cy="120" r={maxR} fill="var(--md-surface-low)" stroke="var(--md-outline-variant)" strokeWidth="1.5" />
          <line x1="20" y1="120" x2="220" y2="120" stroke="var(--md-surface-highest)" strokeWidth="1" />
          <line x1="120" y1="20" x2="120" y2="220" stroke="var(--md-surface-highest)" strokeWidth="1" />
          <circle
            cx="120"
            cy="120"
            r={outerR}
            fill="none"
            stroke="var(--md-primary)"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            strokeOpacity="0.7"
          />
          <circle
            cx="120"
            cy="120"
            r={innerR}
            fill="var(--md-primary)"
            fillOpacity="0.16"
            stroke="var(--md-primary)"
            strokeWidth="1.2"
            strokeOpacity="0.6"
          />
          <circle
            cx={dotX.toFixed(1)}
            cy={dotY.toFixed(1)}
            r="7"
            fill="var(--md-on-surface)"
            stroke="var(--md-surface-lowest)"
            strokeWidth="2"
          />
        </svg>

        <div className="w-full max-w-md space-y-5">
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-meta font-medium text-on-surface-variant">
                中心デッドゾーン (0..127)
              </span>
              <span className="font-mono text-display font-normal text-on-surface">{startVal}</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="デッドゾーンを減らす"
                onClick={() => setStart(startVal - 1)}
                className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-surface-low text-on-surface-variant hover:bg-surface-high"
              >
                <MinusIcon />
              </button>
              <input
                type="range"
                min={0}
                max={127}
                value={startVal}
                aria-label="中心デッドゾーン"
                onChange={(e) => setStart(Number(e.target.value))}
                className="m3-slider flex-1"
              />
              <button
                type="button"
                aria-label="デッドゾーンを増やす"
                onClick={() => setStart(startVal + 1)}
                className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-surface-low text-on-surface-variant hover:bg-surface-high"
              >
                <PlusIcon />
              </button>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-meta font-medium text-on-surface-variant">
                外側有効範囲 (0..128)
              </span>
              <span className="font-mono text-display font-normal text-on-surface">{endVal}</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="外側範囲を減らす"
                onClick={() => setEnd(endVal - 1)}
                className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-surface-low text-on-surface-variant hover:bg-surface-high"
              >
                <MinusIcon />
              </button>
              <input
                type="range"
                min={0}
                max={128}
                value={endVal}
                aria-label="外側有効範囲"
                onChange={(e) => setEnd(Number(e.target.value))}
                className="m3-slider flex-1"
              />
              <button
                type="button"
                aria-label="外側範囲を増やす"
                onClick={() => setEnd(endVal + 1)}
                className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-surface-low text-on-surface-variant hover:bg-surface-high"
              >
                <PlusIcon />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="divide-y divide-surface-container overflow-hidden rounded-xl border border-surface-highest bg-surface-lowest">
        <div className="bg-surface-low px-5 py-3 text-micro font-semibold text-on-surface-variant">
          軸反転（左右独立）・入替設定 (SpecialRecord bit 0..4, 8, 12)
        </div>
        {toggleFlags.map((opt) => (
          <div key={opt.key} className="flex items-center justify-between gap-4 px-5 py-3">
            <Switch
              id={`stick-${opt.key}`}
              label={opt.label}
              checked={st[opt.key]}
              onCheckedChange={(checked) => onUpdateSticks({ ...st, [opt.key]: checked })}
            />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="px-1 text-micro text-on-surface-variant">
          0x600F 公式 UI 準拠: スティック感度カーブ・キャリブレーションは非搭載です。
        </p>
        {onWrite && (
          <Button
            size="sm"
            loading={writing}
            disabled={writeDisabled}
            disabledReason={writeDisabledReason}
            onClick={onWrite}
          >
            スティック設定を書き込む
          </Button>
        )}
      </div>
    </div>
  );
}
