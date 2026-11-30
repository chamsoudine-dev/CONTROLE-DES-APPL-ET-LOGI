import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const check = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({ check: () => check() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { UpdateBanner } from "./UpdateBanner";
import { getAutoCheck, setAutoCheck } from "@/lib/updates";

afterEach(() => {
  cleanup();
  check.mockReset();
  localStorage.clear();
  vi.useRealTimers();
});

async function advance() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
}

describe("UpdateBanner", () => {
  it("propose la nouvelle version quelques secondes après l'ouverture", async () => {
    vi.useFakeTimers();
    check.mockResolvedValue({ version: "2.3.0", downloadAndInstall: vi.fn() });
    render(<UpdateBanner />);
    expect(screen.queryByText(/est disponible/)).toBeNull();
    await advance();
    expect(screen.getByText("Control Center 2.3.0 est disponible.")).toBeTruthy();
    expect(screen.getByText("Mettre à jour")).toBeTruthy();
  });

  it("n'affiche rien quand l'application est à jour ou hors ligne", async () => {
    vi.useFakeTimers();
    check.mockRejectedValue(new Error("hors ligne"));
    render(<UpdateBanner />);
    await advance();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("ne vérifie pas si l'option est désactivée", async () => {
    vi.useFakeTimers();
    setAutoCheck(false);
    expect(getAutoCheck()).toBe(false);
    render(<UpdateBanner />);
    await advance();
    expect(check).not.toHaveBeenCalled();
  });
});
