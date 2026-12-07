// Paramètres → licence de Control Center (versions commerciales uniquement).
import * as React from "react";
import { BadgeCheck } from "lucide-react";
import { call, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { KIND_LABEL, type ActivationStatus } from "@/pages/Activation";
import { Alert, Button } from "./ui";

export function ActivationCard() {
  const [st, setSt] = React.useState<ActivationStatus | null>(null);
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    call<ActivationStatus>("activation_status")
      .then((s) => setSt(s ?? null))
      .catch(() => undefined);
  }, []);
  if (!st?.required) return null;

  async function deactivate() {
    if (!window.confirm("Retirer la licence de cet ordinateur ? L'application demandera une clé au prochain démarrage.")) return;
    try {
      setSt(await call<ActivationStatus>("activation_deactivate"));
      window.location.reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <div className="space-y-2 border-b pb-4">
      <h3 className="flex items-center gap-2 font-medium">
        <BadgeCheck className="h-4 w-4 text-success" /> Licence Control Center
      </h3>
      <p className="text-sm">
        {st.licensee ? <>Titulaire : <b>{st.licensee}</b></> : "Aucune licence valide"}
        {st.kind ? ` · ${KIND_LABEL[st.kind] ?? st.kind}` : ""}
        {st.expires_at ? ` · expire le ${formatDate(st.expires_at)}` : st.kind ? " · sans date d'expiration" : ""}
        {st.license_id ? ` · n° ${st.license_id}` : ""}
      </p>
      {st.error && <Alert tone="warning">{st.error}</Alert>}
      {err && <Alert tone="destructive">{err}</Alert>}
      <Button size="sm" variant="ghost" onClick={deactivate}>
        Retirer la licence de cet ordinateur
      </Button>
    </div>
  );
}
