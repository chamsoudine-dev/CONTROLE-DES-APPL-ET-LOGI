// Classification des entrées du journal d'audit : catégorie, libellé lisible, niveau de sensibilité.
import type { AuditEntry } from "./api";

export type Category = "auth" | "secrets" | "apps" | "licenses" | "sync" | "settings" | "other";
export type Risk = "high" | "medium" | "low";

export const CATEGORY_LABELS: Record<Category, string> = {
  auth: "Accès et authentification",
  secrets: "Secrets et variables",
  apps: "Applications et fournisseurs",
  licenses: "Licences et ventes",
  sync: "Synchronisation et appareils",
  settings: "Paramètres",
  other: "Autres",
};

const ACTION_LABELS: Record<string, string> = {
  "vault.create": "Création du coffre",
  "vault.unlock": "Déverrouillage du coffre",
  "vault.lock": "Verrouillage du coffre",
  "vault.export": "Export du coffre",
  "vault.import": "Import du coffre",
  "auth.reauth": "Ré-authentification",
  "auth.totp.enable": "Activation de la 2FA",
  "auth.totp.disable": "Désactivation de la 2FA",
  "auth.pin.set": "Définition du PIN",
  "auth.pin.remove": "Suppression du PIN",
  "auth.passphrase.change": "Changement de phrase secrète",
  "secret.add": "Ajout d'un secret",
  "secret.update": "Modification d'un secret",
  "secret.rotate": "Rotation d'un secret",
  "secret.delete": "Suppression d'un secret",
  "secret.reveal": "Affichage d'un secret",
  "env.set": "Variable d'environnement définie",
  "env.remove": "Variable d'environnement supprimée",
  "app.create": "Ajout d'une application",
  "app.update": "Modification d'une application",
  "app.delete": "Suppression d'une application",
  "app.mode": "Changement du mode d'accès",
  "app.permission": "Changement de permission",
  "action.prepare": "Préparation d'une action",
  "action.execute": "Exécution d'une action",
  "policy.denied": "Action refusée par la politique",
  "connector.add": "Ajout d'un fournisseur",
  "connector.remove": "Retrait d'un fournisseur",
  "connector.test": "Test d'un fournisseur",
  "github.connect": "Connexion GitHub",
  "media.upload": "Envoi d'un média",
  "product.create": "Création d'un produit",
  "customer.create": "Ajout d'un client",
  "sale.record": "Vente enregistrée",
  "license.create": "Licence émise",
  "license.extend": "Licence prolongée",
  "license.revoke": "Licence révoquée",
  "license.export": "Export des licences",
  "license.key.generate": "Clé de signature générée",
  "license.key.backup": "Sauvegarde de la clé de signature",
  "license.key.restore": "Restauration de la clé de signature",
  "license.revocations.repo": "Dépôt des révocations configuré",
  "license.revocations.publish": "Liste de révocation publiée",
  "sync.setup": "Activation de la synchronisation",
  "sync.run": "Synchronisation",
  "sync.rotate": "Rotation de la clé de synchronisation",
  "sync.repo.set": "Dépôt de synchronisation choisi",
  "sync.conflict.resolve": "Conflit résolu",
  "device.revoke": "Appareil révoqué",
  "settings.autolock": "Verrouillage auto modifié",
  "account.connect": "Compte externe connecté",
  "account.refresh": "Compte externe actualisé",
  "account.renew": "Accès d'un compte renouvelé",
  "account.status": "Compte externe en erreur",
  "account.disconnect": "Compte externe déconnecté",
  "account.import": "Comptes repris des applications",
  "app.link": "Projet rattaché à une application",
  "app.unlink": "Projet détaché d'une application",
};

const HIGH = new Set([
  "secret.reveal",
  "secret.delete",
  "vault.export",
  "vault.import",
  "auth.passphrase.change",
  "auth.totp.disable",
  "auth.pin.remove",
  "license.key.backup",
  "license.key.restore",
  "license.key.generate",
  "app.delete",
  "sync.rotate",
  "device.revoke",
  "connector.remove",
  "policy.denied",
  "account.disconnect",
]);
const MEDIUM = new Set([
  "secret.add",
  "secret.update",
  "secret.rotate",
  "env.set",
  "env.remove",
  "license.revoke",
  "license.export",
  "action.execute",
  "app.mode",
  "app.permission",
  "github.connect",
  "connector.add",
  "sync.setup",
  "sync.repo.set",
  "auth.totp.enable",
  "auth.pin.set",
  "settings.autolock",
  "account.connect",
  "account.renew",
  "account.status",
  "app.link",
  "app.unlink",
]);

export function categoryOf(action: string): Category {
  const p = action.split(".")[0] ?? "";
  if (p === "vault" || p === "auth") return "auth";
  if (p === "secret" || p === "env") return "secrets";
  if (["app", "action", "policy", "connector", "github", "media", "account"].includes(p)) return "apps";
  if (["license", "product", "customer", "sale"].includes(p)) return "licenses";
  if (p === "sync" || p === "device") return "sync";
  if (p === "settings") return "settings";
  return "other";
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export const isFailure = (e: Pick<AuditEntry, "outcome">) => e.outcome !== "ok";

/** Sensibilité : un échec rend toujours l'évènement au moins « moyen ». */
export function riskOf(e: Pick<AuditEntry, "action" | "outcome">): Risk {
  if (HIGH.has(e.action)) return "high";
  if (MEDIUM.has(e.action) || isFailure(e)) return "medium";
  return "low";
}

export const RISK_LABELS: Record<Risk, string> = { high: "élevée", medium: "moyenne", low: "faible" };

/** Hors heures ouvrées : avant 7 h, après 21 h, ou le week-end. */
export function isOffHours(t: number): boolean {
  const d = new Date(t);
  const h = d.getHours();
  const wd = d.getDay();
  return h < 7 || h >= 21 || wd === 0 || wd === 6;
}

/** Détails JSON (jamais secrets) rendus lisibles ; renvoie le texte brut s'il n'est pas du JSON. */
export function prettyDetails(details: string): string {
  try {
    return JSON.stringify(JSON.parse(details), null, 2);
  } catch {
    return details;
  }
}

export function toCsv(entries: AuditEntry[]): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["seq", "horodatage", "acteur", "action", "libelle", "categorie", "cible", "resultat", "sensibilite", "details", "hash_precedent", "hash"];
  const rows = entries.map((e) =>
    [e.seq, e.ts, e.actor, e.action, actionLabel(e.action), CATEGORY_LABELS[categoryOf(e.action)], e.target, e.outcome, RISK_LABELS[riskOf(e)], e.details, e.prev_hash, e.hash]
      .map(esc)
      .join(","),
  );
  return [head.join(","), ...rows].join("\n");
}
