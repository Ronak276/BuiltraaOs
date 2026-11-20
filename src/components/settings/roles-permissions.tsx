import { ASSIGNABLE_ROLES, PERMISSION_GROUPS, ROLE_LABEL, ROLE_PRESET } from "@/lib/permissions";

export function RolesPermissionsPane() {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Roles &amp; permissions</h2>
      <p className="text-sm text-muted-foreground">These are the default permissions. Manage individual assignments in Team Members.</p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead><tr><th className="p-3" scope="col">Permission</th>{ASSIGNABLE_ROLES.map((role) => <th key={role} className="p-3" scope="col">{ROLE_LABEL[role]}</th>)}</tr></thead>
          <tbody>{PERMISSION_GROUPS.flatMap((group) => group.items).map((permission) => (
            <tr className="border-t" key={permission.key}>
              <th scope="row" className="p-3 font-medium">{permission.label}</th>
              {ASSIGNABLE_ROLES.map((role) => <td className="p-3" key={role}>{ROLE_PRESET[role][permission.key] ? "Allowed" : "—"}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
