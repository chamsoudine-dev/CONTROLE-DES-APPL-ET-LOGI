import { call } from "./api";

// Mises à jour de l'application (plugin updater de Tauri).
// La signature minisign et la version signée sont vérifiées par le plugin avec la clé publique
// embarquée : une mise à jour non signée, ou plus ancienne, est refusée.

export type AvailableUpdate = {
  version: string;
  body?: string;
  date?: string;
  downloadAndInstall: (cb?: (e: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void>;
};

const AUTO_KEY = "updates.autoCheck";

/** Vérification automatique au démarrage : activée par défaut. */
export function getAutoCheck(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setAutoCheck(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? "true" : "false");
  } catch {
    // ignoré
  }
}

/** Renvoie la mise à jour disponible, ou null si l'application est à jour. */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  return (await check()) as AvailableUpdate | null;
}

/** Télécharge, vérifie, installe puis relance l'application. */
export async function installUpdate(update: AvailableUpdate, onProgress?: (percent: number) => void) {
  let total = 0;
  let done = 0;
  await update.downloadAndInstall((ev) => {
    if (ev.event === "Started") total = ev.data?.contentLength ?? 0;
    if (ev.event === "Progress") {
      done += ev.data?.chunkLength ?? 0;
      if (total && onProgress) onProgress(Math.round((done / total) * 100));
    }
  });
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

// ---------------------------------------------------------------------------------------------
// Mises à jour de l'INTERFACE depuis GitHub (sans réinstaller l'application).
// Le cœur Rust télécharge la dernière interface publiée par la CI (release `frontend-latest`),
// vérifie sa signature et sa compatibilité avec le binaire installé, puis la sert à la place de
// l'interface intégrée : un rechargement de la fenêtre suffit pour l'afficher.
// ---------------------------------------------------------------------------------------------

export interface FrontendBundleInfo {
  build: number;
  version: string;
  commit: string;
  native_fingerprint: string;
  date: string;
  notes: string;
}

export interface FrontendStatus {
  enabled: boolean;
  dev: boolean;
  active: FrontendBundleInfo | null;
  embedded_build: number;
  embedded_commit: string;
  native_fingerprint: string;
  rolled_back: number | null;
}

export interface FrontendCheck {
  available: boolean;
  remote: FrontendBundleInfo;
  reason: string | null;
}

const UI_AUTO_KEY = "updates.autoApplyUi";

/** Installation automatique des nouvelles versions de l'interface : activée par défaut. */
export function getAutoApplyUi(): boolean {
  try {
    return localStorage.getItem(UI_AUTO_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setAutoApplyUi(on: boolean) {
  try {
    localStorage.setItem(UI_AUTO_KEY, on ? "true" : "false");
  } catch {
    // ignoré
  }
}

export const frontendStatus = () => call<FrontendStatus>("frontend_update_status");
export const checkFrontendUpdate = () => call<FrontendCheck>("frontend_update_check");
export const installFrontendUpdate = () => call<FrontendBundleInfo>("frontend_update_install");
export const resetFrontend = () => call<void>("frontend_update_reset");

/** Confirme au cœur que l'interface a démarré (sinon retour automatique à l'interface intégrée). */
export function confirmFrontendBoot() {
  call<void>("frontend_boot_ok").catch(() => undefined);
}

/** Recharge la fenêtre pour afficher l'interface installée. */
export function reloadInterface() {
  window.location.reload();
}

/** Libellé court d'une interface : « 2.4.0 · a1b2c3d · 06/12/2026 14:05 ». */
export function describeBundle(b: Pick<FrontendBundleInfo, "version" | "commit" | "build">): string {
  const parts = [b.version, b.commit.slice(0, 7)];
  if (b.build > 0) parts.push(new Date(b.build * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }));
  return parts.filter(Boolean).join(" · ");
}
