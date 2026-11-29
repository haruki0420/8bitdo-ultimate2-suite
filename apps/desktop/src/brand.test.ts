import { describe, expect, it } from "vitest";

const RAW = import.meta.glob(
  [
    "../src-tauri/tauri.conf.json",
    "../src-tauri/src/lib.rs",
    "./shell/TopBar.tsx",
    "./**/*.{ts,tsx}",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

function rawSource(key: string): string {
  const value = RAW[key];
  if (typeof value !== "string") {
    throw new Error(`unreadable source: ${key}`);
  }
  return value;
}

const CONF = JSON.parse(rawSource("../src-tauri/tauri.conf.json")) as {
  productName: string;
  app: { windows: { title: string }[] };
};

const RUST_APP_NAME =
  /const APP_NAME: &str = "([^"]+)";/.exec(rawSource("../src-tauri/src/lib.rs"))?.[1];
const TOP_BAR = rawSource("./shell/TopBar.tsx");

describe("アプリ名の三重管理", () => {
  it("productName / APP_NAME / 上部バーが同じ", () => {
    expect(RUST_APP_NAME).toBeDefined();
    expect(CONF.productName).toBe(RUST_APP_NAME);
    expect(TOP_BAR).toContain(`>${CONF.productName}</span>`);
  });

  it("ウィンドウタイトルも productName と一致する", () => {
    expect(CONF.app.windows).toHaveLength(1);
    expect(CONF.app.windows[0]?.title).toBe(CONF.productName);
  });

  it("上部バーは書き込み対応版（VOCAB.writeCapable）を示す", () => {
    expect(TOP_BAR).toContain("VOCAB.writeCapable");
    expect(TOP_BAR).not.toContain("開発版（読み取り専用）");
  });

  it("実装ファイルに非推奨表記「書込」が残っていない", () => {
    const uiFiles = Object.entries(RAW).filter(
      ([path]) => path.startsWith("./") && !/\.test\.tsx?$/.test(path),
    );
    expect(uiFiles.length).toBeGreaterThan(0);
    for (const [path, source] of uiFiles) {
      expect(source, `deprecated term 書込 in ${path}`).not.toContain("書込");
    }
  });
});
