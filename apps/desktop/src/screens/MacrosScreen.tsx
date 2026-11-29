import { useRef, useState, type ChangeEvent } from "react";

import {
  Banner,
  Button,
  CopyIcon,
  Dialog,
  EmptyState,
  Field,
  PlusIcon,
  Switch,
  TrashIcon,
} from "../components";
import {
  MACRO_BUTTONS,
  decodeMacroShareCode,
  encodeMacroShareCode,
  macroStepDtosToUi,
  normalizeWireRole,
  roleLabel,
  serializeMacroToml,
  type UiMacro,
  type UiMacroStep,
  type UiProfile,
} from "../data/controller";
import type { MacroLibraryItem } from "../data/demo-state";
import { cn } from "../lib/cn";
import type { MacroImportDto, RecordingStatusEvent } from "../lib/connection";

export interface MacrosScreenProps {
  connected?: boolean;
  isDemoPreview?: boolean;
  hasDeviceState?: boolean;
  readingState?: boolean;
  writing?: boolean;
  recording?: boolean;
  recordingStatus?: RecordingStatusEvent | null;
  profiles: UiProfile[];
  activeSlotIndex: number;
  onSelectSlot: (idx: number) => void;
  onUpdateProfile: (idx: number, updater: (prev: UiProfile) => UiProfile) => void;
  library: MacroLibraryItem[];
  onSaveToLibrary: (macro: UiMacro) => void;
  onDeleteFromLibrary: (id: string) => void;
  onNotify: (tone: "success" | "warning" | "danger", title: string, meta?: string) => void;
  onStartRecording?: () => void;
  onStopRecording?: (slotIndex: number, macroIndex: number) => void;
  onWriteMacro?: (slotIndex: number, macroIndex: number, macro: UiMacro) => void;
  onImportMacroText?: (text: string) => Promise<MacroImportDto>;
  onExportMacroFormat?: (format: "json" | "toml", macro: UiMacro) => Promise<string>;
  onReadState?: () => void;
}

const TRIGGER_OPTIONS = ["none", "PL", "PR", "L4", "R4", "L3", "R3"] as const;
const MAX_IMPORT_FILE_BYTES = 256 * 1024;

type ShareFormat = "share" | "json" | "toml";

function cloneSteps(steps: readonly UiMacroStep[]): UiMacroStep[] {
  return steps.map((s) => ({ ...s, keys: [...s.keys] }));
}

function clampByte(rawValue: string, fallback: number): number {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(255, Math.round(parsed)));
}

function triggerBlobDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function MacrosScreen({
  connected = true,
  isDemoPreview = true,
  hasDeviceState = true,
  readingState = false,
  writing = false,
  recording = false,
  recordingStatus = null,
  profiles,
  activeSlotIndex,
  onSelectSlot,
  onUpdateProfile,
  library,
  onSaveToLibrary,
  onDeleteFromLibrary,
  onNotify,
  onStartRecording,
  onStopRecording,
  onWriteMacro,
  onImportMacroText,
  onExportMacroFormat,
  onReadState,
}: MacrosScreenProps) {
  const [activeMacroIdx, setActiveMacroIdx] = useState(0);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareFormat, setShareFormat] = useState<ShareFormat>("share");
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isDemoPreview && connected && !hasDeviceState) {
    return (
      <div className="space-y-6">
        <h1 className="text-display font-normal tracking-display text-on-surface">マクロ</h1>
        <EmptyState
          message="コントローラの設定データをまだ読み込めていません。"
          instruction="接続中のコントローラから 2768 バイトの設定とマクロを読み込んでから編集してください。"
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

  const macros = profile.macros;
  const macro = macros[activeMacroIdx] ?? macros[0];
  if (!macro) return null;

  const isEmptyDeviceSlot =
    !isDemoPreview &&
    connected &&
    (macro.maxStepsFromDevice === 0 || macro.maxStepsFromDevice === 0xffff);
  const writeDisabled = (!isDemoPreview && !connected) || recording || writing || isEmptyDeviceSlot;
  const writeDisabledReason = !isDemoPreview && !connected
    ? "先にコントローラへ接続してください。"
    : recording
      ? "記録中は書き込めません。先に「記録を停止」を押してください。"
      : isEmptyDeviceSlot
        ? "空枠への新規作成は未対応です。"
        : undefined;

  const updateMacro = (updater: (prev: UiMacro) => UiMacro) => {
    onUpdateProfile(activeSlotIndex, (prev) => ({
      ...prev,
      macros: prev.macros.map((m, idx) => (idx === activeMacroIdx ? updater(m) : m)),
    }));
  };

  const totalDurationMs = macro.steps.reduce((sum, s) => sum + s.ms, 0);

  const addStep = (waitOnly = false) => {
    updateMacro((prev) => {
      if (prev.steps.length >= 200) return prev;
      const ms = waitOnly ? 100 : prev.useUniformInterval ? prev.uniformIntervalMs : 50;
      return {
        ...prev,
        steps: [
          ...prev.steps,
          { ms, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
        ],
      };
    });
  };

  const removeStep = (stepIndex: number) => {
    updateMacro((prev) => {
      if (prev.steps.length <= 1) return prev;
      return {
        ...prev,
        steps: prev.steps.filter((_, idx) => idx !== stepIndex),
      };
    });
  };

  const updateStepMs = (stepIndex: number, rawValue: string) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(1, Math.min(65535, Math.round(parsed)));
    updateMacro((prev) => ({
      ...prev,
      steps: prev.steps.map((s, idx) => (idx === stepIndex ? { ...s, ms: clamped } : s)),
    }));
  };

  const updateStepAxis = (
    stepIndex: number,
    field: "lx" | "ly" | "rx" | "ry" | "lt" | "rt",
    rawValue: string,
  ) => {
    updateMacro((prev) => ({
      ...prev,
      steps: prev.steps.map((s, idx) =>
        idx === stepIndex ? { ...s, [field]: clampByte(rawValue, s[field]) } : s,
      ),
    }));
  };

  const toggleStepKey = (stepIndex: number, keyName: string) => {
    updateMacro((prev) => ({
      ...prev,
      steps: prev.steps.map((s, idx) => {
        if (idx !== stepIndex) return s;
        const exists = s.keys.includes(keyName);
        return {
          ...s,
          keys: exists ? s.keys.filter((k) => k !== keyName) : [...s.keys, keyName],
        };
      }),
    }));
  };

  const applyUniformInterval = () => {
    const ms = Math.max(1, Math.min(65535, macro.uniformIntervalMs));
    updateMacro((prev) => ({
      ...prev,
      steps: prev.steps.map((s) => ({ ...s, ms })),
    }));
    onNotify("success", `全 ${macro.steps.length} ステップを ${ms} ms に揃えました`);
  };

  const shareText =
    shareFormat === "share"
      ? encodeMacroShareCode(macro)
      : shareFormat === "json"
        ? JSON.stringify(
            {
              name: macro.name,
              cycles: macro.cycles,
              intervalMs: macro.intervalMs,
              steps: macro.steps,
            },
            null,
            2,
          )
        : serializeMacroToml(macro);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      onNotify("success", "出力テキストをコピーしました");
    } catch {
      onNotify("warning", "クリップボードへコピーできませんでした", "表示されたテキストを手動で選択してください");
    }
  };

  const applyImportedText = async (rawText: string): Promise<boolean> => {
    if (onImportMacroText && !isDemoPreview) {
      try {
        const dto = await onImportMacroText(rawText);
        updateMacro((prev) => ({
          ...prev,
          name: dto.name,
          cycles: dto.cyclesNum,
          intervalMs: dto.intervalMs,
          trigger:
            dto.triggerName === "None" || dto.triggerName === "0xFFFFFFFF"
              ? "none"
              : normalizeWireRole(dto.triggerName, ""),
          steps: macroStepDtosToUi(dto.steps),
        }));
        onNotify("success", `M${macro.id} へ「${dto.name}」を取り込みました`);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setImportError(msg);
        onNotify("danger", "マクロの取り込みに失敗しました", msg);
        return false;
      }
    }

    const res = decodeMacroShareCode(rawText);
    if (!res.ok) {
      setImportError(res.error);
      onNotify("danger", "マクロの取り込みに失敗しました", res.error);
      return false;
    }
    updateMacro((prev) => ({
      ...prev,
      name: res.macro.name,
      cycles: res.macro.cycles,
      intervalMs: res.macro.intervalMs,
      steps: cloneSteps(res.macro.steps),
    }));
    onNotify("success", `M${macro.id} へ「${res.macro.name}」を取り込みました`);
    return true;
  };

  const handleImport = async () => {
    const ok = await applyImportedText(importText);
    if (ok) {
      setImportError(null);
      setImportText("");
      setShareOpen(false);
    }
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      const msg = "ファイルサイズが大きすぎます（上限 256 KiB）。";
      setImportError(msg);
      onNotify("danger", "マクロの取り込みに失敗しました", msg);
      return;
    }
    const text = await file.text();
    await applyImportedText(text);
  };

  const handleDownloadExport = async (format: "json" | "toml") => {
    try {
      const content =
        onExportMacroFormat && !isDemoPreview
          ? await onExportMacroFormat(format, macro)
          : format === "json"
            ? JSON.stringify(
                {
                  name: macro.name,
                  cycles_num: macro.cycles,
                  interval_ms: macro.intervalMs,
                  steps: macro.steps,
                },
                null,
                2,
              )
            : serializeMacroToml(macro);
      const safeName = (macro.name || `macro-${macro.id}`).replace(/[^a-zA-Z0-9_-]+/g, "_");
      triggerBlobDownload(
        `${safeName}.${format}`,
        content,
        format === "json" ? "application/json" : "application/toml",
      );
      onNotify("success", `${format.toUpperCase()} ファイルを保存しました`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify("danger", "ファイル出力に失敗しました", msg);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-display font-normal tracking-display text-on-surface">マクロ</h1>
          <p className="mt-1 text-body text-on-surface-variant">
            スロット M1〜M4 の 1 ms 解像度・10 バイトステップ（ボタン 16 種＋8-bit アナログ）、20 ms 入力記録、JSON / TOML 入出力を管理します。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {profiles.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectSlot(idx)}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1 text-meta font-semibold transition-colors",
                idx === activeSlotIndex
                  ? "border-primary bg-primary text-on-primary"
                  : "border-outline-variant bg-surface-lowest text-on-surface hover:bg-surface-low",
              )}
            >
              P{p.id}: {p.name}
            </button>
          ))}
        </div>
      </div>

      {/* M1〜M4 スロット切替 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {macros.map((m, idx) => {
          const selected = idx === activeMacroIdx;
          const msSum = m.steps.reduce((acc, s) => acc + s.ms, 0);
          const empty =
            !isDemoPreview &&
            connected &&
            (m.maxStepsFromDevice === 0 || m.maxStepsFromDevice === 0xffff);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveMacroIdx(idx)}
              className={cn(
                "cursor-pointer rounded-xl border p-3.5 text-left transition-colors",
                selected
                  ? "border-primary bg-primary-container/35"
                  : "border-surface-highest bg-surface-lowest hover:bg-surface-low",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-meta font-semibold text-primary">M{m.id}</span>
                <span className="rounded-xs bg-surface-container px-2 py-0.5 font-mono text-micro text-on-surface-variant">
                  {empty ? "空枠" : `起動: ${m.trigger === "none" ? "なし" : roleLabel(m.trigger, true)}`}
                </span>
              </div>
              <p className="mt-1 truncate text-ui font-semibold text-on-surface">{m.name}</p>
              <p className="mt-0.5 font-mono text-micro text-on-surface-variant">
                {m.steps.length} ステップ / {msSum} ms
              </p>
            </button>
          );
        })}
      </div>

      {isEmptyDeviceSlot && (
        <Banner tone="warning" title="空枠への新規作成は未対応です">
          P{profile.id} M{macro.id} はコントローラ上で未登録（空枠）のため書き込めません。既存のマクロ枠を選択してください。
        </Banner>
      )}

      {/* メタデータ＋均一間隔＋操作バー */}
      <section className="space-y-4 rounded-xl border border-surface-highest bg-surface-lowest p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-heading font-medium text-on-surface">
              M{macro.id}: {macro.name}
            </h2>
            <p className="font-mono text-micro text-on-surface-variant">
              合計 {totalDurationMs} ms / {macro.steps.length} ステップ（Flash 最大 200 ステップ・10 B/ステップ）
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {recording ? (
              <>
                <span className="rounded-xs bg-error-container px-2.5 py-1 font-mono text-micro font-semibold text-on-error-container">
                  記録中: {recordingStatus?.steps ?? 0} ステップ / {recordingStatus?.totalMs ?? 0} ms
                </span>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => onStopRecording?.(activeSlotIndex, activeMacroIdx)}
                >
                  記録を停止
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled={(!isDemoPreview && !connected) || writing || !onStartRecording}
                disabledReason={
                  !isDemoPreview && !connected
                    ? "先にコントローラへ接続してください。"
                    : undefined
                }
                onClick={() => onStartRecording?.()}
              >
                記録を開始
              </Button>
            )}

            <Button
              variant="tonal"
              size="sm"
              onClick={() => {
                onSaveToLibrary(macro);
                onNotify("success", `「${macro.name}」をローカルライブラリに保存しました`);
              }}
            >
              ライブラリへ保存
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              ファイルから読み込む
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.toml,.txt"
              aria-label="マクロファイルを選択"
              onChange={handleFileSelected}
              className="hidden"
            />
            <Button variant="secondary" size="sm" onClick={() => handleDownloadExport("json")}>
              JSON 保存
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleDownloadExport("toml")}>
              TOML 保存
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setImportError(null);
                setShareOpen(true);
              }}
            >
              <CopyIcon />
              共有・JSON/TOML
            </Button>
            {onWriteMacro && (
              <Button
                size="sm"
                loading={writing}
                disabled={writeDisabled}
                disabledReason={writeDisabledReason}
                onClick={() => onWriteMacro(activeSlotIndex, activeMacroIdx, macro)}
              >
                コントローラへ書き込む
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            id="macro-name-input"
            label="マクロ名（最大 16 文字）"
            value={macro.name}
            maxLength={16}
            onChange={(e) => {
              const name = e.target.value.slice(0, 16);
              updateMacro((prev) => ({ ...prev, name }));
            }}
          />
          <Field
            id="macro-cycles-input"
            label="繰り返し回数（0=無限）"
            type="number"
            min={0}
            max={255}
            value={String(macro.cycles)}
            onChange={(e) => {
              const n = Math.max(0, Math.min(255, Math.round(Number(e.target.value) || 0)));
              updateMacro((prev) => ({ ...prev, cycles: n }));
            }}
          />
          <Field
            id="macro-interval-input"
            label="周回間隔 (ms)"
            type="number"
            min={0}
            max={65535}
            value={String(macro.intervalMs)}
            onChange={(e) => {
              const n = Math.max(0, Math.min(65535, Math.round(Number(e.target.value) || 0)));
              updateMacro((prev) => ({ ...prev, intervalMs: n }));
            }}
          />
          <div className="flex flex-col gap-1">
            <span className="font-mono text-micro font-semibold text-on-surface-variant">
              起動ボタン
            </span>
            <Button
              variant="secondary"
              onClick={() => setTriggerModalOpen(true)}
              className="justify-between"
            >
              <span>{macro.trigger === "none" ? "未割り当て" : roleLabel(macro.trigger)}</span>
              <span className="font-mono text-micro text-on-surface-variant">変更</span>
            </Button>
          </div>
        </div>

        {/* 均一間隔コントロール */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-outline-variant bg-surface-low px-4 py-3">
          <Switch
            id="macro-uniform-interval"
            label="均一間隔モード"
            checked={macro.useUniformInterval}
            onCheckedChange={(checked) =>
              updateMacro((prev) => ({ ...prev, useUniformInterval: checked }))
            }
          />
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="macro-uniform-ms"
              className="font-mono text-meta text-on-surface-variant"
            >
              間隔 (ms)
            </label>
            <input
              id="macro-uniform-ms"
              type="number"
              min={1}
              max={65535}
              value={macro.uniformIntervalMs}
              onChange={(e) => {
                const v = Math.max(1, Math.min(65535, Math.round(Number(e.target.value) || 30)));
                updateMacro((prev) => ({ ...prev, uniformIntervalMs: v }));
              }}
              className="h-control-sm w-24 rounded-md border border-outline-variant bg-surface-lowest px-3 font-mono text-meta text-on-surface"
            />
            <Button variant="tonal" size="sm" onClick={applyUniformInterval}>
              全ステップへ適用
            </Button>
          </div>
        </div>

        {/* ステップ一覧 */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-subheading font-medium text-on-surface">ステップタイムライン</h3>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => addStep(true)}
                disabled={macro.steps.length >= 200}
              >
                <PlusIcon />
                待機追加
              </Button>
              <Button
                size="sm"
                onClick={() => addStep(false)}
                disabled={macro.steps.length >= 200}
              >
                <PlusIcon />
                ステップ追加
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            {macro.steps.map((step, idx) => (
              <div
                key={`step-${idx}`}
                className="rounded-lg border border-surface-highest bg-surface-low p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-meta font-semibold text-primary">
                      #{idx + 1}
                    </span>
                    <label className="flex items-center gap-1.5 font-mono text-meta text-on-surface">
                      <span>時間</span>
                      <input
                        aria-label={`ステップ ${idx + 1} の時間 (ms)`}
                        type="number"
                        min={1}
                        max={65535}
                        value={step.ms}
                        onChange={(e) => updateStepMs(idx, e.target.value)}
                        className="h-control-sm w-24 rounded-md border border-outline-variant bg-surface-lowest px-2.5 font-mono text-meta text-on-surface"
                      />
                      <span>ms</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-micro text-on-surface-variant">
                      {(
                        [
                          ["lx", "LX"],
                          ["ly", "LY"],
                          ["rx", "RX"],
                          ["ry", "RY"],
                          ["lt", "LT"],
                          ["rt", "RT"],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="inline-flex items-center gap-1">
                          <span>{label}</span>
                          <input
                            aria-label={`ステップ ${idx + 1} の ${label}`}
                            type="number"
                            min={0}
                            max={255}
                            value={step[field]}
                            onChange={(e) => updateStepAxis(idx, field, e.target.value)}
                            className="h-control-sm w-16 rounded-xs border border-outline-variant bg-surface-lowest px-1.5 font-mono text-micro text-on-surface"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => removeStep(idx)}
                    disabled={macro.steps.length <= 1}
                    aria-label={`ステップ ${idx + 1} を削除`}
                  >
                    <TrashIcon />
                    削除
                  </Button>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {MACRO_BUTTONS.map((btnKey) => {
                    const active = step.keys.includes(btnKey);
                    return (
                      <button
                        key={btnKey}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleStepKey(idx, btnKey)}
                        className={cn(
                          "cursor-pointer rounded-xs border px-2 py-0.5 font-mono text-micro font-semibold transition-colors",
                          active
                            ? "border-primary bg-primary text-on-primary"
                            : "border-outline-variant bg-surface-lowest text-on-surface-variant hover:border-primary",
                        )}
                      >
                        {roleLabel(btnKey, true)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ローカルライブラリ */}
      <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
        <h2 className="text-heading font-medium text-on-surface">ローカルマクロライブラリ</h2>
        <p className="mt-1 text-meta text-on-surface-variant">
          現在のセッション内で保持しているテンプレート・保存済みマクロです。
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {library.map((item) => {
            const totalMs = item.steps.reduce((acc, s) => acc + s.ms, 0);
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-low px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-ui font-semibold text-on-surface">{item.name}</p>
                  <p className="font-mono text-micro text-on-surface-variant">
                    {item.steps.length} ステップ / {totalMs} ms / 繰り返し {item.cycles}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={() => {
                      updateMacro((prev) => ({
                        ...prev,
                        name: item.name,
                        cycles: item.cycles,
                        intervalMs: item.intervalMs,
                        steps: cloneSteps(item.steps),
                      }));
                      onNotify("success", `「${item.name}」を M${macro.id} に読み込みました`);
                    }}
                  >
                    M{macro.id} へ読み込み
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onDeleteFromLibrary(item.id)}
                    aria-label={`${item.name} をライブラリから削除`}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 起動ボタン選択ダイアログ */}
      <Dialog
        open={triggerModalOpen}
        onClose={() => setTriggerModalOpen(false)}
        title={`M${macro.id} 起動ボタンを選択`}
        footer={<Button onClick={() => setTriggerModalOpen(false)}>閉じる</Button>}
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TRIGGER_OPTIONS.map((t) => {
            const active = macro.trigger === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  updateMacro((prev) => ({ ...prev, trigger: t }));
                  setTriggerModalOpen(false);
                }}
                className={cn(
                  "cursor-pointer rounded-md border px-3 py-2 text-ui font-semibold transition-colors",
                  active
                    ? "border-primary bg-primary text-on-primary"
                    : "border-outline-variant bg-surface-low text-on-surface hover:border-primary",
                )}
              >
                {t === "none" ? "なし" : roleLabel(t)}
              </button>
            );
          })}
        </div>
      </Dialog>

      {/* 共有コード / JSON / TOML モーダル */}
      <Dialog
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={`M${macro.id} の共有・インポート`}
        subtitle="PADBENCH-M1 共有コード、JSON、および公式 CLI 互換 TOML の出力・取り込みを行えます。"
        size="lg"
        footer={<Button onClick={() => setShareOpen(false)}>閉じる</Button>}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(
                [
                  { id: "share", label: "共有コード" },
                  { id: "json", label: "JSON" },
                  { id: "toml", label: "TOML" },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setShareFormat(fmt.id)}
                  className={cn(
                    "cursor-pointer rounded-full border px-3 py-1 text-meta font-semibold transition-colors",
                    shareFormat === fmt.id
                      ? "border-primary bg-primary text-on-primary"
                      : "border-outline-variant bg-surface-low text-on-surface",
                  )}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
            <Button size="sm" variant="tonal" onClick={handleCopyShare}>
              <CopyIcon />
              コピー
            </Button>
          </div>

          <textarea
            readOnly
            aria-label="出力されたマクロデータ"
            value={shareText}
            rows={6}
            className="w-full rounded-md border border-outline-variant bg-surface-low p-3 font-mono text-micro text-on-surface"
          />

          <div className="space-y-2 border-t border-surface-highest pt-4">
            <label
              htmlFor="macro-import-textarea"
              className="block font-mono text-micro font-semibold text-on-surface-variant"
            >
              共有コード（PADBENCH-M1:...）、JSON、または TOML を取り込む
            </label>
            <textarea
              id="macro-import-textarea"
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
              }}
              placeholder="PADBENCH-M1:... / JSON / TOML を貼り付け"
              rows={3}
              className="w-full rounded-md border border-outline-variant bg-surface-lowest p-3 font-mono text-micro text-on-surface"
            />
            {importError !== null && (
              <p role="alert" className="text-meta font-semibold text-error">
                {importError}
              </p>
            )}
            <div className="flex justify-end">
              <Button size="sm" onClick={handleImport}>
                M{macro.id} に取り込む
              </Button>
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
