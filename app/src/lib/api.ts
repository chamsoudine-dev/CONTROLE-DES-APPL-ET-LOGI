// Couche d'accès au cœur Rust. L'interface n'a AUCUNE logique sensible : elle affiche.
import { invoke } from "@tauri-apps/api/core";

export interface CoreError {
  code: string;
  message: string;
}

export function isCoreError(e: unknown): e is CoreError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

export function errorMessage(e: unknown): string {
  if (isCoreError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(cmd, args);
}

// ---------- Types partagés ----------
export interface VaultStatus {
  state: "uninitialized" | "locked" | "totp_required" | "unlocked";
  pin_available: boolean;
  secret_backend: string;
  autolock_secs: number | null;
}
export interface Profile {
  id: string;
  display_name: string;
  totp_enabled: boolean;
  autolock_secs: number;
  github_login: string | null;
  sync_repo: string | null;
  revocation_repo: string | null;
  license_kid: string | null;
}
export interface TotpSetup {
  secret_base32: string;
  otpauth_url: string;
  qr_png_base64: string;
}
export interface PermissionSpec {
  scope: string;
  access: "read" | "write";
  reason: string;
  required_for_read_only: boolean;
}
export interface DetectedPermission {
  scope: string;
  access: "read" | "write";
  granted: boolean;
}
export interface TestReport {
  ok: boolean;
  identity: string | null;
  permissions: DetectedPermission[];
  warnings: string[];
  too_powerful: boolean;
  expires_at: string | null;
  can_read: boolean;
  can_write: boolean;
}
export interface Repo {
  full_name: string;
  private: boolean;
  html_url: string;
  default_branch: string | null;
  pushed_at: string | null;
  description: string | null;
}
export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}
export interface AuditEntry {
  seq: number;
  ts: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  outcome: string;
  prev_hash: string;
  hash: string;
}
export interface ChainReport {
  entries: number;
  head: string;
}
export interface Device {
  id: string;
  name: string;
  platform: string;
  is_current: boolean;
  revoked_at: string | null;
  last_seen: string | null;
}

// ---------- Phase 2 ----------
export type AccessMode = "read_only" | "read_write" | "disabled";
export type PolicyAction = "view" | "redeploy" | "rollback" | "release" | "edit_env" | "media" | "licenses" | "delete" | "edit_code";
export const ACTION_LABELS: Record<PolicyAction, string> = {
  view: "Voir",
  redeploy: "Redéployer",
  rollback: "Rollback",
  release: "Tag / release / workflow",
  edit_env: "Modifier les variables",
  media: "Médias",
  licenses: "Licences",
  delete: "Supprimer",
  edit_code: "Modifier le code (fichiers)",
};
export type ProviderId = "github" | "vercel" | "supabase" | "firebase" | "netlify" | "cloudflare" | "cloudinary" | "custom";
export interface App {
  id: string;
  name: string;
  description: string;
  icon: string | null;
  urls: string[];
  repo: string | null;
  access_mode: AccessMode;
  licensing_enabled: boolean;
  created_at: string;
  updated_at: string;
}
export interface NewApp {
  name: string;
  description: string;
  icon: string | null;
  urls: string[];
  repo: string | null;
  access_mode: AccessMode | null;
  licensing_enabled: boolean;
}
export interface ConnectorRow {
  id: string;
  app_id: string;
  provider: ProviderId;
  category: string;
  config: Record<string, unknown>;
  secret_id: string | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  detected_permissions: DetectedPermission[];
}
export interface SecretMeta {
  id: string;
  app_id: string | null;
  environment: string;
  provider: string;
  name: string;
  masked: string;
  fingerprint: string;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  detected_permissions: DetectedPermission[] | null;
  too_powerful: boolean;
}
export interface AppDetail {
  app: App;
  matrix: Partial<Record<PolicyAction, boolean>>;
  connectors: ConnectorRow[];
  secrets: SecretMeta[];
  supabase_connection: AppConnection | null;
}
export interface FieldSpec {
  key: string;
  label: string;
  required: boolean;
  help: string;
  options: string[];
}
export interface ProviderInfo {
  provider: ProviderId;
  label: string;
  category: string;
  fields: FieldSpec[];
  secret_label: string;
  secret_help: string;
  permissions: PermissionSpec[];
  media: boolean;
}
export interface Resource {
  id: string;
  kind: string;
  name: string;
  url: string | null;
  status: string | null;
  created_at: string | null;
  extra: Record<string, unknown> | null;
}
export interface ActionSpec {
  id: string;
  label: string;
  policy_action: PolicyAction;
  description: string;
}
export interface Prepared {
  token: string;
  preview: string;
  policy_action: PolicyAction;
  destructive: boolean;
}
export interface EnvVar {
  id: string;
  app_id: string;
  environment: string;
  key: string;
  value: string;
  secret_id: string | null;
  updated_at: string;
  pushed: boolean;
}
export interface DiffLine {
  key: string;
  change: "added" | "changed" | "removed" | "unchanged";
}
export interface ImportReportT {
  apps_created: number;
  apps_skipped: string[];
  secrets: number;
  env_vars: number;
}

// ---------- Phase 3 ----------
export interface NotificationItem {
  id: string;
  type: "ci_failure" | "key_expiring" | "license_expiring" | "new_release" | "app_offline";
  title: string;
  message: string;
  level: "warning" | "error";
  app_id: string;
  timestamp: string;
  action_url?: string;
  action_label?: string;
}

export interface LicenseFilter {
  kind?: "perpetual" | "subscription" | "trial";
  status?: "active" | "revoked" | "expired";
  environment?: string;
}

export interface AuditFilter {
  actor?: string;
  action?: string;
  startDate?: string;
  endDate?: string;
}

export interface NotificationSummary {
  total: number;
  byLevel: Record<string, number>;
  byType: Record<string, number>;
  upcomingExpirations: number;
}

export interface RepoEvent {
  id: string;
  repo: string;
  kind: "commit" | "branch" | "pull_request" | "workflow_run" | "release";
  title: string;
  author: string | null;
  ref_name: string | null;
  status: string | null;
  url: string | null;
  occurred_at: string;
}
export interface RateState {
  limit: number;
  remaining: number;
  reset: number;
}
export interface Health {
  online: boolean;
  latency_ms: number;
  detail: string;
}
export interface AppStatus {
  urls: [string, Health][];
  online: boolean | null;
  latest_deployment: [string, Resource] | null;
}
export interface AlertItem {
  level: "warning" | "error";
  app_id: string | null;
  message: string;
}
export interface MediaAsset {
  id: string;
  app_id: string;
  provider: string;
  path: string;
  url: string;
  bytes: number;
  width: number | null;
  height: number | null;
  created_at: string;
}
export interface PollSummary {
  repos: number;
  requests: number;
  not_modified: number;
  new_events: number;
  notifications: number;
  rate: RateState | null;
  next_interval_secs: number;
  errors: string[];
}

// ---------- Phase 4 ----------
export interface SyncStatus {
  repo: string | null;
  configured: boolean;
  epoch: number | null;
  conflicts: number;
  last_sync: string | null;
  devices: Device[];
}
export interface SyncReport {
  captured: number;
  pulled: { applied: number; skipped: number; conflicts: number };
  pushed_batches: number;
}
export interface SyncConflict {
  id: string;
  entity: string;
  entity_id: string;
  current: Record<string, unknown> | null;
  discarded: Record<string, unknown> | null;
  created_at: string;
}

// ---------- Phase 5 ----------
export type LicenseKind = "perpetual" | "subscription" | "trial";
export interface Product {
  id: string;
  app_id: string | null;
  name: string;
  kind: LicenseKind;
  duration_days: number | null;
  price_cents: number;
  currency: string;
  features: string[];
}
export interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string;
}
export interface Sale {
  id: string;
  product_id: string;
  customer_id: string;
  amount_cents: number;
  currency: string;
  provider: string;
  reference: string | null;
  status: string;
  created_at: string;
}
export interface License {
  id: string;
  product_id: string;
  product_name: string;
  customer_id: string;
  customer_name: string;
  sale_id: string | null;
  readable_key: string;
  token: string;
  kid: string;
  issued_at: string;
  expires_at: string | null;
  status: "active" | "revoked" | "expired";
}
export interface RevocationInfo {
  status: { last_seq: number | null; last_published_at: string | null; unpublished: number };
  repo: string | null;
  list_url: string | null;
  public_keys: string[];
}

// ---------- Phase 2.2 - Dashboard & Settings ----------
export type AppVersion = string;

// ---------- Comptes externes multiples (Intégrations) ----------
export type AccountStatus = "active" | "expired" | "revoked" | "error";
export interface AccountIdentity {
  external_id: string;
  email: string | null;
  display_name: string | null;
}
export interface OrgRef {
  id: string;
  external_id: string;
  name: string;
}
export interface ExternalAccount {
  id: string;
  provider: string;
  label: string;
  auth_kind: "pat" | "oauth";
  status: AccountStatus;
  status_detail: string | null;
  scopes: string[];
  expires_at: string | null;
  connected_at: string;
  last_checked_at: string | null;
  secret_last4: string | null;
  identity: AccountIdentity | null;
  identity_source: string | null;
  has_refresh_token: boolean;
  allowed_project_refs: string[] | null;
  last_refreshed_at: string | null;
  organizations: OrgRef[];
  projects_count: number;
  apps: { app_id: string; app_name: string; project_name: string }[];
}
export interface ProjectAccountAccess {
  account_id: string;
  label: string;
  auth_kind: "pat" | "oauth";
  status: AccountStatus;
  permissions: string[];
}
export interface ExternalProject {
  id: string;
  provider: string;
  external_ref: string;
  name: string;
  region: string | null;
  status: string | null;
  organization: OrgRef | null;
  updated_at: string;
  accounts: [string, string][];
  account_accesses: ProjectAccountAccess[];
  apps: [string, string][];
}
export interface AppConnection {
  id: string;
  app_id: string;
  provider: string;
  project: ExternalProject;
  account: [string, string] | null;
  account_email: string | null;
  account_auth_kind: "pat" | "oauth" | null;
  account_status: AccountStatus | null;
  account_last_checked_at: string | null;
  account_expires_at: string | null;
  connector_id: string | null;
}
export interface OAuthConfigView {
  configured: boolean;
  mode: "relay" | "direct" | "native";
  client_id: string;
  relay_url: string;
  redirect_uri: string;
  loopback_port: number | null;
  scope_mode: "readonly" | "metadata";
  has_client_secret: boolean;
}
export interface OAuthStartResponse {
  flow_id: string;
  authorize_url: string;
  redirect_uri: string;
}
export interface OAuthFinishedEvent {
  flow_id: string;
  provider: string;
  ok: boolean;
  account: ExternalAccount | null;
  error: string | null;
  conflict_account_id: string | null;
}
export interface GmailEmailCandidate {
  email: string;
  already_connected_account: string | null;
}
export interface GmailProjectCandidate {
  project_ref: string;
  email_hint: string | null;
  category: string;
  date: string | null;
  already_known_project_name: string | null;
}
export interface GmailDiscoveryView {
  account_id: string;
  scope_mode: "readonly" | "metadata";
  messages_scanned: number;
  supabase_messages_found: number;
  email_candidates: GmailEmailCandidate[];
  project_candidates: GmailProjectCandidate[];
}
