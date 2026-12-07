// Éléments communs aux onglets de la section « Dépôt ».
import * as React from "react";
import { CheckCircle2, CircleDashed, Clock, MinusCircle, XCircle } from "lucide-react";
import { call } from "@/lib/api";
import { Badge } from "@/components/ui";

export interface RepoCtx {
  connectorId: string;
  repo: string;
  /** Branche choisie en haut de la section (partagée par les onglets). */
  branch: string;
  defaultBranch: string;
  branches: string[];
  readOnly: boolean;
  canRelease: boolean;
  canRedeploy: boolean;
  canEditCode: boolean;
}

export const RepoContext = React.createContext<RepoCtx | null>(null);

export function useRepo(): RepoCtx {
  const c = React.useContext(RepoContext);
  if (!c) throw new Error("RepoContext manquant");
  return c;
}

/** Lecture GitHub (aucune écriture) via le cœur Rust. */
export function repoQuery<T>(connectorId: string, kind: string, params: Record<string, unknown> = {}): Promise<T> {
  return call<T>("connector_query", { connectorId, kind, params });
}

export interface Run {
  id: number;
  name: string;
  title: string | null;
  run_number: number;
  status: string;
  conclusion: string | null;
  branch: string;
  event: string;
  actor: string | null;
  created_at: string;
  html_url: string;
}

/** Libellé + couleur d'un statut d'exécution GitHub Actions. */
export function runState(r: Pick<Run, "status" | "conclusion">): { label: string; tone: "success" | "destructive" | "warning" | "muted" | "default"; icon: React.ReactNode } {
  if (r.status !== "completed") {
    return {
      label: r.status === "queued" || r.status === "waiting" || r.status === "pending" ? "En attente" : "En cours",
      tone: "default",
      icon: r.status === "in_progress" ? <CircleDashed className="h-3.5 w-3.5 animate-spin" /> : <Clock className="h-3.5 w-3.5" />,
    };
  }
  switch (r.conclusion) {
    case "success":
      return { label: "Réussi", tone: "success", icon: <CheckCircle2 className="h-3.5 w-3.5" /> };
    case "failure":
    case "timed_out":
    case "startup_failure":
      return { label: "Échec", tone: "destructive", icon: <XCircle className="h-3.5 w-3.5" /> };
    case "cancelled":
      return { label: "Annulé", tone: "muted", icon: <MinusCircle className="h-3.5 w-3.5" /> };
    case "skipped":
      return { label: "Ignoré", tone: "muted", icon: <MinusCircle className="h-3.5 w-3.5" /> };
    default:
      return { label: r.conclusion ?? "?", tone: "warning", icon: <Clock className="h-3.5 w-3.5" /> };
  }
}

export function RunBadge({ run }: { run: Pick<Run, "status" | "conclusion"> }) {
  const s = runState(run);
  return (
    <Badge tone={s.tone}>
      <span className="inline-flex items-center gap-1">
        {s.icon} {s.label}
      </span>
    </Badge>
  );
}

/** Message affiché quand le mode ou la matrice bloque une écriture. */
export function WriteBlocked({ what }: { what: string }) {
  return (
    <p className="text-xs text-muted-foreground">
      {what} désactivé : passez l'application en « Lecture-écriture » et autorisez l'action dans <b>Droits</b> (bas de page).
    </p>
  );
}

/** Lien externe (ouvert dans le navigateur du système). */
export function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
      {children}
    </a>
  );
}
