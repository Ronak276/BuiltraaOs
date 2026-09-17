import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Truck } from "lucide-react";
import { confirm } from "@/components/confirm-dialog";

type Vendor = {
  id: string;
  name: string;
  category: string;
  service_area: string | null;
  city: string | null;
  state: string | null;
  blurb: string | null;
  is_active: boolean;
};

export function VendorsDirectoryPane() {
  const qc = useQueryClient();
  const { data: vendors = [], isLoading } = useQuery({
    queryKey: ["settings", "vendors"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("vendors")
        .select("*")
        .order("category")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Vendor[];
    },
  });

  const [drafts, setDrafts] = useState<Record<string, Partial<Vendor>>>({});
  const merged = vendors.map((v) => ({ ...v, ...drafts[v.id] }));
  const isDirty = (id: string) => !!drafts[id];

  const update = (id: string, patch: Partial<Vendor>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async (id: string) => {
    const patch = drafts[id];
    if (!patch) return;
    const { error } = await supabase.from("vendors").update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    setDrafts((d) => {
      const { [id]: _, ...rest } = d;
      return rest;
    });
    qc.invalidateQueries({ queryKey: ["settings", "vendors"] });
    qc.invalidateQueries({ queryKey: ["vendors"] });
    toast.success("Saved");
  };

  const toggleActive = async (v: Vendor, active: boolean) => {
    const { error } = await supabase
      .from("vendors")
      .update({ is_active: active })
      .eq("id", v.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "vendors"] });
  };

  const remove = async (id: string) => {
    if (!(await confirm({ title: "Remove vendor?", confirmLabel: "Remove", destructive: true }))) return;
    const { error } = await supabase.from("vendors").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "vendors"] });
  };

  const addNew = async () => {
    const { error } = await supabase.from("vendors").insert({
      name: "New vendor",
      category: "survey",
      service_area: "",
      is_active: true,
    });
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "vendors"] });
    toast.success("Vendor added");
  };

  return (
    <section className="space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Truck className="size-5 text-amber-500" /> Vendors
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Surveyors, geotech, environmental and other marketplace vendors.
          </p>
        </div>
        <Button onClick={addNew} className="gap-1.5">
          <Plus className="size-4" /> Add vendor
        </Button>
      </header>

      <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Name</th>
                <th className="text-left px-4 py-3 font-medium">Category</th>
                <th className="text-left px-4 py-3 font-medium">Service area</th>
                <th className="text-left px-4 py-3 font-medium">City</th>
                <th className="text-left px-4 py-3 font-medium">State</th>
                <th className="text-center px-4 py-3 font-medium">Active</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    Loading…
                  </td>
                </tr>
              )}
              {merged.map((v) => (
                <tr key={v.id} className="border-t border-border/60 hover:bg-muted/20">
                  <td className="px-4 py-2">
                    <Input
                      value={v.name}
                      onChange={(e) => update(v.id, { name: e.target.value })}
                      className="h-9 border-transparent hover:border-input focus:border-input"
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Select
                      value={v.category || "survey"}
                      onValueChange={(val) => update(v.id, { category: val })}
                    >
                      <SelectTrigger className="h-9 w-36 border-transparent hover:border-input focus:border-input">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="survey">Survey</SelectItem>
                        <SelectItem value="geotech">Geotechnical</SelectItem>
                        <SelectItem value="environmental">Environmental</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-2">
                    <Input
                      value={v.service_area ?? ""}
                      onChange={(e) => update(v.id, { service_area: e.target.value })}
                      className="h-9 border-transparent hover:border-input focus:border-input"
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Input
                      value={v.city ?? ""}
                      onChange={(e) => update(v.id, { city: e.target.value })}
                      className="h-9 w-32 border-transparent hover:border-input focus:border-input"
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Input
                      value={v.state ?? ""}
                      onChange={(e) => update(v.id, { state: e.target.value })}
                      className="h-9 w-20 border-transparent hover:border-input focus:border-input"
                    />
                  </td>
                  <td className="px-4 py-2 text-center">
                    <Switch
                      checked={!!v.is_active}
                      onCheckedChange={(c) => toggleActive(v as Vendor, c)}
                    />
                  </td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    {isDirty(v.id) && (
                      <Button size="sm" onClick={() => save(v.id)} className="mr-1">
                        Save
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => remove(v.id)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              ))}
              {!isLoading && merged.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    No vendors yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
