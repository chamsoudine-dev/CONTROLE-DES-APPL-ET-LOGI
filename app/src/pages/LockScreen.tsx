// Écran de verrouillage : phrase secrète, PIN, puis code TOTP si la 2FA est active.
import * as React from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { call, errorMessage, type VaultStatus } from "@/lib/api";
import { Alert, Button, Field, Input, Spinner } from "@/components/ui";
import { cn } from "@/lib/utils";

export function LockScreen({ status, onUnlocked }: { status: VaultStatus; onUnlocked: () => void }) {
  const [mode, setMode] = React.useState<"pass" | "pin">(status.pin_available ? "pin" : "pass");
  const [secret, setSecret] = React.useState("");
  const [code, setCode] = React.useState("");
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const needTotp = status.state === "totp_required";
  const numeric = needTotp || mode === "pin";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (needTotp) {
        await call("vault_complete_totp", { code });
      } else if (mode === "pin") {
        await call("vault_unlock_pin", { pin: secret });
      } else {
        await call("vault_unlock", { passphrase: secret });
      }
      setSecret("");
      setCode("");
      onUnlocked();
    } catch (e) {
      setErr(errorMessage(e));
      setSecret("");
      onUnlocked(); // rafraîchit l'état (ex. passage en attente TOTP, PIN désactivé)
    } finally {
      setBusy(false);
    }
  }

  const minutes = status.autolock_secs ? Math.round(status.autolock_secs / 60) : null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-7 px-4 py-12">
      <div className="w-full max-w-[400px] rounded-xl border bg-card px-6 py-9 text-center sm:px-8">
        <form onSubmit={submit} className="flex flex-col items-center gap-6">
          <div className="grid h-[52px] w-[52px] place-items-center rounded-[14px] border bg-muted text-primary">
            <Lock className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[22px] font-semibold">{needTotp ? "Vérification en deux étapes" : "Control Center verrouillé"}</h1>
            <p className="text-sm text-muted-foreground">
              {needTotp
                ? "Saisissez le code à 6 chiffres de votre application d'authentification."
                : minutes
                  ? `Le coffre se verrouille après ${minutes} min d'inactivité.`
                  : "Déverrouillez le coffre pour continuer."}
            </p>
          </div>
          <div className="w-full text-left">
            {needTotp ? (
              <Field label="Code de double authentification">
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  className="h-12 text-center font-mono text-xl tracking-[0.5em]"
                  autoFocus
                />
              </Field>
            ) : (
              <Field label={mode === "pin" ? "PIN" : "Phrase secrète"}>
                <Input
                  type="password"
                  inputMode={mode === "pin" ? "numeric" : undefined}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  className={cn("h-12", numeric && "text-center font-mono text-xl tracking-[0.4em]")}
                  autoFocus
                />
              </Field>
            )}
          </div>
          {err && (
            <div className="w-full text-left">
              <Alert tone="destructive">{err}</Alert>
            </div>
          )}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy && <Spinner />} Déverrouiller
          </Button>
          {!needTotp && status.pin_available && (
            <button
              type="button"
              className="text-sm text-primary hover:underline"
              onClick={() => {
                setSecret("");
                setMode(mode === "pin" ? "pass" : "pin");
              }}
            >
              {mode === "pin" ? "Utiliser la phrase secrète à la place" : "Utiliser le PIN"}
            </button>
          )}
        </form>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" /> Chiffré localement sur cet appareil
      </p>
    </div>
  );
}
