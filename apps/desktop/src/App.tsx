import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, Dialog, Toast, type StickLedStyle, type ToastTone } from "./components";
import { RGB_PREVIEW_COLORS } from "./design/tokens";
import {
  buildConfigWriteRequest,
  countProfileChanges,
  effectiveProfileLed,
  macroStepDtosToUi,
  mergeWrittenConfigSection,
  slotSummaryToUiProfile,
  uiMacroToExportRequest,
  uiMacroToWriteRequest,
  type ConfigWriteSection,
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
  bleListBackups,
  bleReadState,
  bleRestoreBackup,
  bleScan,
  bleStartInputMonitor,
  bleStartMacroRecording,
  bleStopInputMonitor,
  bleStopMacroRecording,
  bleSwitchProfile,
  bleWriteConfig,
  bleWriteMacro,
  listenBleDisconnected,
  listenInputReport,
  listenRecordingStatus,
  macroExportFormat,
  macroParseImport,
} from "./lib/ble";
import type {
  BackupEntryDto,
  BleScanDevice,
  ConnectionInfo,
  DeviceStateDto,
  InputReportEvent,
  LogEntryDto,
  MacroImportDto,
  RecordingStatusEvent,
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

function cloneMacro(m: UiMacro): UiMacro {
  return {
    ...m,
    steps: m.steps.map((s) => ({ ...s, keys: [...s.keys] })),
  };
}

function normalizeCurSlot(state: DeviceStateDto): number | null {
  return state.config.curSlot !== null &&
    state.config.curSlot >= 0 &&
    state.config.curSlot <= 2
    ? state.config.curSlot
    : null;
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
    macros: p.macros.map(cloneMacro),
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

  const [writing, setWriting] = useState(false);
  const [switchingSlot, setSwitchingSlot] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState<RecordingStatusEvent | null>(null);
  const [backups, setBackups] = useState<BackupEntryDto[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoringBackupId, setRestoringBackupId] = useState<string | null>(null);

  const [monitoring, setMonitoring] = useState(false);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [liveReport, setLiveReport] = useState<InputReportEvent | null>(null);
  const monitoringRef = useRef(false);
  monitoringRef.current = monitoring;

  const [profiles, setProfiles] = useState<UiProfile[]>(() => createDemoProfiles());
  const [savedProfiles, setSavedProfiles] = useState<UiProfile[]>(() => createDemoProfiles());
  const [activeSlotIndex, setActiveSlotIndex] = useState(0);
  const [curSlot, setCurSlot] = useState<number | null>(0);
  const [curSlotRaw, setCurSlotRaw] = useState<number>(0);

  const [macroLibrary, setMacroLibrary] = useState<MacroLibraryItem[]>(INITIAL_DEMO_MACRO_LIBRARY);
  const [uiLogs, setUiLogs] = useState<LogEntryDto[]>(INITIAL_DEMO_LOGS);

  const appendUiLog = useCallback((level: string, message: string) => {
    setUiLogs((prev) => [{ time: nowTimeStr(), level, message }, ...prev].slice(0, 80));
  }, []);

  const notify = useCallback((tone: ToastTone, title: string, meta?: string) => {
    setToast({ tone, title, meta });
  }, []);

  const handleCloseToast = useCallback(() => {
    setToast(null);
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

  useEffect(() => {
    if (connection === null || ipcError !== null) {
      return;
    }
    let unlistenRec: (() => void) | null = null;
    let unlistenDisc: (() => void) | null = null;
    let active = true;

    listenRecordingStatus((status) => {
      if (!active) return;
      setRecording(status.recording);
      setRecordingStatus(status.recording ? status : null);
    })
      .then((unlisten) => {
        if (active) unlistenRec = unlisten;
        else unlisten();
      })
      .catch(() => undefined);

    listenBleDisconnected((payload) => {
      if (!active) return;
      setConnection(null);
      setDeviceState(null);
      setMonitoring(false);
      setRecording(false);
      setRecordingStatus(null);
      setLiveReport(null);
      setBackups([]);
      appendUiLog("warn", `BLE 接続が切断されました: ${payload.reason}`);
      notify("danger", "BLE 接続が切断されました", payload.reason);
    })
      .then((unlisten) => {
        if (active) unlistenDisc = unlisten;
        else unlisten();
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (unlistenRec !== null) unlistenRec();
      if (unlistenDisc !== null) unlistenDisc();
    };
  }, [connection, ipcError, appendUiLog, notify]);

  const isPreview = ipcError !== null;
  const effectiveConnection = isPreview && demoConnected ? DEMO_CONNECTION : connection;
  const isConnected = effectiveConnection !== null;

  const applyDeviceState = useCallback((state: DeviceStateDto) => {
    setDeviceState(state);
    const nextCur = normalizeCurSlot(state);
    setCurSlot(nextCur);
    setCurSlotRaw(state.config.curSlotRaw);
    if (state.slots.length > 0) {
      const mapped = state.slots.map(slotSummaryToUiProfile);
      setProfiles(mapped);
      setSavedProfiles(cloneProfiles(mapped));
      setActiveSlotIndex(nextCur !== null ? nextCur : 0);
    }
  }, []);

  const applyConfigWriteState = useCallback(
    (state: DeviceStateDto, slotIndex: number, section: ConfigWriteSection) => {
      setDeviceState(state);
      setCurSlot(normalizeCurSlot(state));
      setCurSlotRaw(state.config.curSlotRaw);
      const slotDto = state.slots[slotIndex];
      if (!slotDto) return;
      const incoming = slotSummaryToUiProfile(slotDto);
      setProfiles((prev) =>
        prev.map((p, idx) =>
          idx === slotIndex ? mergeWrittenConfigSection(p, incoming, section) : p,
        ),
      );
      setSavedProfiles((prev) =>
        prev.map((p, idx) =>
          idx === slotIndex ? mergeWrittenConfigSection(p, incoming, section) : p,
        ),
      );
    },
    [],
  );

  const applyMacroWriteState = useCallback(
    (state: DeviceStateDto, slotIndex: number, macroIndex: number) => {
      setDeviceState(state);
      setCurSlot(normalizeCurSlot(state));
      setCurSlotRaw(state.config.curSlotRaw);
      const slotDto = state.slots[slotIndex];
      if (!slotDto) return;
      const incomingMacro = slotSummaryToUiProfile(slotDto).macros[macroIndex];
      if (!incomingMacro) return;
      setProfiles((prev) =>
        prev.map((p, idx) =>
          idx === slotIndex
            ? {
                ...p,
                macros: p.macros.map((m, mIdx) =>
                  mIdx === macroIndex ? cloneMacro(incomingMacro) : m,
                ),
              }
            : p,
        ),
      );
      setSavedProfiles((prev) =>
        prev.map((p, idx) =>
          idx === slotIndex
            ? {
                ...p,
                macros: p.macros.map((m, mIdx) =>
                  mIdx === macroIndex ? cloneMacro(incomingMacro) : m,
                ),
              }
            : p,
        ),
      );
    },
    [],
  );

  const applySwitchProfileState = useCallback((state: DeviceStateDto, targetSlot: number) => {
    setDeviceState(state);
    setCurSlot(normalizeCurSlot(state));
    setCurSlotRaw(state.config.curSlotRaw);
    setActiveSlotIndex(targetSlot);
  }, []);

  const refreshBackups = useCallback(async () => {
    if (isPreview) return;
    setLoadingBackups(true);
    try {
      const list = await bleListBackups();
      setBackups(list);
    } catch {
      // Ignore listing error when directory is not initialized yet.
    } finally {
      setLoadingBackups(false);
    }
  }, [isPreview]);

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
        setDeviceState(null);
        appendUiLog("info", `${info.name} (${info.address}, MTU ${info.mtu}) に接続しました`);
        notify("success", `${info.name} に接続しました`, `MTU ${info.mtu}`);
        void refreshBackups();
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
    [isPreview, applyDeviceState, appendUiLog, notify, refreshBackups],
  );

  const handleDisconnect = useCallback(async () => {
    if (isPreview) {
      setDemoConnected(false);
      setMonitoring(false);
      setRecording(false);
      setRecordingStatus(null);
      return;
    }
    setActionError(null);
    try {
      await bleStopInputMonitor().catch(() => undefined);
      await bleDisconnect();
      appendUiLog("info", "BLE セッションを切断しました");
      notify("warning", "コントローラを切断しました");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setActionError(msg);
      appendUiLog("warn", `切断処理で警告が発生しました: ${msg}`);
      notify("warning", "切断処理がタイムアウトまたは一部未完了です", msg);
    } finally {
      setConnection(null);
      setDeviceState(null);
      setMonitoring(false);
      setRecording(false);
      setRecordingStatus(null);
      setLiveReport(null);
      setBackups([]);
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

  const handleSwitchProfile = useCallback(
    async (slotIdx: number) => {
      if (isPreview) {
        setCurSlot(slotIdx);
        setCurSlotRaw(slotIdx);
        setActiveSlotIndex(slotIdx);
        notify("success", `P${slotIdx + 1} へ切り替えました（デモ）`);
        return;
      }
      if (recording || writing) return;
      setSwitchingSlot(slotIdx);
      setActionError(null);
      try {
        const state = await bleSwitchProfile(slotIdx);
        applySwitchProfileState(state, slotIdx);
        appendUiLog("info", `プロファイルを P${slotIdx + 1} へ切り替えました (0x0015)`);
        notify("success", `プロファイル P${slotIdx + 1} へ切り替えました`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setActionError(msg);
        appendUiLog("error", `プロファイル切替失敗: ${msg}`);
        notify("danger", "プロファイル切替に失敗しました", msg);
      } finally {
        setSwitchingSlot(null);
      }
    },
    [isPreview, recording, writing, applySwitchProfileState, appendUiLog, notify],
  );

  const handleWriteConfig = useCallback(
    async (slotIndex: number, section: ConfigWriteSection) => {
      const targetProfile = profiles[slotIndex];
      if (!targetProfile) return;
      if (isPreview) {
        setSavedProfiles((prev) =>
          prev.map((p, idx) =>
            idx === slotIndex ? mergeWrittenConfigSection(p, targetProfile, section) : p,
          ),
        );
        notify("success", `P${slotIndex + 1} の変更を反映しました（デモ）`);
        return;
      }
      if (recording || writing) {
        notify("warning", "別の処理が実行中、または記録中です");
        return;
      }
      setWriting(true);
      setActionError(null);
      try {
        const req = buildConfigWriteRequest(
          slotIndex,
          targetProfile,
          savedProfiles[slotIndex],
          section,
        );
        const state = await bleWriteConfig(req);
        applyConfigWriteState(state, slotIndex, section);
        appendUiLog("info", `P${slotIndex + 1} の 2768 B 設定を書き込みました`);
        notify("success", `P${slotIndex + 1} の設定を書き込みました`);
        void refreshBackups();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setActionError(msg);
        appendUiLog("error", `設定書き込み失敗: ${msg}`);
        notify("danger", "設定の書き込みに失敗しました", msg);
      } finally {
        setWriting(false);
      }
    },
    [
      profiles,
      savedProfiles,
      isPreview,
      recording,
      writing,
      applyConfigWriteState,
      appendUiLog,
      notify,
      refreshBackups,
    ],
  );

  const handleStartMacroRecording = useCallback(async () => {
    if (isPreview) {
      setRecording(true);
      setRecordingStatus({ recording: true, steps: 0, totalMs: 0 });
      notify("success", "入力記録を開始しました（デモ）");
      return;
    }
    try {
      await bleStartMacroRecording();
      setRecording(true);
      setRecordingStatus({ recording: true, steps: 0, totalMs: 0 });
      appendUiLog("info", "マクロ入力記録を開始しました (20 ms)");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendUiLog("error", `マクロ記録開始失敗: ${msg}`);
      notify("danger", "記録を開始できませんでした", msg);
    }
  }, [isPreview, appendUiLog, notify]);

  const handleStopMacroRecording = useCallback(
    async (slotIndex: number, macroIndex: number) => {
      if (isPreview) {
        setRecording(false);
        setRecordingStatus(null);
        notify("success", "入力記録を停止しました（デモ）");
        return;
      }
      try {
        const res = await bleStopMacroRecording();
        setRecording(false);
        setRecordingStatus(null);
        if (res.steps.length === 0) {
          notify(
            "warning",
            "有効な入力が記録されませんでした",
            "ボタンやスティックを操作してから停止してください",
          );
          return;
        }
        const uiSteps = macroStepDtosToUi(res.steps);
        setProfiles((prev) =>
          prev.map((p, sIdx) =>
            sIdx === slotIndex
              ? {
                  ...p,
                  macros: p.macros.map((m, mIdx) =>
                    mIdx === macroIndex ? { ...m, steps: uiSteps } : m,
                  ),
                }
              : p,
          ),
        );
        appendUiLog(
          "info",
          `マクロ記録完了: ${res.steps.length} ステップ / ${res.totalMs} ms`,
        );
        notify(
          "success",
          `${res.steps.length} ステップ (${res.totalMs} ms) を記録しました`,
          res.quantized ? "200 ステップ上限のため軸量子化を適用しました" : undefined,
        );
      } catch (err) {
        setRecording(false);
        setRecordingStatus(null);
        const msg = err instanceof Error ? err.message : String(err);
        appendUiLog("error", `マクロ記録停止失敗: ${msg}`);
        notify("danger", "記録の停止に失敗しました", msg);
      }
    },
    [isPreview, appendUiLog, notify],
  );

  const handleWriteMacro = useCallback(
    async (slotIndex: number, macroIndex: number, macro: UiMacro) => {
      if (isPreview) {
        setSavedProfiles((prev) =>
          prev.map((p, idx) =>
            idx === slotIndex
              ? {
                  ...p,
                  macros: p.macros.map((m, mIdx) =>
                    mIdx === macroIndex ? cloneMacro(macro) : m,
                  ),
                }
              : p,
          ),
        );
        notify("success", `M${macroIndex + 1} を書き込みました（デモ）`);
        return;
      }
      if (recording || writing) return;
      setWriting(true);
      setActionError(null);
      try {
        const req = uiMacroToWriteRequest(slotIndex, macroIndex, macro);
        const state = await bleWriteMacro(req);
        applyMacroWriteState(state, slotIndex, macroIndex);
        appendUiLog("info", `P${slotIndex + 1} M${macroIndex + 1} マクロを書き込みました`);
        notify("success", `マクロ P${slotIndex + 1} M${macroIndex + 1} を書き込みました`);
        void refreshBackups();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setActionError(msg);
        appendUiLog("error", `マクロ書き込み失敗: ${msg}`);
        notify("danger", "マクロの書き込みに失敗しました", msg);
      } finally {
        setWriting(false);
      }
    },
    [isPreview, recording, writing, applyMacroWriteState, appendUiLog, notify, refreshBackups],
  );

  const handleRestoreBackup = useCallback(
    async (backupId: string) => {
      if (isPreview || recording || writing) return;
      setRestoringBackupId(backupId);
      setWriting(true);
      setActionError(null);
      try {
        const state = await bleRestoreBackup(backupId);
        applyDeviceState(state);
        appendUiLog("info", `バックアップ ${backupId} から復元しました`);
        notify("success", "バックアップから復元しました", backupId);
        void refreshBackups();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setActionError(msg);
        appendUiLog("error", `バックアップ復元失敗: ${msg}`);
        notify("danger", "バックアップの復元に失敗しました", msg);
      } finally {
        setRestoringBackupId(null);
        setWriting(false);
      }
    },
    [isPreview, recording, writing, applyDeviceState, appendUiLog, notify, refreshBackups],
  );

  const handleImportMacroText = useCallback(async (text: string): Promise<MacroImportDto> => {
    return macroParseImport(text);
  }, []);

  const handleExportMacroFormat = useCallback(
    async (format: "json" | "toml", macro: UiMacro): Promise<string> => {
      return macroExportFormat(uiMacroToExportRequest(format, macro));
    },
    [],
  );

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
    if (!isPreview && connection !== null && deviceState === null) {
      return 0;
    }
    return profiles.reduce((acc, p, idx) => {
      const saved = savedProfiles[idx];
      return saved ? acc + countProfileChanges(p, saved) : acc;
    }, 0);
  }, [profiles, savedProfiles, isPreview, connection, deviceState]);

  const hideDemoSlotInLive = !isPreview && connection !== null && deviceState === null;
  const activeProfile = profiles[activeSlotIndex] ?? profiles[0];
  const ledStyle: StickLedStyle = !hideDemoSlotInLive && activeProfile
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
          activeSlotName={hideDemoSlotInLive ? undefined : activeProfile?.name}
          activeSlotFlag={hideDemoSlotInLive ? undefined : activeProfile?.slotFlag}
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
                  backups={backups}
                  loadingBackups={loadingBackups}
                  restoringBackupId={restoringBackupId}
                  writing={writing}
                  recording={recording}
                  onScan={handleScan}
                  onConnect={handleConnect}
                  onDisconnect={handleDisconnect}
                  onReadState={handleReadState}
                  onRefreshBackups={refreshBackups}
                  onRestoreBackup={handleRestoreBackup}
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
                  curSlotRaw={curSlotRaw}
                  readingState={readingState}
                  onSelectSlot={setActiveSlotIndex}
                  onReadState={handleReadState}
                  onOpenDevices={() => setActiveView("devices")}
                />
              )}

              {activeView === "settings" && (
                <SettingsScreen
                  connected={isConnected}
                  isDemoPreview={isPreview}
                  hasDeviceState={deviceState !== null}
                  readingState={readingState}
                  writing={writing}
                  switchingSlot={switchingSlot}
                  recording={recording}
                  profiles={profiles}
                  activeSlotIndex={activeSlotIndex}
                  curSlot={curSlot}
                  onSelectSlot={setActiveSlotIndex}
                  onUpdateProfile={handleUpdateProfile}
                  onCycleProfile={() => handleSwitchProfile(curSlot === null ? 0 : (curSlot + 1) % 3)}
                  onOpenMacros={() => setActiveView("macros")}
                  onSwitchProfile={handleSwitchProfile}
                  onWriteConfig={handleWriteConfig}
                  onReadState={handleReadState}
                />
              )}

              {activeView === "macros" && (
                <MacrosScreen
                  connected={isConnected}
                  isDemoPreview={isPreview}
                  hasDeviceState={deviceState !== null}
                  readingState={readingState}
                  writing={writing}
                  recording={recording}
                  recordingStatus={recordingStatus}
                  profiles={profiles}
                  activeSlotIndex={activeSlotIndex}
                  onSelectSlot={setActiveSlotIndex}
                  onUpdateProfile={handleUpdateProfile}
                  library={macroLibrary}
                  onSaveToLibrary={handleSaveToLibrary}
                  onDeleteFromLibrary={handleDeleteFromLibrary}
                  onNotify={notify}
                  onStartRecording={handleStartMacroRecording}
                  onStopRecording={handleStopMacroRecording}
                  onWriteMacro={handleWriteMacro}
                  onImportMacroText={handleImportMacroText}
                  onExportMacroFormat={handleExportMacroFormat}
                  onReadState={handleReadState}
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
              isDemoPreview={isPreview}
              crcValid={deviceState ? deviceState.config.crcValid : null}
              writing={writing}
              recording={recording}
              backupsCount={backups.length}
              onWriteActiveProfile={() => handleWriteConfig(activeSlotIndex, "all")}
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
            onClose={handleCloseToast}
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
