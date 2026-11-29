//! Lightweight per-session automatic backup and restore storage.
//!
//! Backups are stored under `<app_data_dir>/backups/<timestamp>/` with
//! `config.bin` (2768 bytes) and `backup.json` (metadata, SHA-256 digest, and
//! non-empty macros). Only the most recent [`MAX_BACKUP_GENERATIONS`] (10)
//! generations are kept.

use std::fmt::Write as _;
use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use eightbitdo_core::macro_ops::is_skipped_steps;
use eightbitdo_core::{ConfigSnapshot, VersionInfo};
use eightbitdo_protocol::config_bt2::{
    Bt2Config, MacroIndex, Slot, CONFIG_SIZE, MACROS_PER_SLOT, OFF_CRC16,
};
use eightbitdo_protocol::crc::ansi_crc16_sh;
use eightbitdo_protocol::macro_data::{MacroStep, MAX_MACRO_STEPS};
use serde::{Deserialize, Serialize};

use crate::dto::{validate_utf16_name, BackupEntryDto};

/// Maximum number of automatic backup directories retained under `backups/`.
pub const MAX_BACKUP_GENERATIONS: usize = 10;

/// Schema version of `backup.json`.
pub const BACKUP_MANIFEST_FORMAT: u32 = 1;

const MAX_BACKUP_ID_LEN: usize = 64;
const MAX_COLLISION_ATTEMPTS: u32 = 100;

/// One non-empty macro captured inside `backup.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupMacroItem {
    pub slot: u8,
    pub index: u8,
    pub name: String,
    pub trigger_bits: u32,
    pub cycles_num: u32,
    pub interval_ms: u32,
    pub max_steps: u16,
    pub steps: Vec<MacroStep>,
}

/// JSON manifest stored alongside `config.bin`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupManifest {
    pub format: u32,
    pub created_at: String,
    pub version_formatted: String,
    pub gamepad_mode: u16,
    pub cur_slot: u16,
    pub slot_flags: [u32; 3],
    pub profile_names: [String; 3],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config_sha256: Option<String>,
    pub macros: Vec<BackupMacroItem>,
}

/// Loaded backup ready to restore to the controller.
#[derive(Debug, Clone)]
pub struct LoadedBackup {
    pub backup_id: String,
    pub config: Bt2Config,
    pub manifest: Option<AutoBackupManifest>,
}

/// Validate a user-supplied `backup_id` strictly to prevent path traversal.
///
/// Only ASCII alphanumeric characters, `-`, and `_` are permitted.
pub fn validate_backup_id(backup_id: &str) -> Result<(), String> {
    if backup_id.is_empty() || backup_id.len() > MAX_BACKUP_ID_LEN {
        return Err(
            "バックアップ ID が不正です（1〜64 文字の英数字・ハイフン・アンダースコアのみ有効）。"
                .to_string(),
        );
    }
    if !backup_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!(
            "バックアップ ID に許可されない文字が含まれています: {backup_id}"
        ));
    }
    Ok(())
}

/// Write an automatic session backup into `<backups_root>/<timestamp>/` and
/// prune older generations beyond [`MAX_BACKUP_GENERATIONS`].
pub fn write_auto_backup(
    backups_root: &Path,
    version: Option<&VersionInfo>,
    snapshot: &ConfigSnapshot,
    macro_steps: &[[Vec<MacroStep>; MACROS_PER_SLOT]; 3],
) -> Result<BackupEntryDto, String> {
    ensure_safe_dir(backups_root)?;

    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(std::time::Duration::ZERO);
    let now_secs = dur.as_secs();
    let millis = dur.subsec_millis();
    let (stamp, iso_utc) = format_utc_timestamp(now_secs);
    let base_stamp = format!("{stamp}_{millis:03}");
    let start_attempt = next_suffix_start(backups_root, &base_stamp);

    let mut chosen_id = None;
    let mut target_dir = PathBuf::new();
    for offset in 0..MAX_COLLISION_ATTEMPTS {
        let attempt = start_attempt + offset;
        let id = if attempt == 0 {
            base_stamp.clone()
        } else {
            format!("{base_stamp}-{attempt}")
        };
        let candidate = backups_root.join(&id);
        match create_private_dir(&candidate) {
            Ok(()) => {
                chosen_id = Some(id);
                target_dir = candidate;
                break;
            }
            Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
            Err(err) => {
                return Err(format!(
                    "バックアップディレクトリの作成に失敗しました: {err}"
                ));
            }
        }
    }

    let backup_id = chosen_id.ok_or_else(|| {
        "バックアップディレクトリ名の確保に失敗しました（重複上限）。".to_string()
    })?;

    let result = write_backup_contents(
        &target_dir,
        &backup_id,
        &iso_utc,
        version,
        snapshot,
        macro_steps,
    );
    if result.is_err() {
        let _ = fs::remove_dir_all(&target_dir);
        return result;
    }

    let _ = prune_old_backups(backups_root, MAX_BACKUP_GENERATIONS);
    result
}

fn write_backup_contents(
    dir: &Path,
    backup_id: &str,
    created_at: &str,
    version: Option<&VersionInfo>,
    snapshot: &ConfigSnapshot,
    macro_steps: &[[Vec<MacroStep>; MACROS_PER_SLOT]; 3],
) -> Result<BackupEntryDto, String> {
    let config_bytes = snapshot.config.as_bytes();
    write_private_file(&dir.join("config.bin"), "config.bin", config_bytes)?;

    let mut macros = Vec::new();
    for slot in Slot::ALL {
        for macro_idx in MacroIndex::ALL {
            let record = snapshot.config.macro_record(slot, macro_idx);
            let steps = &macro_steps[slot.index()][macro_idx.index()];
            if is_skipped_steps(record.max_steps) || steps.is_empty() {
                continue;
            }
            macros.push(BackupMacroItem {
                slot: slot.index() as u8,
                index: macro_idx.index() as u8,
                name: record.name(),
                trigger_bits: record.key_map.bits(),
                cycles_num: record.cycles_num,
                interval_ms: record.interval_ms,
                max_steps: record.max_steps,
                steps: steps.clone(),
            });
        }
    }

    let version_formatted = version.map_or_else(
        || "不明".to_string(),
        |v| {
            <[u8; 4]>::try_from(v.raw.as_slice())
                .ok()
                .map(u32::from_le_bytes)
                .map_or_else(
                    || v.text.clone(),
                    |n| {
                        if n > 0 && n < 10_000 {
                            format!("v{}.{:02}", n / 100, n % 100)
                        } else {
                            format!("0x{n:08X}")
                        }
                    },
                )
        },
    );

    let profile_names = [
        snapshot.config.profile_name(Slot::S1),
        snapshot.config.profile_name(Slot::S2),
        snapshot.config.profile_name(Slot::S3),
    ];
    let manifest = AutoBackupManifest {
        format: BACKUP_MANIFEST_FORMAT,
        created_at: created_at.to_string(),
        version_formatted: version_formatted.clone(),
        gamepad_mode: snapshot.config.gamepad_mode_raw(),
        cur_slot: snapshot.config.cur_slot_raw(),
        slot_flags: snapshot.config.slot_flags(),
        profile_names: profile_names.clone(),
        config_sha256: Some(sha256_hex(config_bytes)),
        macros,
    };

    let json = serde_json::to_string_pretty(&manifest)
        .map_err(|err| format!("backup.json のシリアライズに失敗しました: {err}"))?;
    write_private_file(
        &dir.join("backup.json"),
        "backup.json",
        format!("{json}\n").as_bytes(),
    )?;

    let summary = format!(
        "{version_formatted} / P1:{} / マクロ {} 件",
        display_slot_name(&profile_names[0], 1),
        manifest.macros.len()
    );
    Ok(BackupEntryDto {
        backup_id: backup_id.to_string(),
        created_at: created_at.to_string(),
        size_bytes: config_bytes.len() as u64,
        macro_count: manifest.macros.len(),
        summary,
    })
}

/// List valid backups in `backups_root`, sorted newest first.
pub fn list_backups(backups_root: &Path) -> Result<Vec<BackupEntryDto>, String> {
    if !backups_root.exists() {
        return Ok(Vec::new());
    }
    reject_if_symlink(backups_root, "バックアップルート")?;
    let entries = fs::read_dir(backups_root)
        .map_err(|err| format!("バックアップ一覧の読み込みに失敗しました: {err}"))?;

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if validate_backup_id(&name).is_err() {
            continue;
        }
        let dir = entry.path();
        let Ok(meta) = fs::symlink_metadata(&dir) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            continue;
        }
        let config_path = dir.join("config.bin");
        let Ok(cfg_meta) = fs::symlink_metadata(&config_path) else {
            continue;
        };
        if cfg_meta.file_type().is_symlink()
            || !cfg_meta.is_file()
            || cfg_meta.len() != CONFIG_SIZE as u64
        {
            continue;
        }

        let Ok(manifest) = read_manifest_optional(&dir) else {
            continue;
        };
        let (created_at, macro_count, summary) = match manifest {
            Some(m) => {
                let sum = format!(
                    "{} / P1:{} / マクロ {} 件",
                    m.version_formatted,
                    display_slot_name(&m.profile_names[0], 1),
                    m.macros.len()
                );
                (m.created_at, m.macros.len(), sum)
            }
            None => (name.clone(), 0, "2768 B 設定のみ".to_string()),
        };
        out.push(BackupEntryDto {
            backup_id: name,
            created_at,
            size_bytes: cfg_meta.len(),
            macro_count,
            summary,
        });
    }

    out.sort_by_key(|a| std::cmp::Reverse(sort_key(&a.backup_id)));
    Ok(out)
}

/// Load and validate `config.bin` and optional `backup.json` from a validated `backup_id`.
///
/// Fails closed when `config.bin` fails integrity verification, when `backup.json`
/// is a symlink / unreadable / malformed, or when manifest macro metadata disagrees
/// with `config.bin`.
pub fn load_backup(backups_root: &Path, backup_id: &str) -> Result<LoadedBackup, String> {
    validate_backup_id(backup_id)?;
    if !backups_root.exists() {
        return Err("バックアップディレクトリが見つかりません。".to_string());
    }
    reject_if_symlink(backups_root, "バックアップルート")?;

    let dir = backups_root.join(backup_id);
    let dir_meta = fs::symlink_metadata(&dir)
        .map_err(|_| format!("バックアップが見つかりません: {backup_id}"))?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err(format!("不正なバックアップ対象です: {backup_id}"));
    }

    let config_path = dir.join("config.bin");
    let cfg_meta = fs::symlink_metadata(&config_path)
        .map_err(|err| format!("config.bin の状態確認に失敗しました: {err}"))?;
    if cfg_meta.file_type().is_symlink() || !cfg_meta.is_file() {
        return Err(
            "config.bin が通常ファイルではありません（シンボリックリンク不可）。".to_string(),
        );
    }
    let bytes = fs::read(&config_path)
        .map_err(|err| format!("config.bin の読み込みに失敗しました: {err}"))?;
    let config = Bt2Config::from_bytes(&bytes)
        .map_err(|err| format!("config.bin の形式が不正です: {err}"))?;
    if config.crc16_stored() > u32::from(u16::MAX) {
        return Err(format!(
            "config.bin の CRC-16 フィールド上位ビットが不正です (0x{:08X})。",
            config.crc16_stored()
        ));
    }

    let manifest = read_manifest_optional(&dir)?;
    if let Some(ref m) = manifest {
        if let Some(ref expected_sha) = m.config_sha256 {
            let actual_sha = sha256_hex(&bytes);
            if !expected_sha.eq_ignore_ascii_case(&actual_sha) {
                return Err(
                    "バックアップ config.bin の整合性検証 (SHA-256) に失敗しました。破損したバックアップは復元できません。"
                        .to_string(),
                );
            }
        } else {
            verify_config_crc(&config)?;
        }
        if m.slot_flags != config.slot_flags()
            || m.gamepad_mode != config.gamepad_mode_raw()
            || m.cur_slot != config.cur_slot_raw()
        {
            return Err(
                "backup.json と config.bin のヘッダ情報が一致しません。復元を中止しました。"
                    .to_string(),
            );
        }
        validate_manifest_macros(&config, m)?;
    } else {
        verify_config_crc(&config)?;
    }

    Ok(LoadedBackup {
        backup_id: backup_id.to_string(),
        config,
        manifest,
    })
}

/// Verify structural CRC-16 for a `config.bin` that has no SHA-256 manifest digest.
///
/// The official `ANSI_CRC_16_sh` routine computes over all 2768 bytes without
/// zeroing `+0x0C..+0x10`, so a buffer recomputed once from zeroed CRC matches
/// the zeroed-CRC calculation, whereas a fixed-point buffer matches the in-place
/// calculation. Real device dumps saved by `write_auto_backup` always carry a
/// SHA-256 digest in `backup.json` and are verified against that exact digest.
fn verify_config_crc(config: &Bt2Config) -> Result<(), String> {
    let stored_raw = config.crc16_stored();
    if stored_raw > u32::from(u16::MAX) {
        return Err(format!(
            "config.bin の CRC-16 フィールドが不正です (0x{stored_raw:08X})。"
        ));
    }
    let stored = stored_raw as u16;
    let in_place = ansi_crc16_sh(config.as_bytes());
    let mut zeroed_buf = *config.as_bytes();
    zeroed_buf[OFF_CRC16..OFF_CRC16 + 4].fill(0);
    let zeroed = ansi_crc16_sh(&zeroed_buf);

    if stored != in_place && stored != zeroed {
        return Err(format!(
            "config.bin の CRC-16 が一致しません (stored=0x{stored:04X}, computed=0x{in_place:04X} / 0x{zeroed:04X})。破損したバックアップは復元できません。"
        ));
    }
    Ok(())
}

/// Validate that every macro entry in `backup.json` is structurally sound and
/// matches `config.bin`'s macro records.
pub fn validate_manifest_macros(
    config: &Bt2Config,
    manifest: &AutoBackupManifest,
) -> Result<(), String> {
    let mut seen = [[false; MACROS_PER_SLOT]; 3];
    for item in &manifest.macros {
        let slot = Slot::try_from(item.slot).map_err(|_| {
            format!(
                "backup.json に範囲外のスロット番号が含まれています: {}",
                item.slot
            )
        })?;
        let index = MacroIndex::try_from(item.index).map_err(|_| {
            format!(
                "backup.json に範囲外のマクロ番号が含まれています: {}",
                item.index
            )
        })?;
        if seen[slot.index()][index.index()] {
            return Err(format!(
                "backup.json に P{} M{} の重複マクロエントリが含まれています。",
                slot.number(),
                index.index() + 1
            ));
        }
        seen[slot.index()][index.index()] = true;

        validate_utf16_name(&item.name, "バックアップ内マクロ名")?;
        if item.steps.is_empty() {
            return Err(format!(
                "backup.json の P{} M{} のステップ配列が空です。",
                slot.number(),
                index.index() + 1
            ));
        }
        if item.steps.len() > MAX_MACRO_STEPS {
            return Err(format!(
                "backup.json の P{} M{} のステップ数が上限 ({MAX_MACRO_STEPS}) を超えています。",
                slot.number(),
                index.index() + 1
            ));
        }
        if item.steps.iter().any(|s| s.ms_times == 0) {
            return Err(format!(
                "backup.json の P{} M{} に時間 0 ms のステップが含まれています。",
                slot.number(),
                index.index() + 1
            ));
        }
        if usize::from(item.max_steps) != item.steps.len() {
            return Err(format!(
                "backup.json の P{} M{} で maxSteps ({}) とステップ数 ({}) が一致しません。",
                slot.number(),
                index.index() + 1,
                item.max_steps,
                item.steps.len()
            ));
        }

        let record = config.macro_record(slot, index);
        if is_skipped_steps(record.max_steps) || record.max_steps != item.max_steps {
            return Err(format!(
                "backup.json と config.bin で P{} M{} の max_steps が一致しません (manifest={}, config={})。",
                slot.number(),
                index.index() + 1,
                item.max_steps,
                record.max_steps
            ));
        }
    }

    for slot in Slot::ALL {
        for index in MacroIndex::ALL {
            let record = config.macro_record(slot, index);
            if !is_skipped_steps(record.max_steps) && !seen[slot.index()][index.index()] {
                return Err(format!(
                    "config.bin の P{} M{} (max_steps={}) に対応するステップが backup.json に含まれていません。",
                    slot.number(),
                    index.index() + 1,
                    record.max_steps
                ));
            }
        }
    }

    Ok(())
}

/// Read `backup.json` when present. Returns `Ok(None)` **only** when the file
/// does not exist (`ErrorKind::NotFound`). Symlinks, unreadable files, malformed
/// JSON, and unsupported schema versions fail closed with `Err`.
fn read_manifest_optional(dir: &Path) -> Result<Option<AutoBackupManifest>, String> {
    let path = dir.join("backup.json");
    let meta = match fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(err) => {
            return Err(format!("backup.json の状態確認に失敗しました: {err}"));
        }
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err(
            "backup.json が通常ファイルではありません（シンボリックリンク不可）。".to_string(),
        );
    }
    let text = fs::read_to_string(&path)
        .map_err(|err| format!("backup.json の読み込みに失敗しました: {err}"))?;
    let manifest: AutoBackupManifest = serde_json::from_str(&text)
        .map_err(|err| format!("backup.json の解析に失敗しました: {err}"))?;
    if manifest.format != BACKUP_MANIFEST_FORMAT {
        return Err(format!(
            "未対応の backup.json フォーマットバージョンです: {}",
            manifest.format
        ));
    }
    Ok(Some(manifest))
}

fn prune_old_backups(backups_root: &Path, keep: usize) -> Result<(), String> {
    let listed = list_backups(backups_root)?;
    if listed.len() <= keep {
        return Ok(());
    }
    for old in &listed[keep..] {
        if validate_backup_id(&old.backup_id).is_ok() {
            let target = backups_root.join(&old.backup_id);
            if let Ok(meta) = fs::symlink_metadata(&target) {
                if !meta.file_type().is_symlink() && meta.is_dir() {
                    let _ = fs::remove_dir_all(&target);
                }
            }
        }
    }
    Ok(())
}

fn next_suffix_start(backups_root: &Path, base_stamp: &str) -> u32 {
    let Ok(entries) = fs::read_dir(backups_root) else {
        return 0;
    };
    let mut max_seen: Option<u32> = None;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if name_str == base_stamp {
            max_seen = Some(max_seen.unwrap_or(0));
        } else if let Some(rest) = name_str.strip_prefix(&format!("{base_stamp}-")) {
            if let Ok(n) = rest.parse::<u32>() {
                max_seen = Some(max_seen.map_or(n, |m| m.max(n)));
            }
        }
    }
    max_seen.map_or(0, |m| m.saturating_add(1))
}

fn sort_key(id: &str) -> (String, u32) {
    // Expect `YYYYMMDD-HHMMSS_mmm` or `YYYYMMDD-HHMMSS_mmm-N` (or legacy `YYYYMMDD-HHMMSS-N`).
    let parts: Vec<&str> = id.split('-').collect();
    if parts.len() == 3 {
        if let Ok(suffix) = parts[2].parse::<u32>() {
            return (format!("{}-{}", parts[0], parts[1]), suffix);
        }
    }
    (id.to_string(), 0)
}

fn display_slot_name(name: &str, number: u8) -> String {
    if name.trim().is_empty() {
        format!("スロット {number}")
    } else {
        name.to_string()
    }
}

fn reject_if_symlink(path: &Path, label: &str) -> Result<(), String> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            return Err(format!("シンボリックリンクは{label}に使用できません。"));
        }
    }
    Ok(())
}

fn create_private_dir(dir: &Path) -> std::io::Result<()> {
    let mut builder = DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt as _;
        builder.mode(0o700);
    }
    builder.create(dir)
}

fn ensure_safe_dir(dir: &Path) -> Result<(), String> {
    reject_if_symlink(dir, "バックアップルート")?;
    let mut builder = DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt as _;
        builder.mode(0o700);
    }
    builder
        .create(dir)
        .map_err(|err| format!("バックアップルートの作成に失敗しました: {err}"))?;
    set_private_dir_perms(dir);
    Ok(())
}

fn set_private_dir_perms(dir: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));
    }
    #[cfg(not(unix))]
    let _ = dir;
}

fn write_private_file(path: &Path, label: &str, bytes: &[u8]) -> Result<(), String> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|err| format!("ファイル {label} の作成に失敗しました: {err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let _ = file.set_permissions(fs::Permissions::from_mode(0o600));
    }
    file.write_all(bytes)
        .and_then(|()| file.sync_all())
        .map_err(|err| format!("ファイル {label} の書き込みに失敗しました: {err}"))
}

/// Compute lowercase hex SHA-256 digest (FIPS 180-4) without extra crate dependencies.
pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity((data.len() + 9).div_ceil(64) * 64);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for block in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = String::with_capacity(64);
    for word in h {
        let _ = write!(out, "{word:08x}");
    }
    out
}

/// Convert UNIX epoch seconds into `(YYYYMMDD-HHMMSS, YYYY-MM-DDTHH:MM:SSZ)`
/// using Howard Hinnant's civil-from-days algorithm.
fn format_utc_timestamp(epoch_secs: u64) -> (String, String) {
    let days = (epoch_secs / 86_400) as i64;
    let rem = epoch_secs % 86_400;
    let hour = rem / 3_600;
    let min = (rem % 3_600) / 60;
    let sec = rem % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    let stamp = format!("{year:04}{m:02}{d:02}-{hour:02}{min:02}{sec:02}");
    let iso = format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}Z");
    (stamp, iso)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_TEMP_ID: AtomicU64 = AtomicU64::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let id = NEXT_TEMP_ID.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "padbench-backup-test-{}-{id}-{label}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn sample_snapshot() -> ConfigSnapshot {
        let mut config = Bt2Config::zeroed();
        config.set_profile_name(Slot::S1, "Action").unwrap();
        let stored_crc = config.recompute_crc();
        ConfigSnapshot {
            config,
            stored_crc,
            computed_crc: stored_crc,
            crc_valid: true,
        }
    }

    #[test]
    fn sha256_matches_nist_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn validates_backup_id_and_rejects_traversal() {
        assert!(validate_backup_id("20261129-120000").is_ok());
        assert!(validate_backup_id("20261129-120000-1").is_ok());
        assert!(validate_backup_id("backup_01").is_ok());

        for bad in [
            "",
            ".",
            "..",
            "../etc",
            "foo/bar",
            "foo\\bar",
            "2026.11.29",
            "id with spaces",
            "id\0nul",
        ] {
            assert!(
                validate_backup_id(bad).is_err(),
                "expected traversal/invalid id rejection for {bad:?}"
            );
        }
    }

    #[test]
    fn write_list_load_and_prune_keep_latest_10_generations() {
        let temp = TempDir::new("prune");
        let root = temp.0.join("backups");
        let snap = sample_snapshot();
        let steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        let ver = VersionInfo {
            raw: vec![0xC8, 0x00, 0x00, 0x00],
            text: String::new(),
        };

        let mut created = Vec::new();
        for _ in 0..12 {
            let entry = write_auto_backup(&root, Some(&ver), &snap, &steps).unwrap();
            created.push(entry);
        }

        let listed = list_backups(&root).unwrap();
        assert_eq!(listed.len(), MAX_BACKUP_GENERATIONS);
        // Most recent (suffix -11) comes first.
        assert_eq!(listed[0].backup_id, created[11].backup_id);

        let loaded = load_backup(&root, &listed[0].backup_id).unwrap();
        assert_eq!(loaded.config.as_bytes(), snap.config.as_bytes());
        let manifest = loaded.manifest.unwrap();
        assert_eq!(manifest.version_formatted, "v2.00");
        assert_eq!(
            manifest.config_sha256.as_deref(),
            Some(sha256_hex(snap.config.as_bytes()).as_str())
        );
    }

    #[test]
    fn load_backup_rejects_corrupted_crc_and_tampered_config_bin() {
        let temp = TempDir::new("corrupt-crc");
        let root = temp.0.join("backups");
        let snap = sample_snapshot();
        let steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        let entry = write_auto_backup(&root, None, &snap, &steps).unwrap();
        let dir = root.join(&entry.backup_id);

        // Flip a byte inside config.bin -> SHA-256 verification must reject it.
        let mut tampered = fs::read(dir.join("config.bin")).unwrap();
        tampered[0x100] ^= 0xFF;
        fs::write(dir.join("config.bin"), &tampered).unwrap();
        assert!(load_backup(&root, &entry.backup_id).is_err());

        // Removing backup.json falls back to standalone CRC-16 check -> still rejected.
        fs::remove_file(dir.join("backup.json")).unwrap();
        assert!(load_backup(&root, &entry.backup_id).is_err());

        // Writing the valid config.bin without backup.json succeeds.
        fs::write(dir.join("config.bin"), snap.config.as_bytes()).unwrap();
        let loaded = load_backup(&root, &entry.backup_id).unwrap();
        assert!(loaded.manifest.is_none());
    }

    #[test]
    fn load_backup_accepts_non_idempotent_device_crc_with_sha256_manifest() {
        let temp = TempDir::new("device-crc");
        let root = temp.0.join("backups");
        let mut config = Bt2Config::zeroed();
        config.set_profile_name(Slot::S1, "Device").unwrap();
        // Simulate a real device dump where recompute_crc ran over a non-zero prior CRC.
        config.as_mut_bytes()[OFF_CRC16..OFF_CRC16 + 4].copy_from_slice(&0x2C55u32.to_le_bytes());
        let stored_crc = config.recompute_crc();
        let snap = ConfigSnapshot {
            config,
            stored_crc,
            computed_crc: 0,
            crc_valid: false,
        };
        let steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        let entry = write_auto_backup(&root, None, &snap, &steps).unwrap();

        let loaded = load_backup(&root, &entry.backup_id).unwrap();
        assert_eq!(loaded.config.as_bytes(), snap.config.as_bytes());
    }

    #[test]
    fn load_backup_rejects_corrupted_backup_json() {
        let temp = TempDir::new("corrupt-json");
        let root = temp.0.join("backups");
        let snap = sample_snapshot();
        let steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        let entry = write_auto_backup(&root, None, &snap, &steps).unwrap();
        let dir = root.join(&entry.backup_id);

        fs::write(dir.join("backup.json"), "{ invalid json").unwrap();
        let err = load_backup(&root, &entry.backup_id).unwrap_err();
        assert!(err.contains("backup.json"));
    }

    #[cfg(unix)]
    #[test]
    fn load_backup_rejects_symlinks_without_leaking_full_path() {
        use std::os::unix::fs::symlink;

        let temp = TempDir::new("symlinks");
        let root = temp.0.join("backups");
        let snap = sample_snapshot();
        let steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        let entry = write_auto_backup(&root, None, &snap, &steps).unwrap();
        let dir = root.join(&entry.backup_id);

        // 1. backup.json as symlink must fail closed (not return Ok(None)).
        let outside_json = temp.0.join("outside.json");
        fs::write(&outside_json, fs::read(dir.join("backup.json")).unwrap()).unwrap();
        fs::remove_file(dir.join("backup.json")).unwrap();
        symlink(&outside_json, dir.join("backup.json")).unwrap();
        let err = load_backup(&root, &entry.backup_id).unwrap_err();
        assert!(!err.contains(&temp.0.display().to_string()));

        // 2. config.bin as symlink must be rejected.
        fs::remove_file(dir.join("backup.json")).unwrap();
        let outside_cfg = temp.0.join("outside.bin");
        fs::write(&outside_cfg, snap.config.as_bytes()).unwrap();
        fs::remove_file(dir.join("config.bin")).unwrap();
        symlink(&outside_cfg, dir.join("config.bin")).unwrap();
        let err = load_backup(&root, &entry.backup_id).unwrap_err();
        assert!(!err.contains(&temp.0.display().to_string()));

        // 3. backup directory itself as symlink must be rejected.
        let real_dir = temp.0.join("real_backup");
        fs::create_dir_all(&real_dir).unwrap();
        fs::write(real_dir.join("config.bin"), snap.config.as_bytes()).unwrap();
        symlink(&real_dir, root.join("linked_backup")).unwrap();
        let err = load_backup(&root, "linked_backup").unwrap_err();
        assert!(!err.contains(&temp.0.display().to_string()));
    }

    #[test]
    fn utc_timestamp_formats_known_epoch() {
        // 2026-11-29T00:00:00Z = 20786 days * 86400
        let (stamp, iso) = format_utc_timestamp(20_786 * 86_400 + 3_723);
        assert_eq!(stamp, "20261129-010203");
        assert_eq!(iso, "2026-11-29T01:02:03Z");
    }
}
