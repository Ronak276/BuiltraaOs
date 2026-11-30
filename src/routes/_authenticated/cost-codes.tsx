import React, { useState, useMemo, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import {
  SpineCategory,
  SPINE_CATEGORIES,
  CSI_COST_CODES,
  EXCLUDED_CATEGORIES,
  SubcategoryDef,
  getAllSubcategories,
  getCustomCostCodes,
  saveCustomCostCode,
  deleteCustomCostCode,
} from "@/lib/cost-categories";
import { useCompanyConfiguration, useUpdateCompanyConfiguration } from "@/hooks/use-company-configuration";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  Tag,
  Plus,
  Search,
  Filter,
  Layers,
  FileText,
  Trash2,
  Edit3,
  RotateCcw,
  Download,
  Upload,
  Building2,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/cost-codes")({
  head: () => ({ meta: [{ title: "Builtraa — Cost Code Catalog" }] }),
  component: CostCodesPage,
});

/** Parses a CSV string into arrays of string arrays. */
function parseCSVText(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return lines.map((line) => {
    const cols: string[] = [];
    let cur = "";
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuote) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuote = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuote = true;
      } else if (ch === ",") {
        cols.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  });
}

const VALID_SPINE_CATEGORIES = new Set(["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS", "REV"]);

export function CostCodesPage() {
  const { config, companyId } = useCompanyConfiguration();
  const updateConfig = useUpdateCompanyConfiguration();

  const [activeCategory, setActiveCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<SubcategoryDef | null>(null);

  // Sync custom cost codes from company config in Supabase (with fallback to local storage)
  const customCodes: SubcategoryDef[] = useMemo(() => {
    if (config?.cost_codes && Array.isArray(config.cost_codes)) {
      return config.cost_codes;
    }
    return getCustomCostCodes();
  }, [config?.cost_codes]);

  // Modal Form State
  const [formCategory, setFormCategory] = useState<SpineCategory>("CON");
  const [formCode, setFormCode] = useState("");
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formDocs, setFormDocs] = useState("");
  const [formIsOffset, setFormIsOffset] = useState(false);
  const [formIsExcluded, setFormIsExcluded] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  // Combine canonical spine, 16 CSI hard-cost divisions (CON), explicit exclusions, and custom overrides
  const allSubcategories = useMemo(() => {
    const byId = new Map<string, SubcategoryDef>();
    for (const cat of Object.values(SPINE_CATEGORIES)) {
      for (const sub of cat.subcategories) {
        byId.set(sub.id, sub);
      }
    }
    for (const csi of CSI_COST_CODES) {
      const id = `csi_${csi.code.replace(/[^a-z0-9]/gi, "_")}`;
      byId.set(id, {
        id,
        name: csi.category,
        category: "CON",
        defaultCostCode: csi.code,
        typicalDocuments: ["Vendor invoices", "Subcontracts", "POs"],
        description: `CSI MasterFormat Division ${csi.division} — hard construction trade mapping.`,
      });
    }
    for (const excl of EXCLUDED_CATEGORIES) {
      byId.set(excl.id, excl);
    }
    for (const custom of customCodes) {
      byId.set(custom.id, custom);
    }
    return Array.from(byId.values());
  }, [customCodes]);

  // Filtered List
  const filteredList = useMemo(() => {
    return allSubcategories.filter((it) => {
      const matchesCat =
        activeCategory === "ALL" ||
        (activeCategory === "EXCLUDED" ? Boolean(it.isExcluded) : it.category === activeCategory);
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        it.defaultCostCode.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        (it.description || "").toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        (it.typicalDocuments || []).some((d) => d.toLowerCase().includes(q));
      return matchesCat && matchesQuery;
    });
  }, [allSubcategories, activeCategory, searchQuery]);

  const spineOrder: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS", "REV"];

  const openAddModal = () => {
    setEditingCode(null);
    setFormCategory(
      activeCategory !== "ALL" && activeCategory !== "EXCLUDED"
        ? (activeCategory as SpineCategory)
        : "CON",
    );
    setFormCode("");
    setFormName("");
    setFormDescription("");
    setFormDocs("Vendor invoices, contracts");
    setFormIsOffset(false);
    setFormIsExcluded(false);
    setModalOpen(true);
  };

  const openEditModal = (item: SubcategoryDef) => {
    setEditingCode(item);
    setFormCategory(item.category);
    setFormCode(item.defaultCostCode);
    setFormName(item.name);
    setFormDescription(item.description || "");
    setFormDocs((item.typicalDocuments || []).join(", "));
    setFormIsOffset(item.isOffset || false);
    setFormIsExcluded(item.isExcluded || false);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCode.trim() || !formName.trim()) {
      toast.error("Please provide both a cost code and a subcategory name.");
      return;
    }

    const itemToSave: SubcategoryDef = {
      id: editingCode?.id || `custom_cc_${Date.now()}`,
      category: formCategory,
      defaultCostCode: formCode.trim().toUpperCase(),
      name: formName.trim(),
      description: formDescription.trim() || undefined,
      typicalDocuments: formDocs
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      isOffset: formIsOffset,
      isExcluded: formIsExcluded,
    };

    const current = customCodes.filter((c) => c.id !== itemToSave.id);
    const updated = [...current, itemToSave];

    // Persist to company config in Supabase
    if (companyId) {
      updateConfig.mutate({
        companyId,
        config: { cost_codes: updated },
      });
    }
    // Also save in local storage as backup
    saveCustomCostCode(itemToSave);

    setModalOpen(false);
    toast.success(editingCode ? `Updated cost code [${itemToSave.defaultCostCode}]` : `Added cost code [${itemToSave.defaultCostCode}]!`);
  };

  const handleDelete = (id: string, code: string) => {
    if (!window.confirm(`Are you sure you want to delete custom cost code [${code}]?`)) return;
    const updated = customCodes.filter((c) => c.id !== id);

    if (companyId) {
      updateConfig.mutate({
        companyId,
        config: { cost_codes: updated },
      });
    }
    deleteCustomCostCode(id);
    toast.success(`Removed custom cost code [${code}]`);
  };

  const handleExportCSV = () => {
    const headers = ["Cost Code", "Spine Category", "Subcategory Name", "Description", "Typical Documents", "Is Offset", "Is Excluded"];
    const rows = allSubcategories.map((s) => [
      `"${s.defaultCostCode}"`,
      `"${s.category}"`,
      `"${s.name.replace(/"/g, '""')}"`,
      `"${(s.description || "").replace(/"/g, '""')}"`,
      `"${(s.typicalDocuments || []).join("; ").replace(/"/g, '""')}"`,
      s.isOffset ? "Yes" : "No",
      s.isExcluded ? "Yes" : "No",
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Builtraa_Cost_Codes_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Exported Cost Code catalog to CSV");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let rows: string[][];
      if (/\.xlsx?$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          toast.error("Workbook contains no sheets.");
          return;
        }
        const rawRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[firstSheet], { header: 1, defval: "" });
        rows = rawRows
          .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? "").trim()) : []))
          .filter((r) => r.some((cell) => cell.length > 0));
      } else {
        const text = await file.text();
        rows = parseCSVText(text);
      }
      if (rows.length < 2) {
        toast.error("File appears empty — expected a header row plus data rows.");
        return;
      }

      // Detect header row columns (case-insensitive matching)
      const header = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const colIdx = {
        code: header.findIndex((h) => h.includes("costcode") || h.includes("code")),
        category: header.findIndex((h) => h.includes("spinecategory") || h.includes("category") || h.includes("spine")),
        name: header.findIndex((h) => h.includes("subcategory") || h.includes("name") || h.includes("tradename")),
        description: header.findIndex((h) => h.includes("description") || h.includes("scope")),
        docs: header.findIndex((h) => h.includes("document") || h.includes("typical")),
        isOffset: header.findIndex((h) => h.includes("offset")),
        isExcluded: header.findIndex((h) => h.includes("excluded") || h.includes("exclude")),
      };

      if (colIdx.code < 0 && colIdx.name < 0) {
        toast.error("Could not find 'Cost Code' or 'Name' columns in the header row.");
        return;
      }

      let imported = 0;
      let skipped = 0;
      const dataRows = rows.slice(1);
      for (const row of dataRows) {
        const code = (colIdx.code >= 0 ? row[colIdx.code] : "").trim().toUpperCase();
        const name = (colIdx.name >= 0 ? row[colIdx.name] : "").trim();
        if (!code && !name) { skipped++; continue; }

        let cat = (colIdx.category >= 0 ? row[colIdx.category] : "").trim().toUpperCase() as SpineCategory;
        if (!VALID_SPINE_CATEGORIES.has(cat)) cat = "CON";

        const desc = colIdx.description >= 0 ? row[colIdx.description]?.trim() : undefined;
        const docsStr = colIdx.docs >= 0 ? row[colIdx.docs]?.trim() : "";
        const typicalDocuments = docsStr ? docsStr.split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [];
        const isOffset = colIdx.isOffset >= 0 ? /^(yes|true|1|y)$/i.test((row[colIdx.isOffset] || "").trim()) : false;
        const isExcluded = colIdx.isExcluded >= 0 ? /^(yes|true|1|y)$/i.test((row[colIdx.isExcluded] || "").trim()) : false;

        const item: SubcategoryDef = {
          id: `import_${Date.now()}_${imported}`,
          category: cat,
          defaultCostCode: code || `${cat}-${100 + imported}`,
          name: name || code,
          description: desc || undefined,
          typicalDocuments,
          isOffset,
          isExcluded,
        };
        saveCustomCostCode(item);
        imported++;
      }

      if (companyId) {
        updateConfig.mutate({
          companyId,
          config: { cost_codes: getCustomCostCodes() },
        });
      }

      toast.success(
        `Import Confirmed: Added ${imported} cost code${imported !== 1 ? "s" : ""} to catalog!`,
        {
          description: `${imported} codes ready for estimates and budgets.${skipped ? ` (${skipped} empty rows skipped)` : ""}`,
          duration: 5000,
        }
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to parse the file.");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  };

  return (
    <>
      <TopBar
        title="Cost Code Catalog"
        action={
          <div className="flex items-center gap-2">
            <input
              ref={importRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={handleImportFile}
            />
            <Button variant="outline" size="sm" onClick={() => importRef.current?.click()} className="text-xs h-9 gap-1.5 font-mono">
              <Upload className="size-3.5" /> Import Excel
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportCSV} className="text-xs h-9 gap-1.5 font-mono">
              <Download className="size-3.5" /> Export CSV
            </Button>
            <PrimaryButton onClick={openAddModal}>
              Add Cost Code
            </PrimaryButton>
          </div>
        }
      />

      <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
        {/* 1. Header Banner & Stats */}
        <div className="bg-card border border-border rounded-3xl p-6 lg:p-8 space-y-6 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/80 pb-5">
            <div>
              <div className="flex items-center gap-2.5">
                <Tag className="size-6 text-primary" />
                <h1 className="font-display font-bold text-2xl tracking-tight text-foreground">
                  Company Cost Code & Taxonomy Spine
                </h1>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Configure global spine categories, CSI MasterFormat trade mappings, subcategories, and document rules across all projects.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground px-3 py-1.5 rounded-xl bg-muted/40 border border-border">
                <strong>{allSubcategories.length}</strong> Total Active Codes
              </span>
            </div>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-muted/20 border border-border rounded-2xl p-4">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Spine Categories</span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">6 Core Spine</div>
              <span className="text-[10px] text-muted-foreground mt-0.5">ACQ · PRE · CON · FIN · HOLD · DIS</span>
            </div>

            <div className="bg-muted/20 border border-border rounded-2xl p-4">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">CSI Divisions</span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">Div 01 – 33</div>
              <span className="text-[10px] text-muted-foreground mt-0.5">MasterFormat trade codes</span>
            </div>

            <div className="bg-muted/20 border border-border rounded-2xl p-4">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Custom Company Codes</span>
              <div className="text-xl font-bold font-mono text-primary mt-1">{customCodes.length} Added</div>
              <span className="text-[10px] text-muted-foreground mt-0.5">User-configured subcategories</span>
            </div>

            <div className="bg-muted/20 border border-border rounded-2xl p-4">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Document Rules</span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">5 Doc Types</div>
              <span className="text-[10px] text-muted-foreground mt-0.5">Auto-mapped by Rules Engine</span>
            </div>
          </div>
        </div>

        {/* 2. Filter Tabs & Search Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0 scrollbar-none">
            <button
              onClick={() => setActiveCategory("ALL")}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold transition ${
                activeCategory === "ALL"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/40"
              }`}
            >
              ALL ({allSubcategories.length})
            </button>
            {spineOrder.map((code) => {
              const count = allSubcategories.filter((s) => s.category === code).length;
              const catDef = SPINE_CATEGORIES[code];
              return (
                <button
                  key={code}
                  onClick={() => setActiveCategory(code)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold whitespace-nowrap transition flex items-center gap-1.5 ${
                    activeCategory === code
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/40"
                  }`}
                >
                  <span>{code}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${activeCategory === code ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                    {count}
                  </span>
                </button>
              );
            })}
            <button
              onClick={() => setActiveCategory("EXCLUDED")}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold whitespace-nowrap transition flex items-center gap-1.5 ${
                activeCategory === "EXCLUDED"
                  ? "bg-purple-600 text-white shadow-sm"
                  : "bg-card border border-purple-500/30 text-purple-400 hover:bg-purple-500/10"
              }`}
            >
              <span>EXCLUDED</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${activeCategory === "EXCLUDED" ? "bg-white/20 text-white" : "bg-purple-500/15 text-purple-400"}`}>
                {allSubcategories.filter((s) => s.isExcluded).length}
              </span>
            </button>
          </div>

          <div className="relative w-full sm:w-72 shrink-0">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code, trade, vendor..."
              className="pl-9 text-xs h-9 bg-card font-mono"
            />
          </div>
        </div>

        {/* 3. Cost Codes Table */}
        <div className="border border-border rounded-2xl overflow-hidden bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border text-muted-foreground font-mono uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3.5 px-4 w-32">Cost Code</th>
                  <th className="py-3.5 px-4 w-28">Spine Cat</th>
                  <th className="py-3.5 px-4">Subcategory Name & Scope</th>
                  <th className="py-3.5 px-4">Typical Source Documents</th>
                  <th className="py-3.5 px-4 text-center w-28">Type</th>
                  <th className="py-3.5 px-4 text-right w-24">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 font-sans">
                {filteredList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-xs text-muted-foreground">
                      No cost codes match your search criteria.
                    </td>
                  </tr>
                ) : (
                  filteredList.map((item) => {
                    const catDef = SPINE_CATEGORIES[item.category] || SPINE_CATEGORIES.CON;
                    const isCustom = customCodes.some((c) => c.id === item.id);

                    return (
                      <tr key={item.id} className="hover:bg-muted/20 transition">
                        {/* Cost Code Badge */}
                        <td className="py-3 px-4 font-mono font-bold text-foreground">
                          <span className="px-2 py-1 rounded-md bg-muted/60 border border-border text-xs text-foreground">
                            {item.defaultCostCode}
                          </span>
                        </td>

                        {/* Spine Category Badge */}
                        <td className="py-3 px-4">
                          <Badge variant="outline" className={`font-mono text-[10px] font-bold ${catDef.badgeClass}`}>
                            {item.category}
                          </Badge>
                        </td>

                        {/* Subcategory & Scope */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-foreground flex items-center gap-2">
                            <span>{item.name}</span>
                            {isCustom && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold bg-primary/15 text-primary border border-primary/25">
                                Custom
                              </span>
                            )}
                          </div>
                          {item.description && (
                            <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{item.description}</p>
                          )}
                        </td>

                        {/* Typical Documents */}
                        <td className="py-3 px-4 text-muted-foreground">
                          <div className="flex flex-wrap gap-1">
                            {(item.typicalDocuments || []).map((doc, dIdx) => (
                              <span key={dIdx} className="px-2 py-0.5 rounded bg-muted/40 border border-border/70 text-[10px] font-mono">
                                {doc}
                              </span>
                            ))}
                          </div>
                        </td>

                        {/* Type Indicator */}
                        <td className="py-3 px-4 text-center">
                          {item.isExcluded ? (
                            <span className="px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-400 border border-purple-500/30 text-[10px] font-mono font-semibold">
                              Excluded
                            </span>
                          ) : item.isOffset ? (
                            <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30 text-[10px] font-mono font-semibold">
                              Offset Credit
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-mono font-medium">
                              Direct Cost
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditModal(item)}
                              className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                              title="Edit Cost Code"
                            >
                              <Edit3 className="size-3.5" />
                            </Button>
                            {isCustom && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDelete(item.id, item.defaultCostCode)}
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                                title="Delete Custom Code"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 4. Add / Edit Cost Code Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-xl flex items-center gap-2">
              <Tag className="size-5 text-primary" />
              {editingCode ? `Edit Cost Code [${editingCode.defaultCostCode}]` : "Add Custom Cost Code"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Configure a global cost code to map trade line items, permit expenses, and bills into the spine.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Spine Category</label>
                <Select value={formCategory} onValueChange={(val) => setFormCategory(val as SpineCategory)}>
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {spineOrder.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c} — {SPINE_CATEGORIES[c].name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Cost Code</label>
                <Input
                  placeholder="e.g. 06-1600 or CON-400"
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  className="text-xs font-mono font-bold text-primary"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Subcategory Name</label>
              <Input
                placeholder="e.g. Rough Carpentry / Truss Installation"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="text-xs font-semibold"
                required
              />
            </div>

            <div>
              <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Description / Trade Scope</label>
              <Input
                placeholder="e.g. Prefabricated roof trusses, structural beams, installation labor"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                className="text-xs"
              />
            </div>

            <div>
              <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Typical Source Documents (Comma separated)</label>
              <Input
                placeholder="e.g. Subcontracts, POs, Vendor invoices"
                value={formDocs}
                onChange={(e) => setFormDocs(e.target.value)}
                className="text-xs font-mono"
              />
            </div>

            <div className="flex items-center gap-4 pt-1 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-muted-foreground">
                <input
                  type="checkbox"
                  checked={formIsOffset}
                  onChange={(e) => setFormIsOffset(e.target.checked)}
                  className="accent-primary rounded"
                />
                <span>Offset / Credit Line (e.g. earnest money deposit)</span>
              </label>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-muted-foreground">
                <input
                  type="checkbox"
                  checked={formIsExcluded}
                  onChange={(e) => setFormIsExcluded(e.target.checked)}
                  className="accent-primary rounded"
                />
                <span>Excluded Balance Sheet Item (e.g. escrow impounds)</span>
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" className="bg-primary text-primary-foreground font-display font-semibold">
                {editingCode ? "Save Changes" : "Create Cost Code"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
