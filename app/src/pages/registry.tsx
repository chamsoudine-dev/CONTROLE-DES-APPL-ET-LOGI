// Registre des pages (complété au fil des phases).
import type * as React from "react";
import type { Nav } from "./Shell";
import { Empty, Card } from "@/components/ui";
import { KeysPage } from "./Keys";
import { AddAppPage } from "./AddApp";
import { AppDetailPage } from "./AppDetail";
import { DashboardPage } from "./Dashboard";
import { SyncPage } from "./Sync";
import { LicensesPage } from "./Licenses";
import { NotificationsPage } from "./Notifications";
import { MediaPage } from "./Media";
import { AuditPage } from "./Audit";
import { IntegrationsPage } from "./Integrations";

export type PageId =
  | "dashboard"
  | "keys"
  | "add-app"
  | "app"
  | "licenses"
  | "sync"
  | "notifications"
  | "media"
  | "audit"
  | "integrations"
  | "settings";

export interface PageProps {
  nav: Nav;
  appId?: string;
}

function Soon() {
  return (
    <Card>
      <Empty>Disponible dans une prochaine phase.</Empty>
    </Card>
  );
}

export const pages: Record<PageId, React.ComponentType<PageProps>> = {
  dashboard: DashboardPage,
  keys: KeysPage,
  "add-app": AddAppPage,
  app: AppDetailPage,
  licenses: LicensesPage,
  sync: SyncPage,
  notifications: NotificationsPage,
  media: MediaPage,
  audit: AuditPage,
  integrations: IntegrationsPage,
  settings: Soon,
};
