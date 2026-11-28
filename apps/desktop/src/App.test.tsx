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
});
