// Formulaire d'un service (Vercel, Supabase, …) : champs du fournisseur, clé, test des permissions.
// Pour Vercel, le jeton suffit : « Trouver mes projets » liste les projets accessibles et
// présélectionne celui relié au dépôt GitHub de l'application (plus besoin de recopier les IDs).
import * as React from "react";
import { Search } from "lucide-react";
import { call, errorMessage, type ProviderId, type ProviderInfo, type TestReport } from "@/lib/api";
import { Alert, Badge, Button, Field, Input, Select, Spinner, Textarea } from "./ui";

export interface ServiceDraft {
  provider: ProviderId;
  config: Record<string, string>;
  secret: string;
  report: TestReport | null;
}

export interface VercelProject {
  id: string;
  name: string;
  team_id: string | null;
  team_name: string | null;
  repo: string | null;
  framework: string | null;
  url: string | null;
}

/** Projet à présélectionner : celui relié au dépôt de l'application, sinon le seul trouvé. */
export function pickVercelProject(list: VercelProject[], repo?: string | null): VercelProject | undefined {
  const r = repo?.toLowerCase();
  return (r ? list.find((p) => p.repo?.toLowerCase() === r) : undefined) ?? (list.length === 1 ? list[0] : undefined);
}

export function ServiceEditor({
  draft,
  info,
  repo,
  onChange,
  onTest,
  onRemove,
}: {
  draft: ServiceDraft;
  info: ProviderInfo;
  /** Dépôt GitHub de l'application (owner/nom), pour reconnaître le projet Vercel lié. */
  repo?: string | null;
  onChange: (d: ServiceDraft) => void;
  onTest: () => void;
  onRemove?: () => void;
}) {
  const set = (k: string, v: string) => onChange({ ...draft, config: { ...draft.config, [k]: v }, report: null });
  const setSecret = (v: string) => onChange({ ...draft, secret: v, report: null });
  const isVercel = draft.provider === "vercel";

  const [projects, setProjects] = React.useState<VercelProject[] | null>(null);
  const [finding, setFinding] = React.useState(false);
  const [findErr, setFindErr] = React.useState("");

  function choose(p: VercelProject | undefined, base: ServiceDraft = draft) {
    if (!p) return;
    onChange({ ...base, config: { ...base.config, project_id: p.id, team_id: p.team_id ?? "" }, report: null });
  }

  async function findProjects() {
    setFindErr("");
    setFinding(true);
    try {
      const list = await call<VercelProject[]>("vercel_discover", { secret: draft.secret });
      setProjects(list);
      if (list.length === 0) setFindErr("Aucun projet visible avec ce jeton (vérifiez sa portée : compte ou équipe).");
      else if (!draft.config.project_id) choose(pickVercelProject(list, repo));
    } catch (e) {
      setFindErr(errorMessage(e));
    } finally {
      setFinding(false);
    }
  }

  const secretField = (
    <Field label={info.secret_label} hint={info.secret_help}>
      {draft.provider === "firebase" ? (
        <Textarea rows={3} value={draft.secret} onChange={(e) => setSecret(e.target.value)} placeholder='{"type":"service_account",…}' />
      ) : (
        <Input type="password" value={draft.secret} onChange={(e) => setSecret(e.target.value)} />
      )}
    </Field>
  );

  const fields = (
    <div className="grid gap-3 sm:grid-cols-2">
      {info.fields.map((f) => (
        <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} hint={f.help}>
          {f.options.length > 0 ? (
            <Select value={draft.config[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)}>
              <option value="">—</option>
              {f.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </Select>
          ) : (
            <Input value={draft.config[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
          )}
        </Field>
      ))}
    </div>
  );

  const selected = projects?.find((p) => p.id === draft.config.project_id);

  return (
    <div className="space-y-3 rounded-md border p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{info.label}</h3>
        {onRemove && (
          <button className="text-xs text-destructive" onClick={onRemove}>retirer</button>
        )}
      </div>

      {isVercel ? (
        <>
          <p className="text-sm text-muted-foreground">
            Seul un <b>jeton Vercel</b> est nécessaire : créez-le sur{" "}
            <code>vercel.com/account/tokens</code> (portée : l'équipe du projet, avec une expiration), collez-le, puis
            cliquez sur « Trouver mes projets ».
          </p>
          {secretField}
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" variant="outline" onClick={findProjects} disabled={!draft.secret.trim() || finding}>
              {finding ? <Spinner /> : <Search className="h-4 w-4" />} Trouver mes projets
            </Button>
            {projects && projects.length > 0 && (
              <Field label="Projet Vercel">
                <Select
                  aria-label="Projet Vercel"
                  value={draft.config.project_id ?? ""}
                  onChange={(e) => choose(projects.find((p) => p.id === e.target.value))}
                >
                  <option value="">— choisir —</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.team_name ? ` · ${p.team_name}` : " · compte personnel"}
                      {p.repo ? ` · ${p.repo}` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {findErr && <Alert tone="warning">{findErr}</Alert>}
          {selected && (
            <p className="text-xs text-muted-foreground">
              {selected.repo && repo && selected.repo.toLowerCase() === repo.toLowerCase() ? "✓ Relié au dépôt de cette application. " : ""}
              {selected.framework ? `Framework : ${selected.framework}. ` : ""}
              {selected.url ? `Production : ${selected.url}` : ""}
            </p>
          )}
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Identifiants (remplis automatiquement, saisie manuelle possible)</summary>
            <div className="mt-2">{fields}</div>
          </details>
        </>
      ) : (
        <>
          {fields}
          {secretField}
        </>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Permissions recommandées (minimales)</summary>
        <ul className="mt-2 space-y-1">
          {info.permissions.map((p) => (
            <li key={p.scope + p.access}>
              <Badge tone={p.access === "read" ? "muted" : "warning"}>{p.access === "read" ? "Lecture" : "Écriture"}</Badge>{" "}
              <code>{p.scope}</code> — {p.reason}
            </li>
          ))}
        </ul>
      </details>
      <div className="flex items-center gap-3">
        <Button size="sm" variant="outline" onClick={onTest}>Tester la clé et ses permissions</Button>
        {draft.report &&
          (draft.report.ok ? (
            <Badge tone="success">✓ valide{draft.report.identity ? ` · ${draft.report.identity}` : ""}</Badge>
          ) : (
            <Badge tone="destructive">✗ échec</Badge>
          ))}
        {draft.report && (
          <span className="text-xs">
            lecture {draft.report.can_read ? "✓" : "✗"} · écriture {draft.report.can_write ? "✓" : "✗"}
          </span>
        )}
      </div>
      {draft.report?.warnings.map((w) => (
        <Alert key={w} tone={draft.report?.too_powerful ? "warning" : "muted"}>{w}</Alert>
      ))}
    </div>
  );
}
