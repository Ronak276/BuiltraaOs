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
}: {
  value: string | null | undefined;
  fallbackName?: string | null;
  onChange: (vendorId: string | null) => void;
  className?: string;
  placeholder?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data: vendors = [] } = useCompanyVendors();
  const { create } = useVendorActions();

  const selected = useMemo(() => vendors.find((v) => v.id === value) ?? null, [vendors, value]);
  const term = search.trim();
  const exactExists = vendors.some((v) => v.name.toLowerCase() === term.toLowerCase());

  const createVendor = async () => {
    try {
      const v = await create({ name: term });
      onChange(v.id);
      setOpen(false);
      setSearch("");
      toast.success(`Vendor "${v.name}" added`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add vendor");
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Assignee (vendor)"
          className={cn(
            "flex w-full items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-left text-xs hover:border-input focus:border-input focus:outline-none",
            size === "sm" ? "h-8" : "h-9",
            className,
          )}
        >
          <Truck className="size-3 shrink-0 text-muted-foreground" />
          <span className={cn("flex-1 truncate", (!selected && !fallbackName) && "text-muted-foreground")}>
            {selected?.name ?? fallbackName ?? placeholder}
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
      <PopoverContent className="w-64 p-0" align="start">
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
                  onSelect={() => {
                    onChange(v.id);
                    setOpen(false);
                    setSearch("");
                  }}
                  className="text-xs"
                >
                  <Check className={cn("mr-2 size-3", value === v.id ? "opacity-100" : "opacity-0")} />
                  <span className="flex-1 truncate">{v.name}</span>
                  {v.category && (
                    <span className="ml-2 text-[10px] uppercase text-muted-foreground">{v.category}</span>
                  )}
                </CommandItem>
              ))}
              {term && !exactExists && (
                <CommandItem value={`__create_${term}`} onSelect={createVendor} className="text-xs">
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
