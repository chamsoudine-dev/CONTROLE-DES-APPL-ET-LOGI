import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (cmd: string, args: unknown) => invoke(cmd, args) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => undefined) }));

import App from "@/App";

afterEach(() => {
  cleanup();
  invoke.mockReset();
});

const locked = { required: true, active: false, licensee: null, kind: null, expires_at: null, license_id: null, error: null };

describe("Activation", () => {
  it("demande la licence avant tout, puis passe à l'assistant une fois activée", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "activation_status") return locked;
      if (cmd === "activation_activate") return { ...locked, active: true, licensee: "Awa" };
      if (cmd === "vault_status") return { state: "uninitialized", pin_available: false, secret_backend: "os", autolock_secs: null };
      return null;
    });
    render(<App />);
    await act(async () => undefined);
    expect(screen.getByText("Activer Control Center")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Clé de licence"), { target: { value: "v4.public.abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Activer" }));
    await act(async () => undefined);
    expect(invoke).toHaveBeenCalledWith("activation_activate", { key: "v4.public.abc" });
    expect(screen.queryByText("Activer Control Center")).toBeNull();
  });

  it("affiche l'erreur d'une clé refusée", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "activation_status") return locked;
      if (cmd === "activation_activate") throw { code: "validation", message: "clé de licence invalide" };
      if (cmd === "vault_status") return { state: "uninitialized", pin_available: false, secret_backend: "os", autolock_secs: null };
      return null;
    });
    render(<App />);
    await act(async () => undefined);
    fireEvent.change(screen.getByLabelText("Clé de licence"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Activer" }));
    await act(async () => undefined);
    expect(screen.getByText("clé de licence invalide")).toBeTruthy();
  });

  it("version sans exigence de licence : pas d'écran d'activation", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "activation_status") return { ...locked, required: false, active: true };
      if (cmd === "vault_status") return { state: "locked", pin_available: false, secret_backend: "os", autolock_secs: 600 };
      return null;
    });
    render(<App />);
    await act(async () => undefined);
    expect(screen.queryByText("Activer Control Center")).toBeNull();
    expect(screen.getByText("Control Center verrouillé")).toBeTruthy();
  });
});
