import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  BleScanDevice,
  ConnectionInfo,
  DeviceStateDto,
  InputReportEvent,
} from "./connection";

/** Rust 側が emit する入力レポートのイベント名。 */
export const INPUT_REPORT_EVENT = "padbench://input-report";

/** `"80ND"` BLE デバイスをスキャンする。 */
export async function bleScan(): Promise<BleScanDevice[]> {
  return invoke<BleScanDevice[]>("ble_scan");
}

/** 指定アドレスの `"80ND"` デバイスへ BLE 接続する。 */
export async function bleConnect(address: string): Promise<ConnectionInfo> {
  return invoke<ConnectionInfo>("ble_connect", { address });
}

/** 入力モニターを停止し、BLE セッションを切断する。 */
export async function bleDisconnect(): Promise<void> {
  return invoke<void>("ble_disconnect");
}

/** バージョン・2768 バイト設定・各スロット要約・ログを読み込む。 */
export async function bleReadState(): Promise<DeviceStateDto> {
  return invoke<DeviceStateDto>("ble_read_state");
}

/** 20 ms リアルタイム入力モニターを開始する。 */
export async function bleStartInputMonitor(): Promise<void> {
  return invoke<void>("ble_start_input_monitor");
}

/** リアルタイム入力モニターを停止する。 */
export async function bleStopInputMonitor(): Promise<void> {
  return invoke<void>("ble_stop_input_monitor");
}

/** `padbench://input-report` イベントを購読する。 */
export async function listenInputReport(
  onReport: (report: InputReportEvent) => void,
): Promise<UnlistenFn> {
  return listen<InputReportEvent>(INPUT_REPORT_EVENT, (event) => {
    onReport(event.payload);
  });
}
