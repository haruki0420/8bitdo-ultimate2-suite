import { Button, EmptyState, Table } from "../components";
import { getSlotFlagMeta, roleLabel, type UiProfile } from "../data/controller";
import type { DeviceStateDto } from "../lib/connection";

export interface CurrentValuesScreenProps {
  connected: boolean;
  isDemoPreview: boolean;
  deviceState: DeviceStateDto | null;
  profiles: UiProfile[];
  activeSlotIndex: number;
  curSlot: number | null;
  curSlotRaw?: number;
  readingState: boolean;
  onSelectSlot: (idx: number) => void;
  onReadState: () => void;
  onOpenDevices: () => void;
}

export function CurrentValuesScreen({
  connected,
  isDemoPreview,
  deviceState,
  profiles,
  activeSlotIndex,
  curSlot,
  curSlotRaw,
  readingState,
  onSelectSlot,
  onReadState,
  onOpenDevices,
}: CurrentValuesScreenProps) {
  if (!connected && !isDemoPreview) {
    return (
      <div className="space-y-6">
        <h1 className="text-display font-normal tracking-display text-on-surface">現在値</h1>
        <EmptyState
          message="まだ現在値を読み込んでいません。"
          instruction="デバイス画面からコントローラへ接続すると、2768 バイトの設定と各スロット要約を表示します。"
          action={<Button onClick={onOpenDevices}>デバイスを開く</Button>}
        />
      </div>
    );
  }

  if (!isDemoPreview && connected && deviceState === null) {
    return (
      <div className="space-y-6">
        <h1 className="text-display font-normal tracking-display text-on-surface">現在値</h1>
        <EmptyState
          message="コントローラの設定データをまだ読み込めていません。"
          instruction="接続中のコントローラから 2768 バイトの設定を読み込んでください。"
          action={
            <Button onClick={onReadState} loading={readingState}>
              現在値を読み込む
            </Button>
          }
        />
      </div>
    );
  }

  const slot = profiles[activeSlotIndex] ?? profiles[0];
  const dtoSlot = deviceState?.slots[activeSlotIndex];
  const slotFlagsHex = deviceState?.config.slotFlagsHex ?? profiles.map((p) => p.slotFlag);
  const resolvedCurSlotRaw =
    curSlotRaw ?? deviceState?.config.curSlotRaw ?? (curSlot !== null ? curSlot : 4);

  const summaryRows = [
    {
      key: "version",
      item: "ファームウェアバージョン",
      value: deviceState?.version.formatted ?? "v2.00 (0xC8)",
      note: deviceState ? `raw: ${deviceState.version.rawHex}` : "デモプレビュー",
    },
    {
      key: "mode",
      item: "コントローラモード (+0x10)",
      value: deviceState?.config.gamepadModeLabel ?? "Switch (0)",
      note: "GamepadMode",
    },
    {
      key: "curSlot",
      item: "現在のアクティブスロット (+0x12)",
      value:
        curSlot !== null
          ? `スロット ${curSlot + 1} (index=${curSlot})`
          : resolvedCurSlotRaw === 4
            ? "4 (NONE)"
            : `不明 (raw=${resolvedCurSlotRaw})`,
      note: "cur_slot",
    },
    {
      key: "crc",
      item: "構造体 CRC-16 (+0x0C)",
      value: deviceState
        ? `${deviceState.config.crcValid ? "一致" : "不一致"} (0x${deviceState.config.storedCrc.toString(16).toUpperCase()})`
        : "一致 (デモ)",
      note: "ANSI_CRC_16_sh (2768 B)",
    },
  ];

  const mappingRows = dtoSlot
    ? dtoSlot.buttonMappings.map((m) => ({
        key: m.button,
        cells: {
          button: <span className="font-semibold text-on-surface">{m.button}</span>,
          target: (
            <span className={m.isDefault ? "text-on-surface-variant" : "font-semibold text-primary"}>
              {roleLabel(m.targetName, false)}
            </span>
          ),
          raw: `0x${m.targetBits.toString(16).toUpperCase().padStart(8, "0")}`,
          status: m.isDefault ? "既定" : "リマップ",
        },
      }))
    : slot
      ? Object.entries(slot.buttons).map(([btn, role]) => ({
          key: btn,
          cells: {
            button: <span className="font-semibold text-on-surface">{btn}</span>,
            target: <span className="text-on-surface">{roleLabel(role, false)}</span>,
            raw: "—",
            status: btn === role ? "既定" : "変更あり",
          },
        }))
      : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-display font-normal tracking-display text-on-surface">現在値</h1>
          <p className="mt-2 max-w-prose text-body text-on-surface-variant">
            デバイスから読み込んだ 2768 バイト設定と 3 スロット分の要約を読み取り専用で表示します。
          </p>
        </div>
        {!isDemoPreview && connected && (
          <Button variant="secondary" onClick={onReadState} loading={readingState}>
            現在値を再読み込み
          </Button>
        )}
      </div>

      <Table
        ariaLabel="デバイス全体の現在値"
        columns={[
          { key: "item", label: "項目" },
          { key: "value", label: "現在値", mono: true },
          { key: "note", label: "補足", lowPriority: true },
        ]}
        rows={summaryRows.map((r) => ({
          key: r.key,
          cells: {
            item: r.item,
            value: r.value,
            note: r.note,
          },
        }))}
        empty={<span>データがありません。</span>}
      />

      {/* slot_flags 状態カード */}
      <section aria-labelledby="slot-flags-title" className="space-y-3">
        <h2 id="slot-flags-title" className="text-subheading font-medium text-on-surface">
          スロット選択と状態 (slot_flags)
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {profiles.map((p, idx) => {
            const flagHex = slotFlagsHex[idx] ?? p.slotFlag;
            const meta = getSlotFlagMeta(flagHex);
            const selected = idx === activeSlotIndex;
            const isLoaded = curSlot !== null && idx === curSlot;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectSlot(idx)}
                className={`cursor-pointer rounded-xl border p-4 text-left transition-colors ${
                  selected
                    ? "border-primary bg-primary-container/35"
                    : "border-surface-highest bg-surface-lowest hover:bg-surface-low"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ui font-semibold text-on-surface">
                    P{p.id}: {p.name}
                  </span>
                  {isLoaded && (
                    <span className="rounded-xs bg-primary px-2 py-0.5 text-micro font-semibold text-on-primary">
                      アクティブ
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span
                    className={`rounded-xs px-2 py-0.5 font-mono text-micro font-semibold ${
                      meta.tone === "primary"
                        ? "bg-primary-container text-on-primary-container"
                        : meta.tone === "error"
                          ? "bg-error-container text-on-error-container"
                          : "bg-surface-high text-on-surface-variant"
                    }`}
                  >
                    {flagHex} ({meta.label})
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {slot && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-surface-highest bg-surface-lowest p-5 space-y-2">
            <h3 className="text-subheading font-medium text-on-surface">
              スティック / トリガー / 振動（P{slot.id}）
            </h3>
            <dl className="divide-y divide-surface-container text-meta">
              <div className="flex justify-between py-2">
                <dt className="text-on-surface-variant">左スティック範囲</dt>
                <dd className="font-mono font-semibold text-on-surface">
                  内側 {slot.sticks.leftStart} / 外側 {slot.sticks.leftEnd}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-on-surface-variant">右スティック範囲</dt>
                <dd className="font-mono font-semibold text-on-surface">
                  内側 {slot.sticks.rightStart} / 外側 {slot.sticks.rightEnd}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-on-surface-variant">L2 / R2 トリガー範囲</dt>
                <dd className="font-mono font-semibold text-on-surface">
                  L {slot.triggers.leftStart}〜{slot.triggers.leftEnd} / R {slot.triggers.rightStart}〜{slot.triggers.rightEnd}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-on-surface-variant">振動レベル (0..5)</dt>
                <dd className="font-mono font-semibold text-on-surface">
                  {slot.rumble.enabled ? `L=${slot.rumble.left} / R=${slot.rumble.right}` : "オフ"}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-on-surface-variant">RGB カテゴリ</dt>
                <dd className="font-mono font-semibold text-on-surface">
                  {slot.led.category === "custom" ? "カスタム (24 LED)" : `デフォルト (${slot.led.defaultPreset})`}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-surface-highest bg-surface-lowest p-5 space-y-2">
            <h3 className="text-subheading font-medium text-on-surface">
              マクロ概要 M1..M4（P{slot.id}）
            </h3>
            <dl className="divide-y divide-surface-container text-meta">
              {slot.macros.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 py-2">
                  <dt className="font-medium text-on-surface">
                    M{m.id}: {m.name}
                  </dt>
                  <dd className="font-mono text-on-surface-variant">
                    {m.steps.length} ステップ / 起動 {roleLabel(m.trigger, true)} / 間隔 {m.intervalMs} ms
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      <section aria-labelledby="current-buttons-title" className="space-y-3">
        <h2 id="current-buttons-title" className="text-subheading font-medium text-on-surface">
          22 ボタンマッピング（P{slot?.id ?? 1}）
        </h2>
        <Table
          ariaLabel="ボタンマッピング現在値"
          columns={[
            { key: "button", label: "物理ボタン" },
            { key: "target", label: "割り当て" },
            { key: "raw", label: "KeyMap", mono: true, lowPriority: true },
            { key: "status", label: "状態" },
          ]}
          rows={mappingRows}
          empty={<span>ボタン情報はありません。</span>}
        />
      </section>
    </div>
  );
}
