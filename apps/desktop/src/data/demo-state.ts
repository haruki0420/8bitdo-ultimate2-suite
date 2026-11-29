import { RGB_PREVIEW_COLORS } from "../design/tokens";
import type { ConnectionInfo, LogEntryDto } from "../lib/connection";
import { makeColors24, makeDefaultButtons, type UiMacroStep, type UiProfile } from "./controller";

export interface MacroLibraryItem {
  id: string;
  name: string;
  cycles: number;
  intervalMs: number;
  steps: UiMacroStep[];
}

export const DEMO_CONNECTION: ConnectionInfo = {
  name: "80ND (デモプレビュー)",
  address: "AA:BB:CC:DD:EE:FF",
  mtu: 200,
};

export function createDemoProfiles(): UiProfile[] {
  const p1Buttons = makeDefaultButtons();
  p1Buttons.PL = "B";
  p1Buttons.PR = "A";
  p1Buttons.L4 = "Turbo";

  const p2Buttons = makeDefaultButtons();
  p2Buttons.PL = "L3";
  p2Buttons.PR = "R3";
  p2Buttons.R4 = "M1";

  const p3Buttons = makeDefaultButtons();

  return [
    {
      id: 1,
      slotFlag: "0x20200911",
      specialBits: 0x0000_8000,
      name: "アクション",
      buttons: p1Buttons,
      sticks: {
        leftStart: 17,
        leftEnd: 128,
        rightStart: 12,
        rightEnd: 128,
        invertLX: false,
        invertLY: false,
        invertRX: false,
        invertRY: false,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: false,
      },
      triggers: { leftStart: 15, leftEnd: 255, rightStart: 15, rightEnd: 255, swapLR: false },
      rumble: { enabled: true, left: 4, right: 4 },
      led: {
        category: "default",
        defaultPreset: "light_tracing",
        syncLR: true,
        selectedLedIndices: [0, 1, 2],
        colors24: makeColors24(RGB_PREVIEW_COLORS.cyan, RGB_PREVIEW_COLORS.cobalt),
        color: RGB_PREVIEW_COLORS.cyan,
        bgColor: RGB_PREVIEW_COLORS.cobalt,
        speed: 7,
      },
      macros: [
        {
          id: 1,
          name: "連続ジャンプ回避",
          trigger: "PL",
          cycles: 1,
          intervalMs: 50,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [
            { ms: 40, keys: ["B"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
            { ms: 80, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
            { ms: 60, keys: ["A", "R1"], lx: 240, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
          ],
        },
        {
          id: 2,
          name: "ガードキャンセル",
          trigger: "R4",
          cycles: 1,
          intervalMs: 30,
          useUniformInterval: true,
          uniformIntervalMs: 30,
          steps: [
            { ms: 30, keys: ["L2"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 255, rt: 0 },
            { ms: 30, keys: ["L2", "X"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 255, rt: 0 },
          ],
        },
        {
          id: 3,
          name: "マクロ 3",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
        {
          id: 4,
          name: "マクロ 4",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
      ],
    },
    {
      id: 2,
      slotFlag: "0x20200911",
      specialBits: 0,
      name: "FPS / エイム",
      buttons: p2Buttons,
      sticks: {
        leftStart: 10,
        leftEnd: 128,
        rightStart: 6,
        rightEnd: 128,
        invertLX: false,
        invertLY: false,
        invertRX: false,
        invertRY: false,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: false,
      },
      triggers: { leftStart: 5, leftEnd: 160, rightStart: 5, rightEnd: 150, swapLR: false },
      rumble: { enabled: false, left: 0, right: 0 },
      led: {
        category: "custom",
        defaultPreset: "fire_ring",
        syncLR: true,
        selectedLedIndices: [0],
        colors24: makeColors24(RGB_PREVIEW_COLORS.cobalt, RGB_PREVIEW_COLORS.cobalt),
        color: RGB_PREVIEW_COLORS.cobalt,
        bgColor: RGB_PREVIEW_COLORS.cyan,
        speed: 7,
      },
      macros: [
        {
          id: 1,
          name: "高速リロード",
          trigger: "R4",
          cycles: 1,
          intervalMs: 20,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [
            { ms: 45, keys: ["Y"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
            { ms: 60, keys: ["B"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
          ],
        },
        {
          id: 2,
          name: "マクロ 2",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
        {
          id: 3,
          name: "マクロ 3",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
        {
          id: 4,
          name: "マクロ 4",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
      ],
    },
    {
      id: 3,
      slotFlag: "0xFFFFFFFF",
      specialBits: 0x0000_8000,
      name: "タイトルなし",
      buttons: p3Buttons,
      sticks: {
        leftStart: 17,
        leftEnd: 128,
        rightStart: 17,
        rightEnd: 128,
        invertLX: false,
        invertLY: false,
        invertRX: false,
        invertRY: false,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: false,
      },
      triggers: { leftStart: 77, leftEnd: 255, rightStart: 77, rightEnd: 255, swapLR: false },
      rumble: { enabled: true, left: 5, right: 5 },
      led: {
        category: "default",
        defaultPreset: "close",
        syncLR: true,
        selectedLedIndices: [0],
        colors24: makeColors24(RGB_PREVIEW_COLORS.violet, RGB_PREVIEW_COLORS.cyan),
        color: RGB_PREVIEW_COLORS.violet,
        bgColor: RGB_PREVIEW_COLORS.cyan,
        speed: 7,
      },
      macros: [
        {
          id: 1,
          name: "マクロ 1",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
        {
          id: 2,
          name: "マクロ 2",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
        {
          id: 3,
          name: "マクロ 3",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
        {
          id: 4,
          name: "マクロ 4",
          trigger: "none",
          cycles: 1,
          intervalMs: 100,
          useUniformInterval: false,
          uniformIntervalMs: 30,
          steps: [{ ms: 100, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
        },
      ],
    },
  ];
}

export const INITIAL_DEMO_MACRO_LIBRARY: MacroLibraryItem[] = [
  {
    id: "lib-1",
    name: "周回オート連打",
    cycles: 0,
    intervalMs: 120,
    steps: [
      { ms: 40, keys: ["A"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
      { ms: 80, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
      { ms: 40, keys: ["A"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
      { ms: 120, keys: ["B"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
    ],
  },
  {
    id: "lib-2",
    name: "最速ステップキャンセル",
    cycles: 1,
    intervalMs: 0,
    steps: [
      { ms: 25, keys: ["L1"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
      { ms: 35, keys: ["B", "R2"], lx: 255, ly: 127, rx: 127, ry: 127, lt: 0, rt: 255 },
      { ms: 45, keys: ["X"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
    ],
  },
];

export const INITIAL_DEMO_LOGS: LogEntryDto[] = [
  {
    time: "00:00:01",
    level: "info",
    message: '[BLE "80ND"] Service FF10 / Char FF13 接続・MTU 200 確立（デモプレビュー）',
  },
  {
    time: "00:00:02",
    level: "info",
    message: "[BLE] cmd=0x0002 (2768 B config, 142 B × 20 要求) 読み込み完了 / slot_flags=[0x20200911, 0x20200911, 0xFFFFFFFF]",
  },
  {
    time: "00:00:02",
    level: "info",
    message: "[BLE] 入力モニター待機中 (cmd=0x0007 enable → 20 ms 間隔 0x0003)",
  },
];
