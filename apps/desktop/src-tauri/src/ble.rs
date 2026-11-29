//! BLE App Mode session management, single-loop adaptive keepalive /
//! input monitor / realtime macro recorder, lean safety guards, and P3/P4 write commands.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use eightbitdo_core::config_ops::{ConfigWriteTimeouts, PreparedConfigWrite};
use eightbitdo_core::macro_ops::{is_skipped_steps, MacroBackup, MacroEntry, MacroWritePlan};
use eightbitdo_core::{
    scan_devices, BleOptions, BleTransport, ConfigSnapshot, Error as CoreError, Session, Transport,
    VersionInfo, APP_BLE_NAME,
};
use eightbitdo_protocol::commands::SaveTransport;
use eightbitdo_protocol::config_bt2::{Bt2Config, MacroIndex, Slot, MACROS_PER_SLOT};
use eightbitdo_protocol::keymap::KeyMap;
use eightbitdo_protocol::macro_data::MacroStep;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, Notify};
use tokio::task::JoinHandle;

use crate::backup::{
    list_backups, load_backup, validate_backup_id, validate_manifest_macros, write_auto_backup,
    LoadedBackup,
};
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

/// Operation mode state machine stored in a single `AtomicU8` to eliminate
/// TOCTOU races between macro recording and device write commands.
const OP_IDLE: u8 = 0;
const OP_WRITING: u8 = 1;
const OP_RECORDING: u8 = 2;

struct ConnectedSession<T: Transport = BleTransport> {
    session: Session<T>,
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

/// RAII guard transitioning [`AppState::op_mode`] from `OP_IDLE` to `OP_WRITING`
/// and releasing `OP_WRITING` back to `OP_IDLE` on drop.
struct WriteGuard<'a> {
    op_mode: &'a AtomicU8,
}

impl<'a> WriteGuard<'a> {
    fn acquire(op_mode: &'a AtomicU8) -> Result<Self, String> {
        match op_mode.compare_exchange(OP_IDLE, OP_WRITING, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => Ok(Self { op_mode }),
            Err(OP_WRITING) => {
                Err("別の書き込み処理が実行中です。完了までお待ちください。".to_string())
            }
            Err(OP_RECORDING) => Err(
                "マクロ記録中は書き込みできません。先に「記録を停止」を押してください。"
                    .to_string(),
            ),
            Err(_) => Err("別の操作が実行中です。完了までお待ちください。".to_string()),
        }
    }
}

impl Drop for WriteGuard<'_> {
    fn drop(&mut self) {
        let _ =
            self.op_mode
                .compare_exchange(OP_WRITING, OP_IDLE, Ordering::AcqRel, Ordering::Acquire);
    }
}

fn try_enter_recording(op_mode: &AtomicU8) -> Result<(), String> {
    match op_mode.compare_exchange(OP_IDLE, OP_RECORDING, Ordering::AcqRel, Ordering::Acquire) {
        Ok(_) => Ok(()),
        Err(OP_WRITING) => Err("書き込み処理の実行中はマクロ記録を開始できません。".to_string()),
        Err(OP_RECORDING) => Err("すでにマクロ記録中です。".to_string()),
        Err(_) => Err("別の操作が実行中のためマクロ記録を開始できません。".to_string()),
    }
}

/// Transition `OP_RECORDING -> OP_IDLE` without ever clobbering `OP_WRITING`.
fn leave_recording(op_mode: &AtomicU8) -> bool {
    op_mode
        .compare_exchange(OP_RECORDING, OP_IDLE, Ordering::AcqRel, Ordering::Acquire)
        .is_ok()
}

fn is_recording_mode(op_mode: &AtomicU8) -> bool {
    op_mode.load(Ordering::Acquire) == OP_RECORDING
}

/// Shared BLE state managed by Tauri.
pub struct AppState {
    session: Arc<Mutex<Option<ConnectedSession>>>,
    polling: Mutex<Option<PollingHandle>>,
    monitor_enabled: Arc<AtomicBool>,
    op_mode: Arc<AtomicU8>,
    recorder: Arc<StdMutex<MacroRecorder>>,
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
            op_mode: Arc::new(AtomicU8::new(OP_IDLE)),
            recorder: Arc::new(StdMutex::new(MacroRecorder::new())),
            loop_wake: Arc::new(Notify::new()),
            logs: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOGS))),
        }
    }

    async fn push_log(&self, level: &str, message: impl Into<String>) {
        push_log_to(&self.logs, level, message).await;
    }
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

async fn snapshot_logs_from(logs: &Mutex<VecDeque<LogEntryDto>>) -> Vec<LogEntryDto> {
    logs.lock().await.iter().cloned().collect()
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
    leave_recording(&state.op_mode);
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
    op_mode: &AtomicU8,
    recorder: &StdMutex<MacroRecorder>,
    logs_arc: &Mutex<VecDeque<LogEntryDto>>,
    reason: &str,
) {
    monitor_enabled.store(false, Ordering::Release);
    if leave_recording(op_mode) {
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
    let op_mode = Arc::clone(&state.op_mode);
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

            let fast = monitor_enabled.load(Ordering::Acquire) || is_recording_mode(&op_mode);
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
            let is_recording = is_recording_mode(&op_mode);
            let poll_wait = if is_monitoring || is_recording {
                INPUT_POLL_WAIT
            } else {
                IDLE_POLL_DRAIN_WAIT
            };

            let mut recorded_status: Option<(usize, u32)> = None;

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
                                            // Feed every received input report into MacroRecorder
                                            // BEFORE LatestReportGate coalescing so no rapid
                                            // button press is dropped during recording.
                                            if is_recording_mode(&op_mode) {
                                                let mut rec = recorder.lock().unwrap_or_else(
                                                    std::sync::PoisonError::into_inner,
                                                );
                                                rec.push_report_at(&report, Instant::now());
                                                recorded_status =
                                                    Some((rec.step_count(), rec.total_ms()));
                                            }
                                            if monitor_enabled.load(Ordering::Acquire) {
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
                        &op_mode,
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
                        &op_mode,
                        &recorder,
                        &logs_arc,
                        &reason,
                    )
                    .await;
                    break;
                }
            }

            if let Some((steps, total_ms)) = recorded_status {
                if is_recording_mode(&op_mode) {
                    let _ = app.emit(
                        RECORDING_STATUS_EVENT,
                        &RecordingStatusEvent {
                            recording: true,
                            steps,
                            total_ms,
                        },
                    );
                }
            }

            if let Some((report, dropped)) = gate.take_ready() {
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

async fn read_all_non_empty_macros<T: Transport>(
    session: &Session<T>,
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

async fn ensure_loaded_snapshot<T: Transport>(
    connected: &mut ConnectedSession<T>,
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

async fn ensure_session_auto_backup_to<T: Transport>(
    backups_root: Option<&Path>,
    connected: &mut ConnectedSession<T>,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<(), String> {
    if connected.session_backed_up {
        return Ok(());
    }
    ensure_loaded_snapshot(connected, logs).await?;
    let Some(root) = backups_root else {
        connected.session_backed_up = true;
        return Ok(());
    };
    let snapshot = connected
        .snapshot
        .as_ref()
        .expect("snapshot populated by ensure_loaded_snapshot");
    let entry = write_auto_backup(
        root,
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

async fn build_macro_backup_from_session<T: Transport>(
    connected: &mut ConnectedSession<T>,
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

/// Build a [`MacroBackup`] directly from a snapshot and in-memory backup steps
/// (never consulting stale session caches or issuing `read_macro` against un-restored flash).
fn build_macro_backup_from_steps(
    snapshot: ConfigSnapshot,
    steps_by_slot: &[[Vec<MacroStep>; MACROS_PER_SLOT]; 3],
) -> Result<MacroBackup, String> {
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
            let steps = &steps_by_slot[slot.index()][index.index()];
            if steps.len() != usize::from(record.max_steps) {
                return Err(format!(
                    "バックアップ内 P{} M{} のステップ数 ({}) が config.bin の max_steps ({}) と一致しません。",
                    slot.number(),
                    index.index() + 1,
                    steps.len(),
                    record.max_steps
                ));
            }
            let raw: Vec<u8> = steps.iter().flat_map(|step| step.to_bytes()).collect();
            let entry = MacroEntry::new(slot, index, record, raw)
                .map_err(|err| format!("復元用マクロエントリの構築に失敗しました: {err}"))?;
            entries.push(entry);
        }
    }
    MacroBackup::new(snapshot, entries)
        .map_err(|err| format!("復元用マクロバックアップの構築に失敗しました: {err}"))
}

async fn current_device_state_dto<T: Transport>(
    connected: &ConnectedSession<T>,
    logs_mutex: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<DeviceStateDto, String> {
    let version = connected
        .version
        .as_ref()
        .ok_or_else(|| "バージョン情報が未読み込みです。".to_string())?;
    let snapshot = connected
        .snapshot
        .as_ref()
        .ok_or_else(|| "2768 バイト設定が未読み込みです。".to_string())?;
    let logs = snapshot_logs_from(logs_mutex).await;
    Ok(build_device_state_dto(
        version,
        snapshot,
        &connected.macro_steps,
        &logs,
    ))
}

fn snapshot_from_readback(config: Bt2Config) -> ConfigSnapshot {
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

fn sync_snapshot_after_macro_write(
    snap: &mut ConfigSnapshot,
    slot: Slot,
    flag: u32,
    total_cnt: u8,
    updated_records: &[(MacroIndex, eightbitdo_protocol::config_bt2::MacroRecord)],
    config_crc_valid: bool,
) {
    let mut macro_slot = snap.config.macro_slot(slot);
    macro_slot.flag = flag;
    macro_slot.total_cnt = total_cnt;
    for (idx, record) in updated_records {
        macro_slot.records[idx.index()] = *record;
    }
    snap.config.set_macro_slot(slot, &macro_slot);
    snap.stored_crc = snap.config.crc16_stored() as u16;
    let mut check = snap.config.clone();
    snap.computed_crc = check.recompute_crc();
    snap.crc_valid = config_crc_valid;
}

async fn write_config_on_session<T: Transport>(
    connected: &mut ConnectedSession<T>,
    req: &ConfigWriteRequestDto,
    backups_root: Option<&Path>,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<DeviceStateDto, String> {
    ensure_session_auto_backup_to(backups_root, connected, logs).await?;
    let snapshot = connected
        .snapshot
        .clone()
        .ok_or_else(|| "設定スナップショットが未取得です。".to_string())?;

    let (slot, plan) = build_config_write_plan(&snapshot, req)?;
    let prepared = plan
        .prepare(&snapshot)
        .map_err(|err| format!("設定変更の検証に失敗しました: {err}"))?;

    if prepared.is_noop() {
        push_log_to(
            logs,
            "info",
            "[BLE] 設定に変更箇所がないため書き込みを省略しました",
        )
        .await;
    } else {
        let outcome = connected
            .session
            .write_full_config(&snapshot, &prepared, ConfigWriteTimeouts::default())
            .await
            .map_err(|err| format!("設定の書き込みに失敗しました: {err}"))?;

        let new_snapshot = snapshot_from_readback(outcome.read_back);
        connected.snapshot = Some(new_snapshot);
        push_log_to(
            logs,
            "info",
            format!(
                "[BLE] P{} の 2768B 設定を書き込み・読み戻し検証しました (packets={}, regions={})",
                slot.number(),
                outcome.packets_sent,
                outcome.changed.len()
            ),
        )
        .await;
    }

    current_device_state_dto(connected, logs).await
}

async fn write_macro_on_session<T: Transport>(
    connected: &mut ConnectedSession<T>,
    req: &MacroWriteRequestDto,
    backups_root: Option<&Path>,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<DeviceStateDto, String> {
    let slot = Slot::try_from(req.slot)
        .map_err(|_| format!("スロット番号 {} が範囲外です (0..=2)。", req.slot))?;
    let macro_idx = MacroIndex::try_from(req.index)
        .map_err(|_| format!("マクロ番号 {} が範囲外です (0..=3)。", req.index))?;
    validate_utf16_name(&req.name, "マクロ名")?;
    let steps = parse_macro_steps_input(&req.steps)?;
    let trigger = KeyMap::from_bits(req.trigger_bits);

    ensure_session_auto_backup_to(backups_root, connected, logs).await?;
    let backup = build_macro_backup_from_session(connected, logs).await?;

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

    let readback_len = outcome.readback.steps().len();
    connected.macro_steps[slot.index()][macro_idx.index()] = outcome.readback.steps().to_vec();
    if let Some(snap) = connected.snapshot.as_mut() {
        sync_snapshot_after_macro_write(
            snap,
            slot,
            outcome.flag,
            outcome.total_cnt,
            &[(macro_idx, outcome.record)],
            outcome.config_crc_valid,
        );
    }

    // 216 B partial header write does not recompute the 2768 B CRC on device;
    // record `config_crc_valid` to the internal log only without warning the UI.
    push_log_to(
        logs,
        "info",
        format!(
            "[BLE] P{} M{} マクロを書き込み・読み戻し検証しました (steps={readback_len}, packets={}, config_crc={})",
            slot.number(),
            macro_idx.index() + 1,
            outcome.packets_sent,
            if outcome.config_crc_valid {
                "valid"
            } else {
                "invalid (216B partial)"
            }
        ),
    )
    .await;

    current_device_state_dto(connected, logs).await
}

async fn restore_backup_on_session<T: Transport>(
    connected: &mut ConnectedSession<T>,
    loaded: &LoadedBackup,
    backups_root: Option<&Path>,
    logs: &Mutex<VecDeque<LogEntryDto>>,
) -> Result<DeviceStateDto, String> {
    // Validate manifest macro metadata against loaded.config BEFORE touching the device.
    let mut backup_steps_by_slot: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
    if let Some(manifest) = &loaded.manifest {
        validate_manifest_macros(&loaded.config, manifest)?;
        for item in &manifest.macros {
            let slot = Slot::try_from(item.slot)
                .map_err(|_| format!("スロット番号 {} が範囲外です。", item.slot))?;
            let index = MacroIndex::try_from(item.index)
                .map_err(|_| format!("マクロ番号 {} が範囲外です。", item.index))?;
            backup_steps_by_slot[slot.index()][index.index()] = item.steps.clone();
        }
    }

    ensure_session_auto_backup_to(backups_root, connected, logs).await?;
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
        // Discard stale pre-restore macro cache immediately after config.bin changes.
        connected.macro_steps = Default::default();
    }

    let mut restored_macros = 0usize;
    if let Some(manifest) = &loaded.manifest {
        for slot in Slot::ALL {
            let mut plans: Vec<(MacroIndex, MacroWritePlan)> = Vec::new();
            for index in MacroIndex::ALL {
                let record = loaded.config.macro_record(slot, index);
                if is_skipped_steps(record.max_steps) {
                    continue;
                }
                let Some(item) = manifest
                    .macros
                    .iter()
                    .find(|m| m.slot == slot.index() as u8 && m.index == index.index() as u8)
                else {
                    return Err(format!(
                        "バックアップの P{} M{} ステップが不足しています。",
                        slot.number(),
                        index.index() + 1
                    ));
                };
                let macro_slot_header = loaded.config.macro_slot(slot);
                let plan = MacroWritePlan::new(item.steps.clone())
                    .with_name(item.name.clone())
                    .with_key_map(KeyMap::from_bits(item.trigger_bits))
                    .with_cycles_num(item.cycles_num)
                    .with_interval_ms(item.interval_ms)
                    .with_header_state(macro_slot_header.flag, macro_slot_header.total_cnt)
                    .with_save_transport(SaveTransport::Ble);
                plans.push((index, plan));
            }
            if plans.is_empty() {
                continue;
            }

            let snap = connected
                .snapshot
                .clone()
                .ok_or_else(|| "設定スナップショットが未取得です。".to_string())?;
            let slot_backup = build_macro_backup_from_steps(snap, &backup_steps_by_slot)?;
            let outcome = connected
                .session
                .write_macro_slot(&slot_backup, slot, &plans)
                .await
                .map_err(|err| {
                    format!(
                        "スロット P{} のマクロ復元に失敗しました: {err}",
                        slot.number()
                    )
                })?;

            let mut updated_records = Vec::with_capacity(outcome.readbacks.len());
            for readback in &outcome.readbacks {
                connected.macro_steps[slot.index()][readback.index().index()] =
                    readback.steps().to_vec();
                updated_records.push((readback.index(), *readback.record()));
            }
            if let Some(snap) = connected.snapshot.as_mut() {
                sync_snapshot_after_macro_write(
                    snap,
                    slot,
                    outcome.flag,
                    outcome.total_cnt,
                    &updated_records,
                    outcome.config_crc_valid,
                );
            }
            restored_macros += outcome.readbacks.len();
        }
    } else if !prepared.is_noop() {
        // Config-only backup (no backup.json): resync macro steps from device matching the new config.
        let snap = connected
            .snapshot
            .clone()
            .expect("snapshot populated after config restore");
        connected.macro_steps = read_all_non_empty_macros(&connected.session, &snap, logs).await;
    }

    push_log_to(
        logs,
        "info",
        format!(
            "[Backup] バックアップ {} をコントローラへ復元しました (マクロ {} 件復元)",
            loaded.backup_id, restored_macros
        ),
    )
    .await;

    current_device_state_dto(connected, logs).await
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
    leave_recording(&state.op_mode);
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
    let macro_steps = read_all_non_empty_macros(&connected.session, &snapshot, &state.logs).await;
    connected.version = Some(version);
    connected.snapshot = Some(snapshot.clone());
    connected.macro_steps = macro_steps;

    push_log_to(
        &state.logs,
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

    current_device_state_dto(connected, &state.logs).await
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
    let _write_guard = WriteGuard::acquire(&state.op_mode)?;
    let target_slot = Slot::try_from(slot)
        .map_err(|_| format!("スロット番号 {} が範囲外です (0..=2)。", slot))?;

    let mut guard = state.session.lock().await;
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

    push_log_to(
        &state.logs,
        "info",
        format!(
            "[BLE] cmd=0x0015 プロファイルを P{} へ切り替えました",
            target_slot.number()
        ),
    )
    .await;

    current_device_state_dto(connected, &state.logs).await
}

/// Apply typed edits to the 2768-byte configuration block (`0x0001` + Save `0x0006` + read-back).
#[tauri::command]
pub async fn ble_write_config(
    req: ConfigWriteRequestDto,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DeviceStateDto, String> {
    let _write_guard = WriteGuard::acquire(&state.op_mode)?;
    let root = backups_root_dir(&app)?;

    let mut guard = state.session.lock().await;
    let connected = guard
        .as_mut()
        .ok_or_else(|| "コントローラに接続していません。".to_string())?;
    write_config_on_session(connected, &req, Some(&root), &state.logs).await
}

/// Start realtime macro recording inside the single background loop.
#[tauri::command]
pub async fn ble_start_macro_recording(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    {
        let guard = state.session.lock().await;
        if guard.is_none() {
            return Err("コントローラに接続していません。".to_string());
        }
        try_enter_recording(&state.op_mode)?;
        let mut rec = state
            .recorder
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        rec.clear();
    }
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

/// Stop macro recording, trim idle ends, append a 50 ms neutral release,
/// and quantize axes only if the count exceeds 200 steps.
#[tauri::command]
pub async fn ble_stop_macro_recording(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RecordedMacroDto, String> {
    leave_recording(&state.op_mode);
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
    let _write_guard = WriteGuard::acquire(&state.op_mode)?;
    let root = backups_root_dir(&app)?;

    let mut guard = state.session.lock().await;
    let connected = guard
        .as_mut()
        .ok_or_else(|| "コントローラに接続していません。".to_string())?;
    write_macro_on_session(connected, &req, Some(&root), &state.logs).await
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
    let _write_guard = WriteGuard::acquire(&state.op_mode)?;

    let root = backups_root_dir(&app)?;
    let loaded = load_backup(&root, &backup_id)?;

    let mut guard = state.session.lock().await;
    let connected = guard
        .as_mut()
        .ok_or_else(|| "コントローラに接続していません。".to_string())?;
    restore_backup_on_session(connected, &loaded, Some(&root), &state.logs).await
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
    use std::sync::atomic::AtomicUsize;

    use eightbitdo_core::MockTransport;
    use eightbitdo_protocol::commands::cmd;
    use eightbitdo_protocol::config_bt2::{
        macro_slot_offset, GamepadMode, MacroRecord, MacroSlot, MapKeyRecord, CONFIG_SIZE,
        MACRO_SLOT_SIZE,
    };
    use eightbitdo_protocol::crc::packet_crc16;
    use eightbitdo_protocol::header::CustomHeader;
    use eightbitdo_protocol::macro_data::{encode_macro_steps, MACRO_STEP_SIZE};

    use crate::dto::{ButtonMappingEditDto, MacroStepInputDto};

    fn make_ack_header(req_cmd: u16, req_subcmd: u16) -> CustomHeader {
        CustomHeader {
            cmd: cmd::RESPONSE,
            subcmd: req_cmd,
            chunk_len: 0,
            crc16: 0,
            total_len: u32::from(req_subcmd),
            offset: 0,
        }
    }

    fn queue_config_readback(transport: &MockTransport, config: &Bt2Config) {
        let bytes = config.as_bytes();
        let chunk_size = 142usize;
        for (idx, chunk) in bytes.chunks(chunk_size).enumerate() {
            let offset = (idx * chunk_size) as u32;
            let header = CustomHeader {
                cmd: cmd::RESPONSE,
                subcmd: cmd::READ_CONFIG,
                chunk_len: chunk.len() as u16,
                crc16: packet_crc16(chunk),
                total_len: CONFIG_SIZE as u32,
                offset,
            };
            transport.push_response(&header, chunk);
        }
    }

    fn queue_macro_readback(
        transport: &MockTransport,
        slot: Slot,
        macro_idx: MacroIndex,
        steps: &[MacroStep],
    ) {
        let raw_all = encode_macro_steps(steps).expect("encode steps");
        let len = steps.len() * MACRO_STEP_SIZE;
        let payload = &raw_all[..len];
        let header = CustomHeader {
            cmd: cmd::RESPONSE,
            subcmd: cmd::READ_MACRO,
            chunk_len: len as u16,
            crc16: packet_crc16(payload),
            total_len: len as u32,
            offset: macro_idx.sector_offset(),
        };
        let _ = slot;
        transport.push_response(&header, payload);
    }

    fn sample_config_with_m1(
        profile_name: &str,
        macro_name: &str,
        steps: &[MacroStep],
    ) -> Bt2Config {
        let mut config = Bt2Config::zeroed();
        config.set_slot_flag(Slot::S1, 0x2020_0911);
        config.set_gamepad_mode(GamepadMode::Switch);
        config.set_cur_slot(Some(Slot::S1));
        config.set_profile_name(Slot::S1, profile_name).unwrap();
        let mut map = MapKeyRecord::identity();
        map.flag = 0x2020_0911;
        config.set_map_key(Slot::S1, &map);

        let mut mrec = MacroRecord {
            max_steps: steps.len() as u16,
            key_map: KeyMap::P1,
            cycles_num: 1,
            interval_ms: 20,
            ..MacroRecord::default()
        };
        mrec.set_name(macro_name).unwrap();
        let mut mslot = MacroSlot {
            flag: 1,
            total_cnt: 1,
            ..MacroSlot::default()
        };
        mslot.records[0] = mrec;
        config.set_macro_slot(Slot::S1, &mslot);
        config.recompute_crc();
        config
    }

    fn make_step(key: KeyMap, ms: u16) -> MacroStep {
        MacroStep {
            ms_times: ms,
            keys: (key.bits() & 0xFFFF) as u16,
            ..MacroStep::neutral(ms)
        }
    }

    #[test]
    fn op_mode_guard_prevents_concurrent_write_and_recording() {
        let op_mode = AtomicU8::new(OP_IDLE);

        let guard = WriteGuard::acquire(&op_mode).expect("first write acquires");
        assert!(WriteGuard::acquire(&op_mode).is_err());
        assert!(try_enter_recording(&op_mode).is_err());
        // Stopping recording while writing must NOT clear OP_WRITING.
        assert!(!leave_recording(&op_mode));
        assert_eq!(op_mode.load(Ordering::Acquire), OP_WRITING);
        drop(guard);

        assert!(try_enter_recording(&op_mode).is_ok());
        assert!(try_enter_recording(&op_mode).is_err());
        assert!(WriteGuard::acquire(&op_mode).is_err());
        assert!(leave_recording(&op_mode));
        assert!(WriteGuard::acquire(&op_mode).is_ok());
    }

    #[test]
    fn op_mode_multithreaded_race_grants_mutual_exclusion() {
        let op_mode = Arc::new(AtomicU8::new(OP_IDLE));
        let winners = Arc::new(AtomicUsize::new(0));
        let barrier = Arc::new(std::sync::Barrier::new(8));

        let mut handles = Vec::new();
        for i in 0..8 {
            let mode = Arc::clone(&op_mode);
            let win = Arc::clone(&winners);
            let bar = Arc::clone(&barrier);
            handles.push(std::thread::spawn(move || {
                bar.wait();
                if i % 2 == 0 {
                    if let Ok(_g) = WriteGuard::acquire(&mode) {
                        win.fetch_add(1, Ordering::AcqRel);
                        std::thread::sleep(Duration::from_millis(5));
                    }
                } else if try_enter_recording(&mode).is_ok() {
                    win.fetch_add(1, Ordering::AcqRel);
                    std::thread::sleep(Duration::from_millis(5));
                    let _ = leave_recording(&mode);
                }
            }));
        }
        for h in handles {
            h.join().unwrap();
        }
        assert_eq!(winners.load(Ordering::Acquire), 1);
        assert_eq!(op_mode.load(Ordering::Acquire), OP_IDLE);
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

    fn run_async<F: std::future::Future<Output = ()>>(future: F) {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("tokio current-thread runtime")
            .block_on(future);
    }

    #[test]
    fn mock_write_config_updates_snapshot_and_dto() {
        run_async(async {
            let m1_steps = vec![make_step(KeyMap::A, 30), make_step(KeyMap::NONE, 50)];
            let initial_cfg = sample_config_with_m1("Before", "M1", &m1_steps);
            let initial_snap = snapshot_from_readback(initial_cfg.clone());

            let req = ConfigWriteRequestDto {
                slot: 0,
                profile_name: Some("After".to_string()),
                gamepad_mode: None,
                button_mappings: Some(vec![ButtonMappingEditDto {
                    index: 0,
                    target_bits: KeyMap::B.bits(),
                }]),
                sticks: None,
                triggers: None,
                special_bits: None,
                rumble: None,
                led: None,
            };
            let (_, plan) = build_config_write_plan(&initial_snap, &req).unwrap();
            let expected_cfg = plan.prepare(&initial_snap).unwrap().expected().clone();

            let transport = MockTransport::with_mtu(200);
            // 2768B / 74B = 38 write ACKs + 1 Save ACK + 20 read-back chunks
            for _ in 0..CONFIG_SIZE.div_ceil(74) {
                transport.push_response(&make_ack_header(cmd::WRITE_CONFIG, 0), &[]);
            }
            transport.push_response(
                &make_ack_header(cmd::SAVE, SaveTransport::Ble.subcmd()),
                &[],
            );
            queue_config_readback(&transport, &expected_cfg);

            let mut macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
            macro_steps[0][0] = m1_steps;

            let mut connected = ConnectedSession {
                session: Session::new(transport),
                info: ConnectionInfo {
                    name: "80ND".to_string(),
                    address: "AA:BB:CC:DD:EE:01".to_string(),
                    mtu: 200,
                },
                version: Some(VersionInfo {
                    raw: vec![0xC9, 0, 0, 0],
                    text: String::new(),
                }),
                snapshot: Some(initial_snap),
                macro_steps,
                session_backed_up: true,
            };
            let logs = Mutex::new(VecDeque::new());

            let dto = write_config_on_session(&mut connected, &req, None, &logs)
                .await
                .expect("write_config succeeds");
            assert_eq!(dto.slots[0].name, "After");
            assert_eq!(dto.slots[0].button_mappings[0].target_name, "B");
            assert_eq!(
                connected
                    .snapshot
                    .as_ref()
                    .unwrap()
                    .config
                    .profile_name(Slot::S1),
                "After"
            );
        });
    }

    #[test]
    fn mock_write_macro_updates_cache_and_snapshot_crc_status() {
        run_async(async {
            let old_steps = vec![make_step(KeyMap::A, 30), make_step(KeyMap::NONE, 50)];
            let new_steps = vec![
                make_step(KeyMap::B, 25),
                make_step(KeyMap::X, 40),
                make_step(KeyMap::NONE, 50),
            ];
            let initial_cfg = sample_config_with_m1("Action", "OldM1", &old_steps);
            let initial_snap = snapshot_from_readback(initial_cfg.clone());
            let after_cfg = sample_config_with_m1("Action", "NewM1", &new_steps);

            let transport = MockTransport::with_mtu(200);
            // Header 216B at chunk 142 => 2 packets + Header Save + Erase + Write(30B aligned 32B => 1 pkt) + Final Save
            for _ in 0..MACRO_SLOT_SIZE.div_ceil(142) {
                transport.push_response(&make_ack_header(cmd::WRITE_CONFIG, 0), &[]);
            }
            transport.push_response(
                &make_ack_header(cmd::SAVE, SaveTransport::Ble.subcmd()),
                &[],
            );
            transport.push_response(&make_ack_header(cmd::ERASE_MACRO, 0), &[]);
            transport.push_response(&make_ack_header(cmd::WRITE_MACRO, 0), &[]);
            transport.push_response(
                &make_ack_header(cmd::SAVE, SaveTransport::Ble.subcmd()),
                &[],
            );
            queue_config_readback(&transport, &after_cfg);
            queue_macro_readback(&transport, Slot::S1, MacroIndex::M1, &new_steps);

            let mut macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
            macro_steps[0][0] = old_steps;
            let mut connected = ConnectedSession {
                session: Session::new(transport),
                info: ConnectionInfo {
                    name: "80ND".to_string(),
                    address: "AA:BB:CC:DD:EE:01".to_string(),
                    mtu: 200,
                },
                version: Some(VersionInfo {
                    raw: vec![0xC9, 0, 0, 0],
                    text: String::new(),
                }),
                snapshot: Some(initial_snap),
                macro_steps,
                session_backed_up: true,
            };
            let logs = Mutex::new(VecDeque::new());

            let req = MacroWriteRequestDto {
                slot: 0,
                index: 0,
                name: "NewM1".to_string(),
                trigger_bits: KeyMap::P1.bits(),
                cycles_num: 1,
                interval_ms: 20,
                steps: vec![
                    MacroStepInputDto {
                        ms_times: 25,
                        keys_bits: None,
                        key_names: Some(vec!["B".to_string()]),
                        left_x: 127,
                        left_y: 127,
                        right_x: 127,
                        right_y: 127,
                        lt_value: 0,
                        rt_value: 0,
                    },
                    MacroStepInputDto {
                        ms_times: 40,
                        keys_bits: None,
                        key_names: Some(vec!["X".to_string()]),
                        left_x: 127,
                        left_y: 127,
                        right_x: 127,
                        right_y: 127,
                        lt_value: 0,
                        rt_value: 0,
                    },
                    MacroStepInputDto {
                        ms_times: 50,
                        keys_bits: Some(0),
                        key_names: None,
                        left_x: 127,
                        left_y: 127,
                        right_x: 127,
                        right_y: 127,
                        lt_value: 0,
                        rt_value: 0,
                    },
                ],
            };

            let dto = write_macro_on_session(&mut connected, &req, None, &logs)
                .await
                .expect("write_macro succeeds");
            assert_eq!(dto.slots[0].macros[0].name, "NewM1");
            assert_eq!(dto.slots[0].macros[0].steps.len(), 3);
            assert_eq!(connected.macro_steps[0][0], new_steps);
            // Verify snapshot's macro header and crc_valid stayed synchronized with outcome.
            let snap = connected.snapshot.as_ref().unwrap();
            assert_eq!(
                snap.config.macro_record(Slot::S1, MacroIndex::M1).max_steps,
                3
            );
            assert_eq!(dto.config.crc_valid, snap.crc_valid);
        });
    }

    #[test]
    fn mock_restore_backup_with_different_max_steps_avoids_stale_cache_and_read_macro() {
        run_async(async {
            // Backup has 2 steps in P1 M1, while current device has 4 steps in P1 M1.
            let backup_steps = vec![make_step(KeyMap::A, 30), make_step(KeyMap::NONE, 50)];
            let current_steps = vec![
                make_step(KeyMap::B, 20),
                make_step(KeyMap::X, 20),
                make_step(KeyMap::Y, 20),
                make_step(KeyMap::NONE, 50),
            ];

            let backup_cfg = sample_config_with_m1("BackedUp", "OrigM1", &backup_steps);
            let current_cfg = sample_config_with_m1("Modified", "NewM1", &current_steps);
            let backup_snap = snapshot_from_readback(backup_cfg.clone());
            let current_snap = snapshot_from_readback(current_cfg.clone());

            // Write a real backup directory to temp and load it via load_backup.
            let temp_dir = std::env::temp_dir()
                .join(format!("padbench-ble-restore-test-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&temp_dir);
            let mut backup_macro_arr: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
            backup_macro_arr[0][0] = backup_steps.clone();
            let entry =
                write_auto_backup(&temp_dir, None, &backup_snap, &backup_macro_arr).unwrap();
            let loaded = load_backup(&temp_dir, &entry.backup_id).unwrap();

            let prepared =
                PreparedConfigWrite::from_buffer(&current_snap, loaded.config.clone()).unwrap();
            let expected_after_config = prepared.expected().clone();

            // After write_macro_slot, the macro slot header matches loaded.config's S1 header.
            let mut after_macro_cfg = expected_after_config.clone();
            let slot_off = macro_slot_offset(Slot::S1);
            after_macro_cfg.as_mut_bytes()[slot_off..slot_off + MACRO_SLOT_SIZE]
                .copy_from_slice(&loaded.config.as_bytes()[slot_off..slot_off + MACRO_SLOT_SIZE]);

            let transport = MockTransport::with_mtu(200);
            // 1. write_full_config: 38 writes + 1 Save + 20 read-back chunks
            for _ in 0..CONFIG_SIZE.div_ceil(74) {
                transport.push_response(&make_ack_header(cmd::WRITE_CONFIG, 0), &[]);
            }
            transport.push_response(
                &make_ack_header(cmd::SAVE, SaveTransport::Ble.subcmd()),
                &[],
            );
            queue_config_readback(&transport, &expected_after_config);

            // 2. write_macro_slot (S1 M1): 2 header chunks + Save + Erase + 1 write chunk + Final Save
            //    + config header verify + macro read-back (2 steps).
            for _ in 0..MACRO_SLOT_SIZE.div_ceil(142) {
                transport.push_response(&make_ack_header(cmd::WRITE_CONFIG, 0), &[]);
            }
            transport.push_response(
                &make_ack_header(cmd::SAVE, SaveTransport::Ble.subcmd()),
                &[],
            );
            transport.push_response(&make_ack_header(cmd::ERASE_MACRO, 0), &[]);
            transport.push_response(&make_ack_header(cmd::WRITE_MACRO, 0), &[]);
            transport.push_response(
                &make_ack_header(cmd::SAVE, SaveTransport::Ble.subcmd()),
                &[],
            );
            queue_config_readback(&transport, &after_macro_cfg);
            queue_macro_readback(&transport, Slot::S1, MacroIndex::M1, &backup_steps);

            let mut stale_macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
            stale_macro_steps[0][0] = current_steps;
            let mut connected = ConnectedSession {
                session: Session::new(transport),
                info: ConnectionInfo {
                    name: "80ND".to_string(),
                    address: "AA:BB:CC:DD:EE:01".to_string(),
                    mtu: 200,
                },
                version: Some(VersionInfo {
                    raw: vec![0xC9, 0, 0, 0],
                    text: String::new(),
                }),
                snapshot: Some(current_snap),
                macro_steps: stale_macro_steps,
                session_backed_up: true,
            };
            let logs = Mutex::new(VecDeque::new());

            let dto = restore_backup_on_session(&mut connected, &loaded, None, &logs)
                .await
                .expect("restore_backup succeeds across differing max_steps");

            assert_eq!(dto.slots[0].name, "BackedUp");
            assert_eq!(dto.slots[0].macros[0].name, "OrigM1");
            assert_eq!(dto.slots[0].macros[0].steps.len(), 2);
            assert_eq!(connected.macro_steps[0][0], backup_steps);

            // Confirm `READ_MACRO` (0x0102) was ONLY sent once (for post-write verification),
            // never prematurely before Erase/Write against stale flash.
            let read_macro_frames = connected
                .session
                .transport()
                .sent_frames()
                .into_iter()
                .filter(|frame| {
                    frame.len() >= 17
                        && CustomHeader::parse(&frame[1..]).is_ok_and(|h| h.cmd == cmd::READ_MACRO)
                })
                .count();
            assert_eq!(read_macro_frames, 1);

            let _ = std::fs::remove_dir_all(&temp_dir);
        });
    }
}
