// Section Gmail strictement facultative (Lot 2) : découverte en mémoire volatile uniquement,
// aucune persistance d'e-mails, aucune connexion automatique à Supabase.
import * as React from "react";
import { listen } from "@tauri-apps/api/event";
import { Mail, Plus, RefreshCw, Search, Settings2, ShieldCheck, Unplug } from "lucide-react";
import {
  call,
  errorMessage,
  type ExternalAccount,
  type GmailDiscoveryView,
  type OAuthConfigView,
  type OAuthFinishedEvent,
  type OAuthStartResponse,
} from "@/lib/api";
import { Alert, Badge, Button, Field, Input, Modal, Select, Spinner } from "@/components/ui";
import { useReauth } from "@/components/Reauth";

export function GmailDiscoverySection({
  googleAccounts,
  googleCfg,
  onReload,
  onSuggestSupabase,
}: {
  googleAccounts: ExternalAccount[];
  googleCfg: OAuthConfigView | null;
  onReload: () => Promise<void>;
  onSuggestSupabase: (suggestedLabel?: string) => void;
}) {
  const [configuring, setConfiguring] = React.useState(false);
  const [flow, setFlow] = React.useState<OAuthStartResponse | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<GmailDiscoveryView | null>(null);
  const [err, setErr] = React.useState("");
  const [info, setInfo] = React.useState("");
  const reauth = useReauth();

  React.useEffect(() => {
    if (!flow) return;
    let unlisten: (() => void) | undefined;
    listen<OAuthFinishedEvent>("oauth-account-finished", (ev) => {
      if (ev.payload.flow_id !== flow.flow_id) return;
      setFlow(null);
      if (ev.payload.ok && ev.payload.account) {
        setInfo(`Compte Google « ${ev.payload.account.label} » connecté pour la découverte.`);
        onReload().catch(() => undefined);
      } else {
        setErr(ev.payload.error ?? "Échec de la connexion Gmail.");
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [flow, onReload]);

  async function connectGmail() {
    setErr("");
    setInfo("");
    try {
      const res = await call<OAuthStartResponse>("account_oauth_start", {
        provider: "google",
        label: null,
        renewAccountId: null,
      });
      setFlow(res);
      window.open(res.authorize_url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  async function scan(accountId: string) {
    setBusyId(accountId);
    setErr("");
    setInfo("");
    try {
      const res = await call<GmailDiscoveryView>("gmail_discover_supabase", { accountId });
      setReport(res);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function disconnect(acc: ExternalAccount) {
    setErr("");
    setInfo("");
    try {
      await reauth(() => call("account_disconnect", { id: acc.id }));
      if (report?.account_id === acc.id) setReport(null);
      setInfo(`Compte Gmail « ${acc.label} » déconnecté et révoqué.`);
      await onReload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <section className="space-y-4 rounded-lg border border-dashed bg-card/50 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            <h2 className="text-[15px] font-semibold">Découverte Gmail (Optionnel)</h2>
            <Badge tone="muted">facultatif · lecture seule</Badge>
            <Badge tone={googleCfg?.configured ? "success" : "warning"}>
              {googleCfg?.configured ? "Client Google configuré" : "Client Google à configurer"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Identifie vos adresses et liens Dashboard liés à Supabase pour vous proposer une connexion OAuth Supabase manuelle. Jamais requis pour utiliser Supabase.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setConfiguring(true)}>
            <Settings2 className="h-3.5 w-3.5" /> Paramètres Google OAuth
          </Button>
          <Button size="sm" variant="outline" disabled={!googleCfg?.configured || !!flow} onClick={connectGmail}>
            <Plus className="h-3.5 w-3.5" /> Connecter Gmail
          </Button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <div>
          <b>Gouvernance & limites strictes :</b> permissions demandées : <code>openid email profile</code> +{" "}
          <code>{googleCfg?.scope_mode === "metadata" ? "gmail.metadata" : "gmail.readonly"}</code> (scope restreint Google soumis à vérification OAuth / CASA en distribution publique). Aucun corps d'e-mail n'est stocké en base, aucun mot de passe ou jeton n'est extrait, et aucune connexion automatique à Supabase n'est exécutée.
        </div>
      </div>

      {flow && (
        <Alert tone="muted">
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-medium">
              <Spinner /> En attente de l'autorisation Google dans votre navigateur…
            </div>
            <p className="text-xs">
              Si la fenêtre ne s'est pas ouverte :{" "}
              <a href={flow.authorize_url} target="_blank" rel="noreferrer" className="text-primary underline">
                ouvrir la page de consentement Google
              </a>
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await call("account_oauth_cancel", { flowId: flow.flow_id }).catch(() => undefined);
                setFlow(null);
              }}
            >
              Annuler
            </Button>
          </div>
        </Alert>
      )}

      {err && <Alert tone="destructive">{err}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      {googleAccounts.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {googleAccounts.map((g) => (
            <div key={g.id} className="flex flex-col gap-2.5 rounded-md border bg-card p-3.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{g.label}</div>
                  <div className="truncate text-xs text-muted-foreground">{g.identity?.email ?? g.identity?.external_id}</div>
                </div>
                <Badge tone={g.status === "active" ? "success" : "warning"} dot>
                  {g.status === "active" ? "Connecté" : g.status}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" onClick={() => scan(g.id)} disabled={busyId === g.id}>
                  {busyId === g.id ? <Spinner /> : <Search className="h-3.5 w-3.5" />} Rechercher comptes Supabase
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    setBusyId(g.id);
                    try {
                      await call("account_refresh", { id: g.id });
                      await onReload();
                    } catch (e) {
                      setErr(errorMessage(e));
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  disabled={busyId === g.id}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => disconnect(g)}>
                  <Unplug className="h-3.5 w-3.5" /> Déconnecter Gmail
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {report && (
        <div className="space-y-3 rounded-md border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium">
              Résultat éphémère : {report.messages_scanned} message(s) analysé(s), {report.supabase_messages_found} lié(s) à Supabase
            </div>
            <Button size="sm" variant="ghost" onClick={() => setReport(null)}>
              Effacer l'aperçu
            </Button>
          </div>
          {report.email_candidates.length === 0 && report.project_candidates.length === 0 ? (
            <p className="text-xs text-muted-foreground">Aucun e-mail Supabase détecté sur les messages récents.</p>
          ) : (
            <div className="space-y-3">
              {report.email_candidates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Adresses e-mail potentielles pour Supabase</div>
                  <ul className="divide-y rounded-md border">
                    {report.email_candidates.map((c) => (
                      <li key={c.email} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="font-mono">{c.email}</span>
                        {c.already_connected_account ? (
                          <Badge tone="success">Déjà connecté ({c.already_connected_account})</Badge>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => onSuggestSupabase(c.email)}>
                            Connecter ce compte via OAuth Supabase
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {report.project_candidates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Liens Dashboard Supabase détectés</div>
                  <ul className="divide-y rounded-md border">
                    {report.project_candidates.map((p) => (
                      <li key={p.project_ref} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div>
                          <span className="font-mono font-medium">{p.project_ref}</span> · {p.category}
                          {p.email_hint ? ` · ${p.email_hint}` : ""}
                        </div>
                        {p.already_known_project_name ? (
                          <Badge tone="success">Déjà connu ({p.already_known_project_name})</Badge>
                        ) : (
                          <Badge tone="muted">Nouveau projet détecté</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <GoogleConfigModal
        open={configuring}
        initial={googleCfg}
        onClose={() => setConfiguring(false)}
        onDone={async () => {
          setConfiguring(false);
          setInfo("Paramètres Google OAuth enregistrés.");
          await onReload();
        }}
      />
    </section>
  );
}

function GoogleConfigModal({
  open,
  initial,
  onClose,
  onDone,
}: {
  open: boolean;
  initial: OAuthConfigView | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [clientId, setClientId] = React.useState("");
  const [secret, setSecret] = React.useState("");
  const [scopeMode, setScopeMode] = React.useState<"readonly" | "metadata">("readonly");
  const [port, setPort] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setClientId(initial?.client_id ?? "");
      setScopeMode(initial?.scope_mode ?? "readonly");
      setPort(initial?.loopback_port ? String(initial.loopback_port) : "");
      setSecret("");
      setErr("");
    }
  }, [open, initial]);

  return (
    <Modal open={open} title="Paramètres Google / Gmail OAuth (Desktop)" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await call("account_oauth_config_set", {
              provider: "google",
              config: {
                mode: "native",
                client_id: clientId,
                relay_url: "",
                redirect_uri: "",
                loopback_port: port.trim() ? Number(port.trim()) : null,
                scope_mode: scopeMode,
                client_secret: secret.trim() ? secret.trim() : null,
              },
            });
            onDone();
          } catch (x) {
            setErr(errorMessage(x));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Client ID Google Cloud (type Application de bureau)" hint="Flux natif RFC 8252 sur boucle locale 127.0.0.1 avec PKCE S256.">
          <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="….apps.googleusercontent.com" required />
        </Field>
        <Field label="Client Secret Google (optionnel pour Desktop)" hint="Si votre client Google Desktop en fournit un, il est chiffré dans le trousseau local.">
          <Input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} />
        </Field>
        <Field
          label="Portée Gmail demandée"
          hint="gmail.readonly autorise la recherche ciblée (q=from:supabase.com) et les liens Dashboard ; gmail.metadata lit uniquement les en-têtes (sans paramètre q=). Les deux sont des scopes restreints Google."
        >
          <Select value={scopeMode} onChange={(e) => setScopeMode(e.target.value as "readonly" | "metadata")}>
            <option value="readonly">gmail.readonly (recommandé pour la détection complète)</option>
            <option value="metadata">gmail.metadata (en-têtes uniquement, sans corps)</option>
          </Select>
        </Field>
        <Field label="Port loopback fixe (optionnel)" hint="Aléatoire par défaut (Google autorise les ports dynamiques sur 127.0.0.1).">
          <Input value={port} onChange={(e) => setPort(e.target.value)} placeholder="Aléatoire" />
        </Field>
        {err && <Alert tone="destructive">{err}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={busy || !clientId.trim()}>
            {busy && <Spinner />} Enregistrer
          </Button>
        </div>
      </form>
    </Modal>
  );
}
