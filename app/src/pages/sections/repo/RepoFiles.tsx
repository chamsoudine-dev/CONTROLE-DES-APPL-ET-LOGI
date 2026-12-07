// Onglet « Fichiers » : explorer les dossiers d'une branche, ouvrir un fichier, le modifier,
// voir les changements puis l'envoyer (commit direct ou nouvelle branche + pull request).
// Toute écriture passe par le circuit habituel : droits → aperçu → confirmation → journal.
import * as React from "react";
import { ArrowUp, Eye, File, FilePlus, Folder, Pencil, RefreshCw, Send, Trash2 } from "lucide-react";
import { call, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { diffLines, diffStats, withContext } from "@/lib/diff";
import { Alert, Badge, Button, Empty, Input, Spinner } from "@/components/ui";
import { useAction } from "@/components/ActionDialog";
import { ExtLink, repoQuery, useRepo, WriteBlocked } from "./shared";

interface Entry {
  name: string;
  path: string;
  type: "file" | "dir" | "symlink" | "submodule";
  size: number;
  sha: string;
}

interface FileData {
  path: string;
  name: string;
  sha: string;
  size: number;
  html_url: string;
  binary: boolean;
  too_large: boolean;
  text: string | null;
}

/** Fichier ouvert : `sha` absent pour un nouveau fichier. */
interface Open {
  path: string;
  sha: string | null;
  original: string;
  html_url?: string;
  unsupported?: "binary" | "too_large";
  size: number;
}

function parentOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}

function formatSize(n: number): string {
  return n < 1024 ? `${n} o` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} Ko` : `${(n / 1024 / 1024).toFixed(1)} Mo`;
}

/** Nom de branche proposé pour envoyer une modification sans toucher la branche courante. */
export function suggestBranch(path: string, now = new Date()): string {
  const base = (path.split("/").pop() ?? "fichier").replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return `cc/${base || "modif"}-${stamp}`;
}

export function RepoFiles() {
  const ctx = useRepo();
  const action = useAction();
  const [dir, setDir] = React.useState("");
  const [entries, setEntries] = React.useState<Entry[] | null>(null);
  const [treeErr, setTreeErr] = React.useState("");
  const [file, setFile] = React.useState<Open | null>(null);
  const [draft, setDraft] = React.useState("");
  const [loadingFile, setLoadingFile] = React.useState(false);
  const [fileErr, setFileErr] = React.useState("");
  const [view, setView] = React.useState<"edit" | "diff">("edit");
  const [newName, setNewName] = React.useState<string | null>(null);
  // Envoi
  const [message, setMessage] = React.useState("");
  const [mode, setMode] = React.useState<"direct" | "branch">("direct");
  const [newBranch, setNewBranch] = React.useState("");
  const [openPr, setOpenPr] = React.useState(true);
  const [sent, setSent] = React.useState<{ commit_url?: string; pr_url?: string; branch?: string; deleted?: boolean } | null>(null);

  const dirty = file !== null && !file.unsupported && draft !== file.original;
  const isNew = file !== null && file.sha === null;

  const loadDir = React.useCallback(
    (path: string) => {
      setTreeErr("");
      setEntries(null);
      repoQuery<Entry[]>(ctx.connectorId, "tree", { path, ref: ctx.branch })
        .then((e) => {
          setEntries(e);
          setDir(path);
        })
        .catch((e) => {
          setTreeErr(errorMessage(e));
          setEntries([]);
        });
    },
    [ctx.connectorId, ctx.branch],
  );

  // Changement de branche : on revient à la racine.
  React.useEffect(() => {
    setFile(null);
    loadDir("");
  }, [loadDir]);

  function guard(): boolean {
    return !dirty || window.confirm("Les modifications non envoyées de ce fichier seront perdues. Continuer ?");
  }

  function resetSend(path: string) {
    setMessage(`Mise à jour de ${path}`);
    setMode("direct");
    setNewBranch(suggestBranch(path));
    setOpenPr(true);
    setView("edit");
  }

  async function openFile(path: string) {
    if (!guard()) return;
    setFileErr("");
    setSent(null);
    setLoadingFile(true);
    try {
      const f = await repoQuery<FileData>(ctx.connectorId, "file", { path, ref: ctx.branch });
      const unsupported = f.too_large ? "too_large" : f.binary || f.text === null ? "binary" : undefined;
      setFile({ path: f.path, sha: f.sha, original: f.text ?? "", html_url: f.html_url, unsupported, size: f.size });
      setDraft(f.text ?? "");
      resetSend(f.path);
    } catch (e) {
      setFileErr(errorMessage(e));
    } finally {
      setLoadingFile(false);
    }
  }

  function createFile() {
    const name = (newName ?? "").trim().replace(/^\/+/, "");
    if (!name || !guard()) return;
    const path = dir ? `${dir}/${name}` : name;
    setFile({ path, sha: null, original: "", size: 0 });
    setDraft("");
    setNewName(null);
    setSent(null);
    resetSend(path);
    setMessage(`Ajout de ${path}`);
  }

  function send() {
    if (!file) return;
    const lines = diffLines(file.original, draft);
    const st = diffStats(lines, file.original, draft);
    setSent(null);
    action
      .start(
        () =>
          call("action_prepare", {
            connectorId: ctx.connectorId,
            action: "commit_file",
            params: {
              path: file.path,
              branch: ctx.branch,
              message: message.trim(),
              content: draft,
              sha: file.sha ?? undefined,
              new_branch: mode === "branch" ? newBranch.trim() : undefined,
              open_pr: mode === "branch" && openPr,
              diff_stats: `+${st.added} / −${st.removed} lignes`,
            },
          }),
        (r) => {
          const res = (r ?? {}) as { commit_url?: string; pr_url?: string; branch?: string; sha?: string };
          setSent(res);
          if (mode === "direct") {
            // Le fichier envoyé devient la nouvelle version de référence (nouveau sha).
            setFile((f) => (f ? { ...f, sha: res.sha ?? f.sha, original: draft } : f));
            loadDir(dir);
          } else {
            // La branche courante n'a pas changé : on revient à sa version du fichier.
            setDraft(file.original);
          }
          setView("edit");
        },
      )
      .catch(() => undefined);
  }

  function remove() {
    if (!file?.sha) return;
    const target = file;
    setSent(null);
    action
      .start(
        () =>
          call("action_prepare", {
            connectorId: ctx.connectorId,
            action: "delete_file",
            params: { path: target.path, branch: ctx.branch, message: `Suppression de ${target.path}`, sha: target.sha },
          }),
        (r) => {
          setSent({ ...((r ?? {}) as { commit_url?: string }), deleted: true });
          setFile(null);
          loadDir(dir);
        },
      )
      .catch(() => undefined);
  }

  const crumbs = dir ? dir.split("/") : [];
  const lines = file && view === "diff" ? diffLines(file.original, draft) : null;
  const stats = file && dirty ? diffStats(diffLines(file.original, draft), file.original, draft) : null;
  const canSend = ctx.canEditCode && !!file && (dirty || isNew) && message.trim() !== "" && (mode === "direct" || newBranch.trim() !== "");

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(220px,300px)_1fr]">
      {/* Arborescence */}
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => guard() && loadDir("")}>
            {ctx.repo.split("/")[1]}
          </button>
          {crumbs.map((c, i) => (
            <React.Fragment key={i}>
              <span className="text-muted-foreground">/</span>
              <button type="button" className="hover:underline" onClick={() => loadDir(crumbs.slice(0, i + 1).join("/"))}>
                {c}
              </button>
            </React.Fragment>
          ))}
        </div>
        <div className="flex gap-1">
          {dir && (
            <Button size="sm" variant="ghost" onClick={() => loadDir(parentOf(dir))} aria-label="Dossier parent">
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => loadDir(dir)} aria-label="Actualiser les fichiers">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="outline" disabled={!ctx.canEditCode} onClick={() => setNewName(newName === null ? "" : null)}>
            <FilePlus className="h-4 w-4" /> Nouveau fichier
          </Button>
        </div>
        {newName !== null && (
          <div className="flex gap-1">
            <Input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createFile()}
              placeholder={dir ? `nom (dans ${dir}/)` : "chemin/nom.ext"}
              className="h-8"
            />
            <Button size="sm" onClick={createFile} disabled={!newName.trim()}>Créer</Button>
          </div>
        )}
        {treeErr && <Alert tone="destructive">{treeErr}</Alert>}
        {entries === null ? (
          <Spinner />
        ) : entries.length === 0 && !treeErr ? (
          <Empty>Dossier vide.</Empty>
        ) : (
          <ul className="max-h-[480px] overflow-auto rounded-md border text-sm">
            {entries.map((e) => (
              <li key={e.path}>
                <button
                  type="button"
                  className={cn(
                    "flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-muted",
                    file?.path === e.path && "bg-muted font-medium",
                  )}
                  onClick={() => (e.type === "dir" ? guard() && loadDir(e.path) : e.type === "file" ? openFile(e.path) : undefined)}
                  disabled={e.type !== "dir" && e.type !== "file"}
                >
                  {e.type === "dir" ? <Folder className="h-4 w-4 shrink-0 text-primary" /> : <File className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  {e.type === "file" && <span className="text-xs text-muted-foreground">{formatSize(e.size)}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Éditeur */}
      <div className="min-w-0 space-y-3">
        {!ctx.canEditCode && <WriteBlocked what="La modification des fichiers (« Modifier le code (fichiers) ») est" />}
        {sent && (
          <Alert tone="success">
            {sent.deleted ? "Fichier supprimé. " : sent.pr_url ? "Modification envoyée sur une nouvelle branche. " : "Modification envoyée. "}
            {sent.commit_url && <ExtLink href={sent.commit_url}>Voir le commit</ExtLink>}
            {sent.pr_url && (
              <>
                {" · "}
                <ExtLink href={sent.pr_url}>Ouvrir la pull request</ExtLink>
              </>
            )}
            {!sent.pr_url && sent.branch && sent.branch !== ctx.branch && ` (branche « ${sent.branch} »)`}
          </Alert>
        )}
        {fileErr && <Alert tone="destructive">{fileErr}</Alert>}
        {action.error && <Alert tone="destructive">{action.error}</Alert>}
        {loadingFile ? (
          <Spinner />
        ) : !file ? (
          <Empty>Choisissez un fichier à gauche pour le lire ou le modifier, ou créez-en un nouveau.</Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-sm font-medium">{file.path}</code>
              {isNew && <Badge tone="warning">nouveau</Badge>}
              {dirty && stats && (
                <Badge tone="warning">
                  modifié · +{stats.added} / −{stats.removed}
                </Badge>
              )}
              {file.html_url && <ExtLink href={file.html_url}>GitHub</ExtLink>}
              {!file.unsupported && !isNew && (
                <Button size="sm" variant="ghost" onClick={() => setView(view === "edit" ? "diff" : "edit")} disabled={!dirty}>
                  {view === "edit" ? <Eye className="h-4 w-4" /> : <Pencil className="h-4 w-4" />} {view === "edit" ? "Voir les changements" : "Modifier"}
                </Button>
              )}
              {file.sha && (
                <Button size="sm" variant="ghost" disabled={!ctx.canEditCode || dirty} onClick={remove} aria-label="Supprimer le fichier">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>

            {file.unsupported ? (
              <Alert tone="muted">
                {file.unsupported === "too_large"
                  ? `Fichier trop volumineux pour l'éditeur (${formatSize(file.size)}, 1 Mo max).`
                  : "Fichier binaire (image, archive…) : il ne peut pas être modifié ici."}{" "}
                {file.html_url && <ExtLink href={file.html_url}>Ouvrir sur GitHub</ExtLink>}
              </Alert>
            ) : view === "diff" ? (
              <DiffView lines={lines} />
            ) : (
              <textarea
                aria-label={`Contenu de ${file.path}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const t = e.currentTarget;
                    const { selectionStart: s, selectionEnd: en } = t;
                    const next = `${draft.slice(0, s)}  ${draft.slice(en)}`;
                    setDraft(next);
                    requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
                  }
                }}
                readOnly={!ctx.canEditCode}
                wrap="off"
                spellCheck={false}
                className="h-[480px] w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-[13px] leading-5 outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/20"
              />
            )}

            {!file.unsupported && (dirty || isNew) && (
              <div className="space-y-3 rounded-md border p-3">
                <div className="font-medium">Envoyer la modification</div>
                <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Message du commit" aria-label="Message du commit" />
                <div className="space-y-2 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="radio" checked={mode === "direct"} onChange={() => setMode("direct")} />
                    Directement sur la branche <b>{ctx.branch}</b>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" checked={mode === "branch"} onChange={() => setMode("branch")} />
                    Sur une nouvelle branche (plus sûr : relecture avant fusion)
                  </label>
                  {mode === "branch" && (
                    <div className="space-y-2 pl-6">
                      <Input value={newBranch} onChange={(e) => setNewBranch(e.target.value)} className="h-8" aria-label="Nom de la nouvelle branche" />
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={openPr} onChange={(e) => setOpenPr(e.target.checked)} /> Ouvrir une pull request vers{" "}
                        <b>{ctx.branch}</b>
                      </label>
                    </div>
                  )}
                </div>
                {mode === "direct" && ctx.branch === ctx.defaultBranch && (
                  <p className="text-xs text-muted-foreground">
                    « {ctx.branch} » est la branche principale : l'envoi déclenche les workflows liés (ex. publication de
                    l'interface, déploiement Vercel).
                  </p>
                )}
                <div className="flex gap-2">
                  <Button onClick={send} disabled={!canSend}>
                    <Send className="h-4 w-4" /> Envoyer…
                  </Button>
                  {!isNew && (
                    <Button variant="ghost" onClick={() => setDraft(file.original)}>
                      Annuler les changements
                    </Button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {action.dialog}
    </div>
  );
}

function DiffView({ lines }: { lines: ReturnType<typeof diffLines> }) {
  if (!lines) return <Alert tone="muted">Fichier trop grand pour afficher le détail des changements.</Alert>;
  const shown = withContext(lines, 3);
  if (shown.length === 0) return <Empty>Aucun changement.</Empty>;
  return (
    <div className="max-h-[480px] overflow-auto rounded-md border font-mono text-[12px] leading-5" aria-label="Changements">
      {shown.map((l, i) =>
        l === null ? (
          <div key={i} className="bg-muted px-3 text-muted-foreground">…</div>
        ) : (
          <div
            key={i}
            className={cn(
              "flex whitespace-pre",
              l.kind === "add" && "bg-success/15",
              l.kind === "del" && "bg-destructive/15",
            )}
          >
            <span className="w-10 shrink-0 select-none pr-2 text-right text-muted-foreground">{l.oldNo ?? ""}</span>
            <span className="w-10 shrink-0 select-none pr-2 text-right text-muted-foreground">{l.newNo ?? ""}</span>
            <span className="w-4 shrink-0 select-none">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
            <span>{l.text}</span>
          </div>
        ),
      )}
    </div>
  );
}
