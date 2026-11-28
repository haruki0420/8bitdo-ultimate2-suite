import { useState } from "react";

import {
  Banner,
  Button,
  CopyIcon,
  Dialog,
  PencilIcon,
  TabPanel,
  Tabs,
  type TabItem,
} from "../components";
import {
  getSlotFlagMeta,
  makeDefaultButtons,
  roleLabel,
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
  profiles: UiProfile[];
  activeSlotIndex: number;
  curSlot: number;
  onSelectSlot: (idx: number) => void;
  onUpdateProfile: (idx: number, updater: (prev: UiProfile) => UiProfile) => void;
  onCycleProfile: () => void;
  onOpenMacros: () => void;
}

export function SettingsScreen({
  profiles,
  activeSlotIndex,
  curSlot,
  onSelectSlot,
  onUpdateProfile,
  onCycleProfile,
  onOpenMacros,
}: SettingsScreenProps) {
  const [subTab, setSubTab] = useState<SettingsSubTabId>("buttons");
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [actionModal, setActionModal] = useState<"copy" | "delete" | null>(null);

  const profile = profiles[activeSlotIndex] ?? profiles[0];
  if (!profile) return null;

  const flagMeta = getSlotFlagMeta(profile.slotFlag);
  const isCurrentLoaded = curSlot === activeSlotIndex;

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
            公式 6 タブ構成（ボタン・スティック・トリガー・振動・マクロ・RGB）の編集プレビューです。
          </p>
        </div>
        <span className="rounded-xs bg-surface-container px-2.5 py-1 font-mono text-micro text-on-surface-variant">
          0x600F 公式 UI 非搭載: ジャイロ
        </span>
      </div>

      <Banner tone="info" title="P2 読み取り専用プレビュー">
        ここでの編集はローカルの画面プレビューと右レールの差分件数にのみ反映され、実機への書き込み（cmd=0x0001 / Save）は P3〜P5 で実装します。
      </Banner>

      {/* プロファイル選択カード */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {profiles.map((p, idx) => {
          const meta = getSlotFlagMeta(p.slotFlag);
          const selected = idx === activeSlotIndex;
          const loaded = idx === curSlot;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onSelectSlot(idx);
                setEditingName(false);
              }}
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${
                selected
                  ? "border-primary bg-primary-container/35"
                  : "border-surface-highest bg-surface-lowest hover:bg-surface-low"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-ui font-semibold text-on-surface">
                  P{p.id} — {p.name}
                </span>
                {loaded && (
                  <span className="shrink-0 rounded-xs bg-primary px-2 py-0.5 text-micro font-semibold text-on-primary">
                    読込中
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
          );
        })}
      </div>

      {/* プロファイルヘッダ＆ライフサイクル操作 */}
      <div className="rounded-xl border border-surface-highest bg-surface-lowest px-5 py-4 space-y-3">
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
              <span>複製プレビュー</span>
            </Button>
            <Button size="sm" variant="danger" onClick={() => setActionModal("delete")}>
              削除プレビュー
            </Button>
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
            />
          )}

          {subTab === "sticks" && (
            <SticksSubTab
              profile={profile}
              onUpdateSticks={(sticks) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, sticks }))
              }
            />
          )}

          {subTab === "triggers" && (
            <TriggersSubTab
              profile={profile}
              onUpdateTriggers={(triggers) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, triggers }))
              }
            />
          )}

          {subTab === "rumble" && (
            <RumbleSubTab
              profile={profile}
              onUpdateRumble={(rumble) =>
                onUpdateProfile(activeSlotIndex, (prev) => ({ ...prev, rumble }))
              }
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
                    1 ms ステップ編集・共有コード・ライブラリ管理は「マクロ」画面で行えます。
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
            />
          )}
        </TabPanel>
      </div>

      <Dialog
        open={actionModal !== null}
        title={actionModal === "copy" ? "プロファイル複製プレビュー" : "プロファイル削除プレビュー"}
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
              コピー元: P{profile.id} — {profile.name}（P3 実装時に 392 B / 8 B 予約領域を含めて複製します）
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
              を削除するプレビューです（P3 実装時に `slot_flags[{activeSlotIndex}] = 0x00000000` + Save を送信）。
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
              プレビュー上で削除
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
