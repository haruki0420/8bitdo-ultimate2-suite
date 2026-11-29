import { Button, MinusIcon, PlusIcon, Switch } from "../../components";
import type { UiProfile } from "../../data/controller";

export function TriggersSubTab({
  profile,
  onUpdateTriggers,
  onWrite,
  writing = false,
  writeDisabled = false,
  writeDisabledReason,
}: {
  profile: UiProfile;
  onUpdateTriggers: (next: UiProfile["triggers"]) => void;
  onWrite?: () => void;
  writing?: boolean;
  writeDisabled?: boolean;
  writeDisabledReason?: string;
}) {
  const tr = profile.triggers;

  const applyPreset = (kind: "standard" | "switch" | "hair") => {
    if (kind === "standard") {
      onUpdateTriggers({ ...tr, leftStart: 0, leftEnd: 255, rightStart: 0, rightEnd: 255 });
    } else if (kind === "switch") {
      onUpdateTriggers({ ...tr, leftStart: 77, leftEnd: 255, rightStart: 77, rightEnd: 255 });
    } else {
      onUpdateTriggers({ ...tr, leftStart: 5, leftEnd: 150, rightStart: 5, rightEnd: 150 });
    }
  };

  const renderCard = (side: "left" | "right", title: string, startVal: number, endVal: number) => {
    const startPct = Math.round((startVal / 255) * 100);
    const endPct = Math.round((endVal / 255) * 100);
    const isHair = startVal <= 10 && endVal <= 170;
    const setVal = (which: "start" | "end", next: number) => {
      const clamped = Math.max(0, Math.min(255, next));
      const key = (side === "left" ? "left" : "right") + (which === "start" ? "Start" : "End");
      onUpdateTriggers({ ...tr, [key]: clamped });
    };

    return (
      <div className="space-y-4 rounded-xl border border-surface-highest bg-surface-lowest p-5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-lead font-medium text-on-surface">{title}</h3>
            {isHair && (
              <span className="rounded-xs bg-primary-container px-2 py-0.5 text-micro font-semibold text-on-primary-container">
                ヘアトリガー
              </span>
            )}
          </div>
          <span className="font-mono text-meta text-on-surface-variant">
            {startPct}% 〜 {endPct}%
          </span>
        </div>

        <div className="relative h-6 overflow-hidden rounded-full bg-surface-low">
          <div className="absolute inset-y-0 left-0 bg-surface-highest" style={{ width: `${startPct}%` }} />
          <div className="absolute inset-y-0 w-0.5 bg-on-primary-container" style={{ left: `${endPct}%` }} />
        </div>

        <div>
          <div className="mb-1.5 flex justify-between text-meta text-on-surface-variant">
            <span>デッドゾーン（反応開始）</span>
            <span className="font-mono font-semibold text-on-surface">{startVal}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setVal("start", startVal - 5)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-low hover:bg-surface-high"
            >
              <MinusIcon />
            </button>
            <input
              type="range"
              min={0}
              max={255}
              value={startVal}
              aria-label={`${title} デッドゾーン`}
              onChange={(e) => setVal("start", Number(e.target.value))}
              className="m3-slider flex-1"
            />
            <button
              type="button"
              onClick={() => setVal("start", startVal + 5)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-low hover:bg-surface-high"
            >
              <PlusIcon />
            </button>
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex justify-between text-meta text-on-surface-variant">
            <span>最大到達点（有効上限）</span>
            <span className="font-mono font-semibold text-on-surface">{endVal}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setVal("end", endVal - 5)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-low hover:bg-surface-high"
            >
              <MinusIcon />
            </button>
            <input
              type="range"
              min={0}
              max={255}
              value={endVal}
              aria-label={`${title} 最大到達点`}
              onChange={(e) => setVal("end", Number(e.target.value))}
              className="m3-slider flex-1"
            />
            <button
              type="button"
              onClick={() => setVal("end", endVal + 5)}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-low hover:bg-surface-high"
            >
              <PlusIcon />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-highest bg-surface-lowest p-4">
        <div>
          <div className="text-meta font-semibold text-on-surface">範囲・ヘアトリガープリセット</div>
          <div className="mt-0.5 text-micro text-on-surface-variant">
            TriggerRecord (+0xB0) を L2 / R2 一括調整（物理スイッチ TRIG と併用可）
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => applyPreset("standard")}>
            標準 (0〜255)
          </Button>
          <Button variant="secondary" size="sm" onClick={() => applyPreset("switch")}>
            Switch 既定 (77〜255)
          </Button>
          <Button variant="tonal" size="sm" onClick={() => applyPreset("hair")}>
            ヘアトリガー (5〜150)
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {renderCard("left", tr.swapLR ? "L2 トリガー（R2 出力中）" : "L2 トリガー", tr.leftStart, tr.leftEnd)}
        {renderCard("right", tr.swapLR ? "R2 トリガー（L2 出力中）" : "R2 トリガー", tr.rightStart, tr.rightEnd)}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-highest bg-surface-lowest px-5 py-3.5">
        <Switch
          id="trig-swap-lr"
          label="左右トリガー入替 (SpecialRecord bit 7: Swap L2/R2)"
          checked={tr.swapLR}
          onCheckedChange={(checked) => onUpdateTriggers({ ...tr, swapLR: checked })}
        />
        {onWrite && (
          <Button
            size="sm"
            loading={writing}
            disabled={writeDisabled}
            disabledReason={writeDisabledReason}
            onClick={onWrite}
          >
            トリガー設定を書き込む
          </Button>
        )}
      </div>
    </div>
  );
}

export function RumbleSubTab({
  profile,
  onUpdateRumble,
  onWrite,
  writing = false,
  writeDisabled = false,
  writeDisabledReason,
}: {
  profile: UiProfile;
  onUpdateRumble: (next: UiProfile["rumble"]) => void;
  onWrite?: () => void;
  writing?: boolean;
  writeDisabled?: boolean;
  writeDisabledReason?: string;
}) {
  const renderMotor = (side: "left" | "right", label: string, level: number) => (
    <div className="space-y-4 rounded-xl border border-surface-highest bg-surface-lowest p-5">
      <div>
        <h3 className="text-lead font-medium text-on-surface">{label}</h3>
        <p className="mt-0.5 text-meta text-on-surface-variant">
          {level === 0 ? "オフ" : `レベル ${level}（${level * 20} %）`}
        </p>
      </div>
      <div className="grid grid-cols-6 overflow-hidden rounded-full border border-outline">
        {[0, 1, 2, 3, 4, 5].map((lv, idx) => (
          <button
            key={lv}
            type="button"
            onClick={() => onUpdateRumble({ ...profile.rumble, [side]: lv })}
            className={`h-10 cursor-pointer text-meta font-semibold transition-colors ${
              idx < 5 ? "border-r border-outline" : ""
            } ${
              level === lv
                ? "bg-secondary-container text-on-secondary-container"
                : "bg-surface-lowest text-on-surface-variant hover:bg-surface-low"
            }`}
          >
            {lv === 0 ? "切" : lv}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-highest bg-surface-lowest px-5 py-3.5">
        <Switch
          id="rumble-enabled"
          label="本体振動"
          checked={profile.rumble.enabled}
          onCheckedChange={(checked) => onUpdateRumble({ ...profile.rumble, enabled: checked })}
        />
        {onWrite && (
          <Button
            size="sm"
            loading={writing}
            disabled={writeDisabled}
            disabledReason={writeDisabledReason}
            onClick={onWrite}
          >
            振動設定を書き込む
          </Button>
        )}
      </div>
      <div
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${
          profile.rumble.enabled ? "" : "pointer-events-none opacity-50"
        }`}
      >
        {renderMotor("left", "左モーター", profile.rumble.left)}
        {renderMotor("right", "右モーター", profile.rumble.right)}
      </div>
    </div>
  );
}
