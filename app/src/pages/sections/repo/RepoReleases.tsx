// Onglet « Releases » : création guidée d'un tag + release (version suivante proposée) et
// liste des releases existantes.
import * as React from "react";
import { RefreshCw, Tag } from "lucide-react";
import { call, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/utils";
import { Alert, Badge, Button, Empty, Field, Input, Select, Spinner, Textarea } from "@/components/ui";
import { useAction } from "@/components/ActionDialog";
import { ExtLink, repoQuery, useRepo, WriteBlocked } from "./shared";

interface Release {
  id: number;
  tag: string;
  name: string | null;
  draft: boolean;
  prerelease: boolean;
  created_at: string;
  html_url: string;
  assets: number;
}

/** Versions suivantes (correctif, mineure, majeure) à partir du plus haut tag `vX.Y.Z`. */
export function nextVersions(tags: string[]): { patch: string; minor: string; major: string; latest: string | null } {
  const parsed = tags
    .map((t) => /^(v?)(\d+)\.(\d+)\.(\d+)$/.exec(t))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ prefix: m[1], v: [Number(m[2]), Number(m[3]), Number(m[4])] as const, tag: m[0] }))
    .sort((a, b) => b.v[0] - a.v[0] || b.v[1] - a.v[1] || b.v[2] - a.v[2]);
  const top = parsed[0];
  if (!top) return { patch: "v0.1.0", minor: "v0.1.0", major: "v1.0.0", latest: null };
  const [M, m, p] = top.v;
  const pre = top.prefix;
  return { patch: `${pre}${M}.${m}.${p + 1}`, minor: `${pre}${M}.${m + 1}.0`, major: `${pre}${M + 1}.0.0`, latest: top.tag };
}

export function RepoReleases() {
  const ctx = useRepo();
  const action = useAction();
  const [data, setData] = React.useState<{ releases: Release[]; tags: string[] } | null>(null);
  const [err, setErr] = React.useState("");
  const [tag, setTag] = React.useState("");
  const [target, setTarget] = React.useState(ctx.branch);
  const [name, setName] = React.useState("");
  const [body, setBody] = React.useState("");
  const [autoNotes, setAutoNotes] = React.useState(true);
  const [prerelease, setPrerelease] = React.useState(false);
  const [draft, setDraft] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    setErr("");
    repoQuery<{ releases: Release[]; tags: string[] }>(ctx.connectorId, "releases")
      .then((d) => {
        setData(d);
        setTag((t) => t || nextVersions(d.tags).patch);
      })
      .catch((e) => {
        setErr(errorMessage(e));
        setData({ releases: [], tags: [] });
      });
  }, [ctx.connectorId]);
  React.useEffect(load, [load]);
  React.useEffect(() => setTarget(ctx.branch), [ctx.branch]);

  const next = nextVersions(data?.tags ?? []);
  const exists = !!data?.tags.includes(tag.trim());

  function submit() {
    setDone(null);
    action
      .start(
        () =>
          call("action_prepare", {
            connectorId: ctx.connectorId,
            action: "create_release",
            params: {
              tag: tag.trim(),
              target,
              name: name.trim() || tag.trim(),
              body,
              prerelease,
              draft,
              generate_release_notes: autoNotes,
            },
          }),
        (r) => {
          const url = (r as { url?: string } | null)?.url;
          setDone(url ?? "");
          setTag("");
          setName("");
          setBody("");
          load();
        },
      )
      .catch(() => undefined);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-md border p-3">
        <div className="flex items-center gap-2 font-medium">
          <Tag className="h-4 w-4" /> Nouvelle release
          {next.latest && <span className="text-xs font-normal text-muted-foreground">dernière : {next.latest}</span>}
        </div>
        {!ctx.canRelease && <WriteBlocked what="La création de releases (« Tag / release / workflow ») est" />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tag (version)">
            <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="v1.2.3" />
            <div className="mt-1 flex flex-wrap gap-1">
              {(["patch", "minor", "major"] as const).map((k) => (
                <button key={k} type="button" className="rounded border px-1.5 py-0.5 text-xs hover:bg-muted" onClick={() => setTag(next[k])}>
                  {k === "patch" ? "correctif" : k === "minor" ? "mineure" : "majeure"} {next[k]}
                </button>
              ))}
            </div>
            {exists && <p className="mt-1 text-xs text-destructive">Ce tag existe déjà.</p>}
          </Field>
          <Field label="Depuis la branche">
            <Select value={target} onChange={(e) => setTarget(e.target.value)}>
              {ctx.branches.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Titre (facultatif)">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={tag || "v1.2.3"} />
        </Field>
        <Field label="Notes de version (facultatif)">
          <Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Nouveautés, corrections…" />
        </Field>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={autoNotes} onChange={(e) => setAutoNotes(e.target.checked)} /> Générer les notes à partir des commits
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={prerelease} onChange={(e) => setPrerelease(e.target.checked)} /> Pré-version
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} /> Brouillon
          </label>
        </div>
        {action.error && <Alert tone="destructive">{action.error}</Alert>}
        {done !== null && (
          <Alert tone="success">
            Release créée. {done && <ExtLink href={done}>Voir sur GitHub</ExtLink>} Si un workflow se déclenche sur les tags, il
            apparaît dans « Exécutions ».
          </Alert>
        )}
        <Button onClick={submit} disabled={!ctx.canRelease || !tag.trim() || exists}>
          Créer le tag et la release
        </Button>
      </div>

      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium">Releases publiées</h4>
        <Button size="sm" variant="ghost" onClick={load} aria-label="Actualiser les releases">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
      {err && <Alert tone="destructive">{err}</Alert>}
      {data === null ? (
        <Spinner />
      ) : data.releases.length === 0 ? (
        <Empty>Aucune release pour l'instant.</Empty>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {data.releases.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 p-2.5">
              <code className="font-medium">{r.tag}</code>
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              {r.draft && <Badge tone="muted">brouillon</Badge>}
              {r.prerelease && <Badge tone="warning">pré-version</Badge>}
              <span className="text-xs text-muted-foreground">
                {r.assets} fichier{r.assets > 1 ? "s" : ""} · {timeAgo(r.created_at)}
              </span>
              <ExtLink href={r.html_url}>ouvrir</ExtLink>
            </li>
          ))}
        </ul>
      )}
      {action.dialog}
    </div>
  );
}
