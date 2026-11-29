import { Button } from "../components";
import { VOCAB } from "../design/tokens";

export interface SafetyRailProps {
  previewChangesCount: number;
  connected: boolean;
  isDemoPreview: boolean;
  crcValid: boolean | null;
  writing: boolean;
  recording: boolean;
  backupsCount: number;
  onWriteActiveProfile: () => void;
}

/**
 * 右レールの常設カード「書き込み前の確認」。
 * 毎回の確認ダイアログと直前 TOCTOU 再読込を排し、軽量な保護（二重送信防止・
 * 記録中ロック・セッション初回自動バックアップ・読み戻し検証）を表示する。
 */
export function SafetyRail({
  previewChangesCount,
  connected,
  isDemoPreview,
  crcValid,
  writing,
  recording,
  backupsCount,
  onWriteActiveProfile,
}: SafetyRailProps) {
  const canWrite = connected && !isDemoPreview && previewChangesCount > 0 && !recording && !writing;
  const disabledReason = !connected
    ? "先にコントローラへ接続してください。"
    : isDemoPreview
      ? "デモプレビューでは実機送信を行いません。"
      : recording
        ? "記録中は書き込めません。先に「記録を停止」を押してください。"
        : previewChangesCount === 0
          ? "まだ変更はありません。"
          : undefined;

  return (
    <section
      aria-labelledby="safety-rail-title"
      className="rounded-xl border border-surface-highest bg-surface-lowest p-5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="safety-rail-title" className="text-subheading font-medium text-on-surface">
          書き込み前の確認
        </h2>
        <span className="rounded-xs bg-secondary-container px-2 py-0.5 font-mono text-micro font-semibold text-on-secondary-container">
          {previewChangesCount} 件
        </span>
      </div>

      <p className="text-body text-on-surface-variant">
        {previewChangesCount > 0
          ? `未反映の変更が ${previewChangesCount} 件あります。`
          : "まだ変更はありません。"}
      </p>

      <div className="mt-4 rounded-md bg-surface-low px-3.5 py-2.5 text-meta text-on-surface-variant">
        <div className="flex items-center justify-between gap-2">
          <span>接続状態</span>
          <span className="font-mono font-semibold text-on-surface">
            {connected ? "接続中" : "未接続"}
          </span>
        </div>
        {crcValid !== null && (
          <div className="mt-1 flex items-center justify-between gap-2">
            <span>2768 B CRC-16</span>
            <span className="font-mono font-semibold text-on-surface">
              {crcValid ? "一致" : "不一致"}
            </span>
          </div>
        )}
        <div className="mt-1 flex items-center justify-between gap-2">
          <span>マクロ記録</span>
          <span className="font-mono font-semibold text-on-surface">
            {recording ? "記録中（書き込みロック）" : "待機"}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span>自動バックアップ</span>
          <span className="font-mono font-semibold text-on-surface">
            {backupsCount > 0 ? `${backupsCount} 世代保存済み` : "初回書き込み前に自動保存"}
          </span>
        </div>
      </div>

      <p className="mt-4 font-mono text-micro font-semibold tracking-meta text-on-surface-variant uppercase">
        {VOCAB.nextAction}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-meta text-on-surface-variant">
        <li>初回書き込み前に 1 回だけ自動でバックアップを保存します。</li>
        <li>書き込み後はコントローラから読み戻し検証を行います。</li>
      </ul>

      <div className="mt-5">
        <Button
          variant="primary"
          loading={writing}
          disabled={!canWrite}
          disabledReason={disabledReason}
          onClick={onWriteActiveProfile}
        >
          実機に書き込む
        </Button>
      </div>
    </section>
  );
}
