// Thème de l'interface : « dark » (par défaut, Graphite), « light » ou « system ».
export type ThemeChoice = "dark" | "light" | "system";

const KEY = "theme";
let media: MediaQueryList | null = null;
let onMediaChange: (() => void) | null = null;

export function getTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dark" || v === "light" || v === "system") return v;
  } catch {
    // stockage indisponible : valeur par défaut
  }
  return "dark";
}

/** Pose data-theme sur <html> et suit le système quand le choix est « system ». */
export function applyTheme(choice: ThemeChoice = getTheme()) {
  const root = document.documentElement;
  if (media && onMediaChange) media.removeEventListener("change", onMediaChange);
  media = onMediaChange = null;
  if (choice === "system") {
    media = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
    onMediaChange = () => root.setAttribute("data-theme", media?.matches ? "dark" : "light");
    onMediaChange();
    media?.addEventListener("change", onMediaChange);
  } else {
    root.setAttribute("data-theme", choice);
  }
}

export function setTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // ignoré
  }
  applyTheme(choice);
}
