// Intégrations : comptes externes connectés en parallèle (OAuth Supabase prioritaire + PAT),
// leurs organisations, projets dédupliqués, gestion et section Gmail facultative.
import * as React from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Database,
  ExternalLink,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Unplug,
} from "lucide-react";
import {
  call,
  errorMessage,
  type AccountStatus,
  type ExternalAccount,
  type ExternalProject,
  type OAuthConfigView,
  type OAuthFinishedEvent,
  type OAuthStartResponse,
} from "@/lib/api";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { Alert, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Spinner, type Tone } from "@/components/ui";
import { useReauth } from "@/components/Reauth";
import { GmailDiscoverySection } from "./sections/GmailDiscoverySection";
import type { PageProps } from "./registry";

const STATUS: Record<AccountStatus, { label: string; tone: Tone }> = {
  active: { label: "Connecté", tone: "success" },
  expired: { label: "Accès expiré", tone: "warning" },
  revoked: { label: "Accès révoqué", tone: "destructive" },
  error: { label: "Erreur", tone: "warning" },
};

/** Statut d'un projet Supabase : « INACTIVE » contient « ACTIVE », d'où l'ordre des tests. */
export function projectTone(status: string): Tone {
  if (/PAUSE|INACTIVE|REMOVED/i.test(status)) return "muted";
  if (/HEALTHY|^ACTIVE/i.test(status)) return "success";
  return "warning";
}

const TOKENS_URL = "https://supabase.com/dashboard/account/tokens";

type Msg = { tone: "success" | "destructive"; text: string } | null;

export function IntegrationsPage({ nav }: PageProps) {
  const [accounts, setAccounts] = React.useState<ExternalAccount[] | null>(null);
  const [projects, setProjects] = React.useState<ExternalProject[]>([]);
  const [oauthCfg, setOauthCfg] = React.useState<OAuthConfigView | null>(null);
  const [googleCfg, setGoogleCfg] = React.useState<OAuthConfigView | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [suggestedLabel, setSuggestedLabel] = React.useState("");
  const [configuringOAuth, setConfiguringOAuth] = React.useState(false);
  const [managing, setManaging] = React.useState<ExternalAccount | null>(null);
  const [renewing, setRenewing] = React.useState<ExternalAccount | null>(null);
  const [renaming, setRenaming] = React.useState<ExternalAccount | null>(null);
  const [removing, setRemoving] = React.useState<ExternalAccount | null>(null);
  const [filter, setFilter] = React.useState<string | null>(null);
  const reauth = useReauth();

  const load = React.useCallback(async () => {
    const [a, p, cfg, gcfg] = await Promise.all([
      call<ExternalAccount[]>("accounts_list", { provider: null }),
      call<ExternalProject[]>("accounts_projects", { accountId: null }),
      call<OAuthConfigView>("account_oauth_config_get", { provider: "supabase" }).catch(() => null),
      call<OAuthConfigView>("account_oauth_config_get", { provider: "google" }).catch(() => null),
    ]);
    setAccounts(a);
    setProjects(p);
    setOauthCfg(cfg);
    setGoogleCfg(gcfg);
  }, []);

  React.useEffect(() => {
    call<number>("accounts_import_legacy")
      .then((n) => n > 0 && setMsg({ tone: "success", text: `${n} compte(s) repris de vos applications existantes.` }))
      .catch(() => undefined)
      .finally(() => load().catch((e) => setMsg({ tone: "destructive", text: errorMessage(e) })));
  }, [load]);

  async function refresh(a: ExternalAccount) {
    setBusy(a.id);
    setMsg(null);
    try {
      const r = await call<ExternalAccount>("account_refresh", { id: a.id });
      setMsg(
        r.status === "active"
          ? { tone: "success", text: `« ${r.label} » actualisé : ${r.organizations.length} organisation(s), ${r.projects_count} projet(s).` }
          : { tone: "destructive", text: `« ${r.label} » : ${r.status_detail ?? STATUS[r.status].label}` },
      );
      await load();
    } catch (e) {
      setMsg({ tone: "destructive", text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  if (!accounts) {
    return (
      <div className="flex items-center gap-2 py-20 text-sm text-muted-foreground">
        <Spinner /> Chargement des comptes…
      </div>
    );
  }

  const supabase = accounts.filter((a) => a.provider === "supabase");
  const googleAccounts = accounts.filter((a) => a.provider === "google");
  const shownProjects = filter ? projects.filter((p) => p.accounts.some(([id]) => id === filter)) : projects;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intégrations"
        description="Connectez simultanément plusieurs comptes Supabase (Gmail, Workspace ou toute autre identité). Chaque compte reste isolé."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setConfiguringOAuth(true)}>
              <Settings2 className="h-4 w-4" /> Paramètres OAuth
            </Button>
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Connecter un compte Supabase
            </Button>
          </div>
        }
      />

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-md border bg-muted text-success">
            <Database className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Mes comptes connectés · Supabase</h2>
            <p className="text-xs text-muted-foreground">
              {supabase.length} compte(s) · {projects.filter((p) => p.provider === "supabase").length} projet(s) distinct(s)
            </p>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {supabase.map((a) => (
            <AccountCard
              key={a.id}
              a={a}
              busy={busy === a.id}
              selected={filter === a.id}
              onProjects={() => setFilter(filter === a.id ? null : a.id)}
              onRefresh={() => refresh(a)}
              onManage={() => setManaging(a)}
              onRenew={() => setRenewing(a)}
              onRename={() => setRenaming(a)}
              onRemove={() => setRemoving(a)}
              openApp={(id) => nav.go("app", id)}
            />
          ))}
          <button
            onClick={() => setAdding(true)}
            className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card/40 p-5 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          >
            <span className="grid h-10 w-10 place-items-center rounded-full bg-muted text-primary">
              <Plus className="h-5 w-5" />
            </span>
            <span className="font-medium text-foreground">+ Ajouter un autre compte Supabase</span>
            <span className="max-w-[16rem] text-center text-xs">Vos autres comptes restent actifs simultanément.</span>
          </button>
        </div>
      </section>

      <section className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Organisations & Projets Supabase ({shownProjects.length})</h2>
            <p className="text-xs text-muted-foreground">
              Chaque projet n'apparaît qu'une fois, avec tous les comptes qui y ont accès.
            </p>
          </div>
          {filter && (
            <Button size="sm" variant="ghost" onClick={() => setFilter(null)}>
              Voir tous les projets
            </Button>
          )}
        </div>
        {shownProjects.length === 0 ? (
          <Empty>Aucun projet pour l'instant : connectez un compte ou actualisez-le.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] whitespace-nowrap text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="border-b px-5 py-2.5 font-medium">Projet</th>
                  <th className="border-b px-3 py-2.5 font-medium">Organisation</th>
                  <th className="border-b px-3 py-2.5 font-medium">Région</th>
                  <th className="border-b px-3 py-2.5 font-medium">Statut</th>
                  <th className="border-b px-3 py-2.5 font-medium">Accessible via</th>
                  <th className="border-b px-5 py-2.5 font-medium">Applications</th>
                </tr>
              </thead>
              <tbody>
                {shownProjects.map((p) => (
                  <tr key={p.id} className="border-b last:border-b-0">
                    <td className="px-5 py-2.5">
                      <div className="font-medium">{p.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{p.external_ref}</div>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">{p.organization?.name ?? "—"}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{p.region ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      {p.status ? <Badge tone={projectTone(p.status)} dot>{p.status.toLowerCase().replace(/_/g, " ")}</Badge> : "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(p.account_accesses?.length ? p.account_accesses : p.accounts.map(([id, label]) => ({ account_id: id, label, auth_kind: "pat" as const, status: "active" as AccountStatus, permissions: [] }))).map((acc) => {
                          const permHint = acc.permissions.length > 0 ? acc.permissions.join(", ") : acc.auth_kind === "oauth" ? "OAuth" : "PAT";
                          return (
                            <span key={acc.account_id} title={`Méthode : ${acc.auth_kind.toUpperCase()} · Permissions : ${permHint}`}>
                              <Badge tone={acc.status === "active" ? "muted" : "warning"}>
                                {acc.label} · {acc.auth_kind === "oauth" ? "OAuth" : "PAT"}
                                {acc.permissions.length > 0 && acc.permissions[0] !== "pat:full" ? ` (${acc.permissions.slice(0, 2).join(", ")}${acc.permissions.length > 2 ? "…" : ""})` : ""}
                              </Badge>
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-5 py-2.5 text-muted-foreground">
                      {p.apps.length === 0
                        ? "—"
                        : p.apps.map(([id, name], i) => (
                            <React.Fragment key={id}>
                              {i > 0 && ", "}
                              <button className="text-primary hover:underline" onClick={() => nav.go("app", id)}>
                                {name}
                              </button>
                            </React.Fragment>
                          ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="rounded-lg border bg-card p-5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <KeyRound className="h-4 w-4 text-primary" /> OAuth 2.1 + PKCE Supabase
            </div>
            <Badge tone={oauthCfg?.configured ? "success" : "warning"}>
              {oauthCfg?.configured ? (oauthCfg.mode === "relay" ? "Relais configuré" : "Mode direct configuré") : "À configurer"}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Authentification officielle via navigateur système, PKCE S256, anti-CSRF et rafraîchissement automatique des jetons.
          </p>
          <div className="mt-3">
            <Button size="sm" variant="outline" onClick={() => setConfiguringOAuth(true)}>
              Configurer OAuth Supabase
            </Button>
          </div>
        </div>
        <GmailDiscoverySection
          googleAccounts={googleAccounts}
          googleCfg={googleCfg}
          onReload={load}
          onSuggestSupabase={(emailHint) => {
            setSuggestedLabel(emailHint ?? "");
            setAdding(true);
          }}
        />
      </section>

      <AddModal
        open={adding}
        initialLabel={suggestedLabel}
        oauthCfg={oauthCfg}
        accounts={supabase}
        onOpenOAuthConfig={() => {
          setAdding(false);
          setConfiguringOAuth(true);
        }}
        onRenewConflict={(acc) => {
          setAdding(false);
          setRenewing(acc);
        }}
        onClose={() => {
          setAdding(false);
          setSuggestedLabel("");
        }}
        onDone={async (a) => {
          setAdding(false);
          setSuggestedLabel("");
          setMsg({
            tone: "success",
            text: `« ${a.label} » connecté : ${a.organizations.length} organisation(s), ${a.projects_count} projet(s). Vos autres comptes n'ont pas changé.`,
          });
          await load();
        }}
      />
      <ManageModal
        a={managing}
        onClose={() => setManaging(null)}
        onRename={() => {
          const target = managing;
          setManaging(null);
          setRenaming(target);
        }}
        onRenew={() => {
          const target = managing;
          setManaging(null);
          setRenewing(target);
        }}
        onRefresh={async () => {
          if (!managing) return;
          const target = managing;
          setManaging(null);
          await refresh(target);
        }}
      />
      <RenewModal
        a={renewing}
        oauthCfg={oauthCfg}
        onClose={() => setRenewing(null)}
        onDone={async (a) => {
          setRenewing(null);
          setMsg({ tone: "success", text: `Accès de « ${a.label} » renouvelé.` });
          await load();
        }}
      />
      <RenameModal a={renaming} onClose={() => setRenaming(null)} onDone={async () => { setRenaming(null); await load(); }} />
      <OAuthConfigModal open={configuringOAuth} initial={oauthCfg} onClose={() => setConfiguringOAuth(false)} onDone={async () => { setConfiguringOAuth(false); setMsg({ tone: "success", text: "Configuration OAuth Supabase enregistrée." }); await load(); }} />
      <Modal open={!!removing} title="Déconnecter ce compte ?" onClose={() => setRemoving(null)}>
        {removing && (
          <div className="space-y-4 text-sm">
            <p>
              Les identifiants d'accès de <b>{removing.label}</b> seront supprimés de ce coffre{removing.auth_kind === "oauth" ? " (et révoqués côté Supabase si joignable)" : ""}. <b>Vos autres comptes restent connectés.</b>
            </p>
            {removing.apps.length > 0 && (
              <Alert tone="warning">
                {removing.apps.length} application(s) l'utilisent ({removing.apps.map((x) => x.app_name).join(", ")}) : elles garderont leur projet, mais sans compte source jusqu'à ce que vous en choisissiez un autre.
              </Alert>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemoving(null)}>
                Annuler
              </Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  const a = removing;
                  setRemoving(null);
                  try {
                    await reauth(() => call("account_disconnect", { id: a.id }));
                    setMsg({ tone: "success", text: `« ${a.label} » déconnecté. Vos autres comptes n'ont pas changé.` });
                    if (filter === a.id) setFilter(null);
                    await load();
                  } catch (e) {
                    setMsg({ tone: "destructive", text: errorMessage(e) });
                  }
                }}
              >
                Déconnecter ce compte
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function AccountCard({
  a,
  busy,
  selected,
  onProjects,
  onRefresh,
  onManage,
  onRenew,
  onRename,
  onRemove,
  openApp,
}: {
  a: ExternalAccount;
  busy: boolean;
  selected: boolean;
  onProjects: () => void;
  onRefresh: () => void;
  onManage: () => void;
  onRenew: () => void;
  onRename: () => void;
  onRemove: () => void;
  openApp: (id: string) => void;
}) {
  const st = STATUS[a.status];
  const email = a.identity?.email;
  const display = a.identity?.display_name;
  return (
    <div className={cn("flex flex-col gap-3 rounded-lg border bg-card p-4", selected && "border-primary/60 ring-1 ring-primary/30", a.status !== "active" && "border-warning/40")}>
      <div className="flex items-start gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-success/10 text-sm font-semibold text-success">{a.label.charAt(0).toUpperCase()}</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{a.label}</span>
            <button aria-label="Renommer" onClick={onRename} className="text-muted-foreground hover:text-foreground">
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {email ?? display ?? "Identité sans e-mail exposé"}
          </div>
        </div>
        <Badge tone={st.tone} dot>
          {st.label}
        </Badge>
      </div>

      {a.status !== "active" && a.status_detail && (
        <div className="flex gap-2 rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{a.status_detail}</span>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="text-muted-foreground">Organisations</dt>
          <dd className="truncate font-medium">{a.organizations.length ? a.organizations.map((o) => o.name).join(", ") : "—"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Projets</dt>
          <dd className="font-medium tabular">{a.projects_count}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Accès</dt>
          <dd className="font-medium">
            {a.auth_kind === "pat" ? "Jeton personnel" : "OAuth PKCE"} <span className="font-mono text-muted-foreground">••••{a.secret_last4 ?? ""}</span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Dernière vérification</dt>
          <dd className="font-medium" title={a.last_checked_at ? formatDate(a.last_checked_at) : undefined}>
            {a.last_checked_at ? timeAgo(a.last_checked_at) : "jamais"}
          </dd>
        </div>
        {a.expires_at && (
          <div className="col-span-2">
            <dt className="text-muted-foreground">Expiration du jeton</dt>
            <dd className="font-medium">{formatDate(a.expires_at)}{a.has_refresh_token ? " (renouvellement auto)" : ""}</dd>
          </div>
        )}
        <div className="col-span-2">
          <dt className="text-muted-foreground">Applications</dt>
          <dd className="truncate">
            {a.apps.length === 0
              ? "aucune"
              : a.apps.map((x, i) => (
                  <React.Fragment key={x.app_id}>
                    {i > 0 && ", "}
                    <button className="text-primary hover:underline" onClick={() => openApp(x.app_id)}>
                      {x.app_name}
                    </button>
                  </React.Fragment>
                ))}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted-foreground">Identifiant externe</dt>
          <dd className="truncate font-mono text-[11px] text-muted-foreground" title={a.identity?.external_id}>
            {a.identity?.external_id.startsWith("token:") ? `empreinte du jeton ${a.identity.external_id.slice(6, 18)}…` : a.identity?.external_id ?? "—"}
          </dd>
        </div>
      </dl>

      <div className="mt-auto flex flex-wrap gap-1.5 border-t pt-3">
        <Button size="sm" variant={selected ? "secondary" : "outline"} onClick={onProjects}>
          Projets
        </Button>
        <Button size="sm" variant="outline" onClick={onRefresh} disabled={busy}>
          {busy ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Actualiser
        </Button>
        <Button size="sm" variant="outline" onClick={onManage}>
          <SlidersHorizontal className="h-3.5 w-3.5" /> Gérer
        </Button>
        {a.status !== "active" && (
          <Button size="sm" onClick={onRenew}>
            Renouveler
          </Button>
        )}
        <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onRemove}>
          <Unplug className="h-3.5 w-3.5" /> Déconnecter
        </Button>
      </div>
    </div>
  );
}

function TokenHelp() {
  return (
    <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
      <p>
        1. Connectez-vous au compte Supabase voulu, puis ouvrez{" "}
        <a href={TOKENS_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
          Account › Access Tokens <ExternalLink className="h-3 w-3" />
        </a>
        .
      </p>
      <p>2. Créez un jeton nommé « Control Center » et collez-le ci-dessous.</p>
      <p className="text-warning">Un jeton personnel donne accès à toutes les organisations du compte : il est vérifié, puis rangé dans le coffre chiffré, jamais affiché.</p>
    </div>
  );
}

function useOAuthFlowListener(
  activeFlowId: string | null,
  onSuccess: (a: ExternalAccount) => void,
  onError: (msg: string, conflictId: string | null) => void,
) {
  React.useEffect(() => {
    if (!activeFlowId) return;
    let unlisten: (() => void) | undefined;
    listen<OAuthFinishedEvent>("oauth-account-finished", (ev) => {
      if (ev.payload.flow_id !== activeFlowId) return;
      if (ev.payload.ok && ev.payload.account) {
        onSuccess(ev.payload.account);
      } else {
        onError(ev.payload.error ?? "Échec de la connexion OAuth.", ev.payload.conflict_account_id);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [activeFlowId, onSuccess, onError]);
}

function AddModal({
  open,
  initialLabel,
  oauthCfg,
  accounts,
  onOpenOAuthConfig,
  onRenewConflict,
  onClose,
  onDone,
}: {
  open: boolean;
  initialLabel?: string;
  oauthCfg: OAuthConfigView | null;
  accounts: ExternalAccount[];
  onOpenOAuthConfig: () => void;
  onRenewConflict: (a: ExternalAccount) => void;
  onClose: () => void;
  onDone: (a: ExternalAccount) => void;
}) {
  const [mode, setMode] = React.useState<"oauth" | "pat">("oauth");
  const [label, setLabel] = React.useState("");
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const [conflictId, setConflictId] = React.useState<string | null>(null);
  const [flow, setFlow] = React.useState<OAuthStartResponse | null>(null);

  React.useEffect(() => {
    if (open) {
      if (initialLabel) setLabel(initialLabel);
      return;
    }
    if (flow) call("account_oauth_cancel", { flowId: flow.flow_id }).catch(() => undefined);
    setLabel("");
    setToken("");
    setErr("");
    setConflictId(null);
    setFlow(null);
    setBusy(false);
  }, [open, initialLabel, flow]);

  useOAuthFlowListener(
    flow?.flow_id ?? null,
    (acc) => {
      setFlow(null);
      setBusy(false);
      onDone(acc);
    },
    (message, cid) => {
      setFlow(null);
      setBusy(false);
      setErr(message);
      setConflictId(cid);
    },
  );

  async function startOAuth() {
    setBusy(true);
    setErr("");
    setConflictId(null);
    try {
      const res = await call<OAuthStartResponse>("account_oauth_start", {
        provider: "supabase",
        label: label.trim() || null,
        renewAccountId: null,
      });
      setFlow(res);
      window.open(res.authorize_url, "_blank", "noopener,noreferrer");
    } catch (x) {
      setErr(errorMessage(x));
      setBusy(false);
    }
  }

  const conflictAcc = conflictId ? accounts.find((x) => x.id === conflictId) ?? null : null;

  return (
    <Modal open={open} title="Connecter un compte Supabase" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-2 border-b pb-3">
          <Button type="button" size="sm" variant={mode === "oauth" ? "default" : "outline"} onClick={() => { setMode("oauth"); setErr(""); }}>
            OAuth Supabase (recommandé)
          </Button>
          <Button type="button" size="sm" variant={mode === "pat" ? "default" : "outline"} onClick={() => { setMode("pat"); setErr(""); }}>
            Jeton personnel (PAT)
          </Button>
        </div>

        {mode === "oauth" ? (
          <div className="space-y-4">
            {!oauthCfg?.configured && (
              <Alert tone="warning">
                Le parcours OAuth nécessite un Client ID Supabase (Relais ou mode direct).{" "}
                <button type="button" className="font-medium underline" onClick={onOpenOAuthConfig}>
                  Configurer OAuth
                </button>{" "}
                ou utilisez un jeton personnel.
              </Alert>
            )}
            <Field label="Nom local du compte (optionnel)" hint="Par exemple : « Perso », « Client Horizon », « Workspace pro »…">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Laissez vide pour utiliser l'identité Supabase" disabled={!!flow} />
            </Field>
            <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
              <p>1. Votre navigateur système s'ouvrira sur Supabase pour choisir le compte souhaité.</p>
              <p>2. Vos comptes déjà connectés dans Control Center restent actifs sans coupure.</p>
              <p>3. Si le mauvais compte est déjà ouvert dans votre navigateur, changez d'utilisateur sur Supabase avant d'autoriser.</p>
            </div>
            {flow && (
              <Alert tone="muted">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-medium">
                    <Spinner /> En attente de l'autorisation dans votre navigateur…
                  </div>
                  <p className="text-xs">
                    Si l'onglet ne s'est pas ouvert automatiquement :{" "}
                    <a href={flow.authorize_url} target="_blank" rel="noreferrer" className="text-primary underline">
                      ouvrir la page d'autorisation Supabase
                    </a>
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await call("account_oauth_cancel", { flowId: flow.flow_id }).catch(() => undefined);
                      setFlow(null);
                      setBusy(false);
                    }}
                  >
                    Annuler l'attente
                  </Button>
                </div>
              </Alert>
            )}
            {err && <Alert tone="destructive">{err}</Alert>}
            {conflictAcc && (
              <div className="flex justify-end">
                <Button type="button" size="sm" onClick={() => onRenewConflict(conflictAcc)}>
                  Renouveler « {conflictAcc.label} » à la place
                </Button>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Fermer
              </Button>
              <Button type="button" disabled={busy || !oauthCfg?.configured} onClick={startOAuth}>
                {busy && <Spinner />} Continuer avec Supabase
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr("");
              try {
                onDone(await call<ExternalAccount>("account_connect_pat", { provider: "supabase", label, token }));
              } catch (x) {
                setErr(errorMessage(x));
              } finally {
                setBusy(false);
              }
            }}
          >
            <TokenHelp />
            <Field label="Nom du compte" hint="Pour le reconnaître : « Perso », « Client Horizon », « Gmail pro »…">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} required autoFocus />
            </Field>
            <Field label="Jeton personnel Supabase">
              <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="sbp_…" required />
            </Field>
            {err && <Alert tone="destructive">{err}</Alert>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Annuler
              </Button>
              <Button type="submit" disabled={busy || !label.trim() || !token.trim()}>
                {busy && <Spinner />} Vérifier et connecter
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

function ManageModal({
  a,
  onClose,
  onRename,
  onRenew,
  onRefresh,
}: {
  a: ExternalAccount | null;
  onClose: () => void;
  onRename: () => void;
  onRenew: () => void;
  onRefresh: () => void;
}) {
  return (
    <Modal open={!!a} title={a ? `Gérer · ${a.label}` : ""} onClose={onClose}>
      {a && (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Identité externe</dt>
              <dd className="break-all font-mono">{a.identity?.external_id ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Source d'identité</dt>
              <dd>{a.identity_source ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">E-mail associé</dt>
              <dd>{a.identity?.email ?? "Non disponible"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Méthode d'authentification</dt>
              <dd>{a.auth_kind === "oauth" ? "OAuth 2.1 + PKCE" : "Jeton personnel (PAT)"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Expiration</dt>
              <dd>{a.expires_at ? formatDate(a.expires_at) : "Sans expiration"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Dernier rafraîchissement</dt>
              <dd>{a.last_refreshed_at ? formatDate(a.last_refreshed_at) : "—"}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-muted-foreground">Permissions accordées (scopes)</dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {a.scopes.length === 0 ? (
                  <span className="text-muted-foreground">Portée globale du jeton</span>
                ) : (
                  a.scopes.map((sc) => (
                    <Badge key={sc} tone="muted">
                      {sc}
                    </Badge>
                  ))
                )}
              </dd>
            </div>
            {a.allowed_project_refs && (
              <div className="col-span-2">
                <dt className="text-muted-foreground">Projets autorisés (scope OAuth)</dt>
                <dd className="mt-1 font-mono text-[11px]">{a.allowed_project_refs.join(", ")}</dd>
              </div>
            )}
          </dl>
          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={onRename}>
              Renommer
            </Button>
            <Button variant="outline" size="sm" onClick={onRefresh}>
              Actualiser
            </Button>
            <Button size="sm" onClick={onRenew}>
              Renouveler / Remplacer l'accès
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function RenewModal({
  a,
  oauthCfg,
  onClose,
  onDone,
}: {
  a: ExternalAccount | null;
  oauthCfg: OAuthConfigView | null;
  onClose: () => void;
  onDone: (a: ExternalAccount) => void;
}) {
  const [mode, setMode] = React.useState<"oauth" | "pat">("oauth");
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const [flow, setFlow] = React.useState<OAuthStartResponse | null>(null);

  React.useEffect(() => {
    setToken("");
    setErr("");
    setBusy(false);
    setMode(a?.auth_kind === "pat" && !oauthCfg?.configured ? "pat" : "oauth");
    if (!a && flow) {
      call("account_oauth_cancel", { flowId: flow.flow_id }).catch(() => undefined);
      setFlow(null);
    }
  }, [a, oauthCfg?.configured, flow]);

  useOAuthFlowListener(
    flow?.flow_id ?? null,
    (acc) => {
      setFlow(null);
      setBusy(false);
      onDone(acc);
    },
    (message) => {
      setFlow(null);
      setBusy(false);
      setErr(message);
    },
  );

  async function startOAuthRenew() {
    if (!a) return;
    setBusy(true);
    setErr("");
    try {
      const res = await call<OAuthStartResponse>("account_oauth_start", {
        provider: "supabase",
        label: null,
        renewAccountId: a.id,
      });
      setFlow(res);
      window.open(res.authorize_url, "_blank", "noopener,noreferrer");
    } catch (x) {
      setErr(errorMessage(x));
      setBusy(false);
    }
  }

  return (
    <Modal open={!!a} title={a ? `Renouveler l'accès · ${a.label}` : ""} onClose={onClose}>
      {a && (
        <div className="space-y-4">
          <div className="flex gap-2 border-b pb-3">
            <Button type="button" size="sm" variant={mode === "oauth" ? "default" : "outline"} onClick={() => { setMode("oauth"); setErr(""); }}>
              Via OAuth Supabase
            </Button>
            <Button type="button" size="sm" variant={mode === "pat" ? "default" : "outline"} onClick={() => { setMode("pat"); setErr(""); }}>
              Via jeton personnel (PAT)
            </Button>
          </div>
          {mode === "oauth" ? (
            <div className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                Autorisez de nouveau le compte <b>{a.label}</b> dans votre navigateur. Si une autre identité Supabase est sélectionnée, l'opération sera refusée par sécurité.
              </p>
              {flow && (
                <Alert tone="muted">
                  <div className="flex items-center gap-2">
                    <Spinner /> En attente de l'autorisation dans votre navigateur…
                  </div>
                </Alert>
              )}
              {err && <Alert tone="destructive">{err}</Alert>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Annuler
                </Button>
                <Button type="button" disabled={busy || !oauthCfg?.configured} onClick={startOAuthRenew}>
                  {busy && <Spinner />} Ré-autoriser via OAuth
                </Button>
              </div>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr("");
                try {
                  onDone(await call<ExternalAccount>("account_renew_pat", { id: a.id, token }));
                } catch (x) {
                  setErr(errorMessage(x));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <TokenHelp />
              <Field label="Nouveau jeton personnel">
                <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="sbp_…" required autoFocus />
              </Field>
              {err && <Alert tone="destructive">{err}</Alert>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Annuler
                </Button>
                <Button type="submit" disabled={busy || !token.trim()}>
                  {busy && <Spinner />} Vérifier et renouveler
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}

function RenameModal({ a, onClose, onDone }: { a: ExternalAccount | null; onClose: () => void; onDone: () => void }) {
  const [label, setLabel] = React.useState("");
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    setLabel(a?.label ?? "");
    setErr("");
  }, [a]);
  return (
    <Modal open={!!a} title="Renommer le compte" onClose={onClose}>
      {a && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await call("account_rename", { id: a.id, label });
              onDone();
            } catch (x) {
              setErr(errorMessage(x));
            }
          }}
        >
          <Field label="Nom du compte">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} required autoFocus />
          </Field>
          {err && <Alert tone="destructive">{err}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!label.trim()}>
              Enregistrer
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function OAuthConfigModal({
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
  const [mode, setMode] = React.useState<"relay" | "direct">("relay");
  const [clientId, setClientId] = React.useState("");
  const [relayUrl, setRelayUrl] = React.useState("");
  const [redirectUri, setRedirectUri] = React.useState("");
  const [port, setPort] = React.useState("");
  const [secret, setSecret] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setMode(initial?.mode === "direct" ? "direct" : "relay");
      setClientId(initial?.client_id ?? "");
      setRelayUrl(initial?.relay_url ?? "");
      setRedirectUri(initial?.redirect_uri ?? "");
      setPort(initial?.loopback_port ? String(initial.loopback_port) : "");
      setSecret("");
      setErr("");
    }
  }, [open, initial]);

  return (
    <Modal open={open} title="Paramètres OAuth Supabase" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await call("account_oauth_config_set", {
              provider: "supabase",
              config: {
                mode,
                client_id: clientId,
                relay_url: relayUrl,
                redirect_uri: redirectUri,
                loopback_port: port.trim() ? Number(port.trim()) : null,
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
        <Field label="Architecture OAuth">
          <Select value={mode} onChange={(e) => setMode(e.target.value as "relay" | "direct")}>
            <option value="relay">Relais OAuth stateless (recommandé : garde client_secret hors de l'app)</option>
            <option value="direct">Mode développeur direct (mon propre OAuth App Supabase)</option>
          </Select>
        </Field>
        <Field label="Client ID Supabase">
          <Input value={clientId} onChange={(e) => setClientId(e.target.value)} required />
        </Field>
        {mode === "relay" ? (
          <Field label="URL du relais stateless (HTTPS)" hint="Exemple : https://supabase-oauth-relay.exemple.workers.dev">
            <Input value={relayUrl} onChange={(e) => setRelayUrl(e.target.value)} placeholder="https://…" required />
          </Field>
        ) : (
          <Field
            label="Client Secret Supabase"
            hint={initial?.has_client_secret ? "Un secret est déjà enregistré dans votre trousseau chiffré (laissez vide pour le conserver)." : "Stocké chiffré localement dans votre trousseau OS."}
          >
            <Input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} required={!initial?.has_client_secret} />
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Port loopback fixe (optionnel)" hint="Ex. 49152 si votre redirect_uri exige un port fixe.">
            <Input value={port} onChange={(e) => setPort(e.target.value)} placeholder="Aléatoire si vide" />
          </Field>
          <Field label="Redirect URI personnalisée (optionnel)" hint="Par défaut : http://127.0.0.1:<port>/callback">
            <Input value={redirectUri} onChange={(e) => setRedirectUri(e.target.value)} placeholder="http://127.0.0.1:49152/callback" />
          </Field>
        </div>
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
