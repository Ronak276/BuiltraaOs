import { useState } from "react";
import { CustomerReports } from "@/components/customer-invoices";
import { usePermissions } from "@/hooks/use-permissions";
import { Button } from "@/components/ui/button";
import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { TopBar } from "@/components/app-shell";
import { ContactsTab } from "@/components/contacts-tab";

export const Route = createFileRoute("/_authenticated/contacts")({
  head: () => ({
    meta: [
      { title: "Builtraa — Contacts & Clients" },
      {
        name: "description",
        content: "Manage clients, prospects, lenders, architects, and link contacts to active jobs or deals.",
      },
    ],
  }),
  component: ContactsPage,
});

function ContactsPage() {
  const [showReports, setShowReports] = useState(false);
  const { can } = usePermissions();
  const isProfile = useRouterState({ select: (state) => state.location.pathname !== "/contacts" });
  if (isProfile) return <Outlet />;
  return (
    <div className="min-h-full">
      <TopBar title="Contacts & Clients" />
      <div className="p-4 sm:p-6 w-full">
        {can.deal_financials && <nav aria-label="Customers" className="mb-4 flex gap-2">
          <Button size="sm" variant={!showReports ? "default" : "outline"} onClick={() => setShowReports(false)}>Customers</Button>
          <Button size="sm" variant={showReports ? "default" : "outline"} onClick={() => setShowReports(true)}>Reports</Button>
        </nav>}
        {can.deal_financials && showReports ? <CustomerReports /> : <ContactsTab />}
      </div>
    </div>
  );
}
