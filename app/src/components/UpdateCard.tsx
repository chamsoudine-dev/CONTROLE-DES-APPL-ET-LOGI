// Mises à jour : version installée, vérification manuelle, notes de version, installation.
import * as React from "react";
import { call, errorMessage } from "@/lib/api";
import { checkForUpdate, installUpdate, type AvailableUpdate } from "@/lib/updates";
import { Alert, Button, Spinner } from "./ui";

export function UpdateCard() {
  const [version, setVersion] = React.useState("");
  const [update, setUpdate] = React.useState<AvailableUpdate | null>(null);
  const [state, setState] = React.useState<"idle" | "checking" | "none" | "downloading">("idle");
  const [progress, setProgress] = React.useState(0);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    call<string>("app_version").then(setVersion).catch(() => undefined);
  }, []);

  async function check() {
    setErr("");
    setState("checking");
    try {
      const u = await checkForUpdate();
      setUpdate(u);
      setState(u ? "idle" : "none");
    } catch (e) {
      setErr(errorMessage(e));
      setState("idle");
    }
  }

  async function install() {
    if (!update) return;
    setState("downloading");
    try {
      await installUpdate(update, setProgress);
    } catch (e) {
      setErr(`Mise à jour refusée ou échouée : ${errorMessage(e)}`);
      setState("idle");
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          Version installée : <b>{version || "?"}</b>
        </p>
        <Button size="sm" variant="outline" onClick={check} disabled={state === "checking" || state === "downloading"}>
          {state === "checking" && <Spinner />} Rechercher une mise à jour
        </Button>
      </div>
      {state === "none" && <Alert tone="success">Vous avez la dernière version.</Alert>}
      {update && (
        <div className="space-y-2">
          <Alert>
            Version {update.version} disponible{update.date ? ` (${update.date.slice(0, 10)})` : ""}.
          </Alert>
          {update.body && (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border bg-muted p-3 text-xs">{update.body}</pre>
          )}
          <Button onClick={install} disabled={state === "downloading"}>
            {state === "downloading" ? `Téléchargement… ${progress} %` : "Mettre à jour et redémarrer"}
          </Button>
        </div>
      )}
      {err && <Alert tone="destructive">{err}</Alert>}
      <p className="text-xs text-muted-foreground">
        Chaque mise à jour est signée (minisign) ; la signature et la version sont vérifiées avant installation
        (protection contre les mises à jour piégées et les retours en arrière).
      </p>
    </div>
  );
}
