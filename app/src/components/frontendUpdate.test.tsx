import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (cmd: string) => invoke(cmd) }));

import { FrontendUpdateBanner } from "./FrontendUpdate";
import { setAutoApplyUi, setAutoCheck } from "@/lib/updates";

const remote = { build: 1800000000, version: "2.4.0", commit: "abcdef0123", native_fingerprint: "x", date: "", notes: "" };

afterEach(() => {
  cleanup();
  invoke.mockReset();
  localStorage.clear();
  vi.useRealTimers();
});

async function advance() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(8000);
  });
}

describe("FrontendUpdateBanner", () => {
  it("installe automatiquement la nouvelle interface puis propose de recharger", async () => {
    vi.useFakeTimers();
    invoke.mockImplementation(async (cmd: string) =>
      cmd === "frontend_update_check" ? { available: true, remote, reason: null } : remote,
    );
    render(<FrontendUpdateBanner />);
    await advance();
    expect(invoke).toHaveBeenCalledWith("frontend_update_install");
    expect(screen.getByText("Nouvelle version de l'interface prête.")).toBeTruthy();
    expect(screen.getByText("Recharger")).toBeTruthy();
  });

  it("propose seulement d'appliquer si l'installation automatique est désactivée", async () => {
    vi.useFakeTimers();
    setAutoApplyUi(false);
    invoke.mockResolvedValue({ available: true, remote, reason: null });
    render(<FrontendUpdateBanner />);
    await advance();
    expect(invoke).not.toHaveBeenCalledWith("frontend_update_install");
    expect(screen.getByText("Appliquer")).toBeTruthy();
  });

  it("reste silencieux si rien n'est applicable ou si la vérification est désactivée", async () => {
    vi.useFakeTimers();
    invoke.mockResolvedValue({ available: false, remote, reason: "déjà à jour" });
    render(<FrontendUpdateBanner />);
    await advance();
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    invoke.mockClear();
    setAutoCheck(false);
    render(<FrontendUpdateBanner />);
    await advance();
    expect(invoke).not.toHaveBeenCalled();
  });
});
