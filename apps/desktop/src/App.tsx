import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, Dialog, Toast, type StickLedStyle, type ToastTone } from "./components";
import { RGB_PREVIEW_COLORS } from "./design/tokens";
import {
  countProfileChanges,
  effectiveProfileLed,
  slotSummaryToUiProfile,
  type UiMacro,
  type UiProfile,
} from "./data/controller";
import {
  createDemoProfiles,
  DEMO_CONNECTION,
  INITIAL_DEMO_LOGS,
  INITIAL_DEMO_MACRO_LIBRARY,
  type MacroLibraryItem,
} from "./data/demo-state";
import { getAppInfo, type AppInfo } from "./lib/app-info";
import {
  bleConnect,
  bleDisconnect,
  bleReadState,
  bleScan,
  bleStartInputMonitor,
  bleStopInputMonitor,
  listenInputReport,
} from "./lib/ble";
import type {
  BleScanDevice,
  ConnectionInfo,
  DeviceStateDto,
  InputReportEvent,
  LogEntryDto,
  TransportKind,
} from "./lib/connection";
import { CurrentValuesScreen } from "./screens/CurrentValuesScreen";
import { DevicesScreen } from "./screens/DevicesScreen";
import { InputMonitorScreen } from "./screens/InputMonitorScreen";
import { LogsScreen } from "./screens/LogsScreen";
import { MacrosScreen } from "./screens/MacrosScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { SafetyRail } from "./shell/SafetyRail";
import { SideNav } from "./shell/SideNav";
import { TopBar } from "./shell/TopBar";
import type { ViewId } from "./shell/views";

interface ToastState {
  tone: ToastTone;
  title: string;
  meta?: string;
}

function nowTimeStr(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function cloneProfiles(list: readonly UiProfile[]): UiProfile[] {
  return list.map((p) => ({
    ...p,
    buttons: { ...p.buttons },
    sticks: { ...p.sticks },
    triggers: { ...p.triggers },
    rumble: { ...p.rumble },
    led: {
      ...p.led,
      selectedLedIndices: [...p.led.selectedLedIndices],
      colors24: [...p.led.colors24],
    },
    macros: p.macros.map((m) => ({
      ...m,
      steps: m.steps.map((s) => ({ ...s, keys: [...s.keys] })),
    })),
  }));
}

export function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [ipcError, setIpcError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ViewId>("devices");
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [transport, setTransport] = useState<TransportKind>("ble");
  const [demoConnected, setDemoConnected] = useState(true);

  const [connection, setConnection] = useState<ConnectionInfo | null>(null);
  const [scanDevices, setScanDevices] = useState<BleScanDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [connectingAddress, setConnectingAddress] = useState<string | null>(null);
  const [readingState, setReadingState] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deviceState, setDeviceState] = useState<DeviceStateDto | null>(null);

  const [monitoring, setMonitoring] = useState(false);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [liveReport, setLiveReport] = useState<InputReportEvent | null>(null);
  const monitoringRef = useRef(false);
  monitoringRef.current = monitoring;

  const [profiles, setProfiles] = useState<UiProfile[]>(() => createDemoProfiles());
  const [savedProfiles, setSavedProfiles] = useState<UiProfile[]>(() => createDemoProfiles());
  const [activeSlotIndex, setActiveSlotIndex] = useState(0);
  const [curSlot, setCurSlot] = useState(0);

  const [macroLibrary, setMacroLibrary] = useState<MacroLibraryItem[]>(INITIAL_DEMO_MACRO_LIBRARY);
  const [uiLogs, setUiLogs] = useState<LogEntryDto[]>(INITIAL_DEMO_LOGS);

  const appendUiLog = useCallback((level: string, message: string) => {
    setUiLogs((prev) => [{ time: nowTimeStr(), level, message }, ...prev].slice(0, 80));
  }, []);

  const notify = useCallback((tone: ToastTone, title: string, meta?: string) => {
    setToast({ tone, title, meta });
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAppInfo()
      .then((info) => {
        if (!cancelled) {
          setAppInfo(info);
          setIpcError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIpcError(
            "Tauri ランタイム外で実行しています。プレビュー用サンプルデータで表示しています。",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (monitoringRef.current) {
        bleStopInputMonitor().catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    if (!monitoring || ipcError !== null) {
      return;
    }
    let unlistenFn: (() => void) | null = null;
    let active = true;

    listenInputReport((report) => {
      if (active) {
        setLiveReport(report);
      }
    })
      .then((unlisten) => {
        if (active) {
          unlistenFn = unlisten;
        } else {
          unlisten();
        }
      })
      .catch((err) => {
        if (active) {
          setMonitorError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      active = false;
      if (unlistenFn !== null) {
        unlistenFn();
      }
    };
  }, [monitoring, ipcError]);

  const isPreview = ipcError !== null;
  const effectiveConnection = isPreview && demoConnected ? DEMO_CONNECTION : connection;
  const isConnected = effectiveConnection !== null;

  const applyDeviceState = useCallback((state: DeviceStateDto) => {
    setDeviceState(state);
    if (state.slots.length > 0) {
      const mapped = state.slots.map(slotSummaryToUiProfile);
      setProfiles(mapped);
      setSavedProfiles(cloneProfiles(mapped));
      const nextCur = state.config.curSlot !== null && state.config.curSlot >= 1 && state.config.curSlot <= 3
        ? state.config.curSlot - 1
        : 0;
      setCurSlot(nextCur);
      setActiveSlotIndex(nextCur);
    }
  }, []);

  const handleScan = useCallback(async () => {
    if (isPreview) return;
    setScanning(true);
    setActionError(null);
    try {
      const devices = await bleScan();
      setScanDevices(devices);
      appendUiLog("info", `BLE スキャン完了: ${devices.length} 台を検出`);
      notify("success", `BLE スキャン完了 (${devices.length} 台)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setActionError(msg);
      appendUiLog("error", `BLE スキャン失敗: ${msg}`);
      notify("danger", "BLE スキャンに失敗しました", msg);
    } finally {
      setScanning(false);
    }
  }, [isPreview, appendUiLog, notify]);

  const handleReadState = useCallback(async () => {
    if (isPreview) return;
    setReadingState(true);
    setActionError(null);
    try {
      const state = await bleReadState();
      applyDeviceState(state);
      appendUiLog("info", `2768 B 設定とバージョン (${state.version.formatted}) を読み込みました`);
      notify("success", "コントローラ状態を読み込みました", state.version.formatted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setActionError(msg);
      appendUiLog("error", `状態読み出し失敗: ${msg}`);
      notify("danger", "状態の読み込みに失敗しました", msg);
    } finally {
      setReadingState(false);
    }
  }, [isPreview, applyDeviceState, appendUiLog, notify]);

  const handleConnect = useCallback(
    async (address: string) => {
      if (isPreview) return;
      setConnectingAddress(address);
      setActionError(null);
      try {
        const info = await bleConnect(address);
        setConnection(info);
        appendUiLog("info", `${info.name} (${info.address}, MTU ${info.mtu}) に接続しました`);
        notify("success", `${info.name} に接続しました`, `MTU ${info.mtu}`);
        setReadingState(true);
        try {
          const state = await bleReadState();
          applyDeviceState(state);
        } finally {
          setReadingState(false);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setActionError(msg);
        appendUiLog("error", `接続失敗 (${address}): ${msg}`);
        notify("danger", "BLE 接続に失敗しました", msg);
      } finally {
        setConnectingAddress(null);
      }
    },
    [isPreview, applyDeviceState, appendUiLog, notify],
  );

  const handleDisconnect = useCallback(async () => {
    if (isPreview) {
      setDemoConnected(false);
      setMonitoring(false);
      return;
    }
    setActionError(null);
    try {
      await bleStopInputMonitor().catch(() => undefined);
      setMonitoring(false);
      setLiveReport(null);
      await bleDisconnect();
      setConnection(null);
      setDeviceState(null);
      appendUiLog("info", "BLE セッションを切断しました");
      notify("warning", "コントローラを切断しました");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setActionError(msg);
      appendUiLog("error", `切断失敗: ${msg}`);
      notify("danger", "切断に失敗しました", msg);
    }
  }, [isPreview, appendUiLog, notify]);

  const handleStartMonitor = useCallback(async () => {
    setMonitorError(null);
    if (isPreview) {
      setMonitoring(true);
      return;
    }
    try {
      await bleStartInputMonitor();
      setMonitoring(true);
      appendUiLog("info", "入力モニターを開始しました (20 ms)");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMonitorError(msg);
      appendUiLog("error", `入力モニター開始失敗: ${msg}`);
    }
  }, [isPreview, appendUiLog]);

  const handleStopMonitor = useCallback(async () => {
    setMonitorError(null);
    if (isPreview) {
      setMonitoring(false);
      return;
    }
    try {
      await bleStopInputMonitor();
      setMonitoring(false);
      appendUiLog("info", "入力モニターを停止しました");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMonitorError(msg);
      appendUiLog("error", `入力モニター停止失敗: ${msg}`);
    }
  }, [isPreview, appendUiLog]);

  const handleUpdateProfile = useCallback(
    (idx: number, updater: (prev: UiProfile) => UiProfile) => {
      setProfiles((prev) => prev.map((p, i) => (i === idx ? updater(p) : p)));
    },
    [],
  );

  const handleSaveToLibrary = useCallback((macro: UiMacro) => {
    setMacroLibrary((prev) => [
      {
        id: `lib-${Date.now()}`,
        name: macro.name,
        cycles: macro.cycles,
        intervalMs: macro.intervalMs,
        steps: macro.steps.map((s) => ({ ...s, keys: [...s.keys] })),
      },
      ...prev,
    ]);
  }, []);

  const handleDeleteFromLibrary = useCallback((id: string) => {
    setMacroLibrary((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const previewChangesCount = useMemo(() => {
    return profiles.reduce((acc, p, idx) => {
      const saved = savedProfiles[idx];
      return saved ? acc + countProfileChanges(p, saved) : acc;
    }, 0);
  }, [profiles, savedProfiles]);

  const activeProfile = profiles[activeSlotIndex] ?? profiles[0];
  const ledStyle: StickLedStyle = activeProfile
    ? effectiveProfileLed(activeProfile)
    : { mode: "off", color: RGB_PREVIEW_COLORS.mutedRing };
  const batteryRaw = liveReport?.battery ?? (isPreview && demoConnected ? 0x64 : null);

  const combinedLogs = useMemo(() => {
    const rustLogs = deviceState?.logs ?? [];
    return [...rustLogs, ...uiLogs];
  }, [deviceState, uiLogs]);

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-surface text-on-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-primary focus:bg-surface-lowest focus:px-4 focus:py-2 focus:text-ui focus:text-on-surface"
      >
        本文へスキップ
      </a>

      <TopBar
        appInfo={appInfo}
        connected={isConnected}
        transport={transport}
        isDemoPreview={isPreview}
      />

      <div className="flex min-h-0 flex-1">
        <SideNav
          activeView={activeView}
          onSelect={setActiveView}
          onOpenLicenses={() => setLicensesOpen(true)}
          connection={effectiveConnection}
          transport={transport}
          activeSlotIndex={activeSlotIndex}
          activeSlotName={activeProfile?.name}
          activeSlotFlag={activeProfile?.slotFlag}
          ledStyle={ledStyle}
          batteryRaw={batteryRaw}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto rail:flex-row rail:overflow-hidden">
          <main
            id="main-content"
            tabIndex={-1}
            className="min-w-0 flex-1 px-6 py-6 focus-visible:outline-hidden rail:overflow-y-auto"
          >
            <div className="max-w-content wide:mx-auto">
              {activeView === "devices" && (
                <DevicesScreen
                  ipcError={ipcError}
                  connection={effectiveConnection}
                  transport={transport}
                  onChangeTransport={setTransport}
                  demoConnected={demoConnected}
                  onToggleDemoConnected={setDemoConnected}
                  scanDevices={scanDevices}
                  scanning={scanning}
                  connectingAddress={connectingAddress}
                  readingState={readingState}
                  actionError={actionError}
                  deviceState={deviceState}
                  batteryRaw={batteryRaw}
                  onScan={handleScan}
                  onConnect={handleConnect}
                  onDisconnect={handleDisconnect}
                  onReadState={handleReadState}
                />
              )}

              {activeView === "monitor" && (
                <InputMonitorScreen
                  connected={isConnected}
                  isDemoPreview={isPreview}
                  transport={transport}
                  monitoring={monitoring}
                  monitorError={monitorError}
                  liveReport={liveReport}
                  ledStyle={ledStyle}
                  activeSlotIndex={activeSlotIndex}
                  onStartMonitor={handleStartMonitor}
                  onStopMonitor={handleStopMonitor}
                />
              )}

              {activeView === "current" && (
                <CurrentValuesScreen
                  connected={isConnected}
                  isDemoPreview={isPreview}
                  deviceState={deviceState}
                  profiles={profiles}
                  activeSlotIndex={activeSlotIndex}
                  curSlot={curSlot}
                  readingState={readingState}
                  onSelectSlot={setActiveSlotIndex}
                  onReadState={handleReadState}
                  onOpenDevices={() => setActiveView("devices")}
                />
              )}

              {activeView === "settings" && (
                <SettingsScreen
                  profiles={profiles}
                  activeSlotIndex={activeSlotIndex}
                  curSlot={curSlot}
                  onSelectSlot={setActiveSlotIndex}
                  onUpdateProfile={handleUpdateProfile}
                  onCycleProfile={() => setCurSlot((prev) => (prev + 1) % 3)}
                  onOpenMacros={() => setActiveView("macros")}
                />
              )}

              {activeView === "macros" && (
                <MacrosScreen
                  profiles={profiles}
                  activeSlotIndex={activeSlotIndex}
                  onSelectSlot={setActiveSlotIndex}
                  onUpdateProfile={handleUpdateProfile}
                  library={macroLibrary}
                  onSaveToLibrary={handleSaveToLibrary}
                  onDeleteFromLibrary={handleDeleteFromLibrary}
                  onNotify={notify}
                />
              )}

              {activeView === "logs" && (
                <LogsScreen transport={transport} logs={combinedLogs} />
              )}
            </div>
          </main>

          <aside
            aria-label="書き込み前の確認"
            className="shrink-0 border-t border-surface-highest bg-surface-low px-6 py-6 rail:w-rail rail:overflow-y-auto rail:border-t-0 rail:border-l"
          >
            <SafetyRail
              previewChangesCount={previewChangesCount}
              connected={isConnected}
              crcValid={deviceState ? deviceState.config.crcValid : null}
            />
          </aside>
        </div>
      </div>

      {toast !== null && (
        <div className="pointer-events-none fixed right-6 bottom-6 z-40">
          <Toast
            tone={toast.tone}
            title={toast.title}
            meta={toast.meta}
            onClose={() => setToast(null)}
          />
        </div>
      )}

      <Dialog
        open={licensesOpen}
        onClose={() => setLicensesOpen(false)}
        title="ライセンス"
        footer={<Button onClick={() => setLicensesOpen(false)}>閉じる</Button>}
      >
        <p>Padbench のライセンスは MIT または Apache-2.0（デュアルライセンス）です。</p>
        <p className="mt-2">
          依存クレートとフォントのライセンス全文の表示はパッケージング段階で追加します（egui 版と同水準）。
        </p>
        <p className="mt-2">
          現在は OS 標準フォントおよびシステム等幅フォントで表示しています。
        </p>
        <p className="mt-3 font-mono text-meta text-on-surface-variant">MIT OR Apache-2.0</p>
      </Dialog>
    </div>
  );
}

export default App;
