import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { createDemoProfiles, INITIAL_DEMO_LOGS, INITIAL_DEMO_MACRO_LIBRARY } from "../data/demo-state";
import { CurrentValuesScreen } from "./CurrentValuesScreen";
import { DevicesScreen } from "./DevicesScreen";
import { InputMonitorScreen } from "./InputMonitorScreen";
import { LogsScreen } from "./LogsScreen";
import { MacrosScreen } from "./MacrosScreen";
import { SettingsScreen } from "./SettingsScreen";

describe("M3 移植画面", () => {
  it("DevicesScreen は USB 有線時にバッテリー行を隠し、USB 限定 OTA を案内する", () => {
    render(
      <DevicesScreen
        ipcError="preview"
        connection={null}
        transport="usb"
        onChangeTransport={vi.fn()}
        demoConnected={true}
        onToggleDemoConnected={vi.fn()}
        scanDevices={[]}
        scanning={false}
        connectingAddress={null}
        readingState={false}
        actionError={null}
        deviceState={null}
        batteryRaw={88}
        onScan={vi.fn()}
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
        onReadState={vi.fn()}
      />,
    );

    const table = screen.getByRole("table", { name: "接続情報" });
    expect(within(table).queryByText("バッテリー生値 (+0x0A)")).toBeNull();
    expect(within(table).getByText("cmd=0x0006 / subcmd=0x0123")).toBeInTheDocument();
    expect(
      screen.getByText(/USB 有線時はバッテリー表示を非表示にします。/),
    ).toBeInTheDocument();
  });

  it("SettingsScreen はジャイロなしの公式 6 タブを表示し、リマップ・RGB 切替ができる", () => {
    function Harness() {
      const [profiles, setProfiles] = useState(() => createDemoProfiles());
      return (
        <SettingsScreen
          profiles={profiles}
          activeSlotIndex={0}
          curSlot={0}
          onSelectSlot={vi.fn()}
          onUpdateProfile={(idx, updater) =>
            setProfiles((prev) => prev.map((p, i) => (i === idx ? updater(p) : p)))
          }
          onCycleProfile={vi.fn()}
          onOpenMacros={vi.fn()}
        />
      );
    }

    render(<Harness />);
    const tablist = screen.getByRole("tablist");
    expect(within(tablist).getAllByRole("tab")).toHaveLength(6);
    expect(within(tablist).queryByRole("tab", { name: "ジャイロ" })).toBeNull();
    expect(screen.getByText("0x600F 公式 UI 非搭載: ジャイロ")).toBeInTheDocument();

    fireEvent.click(within(tablist).getByRole("tab", { name: "RGB" }));
    expect(screen.getByText(/ライトトレース/)).toBeInTheDocument();
    const customBtn = screen.getByRole("button", { name: "カスタム (24 LED)" });
    expect(customBtn).toBeInTheDocument();
    fireEvent.click(customBtn);
    expect(screen.getByText("LED 1〜12")).toBeInTheDocument();
    expect(screen.getByText("LED 13〜24")).toBeInTheDocument();
  });

  it("MacrosScreen は均一間隔 30 ms を全ステップ適用でき、共有ダイアログを開ける", () => {
    const notify = vi.fn();
    function Harness() {
      const [profiles, setProfiles] = useState(() => createDemoProfiles());
      return (
        <MacrosScreen
          profiles={profiles}
          activeSlotIndex={0}
          onSelectSlot={vi.fn()}
          onUpdateProfile={(idx, updater) =>
            setProfiles((prev) => prev.map((p, i) => (i === idx ? updater(p) : p)))
          }
          library={INITIAL_DEMO_MACRO_LIBRARY}
          onSaveToLibrary={vi.fn()}
          onDeleteFromLibrary={vi.fn()}
          onNotify={notify}
        />
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "全ステップへ適用" }));
    expect(notify).toHaveBeenCalledWith("success", expect.stringContaining("30 ms"));

    fireEvent.click(screen.getByRole("button", { name: /共有・JSON\/TOML/ }));
    const dialog = screen.getByRole("dialog", { name: /共有・インポート/ });
    const out = within(dialog).getByLabelText("出力されたマクロデータ") as HTMLTextAreaElement;
    expect(out.value).toContain("PADBENCH-M1:");
  });

  it("LogsScreen は 2026-11-29 確定 USB 2 セクション ファームウェア更新手順を表示する", () => {
    render(<LogsScreen transport="usb" logs={INITIAL_DEMO_LOGS} />);
    expect(screen.getByText(/USB 有線限定 2 セクション ファームウェア更新シーケンス/)).toBeInTheDocument();
    expect(screen.getByText(/Section 0 補助書き込み \(0x6010 @ 0x40004000\)/)).toBeInTheDocument();
    expect(screen.getByText(/バージョン書き込み \(0x00C4 WriteVersion 8 B\)/)).toBeInTheDocument();
  });

  it("DevicesScreen はバックアップ復元押下時のみ確認ダイアログを表示する", () => {
    const onRestoreBackup = vi.fn();
    render(
      <DevicesScreen
        ipcError={null}
        connection={{ name: "80ND", address: "AA:BB:CC:DD:EE:01", mtu: 200 }}
        transport="ble"
        onChangeTransport={vi.fn()}
        demoConnected={false}
        onToggleDemoConnected={vi.fn()}
        scanDevices={[]}
        scanning={false}
        connectingAddress={null}
        readingState={false}
        actionError={null}
        deviceState={null}
        batteryRaw={null}
        backups={[
          {
            backupId: "20261129-120000_000",
            createdAt: "2026-11-29T12:00:00Z",
            sizeBytes: 2768,
            macroCount: 1,
            summary: "v2.00 / P1:Action / マクロ 1 件",
          },
        ]}
        onScan={vi.fn()}
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
        onReadState={vi.fn()}
        onRefreshBackups={vi.fn()}
        onRestoreBackup={onRestoreBackup}
      />,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "復元する" }));
    const dialog = screen.getByRole("dialog", { name: "バックアップから復元" });
    expect(dialog).toBeInTheDocument();
    expect(onRestoreBackup).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "復元を実行" }));
    expect(onRestoreBackup).toHaveBeenCalledWith("20261129-120000_000");
  });

  it("InputMonitorScreen は実機接続済みで liveReport=null の間は見本値を出さずニュートラル表示にする", () => {
    render(
      <InputMonitorScreen
        connected={true}
        isDemoPreview={false}
        transport="ble"
        monitoring={false}
        monitorError={null}
        liveReport={null}
        ledStyle={{ mode: "off", color: "#C5C6D0" }}
        activeSlotIndex={0}
        onStartMonitor={vi.fn()}
        onStopMonitor={vi.fn()}
      />,
    );

    expect(screen.getByText("実機待機中（ニュートラル）")).toBeInTheDocument();
    expect(screen.queryByText("見本の値です")).toBeNull();
    expect(screen.getAllByText("生値 (127, 127)")).toHaveLength(2);
    expect(screen.getByText("なし")).toBeInTheDocument();
  });

  it("CurrentValuesScreen は接続済みで deviceState=null のときにデモ値へフォールバックしない", () => {
    render(
      <CurrentValuesScreen
        connected={true}
        isDemoPreview={false}
        deviceState={null}
        profiles={createDemoProfiles()}
        activeSlotIndex={0}
        curSlot={0}
        readingState={false}
        onSelectSlot={vi.fn()}
        onReadState={vi.fn()}
        onOpenDevices={vi.fn()}
      />,
    );

    expect(screen.getByText("コントローラの設定データをまだ読み込めていません。")).toBeInTheDocument();
    expect(screen.queryByText(/v2\.00/)).toBeNull();
  });

  it("MacrosScreen は記録中に書込ボタンを無効化し、空枠では未対応バナーを出す", () => {
    const profiles = createDemoProfiles();
    profiles[0]!.macros[2]!.maxStepsFromDevice = 0;

    const { rerender } = render(
      <MacrosScreen
        connected={true}
        isDemoPreview={false}
        hasDeviceState={true}
        recording={true}
        recordingStatus={{ recording: true, steps: 5, totalMs: 140 }}
        profiles={profiles}
        activeSlotIndex={0}
        onSelectSlot={vi.fn()}
        onUpdateProfile={vi.fn()}
        library={INITIAL_DEMO_MACRO_LIBRARY}
        onSaveToLibrary={vi.fn()}
        onDeleteFromLibrary={vi.fn()}
        onNotify={vi.fn()}
        onStartRecording={vi.fn()}
        onStopRecording={vi.fn()}
        onWriteMacro={vi.fn()}
      />,
    );

    expect(screen.getByText("記録中: 5 ステップ / 140 ms")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "コントローラへ書き込む" })).toBeDisabled();

    rerender(
      <MacrosScreen
        connected={true}
        isDemoPreview={false}
        hasDeviceState={true}
        recording={false}
        profiles={profiles}
        activeSlotIndex={0}
        onSelectSlot={vi.fn()}
        onUpdateProfile={vi.fn()}
        library={INITIAL_DEMO_MACRO_LIBRARY}
        onSaveToLibrary={vi.fn()}
        onDeleteFromLibrary={vi.fn()}
        onNotify={vi.fn()}
        onStartRecording={vi.fn()}
        onStopRecording={vi.fn()}
        onWriteMacro={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /M3/ }));
    expect(screen.getByText("空枠への新規作成は未対応です")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "コントローラへ書き込む" })).toBeDisabled();
  });
});
