import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  BackupEntryDto,
  BleDisconnectedEvent,
  BleScanDevice,
  ConfigWriteRequestDto,
  ConnectionInfo,
  DeviceStateDto,
  InputReportEvent,
  MacroExportRequestDto,
  MacroImportDto,
  MacroWriteRequestDto,
  RecordedMacroDto,
  RecordingStatusEvent,
} from "./connection";

/** Rust 側が emit する入力レポートのイベント名。 */
export const INPUT_REPORT_EVENT = "padbench://input-report";

/** Rust 側が emit するマクロ記録状況のイベント名。 */
export const RECORDING_STATUS_EVENT = "padbench://recording-status";

/** Rust 側が emit する予期せぬ BLE 切断イベント名。 */
export const BLE_DISCONNECTED_EVENT = "padbench://ble-disconnected";

/** `"80ND"` BLE デバイスをスキャンする。 */
export async function bleScan(): Promise<BleScanDevice[]> {
  return invoke<BleScanDevice[]>("ble_scan");
}

/** 指定アドレスの `"80ND"` デバイスへ BLE 接続する。 */
export async function bleConnect(address: string): Promise<ConnectionInfo> {
  return invoke<ConnectionInfo>("ble_connect", { address });
}

/** ポーリングループを停止し、BLE セッションを切断する。 */
export async function bleDisconnect(): Promise<void> {
  return invoke<void>("ble_disconnect");
}

/** バージョン・2768 バイト設定・各スロット要約・ログを読み込む。 */
export async function bleReadState(): Promise<DeviceStateDto> {
  return invoke<DeviceStateDto>("ble_read_state");
}

/** 20 ms リアルタイム入力モニターを有効化する。 */
export async function bleStartInputMonitor(): Promise<void> {
  return invoke<void>("ble_start_input_monitor");
}

/** リアルタイム入力モニターを停止する。 */
export async function bleStopInputMonitor(): Promise<void> {
  return invoke<void>("ble_stop_input_monitor");
}

/** アクティブプロファイル（`0x0015`）を切り替え、最新状態を返す。 */
export async function bleSwitchProfile(slot: number): Promise<DeviceStateDto> {
  return invoke<DeviceStateDto>("ble_switch_profile", { slot });
}

/** 2768 バイト設定の変更を書き込み・読み戻し検証して最新状態を返す。 */
export async function bleWriteConfig(req: ConfigWriteRequestDto): Promise<DeviceStateDto> {
  return invoke<DeviceStateDto>("ble_write_config", { req });
}

/** 20 ms リアルタイムマクロ記録を開始する。 */
export async function bleStartMacroRecording(): Promise<void> {
  return invoke<void>("ble_start_macro_recording");
}

/** マクロ記録を停止し、トリミング・量子化済みのステップ一覧を返す。 */
export async function bleStopMacroRecording(): Promise<RecordedMacroDto> {
  return invoke<RecordedMacroDto>("ble_stop_macro_recording");
}

/** 既存マクロ枠へマクロを書き込み・読み戻し検証して最新状態を返す。 */
export async function bleWriteMacro(req: MacroWriteRequestDto): Promise<DeviceStateDto> {
  return invoke<DeviceStateDto>("ble_write_macro", { req });
}

/** 自動バックアップ一覧を取得する。 */
export async function bleListBackups(): Promise<BackupEntryDto[]> {
  return invoke<BackupEntryDto[]>("ble_list_backups");
}

/** 指定 ID の自動バックアップから設定とマクロを復元する。 */
export async function bleRestoreBackup(backupId: string): Promise<DeviceStateDto> {
  return invoke<DeviceStateDto>("ble_restore_backup", { backupId });
}

/** JSON / TOML / 共有コード文字列をマクロ入力へ変換する。 */
export async function macroParseImport(text: string): Promise<MacroImportDto> {
  return invoke<MacroImportDto>("macro_parse_import", { text });
}

/** マクロを CLI 互換の JSON または TOML 文字列へシリアライズする。 */
export async function macroExportFormat(req: MacroExportRequestDto): Promise<string> {
  return invoke<string>("macro_export_format", { req });
}

/** `padbench://input-report` イベントを購読する。 */
export async function listenInputReport(
  onReport: (report: InputReportEvent) => void,
): Promise<UnlistenFn> {
  return listen<InputReportEvent>(INPUT_REPORT_EVENT, (event) => {
    onReport(event.payload);
  });
}

/** `padbench://recording-status` イベントを購読する。 */
export async function listenRecordingStatus(
  onStatus: (status: RecordingStatusEvent) => void,
): Promise<UnlistenFn> {
  return listen<RecordingStatusEvent>(RECORDING_STATUS_EVENT, (event) => {
    onStatus(event.payload);
  });
}

/** `padbench://ble-disconnected` イベントを購読する。 */
export async function listenBleDisconnected(
  onDisconnected: (payload: BleDisconnectedEvent) => void,
): Promise<UnlistenFn> {
  return listen<BleDisconnectedEvent>(BLE_DISCONNECTED_EVENT, (event) => {
    onDisconnected(event.payload);
  });
}
