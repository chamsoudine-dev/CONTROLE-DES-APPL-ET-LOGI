// Mises à jour de l'interface depuis GitHub : carte des Paramètres et bandeau automatique.
import * as React from "react";
import { RefreshCw, Sparkles, X } from "lucide-react";
import { errorMessage } from "@/lib/api";
import {
  checkFrontendUpdate,
  describeBundle,
  frontendStatus,
  getAutoApplyUi,
  getAutoCheck,
  installFrontendUpdate,
  reloadInterface,
  resetFrontend,
  type FrontendBundleInfo,
  type FrontendCheck,
  type FrontendStatus,
} from "@/lib/updates";
import { Alert, Button, Spinner } from "./ui";

/** Intervalle de vérification pendant que l'application reste ouverte. */
const RECHECK_MS = 30 * 60 * 1000;

export function FrontendUpdateCard() {
  const [status, setStatus] = React.useState<FrontendStatus | null>(null);
  const [check, setCheck] = React.useState<FrontendCheck | null>(null);
  const [busy, setBusy] = React.useState<"" | "checking" | "installing" | "resetting">("");
  const [installed, setInstalled] = React.useState<FrontendBundleInfo | null>(null);
  const [err, setErr] = React.useState("");

  const refresh = React.useCallback(() => {
    frontendStatus()
      .then((s) => s && setStatus(s))
      .catch(() => undefined);
  }, []);
  React.useEffect(refresh, [refresh]);

  async function doCheck() {
    setErr("");
    setBusy("checking");
    try {
      setCheck(await checkFrontendUpdate());
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  async function doInstall() {
    setErr("");
    setBusy("installing");
    try {
      const info = await installFrontendUpdate();
      setInstalled(info);
      setCheck(null);
      refresh();
    } catch (e) {
      setErr(`Mise à jour de l'interface refusée ou échouée : ${errorMessage(e)}`);
    } finally {
      setBusy("");
    }
  }

  async function doReset() {
    setErr("");
    setBusy("resetting");
    try {
      await resetFrontend();
      reloadInterface();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy("");
    }
  }

  const current = status?.active
    ? `${describeBundle(status.active)} (depuis GitHub)`
    : status
      ? `intégrée à l'application${status.embedded_commit ? ` · ${status.embedded_commit.slice(0, 7)}` : ""}`
      : "?";

  return (
    <div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">Interface (mise à jour instantanée)</h3>
          <p className="text-sm">
            Interface en cours : <b>{current}</b>
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={doCheck} disabled={!!busy || status?.enabled === false}>
          {busy === "checking" && <Spinner />} Rechercher sur GitHub
        </Button>
      </div>

      {status?.enabled === false && (
        <Alert tone="warning">
          Mises à jour de l'interface désactivées : cette version de l'application ne contient pas de clé publique de
          signature (variable <code>TAURI_UPDATER_PUBKEY</code> du dépôt).
        </Alert>
      )}
      {status?.rolled_back && (
        <Alert tone="warning">
          La dernière interface installée n'a pas réussi à démarrer : retour automatique à l'interface précédente.
        </Alert>
      )}

      {check && !check.available && (
        <Alert tone={check.reason?.includes("déjà") ? "success" : "default"}>
          {check.reason ?? "Aucune nouvelle interface."}
        </Alert>
      )}
      {check?.available && (
        <div className="space-y-2">
          <Alert>Nouvelle interface disponible : {describeBundle(check.remote)}.</Alert>
          {check.remote.notes && (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border bg-muted p-3 text-xs">
              {check.remote.notes}
            </pre>
          )}
          <Button onClick={doInstall} disabled={!!busy}>
            {busy === "installing" ? (
              <>
                <Spinner /> Téléchargement…
              </>
            ) : (
              "Installer l'interface"
            )}
          </Button>
        </div>
      )}

      {installed && (
        <Alert tone="success">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Interface {describeBundle(installed)} installée. Rechargez pour l'afficher.</span>
            <Button size="sm" onClick={reloadInterface}>
              <RefreshCw className="h-4 w-4" /> Recharger maintenant
            </Button>
          </div>
        </Alert>
      )}

      {status?.active && (
        <Button size="sm" variant="ghost" onClick={doReset} disabled={!!busy}>
          {busy === "resetting" && <Spinner />} Revenir à l'interface intégrée
        </Button>
      )}
      {err && <Alert tone="destructive">{err}</Alert>}
      <p className="text-xs text-muted-foreground">
        Chaque modification de l'interface poussée sur GitHub est publiée automatiquement, signée (minisign) et
        appliquée ici sans réinstaller l'application. Une interface construite pour un autre code natif est refusée :
        installez alors la mise à jour complète ci-dessus.
      </p>
    </div>
  );
}

/**
 * Bandeau : vérifie au démarrage puis toutes les 30 minutes. Si l'installation automatique est
 * activée, la nouvelle interface est installée en arrière-plan et l'utilisateur choisit quand
 * recharger ; sinon un bouton propose de l'appliquer. Erreurs (hors ligne…) ignorées.
 */
export function FrontendUpdateBanner() {
  const [available, setAvailable] = React.useState<FrontendBundleInfo | null>(null);
  const [ready, setReady] = React.useState<FrontendBundleInfo | null>(null);
  const [hidden, setHidden] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    if (!getAutoCheck()) return;
    let cancelled = false;
    const run = async () => {
      try {
        const c = await checkFrontendUpdate();
        if (cancelled || !c?.available) return;
        if (getAutoApplyUi()) {
          const info = await installFrontendUpdate();
          if (!cancelled) setReady(info);
        } else {
          setAvailable(c.remote);
        }
        setHidden(false);
      } catch {
        // hors ligne, rien de publié, clé absente : silencieux
      }
    };
    const first = setTimeout(run, 8000);
    const every = setInterval(run, RECHECK_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);

  if (hidden || (!ready && !available)) return null;

  async function apply() {
    setBusy(true);
    setErr("");
    try {
      await installFrontendUpdate();
      reloadInterface();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-primary/25 bg-primary/10 px-4 py-3 text-sm">
      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <span className="font-medium">
          {ready ? "Nouvelle version de l'interface prête." : "Nouvelle version de l'interface disponible."}
        </span>{" "}
        <span className="text-muted-foreground">
          {err
            ? `Installation impossible : ${err}`
            : ready
              ? "Rechargez pour l'afficher (sinon elle s'appliquera au prochain lancement)."
              : "Elle s'applique sans réinstaller l'application."}
        </span>
      </div>
      {ready ? (
        <Button size="sm" onClick={reloadInterface}>
          <RefreshCw className="h-4 w-4" /> Recharger
        </Button>
      ) : (
        <Button size="sm" onClick={apply} disabled={busy}>
          {busy && <Spinner />} Appliquer
        </Button>
      )}
      {!busy && (
        <button
          type="button"
          aria-label="Plus tard"
          onClick={() => setHidden(true)}
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
