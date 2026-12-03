// Section « Supabase » de la fiche application : projet rattaché, provenance du compte, changement de source/projet.
import * as React from "react";
import { Database, RefreshCw, Unlink } from "lucide-react";
import { call, errorMessage, type AccountStatus, type ExternalProject } from "@/lib/api";
import { formatDate, timeAgo } from "@/lib/utils";
import { Alert, Badge, Button, Card, CardTitle, Empty, Field, Modal, Select, Spinner, type Tone } from "@/components/ui";
import { projectTone } from "../Integrations";
import type { SectionProps } from "../appSections";

const ACCOUNT_STATUS: Record<AccountStatus, { label: string; tone: Tone }> = {
  active: { label: "Connecté", tone: "success" },
  expired: { label: "Expiré", tone: "warning" },
  revoked: { label: "Révoqué", tone: "destructive" },
  error: { label: "Erreur", tone: "warning" },
};

export function SupabaseSection({ detail, reload }: SectionProps) {
  const conn = detail.supabase_connection;
  const [picking, setPicking] = React.useState<"project" | "account" | null>(null);
  const [projects, setProjects] = React.useState<ExternalProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = React.useState("");
  const [selectedAccountId, setSelectedAccountId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  async function openPicker(mode: "project" | "account") {
    setErr("");
    setPicking(mode);
    try {
      const list = await call<ExternalProject[]>("accounts_projects", { accountId: null });
      const supa = list.filter((p) => p.provider === "supabase");
      setProjects(supa);
      if (mode === "account" && conn) {
        setSelectedProjectId(conn.project.id);
        setSelectedAccountId(conn.account?.[0] ?? conn.project.accounts[0]?.[0] ?? "");
      } else {
        const initialProj = conn ? supa.find((p) => p.id === conn.project.id) ?? supa[0] : supa[0];
        setSelectedProjectId(initialProj?.id ?? "");
        setSelectedAccountId(initialProj?.accounts[0]?.[0] ?? "");
      }
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  const chosenProject = projects.find((p) => p.id === selectedProjectId);

  async function saveLink(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProjectId) return;
    setBusy(true);
    setErr("");
    try {
      await call("app_link_project", {
        appId: detail.app.id,
        projectId: selectedProjectId,
        accountId: selectedAccountId || null,
      });
      setPicking(null);
      reload();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  async function refreshAccount() {
    if (!conn?.account) return;
    setBusy(true);
    setErr("");
    try {
      await call("account_refresh", { id: conn.account[0] });
      reload();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    setBusy(true);
    setErr("");
    try {
      await call("app_unlink_project", { appId: detail.app.id, provider: "supabase" });
      reload();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  const otherApps = conn ? conn.project.apps.filter(([id]) => id !== detail.app.id) : [];

  return (
    <Card>
      <CardTitle
        actions={
          conn ? (
            <>
              {conn.account && (
                <Button size="sm" variant="outline" onClick={refreshAccount} disabled={busy}>
                  {busy ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Vérifier
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => openPicker("account")} disabled={busy}>
                Changer de compte
              </Button>
              <Button size="sm" variant="outline" onClick={() => openPicker("project")} disabled={busy}>
                Changer de projet
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={unlink} disabled={busy}>
                <Unlink className="h-3.5 w-3.5" /> Détacher
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => openPicker("project")}>
              Associer un projet Supabase
            </Button>
          )
        }
      >
        <span className="inline-flex items-center gap-2">
          <Database className="h-4 w-4 text-success" /> Supabase
        </span>
      </CardTitle>

      {err && <Alert tone="destructive">{err}</Alert>}

      {!conn ? (
        <Empty>
          Aucun projet Supabase rattaché. Chaque application peut utiliser son propre compte Supabase, indépendamment de GitHub et de l'hébergement.
        </Empty>
      ) : (
        <div className="space-y-3">
          {!conn.account && (
            <Alert tone="warning">
              Ce projet n'a plus de compte source actif : choisissez un autre compte ayant accès à ce projet.
            </Alert>
          )}
          {conn.account_status && conn.account_status !== "active" && (
            <Alert tone="warning">
              Le compte source « {conn.account?.[1]} » est marqué « {ACCOUNT_STATUS[conn.account_status].label} » : actualisez ou renouvelez son accès dans Intégrations.
            </Alert>
          )}
          {otherApps.length > 0 && (
            <Alert tone="muted">
              Ce projet est également utilisé par : {otherApps.map(([, name]) => name).join(", ")}.
            </Alert>
          )}
          <dl className="grid gap-x-4 gap-y-2.5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Nom du projet</dt>
              <dd className="font-medium">{conn.project.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Project Ref</dt>
              <dd className="flex items-center gap-2 font-mono text-xs">
                <span>{conn.project.external_ref}</span>
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(conn.project.external_ref);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copié ✓" : "Copier"}
                </button>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Organisation</dt>
              <dd>{conn.project.organization?.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Région</dt>
              <dd>{conn.project.region ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Compte Supabase de rattachement</dt>
              <dd className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{conn.account ? conn.account[1] : "Aucun compte"}</span>
                {conn.account_auth_kind && (
                  <Badge tone="muted">{conn.account_auth_kind === "oauth" ? "OAuth" : "PAT"}</Badge>
                )}
                {conn.account_status && (
                  <Badge tone={ACCOUNT_STATUS[conn.account_status].tone} dot>
                    {ACCOUNT_STATUS[conn.account_status].label}
                  </Badge>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">E-mail de l'identité</dt>
              <dd className="truncate">{conn.account_email ?? "Non communiqué"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Statut du projet</dt>
              <dd>
                {conn.project.status ? (
                  <Badge tone={projectTone(conn.project.status)} dot>
                    {conn.project.status.toLowerCase().replace(/_/g, " ")}
                  </Badge>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Dernière vérification</dt>
              <dd title={conn.account_last_checked_at ? formatDate(conn.account_last_checked_at) : undefined}>
                {conn.account_last_checked_at ? timeAgo(conn.account_last_checked_at) : "Jamais"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Applications associées à ce projet</dt>
              <dd className="text-xs text-muted-foreground">
                {conn.project.apps.length === 0 ? "Cette application" : conn.project.apps.map(([, n]) => n).join(", ")}
              </dd>
            </div>
          </dl>
        </div>
      )}

      <Modal
        open={picking !== null}
        title={picking === "account" ? "Changer le compte source Supabase" : "Associer un projet Supabase"}
        onClose={() => setPicking(null)}
      >
        {projects.length === 0 ? (
          <Empty>Aucun projet Supabase découvert. Connectez d'abord un compte dans la page Intégrations.</Empty>
        ) : (
          <form className="space-y-4" onSubmit={saveLink}>
            {picking === "project" && (
              <Field label="Projet Supabase">
                <Select
                  value={selectedProjectId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSelectedProjectId(pid);
                    const p = projects.find((x) => x.id === pid);
                    setSelectedAccountId(p?.accounts[0]?.[0] ?? "");
                  }}
                >
                  {projects.map((p) => {
                    const usedBy = p.apps.filter(([id]) => id !== detail.app.id).map(([, n]) => n);
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.external_ref})
                        {p.organization ? ` · ${p.organization.name}` : ""}
                        {usedBy.length > 0 ? ` — déjà lié à : ${usedBy.join(", ")}` : ""}
                      </option>
                    );
                  })}
                </Select>
              </Field>
            )}

            {chosenProject && chosenProject.apps.some(([id]) => id !== detail.app.id) && (
              <Alert tone="warning">
                Attention : ce projet est déjà rattaché à{" "}
                {chosenProject.apps
                  .filter(([id]) => id !== detail.app.id)
                  .map(([, n]) => n)
                  .join(", ")}
                .
              </Alert>
            )}

            <Field label="Compte Supabase source" hint="Seuls les comptes ayant accès à ce projet sont proposés.">
              <Select value={selectedAccountId} onChange={(e) => setSelectedAccountId(e.target.value)}>
                {(chosenProject?.accounts ?? []).length === 0 ? (
                  <option value="">Aucun compte connecté ne voit ce projet</option>
                ) : (
                  chosenProject?.accounts.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))
                )}
              </Select>
            </Field>

            {err && <Alert tone="destructive">{err}</Alert>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPicking(null)}>
                Annuler
              </Button>
              <Button type="submit" disabled={busy || !selectedProjectId || !selectedAccountId}>
                {busy && <Spinner />} Enregistrer
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}
