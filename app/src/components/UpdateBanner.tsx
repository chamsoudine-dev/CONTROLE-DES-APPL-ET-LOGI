// Bandeau « nouvelle version disponible » : vérification discrète quelques secondes après l'ouverture,
// si l'option est activée dans Paramètres → Mises à jour. Les erreurs (hors ligne, aucune release) sont ignorées.
import * as React from "react";
import { Download, X } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { checkForUpdate, getAutoCheck, installUpdate, type AvailableUpdate } from "@/lib/updates";
import { Button, Spinner } from "./ui";

export function UpdateBanner() {
  const [update, setUpdate] = React.useState<AvailableUpdate | null>(null);
  const [hidden, setHidden] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    if (!getAutoCheck()) return;
    let cancelled = false;
    const t = setTimeout(() => {
      checkForUpdate()
        .then((u) => !cancelled && setUpdate(u))
        .catch(() => undefined);
    }, 5000);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  if (!update || hidden) return null;

  async function install() {
    if (!update) return;
    setBusy(true);
    setErr("");
    try {
      await installUpdate(update, setProgress);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-primary/25 bg-primary/10 px-4 py-3 text-sm">
      <Download className="h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <span className="font-medium">Control Center {update.version} est disponible.</span>{" "}
        <span className="text-muted-foreground">
          {err ? `Installation impossible : ${err}` : "Installez-la pour profiter des dernières corrections."}
        </span>
      </div>
      <Button size="sm" onClick={install} disabled={busy}>
        {busy ? (
          <>
            <Spinner /> {progress} %
          </>
        ) : (
          "Mettre à jour"
        )}
      </Button>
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
