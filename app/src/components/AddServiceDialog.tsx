// « Ajouter un service » sur la fiche d'une application existante (ex. relier un projet Vercel).
import * as React from "react";
import { Plus } from "lucide-react";
import { call, errorMessage, type ProviderId, type ProviderInfo, type TestReport } from "@/lib/api";
import { Alert, Button, Field, Modal, Select, Spinner } from "./ui";
import { ServiceEditor, type ServiceDraft } from "./ServiceEditor";

const PROVIDERS: ProviderId[] = ["vercel", "netlify", "cloudflare", "supabase", "firebase", "cloudinary", "custom"];

export function AddServiceButton({ appId, repo, onAdded }: { appId: string; repo: string | null; onAdded: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [catalog, setCatalog] = React.useState<ProviderInfo[]>([]);
  const [draft, setDraft] = React.useState<ServiceDraft>({ provider: "vercel", config: {}, secret: "", report: null });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    if (open && catalog.length === 0) call<ProviderInfo[]>("providers_catalog").then(setCatalog).catch(() => undefined);
  }, [open, catalog.length]);

  const info = catalog.find((c) => c.provider === draft.provider);

  async function test() {
    setErr("");
    try {
      const report = await call<TestReport>("connector_test_draft", {
        provider: draft.provider,
        config: draft.config,
        secret: draft.secret || null,
      });
      setDraft((d) => ({ ...d, report }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  async function save() {
    setErr("");
    setBusy(true);
    try {
      await call("connector_add", {
        appId,
        provider: draft.provider,
        config: draft.config,
        secret: draft.secret || null,
        environment: "production",
      });
      setOpen(false);
      setDraft({ provider: "vercel", config: {}, secret: "", report: null });
      onAdded();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Ajouter un service
      </Button>
      <Modal open={open} title="Ajouter un service" onClose={() => setOpen(false)}>
        <div className="space-y-3">
          <Field label="Fournisseur">
            <Select
              value={draft.provider}
              onChange={(e) => setDraft({ provider: e.target.value as ProviderId, config: {}, secret: "", report: null })}
            >
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>{catalog.find((c) => c.provider === p)?.label ?? p}</option>
              ))}
            </Select>
          </Field>
          {info ? (
            <ServiceEditor draft={draft} info={info} repo={repo} onChange={setDraft} onTest={test} />
          ) : (
            <Spinner />
          )}
          {err && <Alert tone="destructive">{err}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
            <Button onClick={save} disabled={busy || !info}>
              {busy && <Spinner />} Enregistrer
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
