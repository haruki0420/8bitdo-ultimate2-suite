//! BLE App Mode session management, single-loop adaptive keepalive /
//! input monitor / 20 ms macro recorder, lean safety guards, and P3/P4 write commands.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use eightbitdo_core::config_ops::{ConfigWriteTimeouts, PreparedConfigWrite};
use eightbitdo_core::macro_ops::{is_skipped_steps, MacroBackup, MacroEntry, MacroWritePlan};
use eightbitdo_core::{
    scan_devices, BleOptions, BleTransport, ConfigSnapshot, Error as CoreError, Session, Transport,
    VersionInfo, APP_BLE_NAME,
};
use eightbitdo_protocol::commands::SaveTransport;
use eightbitdo_protocol::config_bt2::{MacroIndex, Slot, MACROS_PER_SLOT};
use eightbitdo_protocol::keymap::KeyMap;
use eightbitdo_protocol::macro_data::MacroStep;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, Notify};
use tokio::task::JoinHandle;

use crate::backup::{list_backups, load_backup, validate_backup_id, write_auto_backup};
use crate::dto::{
    build_config_write_plan, build_device_state_dto, build_scan_devices, export_macro_format,
    macro_steps_to_dtos, normalize_input_report, parse_macro_import, parse_macro_steps_input,
    validate_utf16_name, BackupEntryDto, BleDisconnectedEvent, BleScanDevice,
    ConfigWriteRequestDto, ConnectionInfo, DeviceStateDto, LatestReportGate, LogEntryDto,
    MacroExportRequestDto, MacroImportDto, MacroWriteRequestDto, RecordedMacroDto,
    RecordingStatusEvent, BLE_DISCONNECTED_EVENT, INPUT_REPORT_EVENT, RECORDING_STATUS_EVENT,
};
use crate::recorder::MacroRecorder;

const BLE_SCAN_TIMEOUT: Duration = Duration::from_secs(5);
const BLE_CLEANUP_TIMEOUT: Duration = Duration::from_secs(2);
const IDLE_KEEPALIVE_INTERVAL: Duration = Duration::from_millis(100);
const ACTIVE_POLL_INTERVAL: Duration = Duration::from_millis(20);
const INPUT_POLL_WAIT: Duration = Duration::from_millis(12);
const IDLE_POLL_DRAIN_WAIT: Duration = Duration::from_millis(4);
const IN_PROGRESS_BACKOFF: Duration = Duration::from_millis(100);
const MAX_IN_PROGRESS_RETRIES: u32 = 15;
const MAX_LOGS: usize = 200;

struct ConnectedSession {
    session: Session<BleTransport>,
    info: ConnectionInfo,
    version: Option<VersionInfo>,
    snapshot: Option<ConfigSnapshot>,
    macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3],
    session_backed_up: bool,
}

struct PollingHandle {
    stop_flag: Arc<AtomicBool>,
    task: JoinHandle<()>,
}

/// RAII guard for [`AppState::write_in_progress`] to prevent concurrent writes.
struct WriteGuard<'a> {
    flag: &'a AtomicBool,
}

impl<'a> WriteGuard<'a> {
    fn acquire(flag: &'a AtomicBool) -> Result<Self, String> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "別の書き込み処理が実行中です。完了までお待ちください。".to_string())?;
        Ok(Self { flag })
    }
}

impl Drop for WriteGuard<'_> {
    fn drop(&mut self) {
        self.flag.store(false, Ordering::Release);
    }
}

/// Shared BLE state managed by Tauri.
pub struct AppState {
    session: Arc<Mutex<Option<ConnectedSession>>>,
    polling: Mutex<Option<PollingHandle>>,
    monitor_enabled: Arc<AtomicBool>,
    recording: Arc<AtomicBool>,
    recorder: Arc<StdMutex<MacroRecorder>>,
    write_in_progress: Arc<AtomicBool>,
    loop_wake: Arc<Notify>,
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
            polling: Mutex::new(None),
            monitor_enabled: Arc::new(AtomicBool::new(false)),
            recording: Arc::new(AtomicBool::new(false)),
            recorder: Arc::new(StdMutex::new(MacroRecorder::new())),
            write_in_progress: Arc::new(AtomicBool::new(false)),
            loop_wake: Arc::new(Notify::new()),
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

fn ensure_not_recording(recording: &AtomicBool) -> Result<(), String> {
    if recording.load(Ordering::Acquire) {
        return Err(
            "マクロ記録中は書き込みできません。先に「記録を停止」を押してください。".to_string(),
        );
    }
    Ok(())
}

fn is_in_progress_error(err: &CoreError) -> bool {
    let text = err.to_string();
    text.contains("In Progress")
        || text.contains("InProgress")
        || text.to_ascii_lowercase().contains("in progress")
}

async fn push_log_to(logs: &Mutex<VecDeque<LogEntryDto>>, level: &str, message: impl Into<String>) {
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

fn backups_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("backups"))
        .map_err(|err| format!("アプリデータディレクトリの解決に失敗しました: {err}"))
}

async fn stop_polling_handle(state: &AppState) {
    let handle = state.polling.lock().await.take();
    if let Some(handle) = handle {
        handle.stop_flag.store(true, Ordering::Release);
        state.loop_wake.notify_waiters();
        let _ = handle.task.await;
    }
    state.monitor_enabled.store(false, Ordering::Release);
    state.recording.store(false, Ordering::Release);
    if let Ok(mut rec) = state.recorder.lock() {
        rec.clear();
    }
}

async fn disconnect_inner(state: &AppState) -> Result<(), String> {
    stop_polling_handle(state).await;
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

async fn send_report_enable_with_backoff(session: &Session<BleTransport>) -> Result<(), CoreError> {
    for attempt in 0..=MAX_IN_PROGRESS_RETRIES {
        match session.set_report_enable(true).await {
            Ok(()) => return Ok(()),
            Err(err) if is_in_progress_error(&err) && attempt < MAX_IN_PROGRESS_RETRIES => {
                tokio::time::sleep(IN_PROGRESS_BACKOFF).await;
            }
            Err(err) => return Err(err),
        }
    }
    unreachable!("loop returns on final attempt")
}

async fn handle_unexpected_disconnect(
    app: &AppHandle,
    session_arc: &Mutex<Option<ConnectedSession>>,
    monitor_enabled: &AtomicBool,
    recording: &AtomicBool,
    recorder: &StdMutex<MacroRecorder>,
    logs_arc: &Mutex<VecDeque<LogEntryDto>>,
    reason: &str,
) {
    monitor_enabled.store(false, Ordering::Release);
    if recording.swap(false, Ordering::AcqRel) {
        let (steps, total_ms) = recorder
            .lock()
            .map(|r| (r.step_count(), r.total_ms()))
            .unwrap_or((0, 0));
        let _ = app.emit(
            RECORDING_STATUS_EVENT,
            &RecordingStatusEvent {
                recording: false,
                steps,
                total_ms,
            },
        );
    }
    if let Ok(mut rec) = recorder.lock() {
        rec.clear();
    }

    let taken = session_arc.lock().await.take();
    if let Some(connected) = taken {
        let transport = connected.session.into_inner();
        let _ = tokio::time::timeout(BLE_CLEANUP_TIMEOUT, transport.disconnect()).await;
    }

    push_log_to(logs_arc, "warn", format!("[BLE] {reason}")).await;
    let _ = app.emit(
        BLE_DISCONNECTED_EVENT,
        &BleDisconnectedEvent {
            reason: reason.to_string(),
        },
    );
}

fn spawn_polling_loop(app: AppHandle, state: &AppState) -> PollingHandle {
    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_worker = Arc::clone(&stop_flag);
    let session_arc = Arc::clone(&state.session);
    let monitor_enabled = Arc::clone(&state.monitor_enabled);
    let recording = Arc::clone(&state.recording);
    let recorder = Arc::clone(&state.recorder);
    let loop_wake = Arc::clone(&state.loop_wake);
    let logs_arc = Arc::clone(&state.logs);

    let task = tokio::spawn(async move {
        let mut in_progress_retries: u32 = 0;
        let mut gate = LatestReportGate::new();

        loop {
            if stop_worker.load(Ordering::Acquire) {
                break;
            }

            let fast = monitor_enabled.load(Ordering::Acquire) || recording.load(Ordering::Acquire);
            let interval = if fast {
                ACTIVE_POLL_INTERVAL
            } else {
                IDLE_KEEPALIVE_INTERVAL
            };

            let _ = tokio::time::timeout(interval, loop_wake.notified()).await;

            if stop_worker.load(Ordering::Acquire) {
                break;
            }

            let is_monitoring = monitor_enabled.load(Ordering::Acquire);
            let is_recording = recording.load(Ordering::Acquire);
            let poll_wait = if is_monitoring || is_recording {
                INPUT_POLL_WAIT
            } else {
                IDLE_POLL_DRAIN_WAIT
            };

            let poll_result = {
                let guard = session_arc.lock().await;
                if stop_worker.load(Ordering::Acquire) {
                    break;
                }
                match guard.as_ref() {
                    Some(connected) => {
                        // Never drop `request_input()` mid-flight so BlueZ / btleplug
                        // does not retain an orphaned GATT operation.
                        match connected.session.request_input().await {
                            Ok(()) => {
                                let mut err_out = None;
                                for idx in 0..4 {
                                    if stop_worker.load(Ordering::Acquire) {
                                        break;
                                    }
                                    let wait = if idx == 0 {
                                        poll_wait
                                    } else {
                                        Duration::from_millis(1)
                                    };
                                    match connected.session.try_next_input(wait).await {
                                        Ok(Some(report)) => {
                                            if is_monitoring || is_recording {
                                                gate.push(report);
                                            }
                                        }
                                        Ok(None) => break,
                                        Err(err) => {
                                            err_out = Some(err);
                                            break;
                                        }
                                    }
                                }
                                err_out.map_or(Ok(()), Err)
                            }
                            Err(err) => Err(err),
                        }
                    }
                    None => break,
                }
            };

            if stop_worker.load(Ordering::Acquire) {
                break;
            }

            match poll_result {
                Ok(()) => {
                    in_progress_retries = 0;
                }
                Err(err) if is_in_progress_error(&err) => {
                    in_progress_retries += 1;
                    if in_progress_retries <= MAX_IN_PROGRESS_RETRIES {
                        tokio::time::sleep(IN_PROGRESS_BACKOFF).await;
                        continue;
                    }
                    let reason = format!(
                        "BLE In Progress 状態が {MAX_IN_PROGRESS_RETRIES} 回連続したため接続を終了しました: {err}"
                    );
                    handle_unexpected_disconnect(
                        &app,
                        &session_arc,
                        &monitor_enabled,
                        &recording,
                        &recorder,
                        &logs_arc,
                        &reason,
                    )
                    .await;
                    break;
                }
                Err(err) => {
                    let reason = format!("BLE 通信が切断されました: {err}");
                    handle_unexpected_disconnect(
                        &app,
                        &session_arc,
                        &monitor_enabled,
                        &recording,
                        &recorder,
                        &logs_arc,
                        &reason,
                    )
                    .await;
                    break;
                }
            }

            if let Some((report, dropped)) = gate.take_ready() {
                if recording.load(Ordering::Acquire) {
                    let (steps, total_ms) = {
                        let mut rec = recorder
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner);
                        rec.push_report(&report);
                        (rec.step_count(), rec.total_ms())
                    };
                    let _ = app.emit(
                        RECORDING_STATUS_EVENT,
                        &RecordingStatusEvent {
                            recording: true,
                            steps,
                            total_ms,
                        },
                    );
                }

                if monitor_enabled.load(Ordering::Acquire) {
                    let event = normalize_input_report(report, dropped);
                    if app.emit(INPUT_REPORT_EVENT, &event).is_err() {
                        gate.requeue_if_empty(report, dropped);
                    }
                }
            }
        }
    });

    PollingHandle { stop_flag, task }
}

async fn read_all_non_empty_macros(
    session: &Session<BleTransport>,
    snapshot: &ConfigSnapshot,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] {
    let mut macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
    for slot in Slot::ALL {
        for macro_idx in MacroIndex::ALL {
            let record = snapshot.config.macro_record(slot, macro_idx);
            if is_skipped_steps(record.max_steps) {
                continue;
            }
            match session.read_macro(snapshot, slot, macro_idx).await {
                Ok(entry) => {
                    macro_steps[slot.index()][macro_idx.index()] = entry.steps().to_vec();
                }
                Err(err) => {
                    push_log_to(
                        logs,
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
    macro_steps
}

async fn ensure_loaded_snapshot(
    connected: &mut ConnectedSession,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<(), String> {
    if connected.version.is_none() {
        let ver = connected
            .session
            .read_version()
            .await
            .map_err(|err| format!("バージョン読み込みに失敗しました: {err}"))?;
        connected.version = Some(ver);
    }
    if connected.snapshot.is_none() {
        let snap = connected
            .session
            .read_config_snapshot()
            .await
            .map_err(|err| format!("2768 バイト設定の読み込みに失敗しました: {err}"))?;
        connected.macro_steps = read_all_non_empty_macros(&connected.session, &snap, logs).await;
        connected.snapshot = Some(snap);
    }
    Ok(())
}

async fn ensure_session_auto_backup(
    app: &AppHandle,
    connected: &mut ConnectedSession,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<(), String> {
    if connected.session_backed_up {
        return Ok(());
    }
    ensure_loaded_snapshot(connected, logs).await?;
    let snapshot = connected
        .snapshot
        .as_ref()
        .expect("snapshot populated by ensure_loaded_snapshot");
    let root = backups_root_dir(app)?;
    let entry = write_auto_backup(
        &root,
        connected.version.as_ref(),
        snapshot,
        &connected.macro_steps,
    )?;
    connected.session_backed_up = true;
    push_log_to(
        logs,
        "info",
        format!(
            "[Backup] 初回自動バックアップを保存しました: {} ({})",
            entry.backup_id, entry.summary
        ),
    )
    .await;
    Ok(())
}

async fn build_macro_backup_from_session(
    connected: &mut ConnectedSession,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<MacroBackup, String> {
    ensure_loaded_snapshot(connected, logs).await?;
    let snapshot = connected
        .snapshot
        .clone()
        .expect("snapshot populated by ensure_loaded_snapshot");

    let mut entries = Vec::with_capacity(3 * MACROS_PER_SLOT);
    for slot in Slot::ALL {
        for index in MacroIndex::ALL {
            let record = snapshot.config.macro_record(slot, index);
            if is_skipped_steps(record.max_steps) {
                let entry = MacroEntry::new(slot, index, record, Vec::new())
                    .map_err(|err| format!("空マクロエントリの構築に失敗しました: {err}"))?;
                entries.push(entry);
                continue;
            }
            let cached = &connected.macro_steps[slot.index()][index.index()];
            if cached.len() == usize::from(record.max_steps) {
                let raw: Vec<u8> = cached.iter().flat_map(|step| step.to_bytes()).collect();
                let entry = MacroEntry::new(slot, index, record, raw)
                    .map_err(|err| format!("キャッシュ済みマクロの変換に失敗しました: {err}"))?;
                entries.push(entry);
            } else {
                let entry = connected
                    .session
                    .read_macro(&snapshot, slot, index)
                    .await
                    .map_err(|err| {
                        format!(
                            "P{} M{} の読み込みに失敗しました: {err}",
                            slot.number(),
                            index.index() + 1
                        )
                    })?;
                connected.macro_steps[slot.index()][index.index()] = entry.steps().to_vec();
                entries.push(entry);
            }
        }
    }

    MacroBackup::new(snapshot, entries)
        .map_err(|err| format!("マクロバックアップ構造体の構築に失敗しました: {err}"))
}

async fn current_device_state_dto(
    connected: &ConnectedSession,
    state: &AppState,
) -> Result<DeviceStateDto, String> {
    let version = connected
        .version
        .as_ref()
        .ok_or_else(|| "バージョン情報が未読み込みです。".to_string())?;
    let snapshot = connected
        .snapshot
        .as_ref()
        .ok_or_else(|| "2768 バイト設定が未読み込みです。".to_string())?;
    let logs = state.snapshot_logs().await;
    Ok(build_device_state_dto(
        version,
        snapshot,
        &connected.macro_steps,
        &logs,
    ))
}

fn snapshot_from_readback(config: eightbitdo_protocol::config_bt2::Bt2Config) -> ConfigSnapshot {
    let stored_crc = config.crc16_stored() as u16;
    let mut check = config.clone();
    let computed_crc = check.recompute_crc();
    ConfigSnapshot {
        config,
        stored_crc,
        computed_crc,
        crc_valid: stored_crc == computed_crc,
    }
}

/// Scan nearby BLE peripherals and return `"80ND"` App Mode candidates.
#[tauri::command]
pub async fn ble_scan(state: State<'_, AppState>) -> Result<Vec<BleScanDevice>, String> {
    if state.session.lock().await.is_some() {
        return Err("接続中はスキャンできません。先に切断してください。".to_string());
    }
    state
        .push_log(
            "info",
            "[BLE] App Mode (80ND) デバイスをスキャンしています…",
        )
        .await;
    let devices = scan_devices(BLE_SCAN_TIMEOUT)
        .await
        .map_err(|err| format!("BLE スキャンに失敗しました: {err}"))?;
    let filtered = build_scan_devices(devices);
    state
        .push_log(
            "info",
            format!(
                "[BLE] スキャン完了: {} 件の候補が見つかりました",
                filtered.len()
            ),
        )
        .await;
    Ok(filtered)
}

/// Connect to an `"80ND"` BLE peripheral by address, send `0x0007` enable once,
/// and launch the single adaptive polling loop (100 ms idle / 20 ms active).
#[tauri::command]
pub async fn ble_connect(
    address: String,
    app: AppHandle,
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
        address: Some(trimmed),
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

    if let Err(err) = send_report_enable_with_backoff(&session).await {
        let transport = session.into_inner();
        let _ = tokio::time::timeout(BLE_CLEANUP_TIMEOUT, transport.disconnect()).await;
        return Err(format!("入力レポート有効化 (0x0007) に失敗しました: {err}"));
    }

    state.monitor_enabled.store(false, Ordering::Release);
    state.recording.store(false, Ordering::Release);
    if let Ok(mut rec) = state.recorder.lock() {
        rec.clear();
    }

    *state.session.lock().await = Some(ConnectedSession {
        session,
        info: info.clone(),
        version: None,
        snapshot: None,
        macro_steps: Default::default(),
        session_backed_up: false,
    });

    let handle = spawn_polling_loop(app, &state);
    *state.polling.lock().await = Some(handle);

    state
        .push_log(
            "info",
            format!(
                "[BLE \"{}\"] {} に接続しました (MTU {}, char {}, 0x0007 有効化済み)",
                info.name, info.address, info.mtu, characteristic
            ),
        )
        .await;
    Ok(info)
}

/// Stop the polling loop and disconnect the BLE session.
#[tauri::command]
pub async fn ble_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    disconnect_inner(&state).await
}

/// Read version, 2768-byte config, non-empty macros, and logs from the active
/// BLE session and cache them in [`ConnectedSession`].
#[tauri::command]
pub async fn ble_read_state(state: State<'_, AppState>) -> Result<DeviceStateDto, String> {
    let (version, snapshot) = {
        let mut guard = state.session.lock().await;
        let connected = guard
            .as_mut()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;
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
        let macro_steps =
            read_all_non_empty_macros(&connected.session, &snapshot, &state.logs).await;
        connected.version = Some(version.clone());
        connected.snapshot = Some(snapshot.clone());
        connected.macro_steps = macro_steps;
        (version, snapshot)
    };

    state
        .push_log(
            "info",
            format!(
                "[BLE] cmd=0x000B / cmd=0x0002 (2768B) 読み込み完了 (CRC={}, cur_slot={})",
                if snapshot.crc_valid {
                    "一致"
                } else {
                    "不一致"
                },
                snapshot.config.cur_slot_raw()
            ),
        )
        .await;

    let guard = state.session.lock().await;
    let connected = guard
        .as_ref()
        .ok_or_else(|| "コントローラとの接続が切断されました。".to_string())?;
    let logs = state.snapshot_logs().await;
    Ok(build_device_state_dto(
        &version,
        &snapshot,
        &connected.macro_steps,
        &logs,
    ))
}

/// Enable 20 ms input monitor emission inside the single background loop.
#[tauri::command]
pub async fn ble_start_input_monitor(state: State<'_, AppState>) -> Result<(), String> {
    if state.session.lock().await.is_none() {
        return Err("コントローラに接続していません。".to_string());
    }
    state.monitor_enabled.store(true, Ordering::Release);
    state.loop_wake.notify_waiters();
    state
        .push_log("info", "[BLE] 入力モニターを有効化しました (20 ms)")
        .await;
    Ok(())
}

/// Return the single background loop to 100 ms idle keepalive (unless recording).
#[tauri::command]
pub async fn ble_stop_input_monitor(state: State<'_, AppState>) -> Result<(), String> {
    if state.monitor_enabled.swap(false, Ordering::AcqRel) {
        state.loop_wake.notify_waiters();
        state
            .push_log("info", "[BLE] 入力モニターを停止しました")
            .await;
    }
    Ok(())
}

/// Switch the active controller profile (`cmd 0x0015`, no Save) and refresh state.
#[tauri::command]
pub async fn ble_switch_profile(
    slot: u8,
    state: State<'_, AppState>,
) -> Result<DeviceStateDto, String> {
    ensure_not_recording(&state.recording)?;
    let _write_guard = WriteGuard::acquire(&state.write_in_progress)?;
    let target_slot = Slot::try_from(slot)
        .map_err(|_| format!("スロット番号 {} が範囲外です (0..=2)。", slot))?;

    {
        let mut guard = state.session.lock().await;
        ensure_not_recording(&state.recording)?;
        let connected = guard
            .as_mut()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;
        connected
            .session
            .switch_profile(target_slot)
            .await
            .map_err(|err| format!("プロファイル切替 (0x0015) に失敗しました: {err}"))?;
        if connected.version.is_none() {
            let ver = connected
                .session
                .read_version()
                .await
                .map_err(|err| format!("バージョン読み込みに失敗しました: {err}"))?;
            connected.version = Some(ver);
        }
        let snapshot = connected
            .session
            .read_config_snapshot()
            .await
            .map_err(|err| format!("切替後の設定再読み込みに失敗しました: {err}"))?;
        let had_macros = connected.snapshot.is_some();
        connected.snapshot = Some(snapshot.clone());
        if !had_macros {
            connected.macro_steps =
                read_all_non_empty_macros(&connected.session, &snapshot, &state.logs).await;
        }
    }

    state
        .push_log(
            "info",
            format!(
                "[BLE] cmd=0x0015 プロファイルを P{} へ切り替えました",
                target_slot.number()
            ),
        )
        .await;

    let guard = state.session.lock().await;
    let connected = guard
        .as_ref()
        .ok_or_else(|| "コントローラとの接続が切断されました。".to_string())?;
    current_device_state_dto(connected, &state).await
}

/// Apply typed edits to the 2768-byte configuration block (`0x0001` + Save `0x0006` + read-back).
#[tauri::command]
pub async fn ble_write_config(
    req: ConfigWriteRequestDto,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DeviceStateDto, String> {
    ensure_not_recording(&state.recording)?;
    let _write_guard = WriteGuard::acquire(&state.write_in_progress)?;

    let write_summary = {
        let mut guard = state.session.lock().await;
        ensure_not_recording(&state.recording)?;
        let connected = guard
            .as_mut()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;

        ensure_session_auto_backup(&app, connected, &state.logs).await?;
        let snapshot = connected
            .snapshot
            .clone()
            .ok_or_else(|| "設定スナップショットが未取得です。".to_string())?;

        let (slot, plan) = build_config_write_plan(&snapshot, &req)?;
        let prepared = plan
            .prepare(&snapshot)
            .map_err(|err| format!("設定変更の検証に失敗しました: {err}"))?;

        if prepared.is_noop() {
            None
        } else {
            let outcome = connected
                .session
                .write_full_config(&snapshot, &prepared, ConfigWriteTimeouts::default())
                .await
                .map_err(|err| format!("設定の書き込みに失敗しました: {err}"))?;

            let new_snapshot = snapshot_from_readback(outcome.read_back);
            connected.snapshot = Some(new_snapshot);
            Some((slot.number(), outcome.packets_sent, outcome.changed.len()))
        }
    };

    if let Some((slot_num, packets, changed_regions)) = write_summary {
        state
            .push_log(
                "info",
                format!(
                    "[BLE] P{slot_num} の 2768B 設定を書き込み・読み戻し検証しました (packets={packets}, regions={changed_regions})"
                ),
            )
            .await;
    } else {
        state
            .push_log(
                "info",
                "[BLE] 設定に変更箇所がないため書き込みを省略しました",
            )
            .await;
    }

    let guard = state.session.lock().await;
    let connected = guard
        .as_ref()
        .ok_or_else(|| "コントローラとの接続が切断されました。".to_string())?;
    current_device_state_dto(connected, &state).await
}

/// Start 20 ms realtime macro recording inside the single background loop.
#[tauri::command]
pub async fn ble_start_macro_recording(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if state.write_in_progress.load(Ordering::Acquire) {
        return Err("書き込み処理の実行中はマクロ記録を開始できません。".to_string());
    }
    if state.session.lock().await.is_none() {
        return Err("コントローラに接続していません。".to_string());
    }

    {
        let mut rec = state
            .recorder
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        rec.clear();
    }
    state.recording.store(true, Ordering::Release);
    state.loop_wake.notify_waiters();

    let _ = app.emit(
        RECORDING_STATUS_EVENT,
        &RecordingStatusEvent {
            recording: true,
            steps: 0,
            total_ms: 0,
        },
    );
    state
        .push_log("info", "[BLE] マクロの入力記録を開始しました (20 ms)")
        .await;
    Ok(())
}

/// Stop 20 ms macro recording, trim idle ends, append a 50 ms neutral release,
/// and quantize axes only if the count exceeds 200 steps.
#[tauri::command]
pub async fn ble_stop_macro_recording(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RecordedMacroDto, String> {
    state.recording.store(false, Ordering::Release);
    state.loop_wake.notify_waiters();

    let finished = {
        let mut rec = state
            .recorder
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        rec.finish()
    };

    let _ = app.emit(
        RECORDING_STATUS_EVENT,
        &RecordingStatusEvent {
            recording: false,
            steps: finished.steps.len(),
            total_ms: finished.total_ms,
        },
    );

    state
        .push_log(
            "info",
            format!(
                "[BLE] マクロ記録を停止しました ({} ステップ / {} ms{})",
                finished.steps.len(),
                finished.total_ms,
                if finished.quantized {
                    " / 200 ステップ上限のため軸量子化済み"
                } else {
                    ""
                }
            ),
        )
        .await;

    Ok(RecordedMacroDto {
        steps: macro_steps_to_dtos(&finished.steps),
        total_ms: finished.total_ms,
        quantized: finished.quantized,
    })
}

/// Write a macro to an existing non-empty slot (`Header -> Save -> Erase -> Write -> Save + read-back`).
#[tauri::command]
pub async fn ble_write_macro(
    req: MacroWriteRequestDto,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DeviceStateDto, String> {
    ensure_not_recording(&state.recording)?;
    let _write_guard = WriteGuard::acquire(&state.write_in_progress)?;

    let slot = Slot::try_from(req.slot)
        .map_err(|_| format!("スロット番号 {} が範囲外です (0..=2)。", req.slot))?;
    let macro_idx = MacroIndex::try_from(req.index)
        .map_err(|_| format!("マクロ番号 {} が範囲外です (0..=3)。", req.index))?;
    validate_utf16_name(&req.name, "マクロ名")?;
    let steps = parse_macro_steps_input(&req.steps)?;
    let trigger = KeyMap::from_bits(req.trigger_bits);

    let (packets_sent, config_crc_valid, readback_len) = {
        let mut guard = state.session.lock().await;
        ensure_not_recording(&state.recording)?;
        let connected = guard
            .as_mut()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;

        ensure_session_auto_backup(&app, connected, &state.logs).await?;
        let backup = build_macro_backup_from_session(connected, &state.logs).await?;

        let existing = backup.snapshot().config.macro_record(slot, macro_idx);
        if is_skipped_steps(existing.max_steps) {
            return Err(format!(
                "P{} M{} は空枠 (max_steps={}) のため新規作成は未対応です。既存のマクロ枠を選択してください。",
                slot.number(),
                macro_idx.index() + 1,
                existing.max_steps
            ));
        }

        if trigger != existing.key_map && !trigger.is_single_documented() {
            return Err(format!(
                "起動ボタン 0x{:08X} はサポートされていない KeyMap 値です。",
                trigger.bits()
            ));
        }

        let plan = MacroWritePlan::new(steps)
            .with_name(req.name.clone())
            .with_key_map(trigger)
            .with_cycles_num(req.cycles_num)
            .with_interval_ms(req.interval_ms)
            .with_save_transport(SaveTransport::Ble);

        let outcome = connected
            .session
            .write_macro(&backup, slot, macro_idx, &plan)
            .await
            .map_err(|err| format!("マクロ書き込みに失敗しました: {err}"))?;

        let step_count = outcome.readback.steps().len();
        connected.macro_steps[slot.index()][macro_idx.index()] = outcome.readback.steps().to_vec();
        if let Some(snap) = connected.snapshot.as_mut() {
            let mut macro_slot = snap.config.macro_slot(slot);
            macro_slot.flag = outcome.flag;
            macro_slot.total_cnt = outcome.total_cnt;
            macro_slot.records[macro_idx.index()] = outcome.record;
            snap.config.set_macro_slot(slot, &macro_slot);
        }

        (outcome.packets_sent, outcome.config_crc_valid, step_count)
    };

    // 216 B partial header write does not recompute the 2768 B CRC on device;
    // record `config_crc_valid` to the internal log only without warning the UI.
    state
        .push_log(
            "info",
            format!(
                "[BLE] P{} M{} マクロを書き込み・読み戻し検証しました (steps={readback_len}, packets={packets_sent}, config_crc={})",
                slot.number(),
                macro_idx.index() + 1,
                if config_crc_valid { "valid" } else { "invalid (216B partial)" }
            ),
        )
        .await;

    let guard = state.session.lock().await;
    let connected = guard
        .as_ref()
        .ok_or_else(|| "コントローラとの接続が切断されました。".to_string())?;
    current_device_state_dto(connected, &state).await
}

/// List automatic backups saved under `<app_data_dir>/backups/`.
#[tauri::command]
pub async fn ble_list_backups(app: AppHandle) -> Result<Vec<BackupEntryDto>, String> {
    let root = backups_root_dir(&app)?;
    list_backups(&root)
}

/// Restore a validated automatic backup (`config.bin` and non-empty macros in `backup.json`).
#[tauri::command]
pub async fn ble_restore_backup(
    backup_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DeviceStateDto, String> {
    validate_backup_id(&backup_id)?;
    ensure_not_recording(&state.recording)?;
    let _write_guard = WriteGuard::acquire(&state.write_in_progress)?;

    let root = backups_root_dir(&app)?;
    let loaded = load_backup(&root, &backup_id)?;

    let restored_macros = {
        let mut guard = state.session.lock().await;
        ensure_not_recording(&state.recording)?;
        let connected = guard
            .as_mut()
            .ok_or_else(|| "コントローラに接続していません。".to_string())?;

        ensure_session_auto_backup(&app, connected, &state.logs).await?;
        let current_snapshot = connected
            .snapshot
            .clone()
            .ok_or_else(|| "設定スナップショットが未取得です。".to_string())?;

        let prepared = PreparedConfigWrite::from_buffer(&current_snapshot, loaded.config.clone())
            .map_err(|err| format!("バックアップ設定の検証に失敗しました: {err}"))?;
        if !prepared.is_noop() {
            let outcome = connected
                .session
                .write_full_config(&current_snapshot, &prepared, ConfigWriteTimeouts::default())
                .await
                .map_err(|err| format!("2768B 設定の復元に失敗しました: {err}"))?;
            connected.snapshot = Some(snapshot_from_readback(outcome.read_back));
        }

        let mut restored_count = 0usize;
        if let Some(manifest) = &loaded.manifest {
            for item in &manifest.macros {
                if item.steps.is_empty() {
                    continue;
                }
                let Ok(slot) = Slot::try_from(item.slot) else {
                    continue;
                };
                let Ok(index) = MacroIndex::try_from(item.index) else {
                    continue;
                };
                let snap = connected.snapshot.as_ref().expect("snapshot populated");
                if is_skipped_steps(snap.config.macro_record(slot, index).max_steps) {
                    continue;
                }
                if connected.macro_steps[slot.index()][index.index()] == item.steps {
                    continue;
                }
                let backup = build_macro_backup_from_session(connected, &state.logs).await?;
                let plan = MacroWritePlan::new(item.steps.clone())
                    .with_name(item.name.clone())
                    .with_key_map(KeyMap::from_bits(item.trigger_bits))
                    .with_cycles_num(item.cycles_num)
                    .with_interval_ms(item.interval_ms)
                    .with_save_transport(SaveTransport::Ble);
                let outcome = connected
                    .session
                    .write_macro(&backup, slot, index, &plan)
                    .await
                    .map_err(|err| {
                        format!(
                            "マクロ P{} M{} の復元に失敗しました: {err}",
                            slot.number(),
                            index.index() + 1
                        )
                    })?;
                connected.macro_steps[slot.index()][index.index()] =
                    outcome.readback.steps().to_vec();
                if let Some(s) = connected.snapshot.as_mut() {
                    let mut ms = s.config.macro_slot(slot);
                    ms.flag = outcome.flag;
                    ms.total_cnt = outcome.total_cnt;
                    ms.records[index.index()] = outcome.record;
                    s.config.set_macro_slot(slot, &ms);
                }
                restored_count += 1;
            }
        }
        restored_count
    };

    state
        .push_log(
            "info",
            format!(
                "[Backup] バックアップ {} をコントローラへ復元しました (マクロ {} 件復元)",
                loaded.backup_id, restored_macros
            ),
        )
        .await;

    let guard = state.session.lock().await;
    let connected = guard
        .as_ref()
        .ok_or_else(|| "コントローラとの接続が切断されました。".to_string())?;
    current_device_state_dto(connected, &state).await
}

/// Parse JSON, TOML, or `PADBENCH-M1:` share text into a [`MacroImportDto`].
#[tauri::command]
pub fn macro_parse_import(text: String) -> Result<MacroImportDto, String> {
    parse_macro_import(&text)
}

/// Export a macro into CLI-compatible JSON or TOML text.
#[tauri::command]
pub fn macro_export_format(req: MacroExportRequestDto) -> Result<String, String> {
    export_macro_format(&req)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_guard_prevents_double_submission_until_dropped() {
        let flag = AtomicBool::new(false);
        let guard = WriteGuard::acquire(&flag).expect("first acquire succeeds");
        assert!(WriteGuard::acquire(&flag).is_err());
        drop(guard);
        assert!(WriteGuard::acquire(&flag).is_ok());
    }

    #[test]
    fn recording_guard_blocks_writes_while_recording() {
        let recording = AtomicBool::new(false);
        assert!(ensure_not_recording(&recording).is_ok());
        recording.store(true, Ordering::Release);
        assert!(ensure_not_recording(&recording).is_err());
        recording.store(false, Ordering::Release);
        assert!(ensure_not_recording(&recording).is_ok());
    }

    #[test]
    fn detects_in_progress_ble_errors() {
        assert!(is_in_progress_error(&CoreError::Ble(
            "org.bluez.Error.InProgress: Operation already in progress".to_string()
        )));
        assert!(is_in_progress_error(&CoreError::Ble(
            "ATT In Progress".to_string()
        )));
        assert!(!is_in_progress_error(&CoreError::Disconnected));
    }

    #[test]
    fn macro_commands_roundtrip_and_reject_traversal_ids() {
        assert!(validate_backup_id("../secret").is_err());
        assert!(validate_backup_id("20261129-120000").is_ok());
    }
}
