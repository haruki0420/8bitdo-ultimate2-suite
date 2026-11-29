//! Serializable DTOs, 2768-byte config summaries, write plan builders,
//! macro import/export codecs, and input normalization for the Tauri backend.

use std::fmt::Write as _;

use eightbitdo_core::config_ops::{ConfigEdit, ConfigWritePlan};
use eightbitdo_core::{BleDevice, ConfigSnapshot, VersionInfo};
use eightbitdo_protocol::config_bt2::{
    Argb, Bt2Config, DynamicTheme, GamepadMode, HotWheelTheme, JoyRecord, MacroIndex, RumbleRecord,
    Slot, SpecialFeature, SpecialRecord, TriggerRecord, BUTTON_COUNT, MACROS_PER_SLOT,
    SINGLE_LED_COUNT,
};
use eightbitdo_protocol::input_report::InputReport;
use eightbitdo_protocol::keymap::{ButtonIndex, KeyMap};
use eightbitdo_protocol::macro_data::{MacroFile, MacroStep, MAX_MACRO_STEPS};
use serde::{Deserialize, Serialize};

/// Stick Y axis sign confirmed on hardware (`docs/PROTOCOL_SPEC.md` §7.2):
/// raw `0` = up, `127`/`128` = center, `255` = down.
/// Multiplying `(raw_y - 127)` by `-1.0` maps "up" to `+1.0` and "down" to `-1.0`.
pub const Y_SIGN: f32 = -1.0;

/// Event channel name emitted by `ble_start_input_monitor`.
pub const INPUT_REPORT_EVENT: &str = "padbench://input-report";

/// Event channel name emitted while a macro recording is active or finished.
pub const RECORDING_STATUS_EVENT: &str = "padbench://recording-status";

/// Event channel name emitted when the background BLE polling loop disconnects unexpectedly.
pub const BLE_DISCONNECTED_EVENT: &str = "padbench://ble-disconnected";

const STICK_CENTER_RAW: f32 = 127.0;
const STICK_RANGE_RAW: f32 = 127.0;

/// Maximum byte size accepted by `macro_parse_import` (256 KiB).
pub const MAX_MACRO_IMPORT_BYTES: usize = 256 * 1024;

/// Union of every documented [`SpecialFeature`] bit in `eightbitdo-protocol`.
const KNOWN_SPECIAL_FEATURE_BITS: u32 = SpecialFeature::LX_FLIP.bits()
    | SpecialFeature::LY_FLIP.bits()
    | SpecialFeature::RX_FLIP.bits()
    | SpecialFeature::RY_FLIP.bits()
    | SpecialFeature::STICK_SWAP.bits()
    | SpecialFeature::TRIGGER_SWAP.bits()
    | SpecialFeature::DPAD_SWAP.bits()
    | SpecialFeature::RS_TRIGGER_FLIP.bits()
    | SpecialFeature::MOTION_SENSITIVITY.bits()
    | SpecialFeature::ZERO_DEADZONE.bits()
    | SpecialFeature::FOUR_WAY.bits()
    | SpecialFeature::TRIGGER_VIBRATION.bits()
    | SpecialFeature::VIBRATION.bits()
    | SpecialFeature::JOY_SHARE_1.bits()
    | SpecialFeature::JOY_SHARE_2.bits();

/// Low 16-bit button mask recordable in a 10-byte [`MacroStep`].
const MACRO_STEP_VALID_KEY_BITS: u32 = KeyMap::START.bits()
    | KeyMap::L3.bits()
    | KeyMap::R3.bits()
    | KeyMap::SELECT.bits()
    | KeyMap::X.bits()
    | KeyMap::Y.bits()
    | KeyMap::RIGHT.bits()
    | KeyMap::LEFT.bits()
    | KeyMap::DOWN.bits()
    | KeyMap::UP.bits()
    | KeyMap::L1.bits()
    | KeyMap::R1.bits()
    | KeyMap::B.bits()
    | KeyMap::A.bits()
    | KeyMap::L2.bits()
    | KeyMap::R2.bits();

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
            self.dropped = self.dropped.saturating_add(prior_dropped.saturating_add(1));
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
    out.sort_by(|a, b| b.rssi.cmp(&a.rssi).then_with(|| a.address.cmp(&b.address)));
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

/// Recording status payload emitted on `padbench://recording-status`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatusEvent {
    pub recording: bool,
    pub steps: usize,
    pub total_ms: u32,
}

/// Disconnect notification emitted on `padbench://ble-disconnected`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BleDisconnectedEvent {
    pub reason: String,
}

/// Finalized macro recording returned by `ble_stop_macro_recording`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedMacroDto {
    pub steps: Vec<MacroStepDto>,
    pub total_ms: u32,
    pub quantized: bool,
}

/// Automatic backup entry returned by `ble_list_backups`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntryDto {
    pub backup_id: String,
    pub created_at: String,
    pub size_bytes: u64,
    pub macro_count: usize,
    pub summary: String,
}

/// One physical button mapping edit inside `ConfigWriteRequestDto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonMappingEditDto {
    pub index: u8,
    pub target_bits: u32,
}

/// Stick dead-zone edit inside `ConfigWriteRequestDto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StickEditDto {
    pub left_start: u8,
    pub left_end: u8,
    pub right_start: u8,
    pub right_end: u8,
}

/// Trigger range edit inside `ConfigWriteRequestDto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerEditDto {
    pub left_start: u8,
    pub left_end: u8,
    pub right_start: u8,
    pub right_end: u8,
}

/// Rumble level edit inside `ConfigWriteRequestDto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RumbleEditDto {
    pub enabled: bool,
    pub left_level: u8,
    pub right_level: u8,
}

/// LED theme edit inside `ConfigWriteRequestDto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LedEditDto {
    pub category: String,
    pub default_preset: String,
    pub color_hex: String,
    pub bg_color_hex: String,
    pub speed: u8,
    pub colors_hex: Vec<String>,
}

/// Typed 2768-byte configuration write request from the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigWriteRequestDto {
    pub slot: u8,
    pub profile_name: Option<String>,
    pub gamepad_mode: Option<u16>,
    pub button_mappings: Option<Vec<ButtonMappingEditDto>>,
    pub sticks: Option<StickEditDto>,
    pub triggers: Option<TriggerEditDto>,
    pub special_bits: Option<u32>,
    pub rumble: Option<RumbleEditDto>,
    pub led: Option<LedEditDto>,
}

/// One editable macro step submitted from the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroStepInputDto {
    pub ms_times: u16,
    #[serde(default)]
    pub keys_bits: Option<u32>,
    #[serde(default)]
    pub key_names: Option<Vec<String>>,
    pub left_x: u8,
    pub left_y: u8,
    pub right_x: u8,
    pub right_y: u8,
    pub lt_value: u8,
    pub rt_value: u8,
}

/// Macro write request accepted by `ble_write_macro`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroWriteRequestDto {
    pub slot: u8,
    pub index: u8,
    pub name: String,
    pub trigger_bits: u32,
    pub cycles_num: u32,
    pub interval_ms: u32,
    pub steps: Vec<MacroStepInputDto>,
}

/// Parsed macro payload returned by `macro_parse_import`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroImportDto {
    pub name: String,
    pub trigger_bits: u32,
    pub trigger_name: String,
    pub cycles_num: u32,
    pub interval_ms: u32,
    pub steps: Vec<MacroStepDto>,
}

/// Macro export payload accepted by `macro_export_format`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroExportRequestDto {
    pub format: String,
    pub name: String,
    pub trigger_bits: u32,
    pub cycles_num: u32,
    pub interval_ms: u32,
    pub steps: Vec<MacroStepInputDto>,
}

/// Convert protocol [`MacroStep`] slice into frontend [`MacroStepDto`] list.
#[must_use]
pub fn macro_steps_to_dtos(steps: &[MacroStep]) -> Vec<MacroStepDto> {
    steps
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
        .collect()
}

/// Validate a UTF-16BE profile or macro name (max 16 UTF-16 units, no NUL).
pub fn validate_utf16_name(name: &str, label: &str) -> Result<(), String> {
    if name.encode_utf16().any(|unit| unit == 0) {
        return Err(format!("{label}に NUL 文字を含めることはできません。"));
    }
    let units = name.encode_utf16().count();
    if units > 16 {
        return Err(format!(
            "{label}は UTF-16 で 16 文字以内にしてください（現在 {units} 単位）。"
        ));
    }
    Ok(())
}

/// Validate and convert [`ConfigWriteRequestDto`] into a core [`ConfigWritePlan`].
pub fn build_config_write_plan(
    snapshot: &ConfigSnapshot,
    req: &ConfigWriteRequestDto,
) -> Result<(Slot, ConfigWritePlan), String> {
    let slot = Slot::try_from(req.slot)
        .map_err(|_| format!("スロット番号 {} が範囲外です (0..=2)。", req.slot))?;
    let mut plan = ConfigWritePlan::new();

    if let Some(name) = &req.profile_name {
        validate_utf16_name(name, "プロファイル名")?;
        plan.push(ConfigEdit::ProfileName {
            slot,
            name: name.clone(),
        });
    }

    if let Some(raw_mode) = req.gamepad_mode {
        let mode = GamepadMode::try_from(raw_mode)
            .map_err(|_| format!("未対応のコントローラモードです: {raw_mode}"))?;
        plan.push(ConfigEdit::GamepadMode(mode));
    }

    if let Some(mappings) = &req.button_mappings {
        if mappings.len() > BUTTON_COUNT {
            return Err(format!(
                "ボタンマッピングの指定件数が上限 ({BUTTON_COUNT}) を超えています（{} 件）。",
                mappings.len()
            ));
        }
        for edit in mappings {
            let button = ButtonIndex::from_index(usize::from(edit.index)).ok_or_else(|| {
                format!("ボタンインデックス {} が範囲外です (0..=21)。", edit.index)
            })?;
            let target = KeyMap::from_bits(edit.target_bits);
            if !target.is_single_documented() {
                return Err(format!(
                    "ボタン {} の割り当て先 0x{:08X} はドキュメント化された単一 KeyMap ではありません。",
                    button.label(),
                    edit.target_bits
                ));
            }
            if snapshot.config.map_key_entry(slot, button) != target {
                plan.push(ConfigEdit::ButtonRemap {
                    slot,
                    button,
                    to: target,
                });
            }
        }
    }

    if let Some(sticks) = &req.sticks {
        if sticks.left_start > 127 || sticks.right_start > 127 {
            return Err(
                "スティック中心デッドゾーンは 0..=127 の範囲で指定してください。".to_string(),
            );
        }
        if sticks.left_end > 128 || sticks.right_end > 128 {
            return Err("スティック外側有効範囲は 0..=128 の範囲で指定してください。".to_string());
        }
        if sticks.left_start > sticks.left_end || sticks.right_start > sticks.right_end {
            return Err(
                "スティックの範囲指定が不正です（開始値は終了値以下にしてください）。".to_string(),
            );
        }
        let existing = snapshot.config.joy(slot);
        let flag = if existing.flag == 0 { 1 } else { existing.flag };
        plan.push(ConfigEdit::Joy {
            slot,
            record: JoyRecord {
                flag,
                left_start_value: sticks.left_start,
                left_end_value: sticks.left_end,
                right_start_value: sticks.right_start,
                right_end_value: sticks.right_end,
            },
        });
    }

    if let Some(triggers) = &req.triggers {
        if triggers.left_start > triggers.left_end || triggers.right_start > triggers.right_end {
            return Err(
                "トリガーの範囲指定が不正です（開始値は終了値以下にしてください）。".to_string(),
            );
        }
        let existing = snapshot.config.trigger(slot);
        let flag = if existing.flag == 0 { 1 } else { existing.flag };
        plan.push(ConfigEdit::Trigger {
            slot,
            record: TriggerRecord {
                flag,
                left_start_value: triggers.left_start,
                left_end_value: triggers.left_end,
                right_start_value: triggers.right_start,
                right_end_value: triggers.right_end,
            },
        });
    }

    if let Some(rumble) = &req.rumble {
        let left = *RumbleRecord::LEVELS
            .get(usize::from(rumble.left_level))
            .ok_or_else(|| {
                format!(
                    "左モーター振動レベル {} が範囲外です (0..=5)。",
                    rumble.left_level
                )
            })?;
        let right = *RumbleRecord::LEVELS
            .get(usize::from(rumble.right_level))
            .ok_or_else(|| {
                format!(
                    "右モーター振動レベル {} が範囲外です (0..=5)。",
                    rumble.right_level
                )
            })?;
        plan.push(ConfigEdit::Rumble {
            slot,
            record: RumbleRecord {
                flag: u32::from(rumble.enabled),
                left,
                right,
            },
        });
    }

    if let Some(bits) = req.special_bits {
        let unknown = bits & !KNOWN_SPECIAL_FEATURE_BITS;
        if unknown != 0 {
            return Err(format!(
                "特殊機能ビットマスクに未定義ビットが含まれています: 0x{unknown:08X}"
            ));
        }
        let existing = snapshot.config.special(slot);
        let flag = if existing.flag == 0 { 1 } else { existing.flag };
        plan.push(ConfigEdit::Special {
            slot,
            record: SpecialRecord {
                flag,
                features: SpecialFeature(bits),
            },
        });
    }

    if let Some(led) = &req.led {
        let mut dyn_theme = snapshot.config.dynamic_theme(slot);
        let mut hw_theme = snapshot.config.hotwheel_theme(slot);
        let mut single_theme = snapshot.config.single_theme(slot);

        match led.category.as_str() {
            "custom" => {
                if led.colors_hex.len() != SINGLE_LED_COUNT {
                    return Err(format!(
                        "カスタム LED は {SINGLE_LED_COUNT} 色必要です（現在 {} 色）。",
                        led.colors_hex.len()
                    ));
                }
                let mut colors = [Argb(0); SINGLE_LED_COUNT];
                for (i, hex) in led.colors_hex.iter().enumerate() {
                    colors[i] = parse_rgb_hex(hex)?;
                }
                dyn_theme.flag = 0;
                hw_theme.flag = 0;
                single_theme.flag = 1;
                single_theme.colors = colors;
            }
            "default" => {
                let color = parse_rgb_hex(&led.color_hex)?;
                let bg_color = parse_rgb_hex(&led.bg_color_hex)?;
                if led.speed > 15 {
                    return Err(format!(
                        "LED エフェクト速度は 0..=15 です（{}）。",
                        led.speed
                    ));
                }
                single_theme.flag = 0;
                match led.default_preset.as_str() {
                    "close" => {
                        dyn_theme.flag = 0;
                        hw_theme.flag = 0;
                    }
                    "light_tracing" => {
                        dyn_theme = DynamicTheme {
                            flag: 1,
                            color,
                            bg_color,
                        };
                        hw_theme.flag = 0;
                    }
                    "fire_ring" => {
                        dyn_theme.flag = 0;
                        hw_theme = HotWheelTheme {
                            flag: 1,
                            color,
                            bg_color,
                            speed: led.speed,
                        };
                    }
                    other => {
                        return Err(format!("未対応の LED プリセットです: {other}"));
                    }
                }
            }
            other => {
                return Err(format!("未対応の LED カテゴリです: {other}"));
            }
        }

        plan.push(ConfigEdit::DynamicTheme {
            slot,
            theme: dyn_theme,
        });
        plan.push(ConfigEdit::HotWheelTheme {
            slot,
            theme: hw_theme,
        });
        plan.push(ConfigEdit::SingleTheme {
            slot,
            theme: single_theme,
        });
    }

    Ok((slot, plan))
}

fn parse_rgb_hex(raw: &str) -> Result<Argb, String> {
    let hex = raw.trim().strip_prefix('#').unwrap_or(raw.trim());
    if hex.len() != 6 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!(
            "RGB カラーは #RRGGBB 形式で指定してください: {raw}"
        ));
    }
    let rgb = u32::from_str_radix(hex, 16)
        .map_err(|_| format!("RGB カラーの解釈に失敗しました: {raw}"))?;
    Ok(Argb(0xFF00_0000 | rgb))
}

/// Validate and convert frontend [`MacroStepInputDto`] list into protocol [`MacroStep`]s.
pub fn parse_macro_steps_input(inputs: &[MacroStepInputDto]) -> Result<Vec<MacroStep>, String> {
    if inputs.is_empty() {
        return Err("マクロには 1 つ以上のステップが必要です。".to_string());
    }
    if inputs.len() > MAX_MACRO_STEPS {
        return Err(format!(
            "マクロのステップ数が上限（{MAX_MACRO_STEPS}）を超えています（現在 {}）。",
            inputs.len()
        ));
    }

    let mut out = Vec::with_capacity(inputs.len());
    for (idx, item) in inputs.iter().enumerate() {
        if item.ms_times == 0 {
            return Err(format!(
                "ステップ {} の時間は 1 ms 以上を指定してください。",
                idx + 1
            ));
        }
        let keys = if let Some(names) = &item.key_names {
            parse_macro_step_key_names(names)?
        } else {
            let raw_bits = item.keys_bits.unwrap_or(0);
            let unknown = raw_bits & !MACRO_STEP_VALID_KEY_BITS;
            if unknown != 0 {
                return Err(format!(
                    "ステップ {} の keysBits にプロトコル定義外のビットが含まれています: 0x{unknown:08X}",
                    idx + 1
                ));
            }
            raw_bits as u16
        };
        out.push(MacroStep {
            ms_times: item.ms_times,
            keys,
            rt_value: item.rt_value,
            lt_value: item.lt_value,
            left_x: item.left_x,
            left_y: item.left_y,
            right_x: item.right_x,
            right_y: item.right_y,
        });
    }
    Ok(out)
}

fn parse_macro_step_key_names(names: &[String]) -> Result<u16, String> {
    let mut mask: u16 = 0;
    for raw in names {
        let key = match raw.trim().to_ascii_uppercase().as_str() {
            "A" => KeyMap::A,
            "B" => KeyMap::B,
            "X" => KeyMap::X,
            "Y" => KeyMap::Y,
            "L1" | "LB" => KeyMap::L1,
            "R1" | "RB" => KeyMap::R1,
            "L2" | "LT" => KeyMap::L2,
            "R2" | "RT" => KeyMap::R2,
            "UP" => KeyMap::UP,
            "DOWN" => KeyMap::DOWN,
            "LEFT" => KeyMap::LEFT,
            "RIGHT" => KeyMap::RIGHT,
            "START" | "PLUS" => KeyMap::START,
            "SELECT" | "MINUS" => KeyMap::SELECT,
            "L3" | "LS" => KeyMap::L3,
            "R3" | "RS" => KeyMap::R3,
            other => {
                return Err(format!(
                    "マクロステップに未対応のボタン名があります: {other}"
                ));
            }
        };
        mask |= (key.bits() & 0xFFFF) as u16;
    }
    Ok(mask)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UiMacroJsonStep {
    ms: u16,
    keys: Vec<String>,
    #[serde(default = "default_axis_neutral")]
    lx: u8,
    #[serde(default = "default_axis_neutral")]
    ly: u8,
    #[serde(default = "default_axis_neutral")]
    rx: u8,
    #[serde(default = "default_axis_neutral")]
    ry: u8,
    #[serde(default)]
    lt: u8,
    #[serde(default)]
    rt: u8,
}

const fn default_axis_neutral() -> u8 {
    127
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UiMacroJson {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    cycles: Option<u32>,
    #[serde(default)]
    interval_ms: Option<u32>,
    #[serde(default)]
    trigger_bits: Option<u32>,
    steps: Vec<UiMacroJsonStep>,
}

/// Parse a macro from JSON (`MacroFile` or UI JSON), TOML (`MacroFile`), or `PADBENCH-M1:` share code.
pub fn parse_macro_import(raw_text: &str) -> Result<MacroImportDto, String> {
    if raw_text.len() > MAX_MACRO_IMPORT_BYTES {
        return Err(format!(
            "インポートデータが大きすぎます（上限 {} KiB）。",
            MAX_MACRO_IMPORT_BYTES / 1024
        ));
    }
    let trimmed = raw_text.trim();
    if trimmed.is_empty() {
        return Err("インポートするテキストが空です。".to_string());
    }

    let text = if let Some(b64) = trimmed.strip_prefix("PADBENCH-M1:") {
        let bytes = decode_base64(b64.trim())?;
        if bytes.len() > MAX_MACRO_IMPORT_BYTES {
            return Err(format!(
                "デコード後のデータが大きすぎます（上限 {} KiB）。",
                MAX_MACRO_IMPORT_BYTES / 1024
            ));
        }
        String::from_utf8(bytes)
            .map_err(|_| "共有コード内の文字列が有効な UTF-8 ではありません。".to_string())?
    } else {
        trimmed.to_string()
    };

    if let Ok(file) = serde_json::from_str::<MacroFile>(&text) {
        return macro_file_to_import_dto(file);
    }

    if let Ok(ui_json) = serde_json::from_str::<UiMacroJson>(&text) {
        let name = ui_json
            .name
            .unwrap_or_else(|| "取り込んだマクロ".to_string());
        validate_utf16_name(&name, "マクロ名")?;
        let inputs: Vec<MacroStepInputDto> = ui_json
            .steps
            .into_iter()
            .map(|s| MacroStepInputDto {
                ms_times: s.ms,
                keys_bits: None,
                key_names: Some(s.keys),
                left_x: s.lx,
                left_y: s.ly,
                right_x: s.rx,
                right_y: s.ry,
                lt_value: s.lt,
                rt_value: s.rt,
            })
            .collect();
        let steps = parse_macro_steps_input(&inputs)?;
        let trigger = KeyMap::from_bits(ui_json.trigger_bits.unwrap_or(0));
        return Ok(MacroImportDto {
            name,
            trigger_bits: trigger.bits(),
            trigger_name: format_key_map(trigger),
            cycles_num: ui_json.cycles.unwrap_or(1),
            interval_ms: ui_json.interval_ms.unwrap_or(0),
            steps: macro_steps_to_dtos(&steps),
        });
    }

    match toml::from_str::<MacroFile>(&text) {
        Ok(file) => macro_file_to_import_dto(file),
        Err(toml_err) => Err(format!(
            "JSON / TOML / 共有コードのいずれも解釈できませんでした: {toml_err}"
        )),
    }
}

fn macro_file_to_import_dto(file: MacroFile) -> Result<MacroImportDto, String> {
    if file.steps.is_empty() {
        return Err("マクロのステップ配列が空です。".to_string());
    }
    if file.steps.len() > MAX_MACRO_STEPS {
        return Err(format!(
            "マクロのステップ数が上限（{MAX_MACRO_STEPS}）を超えています（現在 {}）。",
            file.steps.len()
        ));
    }
    for (idx, step) in file.steps.iter().enumerate() {
        if step.ms_times == 0 {
            return Err(format!(
                "ステップ {} の時間 (ms_times) は 1 以上が必要です。",
                idx + 1
            ));
        }
    }
    let name = file.name.unwrap_or_else(|| "取り込んだマクロ".to_string());
    validate_utf16_name(&name, "マクロ名")?;

    Ok(MacroImportDto {
        name,
        trigger_bits: file.key_map.bits(),
        trigger_name: format_key_map(file.key_map),
        cycles_num: file.cycles_num.unwrap_or(1),
        interval_ms: file.interval_ms.unwrap_or(0),
        steps: macro_steps_to_dtos(&file.steps),
    })
}

/// Export a macro as CLI-compatible [`MacroFile`] JSON or TOML.
pub fn export_macro_format(req: &MacroExportRequestDto) -> Result<String, String> {
    validate_utf16_name(&req.name, "マクロ名")?;
    let steps = parse_macro_steps_input(&req.steps)?;
    let file = MacroFile {
        name: if req.name.trim().is_empty() {
            None
        } else {
            Some(req.name.clone())
        },
        gamepad_mode: 0,
        key_map: KeyMap::from_bits(req.trigger_bits),
        cycles_num: Some(req.cycles_num),
        interval_ms: Some(req.interval_ms),
        steps,
    };

    match req.format.trim().to_ascii_lowercase().as_str() {
        "json" => serde_json::to_string_pretty(&file)
            .map_err(|err| format!("JSON シリアライズに失敗しました: {err}")),
        "toml" => toml::to_string_pretty(&file)
            .map_err(|err| format!("TOML シリアライズに失敗しました: {err}")),
        other => Err(format!(
            "未対応のエクスポート形式です: {other} (json / toml)"
        )),
    }
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let bytes: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if bytes.is_empty() || !bytes.len().is_multiple_of(4) {
        return Err("共有コードの Base64 長さが不正です。".to_string());
    }
    let chunks = bytes.as_chunks::<4>().0;
    let last_idx = chunks.len() - 1;
    let mut out = Vec::with_capacity(chunks.len() * 3);
    for (chunk_idx, chunk) in chunks.iter().enumerate() {
        let mut vals = [0u8; 4];
        let mut pad = 0usize;
        for (i, &b) in chunk.iter().enumerate() {
            if b == b'=' {
                if chunk_idx != last_idx || i < 2 {
                    return Err("共有コードの Base64 パディングが不正です。".to_string());
                }
                pad += 1;
                vals[i] = 0;
            } else {
                if pad > 0 {
                    return Err("共有コードの Base64 パディング位置が不正です。".to_string());
                }
                vals[i] = match b {
                    b'A'..=b'Z' => b - b'A',
                    b'a'..=b'z' => b - b'a' + 26,
                    b'0'..=b'9' => b - b'0' + 52,
                    b'+' => 62,
                    b'/' => 63,
                    _ => return Err("共有コードに不正な Base64 文字が含まれています。".to_string()),
                };
            }
        }
        out.push((vals[0] << 2) | (vals[1] >> 4));
        if pad < 2 {
            out.push((vals[1] << 4) | (vals[2] >> 2));
        }
        if pad < 1 {
            out.push((vals[2] << 6) | vals[3]);
        }
    }
    Ok(out)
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

    #[test]
    fn config_write_request_builds_valid_plan_and_rejects_invalid_keymap() {
        let mut config = Bt2Config::zeroed();
        let mut map = MapKeyRecord::identity();
        map.keys[2] = KeyMap::from_bits(u32::MAX); // untouched raw sentinel
        config.set_map_key(Slot::S1, &map);
        let crc = config.recompute_crc();
        let snapshot = ConfigSnapshot {
            config,
            stored_crc: crc,
            computed_crc: crc,
            crc_valid: true,
        };

        let req = ConfigWriteRequestDto {
            slot: 0,
            profile_name: Some("Speed".to_string()),
            gamepad_mode: Some(0),
            button_mappings: Some(vec![ButtonMappingEditDto {
                index: 18, // P1
                target_bits: KeyMap::B.bits(),
            }]),
            sticks: Some(StickEditDto {
                left_start: 10,
                left_end: 128,
                right_start: 12,
                right_end: 120,
            }),
            triggers: Some(TriggerEditDto {
                left_start: 5,
                left_end: 150,
                right_start: 5,
                right_end: 150,
            }),
            special_bits: Some(SpecialFeature::TRIGGER_SWAP.bits()),
            rumble: Some(RumbleEditDto {
                enabled: true,
                left_level: 3,
                right_level: 4,
            }),
            led: Some(LedEditDto {
                category: "default".to_string(),
                default_preset: "fire_ring".to_string(),
                color_hex: "#F97316".to_string(),
                bg_color_hex: "#DC2626".to_string(),
                speed: 9,
                colors_hex: Vec::new(),
            }),
        };

        let (slot, plan) = build_config_write_plan(&snapshot, &req).expect("valid plan");
        assert_eq!(slot, Slot::S1);
        let prepared = plan.prepare(&snapshot).expect("prepare succeeds");
        assert!(!prepared.is_noop());
        assert_eq!(prepared.expected().profile_name(Slot::S1), "Speed");
        assert_eq!(
            prepared.expected().map_key_entry(Slot::S1, ButtonIndex::P1),
            KeyMap::B
        );
        // Untouched 0xFFFFFFFF entry was preserved.
        assert_eq!(
            prepared
                .expected()
                .map_key_entry(Slot::S1, ButtonIndex::X)
                .bits(),
            u32::MAX
        );
        assert_eq!(prepared.expected().hotwheel_theme(Slot::S1).flag, 1);
        assert_eq!(prepared.expected().hotwheel_theme(Slot::S1).speed, 9);

        // Reject MY_NULL (227) and combined key masks.
        for bad_bits in [KeyMap::MY_NULL.bits(), (KeyMap::A | KeyMap::B).bits()] {
            let bad_req = ConfigWriteRequestDto {
                slot: 0,
                profile_name: None,
                gamepad_mode: None,
                button_mappings: Some(vec![ButtonMappingEditDto {
                    index: 0,
                    target_bits: bad_bits,
                }]),
                sticks: None,
                triggers: None,
                special_bits: None,
                rumble: None,
                led: None,
            };
            assert!(build_config_write_plan(&snapshot, &bad_req).is_err());
        }
    }

    #[test]
    fn macro_json_and_toml_roundtrip_and_validation() {
        let export_req = MacroExportRequestDto {
            format: "toml".to_string(),
            name: "Jump".to_string(),
            trigger_bits: KeyMap::P1.bits(),
            cycles_num: 2,
            interval_ms: 40,
            steps: vec![
                MacroStepInputDto {
                    ms_times: 20,
                    keys_bits: None,
                    key_names: Some(vec!["A".to_string(), "R1".to_string()]),
                    left_x: 127,
                    left_y: 0,
                    right_x: 127,
                    right_y: 127,
                    lt_value: 0,
                    rt_value: 255,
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

        let toml_text = export_macro_format(&export_req).expect("toml export");
        let parsed_toml = parse_macro_import(&toml_text).expect("toml import");
        assert_eq!(parsed_toml.name, "Jump");
        assert_eq!(parsed_toml.trigger_bits, KeyMap::P1.bits());
        assert_eq!(parsed_toml.cycles_num, 2);
        assert_eq!(parsed_toml.interval_ms, 40);
        assert_eq!(parsed_toml.steps.len(), 2);
        assert_eq!(parsed_toml.steps[0].key_names, vec!["A", "R1"]);

        let mut json_req = export_req.clone();
        json_req.format = "json".to_string();
        let json_text = export_macro_format(&json_req).expect("json export");
        let parsed_json = parse_macro_import(&json_text).expect("json import");
        assert_eq!(parsed_json, parsed_toml);

        // UI share code / JSON format also parses cleanly.
        let ui_json = r#"{"name":"Dash","cycles":1,"intervalMs":10,"steps":[{"ms":30,"keys":["B"],"lx":127,"ly":127,"rx":127,"ry":127,"lt":0,"rt":0}]}"#;
        let parsed_ui = parse_macro_import(ui_json).expect("ui json import");
        assert_eq!(parsed_ui.name, "Dash");
        assert_eq!(parsed_ui.steps[0].key_names, vec!["B"]);

        // Reject invalid payloads.
        assert!(parse_macro_import("").is_err());
        assert!(parse_macro_import(r#"{"steps":[]}"#).is_err());
        assert!(parse_macro_import(r#"{"steps":[{"ms":0,"keys":[]}]}"#).is_err());
    }

    #[test]
    fn requeue_if_empty_saturates_dropped_count() {
        let mut gate = LatestReportGate::new();
        gate.push(InputReport::default());
        gate.requeue_if_empty(InputReport::default(), u64::MAX);
        let (_rep, dropped) = gate.take_ready().unwrap();
        assert_eq!(dropped, u64::MAX);
    }

    #[test]
    fn config_write_rejects_unknown_special_bits_inverted_ranges_and_excess_mappings() {
        let mut config = Bt2Config::zeroed();
        let crc = config.recompute_crc();
        let snapshot = ConfigSnapshot {
            config,
            stored_crc: crc,
            computed_crc: crc,
            crc_valid: true,
        };
        let empty_req = ConfigWriteRequestDto {
            slot: 0,
            profile_name: None,
            gamepad_mode: None,
            button_mappings: None,
            sticks: None,
            triggers: None,
            special_bits: None,
            rumble: None,
            led: None,
        };

        // Undefined SpecialFeature bit (bit 31, bit 5, etc.) must be rejected.
        for bad_special in [
            0x8000_0000u32,
            0x0000_0020u32,
            0x0000_0040u32,
            0x0001_0000u32,
        ] {
            let mut req = empty_req.clone();
            req.special_bits = Some(bad_special);
            assert!(
                build_config_write_plan(&snapshot, &req).is_err(),
                "expected rejection for unknown special_bits 0x{bad_special:08X}"
            );
        }

        // Stick start > end must be rejected.
        let mut bad_stick_l = empty_req.clone();
        bad_stick_l.sticks = Some(StickEditDto {
            left_start: 80,
            left_end: 70,
            right_start: 10,
            right_end: 120,
        });
        assert!(build_config_write_plan(&snapshot, &bad_stick_l).is_err());

        let mut bad_stick_r = empty_req.clone();
        bad_stick_r.sticks = Some(StickEditDto {
            left_start: 10,
            left_end: 120,
            right_start: 90,
            right_end: 80,
        });
        assert!(build_config_write_plan(&snapshot, &bad_stick_r).is_err());

        // Trigger start > end must be rejected.
        let mut bad_trig = empty_req.clone();
        bad_trig.triggers = Some(TriggerEditDto {
            left_start: 200,
            left_end: 100,
            right_start: 0,
            right_end: 255,
        });
        assert!(build_config_write_plan(&snapshot, &bad_trig).is_err());

        // > 22 button mappings must be rejected (DoS cap).
        let mut too_many = empty_req;
        too_many.button_mappings = Some(
            (0..23)
                .map(|i| ButtonMappingEditDto {
                    index: (i % BUTTON_COUNT) as u8,
                    target_bits: KeyMap::A.bits(),
                })
                .collect(),
        );
        assert!(build_config_write_plan(&snapshot, &too_many).is_err());
    }

    #[test]
    fn macro_import_and_steps_enforce_trust_boundaries() {
        // Unknown upper key bit in keys_bits when key_names is None must be rejected.
        let bad_step = MacroStepInputDto {
            ms_times: 20,
            keys_bits: Some(KeyMap::TURBO.bits()),
            key_names: None,
            left_x: 127,
            left_y: 127,
            right_x: 127,
            right_y: 127,
            lt_value: 0,
            rt_value: 0,
        };
        assert!(parse_macro_steps_input(&[bad_step]).is_err());

        // Over 256 KiB payload must be rejected before parsing.
        let oversized = " ".repeat(MAX_MACRO_IMPORT_BYTES + 1);
        assert!(parse_macro_import(&oversized).is_err());

        // UiMacroJson path must enforce validate_utf16_name (NUL and >16 UTF-16 units).
        let nul_name = r#"{"name":"ab\u0000cd","steps":[{"ms":20,"keys":["A"]}]}"#;
        assert!(parse_macro_import(nul_name).is_err());

        let long_name = r#"{"name":"12345678901234567","steps":[{"ms":20,"keys":["A"]}]}"#;
        assert!(parse_macro_import(long_name).is_err());

        // 9 surrogate-pair code points = 18 UTF-16 code units (>16) must be rejected.
        let surrogate_long = format!(
            r#"{{"name":"{}","steps":[{{"ms":20,"keys":["A"]}}]}}"#,
            "😀".repeat(9)
        );
        assert!(parse_macro_import(&surrogate_long).is_err());

        // Base64 padding in a non-final chunk must be rejected.
        assert!(decode_base64("QQ==QQ==").is_err());
        assert!(parse_macro_import("PADBENCH-M1:QQ==QQ==").is_err());
    }
}
