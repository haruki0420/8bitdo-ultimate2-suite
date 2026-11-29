import { useState } from "react";

import {
  Button,
  CopyIcon,
  Dialog,
  EmptyState,
  PencilIcon,
  TabPanel,
  Tabs,
  type TabItem,
} from "../components";
import {
  getSlotFlagMeta,
  makeDefaultButtons,
  roleLabel,
  type ConfigWriteSection,
  type UiProfile,
} from "../data/controller";
import { ButtonsSubTab } from "./settings/ButtonsSubTab";
import { RgbSubTab } from "./settings/RgbSubTab";
import { SticksSubTab } from "./settings/SticksSubTab";
import { RumbleSubTab, TriggersSubTab } from "./settings/TriggersRumbleSubTab";

type SettingsSubTabId = "buttons" | "sticks" | "triggers" | "rumble" | "macros" | "rgb";

/** 公式 6 タブ構成（0x600F はジャイロタブ非搭載）。 */
const SUB_TABS: readonly TabItem[] = [
  { id: "buttons", label: "ボタン", panelId: "panel-buttons" },
  { id: "sticks", label: "スティック", panelId: "panel-sticks" },
  { id: "triggers", label: "トリガー", panelId: "panel-triggers" },
  { id: "rumble", label: "振動", panelId: "panel-rumble" },
  { id: "macros", label: "マクロ", panelId: "panel-macros" },
  { id: "rgb", label: "RGB", panelId: "panel-rgb" },
];

export interface SettingsScreenProps {
  connected?: boolean;
  isDemoPreview?: boolean;
  hasDeviceState?: boolean;
  readingState?: boolean;
  writing?: boolean;
  switchingSlot?: number | null;
  recording?: boolean;
  profiles: UiProfile[];
  activeSlotIndex: number;
  curSlot: number | null;
  onSelectSlot: (idx: number) => void;
  onUpdateProfile: (idx: number, updater: (prev: UiProfile) => UiProfile) => void;
  onCycleProfile: () => void;
  onOpenMacros: () => void;
  onSwitchProfile?: (idx: number) => void;
  onWriteConfig?: (slotIndex: number, section: ConfigWriteSection) => void;
  onReadState?: () => void;
}

export function SettingsScreen({
  connected = true,
  isDemoPreview = true,
  hasDeviceState = true,
  readingState = false,
  writing = false,
  switchingSlot = null,
  recording = false,
  profiles,
  activeSlotIndex,
  curSlot,
  onSelectSlot,
  onUpdateProfile,
  onCycleProfile,
  onOpenMacros,
  onSwitchProfile,
  onWriteConfig,
  onReadState,
}: SettingsScreenProps) {
  const [subTab, setSubTab] = useState<SettingsSubTabId>("buttons");
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [actionModal, setActionModal] = useState<"copy" | "delete" | null>(null);

  if (!isDemoPreview && connected && !hasDeviceState) {
    return (
      <div className="space-y-6">
        <h1 className="text-display font-normal tracking-display text-on-surface">設定</h1>
        <EmptyState
          message="コントローラの設定データをまだ読み込めていません。"
          instruction="接続中のコントローラから 2768 バイトの設定を読み込んでから編集してください。"
          action={
            onReadState ? (
              <Button onClick={onReadState} loading={readingState}>
                現在値を読み込む
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const profile = profiles[activeSlotIndex] ?? profiles[0];
  if (!profile) return null;

  const flagMeta = getSlotFlagMeta(profile.slotFlag);
  const isCurrentLoaded = curSlot !== null && curSlot === activeSlotIndex;
  const writeDisabled = (!isDemoPreview && !connected) || recording || writing;
  const writeDisabledReason = !isDemoPreview && !connected
    ? "先にコントローラへ接続してください。"
    : recording
      ? "記録中は書き込めません。先に「記録を停止」を押してください。"
      : undefined;

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, name: trimmed.slice(0, 16) }));
    }
    setEditingName(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-display font-normal tracking-display text-on-surface">設定</h1>
          <p className="mt-1 text-body text-on-surface-variant">
            公式 6 タブ構成（ボタン・スティック・トリガー・振動・マクロ・RGB）を編集してコントローラへ書き込みます。
          </p>
        </div>
        <span className="rounded-xs bg-surface-container px-2.5 py-1 font-mono text-micro text-on-surface-variant">
          0x600F 公式 UI 非搭載: ジャイロ
        </span>
      </div>

      {/* プロファイル選択カード */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {profiles.map((p, idx) => {
          const meta = getSlotFlagMeta(p.slotFlag);
          const selected = idx === activeSlotIndex;
          const loaded = curSlot !== null && idx === curSlot;
          return (
            <div
              key={p.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                selected
                  ? "border-primary bg-primary-container/35"
                  : "border-surface-highest bg-surface-lowest hover:bg-surface-low"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectSlot(idx);
                  setEditingName(false);
                }}
                className="w-full cursor-pointer text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-ui font-semibold text-on-surface">
                    P{p.id} — {p.name}
                  </span>
                  {loaded && (
                    <span className="shrink-0 rounded-xs bg-primary px-2 py-0.5 text-micro font-semibold text-on-primary">
                      読み込み中
                    </span>
                  )}
                </div>
                <div className="mt-2">
                  <span
                    className={`rounded-xs px-2 py-0.5 font-mono text-micro font-semibold ${
                      meta.tone === "primary"
                        ? "bg-primary-container text-on-primary-container"
                        : meta.tone === "error"
                          ? "bg-error-container text-on-error-container"
                          : "bg-surface-high text-on-surface-variant"
                    }`}
                  >
                    {p.slotFlag} ({meta.label})
                  </span>
                </div>
              </button>
              {onSwitchProfile && (
                <div className="mt-3 flex justify-end">
                  <Button
                    size="sm"
                    variant={loaded ? "tonal" : "secondary"}
                    loading={switchingSlot === idx}
                    disabled={
                      (!isDemoPreview && !connected) ||
                      recording ||
                      writing ||
                      switchingSlot !== null ||
                      loaded
                    }
                    onClick={() => onSwitchProfile(idx)}
                  >
                    {loaded ? "アクティブ中" : `P${p.id} へ切り替え`}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* プロファイルヘッダ＆ライフサイクル操作 */}
      <div className="space-y-3 rounded-xl border border-surface-highest bg-surface-lowest px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {editingName ? (
              <input
                type="text"
                maxLength={16}
                value={draftName}
                autoFocus
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitName();
                  if (e.key === "Escape") setEditingName(false);
                }}
                className="rounded-sm border-2 border-primary bg-surface-low px-3 py-1 text-lead font-medium text-on-surface outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftName(profile.name);
                  setEditingName(true);
                }}
                className="flex cursor-pointer items-center gap-2 text-heading font-medium text-on-surface hover:text-primary"
              >
                <span>
                  プロファイル {profile.id} — {profile.name}
                </span>
                <PencilIcon />
              </button>
            )}
            <span
              className={`rounded-xs px-2 py-0.5 font-mono text-micro font-semibold ${
                flagMeta.tone === "primary"
                  ? "bg-primary-container text-on-primary-container"
                  : flagMeta.tone === "error"
                    ? "bg-error-container text-on-error-container"
                    : "bg-surface-high text-on-surface-variant"
              }`}
            >
              {profile.slotFlag} ({flagMeta.label})
            </span>
            {isCurrentLoaded && (
              <span className="rounded-xs bg-primary px-2 py-0.5 text-micro font-semibold text-on-primary">
                アクティブ
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setDraftName(profile.name);
                setEditingName(true);
              }}
            >
              名前変更
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setActionModal("copy")}>
              <CopyIcon />
              <span>複製</span>
            </Button>
            <Button size="sm" variant="danger" onClick={() => setActionModal("delete")}>
              削除
            </Button>
            {onWriteConfig && (
              <Button
                size="sm"
                loading={writing}
                disabled={writeDisabled}
                disabledReason={writeDisabledReason}
                onClick={() => onWriteConfig(activeSlotIndex, "all")}
              >
                プロファイルを書き込む
              </Button>
            )}
          </div>
        </div>

        <Tabs
          ariaLabel="設定サブタブ"
          items={SUB_TABS}
          selectedId={subTab}
          onChange={(id) => setSubTab(id as SettingsSubTabId)}
        />

        <TabPanel id={`panel-${subTab}`} labelledBy={`tab-${subTab}`}>
          {subTab === "buttons" && (
            <ButtonsSubTab
              profile={profile}
              activeSlotIndex={activeSlotIndex}
              onUpdateButton={(btnId, role) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({
                  ...prev,
                  buttons: { ...prev.buttons, [btnId]: role },
                }))
              }
              onResetButtons={() =>
                onUpdateProfile(activeSlotIndex, (prev) => ({
                  ...prev,
                  buttons: makeDefaultButtons(),
                }))
              }
              onCycleProfile={onCycleProfile}
              onWrite={onWriteConfig ? () => onWriteConfig(activeSlotIndex, "buttons") : undefined}
              writing={writing}
              writeDisabled={writeDisabled}
              writeDisabledReason={writeDisabledReason}
            />
          )}

          {subTab === "sticks" && (
            <SticksSubTab
              profile={profile}
              onUpdateSticks={(sticks) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, sticks }))
              }
              onWrite={onWriteConfig ? () => onWriteConfig(activeSlotIndex, "sticks") : undefined}
              writing={writing}
              writeDisabled={writeDisabled}
              writeDisabledReason={writeDisabledReason}
            />
          )}

          {subTab === "triggers" && (
            <TriggersSubTab
              profile={profile}
              onUpdateTriggers={(triggers) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, triggers }))
              }
              onWrite={onWriteConfig ? () => onWriteConfig(activeSlotIndex, "triggers") : undefined}
              writing={writing}
              writeDisabled={writeDisabled}
              writeDisabledReason={writeDisabledReason}
            />
          )}

          {subTab === "rumble" && (
            <RumbleSubTab
              profile={profile}
              onUpdateRumble={(rumble) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, rumble }))
              }
              onWrite={onWriteConfig ? () => onWriteConfig(activeSlotIndex, "rumble") : undefined}
              writing={writing}
              writeDisabled={writeDisabled}
              writeDisabledReason={writeDisabledReason}
            />
          )}

          {subTab === "macros" && (
            <div className="space-y-4 rounded-xl border border-surface-highest bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-subheading font-medium text-on-surface">
                    P{profile.id} マクロ一覧（M1〜M4）
                  </h2>
                  <p className="mt-0.5 text-meta text-on-surface-variant">
                    1 ms ステップ編集・20 ms 入力記録・JSON/TOML 入出力は「マクロ」画面で行えます。
                  </p>
                </div>
                <Button variant="tonal" size="sm" onClick={onOpenMacros}>
                  マクロ画面を開く
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {profile.macros.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-md border border-surface-highest bg-surface-lowest px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ui font-semibold text-on-surface">
                        M{m.id}: {m.name}
                      </span>
                      <span className="font-mono text-micro text-primary">
                        {m.steps.length} ステップ
                      </span>
                    </div>
                    <p className="mt-1 text-micro text-on-surface-variant">
                      起動: {roleLabel(m.trigger, false)} / 均一間隔 {m.uniformIntervalMs} ms
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "rgb" && (
            <RgbSubTab
              profile={profile}
              onUpdateLed={(led) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, led }))
              }
              onWrite={onWriteConfig ? () => onWriteConfig(activeSlotIndex, "led") : undefined}
              writing={writing}
              writeDisabled={writeDisabled}
              writeDisabledReason={writeDisabledReason}
            />
          )}
        </TabPanel>
      </div>

      <Dialog
        open={actionModal !== null}
        title={actionModal === "copy" ? "プロファイル複製" : "プロファイル削除"}
        onClose={() => setActionModal(null)}
        footer={
          <Button variant="secondary" size="sm" onClick={() => setActionModal(null)}>
            閉じる
          </Button>
        }
      >
        {actionModal === "copy" ? (
          <div className="space-y-2.5">
            <p className="text-meta text-on-surface-variant">
              コピー元: P{profile.id} — {profile.name} の内容をローカル編集へ複製します。
            </p>
            {profiles.map((dst, idx) => {
              const isSelf = idx === activeSlotIndex;
              return (
                <button
                  key={dst.id}
                  type="button"
                  disabled={isSelf}
                  onClick={() => {
                    const cloned = JSON.parse(JSON.stringify(profile)) as UiProfile;
                    cloned.id = dst.id;
                    cloned.slotFlag = "0x20200911";
                    cloned.name = `${profile.name.slice(0, 12)} コピー`;
                    onUpdateProfile(idx, () => cloned);
                    onSelectSlot(idx);
                    setActionModal(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-md border px-4 py-3 text-left ${
                    isSelf
                      ? "cursor-not-allowed border-transparent bg-surface-container opacity-50"
                      : "cursor-pointer border-surface-highest bg-surface-lowest hover:border-primary"
                  }`}
                >
                  <span className="text-ui font-semibold text-on-surface">
                    P{dst.id} — {dst.name}
                  </span>
                  {!isSelf && <span className="text-meta font-semibold text-primary">ここへ複製</span>}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3 text-meta">
            <p>
              <strong>
                P{profile.id} — {profile.name}
              </strong>{" "}
              のローカル編集内容を初期状態（slot_flags[{activeSlotIndex}] = 0x00000000）へリセットします。
            </p>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onUpdateProfile(activeSlotIndex, (prev) => ({
                  ...prev,
                  slotFlag: "0x00000000",
                  name: `スロット ${prev.id}`,
                  buttons: makeDefaultButtons(),
                }));
                setActionModal(null);
              }}
            >
              編集内容をリセット
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
