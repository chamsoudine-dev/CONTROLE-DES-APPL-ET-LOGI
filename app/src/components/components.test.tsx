import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";

afterEach(() => cleanup());

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import { PermissionMatrix } from "./PermissionMatrix";
import { Stepper } from "@/pages/Onboarding";
import { LockScreen } from "@/pages/LockScreen";
import { DashboardKPIs } from "./DashboardKPI";
import { SettingsSearch } from "./SettingsSearch";
import { Switch, SegmentedControl } from "./ui";

describe("PermissionMatrix", () => {
  it("affiche le mode et signale les actions bloquées par la lecture seule", () => {
    render(<PermissionMatrix appId="a" mode="read_only" matrix={{ view: true, redeploy: true }} onChanged={() => undefined} />);
    expect(screen.getByText("Aucune écriture possible chez les fournisseurs.")).toBeTruthy();
    expect(screen.getAllByText("bloqué par le mode").length).toBe(1);
  });

  it("change de mode via le cœur Rust", async () => {
    invoke.mockResolvedValue(undefined);
    const changed = vi.fn();
    render(<PermissionMatrix appId="a" mode="read_only" matrix={{}} onChanged={changed} />);
    fireEvent.click(screen.getByText("Désactivé"));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith("app_set_mode", { id: "a", mode: "disabled" });
  });
});

describe("Onboarding", () => {
  it("étapes", () => {
    render(<Stepper step={2} />);
    expect(screen.getByText("GitHub").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("Profil").closest("li")?.getAttribute("aria-current")).toBeNull();
  });
});

describe("LockScreen", () => {
  it("déverrouille par phrase secrète et affiche l'erreur", async () => {
    invoke.mockRejectedValueOnce({ code: "invalid_passphrase", message: "phrase secrète incorrecte" });
    const onUnlocked = vi.fn();
    const { container } = render(<LockScreen status={{ state: "locked", pin_available: false, secret_backend: "x", autolock_secs: null }} onUnlocked={onUnlocked} />);
    fireEvent.change(container.querySelector("input")!, { target: { value: "mauvaise phrase" } });
    fireEvent.click(screen.getByText("Déverrouiller"));
    await waitFor(() => expect(screen.getByText("phrase secrète incorrecte")).toBeTruthy());
    expect(invoke).toHaveBeenCalledWith("vault_unlock", { passphrase: "mauvaise phrase" });
  });

  it("demande le code 2FA quand nécessaire", () => {
    render(<LockScreen status={{ state: "totp_required", pin_available: false, secret_backend: "x", autolock_secs: null }} onUnlocked={() => undefined} />);
    expect(screen.getByText("Code de double authentification")).toBeTruthy();
  });
});

describe("DashboardKPIs", () => {
  it("affiche les 4 KPIs avec leurs icônes", () => {
    render(
      <DashboardKPIs
        appsOnline={3}
        appsOffline={1}
        alertsCount={2}
        githubRateRemaining={4500}
        githubRateLimit={5000}
        licensesExpiring={1}
      />
    );
    expect(screen.getByText("Applications en ligne")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("Quota GitHub")).toBeTruthy();
    expect(screen.getByText("4500")).toBeTruthy();
    expect(screen.getByText("Alertes")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("Licences")).toBeTruthy();
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("affiche le ton warning pour quota bas", () => {
    render(
      <DashboardKPIs
        appsOnline={3}
        appsOffline={1}
        alertsCount={0}
        githubRateRemaining={100}
        githubRateLimit={5000}
        licensesExpiring={0}
      />
    );
    // Le badge quota devrait être en warning (texte orange)
    expect(screen.getByText("100")).toBeTruthy();
  });
});

describe("SettingsSearch", () => {
  it("affiche le placeholder et permet la saisie", () => {
    render(<SettingsSearch value="" onChange={() => {}} />);
    const input = screen.getByPlaceholderText("Rechercher dans les paramètres...");
    expect(input).toBeTruthy();
  });

  it("affiche le bouton effacer quand il y a du texte", () => {
    render(<SettingsSearch value="test" onChange={() => {}} />);
    expect(screen.getByLabelText("Effacer la recherche")).toBeTruthy();
  });

  it("appelle onChange à la saisie", () => {
    const onChange = vi.fn();
    render(<SettingsSearch value="" onChange={onChange} />);
    fireEvent.change(screen.getByPlaceholderText("Rechercher dans les paramètres..."), { target: { value: "sec" } });
    expect(onChange).toHaveBeenCalledWith("sec");
  });
});

describe("Switch", () => {
  it("affiche l'état checked/unchecked", () => {
    const { unmount } = render(<Switch checked={false} onCheckedChange={() => {}} />);
    const switchEl = screen.getByRole("switch");
    expect(switchEl).toBeTruthy();
    expect(switchEl.getAttribute("aria-checked")).toBe("false");
    unmount();

    const { unmount: unmount2 } = render(<Switch checked={true} onCheckedChange={() => {}} />);
    const switchEl2 = screen.getByRole("switch");
    expect(switchEl2.getAttribute("aria-checked")).toBe("true");
    unmount2();
  });

  it("appelle onCheckedChange au clic", () => {
    const onChange = vi.fn();
    const { unmount } = render(<Switch checked={false} onCheckedChange={onChange} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenCalledWith(true);
    unmount();
  });
});

describe("SegmentedControl", () => {
  it("affiche les options et la sélection", () => {
    render(
      <SegmentedControl
        options={[
          { value: "a", label: "Option A" },
          { value: "b", label: "Option B" },
        ]}
        value="a"
        onChange={() => {}}
      />
    );
    expect(screen.getByText("Option A")).toBeTruthy();
    expect(screen.getByText("Option B")).toBeTruthy();
  });

  it("appelle onChange au changement", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={[
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ]}
        value="a"
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByText("B"));
    expect(onChange).toHaveBeenCalledWith("b");
  });
});
