/** 接続方式の識別子。 */
export type TransportKind = "ble" | "usb" | "dongle";

/** BLE スキャンで見つかった App Mode ("80ND") デバイス。 */
export interface BleScanDevice {
  name: string;
  address: string;
  rssi: number | null;
  isApp: boolean;
}

/**
 * 接続中のデバイス情報。Rust 側（`ble_connect`）が返す値だけを表示に使い、
 * UI にデバイス名をハードコードしない。
 */
export interface ConnectionInfo {
  name: string;
  address: string;
  mtu: number;
}

export interface VersionDto {
  rawBytes: number[];
  rawHex: string;
  text: string;
  valueU32: number | null;
  formatted: string;
}

export interface ConfigSummaryDto {
  rawBytes: number[];
  storedCrc: number;
  computedCrc: number;
  crcValid: boolean;
  gamepadModeRaw: number;
  gamepadModeLabel: string;
  curSlotRaw: number;
  curSlot: number | null;
  slotFlags: number[];
  slotFlagsHex: string[];
}

export interface ButtonMappingDto {
  index: number;
  button: string;
  targetBits: number;
  targetName: string;
  isDefault: boolean;
}

export interface StickSummaryDto {
  flag: number;
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
  invertLx: boolean;
  invertLy: boolean;
  invertRx: boolean;
  invertRy: boolean;
  swapSticks: boolean;
  swapDpadStick: boolean;
  zeroDeadzone: boolean;
}

export interface TriggerSummaryDto {
  flag: number;
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
  swapLr: boolean;
}

export interface RumbleSummaryDto {
  flag: number;
  enabled: boolean;
  left: number;
  right: number;
  level: number | null;
  leftLevel: number;
  rightLevel: number;
}

export interface DynamicThemeDto {
  flag: number;
  colorHex: string;
  bgColorHex: string;
}

export interface HotWheelThemeDto {
  flag: number;
  colorHex: string;
  bgColorHex: string;
  speed: number;
}

export interface SingleThemeDto {
  flag: number;
  colorsHex: string[];
}

export interface LedSummaryDto {
  category: string;
  dynamic: DynamicThemeDto;
  hotwheel: HotWheelThemeDto;
  single: SingleThemeDto;
}

export interface MacroStepDto {
  msTimes: number;
  keysBits: number;
  keyNames: string[];
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  ltValue: number;
  rtValue: number;
}

export interface MacroSummaryDto {
  index: number;
  number: number;
  name: string;
  gamepadMode: number;
  specialFlag: number;
  maxSteps: number;
  offset: number;
  triggerBits: number;
  triggerName: string;
  cyclesNum: number;
  intervalMs: number;
  steps: MacroStepDto[];
}

export interface SlotSummaryDto {
  slotIndex: number;
  slotNumber: number;
  slotFlag: number;
  slotFlagHex: string;
  name: string;
  mapKeyFlag: number;
  buttonMappings: ButtonMappingDto[];
  sticks: StickSummaryDto;
  triggers: TriggerSummaryDto;
  specialFlag: number;
  specialBits: number;
  rumble: RumbleSummaryDto;
  led: LedSummaryDto;
  macroSlotFlag: number;
  macroTotalCnt: number;
  macros: MacroSummaryDto[];
}

export interface LogEntryDto {
  time: string;
  level: string;
  message: string;
}

export interface DeviceStateDto {
  version: VersionDto;
  config: ConfigSummaryDto;
  slots: SlotSummaryDto[];
  logs: LogEntryDto[];
}

export interface InputReportEvent {
  keys: number;
  pressedButtons: string[];
  rawLeftX: number;
  rawLeftY: number;
  rawRightX: number;
  rawRightY: number;
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  triggerL: number;
  triggerR: number;
  triggerLNorm: number;
  triggerRNorm: number;
  battery: number;
  droppedReports: number;
}

export interface RecordingStatusEvent {
  recording: boolean;
  steps: number;
  totalMs: number;
}

export interface BleDisconnectedEvent {
  reason: string;
}

export interface RecordedMacroDto {
  steps: MacroStepDto[];
  totalMs: number;
  quantized: boolean;
}

export interface BackupEntryDto {
  backupId: string;
  createdAt: string;
  sizeBytes: number;
  macroCount: number;
  summary: string;
}

export interface ButtonMappingEditDto {
  index: number;
  targetBits: number;
}

export interface StickEditDto {
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
}

export interface TriggerEditDto {
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
}

export interface RumbleEditDto {
  enabled: boolean;
  leftLevel: number;
  rightLevel: number;
}

export interface LedEditDto {
  category: string;
  defaultPreset: string;
  colorHex: string;
  bgColorHex: string;
  speed: number;
  colorsHex: string[];
}

export interface ConfigWriteRequestDto {
  slot: number;
  profileName?: string;
  gamepadMode?: number;
  buttonMappings?: ButtonMappingEditDto[];
  sticks?: StickEditDto;
  triggers?: TriggerEditDto;
  specialBits?: number;
  rumble?: RumbleEditDto;
  led?: LedEditDto;
}

export interface MacroStepInputDto {
  msTimes: number;
  keysBits?: number;
  keyNames?: string[];
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  ltValue: number;
  rtValue: number;
}

export interface MacroWriteRequestDto {
  slot: number;
  index: number;
  name: string;
  triggerBits: number;
  cyclesNum: number;
  intervalMs: number;
  steps: MacroStepInputDto[];
}

export interface MacroImportDto {
  name: string;
  triggerBits: number;
  triggerName: string;
  cyclesNum: number;
  intervalMs: number;
  steps: MacroStepDto[];
}

export interface MacroExportRequestDto {
  format: "json" | "toml";
  name: string;
  triggerBits: number;
  cyclesNum: number;
  intervalMs: number;
  steps: MacroStepInputDto[];
}
