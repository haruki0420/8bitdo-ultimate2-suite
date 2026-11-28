//! Serializable DTOs, 2768-byte config summaries, and input normalization for
//! the read-only P2 Tauri backend.

use std::fmt::Write as _;

use eightbitdo_core::{BleDevice, ConfigSnapshot, VersionInfo};
use eightbitdo_protocol::config_bt2::{
    Argb, Bt2Config, GamepadMode, MacroIndex, RumbleRecord, Slot, SpecialFeature, BUTTON_COUNT,
    MACROS_PER_SLOT,
};
use eightbitdo_protocol::input_report::InputReport;
use eightbitdo_protocol::keymap::{ButtonIndex, KeyMap};
use eightbitdo_protocol::macro_data::MacroStep;
use serde::Serialize;

/// Stick Y axis sign confirmed on hardware (`docs/PROTOCOL_SPEC.md` §7.2):
/// raw `0` = up, `127`/`128` = center, `255` = down.
/// Multiplying `(raw_y - 127)` by `-1.0` maps "up" to `+1.0` and "down" to `-1.0`.
pub const Y_SIGN: f32 = -1.0;

/// Event channel name emitted by `ble_start_input_monitor`.
pub const INPUT_REPORT_EVENT: &str = "padbench://input-report";

const STICK_CENTER_RAW: f32 = 127.0;
const STICK_RANGE_RAW: f32 = 127.0;

/// BLE scan entry returned by `ble_scan`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BleScanDevice {
    pub name: String,
    pub address: String,
    pub rssi: Option<i16>,
    pub is_app: bool,
}

/// Active connection metadata returned by `ble_connect`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    pub name: String,
    pub address: String,
    pub mtu: u16,
}

/// Firmware version summary decoded from `ReadVersion`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionDto {
    pub raw_bytes: Vec<u8>,
    pub raw_hex: String,
    pub text: String,
    pub value_u32: Option<u32>,
    pub formatted: String,
}

/// Top-level header summary of the 2768-byte configuration block.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigSummaryDto {
    pub raw_bytes: Vec<u8>,
    pub stored_crc: u16,
    pub computed_crc: u16,
    pub crc_valid: bool,
    pub gamepad_mode_raw: u16,
    pub gamepad_mode_label: String,
    pub cur_slot_raw: u16,
    pub cur_slot: Option<u8>,
    pub slot_flags: [u32; 3],
    pub slot_flags_hex: [String; 3],
}

/// One entry out of the 22 remappable physical buttons.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonMappingDto {
    pub index: u8,
    pub button: String,
    pub target_bits: u32,
    pub target_name: String,
    pub is_default: bool,
}

/// Stick dead-zone and special-feature flags for one slot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickSummaryDto {
    pub flag: u32,
    pub left_start: u8,
    pub left_end: u8,
    pub right_start: u8,
    pub right_end: u8,
    pub invert_lx: bool,
    pub invert_ly: bool,
    pub invert_rx: bool,
    pub invert_ry: bool,
    pub swap_sticks: bool,
    pub swap_dpad_stick: bool,
    pub zero_deadzone: bool,
}

/// Trigger range and L2/R2 swap settings for one slot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerSummaryDto {
    pub flag: u32,
    pub left_start: u8,
    pub left_end: u8,
    pub right_start: u8,
    pub right_end: u8,
    pub swap_lr: bool,
}

/// Rumble motor levels for one slot.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RumbleSummaryDto {
    pub flag: u32,
    pub enabled: bool,
    pub left: f32,
    pub right: f32,
    pub level: Option<u8>,
    pub left_level: u8,
    pub right_level: u8,
}

/// Dynamic RGB theme (`+0x950`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicThemeDto {
    pub flag: u32,
    pub color_hex: String,
    pub bg_color_hex: String,
}

/// Hot-wheel RGB theme (`+0x974`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotWheelThemeDto {
    pub flag: u32,
    pub color_hex: String,
    pub bg_color_hex: String,
    pub speed: u8,
}

/// Single-color / 24-LED RGB theme (`+0x9A4`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SingleThemeDto {
    pub flag: u32,
    pub colors_hex: Vec<String>,
}

/// Unified LED summary for one slot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LedSummaryDto {
    pub category: String,
    pub dynamic: DynamicThemeDto,
    pub hotwheel: HotWheelThemeDto,
    pub single: SingleThemeDto,
}

/// Decoded 10-byte macro step (`1 ms` resolution).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroStepDto {
    pub ms_times: u16,
    pub keys_bits: u16,
    pub key_names: Vec<String>,
    pub left_x: u8,
    pub left_y: u8,
    pub right_x: u8,
    pub right_y: u8,
    pub lt_value: u8,
    pub rt_value: u8,
}

/// Macro slot header (`M1..M4`) + optional decoded steps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroSummaryDto {
    pub index: u8,
    pub number: u8,
    pub name: String,
    pub gamepad_mode: u8,
    pub special_flag: u8,
    pub max_steps: u16,
    pub offset: u16,
    pub trigger_bits: u32,
    pub trigger_name: String,
    pub cycles_num: u32,
    pub interval_ms: u32,
    pub steps: Vec<MacroStepDto>,
}

/// Full per-slot summary decoded from the 2768-byte config block.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotSummaryDto {
    pub slot_index: u8,
    pub slot_number: u8,
    pub slot_flag: u32,
    pub slot_flag_hex: String,
    pub name: String,
    pub map_key_flag: u32,
    pub button_mappings: Vec<ButtonMappingDto>,
    pub sticks: StickSummaryDto,
    pub triggers: TriggerSummaryDto,
    pub special_flag: u32,
    pub special_bits: u32,
    pub rumble: RumbleSummaryDto,
    pub led: LedSummaryDto,
    pub macro_slot_flag: u32,
    pub macro_total_cnt: u8,
    pub macros: Vec<MacroSummaryDto>,
}

/// Timestamped log entry exposed to the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntryDto {
    pub time: String,
    pub level: String,
    pub message: String,
}

/// Complete read-only device state returned by `ble_read_state`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceStateDto {
    pub version: VersionDto,
    pub config: ConfigSummaryDto,
    pub slots: Vec<SlotSummaryDto>,
    pub logs: Vec<LogEntryDto>,
}

/// Realtime input report event emitted on `padbench://input-report`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputReportEvent {
    pub keys: u32,
    pub pressed_buttons: Vec<String>,
    pub raw_left_x: u8,
    pub raw_left_y: u8,
    pub raw_right_x: u8,
    pub raw_right_y: u8,
    pub left_x: f32,
    pub left_y: f32,
    pub right_x: f32,
    pub right_y: f32,
    pub trigger_l: u8,
    pub trigger_r: u8,
    pub trigger_l_norm: f32,
    pub trigger_r_norm: f32,
    pub battery: u8,
    pub dropped_reports: u64,
}

/// Coalesces bursty 20 ms reports so only the latest sample is emitted per tick
/// and backpressure never queues stale frames.
#[derive(Debug, Default)]
pub struct LatestReportGate {
    pending: Option<InputReport>,
    dropped: u64,
}

impl LatestReportGate {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            pending: None,
            dropped: 0,
        }
    }

    /// Record a freshly received input report, overwriting any un-emitted older
    /// report and counting it as coalesced.
    pub fn push(&mut self, report: InputReport) {
        if self.pending.replace(report).is_some() {
            self.dropped = self.dropped.saturating_add(1);
        }
    }

    /// Take the latest pending report (if any) along with the number of dropped
    /// intermediate reports since the previous emit.
    pub fn take_ready(&mut self) -> Option<(InputReport, u64)> {
        let report = self.pending.take()?;
        let dropped = self.dropped;
        self.dropped = 0;
        Some((report, dropped))
    }

    /// Restore an unsent report if the caller decides to skip emitting under
    /// backpressure (e.g. a newer frame already arrived or emit channel busy).
    pub fn requeue_if_empty(&mut self, report: InputReport, prior_dropped: u64) {
        if self.pending.is_none() {
            self.pending = Some(report);
            self.dropped = self.dropped.saturating_add(prior_dropped);
        } else {
            self.dropped = self.dropped.saturating_add(prior_dropped + 1);
        }
    }
}

/// Normalize a raw stick X byte (`0 = left`, `127/128 = center`, `255 = right`)
/// into `-1.0..=1.0`.
#[must_use]
pub fn normalize_stick_x(raw_x: u8) -> f32 {
    clamp_unit((f32::from(raw_x) - STICK_CENTER_RAW) / STICK_RANGE_RAW)
}

/// Normalize a raw stick Y byte (`0 = up`, `127/128 = center`, `255 = down`)
/// using [`Y_SIGN`] so up is `+1.0` and down is `-1.0`.
#[must_use]
pub fn normalize_stick_y(raw_y: u8) -> f32 {
    let normalized = clamp_unit(((f32::from(raw_y) - STICK_CENTER_RAW) / STICK_RANGE_RAW) * Y_SIGN);
    if normalized == 0.0 {
        0.0
    } else {
        normalized
    }
}

fn clamp_unit(value: f32) -> f32 {
    value.clamp(-1.0, 1.0)
}

fn is_center_pair(x: u8, y: u8) -> bool {
    (x == 127 || x == 128) && (y == 127 || y == 128)
}

/// Convert a 12-byte [`InputReport`] into the frontend event payload.
#[must_use]
pub fn normalize_input_report(report: InputReport, dropped_reports: u64) -> InputReportEvent {
    let (left_x, left_y) = if is_center_pair(report.left_stick_x, report.left_stick_y) {
        (0.0, 0.0)
    } else {
        (
            normalize_stick_x(report.left_stick_x),
            normalize_stick_y(report.left_stick_y),
        )
    };
    let (right_x, right_y) = if is_center_pair(report.right_stick_x, report.right_stick_y) {
        (0.0, 0.0)
    } else {
        (
            normalize_stick_x(report.right_stick_x),
            normalize_stick_y(report.right_stick_y),
        )
    };

    InputReportEvent {
        keys: report.keys,
        pressed_buttons: decode_pressed_key_names(report.key_map()),
        raw_left_x: report.left_stick_x,
        raw_left_y: report.left_stick_y,
        raw_right_x: report.right_stick_x,
        raw_right_y: report.right_stick_y,
        left_x,
        left_y,
        right_x,
        right_y,
        trigger_l: report.trigger_l,
        trigger_r: report.trigger_r,
        trigger_l_norm: f32::from(report.trigger_l) / 255.0,
        trigger_r_norm: f32::from(report.trigger_r) / 255.0,
        battery: report.battery,
        dropped_reports,
    }
}

/// Decode all pressed button bit flags from a [`KeyMap`] bitmask.
#[must_use]
pub fn decode_pressed_key_names(mask: KeyMap) -> Vec<String> {
    const BITS: [(KeyMap, &str); 27] = [
        (KeyMap::A, "A"),
        (KeyMap::B, "B"),
        (KeyMap::X, "X"),
        (KeyMap::Y, "Y"),
        (KeyMap::L1, "L1"),
        (KeyMap::R1, "R1"),
        (KeyMap::L2, "L2"),
        (KeyMap::R2, "R2"),
        (KeyMap::L3, "L3"),
        (KeyMap::R3, "R3"),
        (KeyMap::SELECT, "Select"),
        (KeyMap::START, "Start"),
        (KeyMap::SCREENSHOT, "ScreenShot"),
        (KeyMap::HOME, "Home"),
        (KeyMap::UP, "Up"),
        (KeyMap::DOWN, "Down"),
        (KeyMap::LEFT, "Left"),
        (KeyMap::RIGHT, "Right"),
        (KeyMap::P1, "P1"),
        (KeyMap::P2, "P2"),
        (KeyMap::P3, "P3"),
        (KeyMap::P4, "P4"),
        (KeyMap::TURBO, "Turbo"),
        (KeyMap::TURBO_AUTO, "Turbo_Auto"),
        (KeyMap::TURBO_3, "Turbo_3"),
        (KeyMap::BT_CON, "BT_CON"),
        (KeyMap::SWAP, "Swap"),
    ];

    if mask.is_empty() {
        return Vec::new();
    }

    BITS.iter()
        .filter(|&&(bit, _)| mask.contains(bit))
        .map(|&(_, label)| label.to_string())
        .collect()
}

/// Filter and sort `"80ND"` App Mode devices from a `scan_devices` result.
#[must_use]
pub fn build_scan_devices(devices: Vec<BleDevice>) -> Vec<BleScanDevice> {
    let mut out: Vec<BleScanDevice> = devices
        .into_iter()
        .filter(|device| device.is_app)
        .map(|device| BleScanDevice {
            name: device.name.unwrap_or_else(|| "80ND".to_string()),
            address: device.address,
            rssi: device.rssi,
            is_app: device.is_app,
        })
        .collect();
    out.sort_by(|a, b| {
        b.rssi
            .cmp(&a.rssi)
            .then_with(|| a.address.cmp(&b.address))
    });
    out
}

/// Build [`DeviceStateDto`] from decoded protocol structures and logs.
#[must_use]
pub fn build_device_state_dto(
    version: &VersionInfo,
    snapshot: &ConfigSnapshot,
    macro_steps: &[[Vec<MacroStep>; MACROS_PER_SLOT]; 3],
    logs: &[LogEntryDto],
) -> DeviceStateDto {
    let config = &snapshot.config;
    let slot_flags = config.slot_flags();
    let slot_flags_hex = [
        format_hex32(slot_flags[0]),
        format_hex32(slot_flags[1]),
        format_hex32(slot_flags[2]),
    ];

    let version_dto = build_version_dto(version);
    let config_dto = ConfigSummaryDto {
        raw_bytes: config.as_bytes().to_vec(),
        stored_crc: snapshot.stored_crc,
        computed_crc: snapshot.computed_crc,
        crc_valid: snapshot.crc_valid,
        gamepad_mode_raw: config.gamepad_mode_raw(),
        gamepad_mode_label: format_gamepad_mode(config.gamepad_mode(), config.gamepad_mode_raw()),
        cur_slot_raw: config.cur_slot_raw(),
        cur_slot: config.cur_slot().map(|slot| slot.index() as u8),
        slot_flags,
        slot_flags_hex,
    };

    let slots = Slot::ALL
        .iter()
        .map(|&slot| build_slot_summary(config, slot, &macro_steps[slot.index()]))
        .collect();

    DeviceStateDto {
        version: version_dto,
        config: config_dto,
        slots,
        logs: logs.to_vec(),
    }
}

fn build_version_dto(version: &VersionInfo) -> VersionDto {
    let value_u32 = <[u8; 4]>::try_from(version.raw.as_slice())
        .ok()
        .map(u32::from_le_bytes);
    let formatted = match value_u32 {
        Some(v) if v > 0 && v < 10_000 => {
            format!("v{}.{:02} (0x{:X})", v / 100, v % 100, v)
        }
        Some(v) => format!("0x{v:08X}"),
        None if !version.text.is_empty() => version.text.clone(),
        None => "—".to_string(),
    };
    VersionDto {
        raw_bytes: version.raw.clone(),
        raw_hex: hex_upper(&version.raw),
        text: version.text.clone(),
        value_u32,
        formatted,
    }
}

fn build_slot_summary(
    config: &Bt2Config,
    slot: Slot,
    slot_macro_steps: &[Vec<MacroStep>; MACROS_PER_SLOT],
) -> SlotSummaryDto {
    let slot_flag = config.slot_flag(slot);
    let map_key = config.map_key(slot);
    let mut button_mappings = Vec::with_capacity(BUTTON_COUNT);
    for (idx, &button) in ButtonIndex::ALL.iter().enumerate() {
        let target = map_key.keys[idx];
        button_mappings.push(ButtonMappingDto {
            index: idx as u8,
            button: button.label().to_string(),
            target_bits: target.bits(),
            target_name: format_key_map(target),
            is_default: target == button.default_key(),
        });
    }

    let joy = config.joy(slot);
    let trigger = config.trigger(slot);
    let special = config.special(slot);
    let rumble = config.rumble(slot);
    let dynamic = config.dynamic_theme(slot);
    let hotwheel = config.hotwheel_theme(slot);
    let single = config.single_theme(slot);
    let macro_slot = config.macro_slot(slot);

    let sticks = StickSummaryDto {
        flag: joy.flag,
        left_start: joy.left_start_value,
        left_end: joy.left_end_value,
        right_start: joy.right_start_value,
        right_end: joy.right_end_value,
        invert_lx: special.features.contains(SpecialFeature::LX_FLIP),
        invert_ly: special.features.contains(SpecialFeature::LY_FLIP),
        invert_rx: special.features.contains(SpecialFeature::RX_FLIP),
        invert_ry: special.features.contains(SpecialFeature::RY_FLIP),
        swap_sticks: special.features.contains(SpecialFeature::STICK_SWAP),
        swap_dpad_stick: special.features.contains(SpecialFeature::DPAD_SWAP),
        zero_deadzone: special.features.contains(SpecialFeature::ZERO_DEADZONE),
    };

    let triggers = TriggerSummaryDto {
        flag: trigger.flag,
        left_start: trigger.left_start_value,
        left_end: trigger.left_end_value,
        right_start: trigger.right_start_value,
        right_end: trigger.right_end_value,
        swap_lr: special.features.contains(SpecialFeature::TRIGGER_SWAP),
    };

    let rumble_dto = RumbleSummaryDto {
        flag: rumble.flag,
        enabled: special.features.contains(SpecialFeature::VIBRATION) || rumble.flag == 1,
        left: rumble.left,
        right: rumble.right,
        level: rumble.level(),
        left_level: nearest_rumble_level(rumble.left),
        right_level: nearest_rumble_level(rumble.right),
    };

    let led = LedSummaryDto {
        category: if single.flag == 1 && dynamic.flag == 0 && hotwheel.flag == 0 {
            "custom".to_string()
        } else {
            "default".to_string()
        },
        dynamic: DynamicThemeDto {
            flag: dynamic.flag,
            color_hex: argb_to_rgb_hex(dynamic.color),
            bg_color_hex: argb_to_rgb_hex(dynamic.bg_color),
        },
        hotwheel: HotWheelThemeDto {
            flag: hotwheel.flag,
            color_hex: argb_to_rgb_hex(hotwheel.color),
            bg_color_hex: argb_to_rgb_hex(hotwheel.bg_color),
            speed: hotwheel.speed,
        },
        single: SingleThemeDto {
            flag: single.flag,
            colors_hex: single.colors.iter().copied().map(argb_to_rgb_hex).collect(),
        },
    };

    let macros = MacroIndex::ALL
        .iter()
        .map(|&macro_idx| {
            let record = macro_slot.records[macro_idx.index()];
            let steps = slot_macro_steps[macro_idx.index()]
                .iter()
                .map(|step| MacroStepDto {
                    ms_times: step.ms_times,
                    keys_bits: step.keys,
                    key_names: decode_pressed_key_names(step.key_map()),
                    left_x: step.left_x,
                    left_y: step.left_y,
                    right_x: step.right_x,
                    right_y: step.right_y,
                    lt_value: step.lt_value,
                    rt_value: step.rt_value,
                })
                .collect();
            let decoded_name = record.name();
            MacroSummaryDto {
                index: macro_idx.index() as u8,
                number: (macro_idx.index() + 1) as u8,
                name: if decoded_name.is_empty() {
                    format!("マクロ {}", macro_idx.index() + 1)
                } else {
                    decoded_name
                },
                gamepad_mode: record.gamepad_mode,
                special_flag: record.special_flag,
                max_steps: record.max_steps,
                offset: record.offset,
                trigger_bits: record.key_map.bits(),
                trigger_name: format_key_map(record.key_map),
                cycles_num: record.cycles_num,
                interval_ms: record.interval_ms,
                steps,
            }
        })
        .collect();

    let raw_name = config.profile_name(slot);
    SlotSummaryDto {
        slot_index: slot.index() as u8,
        slot_number: slot.number(),
        slot_flag,
        slot_flag_hex: format_hex32(slot_flag),
        name: if raw_name.is_empty() {
            format!("スロット {}", slot.number())
        } else {
            raw_name
        },
        map_key_flag: map_key.flag,
        button_mappings,
        sticks,
        triggers,
        special_flag: special.flag,
        special_bits: special.features.bits(),
        rumble: rumble_dto,
        led,
        macro_slot_flag: macro_slot.flag,
        macro_total_cnt: macro_slot.total_cnt,
        macros,
    }
}

fn nearest_rumble_level(value: f32) -> u8 {
    if !value.is_finite() {
        return 0;
    }
    let mut best_idx = 0usize;
    let mut best_diff = f32::MAX;
    for (idx, &candidate) in RumbleRecord::LEVELS.iter().enumerate() {
        let diff = (value - candidate).abs();
        if diff < best_diff {
            best_diff = diff;
            best_idx = idx;
        }
    }
    best_idx as u8
}

fn format_gamepad_mode(mode: Option<GamepadMode>, raw: u16) -> String {
    match mode {
        Some(GamepadMode::Switch) => "Switch (0)".to_string(),
        Some(GamepadMode::GamepadJM) => "Gamepad J/M (1)".to_string(),
        Some(GamepadMode::Mac) => "Mac (2)".to_string(),
        Some(GamepadMode::XInput) => "XInput (3)".to_string(),
        Some(GamepadMode::Extended) => "Extended (4)".to_string(),
        Some(GamepadMode::Unselected) => "Unselected (5)".to_string(),
        None => format!("Unknown (0x{raw:04X})"),
    }
}

fn format_key_map(key: KeyMap) -> String {
    match key.name() {
        Some(name) => name.to_string(),
        None if key.bits() == u32::MAX => "0xFFFFFFFF".to_string(),
        None => format!("0x{:08X}", key.bits()),
    }
}

fn format_hex32(value: u32) -> String {
    format!("0x{value:08X}")
}

fn argb_to_rgb_hex(argb: Argb) -> String {
    format!("#{:02X}{:02X}{:02X}", argb.r(), argb.g(), argb.b())
}

fn hex_upper(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(out, "{byte:02X}");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use eightbitdo_protocol::config_bt2::{
        DynamicTheme, HotWheelTheme, JoyRecord, MapKeyRecord, SingleTheme, SpecialRecord,
        TriggerRecord, CONFIG_SIZE,
    };

    #[test]
    fn y_sign_matches_hardware_up_positive_down_negative() {
        assert_eq!(Y_SIGN, -1.0);
        // Hardware 0 = up -> +1.0
        assert_eq!(normalize_stick_y(0), 1.0);
        // Hardware 127 = center -> 0.0
        assert_eq!(normalize_stick_y(127), 0.0);
        // Hardware 255 = down -> -1.0
        assert_eq!(normalize_stick_y(255), -1.0);
    }

    #[test]
    fn normalize_input_report_snaps_127_128_center_and_decodes_paddles() {
        let report = InputReport {
            keys: (KeyMap::A | KeyMap::P1 | KeyMap::P2 | KeyMap::P3 | KeyMap::P4).bits(),
            left_stick_x: 128,
            left_stick_y: 127,
            right_stick_x: 255,
            right_stick_y: 0,
            trigger_l: 255,
            trigger_r: 0,
            battery: 88,
            reserved: 0,
        };
        let ev = normalize_input_report(report, 2);
        assert_eq!(ev.left_x, 0.0);
        assert_eq!(ev.left_y, 0.0);
        assert_eq!(ev.right_x, 1.0);
        assert_eq!(ev.right_y, 1.0);
        assert_eq!(ev.trigger_l_norm, 1.0);
        assert_eq!(ev.trigger_r_norm, 0.0);
        assert_eq!(ev.battery, 88);
        assert_eq!(ev.dropped_reports, 2);
        assert_eq!(ev.pressed_buttons, vec!["A", "P1", "P2", "P3", "P4"]);
    }

    #[test]
    fn latest_report_gate_coalesces_bursts_and_tracks_drops() {
        let mut gate = LatestReportGate::new();
        assert!(gate.take_ready().is_none());

        gate.push(InputReport {
            battery: 10,
            ..InputReport::default()
        });
        gate.push(InputReport {
            battery: 20,
            ..InputReport::default()
        });
        gate.push(InputReport {
            battery: 30,
            ..InputReport::default()
        });

        let (latest, dropped) = gate.take_ready().expect("latest report");
        assert_eq!(latest.battery, 30);
        assert_eq!(dropped, 2);
        assert!(gate.take_ready().is_none());

        gate.requeue_if_empty(latest, 1);
        let (requeued, dropped2) = gate.take_ready().expect("requeued report");
        assert_eq!(requeued.battery, 30);
        assert_eq!(dropped2, 1);
    }

    #[test]
    fn build_scan_devices_filters_app_mode_and_sorts_by_rssi() {
        let devices = vec![
            BleDevice {
                name: Some("Other".to_string()),
                address: "11:22:33:44:55:66".to_string(),
                rssi: Some(-30),
                is_app: false,
            },
            BleDevice {
                name: Some("80ND".to_string()),
                address: "AA:BB:CC:DD:EE:02".to_string(),
                rssi: Some(-70),
                is_app: true,
            },
            BleDevice {
                name: None,
                address: "AA:BB:CC:DD:EE:01".to_string(),
                rssi: Some(-50),
                is_app: true,
            },
        ];

        let filtered = build_scan_devices(devices);
        assert_eq!(filtered.len(), 2);
        assert_eq!(filtered[0].address, "AA:BB:CC:DD:EE:01");
        assert_eq!(filtered[0].name, "80ND");
        assert_eq!(filtered[1].address, "AA:BB:CC:DD:EE:02");
    }

    #[test]
    fn build_device_state_dto_extracts_all_slot_summaries() {
        let mut config = Bt2Config::zeroed();
        config.set_slot_flag(Slot::S1, 0x2020_0911);
        config.set_slot_flag(Slot::S2, 0x2020_0911);
        config.set_slot_flag(Slot::S3, 0xFFFF_FFFF);
        config.set_gamepad_mode(GamepadMode::Switch);
        config.set_cur_slot(Some(Slot::S1));
        config.set_profile_name(Slot::S1, "Action").unwrap();
        config.set_rumble(Slot::S1, &RumbleRecord::from_level(4).unwrap());
        config.set_joy(
            Slot::S1,
            &JoyRecord {
                flag: 1,
                left_start_value: 17,
                left_end_value: 128,
                right_start_value: 12,
                right_end_value: 128,
            },
        );
        config.set_trigger(
            Slot::S1,
            &TriggerRecord {
                flag: 1,
                left_start_value: 15,
                left_end_value: 255,
                right_start_value: 15,
                right_end_value: 255,
            },
        );
        config.set_special(
            Slot::S1,
            &SpecialRecord {
                flag: 1,
                features: SpecialFeature::LX_FLIP
                    | SpecialFeature::TRIGGER_SWAP
                    | SpecialFeature::VIBRATION,
            },
        );
        let mut map = MapKeyRecord::identity();
        map.flag = 0x2020_0911;
        map.set(ButtonIndex::P1, KeyMap::B);
        config.set_map_key(Slot::S1, &map);
        config.set_dynamic_theme(
            Slot::S1,
            &DynamicTheme {
                flag: 1,
                color: Argb::from_rgba(0x0E, 0xA5, 0xE9, 0xFF),
                bg_color: Argb::from_rgba(0x2B, 0x5B, 0xB5, 0xFF),
            },
        );
        config.set_hotwheel_theme(
            Slot::S1,
            &HotWheelTheme {
                flag: 0,
                color: Argb::from_rgba(0xF9, 0x73, 0x16, 0xFF),
                bg_color: Argb::from_rgba(0xDC, 0x26, 0x26, 0xFF),
                speed: 9,
            },
        );
        config.set_single_theme(
            Slot::S1,
            &SingleTheme {
                flag: 0,
                colors: [Argb::from_rgba(0x2B, 0x5B, 0xB5, 0xFF); 24],
            },
        );
        let crc = config.recompute_crc();

        let snapshot = ConfigSnapshot {
            config,
            stored_crc: crc,
            computed_crc: crc,
            crc_valid: true,
        };
        let version = VersionInfo {
            raw: vec![0xC8, 0x00, 0x00, 0x00],
            text: String::new(),
        };
        let macro_steps: [[Vec<MacroStep>; MACROS_PER_SLOT]; 3] = Default::default();
        let dto = build_device_state_dto(&version, &snapshot, &macro_steps, &[]);

        assert_eq!(dto.version.formatted, "v2.00 (0xC8)");
        assert_eq!(dto.config.raw_bytes.len(), CONFIG_SIZE);
        assert!(dto.config.crc_valid);
        assert_eq!(dto.config.slot_flags_hex[0], "0x20200911");
        assert_eq!(dto.config.slot_flags_hex[2], "0xFFFFFFFF");
        assert_eq!(dto.slots.len(), 3);
        assert_eq!(dto.slots[0].name, "Action");
        assert_eq!(dto.slots[0].button_mappings.len(), BUTTON_COUNT);
        assert_eq!(dto.slots[0].button_mappings[18].button, "P1");
        assert_eq!(dto.slots[0].button_mappings[18].target_name, "B");
        assert!(!dto.slots[0].button_mappings[18].is_default);
        assert!(dto.slots[0].sticks.invert_lx);
        assert!(dto.slots[0].triggers.swap_lr);
        assert_eq!(dto.slots[0].rumble.level, Some(4));
        assert_eq!(dto.slots[0].led.dynamic.color_hex, "#0EA5E9");
    }
}
