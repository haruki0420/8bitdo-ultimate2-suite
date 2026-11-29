import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";

const { invokeMock, listenMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  listenMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

const NAV_LABELS = [
  "デバイス",
  "入力モニター",
  "現在値",
  "設定",
  "マクロ",
  "ログ",
] as const;

const EMOJI_PATTERN =
  /[\u{1f000}-\u{1faff}\u{2600}-\u{27bf}\u{fe0f}\u{1f1e6}-\u{1f1ff}]/u;

function nav() {
  return screen.getByRole("navigation", { name: "画面" });
}

function openView(label: string) {
  fireEvent.click(within(nav()).getByRole("button", { name: label }));
}

function expectRightAfter(button: HTMLElement, reason: HTMLElement) {
  expect(
    button.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
}

describe("App", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    listenMock.mockReset();
    listenMock.mockResolvedValue(() => {});
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "app_info") {
        return {
          name: "Padbench",
          version: "0.1.0",
          tauriVersion: "2.0.0",
        };
      }
      if (cmd === "ble_scan") {
        return [{ name: "80ND", address: "AA:BB:CC:DD:EE:01", rssi: -54, isApp: true }];
      }
      return null;
    });
  });

  it("上部バー・左ナビ・右レールの骨格を描画する", async () => {
    render(<App />);

    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "本文へスキップ" })).toHaveAttribute(
      "href",
      "#main-content",
    );
    expect(nav()).toBeInTheDocument();
    for (const label of NAV_LABELS) {
      expect(within(nav()).getByRole("button", { name: label })).toBeInTheDocument();
    }

    const version = await screen.findByTestId("app-version");
    expect(version).toHaveTextContent("v0.1.0");
    expect(invokeMock).toHaveBeenCalledWith("app_info");
    expect(screen.getByTestId("status-pill")).toHaveTextContent("未接続");
    expect(screen.queryByTestId("status-pill-dot")).toBeNull();

    expect(
      screen.getByRole("complementary", { name: "書き込み前の確認" }),
    ).toBeInTheDocument();
    expect(
      within(nav()).getByRole("button", { name: "デバイス" }),
    ).toHaveAttribute("aria-current", "page");

    expect(document.body.textContent ?? "").not.toMatch(EMOJI_PATTERN);
  });

  it("未接続の左ナビは「未接続」だけを出し、デバイス名ハードコードや MTU を出さない", () => {
    render(<App />);

    expect(within(nav()).getByText("接続先")).toBeInTheDocument();
    expect(within(nav()).getByText("未接続")).toBeInTheDocument();
    expect(within(nav()).queryByText(/8BitDo Ultimate 2/)).toBeNull();
    expect(within(nav()).queryByText(/MTU/)).toBeNull();
  });

  it("デバイス画面に空状態・スキャン操作・接続情報の表を出す", async () => {
    render(<App />);
    await screen.findByTestId("app-version");

    expect(
      screen.getByRole("heading", { level: 1, name: "デバイス" }),
    ).toBeInTheDocument();
    expect(screen.getByText("まだ接続していません。")).toBeInTheDocument();

    const scan = screen.getByRole("button", { name: "スキャン" });
    expect(scan).toBeEnabled();

    const connect = screen.getByRole("button", { name: "接続する" });
    const connectReason = screen.getByText("先にスキャンでデバイスを選びます。");
    expect(connect).toBeDisabled();
    expect(connect).toHaveAttribute("aria-describedby", connectReason.id);
    expectRightAfter(connect, connectReason);

    fireEvent.click(scan);
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("ble_scan");
    });
    expect(await screen.findByText("AA:BB:CC:DD:EE:01")).toBeInTheDocument();

    const table = screen.getByRole("table", { name: "接続情報" });
    expect(within(table).getByRole("columnheader", { name: "項目" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "デバイス" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "バッテリー生値 (+0x0A)" })).toBeInTheDocument();
  });

  it("入力モニター画面に M3 ステージ・統一前面背面 SVG・スティック図・トリガーバーを出す", async () => {
    render(<App />);
    await screen.findByTestId("app-version");
    openView("入力モニター");

    expect(
      screen.getByRole("heading", { level: 1, name: "入力モニター" }),
    ).toBeInTheDocument();

    const stage = screen.getByTestId("input-stage");
    expect(stage.className).toContain("bg-stage-surface");
    expect(stage.className).toContain("border-stage-border");

    const schematic = stage.querySelector('svg[viewBox="0 0 440 465"]');
    expect(schematic).not.toBeNull();

    const pads = screen.getAllByTestId("stick-pad");
    expect(pads).toHaveLength(2);
    for (const pad of pads) {
      expect(pad.querySelectorAll("circle")).toHaveLength(2);
      expect(pad.querySelectorAll("line")).toHaveLength(3);
    }

    expect(screen.getByText("見本の値です")).toBeInTheDocument();
    expect(screen.getByText(/0\.42/)).toBeInTheDocument();
    expect(screen.getByText(/0\.31/)).toBeInTheDocument();
    expect(screen.getByText(/Y 軸は上が正/)).toBeInTheDocument();

    const scope = within(stage as HTMLElement);
    expect(scope.getByText("左スティック")).toBeInTheDocument();
    expect(scope.getByText("右スティック")).toBeInTheDocument();
  });

  it("現在値画面で未接続時はデバイスへ戻れ、設定・マクロ・ログ画面に遷移できる", async () => {
    render(<App />);
    await screen.findByTestId("app-version");

    openView("現在値");
    expect(screen.getByRole("heading", { level: 1, name: "現在値" })).toBeInTheDocument();
    expect(screen.getByText("まだ現在値を読み込んでいません。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "デバイスを開く" }));
    expect(screen.getByRole("heading", { level: 1, name: "デバイス" })).toBeInTheDocument();

    openView("設定");
    expect(screen.getByRole("heading", { level: 1, name: "設定" })).toBeInTheDocument();

    openView("マクロ");
    expect(screen.getByRole("heading", { level: 1, name: "マクロ" })).toBeInTheDocument();

    openView("ログ");
    expect(screen.getByRole("heading", { level: 1, name: "ログ" })).toBeInTheDocument();
  });

  it("ライセンスのダイアログを開いて閉じられる", () => {
    render(<App />);
    fireEvent.click(within(nav()).getByRole("button", { name: "ライセンス" }));

    const dialog = screen.getByRole("dialog", { name: "ライセンス" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("MIT OR Apache-2.0")).toBeInTheDocument();

    const closeButtons = within(dialog).getAllByRole("button", { name: "閉じる" });
    const footerClose = closeButtons.at(-1);
    if (footerClose === undefined) {
      throw new Error("閉じるボタンが見つかりません");
    }
    fireEvent.click(footerClose);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("app_info が失敗したらデモプレビューへフォールバックし警告を出す", async () => {
    invokeMock.mockRejectedValue(new Error("ipc unavailable"));

    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Rust バックエンドに接続できませんでした。",
    );
    expect(screen.getByText("デモプレビュー")).toBeInTheDocument();
  });

  it("curSlot=1 (0-origin) で P2 が読み込み中になり、設定切替・設定書込・マクロ記録書込・バックアップ復元と切断エラー復旧が動く", async () => {
    const eventHandlers = new Map<string, (event: { payload: unknown }) => void>();
    listenMock.mockImplementation(
      async (eventName: string, handler: (event: { payload: unknown }) => void) => {
        eventHandlers.set(eventName, handler);
        return () => {
          eventHandlers.delete(eventName);
        };
      },
    );

    const makeSlot = (slotIndex: number, name: string) => ({
      slotIndex,
      slotNumber: slotIndex + 1,
      slotFlag: 0x20200911,
      slotFlagHex: "0x20200911",
      name,
      mapKeyFlag: 1,
      buttonMappings: [],
      sticks: {
        flag: 1,
        leftStart: 10,
        leftEnd: 100,
        rightStart: 10,
        rightEnd: 100,
        invertLx: false,
        invertLy: false,
        invertRx: false,
        invertRy: false,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: false,
      },
      triggers: {
        flag: 1,
        leftStart: 0,
        leftEnd: 255,
        rightStart: 0,
        rightEnd: 255,
        swapLr: false,
      },
      specialFlag: 1,
      specialBits: 0,
      rumble: {
        flag: 1,
        enabled: true,
        left: 3,
        right: 3,
        level: 3,
        leftLevel: 3,
        rightLevel: 3,
      },
      led: {
        category: "single",
        dynamic: {
          flag: 1,
          colorHex: "#FF8000",
          bgColorHex: "#000000",
        },
        hotwheel: {
          flag: 1,
          colorHex: "#FF8000",
          bgColorHex: "#000000",
          speed: 2,
        },
        single: {
          flag: 1,
          colorsHex: ["#FF8000", "#000000", "#000000"],
        },
      },
      macroSlotFlag: 1,
      macroTotalCnt: 1,
      macros: [
        {
          index: 0,
          number: 1,
          name: `M1-${name}`,
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 10,
          offset: 0,
          triggerBits: 0,
          triggerName: "None",
          cyclesNum: 1,
          intervalMs: 10,
          steps: [
            {
              msTimes: 50,
              keysBits: 0x0001,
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
        {
          index: 1,
          number: 2,
          name: "",
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 0,
          offset: 0,
          triggerBits: 0,
          triggerName: "None",
          cyclesNum: 1,
          intervalMs: 0,
          steps: [],
        },
        {
          index: 2,
          number: 3,
          name: "",
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 0,
          offset: 0,
          triggerBits: 0,
          triggerName: "None",
          cyclesNum: 1,
          intervalMs: 0,
          steps: [],
        },
        {
          index: 3,
          number: 4,
          name: "",
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 0,
          offset: 0,
          triggerBits: 0,
          triggerName: "None",
          cyclesNum: 1,
          intervalMs: 0,
          steps: [],
        },
      ],
    });

    const baseState = (curSlot: number | null) => ({
      version: {
        rawBytes: [0xc9, 0, 0, 0],
        rawHex: "C9000000",
        text: "",
        valueU32: 201,
        formatted: "v2.01 (0xC9)",
      },
      config: {
        rawBytes: [],
        storedCrc: 0x1234,
        computedCrc: 0x1234,
        crcValid: true,
        gamepadModeRaw: 0,
        gamepadModeLabel: "Switch (0)",
        curSlotRaw: curSlot ?? 4,
        curSlot,
        slotFlags: [0x20200911, 0x20200911, 0x20200911],
        slotFlagsHex: ["0x20200911", "0x20200911", "0x20200911"],
      },
      slots: [makeSlot(0, "Alpha"), makeSlot(1, "Beta"), makeSlot(2, "Gamma")],
      logs: [{ time: "12:00:00", level: "info", message: "実機読込完了" }],
    });

    let currentState = baseState(1);

    invokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      switch (cmd) {
        case "app_info":
          return { name: "Padbench", version: "0.1.0", tauriVersion: "2.0.0" };
        case "ble_scan":
          return [{ name: "80ND", address: "AA:BB:CC:DD:EE:01", rssi: -52, isApp: true }];
        case "ble_connect":
          return {
            name: "80ND",
            address: "AA:BB:CC:DD:EE:01",
            mtu: 200,
          };
        case "ble_read_state":
          return currentState;
        case "ble_list_backups":
          return [
            {
              backupId: "20261129-120000_001",
              createdAt: "2026-11-29 12:00:00",
              sizeBytes: 2768,
              macroCount: 1,
              summary: "P1 Alpha / P2 Beta / P3 Gamma",
            },
          ];
        case "ble_switch_profile": {
          const slot = Number((args as { slot: number }).slot);
          currentState = baseState(slot);
          return currentState;
        }
        case "ble_write_config":
          return currentState;
        case "ble_start_macro_recording":
          return null;
        case "ble_stop_macro_recording":
          return {
            steps: [
              {
                msTimes: 40,
                keysBits: 0x0002,
                keyNames: ["B"],
                leftX: 127,
                leftY: 127,
                rightX: 127,
                rightY: 127,
                ltValue: 0,
                rtValue: 0,
              },
            ],
            totalMs: 40,
            quantized: false,
          };
        case "ble_write_macro":
          return currentState;
        case "ble_restore_backup":
          return currentState;
        case "ble_disconnect":
          throw new Error("disconnect timeout");
        default:
          return null;
      }
    });

    render(<App />);
    await screen.findByTestId("app-version");

    fireEvent.click(screen.getByRole("button", { name: "スキャン" }));
    await screen.findByText("AA:BB:CC:DD:EE:01");

    fireEvent.click(screen.getByRole("button", { name: "接続する" }));
    await screen.findByText("v2.01 (0xC9)");
    expect(screen.getByTestId("status-pill")).toHaveTextContent("接続中");

    // Verify 0-origin curSlot=1 selects P2 in settings without off-by-one shift
    openView("設定");
    const p2Button = await screen.findByRole("button", { name: /P2 — Beta/ });
    expect(within(p2Button).getByText("読み込み中")).toBeInTheDocument();
    const p1Button = screen.getByRole("button", { name: /P1 — Alpha/ });
    expect(within(p1Button).queryByText("読み込み中")).toBeNull();

    // Switch profile without confirmation modal
    fireEvent.click(screen.getByRole("button", { name: "P1 へ切り替え" }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("ble_switch_profile", { slot: 0 });
    });
    expect(await within(p1Button).findByText("読み込み中")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();

    // Write config without confirmation modal
    fireEvent.click(screen.getByRole("button", { name: "プロファイルを書き込む" }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "ble_write_config",
        expect.objectContaining({
          req: expect.objectContaining({ slot: 0 }),
        }),
      );
    });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Macro recording + write lock + stop + write macro without modal
    openView("マクロ");
    fireEvent.click(screen.getByRole("button", { name: "記録を開始" }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("ble_start_macro_recording");
    });
    expect(screen.getByRole("button", { name: "コントローラへ書き込む" })).toBeDisabled();

    const recordingListener = eventHandlers.get("padbench://recording-status");
    expect(recordingListener).toBeDefined();
    recordingListener?.({ payload: { recording: true, steps: 3, totalMs: 60 } });
    expect(await screen.findByText(/3 ステップ \/ 60 ms/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "記録を停止" }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("ble_stop_macro_recording");
    });

    const writeMacroBtn = screen.getByRole("button", { name: "コントローラへ書き込む" });
    expect(writeMacroBtn).toBeEnabled();
    fireEvent.click(writeMacroBtn);
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "ble_write_macro",
        expect.objectContaining({
          req: expect.objectContaining({ slot: 0, index: 0 }),
        }),
      );
    });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Backup restore requires confirmation dialog
    openView("デバイス");
    fireEvent.click(await screen.findByRole("button", { name: "復元する" }));
    const restoreDialog = screen.getByRole("dialog", { name: "バックアップから復元" });
    fireEvent.click(within(restoreDialog).getByRole("button", { name: "復元を実行" }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("ble_restore_backup", {
        backupId: "20261129-120000_001",
      });
    });

    // Disconnect failure still clears UI connection state via finally
    fireEvent.click(screen.getByRole("button", { name: "切断する" }));
    await waitFor(() => {
      expect(screen.getByTestId("status-pill")).toHaveTextContent("未接続");
    });
  });

  it("接続済みで ble_read_state が失敗したときデモ値を混入しない", async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "app_info") {
        return { name: "Padbench", version: "0.1.0", tauriVersion: "2.0.0" };
      }
      if (cmd === "ble_scan") {
        return [{ name: "80ND", address: "AA:BB:CC:DD:EE:01", rssi: -50, isApp: true }];
      }
      if (cmd === "ble_connect") {
        return {
          name: "80ND",
          address: "AA:BB:CC:DD:EE:01",
          mtu: 200,
        };
      }
      if (cmd === "ble_read_state") {
        throw new Error("timeout");
      }
      if (cmd === "ble_list_backups") {
        return [];
      }
      return null;
    });

    render(<App />);
    await screen.findByTestId("app-version");

    fireEvent.click(screen.getByRole("button", { name: "スキャン" }));
    await screen.findByText("AA:BB:CC:DD:EE:01");
    fireEvent.click(screen.getByRole("button", { name: "接続する" }));

    await waitFor(() => {
      expect(screen.getByTestId("status-pill")).toHaveTextContent("接続中");
    });

    expect(screen.queryByText("v2.00 (0xC8)")).toBeNull();

    openView("現在値");
    expect(screen.getByText("コントローラの設定データをまだ読み込めていません。")).toBeInTheDocument();

    openView("設定");
    expect(screen.getByText("コントローラの設定データをまだ読み込めていません。")).toBeInTheDocument();

    openView("マクロ");
    expect(screen.getByText("コントローラの設定データをまだ読み込めていません。")).toBeInTheDocument();
  });

  it("curSlot=null / curSlotRaw=6 (実機未知値) で誤フォールバックせず不明表示・全スロット切替有効になる", async () => {
    const makeSlot = (slotIndex: number, name: string) => ({
      slotIndex,
      slotNumber: slotIndex + 1,
      slotFlag: 0x20200911,
      slotFlagHex: "0x20200911",
      name,
      mapKeyFlag: 1,
      buttonMappings: [],
      sticks: {
        flag: 1,
        leftStart: 0,
        leftEnd: 128,
        rightStart: 0,
        rightEnd: 128,
        invertLx: false,
        invertLy: false,
        invertRx: false,
        invertRy: false,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: false,
      },
      triggers: {
        flag: 1,
        leftStart: 0,
        leftEnd: 255,
        rightStart: 0,
        rightEnd: 255,
        swapLr: false,
      },
      specialFlag: 1,
      specialBits: 0,
      rumble: {
        flag: 1,
        enabled: true,
        left: 0.6,
        right: 0.6,
        level: 3,
        leftLevel: 3,
        rightLevel: 3,
      },
      led: {
        category: "default",
        dynamic: { flag: 1, colorHex: "#0EA5E9", bgColorHex: "#2B5BB5" },
        hotwheel: { flag: 0, colorHex: "#F97316", bgColorHex: "#DC2626", speed: 7 },
        single: { flag: 0, colorsHex: Array(24).fill("#2B5BB5") },
      },
      macroSlotFlag: 1,
      macroTotalCnt: 1,
      macros: [
        {
          index: 0,
          number: 1,
          name: `M1-${name}`,
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 1,
          offset: 0,
          triggerBits: 0,
          triggerName: "None",
          cyclesNum: 1,
          intervalMs: 10,
          steps: [
            {
              msTimes: 50,
              keysBits: 0x2000,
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
    });

    const unknownCurSlotState = {
      version: {
        rawBytes: [0xc9, 0, 0, 0],
        rawHex: "C9000000",
        text: "",
        valueU32: 201,
        formatted: "v2.01 (0xC9)",
      },
      config: {
        rawBytes: [],
        storedCrc: 0x2c55,
        computedCrc: 0x2c55,
        crcValid: true,
        gamepadModeRaw: 0,
        gamepadModeLabel: "Switch (0)",
        curSlotRaw: 6,
        curSlot: null,
        slotFlags: [0x20200911, 0x20200911, 0x20200911],
        slotFlagsHex: ["0x20200911", "0x20200911", "0x20200911"],
      },
      slots: [makeSlot(0, "Alpha"), makeSlot(1, "Beta"), makeSlot(2, "Gamma")],
      logs: [],
    };

    invokeMock.mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "app_info":
          return { name: "Padbench", version: "0.1.0", tauriVersion: "2.0.0" };
        case "ble_scan":
          return [{ name: "80ND", address: "AA:BB:CC:DD:EE:01", rssi: -52, isApp: true }];
        case "ble_connect":
          return { name: "80ND", address: "AA:BB:CC:DD:EE:01", mtu: 200 };
        case "ble_read_state":
          return unknownCurSlotState;
        case "ble_list_backups":
          return [];
        default:
          return null;
      }
    });

    render(<App />);
    await screen.findByTestId("app-version");

    fireEvent.click(screen.getByRole("button", { name: "スキャン" }));
    await screen.findByText("AA:BB:CC:DD:EE:01");
    fireEvent.click(screen.getByRole("button", { name: "接続する" }));
    await screen.findByText("v2.01 (0xC9)");

    // CurrentValuesScreen displays 不明 (raw=6) instead of スロット 1
    openView("現在値");
    expect(screen.getByText("不明 (raw=6)")).toBeInTheDocument();
    expect(screen.queryByText(/スロット 1 \(index=0\)/)).toBeNull();

    // SettingsScreen marks no card as active and enables all P1/P2/P3 switch buttons
    openView("設定");
    expect(screen.queryByText("読み込み中")).toBeNull();
    expect(screen.getByRole("button", { name: "P1 へ切り替え" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "P2 へ切り替え" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "P3 へ切り替え" })).toBeEnabled();
  });

  it("マクロ編集中に別スロットの設定を書き込んでも未保存マクロと activeSlotIndex が消えない", async () => {
    const makeSlot = (slotIndex: number, name: string) => ({
      slotIndex,
      slotNumber: slotIndex + 1,
      slotFlag: 0x20200911,
      slotFlagHex: "0x20200911",
      name,
      mapKeyFlag: 1,
      buttonMappings: [],
      sticks: {
        flag: 1,
        leftStart: 10,
        leftEnd: 120,
        rightStart: 10,
        rightEnd: 120,
        invertLx: false,
        invertLy: false,
        invertRx: false,
        invertRy: false,
        swapSticks: false,
        swapDpadStick: false,
        zeroDeadzone: false,
      },
      triggers: {
        flag: 1,
        leftStart: 0,
        leftEnd: 255,
        rightStart: 0,
        rightEnd: 255,
        swapLr: false,
      },
      specialFlag: 1,
      specialBits: 0,
      rumble: {
        flag: 1,
        enabled: true,
        left: 0.6,
        right: 0.6,
        level: 3,
        leftLevel: 3,
        rightLevel: 3,
      },
      led: {
        category: "default",
        dynamic: { flag: 1, colorHex: "#0EA5E9", bgColorHex: "#2B5BB5" },
        hotwheel: { flag: 0, colorHex: "#F97316", bgColorHex: "#DC2626", speed: 7 },
        single: { flag: 0, colorsHex: Array(24).fill("#2B5BB5") },
      },
      macroSlotFlag: 1,
      macroTotalCnt: 1,
      macros: [
        {
          index: 0,
          number: 1,
          name: `M1-${name}`,
          gamepadMode: 0,
          specialFlag: 1,
          maxSteps: 1,
          offset: 0,
          triggerBits: 0,
          triggerName: "None",
          cyclesNum: 1,
          intervalMs: 10,
          steps: [
            {
              msTimes: 50,
              keysBits: 0x2000,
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
    });

    const stateDto = {
      version: {
        rawBytes: [0xc9, 0, 0, 0],
        rawHex: "C9000000",
        text: "",
        valueU32: 201,
        formatted: "v2.01 (0xC9)",
      },
      config: {
        rawBytes: [],
        storedCrc: 0x1234,
        computedCrc: 0x1234,
        crcValid: true,
        gamepadModeRaw: 0,
        gamepadModeLabel: "Switch (0)",
        curSlotRaw: 0,
        curSlot: 0,
        slotFlags: [0x20200911, 0x20200911, 0x20200911],
        slotFlagsHex: ["0x20200911", "0x20200911", "0x20200911"],
      },
      slots: [makeSlot(0, "Alpha"), makeSlot(1, "Beta"), makeSlot(2, "Gamma")],
      logs: [],
    };

    invokeMock.mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "app_info":
          return { name: "Padbench", version: "0.1.0", tauriVersion: "2.0.0" };
        case "ble_scan":
          return [{ name: "80ND", address: "AA:BB:CC:DD:EE:01", rssi: -52, isApp: true }];
        case "ble_connect":
          return { name: "80ND", address: "AA:BB:CC:DD:EE:01", mtu: 200 };
        case "ble_read_state":
        case "ble_write_config":
          return stateDto;
        case "ble_list_backups":
          return [];
        default:
          return null;
      }
    });

    render(<App />);
    await screen.findByTestId("app-version");

    fireEvent.click(screen.getByRole("button", { name: "スキャン" }));
    await screen.findByText("AA:BB:CC:DD:EE:01");
    fireEvent.click(screen.getByRole("button", { name: "接続する" }));
    await screen.findByText("v2.01 (0xC9)");

    // Select P3 (slot index 2) on Macros screen and edit M1 name without writing macro yet.
    openView("マクロ");
    fireEvent.click(screen.getByRole("button", { name: /P3: Gamma/ }));
    const macroNameInput = screen.getByLabelText("マクロ名（最大 16 文字）") as HTMLInputElement;
    fireEvent.change(macroNameInput, { target: { value: "編集途中コンボ" } });
    expect(macroNameInput.value).toBe("編集途中コンボ");

    // Go to Settings (still on P3) and trigger config write for P3.
    openView("設定");
    expect(screen.getByText("プロファイル 3 — Gamma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "プロファイルを書き込む" }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "ble_write_config",
        expect.objectContaining({ req: expect.objectContaining({ slot: 2 }) }),
      );
    });

    // activeSlotIndex must stay on P3 (not forced back to curSlot=0),
    // and unsaved macro edit on P3 must still be intact.
    expect(screen.getByText("プロファイル 3 — Gamma")).toBeInTheDocument();
    openView("マクロ");
    expect((screen.getByLabelText("マクロ名（最大 16 文字）") as HTMLInputElement).value).toBe(
      "編集途中コンボ",
    );
  });
});
