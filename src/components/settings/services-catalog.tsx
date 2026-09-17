import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NumericInput } from "@/components/ui/numeric-input";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Wrench } from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { PaneHeader, SectionCard, EmptyState } from "./shared";


type Service = {
  id: string;
  name: string;
  category: string;
  type: string;
  base_price: number;
  price_unit: string;
  fulfillment: string;
  description: string | null;
  is_active: boolean;
};

export function ServicesCatalogPane() {
  const qc = useQueryClient();
  const { data: services = [], isLoading } = useQuery({
    queryKey: ["settings", "services"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select("*")
        .order("category")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Service[];
    },
  });

  const [drafts, setDrafts] = useState<Record<string, Partial<Service>>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const merged = services.map((s) => ({ ...s, ...drafts[s.id] }));
  const isDirty = (id: string) => !!drafts[id];

  const update = (id: string, patch: Partial<Service>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async (id: string) => {
    const patch = drafts[id];
    if (!patch) return;
    setSaving(id);
    const { error } = await supabase.from("services").update(patch).eq("id", id);
    setSaving(null);
    if (error) return toast.error(error.message);
    setDrafts((d) => {
      const { [id]: _, ...rest } = d;
      return rest;
    });
    qc.invalidateQueries({ queryKey: ["settings", "services"] });
    qc.invalidateQueries({ queryKey: ["services"] });
    toast.success("Saved");
  };

  const toggleActive = async (s: Service, active: boolean) => {
    const { error } = await supabase
      .from("services")
      .update({ is_active: active })
      .eq("id", s.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "services"] });
    qc.invalidateQueries({ queryKey: ["services"] });
  };

  const remove = async (id: string) => {
    if (!(await confirm({ title: "Delete service?", confirmLabel: "Delete", destructive: true }))) return;
    const { error } = await supabase.from("services").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "services"] });
  };

  const addNew = async () => {
    const { error } = await supabase.from("services").insert({
      name: "New service",
      category: "general",
      type: "buildos",
      base_price: 0,
      price_unit: "flat",
      fulfillment: "offshore_team",
      pre_dev_stage: 1,
      is_active: true,
    });
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["settings", "services"] });
    toast.success("Service added");
  };

  const hasRows = !isLoading && merged.length > 0;

  return (
    <section className="space-y-6">
      <PaneHeader
        icon={Wrench}
        title="Services & Pricing"
        subtitle="Catalog used by deal-roadmap service chips and the marketplace. Edit prices, descriptions, and availability without code."
        actions={
          <Button onClick={addNew} className="gap-1.5">
            <Plus className="size-4" /> Add service
          </Button>
        }
      />

      {!isLoading && merged.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="No services yet"
          body="Add the services you sell — feasibility, design, permit, GC, and anything in between — and they'll show up in the marketplace and on deal roadmaps."
          action={
            <Button onClick={addNew} className="gap-1.5">
              <Plus className="size-4" /> Add your first service
            </Button>
          }
        />
      ) : (
        <SectionCard>
          <div className="overflow-x-auto -m-6">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Name</th>
                  <th className="text-left px-4 py-3 font-medium">Category</th>
                  <th className="text-right px-4 py-3 font-medium">Price</th>
                  <th className="text-left px-4 py-3 font-medium">Unit</th>
                  <th className="text-left px-4 py-3 font-medium">Fulfillment</th>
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
                {merged.map((s) => (
                  <tr key={s.id} className="border-t border-border/60 hover:bg-muted/20">
                    <td className="px-4 py-2">
                      <Input
                        value={s.name}
                        onChange={(e) => update(s.id, { name: e.target.value })}
                        className="h-9 border-transparent hover:border-input focus:border-input"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <Input
                        value={s.category}
                        onChange={(e) => update(s.id, { category: e.target.value })}
                        className="h-9 border-transparent hover:border-input focus:border-input w-32"
                      />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <NumericInput
                        value={Number(s.base_price)}
                        onCommit={(plain: string) => update(s.id, { base_price: Number(plain || 0) })}
                        className="flex h-9 w-28 rounded-md border border-transparent bg-transparent px-3 py-1 text-sm text-right tabular-nums hover:border-input focus:border-input focus-visible:outline-none"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <Select
                        value={s.price_unit || "flat"}
                        onValueChange={(val) => update(s.id, { price_unit: val })}
                      >
                        <SelectTrigger className="h-9 w-28 border-transparent hover:border-input focus:border-input">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="flat">flat</SelectItem>
                          <SelectItem value="per_sf">per_sf</SelectItem>
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-2">
                      <Select
                        value={s.fulfillment || "offshore_team"}
                        onValueChange={(val) => update(s.id, { fulfillment: val })}
                      >
                        <SelectTrigger className="h-9 w-36 border-transparent hover:border-input focus:border-input">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="offshore_team">offshore_team</SelectItem>
                          <SelectItem value="platform">platform</SelectItem>
                          <SelectItem value="vendor">vendor</SelectItem>
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-2 text-center">
                      <Switch
                        checked={!!s.is_active}
                        onCheckedChange={(v) => toggleActive(s as Service, v)}
                      />
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {isDirty(s.id) && (
                        <Button
                          size="sm"
                          onClick={() => save(s.id)}
                          disabled={saving === s.id}
                          className="mr-1"
                        >
                          Save
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => remove(s.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
      {/* hasRows kept as a reference for potential summary chips */}
      {hasRows ? null : null}
    </section>
  );
}

