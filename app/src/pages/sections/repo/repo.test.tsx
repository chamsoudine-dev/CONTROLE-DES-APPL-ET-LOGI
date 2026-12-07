import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (cmd: string, args: unknown) => invoke(cmd, args) }));

import { RepoSection } from "../RepoSection";
import { nextVersions } from "./RepoReleases";
import { suggestBranch } from "./RepoFiles";
import { pickVercelProject, type VercelProject } from "@/components/ServiceEditor";
import type { AppDetail } from "@/lib/api";

afterEach(() => {
  cleanup();
  invoke.mockReset();
});

describe("aides", () => {
  it("propose les versions suivantes à partir des tags", () => {
    expect(nextVersions(["v1.2.3", "v1.10.0", "test", "v1.9.9"])).toEqual({
      patch: "v1.10.1",
      minor: "v1.11.0",
      major: "v2.0.0",
      latest: "v1.10.0",
    });
    expect(nextVersions([]).patch).toBe("v0.1.0");
    expect(nextVersions(["2.0.0"]).minor).toBe("2.1.0");
  });

  it("propose un nom de branche valide", () => {
    expect(suggestBranch("src/pages/Mon Fichier.tsx", new Date("2026-12-07T08:30:00Z"))).toBe("cc/mon-fichier-202612070830");
  });

  it("présélectionne le projet Vercel relié au dépôt", () => {
    const p = (id: string, repo: string | null): VercelProject => ({ id, name: id, team_id: null, team_name: null, repo, framework: null, url: null });
    expect(pickVercelProject([p("a", "me/x"), p("b", "Me/App")], "me/app")?.id).toBe("b");
    expect(pickVercelProject([p("a", null)], "me/app")?.id).toBe("a");
    expect(pickVercelProject([p("a", null), p("b", null)], "me/app")).toBeUndefined();
  });
});

function detail(editCode: boolean): AppDetail {
  return {
    app: { id: "app1", name: "App", description: "", icon: null, urls: [], repo: "me/app", access_mode: "read_write" },
    matrix: { view: true, release: true, redeploy: true, edit_code: editCode },
    connectors: [{ id: "gh1", app_id: "app1", provider: "github", category: "code", config: {}, secret_id: null }],
    secrets: [],
    supabase_connection: null,
  } as unknown as AppDetail;
}

function mockGitHub() {
  invoke.mockImplementation(async (cmd: string, args: { kind?: string; action?: string; params?: Record<string, unknown> }) => {
    if (cmd === "repo_events") return [];
    if (cmd === "connector_query") {
      switch (args.kind) {
        case "overview":
          return { default_branch: "main", html_url: "https://github.com/me/app", private: true };
        case "branches":
          return [{ name: "dev" }, { name: "main" }];
        case "tree":
          return [
            { name: "src", path: "src", type: "dir", size: 0, sha: "d" },
            { name: "README.md", path: "README.md", type: "file", size: 6, sha: "r1" },
          ];
        case "file":
          return { path: "README.md", name: "README.md", sha: "r1", size: 6, html_url: "u", binary: false, too_large: false, text: "Bonjour\n" };
      }
    }
    if (cmd === "action_prepare") return { token: "t", preview: "aperçu", policy_action: "edit_code", destructive: false };
    return null;
  });
}

async function openFilesTab() {
  render(<RepoSection detail={detail(true)} reload={() => undefined} />);
  await act(async () => undefined);
  fireEvent.click(await screen.findByRole("tab", { name: "Fichiers" }));
  await act(async () => undefined);
}

describe("RepoSection", () => {
  it("affiche les 5 onglets et la branche principale en premier", async () => {
    mockGitHub();
    render(<RepoSection detail={detail(true)} reload={() => undefined} />);
    await act(async () => undefined);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Activité", "Workflows", "Exécutions", "Releases", "Fichiers"]);
    const branch = screen.getByLabelText("Branche") as HTMLSelectElement;
    expect(branch.value).toBe("main");
    expect(branch.options[0]?.textContent).toContain("(principale)");
  });

  it("ouvre un fichier, montre les changements et prépare un commit sur une nouvelle branche", async () => {
    mockGitHub();
    await openFilesTab();
    fireEvent.click(screen.getByText("README.md"));
    await act(async () => undefined);
    const editor = screen.getByLabelText("Contenu de README.md") as HTMLTextAreaElement;
    expect(editor.value).toBe("Bonjour\n");
    fireEvent.change(editor, { target: { value: "Bonjour\nle monde\n" } });
    expect(screen.getByText(/modifié · \+1 \/ −0/)).toBeTruthy();
    fireEvent.click(screen.getByText("Voir les changements"));
    expect(screen.getByLabelText("Changements").textContent).toContain("le monde");
    fireEvent.click(screen.getByText(/Sur une nouvelle branche/));
    fireEvent.click(screen.getByText("Envoyer…"));
    await act(async () => undefined);
    const prep = invoke.mock.calls.find(([c]) => c === "action_prepare");
    expect(prep?.[1]).toMatchObject({
      connectorId: "gh1",
      action: "commit_file",
      params: {
        path: "README.md",
        branch: "main",
        content: "Bonjour\nle monde\n",
        sha: "r1",
        open_pr: true,
        message: "Mise à jour de README.md",
        diff_stats: "+1 / −0 lignes",
      },
    });
    expect(String((prep?.[1] as { params: { new_branch: string } }).params.new_branch)).toMatch(/^cc\/readme-/);
    // Confirmation obligatoire avant toute écriture.
    expect(screen.getByText("Confirmer l'écriture")).toBeTruthy();
  });

  it("lecture seule tant que « Modifier le code » n'est pas autorisé", async () => {
    mockGitHub();
    render(<RepoSection detail={detail(false)} reload={() => undefined} />);
    await act(async () => undefined);
    fireEvent.click(await screen.findByRole("tab", { name: "Fichiers" }));
    await act(async () => undefined);
    fireEvent.click(screen.getByText("README.md"));
    await act(async () => undefined);
    expect((screen.getByLabelText("Contenu de README.md") as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.getByText(/Modifier le code \(fichiers\)/)).toBeTruthy();
  });
});
