import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Plus, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useCompanyVendors, useVendorActions } from "@/hooks/use-company-vendors";

/**
 * Type-ahead vendor picker (the "Assignee" column). Searches the company's
 * vendor directory and can create a new vendor inline from whatever was typed.
 */
export function VendorPicker({
  value,
  fallbackName,
  onChange,
  className,
  placeholder = "Unassigned",
  size = "sm",
  modal = true,
}: {
  value: string | null | undefined;
  fallbackName?: string | null;
  onChange: (vendorId: string | null) => void;
  className?: string;
  placeholder?: string;
  size?: "sm" | "md";
  modal?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data: vendors = [] } = useCompanyVendors();
  const { create } = useVendorActions();

  const selected = useMemo(() => vendors.find((v) => v.id === value) ?? null, [vendors, value]);
  const term = search.trim();
  const exactExists = vendors.some((v) => v.name.toLowerCase() === term.toLowerCase());

  const handleSelectVendor = (id: string) => {
    onChange(id);
    setOpen(false);
    setSearch("");
  };

  const createVendor = async () => {
    try {
      const v = await create({ name: term });
      handleSelectVendor(v.id);
      toast.success(`Vendor "${v.name}" added`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add vendor");
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen} modal={modal}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Assignee (vendor)"
          className={cn(
            "flex w-full items-center gap-1.5 rounded-md border border-input bg-background px-3 text-left text-xs shadow-xs hover:bg-muted/30 focus:border-ring focus:ring-1 focus:ring-ring focus:outline-none transition-colors",
            size === "sm" ? "h-8" : "h-9",
            className,
          )}
        >
          <Truck className="size-3 shrink-0 text-muted-foreground" />
          <span className={cn("flex-1 truncate", (!selected && !fallbackName) && "text-muted-foreground")}>
            {selected ? (
              <span className="inline-flex items-center gap-1.5 truncate">
                <span className="truncate">{selected.name}</span>
                {(selected.deposit_pct != null || selected.net_days != null) && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/90 text-muted-foreground whitespace-nowrap font-medium border border-border/50">
                    {selected.deposit_pct != null ? `${selected.deposit_pct}% dep` : ""}
                    {selected.deposit_pct != null && selected.net_days != null ? " · " : ""}
                    {selected.net_days != null ? `Net ${selected.net_days}` : ""}
                  </span>
                )}
              </span>
            ) : (
              fallbackName ?? placeholder
            )}
          </span>
          {selected ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear vendor"
              onClick={(e) => {
                e.stopPropagation();
                onChange(null);
              }}
              className="text-muted-foreground/70 hover:text-destructive"
            >
              <X className="size-3" />
            </span>
          ) : (
            <ChevronsUpDown className="size-3 shrink-0 text-muted-foreground/60" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search vendors…" value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty className="py-3 text-center text-xs text-muted-foreground">
              No vendor found.
            </CommandEmpty>
            <CommandGroup>
              {vendors.map((v) => (
                <CommandItem
                  key={v.id}
                  value={`${v.name} ${v.category ?? ""} ${v.city ?? ""}`}
                  onSelect={() => handleSelectVendor(v.id)}
                  onClick={() => handleSelectVendor(v.id)}
                  className="text-xs cursor-pointer"
                >
                  <Check className={cn("mr-2 size-3", value === v.id ? "opacity-100" : "opacity-0")} />
                  <div className="flex-1 flex items-center justify-between gap-2 truncate">
                    <span className="truncate font-medium">{v.name}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {v.category && (
                        <span className="text-[10px] uppercase text-muted-foreground">{v.category}</span>
                      )}
                      {(v.deposit_pct != null || v.net_days != null) && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono font-bold border border-amber-500/20">
                          {v.deposit_pct != null ? `${v.deposit_pct}% dep` : ""}
                          {v.deposit_pct != null && v.net_days != null ? " · " : ""}
                          {v.net_days != null ? `Net ${v.net_days}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </CommandItem>
              ))}
              {term && !exactExists && (
                <CommandItem
                  value={`__create_${term}`}
                  onSelect={createVendor}
                  onClick={createVendor}
                  className="text-xs cursor-pointer"
                >
                  <Plus className="mr-2 size-3" />
                  Add vendor “{term}”
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
