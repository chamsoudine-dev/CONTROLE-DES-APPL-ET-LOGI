// Licences : vue d'ensemble (revenus, applis vendues, applis protégées), licences signées, produits,
// clients, ventes et liste de révocation publiée.
import * as React from "react";
import { Copy, Download, KeyRound, Package, Plus, ShieldCheck, Store, Users } from "lucide-react";
import {
  call,
  errorMessage,
  type App,
  type Customer,
  type License,
  type LicenseKind,
  type Product,
  type RevocationInfo,
  type Sale,
} from "@/lib/api";
import { cn, formatDate } from "@/lib/utils";
import { dailySeries } from "@/lib/stats";
import { Alert, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Textarea, type Tone } from "@/components/ui";
import { Sparkline, TimeBars } from "@/components/charts";
import { useReauth } from "@/components/Reauth";
import type { PageProps } from "./registry";

type Tab = "overview" | "licenses" | "products" | "customers" | "sales" | "revocations";
const TABS: [Tab, string][] = [
  ["overview", "Vue d'ensemble"],
  ["licenses", "Licences"],
  ["products", "Produits"],
  ["customers", "Clients"],
  ["sales", "Ventes"],
  ["revocations", "Révocations"],
];
const KIND: Record<LicenseKind, string> = { perpetual: "Perpétuelle", subscription: "Abonnement", trial: "Essai" };
const DAY = 86_400_000;

function money(cents: number, cur: string) {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(cents / 100);
  } catch {
    return `${Math.round(cents / 100)} ${cur}`;
  }
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Statut affiché : « expire bientôt » est déduit de la date d'expiration (≤ 30 jours). */
function licenseState(l: License, now = Date.now()): { label: string; tone: Tone } {
  if (l.status === "revoked") return { label: "révoquée", tone: "destructive" };
  if (l.status === "expired" || (l.expires_at && new Date(l.expires_at).getTime() < now)) return { label: "expirée", tone: "muted" };
  if (l.expires_at && new Date(l.expires_at).getTime() - now <= 30 * DAY) return { label: "expire bientôt", tone: "warning" };
  return { label: "active", tone: "success" };
}

export function LicensesPage(props: PageProps) {
  const [tab, setTab] = React.useState<Tab>("overview");
  const [products, setProducts] = React.useState<Product[]>([]);
  const [customers, setCustomers] = React.useState<Customer[]>([]);
  const [sales, setSales] = React.useState<Sale[]>([]);
  const [licenses, setLicenses] = React.useState<License[]>([]);
  const [apps, setApps] = React.useState<App[]>([]);
  const [rev, setRev] = React.useState<RevocationInfo | null>(null);
  const [msg, setMsg] = React.useState<{ tone: "success" | "destructive"; text: string } | null>(null);
  const reauth = useReauth();

  const load = React.useCallback(async () => {
    const [p, c, s, l, a, r] = await Promise.all([
      call<Product[]>("products_list"),
      call<Customer[]>("customers_list"),
      call<Sale[]>("sales_list"),
      call<License[]>("licenses_list"),
      call<App[]>("apps_list"),
      call<RevocationInfo>("revocations_info"),
    ]);
    setProducts(p);
    setCustomers(c);
    setSales(s);
    setLicenses(l);
    setApps(a);
    setRev(r);
  }, []);
  React.useEffect(() => {
    load().catch((e) => setMsg({ tone: "destructive", text: errorMessage(e) }));
  }, [load]);

  const act: Act = React.useCallback(
    async (fn, ok) => {
      setMsg(null);
      try {
        const r = await reauth(fn);
        setMsg({ tone: "success", text: ok(r) });
        await load();
        return r;
      } catch (e) {
        setMsg({ tone: "destructive", text: errorMessage(e) });
        return undefined;
      }
    },
    [reauth, load],
  );

  const unpublished = rev?.status.unpublished ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Licences"
        description="Vendez vos applications, émettez des licences signées et suivez leur cycle de vie."
        actions={
          <>
            {unpublished > 0 && (
              <Badge tone="warning" dot>
                {unpublished} révocation(s) à publier
              </Badge>
            )}
            <Button size="sm" variant="outline" onClick={async () => download("licences.csv", await call<string>("licenses_export_csv"), "text/csv")}>
              <Download className="h-3.5 w-3.5" /> Exporter CSV
            </Button>
            <Button size="sm" onClick={() => setTab("licenses")}>
              <Plus className="h-4 w-4" /> Nouvelle licence
            </Button>
          </>
        }
      />

      <div role="tablist" className="flex gap-5 overflow-x-auto border-b">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-0.5 pb-2.5 text-sm font-medium transition-colors",
              tab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            {id === "revocations" && unpublished > 0 && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-warning align-middle" />}
          </button>
        ))}
      </div>

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {tab === "overview" && <Overview apps={apps} products={products} sales={sales} licenses={licenses} customers={customers} go={setTab} openApp={(id) => props.nav.go("app", id)} />}
      {tab === "licenses" && <LicensesTab products={products} customers={customers} sales={sales} licenses={licenses} act={act} />}
      {tab === "products" && <ProductsTab apps={apps} products={products} licenses={licenses} act={act} />}
      {tab === "customers" && <CustomersTab customers={customers} licenses={licenses} sales={sales} act={act} />}
      {tab === "sales" && <SalesTab products={products} customers={customers} sales={sales} act={act} />}
      {tab === "revocations" && rev && <RevocationsTab rev={rev} act={act} />}
    </div>
  );
}

type Act = <T>(fn: () => Promise<T>, ok: (r: T) => string) => Promise<T | undefined>;

// ---------------------------------------------------------------------------- vue d'ensemble

function Overview({
  apps,
  products,
  sales,
  licenses,
  customers,
  go,
  openApp,
}: {
  apps: App[];
  products: Product[];
  sales: Sale[];
  licenses: License[];
  customers: Customer[];
  go: (t: Tab) => void;
  openApp: (id: string) => void;
}) {
  const now = Date.now();
  // Devise principale = la plus utilisée dans les ventes (les montants ne sont jamais additionnés entre devises).
  const currencies = [...new Set(sales.map((s) => s.currency))];
  const cur = currencies.sort((a, b) => sales.filter((s) => s.currency === b).length - sales.filter((s) => s.currency === a).length)[0] ?? products[0]?.currency ?? "XOF";
  const curSales = sales.filter((s) => s.currency === cur);
  const in30 = curSales.filter((s) => new Date(s.created_at).getTime() >= now - 30 * DAY);
  const prev30 = curSales.filter((s) => {
    const t = new Date(s.created_at).getTime();
    return t >= now - 60 * DAY && t < now - 30 * DAY;
  });
  const rev30 = in30.reduce((a, s) => a + s.amount_cents, 0);
  const revPrev = prev30.reduce((a, s) => a + s.amount_cents, 0);
  const revAll = curSales.reduce((a, s) => a + s.amount_cents, 0);
  const daily = dailySeries([], 30, now).map((d) => ({
    key: d.day,
    label: new Date(d.day).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }),
    value: in30.filter((s) => {
      const t = new Date(s.created_at).getTime();
      return t >= d.day && t < d.day + DAY;
    }).reduce((a, s) => a + s.amount_cents, 0) / 100,
  }));

  const states = licenses.map((l) => licenseState(l, now).label);
  const active = states.filter((s) => s === "active" || s === "expire bientôt").length;
  const soon = licenses.filter((l) => licenseState(l, now).label === "expire bientôt").sort((a, b) => (a.expires_at ?? "").localeCompare(b.expires_at ?? ""));
  const revoked = states.filter((s) => s === "révoquée").length;

  const productApp = new Map(products.map((p) => [p.id, p.app_id]));
  const sold = apps
    .map((a) => {
      const prods = products.filter((p) => p.app_id === a.id);
      const ids = new Set(prods.map((p) => p.id));
      const lic = licenses.filter((l) => ids.has(l.product_id));
      const revenue = curSales.filter((s) => ids.has(s.product_id)).reduce((x, s) => x + s.amount_cents, 0);
      return { app: a, prods, active: lic.filter((l) => ["active", "expire bientôt"].includes(licenseState(l, now).label)).length, total: lic.length, revenue };
    })
    .filter((x) => x.prods.length > 0)
    .sort((a, b) => b.revenue - a.revenue);
  const unlinked = products.filter((p) => !p.app_id);
  const protectedApps = apps.filter((a) => a.licensing_enabled);

  const delta = revPrev ? Math.round(((rev30 - revPrev) / revPrev) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={<Store className="h-4 w-4" />} label="Revenus sur 30 jours" value={money(rev30, cur)} sub={delta === null ? `${money(revAll, cur)} au total` : `${delta >= 0 ? "+" : ""}${delta} % vs 30 jours précédents`}>
          <Sparkline values={daily.map((d) => d.value)} label="Revenus quotidiens" className="h-7" />
        </Tile>
        <Tile icon={<KeyRound className="h-4 w-4" />} label="Licences actives" value={String(active)} sub={`${licenses.length} émise(s) au total`} />
        <Tile icon={<ShieldCheck className="h-4 w-4" />} label="Expirent sous 30 jours" value={String(soon.length)} sub={revoked ? `${revoked} révoquée(s)` : "aucune révoquée"} warn={soon.length > 0} />
        <Tile icon={<Users className="h-4 w-4" />} label="Clients" value={String(customers.length)} sub={`${sales.length} vente(s) enregistrée(s)`} />
      </div>

      <section className="rounded-lg border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Revenus quotidiens · {cur}</h2>
          {currencies.length > 1 && <span className="text-xs text-muted-foreground">Autres devises non additionnées : {currencies.filter((c) => c !== cur).join(", ")}</span>}
        </div>
        {in30.length === 0 ? <Empty>Aucune vente sur les 30 derniers jours.</Empty> : <TimeBars points={daily} unit={cur} height={150} />}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-lg border bg-card">
          <div className="border-b px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">Applications que vous vendez</h2>
            <p className="text-xs text-muted-foreground">Produits rattachés à une application, licences émises et revenus.</p>
          </div>
          {sold.length === 0 && unlinked.length === 0 ? (
            <div className="p-5 text-center">
              <Empty>Aucun produit en vente.</Empty>
              <Button size="sm" variant="outline" onClick={() => go("products")}>
                <Package className="h-3.5 w-3.5" /> Créer un produit
              </Button>
            </div>
          ) : (
            <ul className="divide-y">
              {sold.map((x) => (
                <li key={x.app.id} className="flex items-center gap-3 px-5 py-3">
                  <AppIcon app={x.app} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => openApp(x.app.id)}>
                    <div className="truncate font-medium hover:underline">{x.app.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{x.prods.map((p) => `${p.name} · ${KIND[p.kind]}`).join(" — ")}</div>
                  </button>
                  <div className="text-right text-sm">
                    <div className="tabular font-medium">{money(x.revenue, cur)}</div>
                    <div className="text-xs text-muted-foreground">
                      {x.active} active(s) / {x.total}
                    </div>
                  </div>
                </li>
              ))}
              {unlinked.length > 0 && (
                <li className="flex items-center gap-3 px-5 py-3">
                  <div className="grid h-8 w-8 place-items-center rounded-md border bg-muted text-muted-foreground">
                    <Package className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Produits sans application liée</div>
                    <div className="truncate text-xs text-muted-foreground">{unlinked.map((p) => p.name).join(", ")}</div>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {licenses.filter((l) => !productApp.get(l.product_id)).length} licence(s)
                  </span>
                </li>
              )}
            </ul>
          )}
        </section>

        <section className="rounded-lg border bg-card">
          <div className="border-b px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">Applications protégées par licence</h2>
            <p className="text-xs text-muted-foreground">Applications qui vérifient les licences au démarrage (SDK Control Center).</p>
          </div>
          {protectedApps.length === 0 ? (
            <p className="px-5 py-6 text-center text-sm text-muted-foreground">
              Aucune application n'a la vérification de licence activée. Activez-la dans la fiche d'une application.
            </p>
          ) : (
            <ul className="divide-y">
              {protectedApps.map((a) => {
                const sells = products.some((p) => p.app_id === a.id);
                return (
                  <li key={a.id} className="flex items-center gap-3 px-5 py-3">
                    <AppIcon app={a} />
                    <button className="min-w-0 flex-1 text-left" onClick={() => openApp(a.id)}>
                      <div className="truncate font-medium hover:underline">{a.name}</div>
                      <div className="truncate font-mono text-xs text-muted-foreground">{a.repo ?? "pas de dépôt"}</div>
                    </button>
                    {sells ? <Badge tone="success" dot>en vente</Badge> : <Badge tone="warning" dot>aucun produit</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">À renouveler bientôt</h2>
          <button className="text-sm text-primary hover:underline" onClick={() => go("licenses")}>
            Toutes les licences
          </button>
        </div>
        {soon.length === 0 ? (
          <Empty>Aucune licence n'expire dans les 30 prochains jours.</Empty>
        ) : (
          <ul className="divide-y">
            {soon.slice(0, 8).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="font-mono text-xs">{l.readable_key}</span>
                <span className="min-w-0 flex-1 truncate">
                  {l.customer_name} · <span className="text-muted-foreground">{l.product_name}</span>
                </span>
                <Badge tone="warning">{formatDate(l.expires_at)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Tile({ icon, label, value, sub, warn, children }: { icon: React.ReactNode; label: string; value: string; sub: string; warn?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between text-[13px] text-muted-foreground">
        {label}
        <span className="grid h-7 w-7 place-items-center rounded-md bg-muted text-primary">{icon}</span>
      </div>
      <span className={cn("tabular text-[26px] font-semibold leading-none tracking-tightish", warn && "text-warning")}>{value}</span>
      {children}
      <span className="text-xs text-muted-foreground">{sub}</span>
    </div>
  );
}

function AppIcon({ app }: { app: App }) {
  return (
    <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-xs font-semibold text-primary">
      {app.icon?.startsWith("data:") ? <img src={app.icon} alt="" className="h-full w-full object-cover" /> : app.icon || app.name.charAt(0).toUpperCase()}
    </div>
  );
}

function Section({ title, hint, actions, children, className }: { title: string; hint?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border bg-card", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------- licences

function LicensesTab({ products, customers, sales, licenses, act }: { products: Product[]; customers: Customer[]; sales: Sale[]; licenses: License[]; act: Act }) {
  const [p, setP] = React.useState("");
  const [c, setC] = React.useState("");
  const [sale, setSale] = React.useState("");
  const [shown, setShown] = React.useState<License | null>(null);
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState("");
  const [extend, setExtend] = React.useState<License | null>(null);
  const [revoke, setRevoke] = React.useState<License | null>(null);
  const [copied, setCopied] = React.useState("");
  const s = search.trim().toLowerCase();
  const filtered = licenses.filter(
    (l) =>
      (!s || l.readable_key.toLowerCase().includes(s) || l.customer_name.toLowerCase().includes(s) || l.product_name.toLowerCase().includes(s)) &&
      (!filter || licenseState(l).label === filter),
  );
  const copy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(""), 1500);
  };

  return (
    <div className="space-y-6">
      <Section title="Émettre une licence" hint="La licence est signée (PASETO v4.public) avec votre clé privée : elle ne peut pas être falsifiée.">
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Produit">
              <Select value={p} onChange={(e) => setP(e.target.value)}>
                <option value="">Choisir…</option>
                {products.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} ({KIND[x.kind]})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Client">
              <Select value={c} onChange={(e) => setC(e.target.value)}>
                <option value="">Choisir…</option>
                {customers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Vente liée (facultatif)">
              <Select value={sale} onChange={(e) => setSale(e.target.value)}>
                <option value="">Aucune</option>
                {sales
                  .filter((x) => (!p || x.product_id === p) && (!c || x.customer_id === c))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {formatDate(x.created_at)} · {money(x.amount_cents, x.currency)}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
          <Button
            disabled={!p || !c}
            onClick={async () => {
              const l = await act(() => call<License>("license_create", { productId: p, customerId: c, saleId: sale || null, options: null }), (x) => `Licence ${x.readable_key} émise.`);
              if (l) setShown(l);
            }}
          >
            <KeyRound className="h-4 w-4" /> Émettre et signer
          </Button>
          {shown && (
            <div className="space-y-3 rounded-lg border border-success/25 bg-success/5 p-4">
              <div className="text-sm">
                Clé lisible : <b className="font-mono text-lg">{shown.readable_key}</b>
              </div>
              <Field label="Jeton à remettre au client">
                <Textarea readOnly rows={3} value={shown.token} />
              </Field>
              <Button size="sm" variant="outline" onClick={() => copy("new", shown.token)}>
                <Copy className="h-3.5 w-3.5" /> {copied === "new" ? "Copié" : "Copier le jeton"}
              </Button>
            </div>
          )}
        </div>
      </Section>

      <Section
        title={`Licences (${filtered.length})`}
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-9 w-auto">
              <option value="">Tous les statuts</option>
              <option value="active">Actives</option>
              <option value="expire bientôt">Expirent bientôt</option>
              <option value="expirée">Expirées</option>
              <option value="révoquée">Révoquées</option>
            </Select>
            <Input className="h-9 sm:w-64" placeholder="Clé, client ou produit" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        }
      >
        {filtered.length === 0 ? (
          <Empty>Aucune licence.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] whitespace-nowrap text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="border-b px-5 py-2.5 font-medium">Clé</th>
                  <th className="border-b px-3 py-2.5 font-medium">Client</th>
                  <th className="border-b px-3 py-2.5 font-medium">Produit</th>
                  <th className="border-b px-3 py-2.5 font-medium">Émise</th>
                  <th className="border-b px-3 py-2.5 font-medium">Expire</th>
                  <th className="border-b px-3 py-2.5 font-medium">Statut</th>
                  <th className="border-b px-5 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => {
                  const st = licenseState(l);
                  return (
                    <tr key={l.id} className="border-b last:border-b-0 hover:bg-muted/30">
                      <td className="px-5 py-2.5 font-mono text-xs">{l.readable_key}</td>
                      <td className="px-3 py-2.5">{l.customer_name}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{l.product_name}</td>
                      <td className="px-3 py-2.5 tabular text-muted-foreground">{formatDate(l.issued_at)}</td>
                      <td className="px-3 py-2.5 tabular text-muted-foreground">{l.expires_at ? formatDate(l.expires_at) : "jamais"}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone={st.tone} dot>
                          {st.label}
                        </Badge>
                      </td>
                      <td className="space-x-1 px-5 py-2 text-right">
                        <Button size="sm" variant="ghost" onClick={() => copy(l.id, l.token)}>
                          <Copy className="h-3.5 w-3.5" /> {copied === l.id ? "Copié" : "Jeton"}
                        </Button>
                        {l.status === "active" && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => setExtend(l)}>
                              Prolonger
                            </Button>
                            <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setRevoke(l)}>
                              Révoquer
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <ExtendModal l={extend} onClose={() => setExtend(null)} act={act} />
      <RevokeModal l={revoke} onClose={() => setRevoke(null)} act={act} />
    </div>
  );
}

function ExtendModal({ l, onClose, act }: { l: License | null; onClose: () => void; act: Act }) {
  const [days, setDays] = React.useState("30");
  return (
    <Modal open={!!l} title="Prolonger la licence" onClose={onClose}>
      {l && (
        <div className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            <span className="font-mono text-foreground">{l.readable_key}</span> · {l.customer_name} · expire {l.expires_at ? formatDate(l.expires_at) : "jamais"}
          </p>
          <div className="flex flex-wrap gap-2">
            {["30", "90", "180", "365"].map((d) => (
              <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>
                {d} jours
              </Button>
            ))}
          </div>
          <Field label="Nombre de jours">
            <Input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
          <p className="text-xs text-muted-foreground">Un nouveau jeton signé est créé : remettez-le au client.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button
              disabled={!(Number(days) > 0)}
              onClick={async () => {
                onClose();
                await act(() => call<License>("license_extend", { id: l.id, days: Number(days) }), (x) => `Prolongée jusqu'au ${formatDate(x.expires_at)} : remettez le nouveau jeton au client.`);
              }}
            >
              Prolonger
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function RevokeModal({ l, onClose, act }: { l: License | null; onClose: () => void; act: Act }) {
  const [reason, setReason] = React.useState("");
  return (
    <Modal open={!!l} title="Révoquer la licence ?" onClose={onClose}>
      {l && (
        <div className="space-y-4 text-sm">
          <p>
            La licence <span className="font-mono">{l.readable_key}</span> de <b>{l.customer_name}</b> sera refusée par l'application dès que la liste de révocation sera
            publiée. Cette action est définitive.
          </p>
          <Field label="Motif (conservé dans le journal)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. remboursement, fraude, fin de contrat" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                onClose();
                await act(() => call("license_revoke", { id: l.id, reason }), () => "Licence révoquée. Publiez la liste dans l'onglet Révocations.");
                setReason("");
              }}
            >
              Révoquer
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------- produits

function ProductsTab({ apps, products, licenses, act }: { apps: App[]; products: Product[]; licenses: License[]; act: Act }) {
  const empty = { name: "", kind: "perpetual" as LicenseKind, duration: "30", price: "0", currency: "XOF", features: "", app: "" };
  const [f, setF] = React.useState(empty);
  const appName = (id: string | null) => apps.find((a) => a.id === id)?.name;
  return (
    <div className="space-y-6">
      <Section title="Nouveau produit" hint="Un produit = ce que vous vendez : une application, un type de licence et un prix.">
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nom">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex. Boutique Pro" />
            </Field>
            <Field label="Application liée">
              <Select value={f.app} onChange={(e) => setF({ ...f, app: e.target.value })}>
                <option value="">Aucune</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Type de licence">
              <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as LicenseKind })}>
                <option value="perpetual">Perpétuelle</option>
                <option value="subscription">Abonnement</option>
                <option value="trial">Essai</option>
              </Select>
            </Field>
            {f.kind !== "perpetual" && (
              <Field label="Durée (jours)">
                <Input type="number" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} />
              </Field>
            )}
            <Field label="Prix">
              <Input type="number" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
            </Field>
            <Field label="Devise">
              <Input value={f.currency} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} />
            </Field>
          </div>
          <Field label="Options incluses" hint="Séparées par des virgules (ex. export, multi-postes) : lues par l'application dans le jeton.">
            <Input value={f.features} onChange={(e) => setF({ ...f, features: e.target.value })} />
          </Field>
          <Button
            disabled={!f.name}
            onClick={async () => {
              const r = await act(
                () =>
                  call<Product>("product_create", {
                    product: {
                      app_id: f.app || null,
                      name: f.name,
                      kind: f.kind,
                      duration_days: f.kind === "perpetual" ? null : Number(f.duration),
                      price_cents: Math.round(Number(f.price) * 100),
                      currency: f.currency,
                      features: f.features.split(",").map((x) => x.trim()).filter(Boolean),
                    },
                  }),
                (x) => `Produit ${x.name} créé.`,
              );
              if (r) setF(empty);
            }}
          >
            <Package className="h-4 w-4" /> Créer le produit
          </Button>
        </div>
      </Section>

      {products.length === 0 ? (
        <div className="rounded-lg border bg-card">
          <Empty>Aucun produit.</Empty>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((p) => {
            const n = licenses.filter((l) => l.product_id === p.id).length;
            return (
              <div key={p.id} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{p.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{appName(p.app_id) ?? "Aucune application liée"}</div>
                    <button
                      type="button"
                      title="Copier l'identifiant du produit (ex. CC_ACTIVATION_PRODUCT_ID pour vendre Control Center)"
                      className="mt-0.5 block max-w-full truncate font-mono text-[11px] text-muted-foreground hover:text-foreground"
                      onClick={() => navigator.clipboard?.writeText(p.id).catch(() => undefined)}
                    >
                      ID : {p.id}
                    </button>
                  </div>
                  <div className="tabular text-lg font-semibold">{money(p.price_cents, p.currency)}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="default">{KIND[p.kind]}</Badge>
                  {p.duration_days && <Badge tone="muted">{p.duration_days} jours</Badge>}
                  {p.features.map((x) => (
                    <Badge key={x} tone="muted">
                      {x}
                    </Badge>
                  ))}
                </div>
                <div className="mt-auto text-xs text-muted-foreground">{n} licence(s) émise(s)</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------- clients

function CustomersTab({ customers, licenses, sales, act }: { customers: Customer[]; licenses: License[]; sales: Sale[]; act: Act }) {
  const [f, setF] = React.useState({ name: "", email: "", phone: "" });
  return (
    <div className="space-y-6">
      <Section title="Nouveau client">
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nom">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label="E-mail">
              <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            </Field>
            <Field label="Téléphone">
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
          </div>
          <Button
            disabled={!f.name}
            onClick={async () => {
              const r = await act(() => call<Customer>("customer_create", { name: f.name, email: f.email, phone: f.phone, notes: "" }), (x) => `Client ${x.name} ajouté.`);
              if (r) setF({ name: "", email: "", phone: "" });
            }}
          >
            <Users className="h-4 w-4" /> Ajouter le client
          </Button>
        </div>
      </Section>
      <Section title={`Clients (${customers.length})`}>
        {customers.length === 0 ? (
          <Empty>Aucun client.</Empty>
        ) : (
          <ul className="divide-y">
            {customers.map((c) => {
              const lic = licenses.filter((l) => l.customer_id === c.id);
              const spent = sales.filter((s) => s.customer_id === c.id);
              return (
                <li key={c.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">{c.name.charAt(0).toUpperCase()}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(" · ") || "aucun contact"}</div>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    <div>{lic.length} licence(s)</div>
                    <div>{spent.length} achat(s)</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------- ventes

function SalesTab({ products, customers, sales, act }: { products: Product[]; customers: Customer[]; sales: Sale[]; act: Act }) {
  const [providers, setProviders] = React.useState<{ id: string; label: string }[]>([]);
  const [f, setF] = React.useState({ product: "", customer: "", provider: "manual", reference: "" });
  React.useEffect(() => {
    call<{ id: string; label: string }[]>("payment_providers").then(setProviders).catch(() => undefined);
  }, []);
  const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? id;
  const sorted = [...sales].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <div className="space-y-6">
      <Section title="Enregistrer une vente" hint="Le montant est celui du produit au moment de la vente.">
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Produit">
              <Select value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })}>
                <option value="">Choisir…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {money(p.price_cents, p.currency)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Client">
              <Select value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })}>
                <option value="">Choisir…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Moyen de paiement">
              <Select value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Référence (ex. n° de transaction)">
              <Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
            </Field>
          </div>
          <Button
            disabled={!f.product || !f.customer}
            onClick={async () => {
              const r = await act(() => call<Sale>("sale_record", { productId: f.product, customerId: f.customer, provider: f.provider, reference: f.reference }), () => "Vente enregistrée.");
              if (r) setF({ ...f, reference: "" });
            }}
          >
            <Store className="h-4 w-4" /> Enregistrer la vente
          </Button>
        </div>
      </Section>
      <Section title={`Ventes (${sales.length})`}>
        {sorted.length === 0 ? (
          <Empty>Aucune vente.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] whitespace-nowrap text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="border-b px-5 py-2.5 font-medium">Date</th>
                  <th className="border-b px-3 py-2.5 font-medium">Produit</th>
                  <th className="border-b px-3 py-2.5 font-medium">Client</th>
                  <th className="border-b px-3 py-2.5 font-medium">Paiement</th>
                  <th className="border-b px-5 py-2.5 text-right font-medium">Montant</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((s) => (
                  <tr key={s.id} className="border-b last:border-b-0">
                    <td className="px-5 py-2.5 tabular text-muted-foreground">{formatDate(s.created_at)}</td>
                    <td className="px-3 py-2.5">{name(products, s.product_id)}</td>
                    <td className="px-3 py-2.5">{name(customers, s.customer_id)}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone="muted">{s.provider}</Badge>
                      {s.reference && <span className="ml-2 font-mono text-xs text-muted-foreground">{s.reference}</span>}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular font-medium">{money(s.amount_cents, s.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------- révocations

function SigningKeySection({ rev, act }: { rev: RevocationInfo; act: Act }) {
  const [pass, setPass] = React.useState("");
  const hasKey = rev.public_keys.length > 0;
  return (
    <Section
      title="Clé de signature des licences"
      hint="Elle signe chaque licence que vous émettez. Sa partie publique est embarquée dans vos applications (et dans Control Center vendu) pour vérifier les licences hors ligne."
    >
      <div className="space-y-4 p-5">
        {!hasKey ? (
          <Button onClick={() => act(() => call<string>("license_key_generate"), (kid) => `Clé ${kid} générée. Sauvegardez-la maintenant (ci-dessous).`)}>
            <KeyRound className="h-4 w-4" /> Générer la clé de signature
          </Button>
        ) : (
          <Alert tone="success">Clé de signature présente sur cet appareil.</Alert>
        )}
        {hasKey && (
          <div className="space-y-2">
            <Field label="Sauvegarde chiffrée (à garder hors ligne : sans elle, plus aucune licence valide ne pourra être émise)">
              <Input
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                placeholder="Phrase de protection de la sauvegarde (12 caractères minimum)"
                aria-label="Phrase de protection de la sauvegarde"
              />
            </Field>
            <Button
              variant="outline"
              disabled={pass.length < 12}
              onClick={async () => {
                const r = await act(() => call<string>("license_key_backup", { backupPassphrase: pass }), () => "Sauvegarde chiffrée téléchargée.");
                if (r) {
                  download("cle-signature-licences.ccbackup", r, "application/octet-stream");
                  setPass("");
                }
              }}
            >
              <Download className="h-4 w-4" /> Télécharger la sauvegarde chiffrée
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}

function RevocationsTab({ rev, act }: { rev: RevocationInfo; act: Act }) {
  return (
    <div className="space-y-6">
      <SigningKeySection rev={rev} act={act} />
      <Section
        title="Liste de révocation"
        hint="Les applications téléchargent une liste signée depuis un dépôt GitHub public : uniquement des identifiants de licences révoquées, signés."
        actions={
          rev.repo && (
            <Button onClick={() => act(() => call<number>("revocations_publish"), (n) => `Liste n° ${n} signée et publiée.`)}>
              <ShieldCheck className="h-4 w-4" /> Signer et publier
            </Button>
          )
        }
      >
        <div className="space-y-4 p-5">
          {!rev.repo ? (
            <Button onClick={() => act(() => call<string>("revocations_setup_repo", { existing: null, name: "control-center-revocations" }), (r) => `Dépôt ${r} prêt.`)}>
              Créer le dépôt public des révocations
            </Button>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Dépôt</div>
                <div className="truncate font-mono text-sm">{rev.repo}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Dernière liste publiée</div>
                <div className="text-sm">
                  n° {rev.status.last_seq ?? "—"} · {formatDate(rev.status.last_published_at)}
                </div>
              </div>
              <div className={cn("rounded-md border p-3", rev.status.unpublished > 0 && "border-warning/30 bg-warning/5")}>
                <div className="text-xs text-muted-foreground">En attente de publication</div>
                <div className={cn("text-sm font-medium", rev.status.unpublished > 0 && "text-warning")}>{rev.status.unpublished} révocation(s)</div>
              </div>
            </div>
          )}
          {rev.list_url && (
            <Field label="URL à configurer dans vos applications (SDK)">
              <Input readOnly value={rev.list_url} />
            </Field>
          )}
          <Field label="Clés publiques à embarquer dans vos applications (PASERK)">
            <Textarea readOnly rows={3} value={rev.public_keys.join("\n")} />
          </Field>
          <p className="text-xs text-muted-foreground">Intégration : voir docs/developer-guide.md (SDK TypeScript, Rust, Go).</p>
        </div>
      </Section>
    </div>
  );
}
