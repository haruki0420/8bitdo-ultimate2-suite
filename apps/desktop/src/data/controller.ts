import { COLORS, RGB_PREVIEW_COLORS } from "../design/tokens";
import type {
  ConfigWriteRequestDto,
  MacroExportRequestDto,
  MacroStepDto,
  MacroWriteRequestDto,
  SlotSummaryDto,
  TransportKind,
} from "../lib/connection";

export interface ButtonDef {
  id: string;
  label: string;
  group: "shoulder" | "extra" | "center" | "stick" | "dpad" | "face";
  defaultRole: string;
  side: "left" | "right";
  wireName: string;
  note?: string;
}

/** 22 リマップ対象ボタン定義（前面 18 + 上部/背面 4: L4/R4/PL/PR）。 */
export const BUTTON_DEFS: readonly ButtonDef[] = [
  { id: "L2", label: "L2", group: "shoulder", defaultRole: "L2", side: "left", wireName: "L2" },
  { id: "L1", label: "L1", group: "shoulder", defaultRole: "L1", side: "left", wireName: "L1" },
  { id: "L4", label: "L4", group: "extra", defaultRole: "L4", side: "left", wireName: "P3", note: "左上部" },
  { id: "minus", label: "−", group: "center", defaultRole: "Select", side: "left", wireName: "Select" },
  { id: "L3", label: "L3", group: "stick", defaultRole: "L3", side: "left", wireName: "L3" },
  { id: "Star", label: "スクショ", group: "center", defaultRole: "ScreenShot", side: "left", wireName: "Share", note: "左上中段" },
  { id: "up", label: "↑", group: "dpad", defaultRole: "Up", side: "left", wireName: "Up" },
  { id: "left", label: "←", group: "dpad", defaultRole: "Left", side: "left", wireName: "Left" },
  { id: "right", label: "→", group: "dpad", defaultRole: "Right", side: "left", wireName: "Right" },
  { id: "down", label: "↓", group: "dpad", defaultRole: "Down", side: "left", wireName: "Down" },
  { id: "PL", label: "PL", group: "extra", defaultRole: "PL", side: "left", wireName: "P1", note: "左背面" },

  { id: "R2", label: "R2", group: "shoulder", defaultRole: "R2", side: "right", wireName: "R2" },
  { id: "R1", label: "R1", group: "shoulder", defaultRole: "R1", side: "right", wireName: "R1" },
  { id: "R4", label: "R4", group: "extra", defaultRole: "R4", side: "right", wireName: "P4", note: "右上部" },
  { id: "Home", label: "ホーム", group: "center", defaultRole: "Home", side: "right", wireName: "Logo" },
  { id: "plus", label: "+", group: "center", defaultRole: "Start", side: "right", wireName: "Start" },
  { id: "X", label: "X", group: "face", defaultRole: "X", side: "right", wireName: "X" },
  { id: "A", label: "A", group: "face", defaultRole: "A", side: "right", wireName: "A" },
  { id: "Y", label: "Y", group: "face", defaultRole: "Y", side: "right", wireName: "Y" },
  { id: "B", label: "B", group: "face", defaultRole: "B", side: "right", wireName: "B" },
  { id: "R3", label: "R3", group: "stick", defaultRole: "R3", side: "right", wireName: "R3" },
  { id: "PR", label: "PR", group: "extra", defaultRole: "PR", side: "right", wireName: "P2", note: "右背面" },
];

export const LIST_ORDER = [
  "PL", "PR", "L4", "R4",
  "A", "B", "X", "Y",
  "up", "down", "left", "right",
  "L1", "L2", "R1", "R2",
  "L3", "R3",
  "minus", "plus", "Star", "Home",
] as const;

export const LEFT_CALLOUT_IDS = ["L2", "L1", "minus", "Star", "L3", "up", "left", "right", "down", "L4", "PL"] as const;
export const RIGHT_CALLOUT_IDS = ["R2", "R1", "Home", "plus", "X", "A", "Y", "B", "R3", "R4", "PR"] as const;

export const SCHEMATIC_ANCHORS: Record<string, { x: number; y: number; side: "left" | "right" }> = {
  L2: { x: 96, y: 24, side: "left" },
  L1: { x: 88, y: 50, side: "left" },
  minus: { x: 170, y: 90, side: "left" },
  Star: { x: 193, y: 116, side: "left" },
  L3: { x: 104, y: 124, side: "left" },
  up: { x: 148, y: 172, side: "left" },
  left: { x: 128, y: 190, side: "left" },
  right: { x: 168, y: 190, side: "left" },
  down: { x: 148, y: 208, side: "left" },
  L4: { x: 118, y: 312, side: "left" },
  PL: { x: 136, y: 396, side: "left" },

  R2: { x: 344, y: 24, side: "right" },
  R1: { x: 352, y: 50, side: "right" },
  Home: { x: 220, y: 82, side: "right" },
  plus: { x: 270, y: 90, side: "right" },
  X: { x: 332, y: 99, side: "right" },
  A: { x: 355, y: 122, side: "right" },
  Y: { x: 309, y: 122, side: "right" },
  B: { x: 332, y: 145, side: "right" },
  R3: { x: 284, y: 184, side: "right" },
  R4: { x: 322, y: 312, side: "right" },
  PR: { x: 304, y: 396, side: "right" },
};

export const ROLE_META: Record<string, { label: string; short: string }> = {
  A: { label: "A", short: "A" },
  B: { label: "B", short: "B" },
  X: { label: "X", short: "X" },
  Y: { label: "Y", short: "Y" },
  L1: { label: "L1", short: "L1" },
  R1: { label: "R1", short: "R1" },
  L2: { label: "L2", short: "L2" },
  R2: { label: "R2", short: "R2" },
  L3: { label: "L3", short: "L3" },
  R3: { label: "R3", short: "R3" },
  Start: { label: "+", short: "+" },
  Select: { label: "−", short: "−" },
  Home: { label: "ホーム", short: "ホーム" },
  Logo: { label: "ホーム", short: "ホーム" },
  ScreenShot: { label: "スクリーンショット", short: "スクショ" },
  Share: { label: "スクリーンショット", short: "スクショ" },
  PL: { label: "PL", short: "PL" },
  P1: { label: "PL", short: "PL" },
  PR: { label: "PR", short: "PR" },
  P2: { label: "PR", short: "PR" },
  L4: { label: "L4", short: "L4" },
  P3: { label: "L4", short: "L4" },
  R4: { label: "R4", short: "R4" },
  P4: { label: "R4", short: "R4" },
  Up: { label: "↑（上）", short: "↑" },
  Down: { label: "↓（下）", short: "↓" },
  Left: { label: "←（左）", short: "←" },
  Right: { label: "→（右）", short: "→" },
  Turbo: { label: "連射 (Turbo)", short: "連射" },
  Turbo_Auto: { label: "自動連射 (Auto)", short: "自動連射" },
  Turbo_3: { label: "3段階連射", short: "連射3" },
  M1: { label: "マクロ M1", short: "M1" },
  M2: { label: "マクロ M2", short: "M2" },
  M3: { label: "マクロ M3", short: "M3" },
  M4: { label: "マクロ M4", short: "M4" },
  None: { label: "無効", short: "なし" },
  none: { label: "無効", short: "なし" },
};

export const PICKER_GROUPS = [
  {
    title: "標準ボタン",
    items: ["A", "B", "X", "Y", "L1", "R1", "L2", "R2", "L3", "R3", "Start", "Select", "Home", "ScreenShot"],
  },
  { title: "十字キー", items: ["Up", "Down", "Left", "Right"] },
  { title: "連射", items: ["Turbo", "Turbo_Auto", "Turbo_3"] },
  { title: "マクロ起動", items: ["M1", "M2", "M3", "M4"] },
  { title: "無効化", items: ["None"] },
] as const;

export const MACRO_BUTTONS = [
  "A", "B", "X", "Y", "L1", "R1", "L2", "R2", "Up", "Down", "Left", "Right", "Start", "Select", "L3", "R3",
] as const;

export interface TransportMeta {
  id: TransportKind;
  shortLabel: string;
  badgeLabel: string;
  connText: string;
  pidText: string;
  endpointText: string;
  saveSubcmd: string;
  configReadChunk: string;
  configWriteChunk: string;
  macroWriteChunk: string;
  bootFraming: string;
  showBattery: boolean;
  otaAllowed: boolean;
  disconnectGuide: string;
}

export const TRANSPORT_META: Record<TransportKind, TransportMeta> = {
  ble: {
    id: "ble",
    shortLabel: 'BLE "80ND"',
    badgeLabel: 'BLE "80ND"',
    connText: 'Bluetooth LE ("80ND" / FF11・FF13)',
    pidText: "0x600F (App Mode)",
    endpointText: "GATT FF10 / FF11・FF13 (MTU 200)",
    saveSubcmd: "0x0067",
    configReadChunk: "142 B × 20 要求 (cmd=0x0002)",
    configWriteChunk: "74 B × 38 + Save 0x0067",
    macroWriteChunk: "64 B チャンク (cmd=0x0103)",
    bootFraming: 'BLE "8bt" (0x05) ※公式 UI は USB 有線限定',
    showBattery: true,
    otaAllowed: false,
    disconnectGuide: "コントローラ中央の Profile ボタンを約 3 秒長押しして BLE 設定モード（80ND）にしてください。",
  },
  usb: {
    id: "usb",
    shortLabel: "USB 有線 (0x600F)",
    badgeLabel: "USB 有線 (0x600F)",
    connText: "USB HID 有線直結 (2DC8:600F)",
    pidText: "0x600F (057E:2009 → 2DC8:600F 再列挙)",
    endpointText: "EP 0x02 OUT / EP 0x81 IN (64 B HID)",
    saveSubcmd: "0x0123",
    configReadChunk: "0x2D (45 B) チャンク (cmd=0x0002)",
    configWriteChunk: "0x2D (45 B) × 62 + Save 0x0123",
    macroWriteChunk: "0x20 (32 B) チャンク (cmd=0x0103)",
    bootFraming: "TX [0x81,0x05] / RX [0x02,0x05] (最大 46 B チャンク)",
    showBattery: false,
    otaAllowed: true,
    disconnectGuide: "コントローラを Switch モードで USB ケーブル直結してください（057E:2009 → 2DC8:600F）。",
  },
  dongle: {
    id: "dongle",
    shortLabel: "2.4G ドングル (0x310B)",
    badgeLabel: "2.4G (0x310B)",
    connText: "2.4GHz レシーバー (2DC8:310B MI_02)",
    pidText: "0x310B / 内部 PID 0x6011 (ver 0x0067)",
    endpointText: "EP 0x03 OUT / EP 0x83 IN (64 B HID)",
    saveSubcmd: "0x0123",
    configReadChunk: "0x2D (45 B) チャンク (cmd=0x0002)",
    configWriteChunk: "0x2D (45 B) × 62 + Save 0x0123",
    macroWriteChunk: "0x20 (32 B) チャンク (cmd=0x0103)",
    bootFraming: "更新不可（公式 UI は USB 有線直結を強制要求）",
    showBattery: true,
    otaAllowed: false,
    disconnectGuide: "2.4GHz ドングル（2DC8:310B）を接続し、コントローラを 2.4G モードで電源オンにしてください。",
  },
};

export const RGB_DEFAULT_PRESETS = [
  {
    id: "close",
    subcmd: "0x05",
    label: "消灯 (Close)",
    desc: "リング LED を消灯します",
    preview: {
      mode: "off" as const,
      color: RGB_PREVIEW_COLORS.mutedRing,
      bgColor: RGB_PREVIEW_COLORS.mutedRing,
      speed: 0,
    },
  },
  {
    id: "light_tracing",
    subcmd: "0x02",
    label: "ライトトレース (Light-tracing)",
    desc: "スティック操作に追従して光ります",
    preview: {
      mode: "dynamic" as const,
      color: RGB_PREVIEW_COLORS.cyan,
      bgColor: RGB_PREVIEW_COLORS.cobalt,
      speed: 7,
    },
  },
  {
    id: "fire_ring",
    subcmd: "0x04",
    label: "ファイアリング (Fire Ring)",
    desc: "リング周上を回転して発光します",
    preview: {
      mode: "hotwheel" as const,
      color: RGB_PREVIEW_COLORS.coral,
      bgColor: RGB_PREVIEW_COLORS.red,
      speed: 9,
    },
  },
] as const;

export const USB_OTA_STEPS = [
  {
    id: "app_init",
    cmd: "0x0100 / 0x0007",
    title: "App モード確認・入力停止",
    detail: "TX [0x81,0x04] cmd=0x0100 (ver=0xC8, pid=0x600F) → cmd=0x0007 subcmd=0x0000 入力停止",
    rx: "RX [0x02,0x04] cmd=0x0004, subcmd=0x0100, clen=0x16 (v2.00 / 0x600F)",
    progress: 10,
  },
  {
    id: "erase_sec1",
    cmd: "0x00C3 / 0x0004",
    title: "Section 1 消去 (0x00C3 → 0x0004)",
    detail: "0x00C3 既書き込みセクタ CRC 照合後、TX [0x81,0x05] cmd=0x0004 (tlen=0x1000, off=0x0000..0x20000) × 33 セクタ",
    rx: "RX [0x02,0x05] cmd=0x0000, subcmd=0x0004, tlen=0x1000, off=0x20000 ACK",
    progress: 35,
  },
  {
    id: "write_sec1",
    cmd: "0x0003",
    title: "Section 1 書き込み (0x0003 WriteFirmware)",
    detail: "TX [0x81,0x05] cmd=0x0003 (0x600F, tlen=0x20C00 [134,144 B], 46 B チャンク + CRC-16/MODBUS)",
    rx: "RX [0x02,0x05] cmd=0x0000, subcmd=0x0003, clen=36, tlen=0x20C00, off=0x20BDC ACK",
    progress: 65,
  },
  {
    id: "aux_sec0",
    cmd: "0x00C1 → 0x0004 / 0x0003",
    title: "Section 0 補助書き込み (0x6010 @ 0x40004000)",
    detail: "TX [0x81,0x05] 0x00C1(0x8000) → 0x0004 消去(0x2200 @ 0x40000000) → 0x0003 書き込み(192 pkts, 8,704 B)",
    rx: "RX [0x02,0x05] cmd=0x0000, subcmd=0x0003, clen=512, off=0x40002000 ACK",
    progress: 82,
  },
  {
    id: "write_ver",
    cmd: "0x00C4 (8 B)",
    title: "バージョン書き込み (0x00C4 WriteVersion 8 B)",
    detail: "TX [0x81,0x05] cmd=0x00C4 (clen=8, pay=<0x00020C00, 0x000000C9 [v2.01]> / ※0x0002 は非送信)",
    rx: "RX [0x02,0x05] cmd=0x0000, subcmd=0x00C4 ACK (~124 ms)",
    progress: 94,
  },
  {
    id: "reset",
    cmd: "0x0007",
    title: "リセット・再起動 (0x0007 Reset)",
    detail: "TX [0x81,0x05] cmd=0x0007 (clen=8, 8 B ゼロ) → App Mode 再接続後 0x0100 で v2.01 (0xC9) 確認",
    rx: "RX [0x02,0x05] cmd=0x0000, subcmd=0x0007 ACK (~104 ms)",
    progress: 100,
  },
] as const;

export interface SlotFlagMeta {
  label: string;
  tone: "primary" | "error" | "neutral";
}

export function getSlotFlagMeta(flagHex: string): SlotFlagMeta {
  const upper = flagHex.toUpperCase();
  if (upper === "0X20200911" || upper === "0X00000001") {
    return { label: "有効", tone: "primary" };
  }
  if (upper === "0X00000000") {
    return { label: "無効・削除", tone: "error" };
  }
  return { label: "未初期化", tone: "neutral" };
}

export interface UiMacroStep {
  ms: number;
  keys: string[];
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  lt: number;
  rt: number;
}

export interface UiMacro {
  id: number;
  name: string;
  trigger: string;
  cycles: number;
  intervalMs: number;
  useUniformInterval: boolean;
  uniformIntervalMs: number;
  maxStepsFromDevice?: number;
  steps: UiMacroStep[];
}

export interface UiLedConfig {
  category: "default" | "custom";
  defaultPreset: "close" | "light_tracing" | "fire_ring";
  syncLR: boolean;
  selectedLedIndices: number[];
  colors24: string[];
  color: string;
  bgColor: string;
  speed: number;
}

export interface UiProfile {
  id: number;
  slotFlag: string;
  specialBits: number;
  name: string;
  buttons: Record<string, string>;
  sticks: {
    leftStart: number;
    leftEnd: number;
    rightStart: number;
    rightEnd: number;
    invertLX: boolean;
    invertLY: boolean;
    invertRX: boolean;
    invertRY: boolean;
    swapSticks: boolean;
    swapDpadStick: boolean;
    zeroDeadzone: boolean;
  };
  triggers: {
    leftStart: number;
    leftEnd: number;
    rightStart: number;
    rightEnd: number;
    swapLR: boolean;
  };
  rumble: {
    enabled: boolean;
    left: number;
    right: number;
  };
  led: UiLedConfig;
  macros: UiMacro[];
}

export function buttonDef(id: string): ButtonDef | undefined {
  return BUTTON_DEFS.find((b) => b.id === id);
}

export function roleLabel(role: string, compact = false): string {
  const meta = ROLE_META[role];
  if (!meta) return role;
  return compact ? meta.short : meta.label;
}

export function makeDefaultButtons(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const b of BUTTON_DEFS) {
    map[b.id] = b.defaultRole;
  }
  return map;
}

export function makeColors24(leftHex: string, rightHex?: string): string[] {
  const arr: string[] = [];
  for (let i = 0; i < 12; i += 1) arr.push(leftHex);
  for (let i = 0; i < 12; i += 1) arr.push(rightHex ?? leftHex);
  return arr;
}

export function effectiveProfileLed(profile: UiProfile) {
  const l = profile.led;
  if (l.category === "default") {
    const preset =
      RGB_DEFAULT_PRESETS.find((p) => p.id === l.defaultPreset) ?? RGB_DEFAULT_PRESETS[0];
    return {
      mode: preset.preview.mode,
      color: preset.preview.color,
      bgColor: preset.preview.bgColor,
      speed: preset.preview.speed,
      category: "default" as const,
      colors24: l.colors24,
    };
  }
  return {
    category: "custom" as const,
    mode: "custom24" as const,
    color: l.colors24[0] ?? l.color ?? COLORS["--md-primary"],
    bgColor: l.colors24[12] ?? l.colors24[0] ?? RGB_PREVIEW_COLORS.cyan,
    speed: 7,
    colors24: l.colors24,
  };
}

function isLedConfigEqual(a: UiLedConfig, b: UiLedConfig): boolean {
  return (
    a.category === b.category &&
    a.defaultPreset === b.defaultPreset &&
    a.color === b.color &&
    a.bgColor === b.bgColor &&
    a.speed === b.speed &&
    a.colors24.length === b.colors24.length &&
    a.colors24.every((c, idx) => c === b.colors24[idx])
  );
}

/**
 * `ble_write_config` でコントローラへ書き込まれる設定項目の差分件数を数える。
 * ローカル専用の `slotFlag` や、マクロ画面で個別書き込みする `macros` は除外する。
 */
export function countProfileChanges(cur: UiProfile, sav: UiProfile): number {
  let count = 0;
  if (cur.name !== sav.name) count += 1;
  for (const key of Object.keys(cur.buttons)) {
    if (cur.buttons[key] !== sav.buttons[key]) count += 1;
  }
  for (const key of Object.keys(cur.sticks) as Array<keyof UiProfile["sticks"]>) {
    if (cur.sticks[key] !== sav.sticks[key]) count += 1;
  }
  for (const key of Object.keys(cur.triggers) as Array<keyof UiProfile["triggers"]>) {
    if (cur.triggers[key] !== sav.triggers[key]) count += 1;
  }
  for (const key of Object.keys(cur.rumble) as Array<keyof UiProfile["rumble"]>) {
    if (cur.rumble[key] !== sav.rumble[key]) count += 1;
  }
  if (!isLedConfigEqual(cur.led, sav.led)) count += 1;
  return count;
}

/** Rust `SlotSummaryDto` を M3 エディタ表示用 `UiProfile` へ変換する。 */
export function slotSummaryToUiProfile(slot: SlotSummaryDto): UiProfile {
  const buttons = makeDefaultButtons();
  const wireToUi: Record<string, string> = {};
  for (const def of BUTTON_DEFS) {
    wireToUi[def.wireName] = def.id;
  }
  for (const mapping of slot.buttonMappings) {
    const uiId = wireToUi[mapping.button];
    if (uiId !== undefined) {
      buttons[uiId] = normalizeWireRole(mapping.targetName, uiId);
    }
  }

  const defaultPreset: UiLedConfig["defaultPreset"] =
    slot.led.hotwheel.flag === 1
      ? "fire_ring"
      : slot.led.dynamic.flag === 1
        ? "light_tracing"
        : "close";

  const colors24 =
    slot.led.single.colorsHex.length === 24
      ? slot.led.single.colorsHex
      : makeColors24(RGB_PREVIEW_COLORS.cobalt, RGB_PREVIEW_COLORS.cyan);

  return {
    id: slot.slotNumber,
    slotFlag: slot.slotFlagHex,
    specialBits: slot.specialBits,
    name: slot.name,
    buttons,
    sticks: {
      leftStart: slot.sticks.leftStart,
      leftEnd: slot.sticks.leftEnd,
      rightStart: slot.sticks.rightStart,
      rightEnd: slot.sticks.rightEnd,
      invertLX: slot.sticks.invertLx,
      invertLY: slot.sticks.invertLy,
      invertRX: slot.sticks.invertRx,
      invertRY: slot.sticks.invertRy,
      swapSticks: slot.sticks.swapSticks,
      swapDpadStick: slot.sticks.swapDpadStick,
      zeroDeadzone: slot.sticks.zeroDeadzone,
    },
    triggers: {
      leftStart: slot.triggers.leftStart,
      leftEnd: slot.triggers.leftEnd,
      rightStart: slot.triggers.rightStart,
      rightEnd: slot.triggers.rightEnd,
      swapLR: slot.triggers.swapLr,
    },
    rumble: {
      enabled: slot.rumble.enabled,
      left: slot.rumble.leftLevel,
      right: slot.rumble.rightLevel,
    },
    led: {
      category: slot.led.category === "custom" ? "custom" : "default",
      defaultPreset,
      syncLR: true,
      selectedLedIndices: [0],
      colors24,
      color:
        defaultPreset === "fire_ring"
          ? slot.led.hotwheel.colorHex || RGB_PREVIEW_COLORS.coral
          : slot.led.dynamic.colorHex || RGB_PREVIEW_COLORS.cyan,
      bgColor:
        defaultPreset === "fire_ring"
          ? slot.led.hotwheel.bgColorHex || RGB_PREVIEW_COLORS.red
          : slot.led.dynamic.bgColorHex || RGB_PREVIEW_COLORS.cobalt,
      speed: slot.led.hotwheel.speed,
    },
    macros: slot.macros.map((m) => ({
      id: m.number,
      name: m.name,
      trigger:
        m.triggerName === "None" || m.triggerName === "0xFFFFFFFF"
          ? "none"
          : normalizeWireRole(m.triggerName, ""),
      cycles: m.cyclesNum,
      intervalMs: m.intervalMs,
      useUniformInterval: m.intervalMs === 30,
      uniformIntervalMs: m.intervalMs > 0 ? m.intervalMs : 30,
      maxStepsFromDevice: m.maxSteps,
      steps: m.steps.map((s) => ({
        ms: s.msTimes,
        keys: s.keyNames,
        lx: s.leftX,
        ly: s.leftY,
        rx: s.rightX,
        ry: s.rightY,
        lt: s.ltValue,
        rt: s.rtValue,
      })),
    })),
  };
}

export function normalizeWireRole(targetName: string, uiId = ""): string {
  if (targetName === "0xFFFFFFFF") {
    return buttonDef(uiId)?.defaultRole ?? uiId;
  }
  if (targetName === "P1") return "PL";
  if (targetName === "P2") return "PR";
  if (targetName === "P3") return "L4";
  if (targetName === "P4") return "R4";
  if (targetName === "Logo") return "Home";
  if (targetName === "Share") return "ScreenShot";
  return targetName;
}

export function encodeMacroShareCode(macro: {
  name: string;
  cycles: number;
  intervalMs: number;
  steps: UiMacroStep[];
}): string {
  const payload = {
    v: 1,
    name: String(macro.name || "マクロ"),
    cycles: Math.max(0, Number(macro.cycles) || 0),
    intervalMs: Math.max(0, Number(macro.intervalMs) || 0),
    steps: macro.steps.map((s) => ({
      ms: Math.max(1, Math.min(65535, Number(s.ms) || 100)),
      keys: s.keys.map(String),
      lx: s.lx,
      ly: s.ly,
      rx: s.rx,
      ry: s.ry,
      lt: s.lt,
      rt: s.rt,
    })),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = "";
  for (const byte of bytes) {
    bin += String.fromCharCode(byte);
  }
  return `PADBENCH-M1:${btoa(bin)}`;
}

export type DecodeMacroResult =
  | {
      ok: true;
      macro: { name: string; cycles: number; intervalMs: number; steps: UiMacroStep[] };
    }
  | { ok: false; error: string };

export function decodeMacroShareCode(raw: string): DecodeMacroResult {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { ok: false, error: "empty" };
  }
  let jsonStr = trimmed;
  if (trimmed.startsWith("PADBENCH-M1:")) {
    const b64 = trimmed.slice("PADBENCH-M1:".length).trim();
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      jsonStr = new TextDecoder().decode(bytes);
    } catch {
      return { ok: false, error: "共有コードのデコードに失敗しました。" };
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { ok: false, error: "PADBENCH-M1:... または JSON を入力してください。" };
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    !("steps" in parsed) ||
    !Array.isArray(parsed.steps) ||
    parsed.steps.length === 0
  ) {
    return { ok: false, error: "ステップ配列が空、または不正です。" };
  }
  if (parsed.steps.length > 200) {
    return { ok: false, error: "ステップ数が上限（200）を超えています。" };
  }
  const normalizedSteps: UiMacroStep[] = [];
  for (let i = 0; i < parsed.steps.length; i += 1) {
    const s = parsed.steps[i] as Record<string, unknown> | null;
    if (!s || typeof s !== "object") {
      return { ok: false, error: `ステップ ${i + 1} の形式が不正です。` };
    }
    const ms = Number(s.ms);
    if (!Number.isFinite(ms) || ms < 1 || ms > 65535) {
      return { ok: false, error: `ステップ ${i + 1} の時間 (ms) は 1〜65535 です。` };
    }
    if (!Array.isArray(s.keys)) {
      return { ok: false, error: `ステップ ${i + 1} の keys が配列ではありません。` };
    }
    const clampByte = (val: unknown, fallback: number) =>
      Number.isFinite(Number(val)) ? Math.max(0, Math.min(255, Math.round(Number(val)))) : fallback;
    normalizedSteps.push({
      ms: Math.round(ms),
      keys: s.keys.map(String),
      lx: clampByte(s.lx, 127),
      ly: clampByte(s.ly, 127),
      rx: clampByte(s.rx, 127),
      ry: clampByte(s.ry, 127),
      lt: clampByte(s.lt, 0),
      rt: clampByte(s.rt, 0),
    });
  }
  const obj = parsed as Record<string, unknown>;
  return {
    ok: true,
    macro: {
      name: String(obj.name || "取り込んだマクロ").slice(0, 16),
      cycles: Math.max(0, Number(obj.cycles) || 1),
      intervalMs: Math.max(0, Number(obj.intervalMs) || 0),
      steps: normalizedSteps,
    },
  };
}

export function serializeMacroToml(macro: {
  name: string;
  cycles: number;
  intervalMs: number;
  steps: UiMacroStep[];
}): string {
  const esc = (str: string) => str.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const lines = [
    `name = "${esc(macro.name)}"`,
    `cycles_num = ${Math.max(0, Number(macro.cycles) || 0)}`,
    `interval_ms = ${Math.max(0, Number(macro.intervalMs) || 0)}`,
    "",
  ];
  for (const s of macro.steps) {
    const keysStr = s.keys.map((k) => `"${esc(k)}"`).join(", ");
    lines.push("[[steps]]");
    lines.push(`ms_times = ${s.ms}`);
    lines.push(`keys = [${keysStr}]`);
    lines.push(`left_x = ${s.lx}`);
    lines.push(`left_y = ${s.ly}`);
    lines.push(`right_x = ${s.rx}`);
    lines.push(`right_y = ${s.ry}`);
    lines.push(`lt_value = ${s.lt}`);
    lines.push(`rt_value = ${s.rt}`);
    lines.push("");
  }
  return lines.join("\n");
}

const ROLE_TO_KEYMAP_BITS: Record<string, number> = {
  None: 0,
  none: 0,
  Start: 0x0000_0001,
  L3: 0x0000_0002,
  R3: 0x0000_0004,
  Select: 0x0000_0008,
  X: 0x0000_0010,
  Y: 0x0000_0020,
  Right: 0x0000_0040,
  Left: 0x0000_0080,
  Down: 0x0000_0100,
  Up: 0x0000_0200,
  L1: 0x0000_0400,
  R1: 0x0000_0800,
  B: 0x0000_1000,
  A: 0x0000_2000,
  L2: 0x0000_4000,
  R2: 0x0000_8000,
  Turbo: 0x0001_0000,
  Home: 0x0002_0000,
  Logo: 124,
  BT_CON: 0x0004_0000,
  P3: 0x0020_0000,
  L4: 0x0020_0000,
  ScreenShot: 0x0040_0000,
  Share: 123,
  Turbo_3: 0x0080_0000,
  Turbo_Auto: 0x0100_0000,
  P1: 0x0200_0000,
  PL: 0x0200_0000,
  P2: 0x0400_0000,
  PR: 0x0400_0000,
  Swap: 0x0800_0000,
  P4: 0x4000_0000,
  R4: 0x4000_0000,
  M1: 119,
  M2: 120,
  M3: 121,
  M4: 122,
};

/** 22 物理ボタンの wire 順インデックス対応表。 */
const WIRE_BUTTON_ORDER = [
  "A", "B", "X", "Y", "L1", "R1", "L2", "R2", "L3", "R3",
  "minus", "plus", "Star", "Home", "up", "down", "left", "right",
  "PL", "PR", "L4", "R4",
] as const;

/** UI ロール文字列を `KeyMap` 32-bit 定数へ変換する。 */
export function uiRoleToTargetBits(role: string): number {
  return ROLE_TO_KEYMAP_BITS[role] ?? 0;
}

/** UI の特殊機能トグルから `SpecialFeature` ビットマスクを再構成する。 */
export function computeSpecialBits(profile: UiProfile): number {
  const UI_CONTROLLED_MASK =
    0x0000_0001 | // LX_FLIP
    0x0000_0002 | // LY_FLIP
    0x0000_0004 | // RX_FLIP
    0x0000_0008 | // RY_FLIP
    0x0000_0010 | // STICK_SWAP
    0x0000_0080 | // TRIGGER_SWAP
    0x0000_0100 | // DPAD_SWAP
    0x0000_1000 | // ZERO_DEADZONE
    0x0000_8000;  // VIBRATION

  let bits = profile.specialBits & ~UI_CONTROLLED_MASK;
  if (profile.sticks.invertLX) bits |= 0x0000_0001;
  if (profile.sticks.invertLY) bits |= 0x0000_0002;
  if (profile.sticks.invertRX) bits |= 0x0000_0004;
  if (profile.sticks.invertRY) bits |= 0x0000_0008;
  if (profile.sticks.swapSticks) bits |= 0x0000_0010;
  if (profile.triggers.swapLR) bits |= 0x0000_0080;
  if (profile.sticks.swapDpadStick) bits |= 0x0000_0100;
  if (profile.sticks.zeroDeadzone) bits |= 0x0000_1000;
  if (profile.rumble.enabled) bits |= 0x0000_8000;
  return bits >>> 0;
}

export type ConfigWriteSection = "all" | "name" | "buttons" | "sticks" | "triggers" | "rumble" | "led";

/** `UiProfile` の変更から `ble_write_config` 用の `ConfigWriteRequestDto` を構築する。 */
export function buildConfigWriteRequest(
  slotIndex: number,
  profile: UiProfile,
  savedProfile: UiProfile | undefined,
  section: ConfigWriteSection = "all",
): ConfigWriteRequestDto {
  const req: ConfigWriteRequestDto = { slot: slotIndex };

  if (section === "all" || section === "name") {
    if (!savedProfile || profile.name !== savedProfile.name) {
      req.profileName = profile.name;
    }
  }

  if (section === "all" || section === "buttons") {
    const buttonMappings = WIRE_BUTTON_ORDER.flatMap((btnId, wireIndex) => {
      const nextRole = profile.buttons[btnId];
      if (nextRole === undefined) return [];
      if (savedProfile && savedProfile.buttons[btnId] === nextRole) return [];
      return [{ index: wireIndex, targetBits: uiRoleToTargetBits(nextRole) }];
    });
    if (buttonMappings.length > 0) {
      req.buttonMappings = buttonMappings;
    }
  }

  const sticksRangeChanged =
    !savedProfile ||
    profile.sticks.leftStart !== savedProfile.sticks.leftStart ||
    profile.sticks.leftEnd !== savedProfile.sticks.leftEnd ||
    profile.sticks.rightStart !== savedProfile.sticks.rightStart ||
    profile.sticks.rightEnd !== savedProfile.sticks.rightEnd;

  const triggersRangeChanged =
    !savedProfile ||
    profile.triggers.leftStart !== savedProfile.triggers.leftStart ||
    profile.triggers.leftEnd !== savedProfile.triggers.leftEnd ||
    profile.triggers.rightStart !== savedProfile.triggers.rightStart ||
    profile.triggers.rightEnd !== savedProfile.triggers.rightEnd;

  const rumbleChanged =
    !savedProfile ||
    profile.rumble.enabled !== savedProfile.rumble.enabled ||
    profile.rumble.left !== savedProfile.rumble.left ||
    profile.rumble.right !== savedProfile.rumble.right;

  const specialChanged =
    !savedProfile || computeSpecialBits(profile) !== computeSpecialBits(savedProfile);

  const ledChanged = !savedProfile || !isLedConfigEqual(profile.led, savedProfile.led);

  if (section === "sticks" || (section === "all" && sticksRangeChanged)) {
    req.sticks = {
      leftStart: profile.sticks.leftStart,
      leftEnd: profile.sticks.leftEnd,
      rightStart: profile.sticks.rightStart,
      rightEnd: profile.sticks.rightEnd,
    };
  }

  if (section === "triggers" || (section === "all" && triggersRangeChanged)) {
    req.triggers = {
      leftStart: profile.triggers.leftStart,
      leftEnd: profile.triggers.leftEnd,
      rightStart: profile.triggers.rightStart,
      rightEnd: profile.triggers.rightEnd,
    };
  }

  if (section === "rumble" || (section === "all" && rumbleChanged)) {
    req.rumble = {
      enabled: profile.rumble.enabled,
      leftLevel: profile.rumble.left,
      rightLevel: profile.rumble.right,
    };
  }

  if (
    section === "sticks" ||
    section === "triggers" ||
    section === "rumble" ||
    (section === "all" && specialChanged)
  ) {
    req.specialBits = computeSpecialBits(profile);
  }

  if (section === "led" || (section === "all" && ledChanged)) {
    req.led = {
      category: profile.led.category,
      defaultPreset: profile.led.defaultPreset,
      colorHex: profile.led.color,
      bgColorHex: profile.led.bgColor,
      speed: profile.led.speed,
      colorsHex: [...profile.led.colors24],
    };
  }

  return req;
}

/**
 * `ble_write_config` 成功後に、書き込んだスロットの対象セクションのみを既存
 * `UiProfile` へ反映し、未保存の別セクションやマクロ編集を保持する。
 */
export function mergeWrittenConfigSection(
  prev: UiProfile,
  incoming: UiProfile,
  section: ConfigWriteSection,
): UiProfile {
  if (section === "all") {
    return {
      ...incoming,
      led: {
        ...incoming.led,
        syncLR: prev.led.syncLR,
        selectedLedIndices: [...prev.led.selectedLedIndices],
        colors24: [...incoming.led.colors24],
      },
      macros: prev.macros,
    };
  }
  if (section === "name") {
    return { ...prev, name: incoming.name };
  }
  if (section === "buttons") {
    return { ...prev, buttons: { ...incoming.buttons } };
  }
  if (section === "sticks") {
    return {
      ...prev,
      specialBits: incoming.specialBits,
      sticks: { ...incoming.sticks },
    };
  }
  if (section === "triggers") {
    return {
      ...prev,
      specialBits: incoming.specialBits,
      triggers: { ...incoming.triggers },
    };
  }
  if (section === "rumble") {
    return {
      ...prev,
      specialBits: incoming.specialBits,
      rumble: { ...incoming.rumble },
    };
  }
  return {
    ...prev,
    led: {
      ...incoming.led,
      syncLR: prev.led.syncLR,
      selectedLedIndices: [...prev.led.selectedLedIndices],
      colors24: [...incoming.led.colors24],
    },
  };
}

/** `MacroStepDto` 一覧を UI 用 `UiMacroStep` 一覧へ変換する。 */
export function macroStepDtosToUi(steps: readonly MacroStepDto[]): UiMacroStep[] {
  return steps.map((s) => ({
    ms: s.msTimes,
    keys: [...s.keyNames],
    lx: s.leftX,
    ly: s.leftY,
    rx: s.rightX,
    ry: s.rightY,
    lt: s.ltValue,
    rt: s.rtValue,
  }));
}

/** `UiMacro` を `ble_write_macro` 用 `MacroWriteRequestDto` へ変換する。 */
export function uiMacroToWriteRequest(
  slotIndex: number,
  macroIndex: number,
  macro: UiMacro,
): MacroWriteRequestDto {
  return {
    slot: slotIndex,
    index: macroIndex,
    name: macro.name,
    triggerBits: uiRoleToTargetBits(macro.trigger),
    cyclesNum: macro.cycles,
    intervalMs: macro.intervalMs,
    steps: macro.steps.map((s) => ({
      msTimes: s.ms,
      keyNames: [...s.keys],
      leftX: s.lx,
      leftY: s.ly,
      rightX: s.rx,
      rightY: s.ry,
      ltValue: s.lt,
      rtValue: s.rt,
    })),
  };
}

/** `UiMacro` を `macro_export_format` 用 `MacroExportRequestDto` へ変換する。 */
export function uiMacroToExportRequest(
  format: "json" | "toml",
  macro: UiMacro,
): MacroExportRequestDto {
  return {
    format,
    name: macro.name,
    triggerBits: uiRoleToTargetBits(macro.trigger),
    cyclesNum: macro.cycles,
    intervalMs: macro.intervalMs,
    steps: macro.steps.map((s) => ({
      msTimes: s.ms,
      keyNames: [...s.keys],
      leftX: s.lx,
      leftY: s.ly,
      rightX: s.rx,
      rightY: s.ry,
      ltValue: s.lt,
      rtValue: s.rt,
    })),
  };
}
