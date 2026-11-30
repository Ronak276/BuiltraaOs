import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ShieldCheck,
  Plus,
  Trash2,
  FileCheck2,
  Building2,
  Layers,
  Sparkles,
  Info,
  Check,
  AlertTriangle,
  FolderLock,
  ArrowRight,
  FileText,
  Save,
  RotateCcw,
  Loader2,
} from "lucide-react";
import { PaneHeader, SectionCard, Field } from "./shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  getVendorRequirementsConfig,
  saveVendorRequirementsConfig,
  STANDARD_DOCUMENTS_CATALOG,
  DEFAULT_VENDOR_REQUIREMENTS,
  type VendorRequirementsConfig,
  type DocumentRequirement,
  type TradeRequirementRule,
  type ProjectRequirementOverride,
} from "@/lib/vendor-requirements";

const ALL_COMMON_TRADES = [
  "Framing & Lumber",
  "Plumbing & Piping",
  "Electrical & Low Voltage",
  "HVAC & Mechanical",
  "Roofing & Waterproofing",
  "Drywall & Plaster",
  "Painting & Finishes",
  "Masonry & Stonework",
  "Tile & Flooring",
  "Cabinets & Millwork",
  "Doors, Windows & Glass",
  "Earthwork & Grading",
  "Paving & Flatwork",
  "Landscaping & Irrigation",
  "General Contractor",
  "Architectural & Engineering",
  "Supplier & Building Materials",
  "Demolition & Hauling",
  "Insulation",
  "Fire Protection",
];

export function VendorRequirementsPane() {
  const [config, setConfig] = useState<VendorRequirementsConfig>(() =>
    getVendorRequirementsConfig()
  );
  const [activeSubTab, setActiveSubTab] = useState<"standard" | "trades" | "projects">("trades");

  // Selected Trade in Trade Rules tab
  const [selectedTrade, setSelectedTrade] = useState<string>("Roofing & Waterproofing");
  const [tradeSearch, setTradeSearch] = useState("");

  // Projects list for Per-Project Overrides
  const { data: projects = [], isLoading: isLoadingProjects } = useQuery({
    queryKey: ["vendor-requirements-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, address, property_type")
        .order("name", { ascending: true });
      if (error) {
        console.warn("Could not query projects:", error.message);
        return [];
      }
      return data || [];
    },
  });

  const [selectedProjectId, setSelectedProjectId] = useState<string>("");

  useEffect(() => {
    if (projects.length > 0 && !selectedProjectId) {
      setSelectedProjectId(projects[0].id);
    }
  }, [projects, selectedProjectId]);

  // Save changes handler
  const handleSave = () => {
    saveVendorRequirementsConfig(config);
    toast.success("✅ Vendor document requirements updated successfully!");
  };

  const handleResetDefaults = () => {
    setConfig(DEFAULT_VENDOR_REQUIREMENTS);
    saveVendorRequirementsConfig(DEFAULT_VENDOR_REQUIREMENTS);
    toast.info("Vendor requirements reset to standard defaults.");
  };

  // Toggle mandatory for standard catalog doc
  const handleToggleStandardMandatory = (docCode: string, mandatory: boolean) => {
    setConfig((prev) => ({
      ...prev,
      defaultDocuments: prev.defaultDocuments.map((d) =>
        d.code === docCode ? { ...d, isMandatory: mandatory } : d
      ),
    }));
  };

  // Current active trade rule
  const currentTradeRule = useMemo(() => {
    return (
      config.tradeRules[selectedTrade] || {
        trade: selectedTrade,
        requiredDocCodes: ["w9", "coi"],
        minimumCoiCoverage: 1000000,
        notes: "",
      }
    );
  }, [config.tradeRules, selectedTrade]);

  // Toggle a required document for selected trade
  const handleToggleTradeDoc = (docCode: string) => {
    const existingCodes = currentTradeRule.requiredDocCodes || [];
    const isAlready = existingCodes.includes(docCode);
    const newCodes = isAlready
      ? existingCodes.filter((c) => c !== docCode)
      : [...existingCodes, docCode];

    setConfig((prev) => ({
      ...prev,
      tradeRules: {
        ...prev.tradeRules,
        [selectedTrade]: {
          ...currentTradeRule,
          requiredDocCodes: newCodes,
        },
      },
    }));
  };

  const handleSetTradeMinCoverage = (val: number | null) => {
    setConfig((prev) => ({
      ...prev,
      tradeRules: {
        ...prev.tradeRules,
        [selectedTrade]: {
          ...currentTradeRule,
          minimumCoiCoverage: val,
        },
      },
    }));
  };

  // Project Overrides
  const currentProject = projects.find((p) => p.id === selectedProjectId);
  const currentProjectOverride = useMemo(() => {
    if (!selectedProjectId) return null;
    return (
      config.projectOverrides[selectedProjectId] || {
        projectId: selectedProjectId,
        projectName: currentProject?.name || "Selected Project",
        additionalDocCodes: [],
        minimumCoiCoverage: null,
        requireLienWaiver: false,
      }
    );
  }, [config.projectOverrides, selectedProjectId, currentProject]);

  const handleToggleProjectDoc = (docCode: string) => {
    if (!selectedProjectId || !currentProjectOverride) return;
    const existing = currentProjectOverride.additionalDocCodes || [];
    const nextCodes = existing.includes(docCode)
      ? existing.filter((c) => c !== docCode)
      : [...existing, docCode];

    setConfig((prev) => ({
      ...prev,
      projectOverrides: {
        ...prev.projectOverrides,
        [selectedProjectId]: {
          ...currentProjectOverride,
          additionalDocCodes: nextCodes,
        },
      },
    }));
  };

  return (
    <div className="space-y-6">
      <PaneHeader
        title="Vendor Requirements"
        subtitle="Configure mandatory compliance documents per trade partner category and customize per-project requirement overrides."
        icon={ShieldCheck}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetDefaults}
              className="gap-1.5 h-9 text-xs"
            >
              <RotateCcw className="size-3.5 text-muted-foreground" />
              <span>Reset Defaults</span>
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              className="gap-1.5 h-9 px-4 text-xs font-semibold shadow-xs"
            >
              <Save className="size-3.5" />
              <span>Save Requirements</span>
            </Button>
          </div>
        }
      />

      {/* Tabs navigation: Trades, Projects, Global Standard */}
      <Tabs value={activeSubTab} onValueChange={(v: any) => setActiveSubTab(v)} className="space-y-4">
        <TabsList className="bg-muted/60 p-1 border border-border/60 rounded-xl">
          <TabsTrigger value="trades" className="text-xs font-medium gap-1.5 rounded-lg">
            <Layers className="size-3.5 text-primary" />
            <span>Per-Trade Requirements</span>
            <Badge variant="secondary" className="text-[10px] py-0 px-1.5 bg-primary/10 text-primary">
              {Object.keys(config.tradeRules).length} Rules
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="projects" className="text-xs font-medium gap-1.5 rounded-lg">
            <Building2 className="size-3.5 text-blue-600 dark:text-blue-400" />
            <span>Per-Project Overrides</span>
            {Object.keys(config.projectOverrides).length > 0 && (
              <Badge variant="secondary" className="text-[10px] py-0 px-1.5 bg-blue-500/15 text-blue-600">
                {Object.keys(config.projectOverrides).length} Active
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="standard" className="text-xs font-medium gap-1.5 rounded-lg">
            <FileCheck2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Standard Documents Catalog</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. PER-TRADE REQUIREMENTS TAB */}
        <TabsContent value="trades" className="space-y-4 mt-0">
          <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-5 items-start">
            {/* Left: Trade selector list */}
            <div className="rounded-xl border border-border bg-card p-3 space-y-2">
              <div className="text-xs font-semibold text-foreground px-1 flex items-center justify-between">
                <span>Select Trade Partner</span>
                <span className="text-[11px] text-muted-foreground">{ALL_COMMON_TRADES.length} Trades</span>
              </div>
              <Input
                value={tradeSearch}
                onChange={(e) => setTradeSearch(e.target.value)}
                placeholder="Search trades…"
                className="h-8 text-xs bg-muted/40"
              />
              <div className="max-h-[460px] overflow-y-auto space-y-1 pr-1">
                {ALL_COMMON_TRADES.filter((t) =>
                  t.toLowerCase().includes(tradeSearch.toLowerCase().trim())
                ).map((trade) => {
                  const hasRule = Boolean(config.tradeRules[trade]);
                  const isSelected = selectedTrade === trade;
                  return (
                    <button
                      key={trade}
                      type="button"
                      onClick={() => setSelectedTrade(trade)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-left transition ${
                        isSelected
                          ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                          : "hover:bg-muted text-foreground"
                      }`}
                    >
                      <span className="truncate">{trade}</span>
                      {hasRule && (
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                            isSelected
                              ? "bg-primary-foreground/20 text-primary-foreground"
                              : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold"
                          }`}
                        >
                          Custom
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Selected Trade Rule Configuration */}
            <SectionCard
              title={`Requirements for ${selectedTrade}`}
              description="Define mandatory compliance documents, licenses, and insurance minimums for vendors in this trade category."
              icon={FileCheck2}
            >
              <div className="space-y-5">
                <div>
                  <Label className="text-xs font-semibold text-foreground mb-2 block">
                    Mandatory Required Documents for this Trade:
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {STANDARD_DOCUMENTS_CATALOG.map((doc) => {
                      const isMandatory = (currentTradeRule.requiredDocCodes || []).includes(doc.code);
                      return (
                        <div
                          key={doc.code}
                          onClick={() => handleToggleTradeDoc(doc.code)}
                          className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                            isMandatory
                              ? "border-primary bg-primary/5 text-foreground shadow-2xs"
                              : "border-border bg-card/60 hover:bg-muted text-muted-foreground"
                          }`}
                        >
                          <div
                            className={`size-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 border ${
                              isMandatory
                                ? "bg-primary text-primary-foreground border-primary"
                                : "border-border bg-background"
                            }`}
                          >
                            {isMandatory && <Check className="size-3.5 stroke-[3]" />}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                              {doc.name}
                              {doc.requiresExpiration && (
                                <Badge variant="outline" className="text-[9px] py-0 px-1 font-mono">
                                  Expiration
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                              {doc.description}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Minimum General Liability Coverage */}
                <div className="p-4 rounded-xl border border-border/80 bg-muted/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-xs font-semibold text-foreground">
                        Minimum COI Coverage Limit
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        Required general liability limit per occurrence for {selectedTrade}.
                      </p>
                    </div>
                    <select
                      aria-label="Minimum COI Coverage Limit"
                      value={currentTradeRule.minimumCoiCoverage || ""}
                      onChange={(e) =>
                        handleSetTradeMinCoverage(
                          e.target.value ? Number(e.target.value) : null
                        )
                      }
                      className="h-8 px-3 rounded-lg border border-border bg-background text-xs font-semibold"
                    >
                      <option value="">No specific minimum</option>
                      <option value="500000">$500,000</option>
                      <option value="1000000">$1,000,000 (Standard)</option>
                      <option value="2000000">$2,000,000 (High Risk)</option>
                      <option value="5000000">$5,000,000 (Major Commercial)</option>
                    </select>
                  </div>
                </div>

                {/* Trade compliance summary note */}
                <div className="p-3.5 rounded-xl border border-blue-500/20 bg-blue-500/5 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
                  <Info className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Automated Evaluation:</span> When any vendor assigned to{" "}
                    <strong>{selectedTrade}</strong> completes self-onboarding or submits documents, Builtraa will automatically verify these{" "}
                    <strong>{(currentTradeRule.requiredDocCodes || []).length} required document(s)</strong>.
                  </div>
                </div>
              </div>
            </SectionCard>
          </div>
        </TabsContent>

        {/* 2. PER-PROJECT OVERRIDES TAB */}
        <TabsContent value="projects" className="space-y-4 mt-0">
          <SectionCard
            title="Per-Project Compliance Overrides"
            description="Specific projects with lender, owner, or municipal requirements can mandate additional insurance coverage or agreements."
            icon={Building2}
          >
            {isLoadingProjects ? (
              <div className="py-8 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 className="size-4 animate-spin text-primary" />
                <span>Loading company projects…</span>
              </div>
            ) : projects.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No active projects found. Create a project first to set per-project document overrides.
              </div>
            ) : (
              <div className="space-y-5">
                {/* Project selector dropdown */}
                <div className="flex items-center gap-3 flex-wrap">
                  <Label className="text-xs font-semibold text-foreground">Select Project:</Label>
                  <select
                    aria-label="Select Project"
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    className="h-9 px-3.5 rounded-lg border border-border bg-card text-xs font-semibold cursor-pointer shadow-2xs"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.address ? `(${p.address})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {currentProjectOverride && (
                  <div className="p-4 rounded-xl border border-border bg-card/60 space-y-4">
                    <div className="border-b border-border/60 pb-3">
                      <div className="font-semibold text-sm text-foreground flex items-center gap-2">
                        <span>Project: {currentProject?.name}</span>
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {currentProject?.address || "Active Project"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Vendors assigned to tasks on this project will be prompted for these additional requirements:
                      </p>
                    </div>

                    <div className="space-y-3">
                      <Label className="text-xs font-semibold text-foreground">
                        Mandate Additional Documents for this Project:
                      </Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {STANDARD_DOCUMENTS_CATALOG.filter(
                          (d) => d.code !== "w9" && d.code !== "coi"
                        ).map((doc) => {
                          const isChecked = (
                            currentProjectOverride.additionalDocCodes || []
                          ).includes(doc.code);
                          return (
                            <div
                              key={doc.code}
                              onClick={() => handleToggleProjectDoc(doc.code)}
                              className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                                isChecked
                                  ? "border-blue-500 bg-blue-500/10 text-foreground shadow-2xs"
                                  : "border-border bg-card hover:bg-muted text-muted-foreground"
                              }`}
                            >
                              <div
                                className={`size-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 border ${
                                  isChecked
                                    ? "bg-blue-600 text-white border-blue-600"
                                    : "border-border bg-background"
                                }`}
                              >
                                {isChecked && <Check className="size-3.5 stroke-[3]" />}
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-xs text-foreground">
                                  {doc.name}
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                                  {doc.description}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg border border-border/60 bg-muted/30 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-foreground">
                          Require Project-Specific Signed Lien Waiver
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Hold disbursements on this project until unconditional lien waiver is signed.
                        </div>
                      </div>
                      <Switch
                        checked={Boolean(currentProjectOverride.requireLienWaiver)}
                        onCheckedChange={(checked) => {
                          if (!selectedProjectId) return;
                          setConfig((prev) => ({
                            ...prev,
                            projectOverrides: {
                              ...prev.projectOverrides,
                              [selectedProjectId]: {
                                ...currentProjectOverride,
                                requireLienWaiver: checked,
                              },
                            },
                          }));
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </SectionCard>
        </TabsContent>

        {/* 3. STANDARD DOCUMENTS CATALOG TAB */}
        <TabsContent value="standard" className="space-y-4 mt-0">
          <SectionCard
            title="Global Standard Documents"
            description="Base set of onboarding documents enabled across the Builtraa company directory."
            icon={FileText}
          >
            <div className="space-y-3">
              {config.defaultDocuments.map((doc) => (
                <div
                  key={doc.code}
                  className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-card/60 gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-xs text-foreground flex items-center gap-2">
                      <span>{doc.name}</span>
                      <Badge variant="outline" className="font-mono text-[10px] py-0 px-1.5 uppercase">
                        {doc.code}
                      </Badge>
                      {doc.requiresExpiration && (
                        <Badge variant="secondary" className="text-[10px] py-0 px-1.5 bg-amber-500/15 text-amber-700 dark:text-amber-300">
                          Tracks Expiry
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{doc.description}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-muted-foreground font-medium">
                      {doc.isMandatory ? "Mandatory for all" : "Optional by default"}
                    </span>
                    <Switch
                      checked={doc.isMandatory}
                      onCheckedChange={(checked) =>
                        handleToggleStandardMandatory(doc.code, checked)
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
