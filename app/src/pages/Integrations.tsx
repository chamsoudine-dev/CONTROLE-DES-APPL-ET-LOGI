// Intégrations : comptes externes connectés en parallèle (Supabase d'abord), leurs organisations
// et projets. Ajouter, renouveler ou déconnecter un compte ne touche jamais aux autres.
import * as React from "react";
import { Database, ExternalLink, KeyRound, Mail, Pencil, Plus, RefreshCw, ShieldAlert, Unplug } from "lucide-react";
import { call, errorMessage, type AccountStatus, type ExternalAccount, type ExternalProject } from "@/lib/api";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { Alert, Badge, Button, Empty, Field, Input, Modal, PageHeader, Spinner, type Tone } from "@/components/ui";
import { useReauth } from "@/components/Reauth";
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
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [renewing, setRenewing] = React.useState<ExternalAccount | null>(null);
  const [renaming, setRenaming] = React.useState<ExternalAccount | null>(null);
  const [removing, setRemoving] = React.useState<ExternalAccount | null>(null);
  const [filter, setFilter] = React.useState<string | null>(null);
  const reauth = useReauth();

  const load = React.useCallback(async () => {
    const [a, p] = await Promise.all([call<ExternalAccount[]>("accounts_list", { provider: null }), call<ExternalProject[]>("accounts_projects", { accountId: null })]);
    setAccounts(a);
    setProjects(p);
  }, []);

  React.useEffect(() => {
    // Reprise (idempotente) des jetons Supabase déjà enregistrés dans les applications.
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
  const shownProjects = filter ? projects.filter((p) => p.accounts.some(([id]) => id === filter)) : projects;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intégrations"
        description="Tous vos comptes externes, connectés en même temps. Chaque compte garde son propre accès."
        actions={
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Connecter un compte Supabase
          </Button>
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
            <span className="font-medium text-foreground">Ajouter un autre compte Supabase</span>
            <span className="max-w-[16rem] text-center text-xs">Vos autres comptes restent connectés.</span>
          </button>
        </div>
      </section>

      <section className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Projets Supabase ({shownProjects.length})</h2>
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
                        {p.accounts.map(([id, label]) => (
                          <Badge key={id} tone="muted">
                            {label}
                          </Badge>
                        ))}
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

      <section className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border bg-card p-5">
          <div className="mb-1.5 flex items-center gap-2 font-medium">
            <KeyRound className="h-4 w-4 text-primary" /> Connexion OAuth Supabase
            <Badge tone="muted">bientôt</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Connecter un compte en un clic, sans copier de jeton. Prévu en phase 2 : il nécessite un petit relais pour garder le secret OAuth hors de l'application.
          </p>
        </div>
        <div className="rounded-lg border border-dashed bg-card/40 p-5">
          <div className="mb-1.5 flex items-center gap-2 font-medium">
            <Mail className="h-4 w-4 text-muted-foreground" /> Gmail
            <Badge tone="muted">facultatif · non activé</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Pourrait suggérer les comptes Supabase liés à vos adresses, en lisant les e-mails de Supabase. Jamais nécessaire, jamais de connexion automatique : non activé pour l'instant.
          </p>
        </div>
      </section>

      <AddModal open={adding} onClose={() => setAdding(false)} onDone={async (a) => { setAdding(false); setMsg({ tone: "success", text: `« ${a.label} » connecté : ${a.organizations.length} organisation(s), ${a.projects_count} projet(s). Vos autres comptes n'ont pas changé.` }); await load(); }} />
      <RenewModal a={renewing} onClose={() => setRenewing(null)} onDone={async (a) => { setRenewing(null); setMsg({ tone: "success", text: `Accès de « ${a.label} » renouvelé.` }); await load(); }} />
      <RenameModal a={renaming} onClose={() => setRenaming(null)} onDone={async () => { setRenaming(null); await load(); }} />
      <Modal open={!!removing} title="Déconnecter ce compte ?" onClose={() => setRemoving(null)}>
        {removing && (
          <div className="space-y-4 text-sm">
            <p>
              Le jeton de <b>{removing.label}</b> sera supprimé de ce coffre. <b>Vos autres comptes restent connectés.</b>
            </p>
            {removing.apps.length > 0 && (
              <Alert tone="warning">
                {removing.apps.length} application(s) l'utilisent ({removing.apps.map((x) => x.app_name).join(", ")}) : elles garderont leur projet, mais sans compte source jusqu'à ce que vous en choisissiez un autre.
              </Alert>
            )}
            <p className="text-xs text-muted-foreground">Pour couper l'accès côté Supabase aussi, supprimez le jeton dans votre tableau de bord Supabase.</p>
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
  onRenew: () => void;
  onRename: () => void;
  onRemove: () => void;
  openApp: (id: string) => void;
}) {
  const st = STATUS[a.status];
  const email = a.identity?.email;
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
          <div className="truncate text-xs text-muted-foreground">{email ?? "e-mail non disponible"}</div>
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
            {a.auth_kind === "pat" ? "Jeton personnel" : "OAuth"} <span className="font-mono text-muted-foreground">••••{a.secret_last4 ?? ""}</span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Dernière vérification</dt>
          <dd className="font-medium" title={a.last_checked_at ? formatDate(a.last_checked_at) : undefined}>
            {a.last_checked_at ? timeAgo(a.last_checked_at) : "jamais"}
          </dd>
        </div>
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
          <dt className="text-muted-foreground">Identifiant</dt>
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
        {a.status !== "active" && (
          <Button size="sm" onClick={onRenew}>
            Renouveler l'accès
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

function AddModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (a: ExternalAccount) => void }) {
  const [label, setLabel] = React.useState("");
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    if (!open) {
      setLabel("");
      setToken("");
      setErr("");
    }
  }, [open]);
  return (
    <Modal open={open} title="Connecter un compte Supabase" onClose={onClose}>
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
    </Modal>
  );
}

function RenewModal({ a, onClose, onDone }: { a: ExternalAccount | null; onClose: () => void; onDone: (a: ExternalAccount) => void }) {
  const [token, setToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    setToken("");
    setErr("");
  }, [a]);
  return (
    <Modal open={!!a} title={a ? `Renouveler l'accès · ${a.label}` : ""} onClose={onClose}>
      {a && (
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
