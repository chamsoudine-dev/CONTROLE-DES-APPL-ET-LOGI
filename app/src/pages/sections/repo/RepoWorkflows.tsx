// Onglet « Workflows » : liste des workflows du dépôt, lancement guidé (branche + champs).
import * as React from "react";
import { Play, RefreshCw } from "lucide-react";
import { call, errorMessage } from "@/lib/api";
import { Alert, Badge, Button, Empty, Field, Input, Select, Spinner } from "@/components/ui";
import { useAction } from "@/components/ActionDialog";
import { ExtLink, repoQuery, useRepo, WriteBlocked } from "./shared";

export interface WorkflowInput {
  name: string;
  description: string;
  default: string;
  required: boolean;
  kind: string;
  options: string[];
}

export interface Workflow {
  id: number;
  name: string;
  path: string;
  file: string;
  state: string;
  html_url: string;
  dispatchable: boolean;
  inputs: WorkflowInput[];
}

export function RepoWorkflows({ onDispatched }: { onDispatched: () => void }) {
  const ctx = useRepo();
  const [list, setList] = React.useState<Workflow[] | null>(null);
  const [err, setErr] = React.useState("");
  const [open, setOpen] = React.useState<number | null>(null);

  const load = React.useCallback(() => {
    setErr("");
    setList(null);
    repoQuery<Workflow[]>(ctx.connectorId, "workflows")
      .then(setList)
      .catch((e) => {
        setErr(errorMessage(e));
        setList([]);
      });
  }, [ctx.connectorId]);
  React.useEffect(load, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Lancez un workflow à la main sur la branche <b>{ctx.branch}</b> (modifiable en haut de la section).
        </p>
        <Button size="sm" variant="ghost" onClick={load} aria-label="Actualiser les workflows">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
      {err && <Alert tone="destructive">{err}</Alert>}
      {!ctx.canRelease && <WriteBlocked what="Le lancement de workflows (« Tag / release / workflow ») est" />}
      {list === null ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>Aucun workflow GitHub Actions dans ce dépôt.</Empty>
      ) : (
        <ul className="divide-y rounded-md border">
          {list.map((w) => (
            <li key={w.id} className="p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{w.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    <code>{w.path}</code> · <ExtLink href={w.html_url}>voir sur GitHub</ExtLink>
                  </div>
                </div>
                {w.state !== "active" && <Badge tone="muted">désactivé</Badge>}
                {w.dispatchable ? (
                  <Button
                    size="sm"
                    variant={open === w.id ? "secondary" : "outline"}
                    disabled={!ctx.canRelease || w.state !== "active"}
                    onClick={() => setOpen(open === w.id ? null : w.id)}
                  >
                    <Play className="h-3.5 w-3.5" /> Lancer
                  </Button>
                ) : (
                  <Badge tone="muted">automatique</Badge>
                )}
              </div>
              {!w.dispatchable && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Se déclenche tout seul (push, tag, planning…). Pour pouvoir le lancer d'ici, ajoutez{" "}
                  <code>workflow_dispatch:</code> dans la section <code>on:</code> de <code>{w.file}</code> (onglet Fichiers).
                </p>
              )}
              {open === w.id && (
                <DispatchForm
                  workflow={w}
                  onDone={() => {
                    setOpen(null);
                    onDispatched();
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DispatchForm({ workflow, onDone }: { workflow: Workflow; onDone: () => void }) {
  const ctx = useRepo();
  const action = useAction();
  const [ref, setRef] = React.useState(ctx.branch);
  const [values, setValues] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(workflow.inputs.map((i) => [i.name, i.default || (i.kind === "boolean" ? "false" : i.options[0] ?? "")])),
  );
  const missing = workflow.inputs.filter((i) => i.required && !values[i.name]?.trim());

  function submit() {
    const inputs = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ""));
    action
      .start(
        () =>
          call("action_prepare", {
            connectorId: ctx.connectorId,
            action: "workflow_dispatch",
            params: { workflow: workflow.file, workflow_name: workflow.name, ref, inputs },
          }),
        onDone,
      )
      .catch(() => undefined);
  }

  return (
    <div className="mt-3 space-y-3 rounded-md bg-muted/50 p-3">
      <Field label="Branche">
        <Select value={ref} onChange={(e) => setRef(e.target.value)}>
          {ctx.branches.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </Select>
      </Field>
      {workflow.inputs.map((i) => (
        <Field key={i.name} label={`${i.name}${i.required ? " *" : ""}`} hint={i.description || undefined}>
          {i.kind === "boolean" ? (
            <Select value={values[i.name]} onChange={(e) => setValues({ ...values, [i.name]: e.target.value })}>
              <option value="true">oui (true)</option>
              <option value="false">non (false)</option>
            </Select>
          ) : i.options.length > 0 ? (
            <Select value={values[i.name]} onChange={(e) => setValues({ ...values, [i.name]: e.target.value })}>
              {i.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </Select>
          ) : (
            <Input value={values[i.name] ?? ""} onChange={(e) => setValues({ ...values, [i.name]: e.target.value })} />
          )}
        </Field>
      ))}
      {action.error && <Alert tone="destructive">{action.error}</Alert>}
      <Button size="sm" onClick={submit} disabled={missing.length > 0}>
        <Play className="h-3.5 w-3.5" /> Lancer « {workflow.name} »
      </Button>
      {missing.length > 0 && <p className="text-xs text-muted-foreground">Champs requis : {missing.map((m) => m.name).join(", ")}</p>}
      {action.dialog}
    </div>
  );
}
