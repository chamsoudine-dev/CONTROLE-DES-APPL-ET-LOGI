// Synchronisation chiffrée de bout en bout : schéma du flux, état, synchro manuelle, appareils,
// conflits côte à côte, appairage par QR et rotation de la clé.
import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  GitBranch,
  KeyRound,
  Laptop,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import { call, errorMessage, type Device, type SyncConflict, type SyncReport, type SyncStatus } from "@/lib/api";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { Alert, Badge, Button, Empty, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import { useReauth } from "@/components/Reauth";
import type { PageProps } from "./registry";

type Msg = { tone: "success" | "destructive" | "muted"; text: string } | null;

export function SyncPage({ nav }: PageProps) {
  const [st, setSt] = React.useState<SyncStatus | null>(null);
  const [conflicts, setConflicts] = React.useState<SyncConflict[]>([]);
  const [report, setReport] = React.useState<SyncReport | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [pairing, setPairing] = React.useState<{ payload: string; qr_png_base64: string } | null>(null);
  const [revoking, setRevoking] = React.useState<Device | null>(null);
  const reauth = useReauth();

  const load = React.useCallback(async () => {
    setSt(await call<SyncStatus>("sync_status"));
    setConflicts(await call<SyncConflict[]>("sync_conflicts"));
  }, []);
  React.useEffect(() => {
    load().catch((e) => setMsg({ tone: "destructive", text: errorMessage(e) }));
  }, [load]);

  async function run<T>(fn: () => Promise<T>, ok: (r: T) => string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await reauth(fn);
      setMsg({ tone: "success", text: ok(r) });
      await load();
      return r;
    } catch (e) {
      setMsg({ tone: "destructive", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    const r = await run(() => call<SyncReport>("sync_now"), () => "Synchronisation terminée.");
    if (r) setReport(r);
    setSyncing(false);
  }

  if (!st) {
    return (
      <div className="flex items-center gap-2 py-20 text-sm text-muted-foreground">
        <Spinner /> Lecture de l'état de synchronisation…
      </div>
    );
  }

  const active = st.devices.filter((d) => !d.revoked_at);
  const others = active.filter((d) => !d.is_current);
  const current = st.devices.find((d) => d.is_current);
  const state: "off" | "setup" | "conflict" | "ok" = !st.repo ? "off" : !st.configured ? "setup" : conflicts.length ? "conflict" : "ok";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Synchronisation"
        description="Vos données voyagent chiffrées entre vos appareils, via un dépôt GitHub privé qui ne voit que du chiffré."
        actions={
          st.configured && (
            <Button variant="outline" size="sm" onClick={async () => setPairing(await call("sync_pairing"))}>
              <QrCode className="h-3.5 w-3.5" /> Ajouter un appareil
            </Button>
          )
        }
      />

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      {/* ------------------------------------------------ schéma du flux */}
      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3.5">
          <StatusPill state={state} conflicts={conflicts.length} />
          <span className="text-sm text-muted-foreground">
            {st.last_sync ? `Dernier échange ${timeAgo(st.last_sync)} · ${formatDate(st.last_sync)}` : "Aucun échange pour l'instant"}
          </span>
          {st.configured && (
            <Button className="ml-auto" onClick={syncNow} disabled={busy}>
              <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
              {syncing ? "Synchronisation…" : "Synchroniser maintenant"}
            </Button>
          )}
        </div>

        <div className="grid items-center gap-4 px-5 py-8 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
          <Node
            icon={<Laptop className="h-6 w-6" />}
            title="Cet appareil"
            subtitle={current ? `${current.name} · ${current.platform}` : "appareil local"}
            highlight
          />
          <Link active={state === "ok" || state === "conflict"} syncing={syncing} />
          <Node
            icon={<Cloud className="h-6 w-6" />}
            title="Dépôt chiffré"
            subtitle={st.repo ?? "non configuré"}
            badge={st.configured ? <Lock className="h-3.5 w-3.5" /> : undefined}
            mono
          />
          <Link active={(state === "ok" || state === "conflict") && others.length > 0} syncing={syncing} />
          <Node
            icon={<Smartphone className="h-6 w-6" />}
            title={others.length ? `${others.length} autre(s) appareil(s)` : "Autres appareils"}
            subtitle={others.length ? others.map((d) => d.name).join(", ") : "aucun pour l'instant"}
          />
        </div>

        <div className="grid grid-cols-2 border-t md:grid-cols-4">
          <Metric label="Époque de clé" value={st.epoch !== null ? `n° ${st.epoch}` : "—"} />
          <Metric label="Appareils actifs" value={String(active.length)} />
          <Metric label="Conflits" value={String(conflicts.length)} warn={conflicts.length > 0} />
          <Metric label="Chiffrement" value={st.configured ? "actif" : "inactif"} ok={st.configured} />
        </div>
      </section>

      {/* ------------------------------------------------ mise en route */}
      {state !== "ok" && state !== "conflict" && <Setup st={st} busy={busy} run={run} goSettings={() => nav.go("settings")} />}

      {/* ------------------------------------------------ dernier échange */}
      {report && (
        <section className="rounded-lg border bg-card p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Dernier échange</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Flow icon={<ArrowUp className="h-4 w-4" />} label="Changements locaux captés" value={report.captured} />
            <Flow icon={<ArrowUp className="h-4 w-4" />} label="Lots envoyés" value={report.pushed_batches} />
            <Flow icon={<ArrowDown className="h-4 w-4" />} label="Changements appliqués" value={report.pulled.applied} />
            <Flow icon={<ArrowDown className="h-4 w-4" />} label="Déjà à jour (ignorés)" value={report.pulled.skipped} />
            <Flow icon={<TriangleAlert className="h-4 w-4" />} label="Conflits" value={report.pulled.conflicts} warn={report.pulled.conflicts > 0} />
          </div>
        </section>
      )}

      {/* ------------------------------------------------ conflits */}
      {conflicts.length > 0 && (
        <section className="rounded-lg border border-warning/30 bg-card">
          <div className="border-b border-warning/20 bg-warning/5 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">Conflits à résoudre ({conflicts.length})</h2>
            <p className="text-xs text-muted-foreground">
              Un même élément a été modifié sur deux appareils. La version la plus récente a été retenue ; vous pouvez restaurer l'autre.
            </p>
          </div>
          <div className="divide-y">
            {conflicts.map((c) => (
              <ConflictRow key={c.id} c={c} busy={busy} run={run} />
            ))}
          </div>
        </section>
      )}

      {/* ------------------------------------------------ appareils */}
      <section>
        <h2 className="mb-3 text-[15px] font-semibold">Appareils</h2>
        {st.devices.length === 0 ? (
          <div className="rounded-lg border bg-card">
            <Empty>Aucun appareil enregistré.</Empty>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {st.devices.map((d) => (
              <DeviceCard key={d.id} d={d} onRevoke={() => setRevoking(d)} />
            ))}
          </div>
        )}
      </section>

      {/* ------------------------------------------------ sécurité + zone sensible */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-card p-5">
          <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
            <ShieldCheck className="h-4 w-4 text-success" /> Comment vos données sont protégées
          </h2>
          <ul className="space-y-2.5 text-sm text-muted-foreground">
            <li className="flex gap-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
              <span>
                La clé est dérivée de votre phrase de synchronisation avec <b className="text-foreground">Argon2id</b>. Elle ne quitte jamais vos appareils.
              </span>
            </li>
            <li className="flex gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
              <span>
                Chaque lot est chiffré et authentifié (<b className="text-foreground">XChaCha20-Poly1305</b>) avant d'être envoyé.
              </span>
            </li>
            <li className="flex gap-2.5">
              <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
              <span>GitHub ne stocke que des fichiers illisibles sans la phrase : ni noms d'applications, ni clés, ni licences en clair.</span>
            </li>
          </ul>
        </section>
        {st.configured && <Rotation busy={busy} run={run} />}
      </div>

      <p className="text-xs text-muted-foreground">
        Synchronisation directe en réseau local : prévue (voir docs/sync.md), non activée dans cette version.
      </p>

      <Modal open={!!pairing} title="Ajouter un appareil" onClose={() => setPairing(null)}>
        {pairing && (
          <div className="space-y-4 text-sm">
            <div className="flex justify-center">
              <img src={`data:image/png;base64,${pairing.qr_png_base64}`} alt="QR code d'appairage" className="h-48 w-48 rounded-lg bg-white p-2" />
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
              <li>Installez Control Center sur le nouvel appareil et créez son profil.</li>
              <li>Connectez GitHub, puis choisissez le dépôt indiqué par ce QR code.</li>
              <li>Saisissez la phrase de synchronisation : tout est récupéré et déchiffré sur l'appareil.</li>
            </ol>
            <code className="block break-all rounded-md border bg-muted/50 p-2 text-xs">{pairing.payload}</code>
          </div>
        )}
      </Modal>

      <Modal open={!!revoking} title="Révoquer cet appareil ?" onClose={() => setRevoking(null)}>
        {revoking && (
          <div className="space-y-4 text-sm">
            <p>
              Les futures modifications de <b>{revoking.name}</b> seront ignorées. Pour qu'il ne puisse plus rien lire, faites ensuite une rotation de la clé avec
              une nouvelle phrase.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRevoking(null)}>
                Annuler
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  const d = revoking;
                  setRevoking(null);
                  await run(() => call("device_revoke", { id: d.id }), () => "Appareil révoqué. Faites maintenant une rotation de la clé.");
                }}
              >
                Révoquer
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

type Run = <T>(fn: () => Promise<T>, ok: (r: T) => string) => Promise<T | undefined>;

function StatusPill({ state, conflicts }: { state: "off" | "setup" | "conflict" | "ok"; conflicts: number }) {
  const map = {
    ok: { cls: "border-success/25 bg-success/10 text-success", dot: "bg-success", text: "Synchronisé" },
    conflict: { cls: "border-warning/25 bg-warning/10 text-warning", dot: "bg-warning", text: `${conflicts} conflit(s) à résoudre` },
    setup: { cls: "border-warning/25 bg-warning/10 text-warning", dot: "bg-warning", text: "Phrase de synchronisation requise" },
    off: { cls: "border-border bg-muted text-muted-foreground", dot: "bg-muted-foreground", text: "Non configurée" },
  }[state];
  return (
    <span className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium", map.cls)}>
      <span className={cn("h-2 w-2 rounded-full", map.dot, state === "ok" && "animate-pulse")} />
      {map.text}
    </span>
  );
}

function Node({ icon, title, subtitle, badge, highlight, mono }: { icon: React.ReactNode; title: string; subtitle: string; badge?: React.ReactNode; highlight?: boolean; mono?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2.5 text-center">
      <div className={cn("relative grid h-16 w-16 place-items-center rounded-2xl border", highlight ? "border-primary/40 bg-primary/10 text-primary" : "bg-muted text-foreground")}>
        {icon}
        {badge && <span className="absolute -bottom-1.5 -right-1.5 grid h-6 w-6 place-items-center rounded-full border bg-card text-success">{badge}</span>}
      </div>
      <div className="min-w-0 max-w-[16rem]">
        <div className="text-sm font-semibold">{title}</div>
        <div className={cn("truncate text-xs text-muted-foreground", mono && "font-mono")}>{subtitle}</div>
      </div>
    </div>
  );
}

/** Liaison entre deux nœuds : pointillés animés pendant un échange, verrou au milieu. */
function Link({ active, syncing }: { active: boolean; syncing: boolean }) {
  return (
    <div className="flex items-center justify-center md:w-36" aria-hidden>
      <svg viewBox="0 0 140 24" className="hidden h-6 w-36 md:block">
        <line
          x1={4}
          x2={136}
          y1={12}
          y2={12}
          className={active ? "stroke-primary" : "stroke-border"}
          strokeWidth={2}
          strokeDasharray={active ? "6 5" : "2 5"}
          strokeLinecap="round"
        >
          {syncing && <animate attributeName="stroke-dashoffset" from="22" to="0" dur="0.6s" repeatCount="indefinite" />}
        </line>
        <circle cx={70} cy={12} r={9} className={active ? "fill-card stroke-primary" : "fill-card stroke-border"} strokeWidth={1.5} />
        <path d="M66.5 12.5h7v4h-7z M67.8 12.5v-1.6a2.2 2.2 0 0 1 4.4 0v1.6" className={active ? "stroke-primary" : "stroke-muted-foreground"} fill="none" strokeWidth={1.2} />
      </svg>
      <div className={cn("h-8 w-px md:hidden", active ? "bg-primary" : "bg-border")} />
    </div>
  );
}

function Metric({ label, value, warn, ok }: { label: string; value: string; warn?: boolean; ok?: boolean }) {
  return (
    <div className="border-r px-5 py-3.5 last:border-r-0 [&:nth-child(-n+2)]:border-b md:[&:nth-child(-n+2)]:border-b-0 [&:nth-child(2)]:border-r-0 md:[&:nth-child(2)]:border-r">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 text-lg font-semibold tabular", warn && "text-warning", ok && "text-success")}>{value}</div>
    </div>
  );
}

function Flow({ icon, label, value, warn }: { icon: React.ReactNode; label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-lg border p-3.5">
      <div className={cn("mb-2 inline-grid h-7 w-7 place-items-center rounded-md bg-muted", warn ? "text-warning" : "text-primary")}>{icon}</div>
      <div className={cn("tabular text-2xl font-semibold", warn && "text-warning")}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Setup({ st, busy, run, goSettings }: { st: SyncStatus; busy: boolean; run: Run; goSettings: () => void }) {
  const [pass, setPass] = React.useState("");
  const steps = [
    { done: !!st.repo, title: "Choisir le dépôt privé", text: st.repo ? `Dépôt ${st.repo}` : "Connectez GitHub et choisissez un dépôt privé dans Paramètres." },
    { done: st.configured, title: "Saisir la phrase de synchronisation", text: "Identique sur tous vos appareils : elle crée la clé sur le premier, la retrouve sur les suivants." },
    { done: false, title: "Premier échange", text: "Synchronisez : vos données partent chiffrées vers le dépôt." },
  ];
  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="mb-4 text-[15px] font-semibold">Mise en route</h2>
      <ol className="space-y-4">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold", s.done ? "bg-success/15 text-success" : "border border-input text-muted-foreground")}>
              {s.done ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{s.title}</div>
              <div className="text-sm text-muted-foreground">{s.text}</div>
              {i === 0 && !st.repo && (
                <Button size="sm" variant="outline" className="mt-2" onClick={goSettings}>
                  Ouvrir les Paramètres
                </Button>
              )}
              {i === 1 && st.repo && !st.configured && (
                <div className="mt-2 flex max-w-md gap-2">
                  <Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Phrase de synchronisation" />
                  <Button
                    disabled={!pass || busy}
                    onClick={() =>
                      run(
                        () => call<number>("sync_setup", { passphrase: pass }),
                        (e) => {
                          setPass("");
                          return `Synchronisation activée (époque ${e}).`;
                        },
                      )
                    }
                  >
                    Activer
                  </Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function DeviceCard({ d, onRevoke }: { d: Device; onRevoke: () => void }) {
  const mobile = /android|ios|iphone|ipad/i.test(d.platform);
  const Icon = mobile ? Smartphone : Laptop;
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border bg-card p-4", d.revoked_at && "opacity-60")}>
      <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", d.is_current ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{d.name}</span>
          {d.is_current && <Badge>cet appareil</Badge>}
        </div>
        <div className="text-xs text-muted-foreground">{d.platform}</div>
        <div className="mt-1.5 text-xs text-muted-foreground">
          {d.revoked_at ? (
            <Badge tone="destructive">révoqué {formatDate(d.revoked_at)}</Badge>
          ) : d.last_seen ? (
            `Vu ${timeAgo(d.last_seen)}`
          ) : (
            "Jamais vu"
          )}
        </div>
      </div>
      {!d.revoked_at && !d.is_current && (
        <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onRevoke}>
          Révoquer
        </Button>
      )}
    </div>
  );
}

function ConflictRow({ c, busy, run }: { c: SyncConflict; busy: boolean; run: Run }) {
  const keys = Array.from(new Set([...Object.keys(c.current ?? {}), ...Object.keys(c.discarded ?? {})]));
  const show = (v: unknown) => (v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v));
  return (
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="warning">{c.entity}</Badge>
        <span className="font-mono text-xs text-muted-foreground">{c.entity_id}</span>
        <span className="text-xs text-muted-foreground">· {formatDate(c.created_at)}</span>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="border-b px-3 py-2 font-medium">Champ</th>
              <th className="border-b px-3 py-2 font-medium">Version retenue (la plus récente)</th>
              <th className="border-b px-3 py-2 font-medium">Version écartée</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const a = show(c.current?.[k]);
              const b = show(c.discarded?.[k]);
              const diff = a !== b;
              return (
                <tr key={k} className={cn("border-b last:border-b-0", diff && "bg-warning/5")}>
                  <td className="px-3 py-2 font-mono text-xs">{k}</td>
                  <td className="max-w-[16rem] truncate px-3 py-2" title={a}>
                    {a}
                  </td>
                  <td className={cn("max-w-[16rem] truncate px-3 py-2", diff && "font-medium text-warning")} title={b}>
                    {b}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => call("sync_resolve", { id: c.id, restoreDiscarded: false }), () => "Version retenue conservée.")}>
          Garder la version retenue
        </Button>
        <Button size="sm" disabled={busy} onClick={() => run(() => call("sync_resolve", { id: c.id, restoreDiscarded: true }), () => "Version écartée restaurée (elle sera propagée).")}>
          Restaurer la version écartée
        </Button>
      </div>
    </div>
  );
}

function Rotation({ busy, run }: { busy: boolean; run: Run }) {
  const [newPass, setNewPass] = React.useState("");
  return (
    <section className="rounded-lg border border-destructive/25 bg-card p-5">
      <h2 className="mb-1 flex items-center gap-2 text-[15px] font-semibold">
        <TriangleAlert className="h-4 w-4 text-destructive" /> Zone sensible : rotation de la clé
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Après la perte d'un appareil : crée une nouvelle époque chiffrée avec une <b className="text-foreground">nouvelle</b> phrase et ré-envoie tout. L'appareil perdu ne
        peut plus rien lire ; vos autres appareils devront saisir la nouvelle phrase.
      </p>
      <Field label="Nouvelle phrase de synchronisation" hint="12 caractères minimum.">
        <Input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
      </Field>
      <Button
        variant="destructive"
        className="mt-3"
        disabled={newPass.length < 12 || busy}
        onClick={() =>
          run(
            () => call<number>("sync_rotate_epoch", { newPassphrase: newPass }),
            (e) => {
              setNewPass("");
              return `Nouvelle époque ${e} : synchronisez pour ré-envoyer les données.`;
            },
          )
        }
      >
        Faire la rotation
      </Button>
    </section>
  );
}
