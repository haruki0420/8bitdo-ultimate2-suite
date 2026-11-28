import { describe, expect, it } from "vitest";

import themeCss from "../index.css?raw";
import tokensCss from "../styles/tokens.css?raw";
import { contrastRatio } from "./contrast";
import {
  COLORS,
  CONTRAST_TEXT_MIN,
  CONTRAST_UI_MIN,
  DIMENSIONS,
  LAYOUT,
  LED_PRESETS,
  MOTION,
  OVERLAY,
  RADIUS,
  SPACE,
  TYPE_SCALE,
} from "./tokens";

function cssVar(css: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*:\\s*([^;]+);`).exec(css);
  const value = match?.[1];
  if (value === undefined) {
    throw new Error(`missing CSS variable: ${name}`);
  }
  return value.trim();
}

function px(value: string): number {
  const match = /^(-?[\d.]+)px$/.exec(value);
  const number = match?.[1];
  if (number === undefined) {
    throw new Error(`px expected: ${value}`);
  }
  return Number.parseFloat(number);
}

function remToPx(value: string): number {
  const match = /^(-?[\d.]+)rem$/.exec(value);
  const number = match?.[1];
  if (number === undefined) {
    throw new Error(`rem expected: ${value}`);
  }
  return Math.round(Number.parseFloat(number) * 16 * 10) / 10;
}

describe("色トークン（Material Design 3 Light Theme）", () => {
  it("tokens.ts の色が tokens.css と一致する", () => {
    for (const [name, hex] of Object.entries(COLORS)) {
      expect(cssVar(tokensCss, name).toLowerCase()).toBe(hex.toLowerCase());
    }
  });

  it("旧ダーク固定（Hyperstudio）のトークンを残さない", () => {
    for (const banned of ["--obsidian", "--carbon", "--chalk", "--compass-gold", "--pulse-green"]) {
      expect(tokensCss, `banned token: ${banned}`).not.toContain(banned);
    }
  });

  it("スクリム --overlay は tokens.css / tokens.ts で一致する", () => {
    expect(cssVar(tokensCss, "--overlay")).toBe(OVERLAY);
  });

  it("グラデーションを使わない", () => {
    expect(`${tokensCss}\n${themeCss}`).not.toMatch(/gradient|linear-gradient|radial-gradient/i);
  });

  it("影を一切使わない", () => {
    expect(`${tokensCss}\n${themeCss}`).not.toMatch(/box-shadow|text-shadow|drop-shadow|--shadow/);
  });

  it("LED プリセット 8 色が定義されている", () => {
    expect(LED_PRESETS).toHaveLength(8);
  });
});

describe("コントラスト（WCAG AA / UI 3:1 実測固定）", () => {
  it("主テキスト on-surface はすべてのライト面で AA (4.5:1) を満たす", () => {
    for (const surface of [
      "--md-surface",
      "--md-surface-lowest",
      "--md-surface-low",
      "--md-surface-container",
      "--md-surface-high",
    ] as const) {
      expect(
        contrastRatio(COLORS["--md-on-surface"], COLORS[surface]),
        `on-surface on ${surface}`,
      ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    }
  });

  it("補助テキスト on-surface-variant はライト面で AA (4.5:1) を満たす", () => {
    for (const surface of [
      "--md-surface",
      "--md-surface-lowest",
      "--md-surface-low",
      "--md-surface-container",
    ] as const) {
      expect(
        contrastRatio(COLORS["--md-on-surface-variant"], COLORS[surface]),
        `on-surface-variant on ${surface}`,
      ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    }
  });

  it("プライマリ・コンテナ・エラー・インバースの組み合わせが AA (4.5:1) を満たす", () => {
    expect(
      contrastRatio(COLORS["--md-on-primary"], COLORS["--md-primary"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-primary"], COLORS["--md-surface-lowest"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-on-primary-container"], COLORS["--md-primary-container"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-on-secondary-container"], COLORS["--md-secondary-container"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-on-error"], COLORS["--md-error"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-on-error-container"], COLORS["--md-error-container"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-on-warning-container"], COLORS["--md-warning-container"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-inverse-on-surface"], COLORS["--md-inverse-surface"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
  });

  it("暗いステージ面の文字とライブドットが基準を満たす", () => {
    expect(
      contrastRatio(COLORS["--md-stage-on-surface"], COLORS["--md-stage-surface"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-stage-muted"], COLORS["--md-stage-surface"]),
    ).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
    expect(
      contrastRatio(COLORS["--md-stage-live"], COLORS["--md-stage-surface"]),
    ).toBeGreaterThanOrEqual(CONTRAST_UI_MIN);
  });

  it("境界 outline とライブドット live がライト面で 3:1 以上", () => {
    expect(
      contrastRatio(COLORS["--md-outline"], COLORS["--md-surface"]),
    ).toBeGreaterThanOrEqual(CONTRAST_UI_MIN);
    expect(
      contrastRatio(COLORS["--md-live"], COLORS["--md-surface-lowest"]),
    ).toBeGreaterThanOrEqual(CONTRAST_UI_MIN);
  });
});

describe("タイポグラフィ・角丸・寸法・モーション", () => {
  it("index.css の --text-* / --text-*--line-height が tokens.ts と一致する", () => {
    for (const step of TYPE_SCALE) {
      const size = cssVar(themeCss, `--text-${step.token}`);
      const lineHeight = cssVar(themeCss, `--text-${step.token}--line-height`);
      expect(remToPx(size), `size ${step.token}`).toBe(step.size);
      expect(remToPx(lineHeight), `line-height ${step.token}`).toBe(step.lineHeight);
    }
  });

  it("余白は 4px グリッド（4 / 8 / 12 / 16 / 20 / 24 / 40）", () => {
    expect(SPACE).toEqual([4, 8, 12, 16, 20, 24, 40]);
    for (const space of SPACE) {
      expect(space % 4).toBe(0);
    }
  });

  it("M3 角丸トークン（6 / 8 / 12 / 16 / 20 / 28 / 9999）が一致する", () => {
    expect(px(cssVar(themeCss, "--radius-xs"))).toBe(RADIUS.xs);
    expect(px(cssVar(themeCss, "--radius-sm"))).toBe(RADIUS.sm);
    expect(px(cssVar(themeCss, "--radius-md"))).toBe(RADIUS.md);
    expect(px(cssVar(themeCss, "--radius-lg"))).toBe(RADIUS.lg);
    expect(px(cssVar(themeCss, "--radius-xl"))).toBe(RADIUS.xl);
    expect(px(cssVar(themeCss, "--radius-2xl"))).toBe(RADIUS["2xl"]);
    expect(px(cssVar(themeCss, "--radius-full"))).toBe(RADIUS.full);
  });

  it("tokens.css の寸法トークンが DIMENSIONS / LAYOUT と一致する", () => {
    for (const [name, value] of Object.entries(DIMENSIONS)) {
      expect(cssVar(tokensCss, name)).toBe(value);
    }
    expect(remToPx(cssVar(tokensCss, "--topbar-h"))).toBe(LAYOUT.topbarHeight);
    expect(remToPx(cssVar(tokensCss, "--nav-w"))).toBe(LAYOUT.navWidth);
    expect(remToPx(cssVar(tokensCss, "--rail-w"))).toBe(LAYOUT.railWidth);
    expect(remToPx(cssVar(tokensCss, "--content-max"))).toBe(LAYOUT.contentMaxWidth);
  });

  it("モーション 90 / 160 / 240ms と prefers-reduced-motion", () => {
    expect(Number.parseFloat(cssVar(tokensCss, "--dur-1"))).toBe(MOTION.durations[0]);
    expect(Number.parseFloat(cssVar(tokensCss, "--dur-2"))).toBe(MOTION.durations[1]);
    expect(Number.parseFloat(cssVar(tokensCss, "--dur-3"))).toBe(MOTION.durations[2]);
    expect(cssVar(themeCss, "--ease-standard")).toBe(MOTION.easeStandard);
    expect(tokensCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?--dur-1:\s*0ms/);
  });

  it("tokens.css の CSS 変数はすべて tokens.ts の写しにある", () => {
    const known = new Set<string>([
      ...Object.keys(COLORS),
      ...Object.keys(DIMENSIONS),
      "--overlay",
      "--font-ui",
      "--font-data",
      "--dur-1",
      "--dur-2",
      "--dur-3",
    ]);
    const declared = [...tokensCss.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map(
      (match) => match[1] ?? "",
    );
    const unknown = [...new Set(declared)].filter((name) => !known.has(name));
    expect(unknown).toEqual([]);
  });
});
