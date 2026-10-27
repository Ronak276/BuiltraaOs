import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { TopBar } from "@/components/app-shell";
import { ContactsTab } from "@/components/contacts-tab";

export const Route = createFileRoute("/_authenticated/contacts")({
  head: () => ({
    meta: [
      { title: "BuildOS — Contacts & Clients" },
      {
        name: "description",
        content: "Manage clients, prospects, lenders, architects, and link contacts to active jobs or deals.",
      },
    ],
  }),
  component: ContactsPage,
});

function ContactsPage() {
  const isProfile = useRouterState({ select: (state) => state.location.pathname !== "/contacts" });
  if (isProfile) return <Outlet />;
  return (
    <div className="min-h-full">
      <TopBar title="Contacts & Clients" />
      <div className="p-4 sm:p-6 max-w-7xl mx-auto">
        <ContactsTab />
      </div>
    </div>
  );
}
