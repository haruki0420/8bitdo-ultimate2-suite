import { useState } from "react";

import {
  Banner,
  Button,
  ControllerSchematicSvg,
  type StickLedStyle,
} from "../components";
import { COLORS } from "../design/tokens";
import {
  formatSigned,
  formatTrigger,
  normalizeStick,
  normalizeTrigger,
  screenOffset,
  type StickVector,
} from "../input/input-report";
import type { InputReportEvent, TransportKind } from "../lib/connection";

const PAD_SIZE = 160;
const PAD_RADIUS = 72;
const STICK_DOT_RADIUS = 64;
const DOT_RADIUS = 4;
const TRAIL_STEPS = [0.4, 0.6, 0.8] as const;
const TRAIL_OPACITY = [0.22, 0.4, 0.65] as const;

const SAMPLE_BUTTONS = ["A", "L1", "P1", "P4"] as const;
const SAMPLE_LEFT = normalizeStick(180, 88);
const SAMPLE_RIGHT = normalizeStick(117, 140);
const SAMPLE_TRIG_L = normalizeTrigger(158);
const SAMPLE_TRIG_R = normalizeTrigger(31);

function StickPad({
  label,
  vector,
  rawX,
  rawY,
}: {
  label: string;
  vector: StickVector;
  rawX: number;
  rawY: number;
}) {
  const center = PAD_SIZE / 2;
  const dot = screenOffset(vector, STICK_DOT_RADIUS);
  const points = TRAIL_STEPS.map((step) =>
    screenOffset({ x: vector.x * step, y: vector.y * step }, STICK_DOT_RADIUS),
  ).map((point) => ({ x: center + point.x, y: center + point.y }));

  return (
    <figure
      data-testid="stick-pad"
      className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-stage-border bg-stage-well p-4"
    >
      <svg viewBox={`0 0 ${PAD_SIZE} ${PAD_SIZE}`} aria-hidden="true" className="block size-36">
        <circle
          cx={center}
          cy={center}
          r={PAD_RADIUS}
          strokeWidth={1.2}
          fill="var(--md-stage-surface)"
          stroke="var(--md-stage-border)"
        />
        <path
          d={`M${center - PAD_RADIUS} ${center}H${center + PAD_RADIUS}M${center} ${center - PAD_RADIUS}V${center + PAD_RADIUS}`}
          strokeWidth={1}
          stroke="var(--md-stage-border)"
        />
        {points.map((point, index) => {
          const previous = index === 0 ? { x: center, y: center } : points[index - 1];
          const opacity = TRAIL_OPACITY[index] ?? 0.5;
          return (
            <line
              key={`trail-${String(index)}`}
              x1={previous?.x ?? center}
              y1={previous?.y ?? center}
              x2={point.x}
              y2={point.y}
              strokeWidth={1.5}
              strokeOpacity={opacity}
              strokeLinecap="round"
              stroke="var(--md-stage-live)"
            />
          );
        })}
        <circle
          cx={center + dot.x}
          cy={center + dot.y}
          r={DOT_RADIUS}
          fill="var(--md-stage-live)"
        />
      </svg>
      <figcaption className="font-mono text-micro tracking-meta text-stage-muted">
        {label}
      </figcaption>
      <p className="font-mono text-meta whitespace-nowrap text-stage-on-surface">
        X {formatSigned(vector.x)}
        <span className="px-1 text-stage-muted">/</span>
        Y {formatSigned(vector.y)}
      </p>
      <p className="font-mono text-micro text-stage-muted">
        生値 ({rawX}, {rawY})
      </p>
    </figure>
  );
}

function TriggerBar({ label, value, raw }: { label: string; value: number; raw: number }) {
  return (
    <div className="flex items-center gap-3">
      <dt className="w-8 font-mono text-micro font-semibold text-stage-muted">{label}</dt>
      <dd className="flex flex-1 items-center gap-3">
        <span className="flex h-3 flex-1 items-center overflow-hidden rounded-full bg-stage-well p-0.5">
          <span
            className="block h-2 rounded-full bg-stage-live"
            style={{ width: `${Math.round(value * 100)}%` }}
          />
        </span>
        <span className="w-20 text-right font-mono text-meta text-stage-on-surface">
          {formatTrigger(value)} ({raw})
        </span>
      </dd>
    </div>
  );
}

export interface InputMonitorScreenProps {
  connected: boolean;
  isDemoPreview: boolean;
  transport: TransportKind;
  monitoring: boolean;
  monitorError: string | null;
  liveReport: InputReportEvent | null;
  ledStyle: StickLedStyle;
  activeSlotIndex: number;
  onStartMonitor: () => void;
  onStopMonitor: () => void;
}

export function InputMonitorScreen({
  connected,
  isDemoPreview,
  transport,
  monitoring,
  monitorError,
  liveReport,
  ledStyle,
  activeSlotIndex,
  onStartMonitor,
  onStopMonitor,
}: InputMonitorScreenProps) {
  const [demoButtons, setDemoButtons] = useState<string[]>([...SAMPLE_BUTTONS]);
  const isLive = connected && !isDemoPreview && liveReport !== null;
  const isConnectedIdle = connected && !isDemoPreview && liveReport === null;

  const leftVec: StickVector = isLive
    ? { x: liveReport.leftX, y: liveReport.leftY }
    : isConnectedIdle
      ? { x: 0, y: 0 }
      : SAMPLE_LEFT;
  const rightVec: StickVector = isLive
    ? { x: liveReport.rightX, y: liveReport.rightY }
    : isConnectedIdle
      ? { x: 0, y: 0 }
      : SAMPLE_RIGHT;
  const leftRaw = isLive
    ? { x: liveReport.rawLeftX, y: liveReport.rawLeftY }
    : isConnectedIdle
      ? { x: 127, y: 127 }
      : { x: 180, y: 88 };
  const rightRaw = isLive
    ? { x: liveReport.rawRightX, y: liveReport.rawRightY }
    : isConnectedIdle
      ? { x: 127, y: 127 }
      : { x: 117, y: 140 };
  const leftTrig = isLive ? liveReport.triggerLNorm : isConnectedIdle ? 0 : SAMPLE_TRIG_L;
  const rightTrig = isLive ? liveReport.triggerRNorm : isConnectedIdle ? 0 : SAMPLE_TRIG_R;
  const leftTrigRaw = isLive ? liveReport.triggerL : isConnectedIdle ? 0 : 158;
  const rightTrigRaw = isLive ? liveReport.triggerR : isConnectedIdle ? 0 : 31;
  const pressedButtons = isLive ? liveReport.pressedButtons : isConnectedIdle ? [] : demoButtons;
  const batteryRaw = isLive ? liveReport.battery : isConnectedIdle ? null : 88;
  const showBattery = transport !== "usb" && batteryRaw !== null;

  const toggleDemoButton = (name: string) => {
    if (isLive || isConnectedIdle) return;
    setDemoButtons((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-display font-normal tracking-display text-on-surface text-balance">
            入力モニター
          </h1>
          <p className="mt-2 max-w-prose text-body text-on-surface-variant text-pretty">
            20 ms 入力レポート（cmd=0x0003）のスティック・トリガー・前面および背面 4 ボタン（PL / PR / L4 / R4）を表示します。
          </p>
        </div>

        {!isDemoPreview && (
          <div className="flex items-center gap-2">
            {monitoring ? (
              <Button variant="danger" onClick={onStopMonitor}>
                モニターを停止
              </Button>
            ) : (
              <Button
                onClick={onStartMonitor}
                disabled={!connected}
                disabledReason={!connected ? "先にデバイスへ接続してください。" : undefined}
              >
                モニターを開始
              </Button>
            )}
          </div>
        )}
      </div>

      {monitorError !== null && (
        <Banner tone="danger" title="入力モニターでエラーが発生しました。">
          {monitorError}
        </Banner>
      )}

      {isConnectedIdle && (
        <Banner tone="info" title="入力モニター待機中">
          「モニターを開始」を押すと、実機の 20 ms 入力ストリームを表示します。
        </Banner>
      )}

      {!isLive && !isConnectedIdle && (
        <Banner tone="warning" title="見本の値です">
          {isDemoPreview
            ? "デモプレビュー用の見本データです。背面ボタンチップを押すと表示を切り替えられます。"
            : "未接続のため見本データを表示しています。接続後に実機の入力へ切り替わります。"}
        </Banner>
      )}

      <section aria-labelledby="input-stage-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="input-stage-title" className="text-subheading font-medium text-on-surface">
            リアルタイムステージ
          </h2>
          <div className="flex items-center gap-3 font-mono text-micro text-on-surface-variant">
            <span>12 B / 0x0003</span>
            {isLive && <span>間引き {liveReport.droppedReports} 件</span>}
          </div>
        </div>

        <div
          data-testid="input-stage"
          className="rounded-xl border border-stage-border bg-stage-surface p-6 text-stage-on-surface"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-micro tracking-meta text-stage-muted">
              {isLive ? "実機受信中 (20 ms)" : isConnectedIdle ? "実機待機中（ニュートラル）" : "見本の値"}
            </span>
            <div className="flex items-center gap-3 font-mono text-micro text-stage-muted">
              {showBattery && <span>バッテリー生値 {batteryRaw}</span>}
              <span>{monitoring && isLive ? "ストリーム有効" : "受信待機"}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-center">
            <div className="flex flex-col items-center rounded-xl border border-stage-border bg-stage-well p-4">
              <ControllerSchematicSvg
                led={ledStyle.mode === "off" ? { mode: "single", color: COLORS["--md-primary"] } : ledStyle}
                activeProfileIndex={activeSlotIndex}
                pressedButtons={pressedButtons}
              />
              {!isLive && !isConnectedIdle && (
                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {["A", "B", "X", "Y", "L1", "R1", "P1", "P2", "P3", "P4"].map((btn) => {
                    const active = pressedButtons.includes(btn);
                    return (
                      <button
                        key={btn}
                        type="button"
                        onClick={() => toggleDemoButton(btn)}
                        className={`cursor-pointer rounded-xs px-2 py-0.5 font-mono text-micro font-semibold transition-colors ${
                          active
                            ? "bg-primary text-on-primary"
                            : "bg-stage-surface text-stage-muted hover:text-stage-on-surface"
                        }`}
                      >
                        {btn === "P1" ? "PL" : btn === "P2" ? "PR" : btn === "P3" ? "L4" : btn === "P4" ? "R4" : btn}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <StickPad
                  label="左スティック"
                  vector={leftVec}
                  rawX={leftRaw.x}
                  rawY={leftRaw.y}
                />
                <StickPad
                  label="右スティック"
                  vector={rightVec}
                  rawX={rightRaw.x}
                  rawY={rightRaw.y}
                />
              </div>

              <dl className="grid gap-3 rounded-xl border border-stage-border bg-stage-well p-4">
                <TriggerBar label="L2" value={leftTrig} raw={leftTrigRaw} />
                <TriggerBar label="R2" value={rightTrig} raw={rightTrigRaw} />
                <div className="flex items-center justify-between gap-2 border-t border-stage-border pt-3">
                  <dt className="font-mono text-micro tracking-meta text-stage-muted uppercase">
                    押下中
                  </dt>
                  <dd className="flex flex-wrap justify-end gap-1.5">
                    {pressedButtons.length === 0 ? (
                      <span className="font-mono text-micro text-stage-muted">なし</span>
                    ) : (
                      pressedButtons.map((button) => (
                        <span
                          key={button}
                          className="inline-flex h-6 min-w-7 items-center justify-center rounded-xs border border-stage-live bg-stage-surface px-2 font-mono text-micro font-semibold text-stage-live"
                        >
                          {button}
                        </span>
                      ))
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-between gap-2 font-mono text-micro text-on-surface-variant">
          <span>Y 軸は上が正（生値 0=上 / 127=中央 / 255=下, Y_SIGN=-1 確定）</span>
          <span>{isLive ? "Rust 側 20 ms 最新値間引き経路" : "前面 + 背面 4 ボタン (PL / PR / L4 / R4)"}</span>
        </div>
      </section>
    </div>
  );
}
