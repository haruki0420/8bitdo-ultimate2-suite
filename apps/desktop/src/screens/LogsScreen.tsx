import { useState } from "react";

import { Banner, Table } from "../components";
import { TRANSPORT_META, USB_OTA_STEPS } from "../data/controller";
import type { LogEntryDto, TransportKind } from "../lib/connection";
import { cn } from "../lib/cn";

export interface LogsScreenProps {
  transport: TransportKind;
  logs: LogEntryDto[];
}

type LevelFilter = "all" | "info" | "warn" | "error";

export function LogsScreen({ transport, logs }: LogsScreenProps) {
  const [filter, setFilter] = useState<LevelFilter>("all");
  const txMeta = TRANSPORT_META[transport];

  const filtered =
    filter === "all"
      ? logs
      : logs.filter((entry) => entry.level.toLowerCase() === filter);

  const logRows = filtered.map((entry, idx) => ({
    key: `${entry.time}-${idx}`,
    cells: {
      time: entry.time,
      level: (
        <span
          className={cn(
            "rounded-xs px-2 py-0.5 font-mono text-micro font-semibold",
            entry.level === "error"
              ? "bg-error-container text-on-error-container"
              : entry.level === "warn"
                ? "bg-warning-container text-on-warning-container"
                : "bg-surface-container text-on-surface-variant",
          )}
        >
          {entry.level}
        </span>
      ),
      message: entry.message,
    },
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-display font-normal tracking-display text-on-surface">ログ</h1>
          <p className="mt-1 text-body text-on-surface-variant">
            BLE 接続・読み出し履歴、トランスポート別フレーミング仕様、および 2026-11-29 確定 USB ファームウェア更新手順の参照画面です。
          </p>
        </div>
        <div className="flex gap-1.5">
          {(
            [
              { id: "all", label: "すべて" },
              { id: "info", label: "info" },
              { id: "warn", label: "warn" },
              { id: "error", label: "error" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1 font-mono text-micro font-semibold transition-colors",
                filter === item.id
                  ? "border-primary bg-primary text-on-primary"
                  : "border-outline-variant bg-surface-lowest text-on-surface",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <Table
        ariaLabel="通信ログ一覧"
        columns={[
          { key: "time", label: "時刻", mono: true },
          { key: "level", label: "種別" },
          { key: "message", label: "内容", mono: true },
        ]}
        rows={logRows}
        empty="該当するログはありません。"
      />

      {/* 選択中トランスポートの仕様要約 */}
      <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
        <h2 className="text-heading font-medium text-on-surface">
          トランスポート規約 ({txMeta.shortLabel})
        </h2>
        <dl className="mt-3 grid grid-cols-1 gap-3 text-meta md:grid-cols-2">
          <div className="rounded-lg bg-surface-low px-3.5 py-2.5">
            <dt className="font-mono text-micro text-on-surface-variant">エンドポイント</dt>
            <dd className="mt-0.5 font-mono text-on-surface">{txMeta.endpointText}</dd>
          </div>
          <div className="rounded-lg bg-surface-low px-3.5 py-2.5">
            <dt className="font-mono text-micro text-on-surface-variant">Save サブコマンド</dt>
            <dd className="mt-0.5 font-mono text-on-surface">{txMeta.saveSubcmd}</dd>
          </div>
          <div className="rounded-lg bg-surface-low px-3.5 py-2.5">
            <dt className="font-mono text-micro text-on-surface-variant">2768 B 設定読み書き</dt>
            <dd className="mt-0.5 font-mono text-on-surface">
              {txMeta.configReadChunk} / {txMeta.configWriteChunk}
            </dd>
          </div>
          <div className="rounded-lg bg-surface-low px-3.5 py-2.5">
            <dt className="font-mono text-micro text-on-surface-variant">Boot / ファームウェア更新制限</dt>
            <dd className="mt-0.5 font-mono text-on-surface">{txMeta.bootFraming}</dd>
          </div>
        </dl>
      </section>

      {/* 2026-11-29 Windows v2.00->v2.01 USB 2-Section ファームウェア更新参照 */}
      <section className="space-y-4 rounded-xl border border-surface-highest bg-surface-lowest p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-heading font-medium text-on-surface">
            USB 有線限定 2 セクション ファームウェア更新シーケンス（参照）
          </h2>
          <span className="rounded-xs bg-warning-container px-2.5 py-0.5 font-mono text-micro font-semibold text-on-warning-container">
            参照用（実送信なし）
          </span>
        </div>

        <Banner tone="warning" title="BLE / 2.4G からのファームウェア更新は不可（USB 有線限定）">
          2026-11-29 の Windows 実機 USBPcap 解析で、公式ソフトは USB 有線直結（057E:2009 → 2DC8:600F 再列挙）時のみ 2 セクション ファームウェア更新（Section 1 0x600F ＋ Section 0 0x6010）を実行することが確定しています。
        </Banner>

        <ol className="space-y-2.5">
          {USB_OTA_STEPS.map((step, idx) => (
            <li
              key={step.id}
              className="rounded-lg border border-outline-variant bg-surface-low p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ui font-semibold text-on-surface">
                  {idx + 1}. {step.title}
                </span>
                <span className="font-mono text-micro text-primary">{step.cmd}</span>
              </div>
              <p className="mt-1 font-mono text-micro text-on-surface-variant">{step.detail}</p>
              <p className="mt-0.5 font-mono text-micro text-on-surface">{step.rx}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
