import { useState } from "react";

import {
  Banner,
  BluetoothIcon,
  Button,
  Dialog,
  EmptyState,
  Table,
  UsbIcon,
} from "../components";
import { TRANSPORT_META } from "../data/controller";
import type {
  BackupEntryDto,
  BleScanDevice,
  ConnectionInfo,
  DeviceStateDto,
  TransportKind,
} from "../lib/connection";

const NO_VALUE = "—";

export interface DevicesScreenProps {
  ipcError: string | null;
  connection: ConnectionInfo | null;
  transport: TransportKind;
  onChangeTransport: (tx: TransportKind) => void;
  demoConnected: boolean;
  onToggleDemoConnected: (connected: boolean) => void;
  scanDevices: BleScanDevice[];
  scanning: boolean;
  connectingAddress: string | null;
  readingState: boolean;
  actionError: string | null;
  deviceState: DeviceStateDto | null;
  batteryRaw: number | null;
  backups?: BackupEntryDto[];
  loadingBackups?: boolean;
  restoringBackupId?: string | null;
  writing?: boolean;
  recording?: boolean;
  onScan: () => void;
  onConnect: (address: string) => void;
  onDisconnect: () => void;
  onReadState: () => void;
  onRefreshBackups?: () => void;
  onRestoreBackup?: (backupId: string) => void;
}

export function DevicesScreen({
  ipcError,
  connection,
  transport,
  onChangeTransport,
  demoConnected,
  onToggleDemoConnected,
  scanDevices,
  scanning,
  connectingAddress,
  readingState,
  actionError,
  deviceState,
  batteryRaw,
  backups = [],
  loadingBackups = false,
  restoringBackupId = null,
  writing = false,
  recording = false,
  onScan,
  onConnect,
  onDisconnect,
  onReadState,
  onRefreshBackups,
  onRestoreBackup,
}: DevicesScreenProps) {
  const [confirmRestore, setConfirmRestore] = useState<BackupEntryDto | null>(null);
  const isPreview = ipcError !== null;
  const txMeta = TRANSPORT_META[transport];

  const rows = [
    {
      key: "device",
      label: "デバイス",
      value: connection?.name ?? NO_VALUE,
      note: "BLE / USB",
    },
    {
      key: "address",
      label: "アドレス",
      value: connection?.address ?? NO_VALUE,
      note: "設定モード",
    },
    {
      key: "firmware",
      label: "ファームウェア",
      value: deviceState?.version.formatted ?? (isPreview && demoConnected ? "v2.00 (0xC8)" : NO_VALUE),
      note: "ReadVersion (0x000B)",
    },
    {
      key: "mtu",
      label: "MTU",
      value: connection ? String(connection.mtu) : NO_VALUE,
      note: txMeta.endpointText,
    },
    {
      key: "transport",
      label: "接続経路",
      value: connection ? txMeta.connText : NO_VALUE,
      note: txMeta.pidText,
    },
    {
      key: "save",
      label: "Save サブコマンド",
      value: `cmd=0x0006 / subcmd=${txMeta.saveSubcmd}`,
      note: `${txMeta.configReadChunk} / ${txMeta.configWriteChunk}`,
    },
    ...(txMeta.showBattery
      ? [
          {
            key: "battery",
            label: "バッテリー生値 (+0x0A)",
            value: batteryRaw !== null ? String(batteryRaw) : NO_VALUE,
            note: "% 未換算（USB 有線時は非表示）",
          },
        ]
      : []),
    {
      key: "rate",
      label: "受信レート",
      value: "20 ms 間隔",
      note: "cmd=0x0003 入力レポート",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-display font-normal tracking-display text-on-surface text-balance">
          デバイス
        </h1>
        <p className="mt-2 max-w-prose text-body text-on-surface-variant text-pretty">
          コントローラを設定モードにして接続します。接続するとバージョンと 2768 バイトの現在値を読み込みます。
        </p>
      </div>

      {ipcError !== null && (
        <Banner tone="danger" title="Rust バックエンドに接続できませんでした。">
          <p>{ipcError}</p>
          <p className="mt-1">
            現在はブラウザ単体向けのデモプレビュー表示に切り替えています（実機 BLE 通信は行いません）。
          </p>
        </Banner>
      )}

      {actionError !== null && (
        <Banner tone="danger" title="BLE 操作に失敗しました。">
          {actionError}
        </Banner>
      )}

      {isPreview && (
        <section
          aria-label="デモプレビュー切替"
          className="rounded-xl border border-surface-highest bg-surface-low p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-ui font-semibold text-on-surface">
                デモプレビュー切替（Tauri 外専用）
              </h2>
              <p className="mt-0.5 text-meta text-on-surface-variant">
                2026-11-29 仕様の BLE / USB 有線（バッテリー非表示・USB 限定ファームウェア更新）/ 2.4G ドングル表示を確認できます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-outline-variant bg-surface-lowest p-0.5">
                {(["ble", "usb", "dongle"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => onChangeTransport(kind)}
                    className={`cursor-pointer rounded-full px-3 py-1 text-meta font-semibold transition-colors ${
                      transport === kind
                        ? "bg-primary text-on-primary"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {TRANSPORT_META[kind].shortLabel}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant={demoConnected ? "danger" : "tonal"}
                onClick={() => onToggleDemoConnected(!demoConnected)}
              >
                {demoConnected ? "プレビュー切断" : "プレビュー接続"}
              </Button>
            </div>
          </div>
        </section>
      )}

      {!isPreview && connection === null && (
        <EmptyState
          message="まだ接続していません。"
          instruction={txMeta.disconnectGuide}
          action={
            <Button onClick={onScan} loading={scanning}>
              <BluetoothIcon />
              <span>スキャン</span>
            </Button>
          }
        />
      )}

      {!isPreview && connection !== null && (
        <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-subheading font-medium text-on-surface">{connection.name}</h2>
              <p className="mt-1 font-mono text-meta text-on-surface-variant">
                {connection.address} / MTU {connection.mtu}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={onReadState} loading={readingState}>
                現在値を読み込む
              </Button>
              <Button variant="danger" onClick={onDisconnect}>
                切断する
              </Button>
            </div>
          </div>
        </section>
      )}

      {!isPreview && connection === null && (
        <section aria-labelledby="scan-results-title" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="scan-results-title" className="text-subheading font-medium text-on-surface">
              見つかった BLE デバイス（80ND）
            </h2>
            <Button variant="secondary" size="sm" onClick={onScan} loading={scanning}>
              再スキャン
            </Button>
          </div>
          <Table
            ariaLabel="スキャン結果"
            loading={scanning}
            columns={[
              { key: "name", label: "デバイス名" },
              { key: "address", label: "アドレス", mono: true },
              { key: "rssi", label: "RSSI", mono: true, align: "end" },
              { key: "action", label: "操作", align: "end" },
            ]}
            rows={scanDevices.map((dev) => ({
              key: dev.address,
              cells: {
                name: <span className="font-medium text-on-surface">{dev.name}</span>,
                address: dev.address,
                rssi: dev.rssi !== null ? `${dev.rssi} dBm` : NO_VALUE,
                action: (
                  <Button
                    size="sm"
                    variant="tonal"
                    loading={connectingAddress === dev.address}
                    disabled={connectingAddress !== null && connectingAddress !== dev.address}
                    onClick={() => onConnect(dev.address)}
                  >
                    接続する
                  </Button>
                ),
              },
            }))}
            empty={
              <span>
                まだデバイスが見つかっていません。コントローラを BLE 設定モード（80ND）にして「スキャン」を押してください。
              </span>
            }
          />
        </section>
      )}

      <section aria-labelledby="connection-info-title" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="connection-info-title" className="text-subheading font-medium text-on-surface">
            接続情報
          </h2>
          {!isPreview && connection === null && scanDevices.length === 0 && (
            <Button
              variant="secondary"
              size="sm"
              disabled
              disabledReason="先にスキャンでデバイスを選びます。"
            >
              接続する
            </Button>
          )}
        </div>

        <Table
          ariaLabel="接続情報"
          columns={[
            { key: "item", label: "項目" },
            { key: "value", label: "値", mono: true },
            { key: "note", label: "補足", lowPriority: true },
          ]}
          rows={rows.map((row) => ({
            key: row.key,
            cells: {
              item: row.label,
              value: <span className="font-mono text-meta text-on-surface">{row.value}</span>,
              note: <span className="font-mono text-micro text-on-surface-variant">{row.note}</span>,
            },
          }))}
          empty={<span>接続すると値が入ります。</span>}
        />

        <p className="text-meta text-on-surface-variant">
          接続すると現在値（設定 2768 バイト）を読み込みます。
        </p>
      </section>

      {/* 2026-11-29 仕様準拠: BLE / USB / 2.4G と USB 限定 2 セクション ファームウェア更新案内 */}
      <section aria-labelledby="transport-spec-title" className="space-y-3">
        <h2 id="transport-spec-title" className="text-subheading font-medium text-on-surface">
          接続方式とファームウェア更新の方針（2026-11-29 仕様）
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {(["ble", "usb", "dongle"] as const).map((kind) => {
            const meta = TRANSPORT_META[kind];
            const active = transport === kind;
            return (
              <div
                key={kind}
                className={`rounded-xl border p-4 ${
                  active
                    ? "border-primary bg-primary-container/35"
                    : "border-surface-highest bg-surface-lowest"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-ui font-semibold text-on-surface">
                    {kind === "ble" ? <BluetoothIcon /> : <UsbIcon />}
                    <span>{meta.shortLabel}</span>
                  </span>
                  <span className="rounded-xs bg-surface-container px-2 py-0.5 font-mono text-micro text-on-surface-variant">
                    Save {meta.saveSubcmd}
                  </span>
                </div>
                <p className="mt-2 font-mono text-micro text-on-surface-variant">{meta.pidText}</p>
                <p className="mt-1 text-meta text-on-surface-variant">
                  {meta.showBattery
                    ? "バッテリー生値 (+0x0A) を表示します。"
                    : "USB 有線時はバッテリー表示を非表示にします。"}
                </p>
                <p className="mt-1 text-meta text-on-surface-variant">
                  {meta.otaAllowed
                    ? "ファームウェア更新（2 セクション .dat）は USB 直結のみ対応予定です。"
                    : "BLE / 2.4G 経由のファームウェア更新は不可です（USB 直結限定）。"}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {!isPreview && connection !== null && (
        <section aria-labelledby="auto-backups-title" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="auto-backups-title" className="text-subheading font-medium text-on-surface">
                自動バックアップと復元
              </h2>
              <p className="mt-0.5 text-meta text-on-surface-variant">
                接続後の初回書き込み前に 1 回だけ自動で保存されたバックアップ（直近 10 世代）から復元できます。
              </p>
            </div>
            {onRefreshBackups && (
              <Button
                variant="secondary"
                size="sm"
                loading={loadingBackups}
                onClick={onRefreshBackups}
              >
                一覧を更新
              </Button>
            )}
          </div>

          <Table
            ariaLabel="自動バックアップ一覧"
            loading={loadingBackups}
            columns={[
              { key: "id", label: "バックアップ ID", mono: true },
              { key: "summary", label: "内容" },
              { key: "size", label: "サイズ", mono: true, align: "end" },
              { key: "action", label: "操作", align: "end" },
            ]}
            rows={backups.map((entry) => ({
              key: entry.backupId,
              cells: {
                id: entry.backupId,
                summary: entry.summary,
                size: `${entry.sizeBytes} バイト`,
                action: (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={restoringBackupId === entry.backupId}
                    disabled={
                      !onRestoreBackup ||
                      recording ||
                      writing ||
                      restoringBackupId !== null
                    }
                    onClick={() => setConfirmRestore(entry)}
                  >
                    復元する
                  </Button>
                ),
              },
            }))}
            empty={<span>まだ自動バックアップはありません（初回書き込み時に自動作成されます）。</span>}
          />
        </section>
      )}

      <Dialog
        open={confirmRestore !== null}
        title="バックアップから復元"
        subtitle={confirmRestore ? `対象: ${confirmRestore.backupId}` : undefined}
        onClose={() => setConfirmRestore(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmRestore(null)}>
              キャンセル
            </Button>
            <Button
              variant="danger"
              loading={restoringBackupId !== null}
              onClick={() => {
                if (confirmRestore && onRestoreBackup) {
                  const id = confirmRestore.backupId;
                  setConfirmRestore(null);
                  onRestoreBackup(id);
                }
              }}
            >
              復元を実行
            </Button>
          </div>
        }
      >
        {confirmRestore !== null && (
          <div className="space-y-2 text-body">
            <p>
              バックアップ <strong>{confirmRestore.backupId}</strong>（{confirmRestore.summary}）をコントローラへ書き込み、設定を復元します。
            </p>
            <p className="text-meta text-on-surface-variant">
              現在の設定が未保存の場合は、このセッションで初回書き込みがまだなら事前に自動バックアップが保存されます。
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
