/**
 * Padbench design tokens — Material Design 3 Light Theme の TypeScript 写し。
 *
 * 実装上の正本は `src/styles/tokens.css` と `src/index.css` の `@theme` にあります。
 * `tokens.test.ts` が CSS とこのファイルの完全一致と WCAG コントラストを検査します。
 */

/** CSS 変数名 → HEX。tokens.css の `:root` と一致していることをテストで確認する。 */
export const COLORS = {
  "--md-primary": "#2b5bb5",
  "--md-primary-hover": "#1e4690",
  "--md-on-primary": "#ffffff",
  "--md-primary-container": "#d8e2ff",
  "--md-on-primary-container": "#001a43",
  "--md-secondary": "#565e71",
  "--md-secondary-container": "#dbe2f9",
  "--md-on-secondary-container": "#131b2c",
  "--md-surface": "#faf9fd",
  "--md-surface-lowest": "#ffffff",
  "--md-surface-low": "#f4f3f7",
  "--md-surface-container": "#eeedf2",
  "--md-surface-high": "#e8e7ec",
  "--md-surface-highest": "#e2e2e8",
  "--md-on-surface": "#1a1b1f",
  "--md-on-surface-variant": "#44474f",
  "--md-outline": "#757780",
  "--md-outline-variant": "#c5c6d0",
  "--md-error": "#ba1a1a",
  "--md-error-hover": "#93000a",
  "--md-on-error": "#ffffff",
  "--md-error-container": "#ffdad6",
  "--md-on-error-container": "#410002",
  "--md-inverse-surface": "#2f3036",
  "--md-inverse-on-surface": "#f1f0f4",
  "--md-stage-surface": "#1a1b1f",
  "--md-stage-well": "#262830",
  "--md-stage-border": "#3b3e4a",
  "--md-stage-on-surface": "#f1f0f4",
  "--md-stage-muted": "#c5c6d0",
  "--md-live": "#059669",
  "--md-stage-live": "#34d399",
  "--md-warning": "#8a5200",
  "--md-warning-container": "#fef3c7",
  "--md-on-warning-container": "#451a03",
} as const;

/** ダイアログ背面スクリム（alpha 付きのため COLORS とは分離）。 */
export const OVERLAY = "rgba(26, 27, 31, 0.45)" as const;

/** RGB カスタム 24 LED のプリセット色（生 HEX をコンポーネントに置かないためここに集約）。 */
export const LED_PRESETS = [
  { name: "コバルト", color: "#2B5BB5" },
  { name: "シアン", color: "#0EA5E9" },
  { name: "コーラル", color: "#F97316" },
  { name: "エメラルド", color: "#10B981" },
  { name: "バイオレット", color: "#7C3AED" },
  { name: "アンバー", color: "#D97706" },
  { name: "ホワイト", color: "#E2E8F0" },
  { name: "消灯", color: "#1A1B1F" },
] as const;

export const RGB_PREVIEW_COLORS = {
  cobalt: "#2B5BB5",
  cyan: "#0EA5E9",
  coral: "#F97316",
  red: "#DC2626",
  violet: "#7C3AED",
  mutedRing: "#C5C6D0",
} as const;

/** 本文・UI 文字に求める最小コントラスト（WCAG AA）。 */
export const CONTRAST_TEXT_MIN = 4.5;
/** 操作要素の輪郭・アイコンに求める最小コントラスト（SC 1.4.11）。 */
export const CONTRAST_UI_MIN = 3;

export interface TypeStep {
  token:
    | "hero"
    | "display"
    | "title"
    | "heading"
    | "subheading"
    | "lead"
    | "dialog"
    | "body"
    | "ui"
    | "meta"
    | "micro";
  size: number;
  lineHeight: number;
  tracking: number;
  usage: string;
}

export const TYPE_SCALE: readonly TypeStep[] = [
  { token: "hero", size: 40, lineHeight: 46, tracking: -0.01, usage: "予約大見出し" },
  { token: "display", size: 28, lineHeight: 36, tracking: -0.006, usage: "画面タイトル（h1）" },
  { token: "title", size: 22, lineHeight: 28, tracking: -0.003, usage: "カード大見出し" },
  { token: "heading", size: 20, lineHeight: 26, tracking: 0, usage: "空状態・セクション見出し" },
  { token: "subheading", size: 17, lineHeight: 24, tracking: 0, usage: "サブセクション見出し" },
  { token: "lead", size: 16, lineHeight: 24, tracking: 0, usage: "導入文" },
  { token: "dialog", size: 18, lineHeight: 24, tracking: 0, usage: "ダイアログ見出し" },
  { token: "body", size: 14, lineHeight: 21.6, tracking: 0, usage: "本文・説明" },
  { token: "ui", size: 13, lineHeight: 19.2, tracking: 0, usage: "ボタン・タブ・ナビ" },
  { token: "meta", size: 12, lineHeight: 16.8, tracking: 0, usage: "補助・単位・数値（mono）" },
  { token: "micro", size: 11, lineHeight: 15.2, tracking: 0.015, usage: "バッジ・表ヘッダー" },
] as const;

/** 4px グリッドの余白スケール。 */
export const SPACE = [4, 8, 12, 16, 20, 24, 40] as const;

/** M3 Shape Scale（6 / 8 / 12 / 16 / 20 / 28 / 9999）。 */
export const RADIUS = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 28,
  full: 9999,
} as const;

export const MOTION = {
  durations: [90, 160, 240],
  reducedDuration: 0,
  easeStandard: "cubic-bezier(0.2, 0, 0, 1)",
} as const;

export const DIMENSIONS = {
  "--topbar-h": "3.25rem",
  "--nav-w": "15.5rem",
  "--rail-w": "20.5rem",
  "--rail-w-min": "19rem",
  "--content-max": "75rem",
  "--control-h": "2.5rem",
  "--control-h-sm": "2.25rem",
  "--row-h": "2.75rem",
  "--row-header-h": "2.25rem",
  "--tab-h": "2.5rem",
  "--nav-row-h": "2.5rem",
  "--stage-h": "15rem",
  "--stage-h-short": "12.5rem",
  "--dialog-w": "30rem",
  "--dialog-w-lg": "35rem",
} as const;

export const LAYOUT = {
  topbarHeight: 52,
  navWidth: 248,
  railWidth: 328,
  railWidthMin: 304,
  contentMaxWidth: 1200,
  contentPadding: 24,
  controlHeight: 40,
  controlHeightCompact: 36,
  tableHeaderHeight: 36,
  tableRowHeight: 44,
  tabHeight: 40,
  navRowHeight: 40,
  stageHeight: 240,
  stageHeightShort: 200,
  dialogWidth: 480,
  dialogWidthConfirm: 560,
  breakpointRail: 1180,
  breakpointWide: 1200,
  breakpointTableColumns: 1100,
  windowMinWidth: 900,
  windowMinHeight: 620,
} as const;

/** 用語集（docs/DESIGN_TAURI.md §6.3 / docs/TAURI_PLAN.md §8）。 */
export const VOCAB = {
  inputMonitor: "入力モニター",
  currentValues: "現在値",
  record: "記録",
  writeCapable: "書き込み対応版",
  nextAction: "次にすること",
  write: "書き込み",
  read: "読み込み",
  connect: "接続",
  disconnect: "切断",
} as const;
