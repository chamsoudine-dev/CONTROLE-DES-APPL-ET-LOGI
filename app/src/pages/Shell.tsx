// Coque de l'application : barre latérale (desktop) / barre inférieure (mobile), barre du haut et page active.
import * as React from "react";
import {
  Bell,
  Boxes,
  Image,
  KeyRound,
  LayoutDashboard,
  Lock,
  Plug,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Settings as SettingsIcon,
  Ticket,
} from "lucide-react";
import { call, type Profile } from "@/lib/api";
import { Alert, Button } from "@/components/ui";
import { UpdateBanner } from "@/components/UpdateBanner";
import { FrontendUpdateBanner } from "@/components/FrontendUpdate";
import { cn } from "@/lib/utils";
import { Settings } from "./Settings";
import { pages, type PageId } from "./registry";

type NavItem = { id: PageId; label: string; short?: string; icon: React.ComponentType<{ className?: string }> };

const NAV: NavItem[] = [
  { id: "dashboard", label: "Tableau de bord", short: "Accueil", icon: LayoutDashboard },
  { id: "keys", label: "Environnements & Clés", short: "Clés", icon: KeyRound },
  { id: "integrations", label: "Intégrations", icon: Plug },
  { id: "licenses", label: "Licences", icon: Ticket },
  { id: "sync", label: "Synchronisation", short: "Sync", icon: RefreshCw },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "media", label: "Médias", icon: Image },
  { id: "audit", label: "Journal d'audit", icon: ScrollText },
];
const SETTINGS: NavItem = { id: "settings", label: "Paramètres", icon: SettingsIcon };
const ADD_APP: NavItem = { id: "add-app", label: "Ajouter une appli", icon: Plus };
const MOBILE: PageId[] = ["dashboard", "keys", "licenses", "sync", "settings"];

export interface Nav {
  go: (page: PageId, appId?: string) => void;
}

export function Shell({ profile, onLock, onChanged }: { profile: Profile | null; onLock: () => void; onChanged: () => void }) {
  const [page, setPage] = React.useState<PageId>("dashboard");
  const [appId, setAppId] = React.useState<string | undefined>();
  const nav: Nav = React.useMemo(() => ({ go: (p, a) => { setPage(p); setAppId(a); } }), []);
  const Page = pages[page];
  const [integrity, setIntegrity] = React.useState<{ compromised: boolean; indicators: string[] } | null>(null);
  React.useEffect(() => {
    call<{ compromised: boolean; indicators: string[] }>("device_integrity").then(setIntegrity).catch(() => undefined);
  }, []);
  // Navigation demandée par une page sans accès à `nav` (ex. Paramètres → Journal d'audit).
  React.useEffect(() => {
    const go = (e: Event) => nav.go((e as CustomEvent<PageId>).detail);
    window.addEventListener("cc:navigate", go);
    return () => window.removeEventListener("cc:navigate", go);
  }, [nav]);

  const active = (id: PageId) => page === id || (id === "dashboard" && page === "app");
  const name = profile?.display_name || "Moi";

  const item = (n: NavItem) => (
    <button
      key={n.id}
      data-page={n.id}
      onClick={() => nav.go(n.id)}
      aria-current={active(n.id) ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors",
        active(n.id) ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      <n.icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{n.label}</span>
    </button>
  );

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r bg-sidebar px-3 py-5 md:flex">
        <div className="flex items-center gap-2.5 px-2">
          <div className="grid h-7 w-7 place-items-center rounded-md bg-primary text-primary-foreground">
            <Boxes className="h-4 w-4" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-semibold">Control Center</div>
            <div className="text-xs text-muted-foreground">Coffre local</div>
          </div>
        </div>
        <nav aria-label="Navigation principale" className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {NAV.map(item)}
        </nav>
        <div className="flex flex-col gap-0.5">
          {item(SETTINGS)}
          <div className="mt-2 flex items-center gap-2.5 rounded-lg border p-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
              {name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-medium">{name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {profile?.github_login ? `@${profile.github_login}` : "GitHub non connecté"}
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b bg-background/85 px-4 py-3 backdrop-blur sm:px-8">
          <CommandSearch items={[...NAV, ADD_APP, SETTINGS]} onPick={(id) => nav.go(id)} />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-success/25 bg-success/10 px-2.5 py-1 text-xs text-success lg:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
              Coffre déverrouillé
            </span>
            <Button variant="outline" size="sm" onClick={onLock} className="hidden md:inline-flex">
              <Lock className="h-3.5 w-3.5" /> Verrouiller
            </Button>
            <Button size="sm" onClick={() => nav.go("add-app")}>
              <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Ajouter une appli</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 pb-24 md:pb-12">
          <div className="mx-auto w-full max-w-[1180px] px-4 pt-6 sm:px-8 sm:pt-7">
            <UpdateBanner />
            <FrontendUpdateBanner />
            {integrity?.compromised && (
              <div className="mb-5">
                <Alert tone="destructive">
                  Appareil rooté / jailbreaké détecté : le trousseau du système ne protège plus correctement vos secrets.
                  Évitez d'y stocker des clés de production.
                </Alert>
              </div>
            )}
            {page === "settings" ? <Settings onChanged={onChanged} /> : <Page nav={nav} appId={appId} />}
          </div>
        </main>
      </div>

      <nav
        aria-label="Navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t bg-sidebar/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {[...NAV, SETTINGS]
          .filter((n) => MOBILE.includes(n.id))
          .map((n) => (
            <button
              key={n.id}
              onClick={() => nav.go(n.id)}
              aria-current={active(n.id) ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[10px]",
                active(n.id) ? "text-primary" : "text-muted-foreground",
              )}
            >
              <n.icon className="h-5 w-5" />
              <span className="w-full truncate text-center">{n.short ?? n.label}</span>
            </button>
          ))}
        <button onClick={onLock} className="flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[10px] text-muted-foreground">
          <Lock className="h-5 w-5" /> <span className="w-full truncate text-center">Verrouiller</span>
        </button>
      </nav>
    </div>
  );
}

/** Recherche rapide : Ctrl/⌘ K, flèches pour choisir, Entrée pour ouvrir la page. */
function CommandSearch({ items, onPick }: { items: NavItem[]; onPick: (id: PageId) => void }) {
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [sel, setSel] = React.useState(0);
  const ref = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const results = items.filter((i) => norm(i.label).includes(norm(q.trim())));

  const pick = (id: PageId) => {
    onPick(id);
    setQ("");
    setOpen(false);
    ref.current?.blur();
  };

  return (
    <div className="relative w-full max-w-md">
      <label className="flex h-9 items-center gap-2 rounded-md border border-input bg-card px-3 text-muted-foreground focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20">
        <Search className="h-4 w-4 shrink-0" />
        <input
          ref={ref}
          type="text"
          value={q}
          placeholder="Aller à une page…"
          aria-label="Recherche rapide"
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            else if (e.key === "Enter" && results[sel]) { e.preventDefault(); pick(results[sel].id); }
            else if (e.key === "Escape") { setOpen(false); ref.current?.blur(); }
          }}
        />
        <kbd className="hidden rounded border border-input px-1.5 py-0.5 font-mono text-[11px] sm:inline">Ctrl K</kbd>
      </label>
      {open && (
        <ul
          role="listbox"
          className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-lg border bg-card p-1 shadow-lg animate-in fade-in-0 zoom-in-95"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">Aucun résultat</li>
          ) : (
            results.map((r, i) => (
              <li key={r.id} role="option" aria-selected={i === sel}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => pick(r.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm",
                    i === sel ? "bg-muted text-foreground" : "text-muted-foreground",
                  )}
                >
                  <r.icon className="h-4 w-4" /> {r.label}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
