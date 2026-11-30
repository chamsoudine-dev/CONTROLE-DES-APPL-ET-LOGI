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
