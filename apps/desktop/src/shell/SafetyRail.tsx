import { Button } from "../components";
import { VOCAB } from "../design/tokens";

export interface SafetyRailProps {
  previewChangesCount: number;
  connected: boolean;
  crcValid: boolean | null;
}

/**
 * 右レールの常設カード「書き込み前の確認」。
 * P2 段階では読み取り専用のため、ローカル編集プレビューの差分件数のみ表示し、
 * 実機への送信は P3〜P5 で有効化する。
 */
export function SafetyRail({ previewChangesCount, connected, crcValid }: SafetyRailProps) {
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
          ? `プレビュー変更が ${previewChangesCount} 件あります（実機へは未送信）。`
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
      </div>

      <p className="mt-4 font-mono text-micro font-semibold tracking-meta text-on-surface-variant uppercase">
        {VOCAB.nextAction}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-meta text-on-surface-variant">
        <li>現在は P2 読み取り専用フェーズです。</li>
        <li>書き込み前のバックアップと読み戻し検証は P3〜P5 で有効化します。</li>
      </ul>

      <div className="mt-5">
        <Button
          variant="secondary"
          disabled
          disabledReason="書き込みは P3〜P5 で追加します（現在は読み取り専用）。"
        >
          実機に書き込む
        </Button>
      </div>
    </section>
  );
}
