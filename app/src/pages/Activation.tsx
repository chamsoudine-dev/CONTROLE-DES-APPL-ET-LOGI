// Activation de Control Center (version commerciale) : affichée au premier lancement, avant la
// création du coffre, tant qu'aucune licence valide n'est enregistrée sur cet ordinateur.
import * as React from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { call, errorMessage } from "@/lib/api";
import { Alert, Button, Field, Spinner, Textarea } from "@/components/ui";

export interface ActivationStatus {
  required: boolean;
  active: boolean;
  licensee: string | null;
  kind: "perpetual" | "subscription" | "trial" | null;
  expires_at: string | null;
  license_id: string | null;
  error: string | null;
}

export const KIND_LABEL: Record<string, string> = {
  perpetual: "Licence à vie",
  subscription: "Abonnement",
  trial: "Essai",
};

export function ActivationScreen({ status, onActivated }: { status: ActivationStatus; onActivated: (s: ActivationStatus) => void }) {
  const [key, setKey] = React.useState("");
  const [err, setErr] = React.useState(status.error ?? "");
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      onActivated(await call<ActivationStatus>("activation_activate", { key }));
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-7 px-4 py-12">
      <div className="w-full max-w-[480px] rounded-xl border bg-card px-6 py-9 sm:px-8">
        <form onSubmit={submit} className="flex flex-col items-center gap-6">
          <div className="grid h-[52px] w-[52px] place-items-center rounded-[14px] border bg-muted text-primary">
            <KeyRound className="h-6 w-6" />
          </div>
          <div className="space-y-1.5 text-center">
            <h1 className="text-[22px] font-semibold">Activer Control Center</h1>
            <p className="text-sm text-muted-foreground">
              Collez la clé de licence reçue après votre achat (elle commence par <code>v4.public.</code>). Elle est vérifiée sur
              cet ordinateur, sans connexion internet.
            </p>
          </div>
          <div className="w-full">
            <Field label="Clé de licence">
              <Textarea
                aria-label="Clé de licence"
                rows={5}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="v4.public.eyJ…"
                className="text-xs"
                autoFocus
              />
            </Field>
          </div>
          {err && (
            <div className="w-full">
              <Alert tone="destructive">{err}</Alert>
            </div>
          )}
          <Button type="submit" size="lg" className="w-full" disabled={busy || !key.trim()}>
            {busy && <Spinner />} Activer
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Pas encore de licence ? Achetez Control Center auprès du vendeur, puis revenez ici. Une licence perdue ? Le vendeur peut
            la renvoyer à partir de votre reçu.
          </p>
        </form>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" /> Vos données et vos jetons restent chiffrés sur cet appareil
      </p>
    </div>
  );
}
