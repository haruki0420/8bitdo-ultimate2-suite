//! Read-only BLE App Mode commands (`scan`, `connect`, `disconnect`, `read_state`,
//! `start_input_monitor`, `stop_input_monitor`).

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use eightbitdo_core::{
    scan_devices, BleOptions, BleTransport, Session, Transport, APP_BLE_NAME,
};
use eightbitdo_protocol::config_bt2::{MacroIndex, Slot, MACROS_PER_SLOT};
use eightbitdo_protocol::macro_data::MacroStep;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use tokio::time::MissedTickBehavior;

use crate::dto::{
    build_device_state_dto, build_scan_devices, normalize_input_report, BleScanDevice,
    ConnectionInfo, DeviceStateDto, LatestReportGate, LogEntryDto, INPUT_REPORT_EVENT,
};

const BLE_SCAN_TIMEOUT: Duration = Duration::from_secs(5);
const BLE_CLEANUP_TIMEOUT: Duration = Duration::from_secs(2);
const INPUT_MONITOR_INTERVAL: Duration = Duration::from_millis(20);
const INPUT_POLL_WAIT: Duration = Duration::from_millis(12);
const MAX_LOGS: usize = 200;

struct ConnectedSession {
    session: Session<BleTransport>,
    info: ConnectionInfo,
}

struct MonitorHandle {
    stop_flag: Arc<AtomicBool>,
    task: JoinHandle<()>,
}

/// Shared BLE state managed by Tauri.
pub struct AppState {
    session: Arc<Mutex<Option<ConnectedSession>>>,
    monitor: Mutex<Option<MonitorHandle>>,
    logs: Arc<Mutex<VecDeque<LogEntryDto>>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    #[must_use]
    pub fn new() -> Self {
        Self {
            session: Arc::new(Mutex::new(None)),
            monitor: Mutex::new(None),
            logs: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOGS))),
        }
    }

    async fn push_log(&self, level: &str, message: impl Into<String>) {
        push_log_to(&self.logs, level, message).await;
    }

    async fn snapshot_logs(&self) -> Vec<LogEntryDto> {
        self.logs.lock().await.iter().cloned().collect()
    }
}

async fn push_log_to(
    logs: &Mutex<VecDeque<LogEntryDto>>,
    level: &str,
    message: impl Into<String>,
) {
    let mut guard = logs.lock().await;
    if guard.len() >= MAX_LOGS {
        guard.pop_back();
    }
    guard.push_front(LogEntryDto {
        time: format_utc_hms(),
        level: level.to_string(),
        message: message.into(),
    });
}

fn format_utc_hms() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let day_secs = secs % 86_400;
    let h = day_secs / 3_600;
    let m = (day_secs % 3_600) / 60;
    let s = day_secs % 60;
    format!("{h:02}:{m:02}:{s:02}")
}

async fn stop_monitor_handle(monitor_lock: &Mutex<Option<MonitorHandle>>) -> bool {
    let handle = monitor_lock.lock().await.take();
    if let Some(handle) = handle {
        handle.stop_flag.store(true, Ordering::Release);
        let _ = handle.task.await;
        true
    } else {
        false
    }
}

async fn disconnect_inner(state: &AppState) -> Result<(), String> {
    let _ = stop_monitor_handle(&state.monitor).await;
    let existing = state.session.lock().await.take();
    if let Some(connected) = existing {
        let _ = tokio::time::timeout(
            BLE_CLEANUP_TIMEOUT,
            connected.session.set_report_enable(false),
        )
        .await;
        let transport = connected.session.into_inner();
        match tokio::time::timeout(BLE_CLEANUP_TIMEOUT, transport.disconnect()).await {
            Ok(Ok(())) => {
                state
                    .push_log(
                        "info",
                        format!("[BLE] {} から切断しました", connected.info.address),
                    )
                    .await;
            }
            Ok(Err(err)) => {
                let msg = format!("BLE 切断が完了しませんでした: {err}");
                state.push_log("warn", &msg).await;
                return Err(msg);
            }
            Err(_) => {
                let msg = "BLE 切断がタイムアウトしました。".to_string();
                state.push_log("warn", &msg).await;
                return Err(msg);
            }
        }
    }
    Ok(())
}

/// Scan nearby BLE peripherals and return `"80ND"` App Mode candidates.
#[tauri::command]
pub async fn ble_scan(state: State<'_, AppState>) -> Result<Vec<BleScanDevice>, String> {
    if state.session.lock().await.is_some() {
        return Err("接続中はスキャンできません。先に切断してください。".to_string());
    }
    state
        .push_log("info", "[BLE] App Mode (80ND) デバイスをスキャンしています…")
        .await;
    let devices = scan_devices(BLE_SCAN_TIMEOUT)
        .await
        .map_err(|err| format!("BLE スキャンに失敗しました: {err}"))?;
    let filtered = build_scan_devices(devices);
    state
        .push_log(
            "info",
            format!("[BLE] スキャン完了: {} 件の候補が見つかりました", filtered.len()),
        )
        .await;
    Ok(filtered)
}

/// Connect to an `"80ND"` BLE peripheral by address and retain its session in
/// `tauri::State`.
#[tauri::command]
pub async fn ble_connect(
    address: String,
    state: State<'_, AppState>,
) -> Result<ConnectionInfo, String> {
    let trimmed = address.trim().to_string();
    if trimmed.is_empty() {
        return Err("接続先アドレスが空です。".to_string());
    }
    disconnect_inner(&state).await?;

    state
        .push_log("info", format!("[BLE] {trimmed} へ接続しています…"))
        .await;
    let options = BleOptions {
        name: APP_BLE_NAME.to_string(),
        address: Some(trimmed.clone()),
        ..BleOptions::default()
    };
    let transport = BleTransport::connect(&options)
        .await
        .map_err(|err| format!("BLE 接続に失敗しました: {err}"))?;

    let info = ConnectionInfo {
        name: transport
            .name()
            .filter(|name| !name.is_empty())
            .unwrap_or(APP_BLE_NAME)
            .to_string(),
        address: transport.address(),
        mtu: transport.mtu(),
    };
    let characteristic = transport.characteristic_uuid();
    let session = Session::new(transport);
    *state.session.lock().await = Some(ConnectedSession {
        session,
        info: info.clone(),
    });
    state
        .push_log(
            "info",
            format!(
                "[BLE \"{}\"] {} に接続しました (MTU {}, char {})",
                info.name, info.address, info.mtu, characteristic
            ),
        )
        .await;
    Ok(info)
}

/// Stop any active input monitor and disconnect the BLE session.
#[tauri::command]
pub async fn ble_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    disconnect_inner(&state).await
}

/// Read version, 2768-byte config, non-empty macros, and logs from the active
/// BLE session.
#[tauri::command]
pub async fn ble_read_state(state: State<'_, AppState>) -> Result<DeviceStateDto, String> {
    let was_monitoring = stop_monitor_handle(&state.monitor).await;
    let (version, snapshot, macro_steps) = {
        let guard = state.session.lock().await;
        let connected = guard
            .as_ref()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;
        if was_monitoring {
            let _ = tokio::time::timeout(
                BLE_CLEANUP_TIMEOUT,
                connected.session.set_report_enable(false),
            )
            .await;
            let _ = connected.session.resync().await;
        }
        let version = connected
            .session
            .read_version()
            .await
            .map_err(|err| format!("バージョン読み込みに失敗しました: {err}"))?;
        let snapshot = connected
            .session
            .read_config_snapshot()
            .await
            .map_err(|err| format!("2768 バイト設定の読み込みに失敗しました: {err}"))?;

        let mut macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        for slot in Slot::ALL {
            for macro_idx in MacroIndex::ALL {
                let record = snapshot.config.macro_record(slot, macro_idx);
                if record.max_steps == 0 || record.max_steps == u16::MAX {
                    continue;
                }
                match connected
                    .session
                    .read_macro(&snapshot, slot, macro_idx)
                    .await
                {
                    Ok(entry) => {
                        macro_steps[slot.index()][macro_idx.index()] = entry.steps().to_vec();
                    }
                    Err(err) => {
                        state
                            .push_log(
                                "warn",
                                format!(
                                    "[BLE] P{} M{} のステップ読み込みをスキップしました: {err}",
                                    slot.number(),
                                    macro_idx.index() + 1
                                ),
                            )
                            .await;
                    }
                }
            }
        }
        (version, snapshot, macro_steps)
    };

    state
        .push_log(
            "info",
            format!(
                "[BLE] cmd=0x000B / cmd=0x0002 (2768B) 読み込み完了 (CRC={}, cur_slot={})",
                if snapshot.crc_valid { "一致" } else { "不一致" },
                snapshot.config.cur_slot_raw()
            ),
        )
        .await;

    let logs = state.snapshot_logs().await;
    Ok(build_device_state_dto(
        &version,
        &snapshot,
        &macro_steps,
        &logs,
    ))
}

/// Start the 20 ms realtime input monitor stream and emit `padbench://input-report`.
#[tauri::command]
pub async fn ble_start_input_monitor(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    {
        let monitor_guard = state.monitor.lock().await;
        if monitor_guard.is_some() {
            return Ok(());
        }
    }

    {
        let guard = state.session.lock().await;
        let connected = guard
            .as_ref()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;
        connected
            .session
            .set_report_enable(true)
            .await
            .map_err(|err| format!("入力モニター開始 (0x0007) に失敗しました: {err}"))?;
    }

    state
        .push_log(
            "info",
            "[BLE] 入力モニターを開始しました (cmd=0x0007 enable / 20 ms)",
        )
        .await;

    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_flag_worker = Arc::clone(&stop_flag);
    let session_arc = Arc::clone(&state.session);
    let logs_arc = Arc::clone(&state.logs);

    let task = tokio::spawn(async move {
        let mut ticker = tokio::time::interval(INPUT_MONITOR_INTERVAL);
        ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
        let mut gate = LatestReportGate::new();

        loop {
            ticker.tick().await;
            if stop_flag_worker.load(Ordering::Acquire) {
                break;
            }
            let poll_result = {
                let guard = session_arc.lock().await;
                match guard.as_ref() {
                    Some(connected) => {
                        let _ = connected.session.request_input().await;
                        let mut err_out = None;
                        for idx in 0..4 {
                            if stop_flag_worker.load(Ordering::Acquire) {
                                break;
                            }
                            let wait = if idx == 0 {
                                INPUT_POLL_WAIT
                            } else {
                                Duration::from_millis(1)
                            };
                            match connected.session.try_next_input(wait).await {
                                Ok(Some(report)) => gate.push(report),
                                Ok(None) => break,
                                Err(err) => {
                                    err_out = Some(err);
                                    break;
                                }
                            }
                        }
                        err_out.map_or(Ok(()), Err)
                    }
                    None => break,
                }
            };

            if stop_flag_worker.load(Ordering::Acquire) {
                break;
            }

            if let Err(err) = poll_result {
                push_log_to(
                    &logs_arc,
                    "warn",
                    format!("[BLE] 入力モニターを停止しました: {err}"),
                )
                .await;
                break;
            }

            if let Some((report, dropped)) = gate.take_ready() {
                let event = normalize_input_report(report, dropped);
                if app.emit(INPUT_REPORT_EVENT, &event).is_err() {
                    gate.requeue_if_empty(report, dropped);
                }
            }
        }
    });

    *state.monitor.lock().await = Some(MonitorHandle { stop_flag, task });
    Ok(())
}

/// Stop the realtime input monitor stream.
#[tauri::command]
pub async fn ble_stop_input_monitor(state: State<'_, AppState>) -> Result<(), String> {
    let stopped = stop_monitor_handle(&state.monitor).await;
    if stopped {
        if let Some(connected) = state.session.lock().await.as_ref() {
            let _ = tokio::time::timeout(
                BLE_CLEANUP_TIMEOUT,
                connected.session.set_report_enable(false),
            )
            .await;
        }
        state
            .push_log("info", "[BLE] 入力モニターを停止しました")
            .await;
    }
    Ok(())
}
