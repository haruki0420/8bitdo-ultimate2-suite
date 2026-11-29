//! Lightweight per-session automatic backup and restore storage.
//!
//! Backups are stored under `<app_data_dir>/backups/<timestamp>/` with
//! `config.bin` (2768 bytes) and `backup.json` (metadata + non-empty macros).
//! Only the most recent [`MAX_BACKUP_GENERATIONS`] (10) generations are kept.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use eightbitdo_core::{ConfigSnapshot, VersionInfo};
use eightbitdo_protocol::config_bt2::{Bt2Config, MacroIndex, Slot, CONFIG_SIZE, MACROS_PER_SLOT};
use eightbitdo_protocol::macro_data::MacroStep;
use serde::{Deserialize, Serialize};

use crate::dto::BackupEntryDto;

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
        match fs::create_dir(&candidate) {
            Ok(()) => {
                set_private_dir_perms(&candidate);
                chosen_id = Some(id);
                target_dir = candidate;
                break;
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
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
    write_private_file(&dir.join("config.bin"), config_bytes)?;

    let mut macros = Vec::new();
    for slot in Slot::ALL {
        for macro_idx in MacroIndex::ALL {
            let record = snapshot.config.macro_record(slot, macro_idx);
            let steps = &macro_steps[slot.index()][macro_idx.index()];
            if record.max_steps == 0 || record.max_steps == u16::MAX || steps.is_empty() {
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
        macros,
    };

    let json = serde_json::to_string_pretty(&manifest)
        .map_err(|err| format!("backup.json のシリアライズに失敗しました: {err}"))?;
    write_private_file(&dir.join("backup.json"), format!("{json}\n").as_bytes())?;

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
    reject_if_symlink(backups_root)?;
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

        let manifest = read_manifest_optional(&dir);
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

/// Load `config.bin` and optional `backup.json` from a validated `backup_id`.
pub fn load_backup(backups_root: &Path, backup_id: &str) -> Result<LoadedBackup, String> {
    validate_backup_id(backup_id)?;
    if !backups_root.exists() {
        return Err("バックアップディレクトリが見つかりません。".to_string());
    }
    reject_if_symlink(backups_root)?;

    let dir = backups_root.join(backup_id);
    let dir_meta = fs::symlink_metadata(&dir)
        .map_err(|_| format!("バックアップが見つかりません: {backup_id}"))?;
    if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
        return Err(format!("不正なバックアップ対象です: {backup_id}"));
    }

    let config_path = dir.join("config.bin");
    reject_if_symlink(&config_path)?;
    let bytes = fs::read(&config_path)
        .map_err(|err| format!("config.bin の読み込みに失敗しました: {err}"))?;
    let config = Bt2Config::from_bytes(&bytes)
        .map_err(|err| format!("config.bin の形式が不正です: {err}"))?;

    let manifest = read_manifest_optional(&dir);
    Ok(LoadedBackup {
        backup_id: backup_id.to_string(),
        config,
        manifest,
    })
}

fn read_manifest_optional(dir: &Path) -> Option<AutoBackupManifest> {
    let path = dir.join("backup.json");
    let meta = fs::symlink_metadata(&path).ok()?;
    if meta.file_type().is_symlink() || !meta.is_file() {
        return None;
    }
    let text = fs::read_to_string(&path).ok()?;
    serde_json::from_str(&text).ok()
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

fn reject_if_symlink(path: &Path) -> Result<(), String> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            return Err(format!(
                "シンボリックリンクはバックアップ対象にできません: {}",
                path.display()
            ));
        }
    }
    Ok(())
}

fn ensure_safe_dir(dir: &Path) -> Result<(), String> {
    reject_if_symlink(dir)?;
    fs::create_dir_all(dir)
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

fn write_private_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|err| format!("ファイル {} の作成に失敗しました: {err}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let _ = file.set_permissions(fs::Permissions::from_mode(0o600));
    }
    file.write_all(bytes)
        .and_then(|()| file.sync_all())
        .map_err(|err| {
            format!(
                "ファイル {} の書き込みに失敗しました: {err}",
                path.display()
            )
        })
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
        assert_eq!(
            loaded.manifest.unwrap().version_formatted,
            "v2.00".to_string()
        );
    }

    #[test]
    fn utc_timestamp_formats_known_epoch() {
        // 2026-11-29T00:00:00Z = 20786 days * 86400
        let (stamp, iso) = format_utc_timestamp(20_786 * 86_400 + 3_723);
        assert_eq!(stamp, "20261129-010203");
        assert_eq!(iso, "2026-11-29T01:02:03Z");
    }
}
