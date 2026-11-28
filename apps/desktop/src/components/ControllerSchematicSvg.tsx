import { buttonDef, type UiProfile } from "../data/controller";
import { COLORS } from "../design/tokens";

export interface StickLedStyle {
  mode: "off" | "single" | "dynamic" | "hotwheel" | "custom24";
  color: string;
  bgColor?: string;
  speed?: number;
  colors24?: string[];
}

export function StickLedRingSvg({
  cx,
  cy,
  r,
  strokeWidth,
  led,
  side,
}: {
  cx: number;
  cy: number;
  r: number;
  strokeWidth: number;
  led: StickLedStyle;
  side: "left" | "right";
}) {
  if (led.mode === "off") {
    return (
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke="var(--md-outline-variant)"
        strokeWidth={strokeWidth}
        strokeOpacity={0.6}
      />
    );
  }

  if (led.mode === "custom24" && Array.isArray(led.colors24)) {
    const offset = side === "right" ? 12 : 0;
    return (
      <>
        {Array.from({ length: 12 }, (_, i) => {
          const c = led.colors24?.[offset + i] ?? COLORS["--md-primary"];
          const a0 = ((i * 30 - 90 + 2) * Math.PI) / 180;
          const a1 = (((i + 1) * 30 - 90 - 2) * Math.PI) / 180;
          const x0 = cx + r * Math.cos(a0);
          const y0 = cy + r * Math.sin(a0);
          const x1 = cx + r * Math.cos(a1);
          const y1 = cy + r * Math.sin(a1);
          return (
            <path
              key={i}
              d={`M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`}
              fill="none"
              stroke={c}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
            />
          );
        })}
      </>
    );
  }

  const secondary = led.bgColor ?? led.color;
  return (
    <>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={secondary}
        strokeWidth={strokeWidth + 2}
        strokeOpacity={0.28}
      />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={led.color}
        strokeWidth={strokeWidth}
        strokeDasharray={led.mode === "hotwheel" ? "16 6" : undefined}
        strokeLinecap="round"
      />
    </>
  );
}

export function SidebarControllerSvg({
  led,
  activeSlotIndex,
  connected,
}: {
  led: StickLedStyle;
  activeSlotIndex: number;
  connected: boolean;
}) {
  const effectiveLed: StickLedStyle = connected
    ? led
    : { mode: "off", color: COLORS["--md-outline-variant"] };
  const ledYs = [88, 94, 100];

  return (
    <svg
      viewBox="0 0 240 164"
      className="mx-auto block w-full max-w-48 select-none"
      aria-hidden="true"
    >
      <rect
        x="44"
        y="14"
        width="46"
        height="12"
        rx="6"
        fill="var(--md-surface-high)"
        stroke="var(--md-outline-variant)"
        strokeWidth="0.9"
      />
      <rect
        x="150"
        y="14"
        width="46"
        height="12"
        rx="6"
        fill="var(--md-surface-high)"
        stroke="var(--md-outline-variant)"
        strokeWidth="0.9"
      />
      <path
        d="M 76 22 H 164 C 192 22 212 32 220 56 C 228 80 230 116 222 140 C 218 154 202 158 188 151 C 174 144 166 128 158 122 C 152 119 146 118 136 118 H 104 C 94 118 88 119 82 122 C 74 128 66 144 52 151 C 38 158 22 154 18 140 C 10 116 12 80 20 56 C 28 32 48 22 76 22 Z"
        fill="var(--md-surface-lowest)"
        stroke="var(--md-outline-variant)"
        strokeWidth="1.2"
      />

      <StickLedRingSvg cx={58} cy={58} r={15} strokeWidth={2.6} led={effectiveLed} side="left" />
      <circle cx="58" cy="58" r="12" fill="var(--md-stage-well)" />
      <circle
        cx="58"
        cy="58"
        r="8.5"
        fill="var(--md-on-surface)"
        stroke="var(--md-on-surface-variant)"
        strokeWidth="0.8"
      />

      <path
        d="M84 80 H94 V88 H102 V98 H94 V106 H84 V98 H76 V88 H84 Z"
        fill="var(--md-on-surface)"
        stroke="var(--md-stage-border)"
        strokeWidth="0.8"
      />

      <circle cx="96" cy="39" r="4.3" fill="var(--md-surface-lowest)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />
      <circle cx="120" cy="35" r="5.5" fill="var(--md-surface-lowest)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />
      <circle cx="144" cy="39" r="4.3" fill="var(--md-surface-lowest)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />
      <circle cx="107" cy="53" r="4" fill="var(--md-surface-lowest)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />
      <circle
        cx="120"
        cy="53"
        r="1.8"
        fill={connected ? "var(--md-live)" : "var(--md-outline-variant)"}
      />
      <circle cx="133" cy="53" r="4" fill="var(--md-surface-lowest)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />
      <rect x="114" y="66" width="12" height="6" rx="3" fill="var(--md-surface-lowest)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />

      {ledYs.map((cy, i) => {
        const lit = connected && i === activeSlotIndex;
        return (
          <g key={cy}>
            {lit && <circle cx="120" cy={cy} r="3.4" fill="var(--md-primary)" fillOpacity="0.28" />}
            <circle
              cx="120"
              cy={cy}
              r="1.7"
              fill={lit ? "var(--md-primary)" : "var(--md-outline-variant)"}
            />
          </g>
        );
      })}

      <circle cx="180" cy="43" r="6.2" fill="var(--md-on-surface)" />
      <circle cx="167" cy="56" r="6.2" fill="var(--md-on-surface)" />
      <circle cx="193" cy="56" r="6.2" fill="var(--md-on-surface)" />
      <circle cx="180" cy="69" r="6.2" fill="var(--md-on-surface)" />
      <text x="180" y="45.3" textAnchor="middle" fontSize="6.8" fill="var(--md-on-primary)" fontWeight="700">X</text>
      <text x="167" y="58.3" textAnchor="middle" fontSize="6.8" fill="var(--md-on-primary)" fontWeight="700">Y</text>
      <text x="193" y="58.3" textAnchor="middle" fontSize="6.8" fill="var(--md-on-primary)" fontWeight="700">A</text>
      <text x="180" y="71.3" textAnchor="middle" fontSize="6.8" fill="var(--md-on-primary)" fontWeight="700">B</text>

      <StickLedRingSvg cx={152} cy={93} r={14} strokeWidth={2.6} led={effectiveLed} side="right" />
      <circle cx="152" cy="93" r="11" fill="var(--md-stage-well)" />
      <circle
        cx="152"
        cy="93"
        r="8"
        fill="var(--md-on-surface)"
        stroke="var(--md-on-surface-variant)"
        strokeWidth="0.8"
      />
    </svg>
  );
}

export interface ControllerSchematicSvgProps {
  id?: string;
  profile?: UiProfile;
  led: StickLedStyle;
  activeProfileIndex: number;
  hoveredButton?: string | null;
  pressedButtons?: readonly string[];
  onHoverButton?: (id: string | null) => void;
  onSelectButton?: (id: string) => void;
  onCycleProfile?: () => void;
}

interface ShapeStyle {
  fill: string;
  stroke: string;
  text: string;
  sw: number;
}

const PRESSED_BUTTON_ALIASES: Record<string, readonly string[]> = {
  L2: ["L2"],
  R2: ["R2"],
  L1: ["L1"],
  R1: ["R1"],
  L3: ["L3"],
  R3: ["R3"],
  minus: ["Select", "minus"],
  plus: ["Start", "plus"],
  Star: ["ScreenShot", "Share", "Star"],
  Home: ["Home", "Logo"],
  up: ["Up", "up"],
  down: ["Down", "down"],
  left: ["Left", "left"],
  right: ["Right", "right"],
  X: ["X"],
  A: ["A"],
  Y: ["Y"],
  B: ["B"],
  L4: ["P3", "L4"],
  R4: ["P4", "R4"],
  PL: ["P1", "PL"],
  PR: ["P2", "PR"],
};

/**
 * 統一前面 + 背面 Ultimate 2 SVG（viewBox="0 0 440 465"）。
 * リマップ図解モードと 22 ボタン + 背面 4 ボタン（PL/PR/L4/R4）入力モニターの両方で共有する。
 */
export function ControllerSchematicSvg({
  id,
  profile,
  led,
  activeProfileIndex,
  hoveredButton = null,
  pressedButtons = [],
  onHoverButton,
  onSelectButton,
  onCycleProfile,
}: ControllerSchematicSvgProps) {
  const pressedSet = new Set(pressedButtons);
  const ledYs = [172, 184, 196];

  const isPressed = (btnId: string) => {
    const aliases = PRESSED_BUTTON_ALIASES[btnId] ?? [btnId];
    return aliases.some((a) => pressedSet.has(a));
  };

  const shapeStyle = (btnId: string): ShapeStyle => {
    const def = buttonDef(btnId);
    const current = profile?.buttons[btnId];
    const modified = profile !== undefined && def !== undefined && current !== def.defaultRole;
    const hovered = hoveredButton === btnId;
    const pressed = isPressed(btnId);
    const isDarkHardware = def !== undefined && ["face", "dpad", "stick"].includes(def.group);

    if (pressed) {
      return {
        fill: "var(--md-primary)",
        stroke: "var(--md-stage-live)",
        text: "var(--md-on-primary)",
        sw: 2.4,
      };
    }
    if (hovered) {
      return {
        fill: "var(--md-primary)",
        stroke: "var(--md-on-primary-container)",
        text: "var(--md-on-primary)",
        sw: 2,
      };
    }
    if (isDarkHardware) {
      if (modified) {
        return {
          fill: "var(--md-on-surface)",
          stroke: "var(--md-primary)",
          text: "var(--md-primary-container)",
          sw: 2.3,
        };
      }
      return {
        fill: "var(--md-on-surface)",
        stroke: "var(--md-on-surface-variant)",
        text: "var(--md-on-primary)",
        sw: 1.2,
      };
    }
    if (modified) {
      return {
        fill: "var(--md-primary-container)",
        stroke: "var(--md-primary)",
        text: "var(--md-on-primary-container)",
        sw: 1.85,
      };
    }
    return {
      fill: "var(--md-surface-lowest)",
      stroke: "var(--md-outline-variant)",
      text: "var(--md-on-surface-variant)",
      sw: 1.35,
    };
  };

  const s = shapeStyle;
  const interactiveCls = onSelectButton ? "cursor-pointer" : undefined;

  const btnHandlers = (btnId: string) => ({
    onMouseEnter: onHoverButton ? () => onHoverButton(btnId) : undefined,
    onMouseLeave: onHoverButton ? () => onHoverButton(null) : undefined,
    onClick: onSelectButton ? () => onSelectButton(btnId) : undefined,
  });

  return (
    <svg
      id={id}
      viewBox="0 0 440 465"
      className="h-auto w-full max-w-md select-none"
      aria-label="コントローラ前面および背面レイアウト図"
    >
      {/* 前面 (y=14..295) */}
      <g data-btn-id="L2" data-anchor-id="L2" className={interactiveCls} {...btnHandlers("L2")}>
        <rect x="66" y="14" width="60" height="20" rx="6" fill={s("L2").fill} stroke={s("L2").stroke} strokeWidth={s("L2").sw} />
        <text x="96" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("L2").text}>L2</text>
      </g>
      <g data-btn-id="R2" data-anchor-id="R2" className={interactiveCls} {...btnHandlers("R2")}>
        <rect x="314" y="14" width="60" height="20" rx="6" fill={s("R2").fill} stroke={s("R2").stroke} strokeWidth={s("R2").sw} />
        <text x="344" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("R2").text}>R2</text>
      </g>

      <g data-btn-id="L1" data-anchor-id="L1" className={interactiveCls} {...btnHandlers("L1")}>
        <rect x="60" y="38" width="56" height="22" rx="7" fill={s("L1").fill} stroke={s("L1").stroke} strokeWidth={s("L1").sw} />
        <text x="88" y="53" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("L1").text}>L1</text>
      </g>
      <rect x="202" y="46" width="36" height="8" rx="4" fill="var(--md-surface-highest)" />
      <text x="220" y="40" textAnchor="middle" fontSize="9" fill="var(--md-on-surface-variant)" fontWeight="600">USB-C</text>
      <g data-btn-id="R1" data-anchor-id="R1" className={interactiveCls} {...btnHandlers("R1")}>
        <rect x="324" y="38" width="56" height="22" rx="7" fill={s("R1").fill} stroke={s("R1").stroke} strokeWidth={s("R1").sw} />
        <text x="352" y="53" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("R1").text}>R1</text>
      </g>

      <path
        d="M 142 60 H 298 C 350 60 390 76 406 118 C 420 158 422 222 408 268 C 400 294 374 302 348 290 C 324 278 310 252 296 238 C 286 230 274 228 258 228 H 182 C 166 228 154 230 144 238 C 130 252 116 278 92 290 C 66 302 40 294 32 268 C 18 222 20 158 34 118 C 50 76 90 60 142 60 Z"
        fill="var(--md-surface-lowest)"
        stroke="var(--md-outline-variant)"
        strokeWidth="1.5"
      />

      <rect x="196" y="242" width="48" height="17" rx="8.5" fill="var(--md-surface-low)" stroke="var(--md-surface-highest)" strokeWidth="1" />
      <text x="220" y="253.5" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--md-on-surface-variant)">前面</text>

      <g data-btn-id="L3" data-anchor-id="L3" className={interactiveCls} {...btnHandlers("L3")}>
        <StickLedRingSvg cx={104} cy={124} r={28} strokeWidth={3.6} led={led} side="left" />
        <circle cx="104" cy="124" r="23" fill="var(--md-stage-well)" stroke="var(--md-outline-variant)" strokeWidth="1" />
        <circle cx="104" cy="124" r="16" fill={s("L3").fill} stroke={s("L3").stroke} strokeWidth={s("L3").sw} />
        <text x="104" y="128" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("L3").text}>L3</text>
      </g>

      <circle cx="148" cy="190" r="32" fill="var(--md-surface-high)" stroke="var(--md-outline-variant)" strokeWidth="0.9" opacity="0.75" />
      <rect x="139" y="181" width="18" height="18" fill="var(--md-on-surface)" />
      <g data-btn-id="up" data-anchor-id="up" className={interactiveCls} {...btnHandlers("up")}>
        <rect x="138" y="162" width="20" height="20" rx="4" fill={s("up").fill} stroke={s("up").stroke} strokeWidth={s("up").sw} />
        <text x="148" y="176" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("up").text}>↑</text>
      </g>
      <g data-btn-id="down" data-anchor-id="down" className={interactiveCls} {...btnHandlers("down")}>
        <rect x="138" y="198" width="20" height="20" rx="4" fill={s("down").fill} stroke={s("down").stroke} strokeWidth={s("down").sw} />
        <text x="148" y="212" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("down").text}>↓</text>
      </g>
      <g data-btn-id="left" data-anchor-id="left" className={interactiveCls} {...btnHandlers("left")}>
        <rect x="118" y="180" width="21" height="20" rx="4" fill={s("left").fill} stroke={s("left").stroke} strokeWidth={s("left").sw} />
        <text x="128.5" y="194" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("left").text}>←</text>
      </g>
      <g data-btn-id="right" data-anchor-id="right" className={interactiveCls} {...btnHandlers("right")}>
        <rect x="157" y="180" width="21" height="20" rx="4" fill={s("right").fill} stroke={s("right").stroke} strokeWidth={s("right").sw} />
        <text x="167.5" y="194" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("right").text}>→</text>
      </g>

      <g data-btn-id="minus" data-anchor-id="minus" className={interactiveCls} {...btnHandlers("minus")}>
        <circle cx="170" cy="90" r="10.5" fill={s("minus").fill} stroke={s("minus").stroke} strokeWidth={s("minus").sw} />
        <text x="170" y="94" textAnchor="middle" fontSize="13" fontWeight="700" fill={s("minus").text}>−</text>
      </g>
      <g data-btn-id="Home" data-anchor-id="Home" className={interactiveCls} {...btnHandlers("Home")}>
        <circle cx="220" cy="82" r="13" fill={s("Home").fill} stroke={s("Home").stroke} strokeWidth={s("Home").sw} />
        <path
          d="M214.5 82.5 L220 77 L225.5 82.5 M216.5 82.5 V87 H223.5 V82.5"
          fill="none"
          stroke={s("Home").text}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g data-btn-id="plus" data-anchor-id="plus" className={interactiveCls} {...btnHandlers("plus")}>
        <circle cx="270" cy="90" r="10.5" fill={s("plus").fill} stroke={s("plus").stroke} strokeWidth={s("plus").sw} />
        <text x="270" y="94" textAnchor="middle" fontSize="13" fontWeight="700" fill={s("plus").text}>+</text>
      </g>

      <g data-btn-id="Star" data-anchor-id="Star" className={interactiveCls} {...btnHandlers("Star")}>
        <title>スクリーンショット / Star（リマップ可能）</title>
        <circle cx="193" cy="116" r="10" fill={s("Star").fill} stroke={s("Star").stroke} strokeWidth={s("Star").sw} />
        <rect x="188.5" y="111.5" width="9" height="9" rx="1.8" fill="none" stroke={s("Star").text} strokeWidth="1.3" />
        <circle cx="193" cy="116" r="2.1" fill={s("Star").text} />
      </g>
      <circle cx="220" cy="116" r="2.4" fill="var(--md-live)" />
      <g opacity="0.72">
        <title>Star 補助ボタン</title>
        <circle cx="247" cy="116" r="10" fill="var(--md-surface-low)" stroke="var(--md-outline-variant)" strokeWidth="1.1" />
        <circle cx="247" cy="116" r="3" fill="var(--md-outline)" />
      </g>

      <g
        className={onCycleProfile ? "cursor-pointer hover:opacity-90" : undefined}
        onClick={onCycleProfile}
      >
        <title>Profile ボタン</title>
        <rect x="204" y="138" width="32" height="14" rx="7" fill="var(--md-surface-lowest)" stroke="var(--md-outline)" strokeWidth="1.3" />
        <text x="220" y="148" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--md-on-surface-variant)">PROF</text>
      </g>

      <g>
        <title>プロファイル LED</title>
        <rect x="213" y="164" width="14" height="40" rx="7" fill="var(--md-surface-container)" stroke="var(--md-outline-variant)" strokeWidth="1" />
        {ledYs.map((cy, i) => {
          const lit = i === activeProfileIndex;
          return (
            <g key={cy}>
              {lit && <circle cx="220" cy={cy} r="5" fill="var(--md-primary)" fillOpacity="0.24" />}
              <circle
                cx="220"
                cy={cy}
                r="2.7"
                fill={lit ? "var(--md-primary)" : "var(--md-outline-variant)"}
              />
            </g>
          );
        })}
      </g>

      <g data-btn-id="X" data-anchor-id="X" className={interactiveCls} {...btnHandlers("X")}>
        <circle cx="332" cy="99" r="13.5" fill={s("X").fill} stroke={s("X").stroke} strokeWidth={s("X").sw} />
        <text x="332" y="103.5" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={s("X").text}>X</text>
      </g>
      <g data-btn-id="Y" data-anchor-id="Y" className={interactiveCls} {...btnHandlers("Y")}>
        <circle cx="309" cy="122" r="13.5" fill={s("Y").fill} stroke={s("Y").stroke} strokeWidth={s("Y").sw} />
        <text x="309" y="126.5" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={s("Y").text}>Y</text>
      </g>
      <g data-btn-id="A" data-anchor-id="A" className={interactiveCls} {...btnHandlers("A")}>
        <circle cx="355" cy="122" r="13.5" fill={s("A").fill} stroke={s("A").stroke} strokeWidth={s("A").sw} />
        <text x="355" y="126.5" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={s("A").text}>A</text>
      </g>
      <g data-btn-id="B" data-anchor-id="B" className={interactiveCls} {...btnHandlers("B")}>
        <circle cx="332" cy="145" r="13.5" fill={s("B").fill} stroke={s("B").stroke} strokeWidth={s("B").sw} />
        <text x="332" y="149.5" textAnchor="middle" fontSize="12.5" fontWeight="700" fill={s("B").text}>B</text>
      </g>

      <g data-btn-id="R3" data-anchor-id="R3" className={interactiveCls} {...btnHandlers("R3")}>
        <StickLedRingSvg cx={284} cy={184} r={26} strokeWidth={3.6} led={led} side="right" />
        <circle cx="284" cy="184" r="21" fill="var(--md-stage-well)" stroke="var(--md-outline-variant)" strokeWidth="1" />
        <circle cx="284" cy="184" r="15" fill={s("R3").fill} stroke={s("R3").stroke} strokeWidth={s("R3").sw} />
        <text x="284" y="188" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("R3").text}>R3</text>
      </g>

      <line x1="28" y1="299" x2="412" y2="299" stroke="var(--md-surface-highest)" strokeWidth="1" strokeDasharray="4 4" />

      {/* 背面 (y=303..458, L4 / R4 / PL / PR) */}
      <g data-btn-id="L4" data-anchor-id="L4" className={interactiveCls} {...btnHandlers("L4")}>
        <rect x="94" y="303" width="48" height="18" rx="6" fill={s("L4").fill} stroke={s("L4").stroke} strokeWidth={s("L4").sw} />
        <text x="118" y="315.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill={s("L4").text}>L4</text>
      </g>
      <rect x="202" y="313" width="36" height="6.5" rx="3.2" fill="var(--md-surface-highest)" />
      <text x="220" y="310" textAnchor="middle" fontSize="8.5" fill="var(--md-on-surface-variant)" fontWeight="600">USB-C</text>
      <g data-btn-id="R4" data-anchor-id="R4" className={interactiveCls} {...btnHandlers("R4")}>
        <rect x="298" y="303" width="48" height="18" rx="6" fill={s("R4").fill} stroke={s("R4").stroke} strokeWidth={s("R4").sw} />
        <text x="322" y="315.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill={s("R4").text}>R4</text>
      </g>

      <path
        d="M 148 321 H 292 C 334 321 366 332 378 358 C 390 384 390 422 378 444 C 372 454 352 458 334 450 C 316 442 304 428 292 420 C 282 414 270 412 254 412 H 186 C 170 412 158 414 148 420 C 136 428 124 442 106 450 C 88 458 68 454 62 444 C 50 422 50 384 62 358 C 74 332 106 321 148 321 Z"
        fill="var(--md-surface-low)"
        stroke="var(--md-outline-variant)"
        strokeWidth="1.4"
      />

      <text x="220" y="338" textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--md-on-surface-variant)">
        背面・握った向き：左＝左手 / 右＝右手
      </text>

      <g opacity="0.78">
        <rect x="84" y="346" width="24" height="10" rx="5" fill="var(--md-surface-container)" stroke="var(--md-outline-variant)" strokeWidth="1" />
        <circle cx="91" cy="351" r="3" fill="var(--md-outline)" />
        <text x="96" y="366" textAnchor="middle" fontSize="8" fontWeight="600" fill="var(--md-on-surface-variant)">TRIG</text>

        <rect x="332" y="346" width="24" height="10" rx="5" fill="var(--md-surface-container)" stroke="var(--md-outline-variant)" strokeWidth="1" />
        <circle cx="349" cy="351" r="3" fill="var(--md-outline)" />
        <text x="344" y="366" textAnchor="middle" fontSize="8" fontWeight="600" fill="var(--md-on-surface-variant)">TRIG</text>

        <rect x="190" y="352" width="60" height="18" rx="6" fill="var(--md-surface-low)" stroke="var(--md-outline-variant)" strokeWidth="1" />
        <text x="220" y="364" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="var(--md-on-surface-variant)">MODE</text>

        <rect x="188" y="394" width="64" height="11" rx="5.5" fill="var(--md-surface-container)" stroke="var(--md-outline-variant)" strokeWidth="0.9" />
        <text x="220" y="402" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="var(--md-on-surface-variant)">PLAYER LED</text>
      </g>

      <g data-btn-id="PL" data-anchor-id="PL" className={interactiveCls} {...btnHandlers("PL")}>
        <path
          d="M 114 378 L 154 374 C 159 374 162 378 161 384 L 154 414 C 152 419 147 422 141 421 L 112 414 C 107 412 105 407 107 401 L 111 383 C 111.5 380 112.5 378 114 378 Z"
          fill={s("PL").fill}
          stroke={s("PL").stroke}
          strokeWidth={s("PL").sw}
        />
        <text x="136" y="401" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("PL").text}>PL</text>
      </g>
      <g data-btn-id="PR" data-anchor-id="PR" className={interactiveCls} {...btnHandlers("PR")}>
        <path
          d="M 326 378 L 286 374 C 281 374 278 378 279 384 L 286 414 C 288 419 293 422 299 421 L 328 414 C 333 412 335 407 333 401 L 329 383 C 328.5 380 327.5 378 326 378 Z"
          fill={s("PR").fill}
          stroke={s("PR").stroke}
          strokeWidth={s("PR").sw}
        />
        <text x="304" y="401" textAnchor="middle" fontSize="11" fontWeight="700" fill={s("PR").text}>PR</text>
      </g>
    </svg>
  );
}
