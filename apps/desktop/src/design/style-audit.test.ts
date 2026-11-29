import { describe, expect, it } from "vitest";

// 実装ファイルをそのまま読み、M3 ライトテーマの自己監査項目をテストで固定する。
// Node の fs を使わず、Vite の ?raw で読む（tsc に @types/node を足さないため）。
const RAW_SOURCES = import.meta.glob(["../**/*.{ts,tsx,css}"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function rawSource(key: string): string {
  const value: unknown = RAW_SOURCES[key];
  if (typeof value === "string") {
    return value;
  }
  if (value !== null && typeof value === "object" && "default" in value) {
    const nested = (value as { default: unknown }).default;
    if (typeof nested === "string") {
      return nested;
    }
  }
  throw new Error(`unreadable source: ${key}`);
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const SOURCES = Object.keys(RAW_SOURCES)
  .filter((path) => !/\.test\.tsx?$/.test(path))
  .map((path) => ({ path, text: stripComments(rawSource(path)) }));

const ALL_TEXT = SOURCES.map(({ path, text }) => `/* ${path} */\n${text}`).join("\n");

describe("自己監査: M3 ライトテーマ・影・グラデーション", () => {
  it("実装ファイルを 1 件以上走査している", () => {
    expect(SOURCES.length).toBeGreaterThan(0);
  });

  it("旧 Hyperstudio 暗色専用ユーティリティを残さない", () => {
    for (const banned of [
      "bg-obsidian",
      "bg-carbon",
      "text-chalk",
      "border-graphite",
      "text-compass-gold",
      "bg-pulse-green",
      "fill-pulse-green",
      "bg-signal-white",
      "bg-paper-ink",
    ]) {
      expect(ALL_TEXT, `banned legacy class: ${banned}`).not.toContain(banned);
    }
  });

  it("影を使わない（shadow ユーティリティ 0 件）", () => {
    expect(ALL_TEXT).not.toMatch(/\bshadow-|\bshadow\b/);
  });

  it("グラデーションを使わない", () => {
    expect(ALL_TEXT).not.toMatch(/gradient/i);
  });

  it("focus ring は :focus-visible outline で描く", () => {
    expect(ALL_TEXT).toContain(":focus-visible");
    expect(ALL_TEXT).toContain("outline: 2px solid var(--md-primary)");
  });
});

describe("自己監査: 値の許可リスト", () => {
  function isAllowedPath(path: string, allowed: readonly string[]): boolean {
    const normalized = path.replace(/^\.\//, "");
    return allowed.some((name) => normalized === name || normalized.endsWith(`/${name}`));
  }

  it("6/8 桁の生の色は tokens.css / tokens.ts だけ", () => {
    const allowed = ["styles/tokens.css", "tokens.ts"] as const;
    const offenders = SOURCES.filter(
      ({ path, text }) =>
        !isAllowedPath(path, allowed) && /#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/.test(text),
    ).map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("rgb() / hsl() は tokens.css と tokens.ts のスクリムだけ", () => {
    const allowed = ["styles/tokens.css", "tokens.ts"] as const;
    const offenders = SOURCES.filter(
      ({ path, text }) => !isAllowedPath(path, allowed) && /\b(?:rgba?|hsla?)\(/i.test(text),
    ).map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("スケール外の任意値ユーティリティ（p-[13px] / bg-[#...] / text-[13px]）を書かない", () => {
    const allowedVariant = /^(?:data|aria|group|peer|has|not|supports|nth)-\[/;
    const matches = [...ALL_TEXT.matchAll(/(?:^|[\s"'`:])([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-\[/g)]
      .map((match) => `${match[1] ?? ""}-[`)
      .filter((token) => !allowedVariant.test(token));
    expect(matches).toEqual([]);
  });

  it("インライン style は動的メーター幅と LED 色見本だけ", () => {
    const inline = [...ALL_TEXT.matchAll(/style=\{\{([\s\S]*?)\}\}/g)].map(
      (match) => match[1] ?? "",
    );
    const allowedKeys = new Set(["width", "left", "backgroundColor"]);
    for (const body of inline) {
      const keys = [...body.matchAll(/([A-Za-z][A-Za-z-]*)\s*:/g)].map(
        (match) => match[1] ?? "",
      );
      for (const key of keys) {
        expect(allowedKeys.has(key), `unexpected inline style key: ${key}`).toBe(true);
      }
    }
  });
});

describe("自己監査: 形・アイコン・絵文字", () => {
  it("角丸は M3 トークン（xs / sm / md / lg / xl / 2xl / full）だけ", () => {
    const matches = ALL_TEXT.match(/rounded-[a-z0-9-]+/g) ?? [];
    const allowed = new Set([
      "rounded-xs",
      "rounded-sm",
      "rounded-md",
      "rounded-lg",
      "rounded-xl",
      "rounded-2xl",
      "rounded-full",
      "rounded-t-full",
      "rounded-r-full",
    ]);
    for (const match of matches) {
      expect(allowed.has(match), `unexpected ${match}`).toBe(true);
    }
  });

  it("アイコンは currentColor を継承するインライン SVG のみ", () => {
    const icons = SOURCES.find(({ path }) => path === "../components/icons.tsx");
    expect(icons).toBeDefined();
    expect(icons?.text).toContain('stroke="currentColor"');
  });

  it("絵文字を使わない", () => {
    const emoji = /[\u{1f000}-\u{1faff}\u{2600}-\u{27bf}\u{fe0f}\u{1f1e6}-\u{1f1ff}]/u;
    expect(emoji.test(ALL_TEXT)).toBe(false);
  });
});
