//! 20 ms realtime macro input recorder with center dead-zone snapping,
//! consecutive-frame coalescing, idle trimming, and 200-step quantization.

use eightbitdo_protocol::input_report::InputReport;
use eightbitdo_protocol::macro_data::{MacroStep, AXIS_NEUTRAL, MAX_MACRO_STEPS};

/// Duration represented by one 20 ms polling tick.
pub const RECORD_STEP_MS: u16 = 20;

/// Stick center dead-zone radius around `127` (`121..=133 -> 127`).
pub const STICK_DEADZONE_RADIUS: i16 = 6;

/// Trailing neutral release step duration appended when finishing a recording.
pub const TRAILING_NEUTRAL_MS: u16 = 50;

/// Safety cap on buffered raw merged steps during a single recording session.
const MAX_BUFFERED_RAW_STEPS: usize = 4096;

/// Result produced when stopping a macro recording.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinishedRecording {
    pub steps: Vec<MacroStep>,
    pub total_ms: u32,
    pub quantized: bool,
}

/// Stateful 20 ms macro recorder driven by the single BLE polling loop.
#[derive(Debug, Clone, Default)]
pub struct MacroRecorder {
    steps: Vec<MacroStep>,
}

impl MacroRecorder {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn clear(&mut self) {
        self.steps.clear();
    }

    #[must_use]
    pub fn step_count(&self) -> usize {
        self.steps.len()
    }

    #[must_use]
    pub fn total_ms(&self) -> u32 {
        self.steps
            .iter()
            .map(|step| u32::from(step.ms_times))
            .sum()
    }

    /// Push one [`InputReport`] sampled at the 20 ms cadence.
    ///
    /// Returns `true` if a new step was added or an existing step was extended.
    pub fn push_report(&mut self, report: &InputReport) -> bool {
        let step = step_from_report(report);
        if let Some(last) = self.steps.last_mut() {
            if same_input(last, &step) {
                if let Some(extended) = last.ms_times.checked_add(RECORD_STEP_MS) {
                    last.ms_times = extended;
                    return true;
                }
            }
        }
        if self.steps.len() >= MAX_BUFFERED_RAW_STEPS {
            return false;
        }
        self.steps.push(step);
        true
    }

    /// Trim leading/trailing neutral frames, append a 50 ms neutral release
    /// step, and quantize axes only when the step count exceeds
    /// [`MAX_MACRO_STEPS`] (200).
    pub fn finish(&mut self) -> FinishedRecording {
        let raw = std::mem::take(&mut self.steps);
        finalize_recorded_steps(raw)
    }
}

/// Snap stick axis values within [`STICK_DEADZONE_RADIUS`] of `127` to `127`.
#[must_use]
pub fn snap_stick_center(raw: u8) -> u8 {
    if (i16::from(raw) - i16::from(AXIS_NEUTRAL)).abs() <= STICK_DEADZONE_RADIUS {
        AXIS_NEUTRAL
    } else {
        raw
    }
}

/// Convert one [`InputReport`] into a 20 ms [`MacroStep`] with dead-zone snap.
#[must_use]
pub fn step_from_report(report: &InputReport) -> MacroStep {
    MacroStep {
        ms_times: RECORD_STEP_MS,
        keys: (report.keys & 0xFFFF) as u16,
        rt_value: report.trigger_r,
        lt_value: report.trigger_l,
        left_x: snap_stick_center(report.left_stick_x),
        left_y: snap_stick_center(report.left_stick_y),
        right_x: snap_stick_center(report.right_stick_x),
        right_y: snap_stick_center(report.right_stick_y),
    }
}

#[must_use]
fn is_neutral_step(step: &MacroStep) -> bool {
    step.keys == 0
        && step.rt_value == 0
        && step.lt_value == 0
        && step.left_x == AXIS_NEUTRAL
        && step.left_y == AXIS_NEUTRAL
        && step.right_x == AXIS_NEUTRAL
        && step.right_y == AXIS_NEUTRAL
}

#[must_use]
fn same_input(a: &MacroStep, b: &MacroStep) -> bool {
    a.keys == b.keys
        && a.rt_value == b.rt_value
        && a.lt_value == b.lt_value
        && a.left_x == b.left_x
        && a.left_y == b.left_y
        && a.right_x == b.right_x
        && a.right_y == b.right_y
}

fn coalesce_steps(steps: Vec<MacroStep>) -> Vec<MacroStep> {
    let mut out: Vec<MacroStep> = Vec::with_capacity(steps.len());
    for step in steps {
        if step.ms_times == 0 {
            continue;
        }
        if let Some(last) = out.last_mut() {
            if same_input(last, &step) {
                if let Some(sum) = last.ms_times.checked_add(step.ms_times) {
                    last.ms_times = sum;
                    continue;
                }
            }
        }
        out.push(step);
    }
    out
}

fn quantize_stick(val: u8, grid: u8) -> u8 {
    if val == AXIS_NEUTRAL {
        return AXIS_NEUTRAL;
    }
    let delta = i16::from(val) - i16::from(AXIS_NEUTRAL);
    let g = i16::from(grid.max(1));
    let quantized = ((delta + if delta >= 0 { g / 2 } else { -g / 2 }) / g) * g;
    let shifted = (i16::from(AXIS_NEUTRAL) + quantized).clamp(0, 255) as u8;
    if (i16::from(shifted) - i16::from(AXIS_NEUTRAL)).abs() < g / 2 {
        AXIS_NEUTRAL
    } else {
        shifted
    }
}

fn quantize_trigger(val: u8, grid: u8) -> u8 {
    if val == 0 || val == u8::MAX {
        return val;
    }
    let g = i16::from(grid.max(1));
    let rounded = ((i16::from(val) + g / 2) / g) * g;
    rounded.clamp(0, 255) as u8
}

/// Finalize recorded steps: trim leading/trailing idle frames, append a 50 ms
/// neutral release step, and quantize axes only if > [`MAX_MACRO_STEPS`].
#[must_use]
pub fn finalize_recorded_steps(raw: Vec<MacroStep>) -> FinishedRecording {
    let coalesced = coalesce_steps(raw);
    let first_active = coalesced.iter().position(|s| !is_neutral_step(s));
    let last_active = coalesced.iter().rposition(|s| !is_neutral_step(s));

    let (Some(start), Some(end)) = (first_active, last_active) else {
        return FinishedRecording {
            steps: Vec::new(),
            total_ms: 0,
            quantized: false,
        };
    };

    let mut steps = coalesced[start..=end].to_vec();
    steps.push(MacroStep::neutral(TRAILING_NEUTRAL_MS));

    let mut quantized = false;
    if steps.len() > MAX_MACRO_STEPS {
        quantized = true;
        // Preserve the trailing 50 ms neutral release step at the end while
        // compressing active steps via progressively coarser axis grids.
        let trailing = steps.pop().expect("non-empty steps");
        for grid in [8u8, 16, 32, 64, 128] {
            let mapped = steps
                .iter()
                .map(|s| MacroStep {
                    ms_times: s.ms_times,
                    keys: s.keys,
                    rt_value: quantize_trigger(s.rt_value, grid),
                    lt_value: quantize_trigger(s.lt_value, grid),
                    left_x: quantize_stick(s.left_x, grid),
                    left_y: quantize_stick(s.left_y, grid),
                    right_x: quantize_stick(s.right_x, grid),
                    right_y: quantize_stick(s.right_y, grid),
                })
                .collect();
            steps = coalesce_steps(mapped);
            if steps.len() < MAX_MACRO_STEPS {
                break;
            }
        }
        // Fallback if button/direction transitions still exceed 199 steps:
        // merge shortest-duration steps into neighbors so we always fit <= 200.
        while steps.len() >= MAX_MACRO_STEPS {
            let min_idx = steps
                .iter()
                .enumerate()
                .min_by_key(|(_, s)| s.ms_times)
                .map_or(0, |(idx, _)| idx);
            let removed = steps.remove(min_idx);
            let target_idx = min_idx.min(steps.len().saturating_sub(1));
            if let Some(target) = steps.get_mut(target_idx) {
                target.ms_times = target.ms_times.saturating_add(removed.ms_times);
            }
            steps = coalesce_steps(steps);
        }
        steps.push(trailing);
    }

    let total_ms = steps.iter().map(|s| u32::from(s.ms_times)).sum();
    FinishedRecording {
        steps,
        total_ms,
        quantized,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use eightbitdo_protocol::keymap::KeyMap;

    fn report(keys: KeyMap, lx: u8, ly: u8, lt: u8, rt: u8) -> InputReport {
        InputReport {
            keys: keys.bits(),
            left_stick_x: lx,
            left_stick_y: ly,
            right_stick_x: 127,
            right_stick_y: 127,
            trigger_l: lt,
            trigger_r: rt,
            battery: 90,
            reserved: 0,
        }
    }

    #[test]
    fn coalesces_identical_frames_and_snaps_deadzone() {
        let mut rec = MacroRecorder::new();
        // Leading idle inside +/-6 deadzone -> snapped to 127 and trimmed.
        rec.push_report(&report(KeyMap::NONE, 121, 133, 0, 0));
        rec.push_report(&report(KeyMap::NONE, 125, 128, 0, 0));
        // Active input held for 3 ticks (60 ms) with tiny stick jitter inside +-6.
        rec.push_report(&report(KeyMap::A, 122, 131, 0, 0));
        rec.push_report(&report(KeyMap::A, 129, 124, 0, 0));
        rec.push_report(&report(KeyMap::A, 127, 127, 0, 0));
        // Trailing idle -> trimmed, replaced by 50 ms neutral release.
        rec.push_report(&report(KeyMap::NONE, 127, 127, 0, 0));

        let finished = rec.finish();
        assert!(!finished.quantized);
        assert_eq!(finished.steps.len(), 2);
        assert_eq!(finished.steps[0].ms_times, 60);
        assert_eq!(finished.steps[0].keys, KeyMap::A.bits() as u16);
        assert_eq!(finished.steps[0].left_x, 127);
        assert_eq!(finished.steps[0].left_y, 127);
        assert_eq!(finished.steps[1], MacroStep::neutral(TRAILING_NEUTRAL_MS));
        assert_eq!(finished.total_ms, 110);
    }

    #[test]
    fn empty_when_only_idle_frames_recorded() {
        let mut rec = MacroRecorder::new();
        rec.push_report(&report(KeyMap::NONE, 127, 127, 0, 0));
        rec.push_report(&report(KeyMap::NONE, 130, 125, 0, 0));

        let finished = rec.finish();
        assert!(finished.steps.is_empty());
        assert_eq!(finished.total_ms, 0);
        assert!(!finished.quantized);
    }

    #[test]
    fn quantizes_over_200_steps_preserving_trailing_neutral() {
        let mut rec = MacroRecorder::new();
        // 240 steps varying left_x by 1 (0..240)
        for i in 0..240u16 {
            let lx = (i % 120) as u8; // 0..119 (outside deadzone for most)
            rec.push_report(&report(KeyMap::B, lx, 127, 0, 0));
        }
        assert!(rec.step_count() > MAX_MACRO_STEPS);

        let finished = rec.finish();
        assert!(finished.quantized);
        assert!(finished.steps.len() <= MAX_MACRO_STEPS);
        assert_eq!(
            finished.steps.last().copied(),
            Some(MacroStep::neutral(TRAILING_NEUTRAL_MS))
        );
    }
}
