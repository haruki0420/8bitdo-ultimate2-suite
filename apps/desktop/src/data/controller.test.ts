import { describe, expect, it } from "vitest";

import {
  buildConfigWriteRequest,
  computeSpecialBits,
  countProfileChanges,
  decodeMacroShareCode,
  encodeMacroShareCode,
  getSlotFlagMeta,
  serializeMacroToml,
  slotSummaryToUiProfile,
  uiMacroToExportRequest,
  uiMacroToWriteRequest,
} from "./controller";
import { createDemoProfiles } from "./demo-state";
import type { SlotSummaryDto } from "../lib/connection";

describe("controller helpers", () => {
  it("slot_flags を有効・無効・未初期化へ正しく分類する", () => {
    expect(getSlotFlagMeta("0x20200911")).toEqual({ label: "有効", tone: "primary" });
    expect(getSlotFlagMeta("0x00000001")).toEqual({ label: "有効", tone: "primary" });
    expect(getSlotFlagMeta("0x00000000")).toEqual({ label: "無効・削除", tone: "error" });
    expect(getSlotFlagMeta("0xFFFFFFFF")).toEqual({ label: "未初期化", tone: "neutral" });
  });

  it("PADBENCH-M1 共有コードのエンコード・デコードが往復一致する", () => {
    const macro = {
      name: "回避テスト",
      cycles: 2,
      intervalMs: 45,
      steps: [
        { ms: 30, keys: ["B", "L1"], lx: 127, ly: 0, rx: 127, ry: 127, lt: 0, rt: 255 },
        { ms: 50, keys: [], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 },
      ],
    };

    const encoded = encodeMacroShareCode(macro);
    expect(encoded.startsWith("PADBENCH-M1:")).toBe(true);

    const decoded = decodeMacroShareCode(encoded);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.macro.name).toBe("回避テスト");
      expect(decoded.macro.cycles).toBe(2);
      expect(decoded.macro.intervalMs).toBe(45);
      expect(decoded.macro.steps).toEqual(macro.steps);
    }
  });

  it("不正な共有コード・範囲外 ms を拒否する", () => {
    expect(decodeMacroShareCode("").ok).toBe(false);
    expect(decodeMacroShareCode("invalid-json").ok).toBe(false);
    expect(
      decodeMacroShareCode(
        JSON.stringify({ name: "x", cycles: 1, intervalMs: 0, steps: [{ ms: 0, keys: [] }] }),
      ).ok,
    ).toBe(false);
  });

  it("TOML シリアライザが公式 CLI 互換のキー名を出力する", () => {
    const toml = serializeMacroToml({
      name: "連射",
      cycles: 1,
      intervalMs: 30,
      steps: [{ ms: 30, keys: ["A"], lx: 127, ly: 127, rx: 127, ry: 127, lt: 0, rt: 0 }],
    });
    expect(toml).toContain('name = "連射"');
    expect(toml).toContain("cycles_num = 1");
    expect(toml).toContain("ms_times = 30");
    expect(toml).toContain('keys = ["A"]');
    expect(toml).toContain("lt_value = 0");
  });

  it("プロファイル差分カウントと SlotSummaryDto 変換が動作する", () => {
    const [p1] = createDemoProfiles();
    const copy = structuredClone(p1);
    expect(countProfileChanges(p1, copy)).toBe(0);

    copy.name = "変更後";
    copy.buttons.A = "B";
    copy.rumble.left = 2;
    expect(countProfileChanges(p1, copy)).toBe(3);

    const dto: SlotSummaryDto = {
      slotIndex: 0,
      slotNumber: 1,
      slotFlag: 0x20200911,
      slotFlagHex: "0x20200911",
      name: "スロット1",
      mapKeyFlag: 1,
      buttonMappings: [
        { index: 0, button: "A", targetBits: 2, targetName: "B", isDefault: false },
      ],
      sticks: {
        flag: 1,
        leftStart: 10,
        leftEnd: 120,
        rightStart: 15,
        rightEnd: 125,
        invertLx: true,
        invertLy: false,
        invertRx: false,
        invertRy: true,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: true,
      },
      triggers: {
        flag: 1,
        leftStart: 12,
        leftEnd: 240,
        rightStart: 14,
        rightEnd: 250,
        swapLr: true,
      },
      specialFlag: 1,
      specialBits: 0,
      rumble: {
        flag: 1,
        enabled: true,
        left: 200,
        right: 150,
        level: 4,
        leftLevel: 4,
        rightLevel: 3,
      },
      led: {
        category: "light_tracing",
        dynamic: { flag: 1, colorHex: "#00D4FF", bgColorHex: "#0055FF" },
        hotwheel: { flag: 0, colorHex: "#FF5500", bgColorHex: "#FF0000", speed: 8 },
        single: { flag: 0, colorsHex: Array(24).fill("#00D4FF") },
      },
      macroSlotFlag: 1,
      macroTotalCnt: 1,
      macros: [
        {
          index: 0,
          number: 1,
          name: "読込マクロ",
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 1,
          offset: 0x1000,
          triggerBits: 0,
          triggerName: "P1",
          cyclesNum: 2,
          intervalMs: 30,
          steps: [
            {
              msTimes: 30,
              keysBits: 1,
              keyNames: ["A"],
              leftX: 127,
              leftY: 127,
              rightX: 127,
              rightY: 127,
              ltValue: 0,
              rtValue: 0,
            },
          ],
        },
      ],
    };

    const converted = slotSummaryToUiProfile(dto);
    expect(converted.name).toBe("スロット1");
    expect(converted.buttons.A).toBe("B");
    expect(converted.sticks.invertLX).toBe(true);
    expect(converted.sticks.zeroDeadzone).toBe(true);
    expect(converted.triggers.swapLR).toBe(true);
    expect(converted.rumble.left).toBe(4);
    expect(converted.macros[0].trigger).toBe("PL");
    expect(converted.macros[0].steps[0].ms).toBe(30);
    expect(converted.macros[0].maxStepsFromDevice).toBe(1);
  });

  it("buildConfigWriteRequest と uiMacroToWriteRequest が変更分とビットマスクを正しく組み立てる", () => {
    const [p1] = createDemoProfiles();
    const edited = structuredClone(p1);
    edited.name = "新プロファイル";
    edited.buttons.A = "X";
    edited.sticks.invertLX = true;
    edited.triggers.swapLR = true;
    edited.rumble.enabled = true;

    const req = buildConfigWriteRequest(0, edited, p1, "all");
    expect(req.slot).toBe(0);
    expect(req.profileName).toBe("新プロファイル");
    expect(req.buttonMappings).toEqual([{ index: 0, targetBits: 0x0000_0010 }]);
    expect(req.specialBits).toBe(computeSpecialBits(edited));
    expect((req.specialBits ?? 0) & 0x0000_0081).toBe(0x0000_0081);

    const macroReq = uiMacroToWriteRequest(0, 0, edited.macros[0]!);
    expect(macroReq.slot).toBe(0);
    expect(macroReq.index).toBe(0);
    expect(macroReq.triggerBits).toBe(0x0200_0000); // PL = P1

    const exportReq = uiMacroToExportRequest("toml", edited.macros[0]!);
    expect(exportReq.format).toBe("toml");
    expect(exportReq.steps.length).toBe(edited.macros[0]!.steps.length);
  });
});
