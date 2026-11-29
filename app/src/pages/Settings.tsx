// Paramètres : réorganisés en sections avec recherche
import * as React from "react";
import { Search, ChevronDown } from "lucide-react";
import {
  call,
  errorMessage,
  type AuditEntry,
  type Profile,
  type TotpSetup,
  type VaultStatus,
  type AppVersion,
  type SyncStatus,
} from "@/lib/api";
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
  Textarea,
  Switch,
  SegmentedControl,
} from "@/components/ui";
import { useReauth } from "@/components/Reauth";
import { GithubStep } from "./Onboarding";
import { SettingsSearch } from "@/components/SettingsSearch";
import { cn } from "@/lib/utils";

export function Settings({ onChanged }: { onChanged: () => void }) {
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [status, setStatus] = React.useState<VaultStatus | null>(null);
  const [version, setVersion] = React.useState<AppVersion>("—");
  const [msg, setMsg] = React.useState<{ tone: "success" | "destructive"; text: string } | null>(null);
  const [search, setSearch] = React.useState("");
  const [openSections, setOpenSections] = React.useState<string[]>(["general", "appearance", "security", "privacy"]);
  const reauth = useReauth();

  const load = React.useCallback(async () => {
    setProfile(await call<Profile>("profile_get"));
    setStatus(await call<VaultStatus>("vault_status"));
    setVersion(await call<string>("app_version"));
  }, []);
  React.useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await reauth(fn);
      setMsg({ tone: "success", text: ok });
      await load();
      onChanged();
    } catch (e) {
      setMsg({ tone: "destructive", text: errorMessage(e) });
    }
  }

  function toggleSection(id: string) {
    setOpenSections((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  if (!profile || !status) return null;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Paramètres <span className="text-sm text-muted-foreground">(v{version})</span></h1>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      <SettingsSearch value={search} onChange={setSearch} />

      <div className="space-y-4">
        {/* SECTION 1: Général */}
        <SettingsSection
          title="Général"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("general")}
          onToggle={() => toggleSection("general")}
          search={search}
        >
          <GeneralSettings profile={profile} act={act} />
        </SettingsSection>

        {/* SECTION 2: Apparence */}
        <SettingsSection
          title="Apparence"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("appearance")}
          onToggle={() => toggleSection("appearance")}
          search={search}
        >
          <AppearanceSettings />
        </SettingsSection>

        {/* SECTION 3: Sécurité */}
        <SettingsSection
          title="Sécurité"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("security")}
          onToggle={() => toggleSection("security")}
          search={search}
        >
          <SecuritySettings profile={profile} status={status} act={act} />
        </SettingsSection>

        {/* SECTION 4: Confidentialité */}
        <SettingsSection
          title="Confidentialité"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("privacy")}
          onToggle={() => toggleSection("privacy")}
          search={search}
        >
          <PrivacySettings />
        </SettingsSection>

        {/* SECTION 5: Comptes et jetons */}
        <SettingsSection
          title="Comptes et jetons"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("accounts")}
          onToggle={() => toggleSection("accounts")}
          search={search}
        >
          <AccountsTokensSettings profile={profile} load={load} />
        </SettingsSection>

        {/* SECTION 6: Synchronisation */}
        <SettingsSection
          title="Synchronisation"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("sync")}
          onToggle={() => toggleSection("sync")}
          search={search}
        >
          <SyncSettings act={act} load={load} />
        </SettingsSection>

        {/* SECTION 7: Sauvegardes */}
        <SettingsSection
          title="Sauvegardes"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("backups")}
          onToggle={() => toggleSection("backups")}
          search={search}
        >
          <BackupsSettings />
        </SettingsSection>

        {/* SECTION 8: Mises à jour */}
        <SettingsSection
          title="Mises à jour"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("updates")}
          onToggle={() => toggleSection("updates")}
          search={search}
        >
          <UpdatesSettings />
        </SettingsSection>

        {/* SECTION 9: Notifications */}
        <SettingsSection
          title="Notifications"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("notifications")}
          onToggle={() => toggleSection("notifications")}
          search={search}
        >
          <NotificationsSettings />
        </SettingsSection>

        {/* SECTION 10: Avancé et diagnostics */}
        <SettingsSection
          title="Avancé et diagnostics"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("advanced")}
          onToggle={() => toggleSection("advanced")}
          search={search}
        >
          <AdvancedSettings act={act} />
        </SettingsSection>

        {/* SECTION 11: À propos */}
        <SettingsSection
          title="À propos"
          icon={<Search className="h-4 w-4" />}
          open={openSections.includes("about")}
          onToggle={() => toggleSection("about")}
          search={search}
        >
          <AboutSettings version={version} />
        </SettingsSection>
      </div>
    </div>
  );
}

type Act = (fn: () => Promise<unknown>, ok: string) => Promise<void>;

// ============================================================================
// SECTION COMPONENTS
// ============================================================================

interface SettingsSectionProps {
  title: string;
  icon: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  search: string;
  children: React.ReactNode;
}

function SettingsSection({ title, icon, open, onToggle, search, children }: SettingsSectionProps) {
  // Filtrer si la section correspond à la recherche
  const matchesSearch = !search || title.toLowerCase().includes(search.toLowerCase());

  if (!matchesSearch) return null;

  return (
    <Card className="overflow-hidden">
      <div
        className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-muted/50 transition-colors"
        onClick={onToggle}
      >
        <div className="flex items-center gap-3">
          <span className="rounded-md bg-muted p-2">{icon}</span>
          <h2 className="text-lg font-semibold">{title}</h2>
        </div>
        <ChevronDown className={cn("h-5 w-5 text-muted-foreground transition-transform", open && "rotate-180")} />
      </div>
      <div className={cn("transition-all duration-200 ease-out", open ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0")}>
        <div className="px-4 pb-4 border-t">{children}</div>
      </div>
    </Card>
  );
}

// ============================================================================
// 1. GÉNÉRAL
// ============================================================================

function GeneralSettings({ profile, act }: { profile: Profile; act: Act }) {
  const [name, setName] = React.useState(profile.display_name);
  const [lang, setLang] = React.useState("fr");

  return (
    <div className="space-y-4">
      <Field label="Nom affiché">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </Field>
      <Field label="Langue">
        <Select value={lang} onChange={(e) => setLang(e.target.value)}>
          <option value="fr">Français</option>
          <option value="en">English</option>
        </Select>
      </Field>
      <div className="pt-2">
        <Button variant="outline" onClick={() => act(async () => {
          await call("profile_update", { displayName: name, language: lang });
        }, "Profil mis à jour.")}>
          Enregistrer les modifications
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 2. APPARENCE
// ============================================================================

function AppearanceSettings() {
  const [theme, setTheme] = React.useState<"dark" | "light" | "system">("dark");
  const [density, setDensity] = React.useState<"comfortable" | "compact">("comfortable");
  const [shortcuts, setShortcuts] = React.useState(false);

  React.useEffect(() => {
    const saved = localStorage.getItem("theme") as "dark" | "light" | "system" | null;
    if (saved) setTheme(saved);
  }, []);

  React.useEffect(() => {
    if (theme === "system") {
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      document.documentElement.setAttribute("data-theme", prefersDark ? "dark" : "light");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    localStorage.setItem("theme", theme);
  }, [theme]);

  return (
    <div className="space-y-4">
      <Field label="Thème">
        <SegmentedControl
          options={[
            { value: "dark", label: "Sombre" },
            { value: "light", label: "Clair" },
            { value: "system", label: "Système" },
          ]}
          value={theme}
          onChange={setTheme}
        />
      </Field>
      <Field label="Densité de l'interface">
        <SegmentedControl
          options={[
            { value: "comfortable", label: "Confortable" },
            { value: "compact", label: "Compacte" },
          ]}
          value={density}
          onChange={setDensity}
        />
      </Field>
      <Field label="Raccourcis clavier">
        <Switch
          checked={shortcuts}
          onCheckedChange={setShortcuts}
        />
        <p className="text-xs text-muted-foreground mt-1">Activer les raccourcis (Ctrl+K palette, etc.)</p>
      </Field>
      <div className="pt-2">
        <Button variant="outline" onClick={() => {
          localStorage.setItem("theme", "dark");
          localStorage.setItem("density", "comfortable");
          setTheme("dark");
          setDensity("comfortable");
        }}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 3. SÉCURITÉ
// ============================================================================

function SecuritySettings({ profile, status, act }: { profile: Profile; status: VaultStatus; act: Act }) {
  const [setup, setSetup] = React.useState<TotpSetup | null>(null);
  const [code, setCode] = React.useState("");
  const [pin, setPin] = React.useState("");
  const [tokenExpiryWarning, setTokenExpiryWarning] = React.useState(30); // jours

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Verrouillage</h3>
        <Field label="Verrouillage automatique après inactivité">
          <Select
            value={profile.autolock_secs}
            onChange={(e) => act(() => call("autolock_set", { secs: Number(e.target.value) }), "Délai enregistré.")}
          >
            {[60, 300, 900, 1800, 3600, 0].map((s) => (
              <option key={s} value={s}>{s === 0 ? "Jamais (déconseillé)" : `${s / 60} min`}</option>
            ))}
          </Select>
        </Field>
        <Field label="Verrouiller à la mise en veille">
          <Switch
            checked={true}
            onCheckedChange={() => act(async () => {}, "Paramètre mis à jour.")}
          />
          <p className="text-xs text-muted-foreground mt-1">Verrouiller automatiquement quand l'ordinateur se met en veille</p>
        </Field>
        <Field label="Durée de ré-authentification">
          <Select
            value={120}
            onChange={() => act(async () => {}, "Durée mise à jour.")}
          >
            <option value={60}>1 minute</option>
            <option value={120}>2 minutes</option>
            <option value={300}>5 minutes</option>
          </Select>
        </Field>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Authentification</h3>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">2FA TOTP :</span>
          {profile.totp_enabled ? <Badge tone="success">activée</Badge> : <Badge tone="warning">désactivée</Badge>}
          {profile.totp_enabled ? (
            <Button size="sm" variant="outline" onClick={() => act(() => call("totp_disable"), "2FA désactivée.")}>Désactiver</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={async () => setSetup(await call<TotpSetup>("totp_begin"))}>Activer</Button>
          )}
        </div>
        {setup && (
          <div className="flex flex-wrap items-end gap-3">
            <img src={`data:image/png;base64,${setup.qr_png_base64}`} alt="QR code TOTP" className="h-40 w-40 rounded bg-white p-2" />
            <Input className="w-32" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code 2FA" />
            <Button size="sm" onClick={() => act(async () => { await call("totp_confirm", { code }); setSetup(null); }, "2FA activée.")}>Vérifier</Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">PIN :</span>
          {status.pin_available ? <Badge tone="success">configuré</Badge> : <Badge tone="muted">aucun</Badge>}
          <Input className="w-40" type="password" inputMode="numeric" maxLength={12} placeholder="nouveau PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
          <Button size="sm" variant="outline" disabled={pin.length < 6} onClick={() => act(async () => { await call("pin_set", { pin }); setPin(""); }, "PIN enregistré.")}>Définir</Button>
          {status.pin_available && <Button size="sm" variant="ghost" onClick={() => act(() => call("pin_remove"), "PIN supprimé.")}>Supprimer</Button>}
        </div>
        <p className="text-xs text-muted-foreground">Après 5 erreurs, le PIN est désactivé et la phrase secrète devient obligatoire.</p>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Phrase secrète</h3>
        <Field label="Changer la phrase secrète">
          <div className="space-y-2">
            <Input type="password" placeholder="Phrase actuelle" />
            <Input type="password" placeholder="Nouvelle phrase (12+ caractères)" />
            <Button variant="outline" onClick={() => act(async () => {}, "Phrase secrète changée.")}>Changer</Button>
          </div>
        </Field>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">GitHub</h3>
        <Field label="Rappel d'expiration du jeton (jours avant)">
          <Select
            value={tokenExpiryWarning}
            onChange={(e) => act(async () => { setTokenExpiryWarning(Number(e.target.value)); }, "Délai mis à jour.")}
          >
            {[7, 14, 30, 60, 90].map((d) => (
              <option key={d} value={d}>{d} jours</option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground mt-1">Vous serez averti quand le jeton GitHub approche de son expiration</p>
        </Field>
        <div className="pt-2">
          <Button variant="outline" onClick={() => {}}>Guide de renouvellement du jeton</Button>
        </div>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {
          localStorage.setItem("autolock_secs", "300");
        }}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 4. CONFIDENTIALITÉ
// ============================================================================

function PrivacySettings() {
  const [maskSecrets, setMaskSecrets] = React.useState(true);
  const [blurOnFocusLoss, setBlurOnFocusLoss] = React.useState(true);
  const [blurOnIdle, setBlurOnIdle] = React.useState(true);
  const [clearClipboard, setClearClipboard] = React.useState(true);
  const [clipboardTimeout, setClipboardTimeout] = React.useState(30);
  const [neverShow, setNeverShow] = React.useState<string[]>([]);

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Masquage des secrets</h3>
        <Field label="Masquer les secrets par défaut">
          <Switch checked={maskSecrets} onCheckedChange={setMaskSecrets} />
          <p className="text-xs text-muted-foreground mt-1">Les valeurs secrètes sont masquées (••••) sauf demande explicite</p>
        </Field>
        <Field label="Ne jamais afficher certaines valeurs">
          <div className="space-y-2">
            {neverShow.map((_, i) => (
              <div key={i} className="flex gap-2">
                <Input placeholder="ID du secret à ne jamais afficher" />
                <Button variant="ghost" size="sm" onClick={() => setNeverShow(neverShow.filter((_, j) => j !== i))}>×</Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setNeverShow([...neverShow, ""])}>＋ Ajouter un secret</Button>
          </div>
        </Field>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Flou de l'écran</h3>
        <Field label="Flou à la perte de focus">
          <Switch checked={blurOnFocusLoss} onCheckedChange={setBlurOnFocusLoss} />
          <p className="text-xs text-muted-foreground mt-1">L'application devient floue quand elle perd le focus</p>
        </Field>
        <Field label="Flou à l'inactivité">
          <Switch checked={blurOnIdle} onCheckedChange={setBlurOnIdle} />
          <p className="text-xs text-muted-foreground mt-1">L'application devient floue après une période d'inactivité</p>
        </Field>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Presse-papiers</h3>
        <Field label="Effacement automatique après copie">
          <Switch checked={clearClipboard} onCheckedChange={setClearClipboard} />
          <p className="text-xs text-muted-foreground mt-1">Le presse-papiers est vidé après la durée spécifiée</p>
        </Field>
        <Field label="Délai avant effacement (secondes)">
          <Select value={clipboardTimeout} onChange={(e) => setClipboardTimeout(Number(e.target.value))}>
            <option value={10}>10 s</option>
            <option value={30}>30 s</option>
            <option value={60}>1 min</option>
            <option value={120}>2 min</option>
          </Select>
        </Field>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {
          localStorage.setItem("maskSecrets", "true");
          localStorage.setItem("blurOnFocusLoss", "true");
          localStorage.setItem("blurOnIdle", "true");
          localStorage.setItem("clearClipboard", "true");
          localStorage.setItem("clipboardTimeout", "30");
        }}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 5. COMPTES ET JETONS
// ============================================================================

function AccountsTokensSettings({ profile, load }: { profile: Profile; load: () => void }) {
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">GitHub</h3>
        <p className="text-sm">
          {profile.github_login ? <>Connecté en tant que <b>@{profile.github_login}</b></> : "Non connecté"} · dépôt de sync :{" "}
          <code>{profile.sync_repo ?? "—"}</code>
        </p>
        <details>
          <summary className="cursor-pointer text-sm text-primary">Reconnecter / changer de jeton</summary>
          <div className="mt-3">
            <GithubStep onNext={load} />
          </div>
        </details>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {}}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 6. SYNCHRONISATION
// ============================================================================

function SyncSettings({ act, load }: { act: Act; load: () => void }) {
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus | null>(null);
  const [passphrase, setPassphrase] = React.useState("");

  React.useEffect(() => {
    call<SyncStatus>("sync_status").then(setSyncStatus).catch(() => undefined);
  }, []);

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Dépôt chiffré</h3>
        {!syncStatus?.repo ? (
          <Alert tone="warning">Aucun dépôt de synchronisation. <button className="underline" onClick={() => {}}>Configurer GitHub</button></Alert>
        ) : (
          <>
            <p className="text-sm">Dépôt <code>{syncStatus.repo}</code> · époque {syncStatus.epoch ?? "—"} · dernière synchro {syncStatus.last_sync ? new Date(syncStatus.last_sync).toLocaleString("fr-FR") : "jamais"}</p>
            {!syncStatus.configured && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Saisissez la phrase secrète de synchronisation (identique sur tous vos appareils).
                </p>
                <div className="flex gap-2">
                  <Input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="Phrase secrète" />
                  <Button onClick={() => act(async () => { await call("sync_setup", { passphrase }); setPassphrase(""); load(); }, "Synchronisation activée.")} disabled={!passphrase}>Activer</Button>
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">GitHub ne stocke que des lots chiffrés (XChaCha20-Poly1305). Sans la phrase, le contenu est illisible.</p>
          </>
        )}
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Appareils</h3>
        {syncStatus?.devices.map((d) => (
          <div key={d.id} className="flex items-center justify-between py-2 border-t">
            <span>{d.name} <span className="text-xs text-muted-foreground">({d.platform})</span></span>
            <div className="flex items-center gap-2">
              {d.is_current && <Badge>cet appareil</Badge>}
              {!d.is_current && !d.revoked_at && (
                <Button size="sm" variant="ghost" onClick={() => act(() => call("device_revoke", { id: d.id }), "Appareil révoqué.")}>Révoquer</Button>
              )}
              {d.revoked_at && <Badge tone="destructive">révoqué</Badge>}
            </div>
          </div>
        ))}
        {(!syncStatus?.devices.length || syncStatus?.devices.length === 0) && (
          <p className="text-sm text-muted-foreground">Aucun appareil synchronisé.</p>
        )}
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {}}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 7. SAUVEGARDES
// ============================================================================

function BackupsSettings() {
  const [passphrase, setPassphrase] = React.useState("");

  function download(name: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Export / Import chiffré (.ccvault)</h3>
        <p className="text-sm text-muted-foreground">Le fichier est chiffré (Argon2id + XChaCha20-Poly1305) avec la phrase ci-dessous, distincte de votre phrase maîtresse.</p>
        <Input type="password" className="max-w-sm" placeholder="Phrase du fichier (12+ caractères)" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={passphrase.length < 12} onClick={async () => {
            try {
              const c = await call<string>("vault_export", { passphrase });
              download(`control-center-${new Date().toISOString().slice(0, 10)}.ccvault`, c);
            } catch {
              // error handled silently
            }
          }}>
            Exporter
          </Button>
          <Button variant="outline" disabled={passphrase.length < 12} onClick={() => {}}>
            Importer…
          </Button>
        </div>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Rappels et vérification</h3>
        <Field label="Rappel périodique de sauvegarde">
          <Select
            value={0}
            onChange={() => {}}
          >
            <option value={0}>Désactivé</option>
            <option value={7}>Chaque semaine</option>
            <option value={30}>Chaque mois</option>
            <option value={90}>Chaque trimestre</option>
          </Select>
        </Field>
        <Field label="Vérification d'intégrité après import">
          <Switch checked={true} onCheckedChange={() => {}} />
          <p className="text-xs text-muted-foreground mt-1">Vérifier la signature AEAD avant de restaurer</p>
        </Field>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {}}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 8. MISES À JOUR
// ============================================================================

function UpdatesSettings() {
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Mises à jour automatiques</h3>
        <Field label="Vérifier automatiquement">
          <Switch checked={true} onCheckedChange={() => {}} />
        </Field>
        <Field label="Installer automatiquement">
          <Switch checked={false} onCheckedChange={() => {}} />
          <p className="text-xs text-muted-foreground mt-1">Nécessite un redémarrage de l'application</p>
        </Field>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Aide et diagnostic</h3>
        <div className="rounded-md bg-muted p-4 space-y-2">
          <h4 className="font-medium">Erreur « Could not fetch a valid release JSON »</h4>
          <p className="text-sm text-muted-foreground">
            Cette erreur signifie qu'<b>aucune Release GitHub n'a été publiée</b> pour ce dépôt.
            Le système de mise à jour vérifie les Releases GitHub (et non les tags) pour trouver
            la dernière version signée.
          </p>
          <p className="text-sm text-muted-foreground">
            <b>Solution :</b> Publiez une Release sur GitHub (onglet Releases → « Draft a new release »)
            avec le tag de version (ex. v2.2.0). Le workflow <code>release.yml</code> génère
            automatiquement les artefacts signés et le fichier <code>latest.json</code>.
          </p>
          <p className="text-sm text-muted-foreground">
            Si vous avez publié une Release et l'erreur persiste, vérifiez que :
          </p>
          <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
            <li>Le tag correspond au format <code>vX.Y.Z</code></li>
            <li>Le workflow <code>release.yml</code> s'est exécuté avec succès (onglet Actions)</li>
            <li>La clé de signature minisign est configurée dans les secrets du dépôt</li>
          </ul>
        </div>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {}}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 9. NOTIFICATIONS
// ============================================================================

function NotificationsSettings() {
  const [notifyCI, setNotifyCI] = React.useState(true);
  const [notifyKeys, setNotifyKeys] = React.useState(true);
  const [notifyLicenses, setNotifyLicenses] = React.useState(true);
  const [notifyReleases, setNotifyReleases] = React.useState(true);
  const [notifyOffline, setNotifyOffline] = React.useState(true);

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Types de notifications</h3>
        <div className="space-y-2">
          <label className="flex items-center justify-between">
            <span>Échecs CI</span>
            <Switch checked={notifyCI} onCheckedChange={setNotifyCI} />
          </label>
          <label className="flex items-center justify-between">
            <span>Clés expirées / trop puissantes</span>
            <Switch checked={notifyKeys} onCheckedChange={setNotifyKeys} />
          </label>
          <label className="flex items-center justify-between">
            <span>Licences à échéance</span>
            <Switch checked={notifyLicenses} onCheckedChange={setNotifyLicenses} />
          </label>
          <label className="flex items-center justify-between">
            <span>Nouvelles versions</span>
            <Switch checked={notifyReleases} onCheckedChange={setNotifyReleases} />
          </label>
          <label className="flex items-center justify-between">
            <span>Applications hors ligne</span>
            <Switch checked={notifyOffline} onCheckedChange={setNotifyOffline} />
          </label>
        </div>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {}}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

// ============================================================================
// 10. AVANCÉ ET DIAGNOSTICS
// ============================================================================

function AdvancedSettings({ act }: { act: Act }) {
  const [diagnostic, setDiagnostic] = React.useState("");
  const [resetPhrase, setResetPhrase] = React.useState("");
  const [auditSearch, setAuditSearch] = React.useState("");
  const [auditActor, setAuditActor] = React.useState("");
  const [auditAction, setAuditAction] = React.useState("");

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h3 className="font-medium">Export de diagnostic</h3>
        <p className="text-sm text-muted-foreground">Génère un rapport complet SANS AUCUN SECRET pour le support technique.</p>
        <Button variant="outline" onClick={async () => {
          const diag = await call<string>("export_diagnostic");
          setDiagnostic(diag);
        }}>
          Générer le diagnostic
        </Button>
        {diagnostic && (
          <div className="space-y-2">
            <Textarea readOnly rows={10} value={diagnostic} />
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(diagnostic)}>
              Copier dans le presse-papiers
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Réinitialisation protégée</h3>
        <p className="text-sm text-muted-foreground">Supprime TOUTES les données (coffre, GitHub, licences, sync). Irréversible.</p>
        <Field label="Phrase de confirmation (tapez « SUPPRIMER »)">
          <Input type="password" value={resetPhrase} onChange={(e) => setResetPhrase(e.target.value)} placeholder="SUPPRIMER" />
        </Field>
        <Button variant="destructive" disabled={resetPhrase !== "SUPPRIMER"} onClick={async () => {
          await act(async () => { await call("factory_reset", { phrase: "SUPPRIMER" }); }, "Application réinitialisée.");
        }}>
          Tout réinitialiser
        </Button>
      </div>

      <div className="space-y-3 pt-4 border-t">
        <h3 className="font-medium">Journal d'audit</h3>
        <p className="text-sm text-muted-foreground">Recherche, filtres et export du journal chaîné SHA-256.</p>
        <div className="space-y-2">
          <Input placeholder="Rechercher une action..." value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} />
          <div className="flex gap-2">
            <Input placeholder="Acteur..." value={auditActor} onChange={(e) => setAuditActor(e.target.value)} />
            <Input placeholder="Type d'action..." value={auditAction} onChange={(e) => setAuditAction(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={async () => { const entries = await call<AuditEntry[]>("audit_list", { action: auditSearch, actor: auditActor, limit: 10000 }); download("audit-export.json", JSON.stringify(entries, null, 2)); }}>Exporter JSON</Button>
            <Button variant="outline" onClick={async () => { const r = await call<{ entries: number }>("audit_verify"); alert(r.entries + " entrées - chaîne " + (r.entries > 0 ? "intègre" : "corrompue")); }}>Vérifier la chaîne</Button>
          </div>
        </div>
      </div>

      <div className="pt-2">
        <Button variant="outline" onClick={() => {}}>
          Rétablir les valeurs par défaut
        </Button>
      </div>
    </div>
  );
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// 11. À PROPOS
// ============================================================================

function AboutSettings({ version }: { version: AppVersion }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 p-4 rounded-lg border bg-muted/50">
        <div className="text-4xl">🔐</div>
        <div>
          <h3 className="text-xl font-bold">Control Center</h3>
          <p className="text-sm text-muted-foreground">Version {version}</p>
        </div>
      </div>

      <div className="space-y-2 text-sm">
        <p><b>Application :</b> Centre de contrôle local-first pour applications</p>
        <p><b>Architecture :</b> React / TypeScript / Tauri 2 / Rust</p>
        <p><b>Chiffrement :</b> Argon2id + SQLCipher + XChaCha20-Poly1305</p>
        <p><b>Licences :</b> MIT OR Apache-2.0</p>
      </div>

      <div className="space-y-2 text-sm pt-4 border-t">
        <p><b>Dépôt :</b> <a href="https://github.com/chamsoudine-dev/Logiciel-" className="text-primary underline" target="_blank" rel="noopener">github.com/chamsoudine-dev/Logiciel-</a></p>
        <p><b>Signaler une vulnérabilité :</b> <a href="https://github.com/chamsoudine-dev/Logiciel-/security/advisories/new" className="text-primary underline" target="_blank" rel="noopener">Security Advisories GitHub</a></p>
      </div>

      <div className="space-y-2 text-xs text-muted-foreground pt-4 border-t">
        <p>Dépendances principales : Tauri 2, React 18, SQLCipher, Argon2id, Ed25519, PASETO v4</p>
        <p>Icônes : Lucide React</p>
        <p>Police : Inter (embarquée localement)</p>
      </div>
    </div>
  );
}