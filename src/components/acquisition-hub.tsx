import { useState, useRef, useEffect, useMemo } from "react";
import { NumericInput } from "@/components/ui/numeric-input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { extractPurchaseContract } from "@/lib/acquisition.functions";
import type { SettlementExtraction } from "@/lib/acquisition.functions";
import { SettlementStatementPanel, type SettlementAllocationSummary } from "@/components/settlement-statement-panel";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Upload, Sparkles, FileText, Loader2, CheckCircle2, Download, Plus, Trash2, ShoppingBag, Timer, Pencil } from "lucide-react";

type Test = { id: string; title: string; done: boolean; service_id?: string | null };

type Acq = {
  id?: string;
  deal_id: string;
  listing_agent: string | null;
  buyer_agent: string | null;
  commission_fees: number | null;
  other_acquisition_costs: number | null;
  lender_name: string | null;
  lender_contact: string | null;
  contract_date: string | null;
  tentative_close_date: string | null;
  actual_close_date: string | null;
  purchase_price: number | null;
  title_company: string | null;
  title_company_contact: string | null;
  status: string | null;
  notes: string | null;
  contract_storage_path: string | null;
  contract_file_name: string | null;
  ai_extraction: unknown;
  ai_extracted_at: string | null;
  feasibility_period_days: number | null;
  feasibility_tests: Test[];
  settlement_storage_path?: string | null;
  settlement_file_name?: string | null;
  settlement_doc_type?: string | null;
  settlement_extraction?: SettlementExtraction | null;
  settlement_allocations?: SettlementAllocationSummary | null;
  settlement_extracted_at?: string | null;
};

type StageService = { id: string; name: string; category: string };

const EMPTY = (dealId: string): Acq => ({
  deal_id: dealId,
  listing_agent: null,
  buyer_agent: null,
  commission_fees: null,
  other_acquisition_costs: null,
  lender_name: null,
  lender_contact: null,
  contract_date: null,
  tentative_close_date: null,
  actual_close_date: null,
  purchase_price: null,
  title_company: null,
  title_company_contact: null,
  status: "draft",
  notes: null,
  contract_storage_path: null,
  contract_file_name: null,
  ai_extraction: null,
  ai_extracted_at: null,
  feasibility_period_days: null,
  feasibility_tests: [],
  settlement_storage_path: null,
  settlement_file_name: null,
  settlement_doc_type: null,
  settlement_extraction: null,
  settlement_allocations: null,
  settlement_extracted_at: null,
});

const STATUS_OPTIONS = ["draft", "negotiating", "under_contract", "in_escrow", "closed", "fell_through"];

// Default DD tests + which service category (if any) fulfills them
const DEFAULT_TESTS: { title: string; serviceCategory?: string }[] = [
  { title: "Environmental test", serviceCategory: "environmental" },
  { title: "Zoning check" },
  { title: "Request zoning letter from city" },
  { title: "Request utility letters" },
  { title: "Confirm plans" },
  { title: "Request boundary survey", serviceCategory: "survey" },
  { title: "Request topographic survey", serviceCategory: "survey" },
];

function uid() {
  return (crypto.randomUUID?.() ?? `t_${Math.random().toString(36).slice(2)}`);
}

export function AcquisitionHub({
  dealId,
  stageServices = [],
  orderedServiceIds = new Set<string>(),
  onOrder,
}: {
  dealId: string;
  stageServices?: StageService[];
  orderedServiceIds?: Set<string>;
  onOrder?: (s: StageService) => void;
}) {
  const qc = useQueryClient();
  const extractFn = useServerFn(extractPurchaseContract);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState<Acq>(EMPTY(dealId));
  const [dirty, setDirty] = useState(false);
  const [newTest, setNewTest] = useState("");
  const [editingTest, setEditingTest] = useState<string | null>(null);

  const { data: acq } = useQuery({
    queryKey: ["deal_acquisition", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_acquisition")
        .select("*")
        .eq("deal_id", dealId)
        .maybeSingle();
      if (error) throw error;
      return (data as Acq | null) ?? null;
    },
  });

  const { data: dealData } = useQuery({
    queryKey: ["deal", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, documents")
        .eq("id", dealId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  type AttachedContractDoc = {
    id: string;
    name: string;
    storage_path: string;
    added_at?: string;
  };

  const contractDocs: AttachedContractDoc[] = useMemo(() => {
    const list: AttachedContractDoc[] = [];
    const seen = new Set<string>();

    if (Array.isArray(dealData?.documents)) {
      for (const d of dealData.documents as any[]) {
        if (
          d &&
          d.storage_path &&
          (d.kind === "purchase_contract" || d.storage_path.includes("/contracts/"))
        ) {
          if (!seen.has(d.storage_path)) {
            seen.add(d.storage_path);
            list.push({
              id: d.id || d.storage_path,
              name: d.name || "Purchase Contract",
              storage_path: d.storage_path,
              added_at: d.added_at,
            });
          }
        }
      }
    }

    if (form.contract_storage_path && !seen.has(form.contract_storage_path)) {
      seen.add(form.contract_storage_path);
      list.unshift({
        id: form.contract_storage_path,
        name: form.contract_file_name || "Purchase Contract",
        storage_path: form.contract_storage_path,
      });
    }

    return list;
  }, [dealData?.documents, form.contract_storage_path, form.contract_file_name]);

  useEffect(() => {
    if (acq) {
      setForm({
        ...EMPTY(dealId),
        ...acq,
        feasibility_tests: Array.isArray(acq.feasibility_tests) ? acq.feasibility_tests : [],
      });
      setDirty(false);
    }
  }, [acq, dealId]);

  // Service lookup by category to attach to default tests
  const serviceByCategory = useMemo(() => {
    const m = new Map<string, StageService>();
    for (const s of stageServices) if (!m.has(s.category)) m.set(s.category, s);
    return m;
  }, [stageServices]);

  // First-time seed of default tests when none exist on the deal
  useEffect(() => {
    if (acq && (!acq.feasibility_tests || acq.feasibility_tests.length === 0)) {
      setForm((f) => ({
        ...f,
        feasibility_tests: DEFAULT_TESTS.map((t) => ({
          id: uid(),
          title: t.title,
          done: false,
          service_id: t.serviceCategory ? serviceByCategory.get(t.serviceCategory)?.id ?? null : null,
        })),
      }));
      setDirty(true);
    }
  }, [acq, serviceByCategory]);

  const set = <K extends keyof Acq>(k: K, v: Acq[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setDirty(true);
  };

  const updateTests = (tests: Test[]) => {
    setForm((f) => ({ ...f, feasibility_tests: tests }));
    setDirty(true);
  };

  const save = async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const payload = { ...form, deal_id: dealId, owner_id: u.user.id };
    if (!payload.id) delete (payload as { id?: string }).id;
    const { error } = await supabase
      .from("deal_acquisition")
      .upsert(payload as never, { onConflict: "deal_id" });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Acquisition saved");
    setDirty(false);
    qc.invalidateQueries({ queryKey: ["deal_acquisition", dealId] });
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
  };

  const handleUploadMultiple = async (files: FileList | File[]) => {
    const fileList = Array.from(files);
    if (fileList.length === 0) return;

    const validFiles = fileList.filter((file) => {
      const isWord =
        file.name.toLowerCase().endsWith(".docx") ||
        file.name.toLowerCase().endsWith(".doc") ||
        file.type.includes("word") ||
        file.type.includes("officedocument");
      const isPdf = file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf");
      return isPdf || isWord;
    });

    if (validFiles.length === 0) {
      toast.error("Upload a PDF or Word document (.docx, .doc)");
      return;
    }

    setUploading(true);
    let successCount = 0;
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Not signed in");

      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        const progressPrefix = validFiles.length > 1 ? `[${i + 1}/${validFiles.length}] ` : "";
        toast.message(`${progressPrefix}Uploading ${file.name}…`);

        const path = `${u.user.id}/${dealId}/contracts/${Date.now()}-${file.name}`;

        let contentType = file.type;
        if (!contentType) {
          if (file.name.toLowerCase().endsWith(".docx")) {
            contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
          } else if (file.name.toLowerCase().endsWith(".doc")) {
            contentType = "application/msword";
          } else {
            contentType = "application/pdf";
          }
        }

        const { error: upErr } = await supabase.storage
          .from("deal-files")
          .upload(path, file, { contentType, upsert: true });
        if (upErr) {
          toast.error(`Could not upload ${file.name}: ${upErr.message}`);
          continue;
        }

        try {
          toast.message(`${progressPrefix}Extracting terms with AI…`);
          await extractFn({ data: { dealId, storagePath: path, fileName: file.name } });
          successCount++;
        } catch (err) {
          console.warn(`Extraction notice on ${file.name}:`, err);
          const { data: curDeal } = await supabase.from("deals").select("documents").eq("id", dealId).maybeSingle();
          const existing = Array.isArray(curDeal?.documents) ? (curDeal.documents as unknown[]) : [];
          const docEntry = {
            id: crypto.randomUUID(),
            name: file.name,
            kind: "purchase_contract",
            storage_path: path,
            bucket: "deal-files",
            added_at: new Date().toISOString(),
          };
          await supabase.from("deals").update({ documents: [...existing, docEntry] as never }).eq("id", dealId);
          successCount++;
        }
      }

      if (successCount > 0) {
        toast.success(
          successCount === 1
            ? "Contract uploaded & AI extracted terms"
            : `${successCount} contract documents uploaded & processed`,
        );
        qc.invalidateQueries({ queryKey: ["deal_acquisition", dealId] });
        qc.invalidateQueries({ queryKey: ["deal", dealId] });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const downloadContract = async (storagePath?: string | null) => {
    const targetPath = storagePath || form.contract_storage_path;
    if (!targetPath) return;
    const { data, error } = await supabase.storage
      .from("deal-files")
      .createSignedUrl(targetPath, 60);
    if (error || !data) {
      toast.error(error?.message || "Could not get download link");
      return;
    }
    window.open(data.signedUrl, "_blank");
  };

  const removeContract = async (doc: AttachedContractDoc) => {
    try {
      if (Array.isArray(dealData?.documents)) {
        const remaining = (dealData.documents as any[]).filter(
          (d) => d.storage_path !== doc.storage_path && d.id !== doc.id
        );
        await supabase.from("deals").update({ documents: remaining as never }).eq("id", dealId);
      }

      if (form.contract_storage_path === doc.storage_path) {
        const remainingDocs = contractDocs.filter((c) => c.storage_path !== doc.storage_path);
        const nextDoc = remainingDocs[0] || null;
        await supabase
          .from("deal_acquisition")
          .update({
            contract_storage_path: nextDoc ? nextDoc.storage_path : null,
            contract_file_name: nextDoc ? nextDoc.name : null,
          })
          .eq("deal_id", dealId);
        setForm((f) => ({
          ...f,
          contract_storage_path: nextDoc ? nextDoc.storage_path : null,
          contract_file_name: nextDoc ? nextDoc.name : null,
        }));
      }

      toast.success(`Removed ${doc.name}`);
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["deal_acquisition", dealId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to remove contract");
    }
  };

  // Countdown
  const fp = useMemo(() => {
    const days = form.feasibility_period_days;
    const start = form.contract_date;
    if (!days || !start) return null;
    const deadline = new Date(start + "T00:00:00");
    deadline.setDate(deadline.getDate() + days);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const remaining = Math.ceil((deadline.getTime() - today.getTime()) / 86_400_000);
    const tone: "red" | "amber" | "green" =
      remaining < 7 ? "red" : remaining <= 14 ? "amber" : "green";

    return { deadline, remaining, tone };
  }, [form.feasibility_period_days, form.contract_date]);

  const closed = (form.status ?? "") === "closed" || !!form.actual_close_date;

  const aiNotable = (form.ai_extraction as { notable_terms?: string[] } | null)?.notable_terms ?? [];

  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/20 overflow-hidden">
      <div className="px-5 py-3 border-b border-border/60 bg-card flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-primary" />
          <h4 className="font-display font-bold text-sm">Contract Tracker</h4>
          {form.ai_extracted_at && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-accent-amber bg-accent-amber/10 px-2 py-0.5 rounded-full">
              <Sparkles className="size-3" /> AI-extracted — please verify
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleUploadMultiple(e.target.files);
              }
            }}
          />
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Upload className="size-3.5 mr-1.5" />}
            {uploading
              ? "Extracting…"
              : contractDocs.length > 0
              ? "Add / Upload Contracts"
              : "Upload Purchase Contract"}
          </Button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* ============ ATTACHED CONTRACT FILES ============ */}
        {contractDocs.length > 0 && (
          <div className="space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center justify-between">
              <span>Attached Contracts & Addenda ({contractDocs.length})</span>
              <span>PDF & Word</span>
            </div>
            <div className="space-y-1.5">
              {contractDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center gap-2 text-xs bg-card border border-border rounded-lg px-3 py-2 group hover:border-primary/40 transition"
                >
                  <FileText className="size-3.5 text-primary shrink-0" />
                  <span className="flex-1 truncate font-mono">{doc.name}</span>
                  <button
                    onClick={() => downloadContract(doc.storage_path)}
                    className="text-primary hover:underline inline-flex items-center gap-1 text-xs"
                  >
                    <Download className="size-3" /> Download
                  </button>
                  <button
                    onClick={() => removeContract(doc)}
                    className="text-muted-foreground hover:text-destructive p-1 rounded transition opacity-60 hover:opacity-100"
                    title="Remove file"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ============ FEASIBILITY PERIOD TRACKER ============ */}
        <FeasibilityTracker
          contractDate={form.contract_date}
          days={form.feasibility_period_days}
          onChangeContractDate={(v) => set("contract_date", v)}
          onChangeDays={(v) => set("feasibility_period_days", v)}
          fp={fp}
        />

        {/* ============ FEASIBILITY TESTS CHECKLIST ============ */}
        <div className="rounded-lg border border-border bg-card">
          <div className="px-4 py-2.5 border-b border-border/60 flex items-center justify-between">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Feasibility-Period Tests
            </div>
            <div className="text-[10px] font-mono text-muted-foreground">
              {form.feasibility_tests.filter((t) => t.done).length} / {form.feasibility_tests.length} done
            </div>
          </div>
          <ul className="divide-y divide-border/60">
            {form.feasibility_tests.map((t) => {
              const svc = t.service_id ? stageServices.find((s) => s.id === t.service_id) : null;
              const ordered = svc ? orderedServiceIds.has(svc.id) : false;
              return (
                <li key={t.id} className="px-4 py-2.5 flex items-center gap-3 group">
                  <button
                    onClick={() => updateTests(form.feasibility_tests.map((x) => x.id === t.id ? { ...x, done: !x.done } : x))}
                    className="shrink-0"
                  >
                    {t.done ? (
                      <CheckCircle2 className="size-4 text-emerald-500" />
                    ) : (
                      <div className="size-4 rounded-full border-2 border-muted-foreground/30" />
                    )}
                  </button>
                  {editingTest === t.id ? (
                    <input
                      autoFocus
                      defaultValue={t.title}
                      onBlur={(e) => {
                        updateTests(form.feasibility_tests.map((x) => x.id === t.id ? { ...x, title: e.target.value } : x));
                        setEditingTest(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        if (e.key === "Escape") setEditingTest(null);
                      }}
                      className="flex-1 h-7 rounded border border-input bg-background px-2 text-sm"
                    />
                  ) : (
                    <button
                      onClick={() => setEditingTest(t.id)}
                      className={`flex-1 text-left text-sm ${t.done ? "line-through text-muted-foreground" : "text-foreground"}`}
                    >
                      {t.title}
                    </button>
                  )}
                  {svc && onOrder && (
                    <button
                      onClick={() => onOrder(svc)}
                      className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded-full border transition ${
                        ordered
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
                          : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
                      }`}
                      title={`Order: ${svc.name}`}
                    >
                      <ShoppingBag className="size-3" />
                      {ordered ? "Ordered" : `Order ${svc.name}`}
                    </button>
                  )}
                  <button
                    onClick={() => setEditingTest(t.id)}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground transition"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    onClick={() => updateTests(form.feasibility_tests.filter((x) => x.id !== t.id))}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="px-4 py-2.5 border-t border-border/60 flex gap-2">
            <input
              value={newTest}
              onChange={(e) => setNewTest(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTest.trim()) {
                  updateTests([...form.feasibility_tests, { id: uid(), title: newTest.trim(), done: false }]);
                  setNewTest("");
                }
              }}
              placeholder="Add a test or DD task…"
              className="flex-1 h-8 rounded-md border border-input bg-background px-2.5 text-sm"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!newTest.trim()}
              onClick={() => {
                updateTests([...form.feasibility_tests, { id: uid(), title: newTest.trim(), done: false }]);
                setNewTest("");
              }}
            >
              <Plus className="size-3.5 mr-1" /> Add
            </Button>
          </div>
        </div>

        {/* ============ FINAL CLOSING STATEMENT (ALTA / HUD) ============ */}
        <SettlementStatementPanel
          dealId={dealId}
          required={closed}
          storagePath={acq?.settlement_storage_path ?? null}
          fileName={acq?.settlement_file_name ?? null}
          docType={acq?.settlement_doc_type ?? null}
          extractedAt={acq?.settlement_extracted_at ?? null}
          extraction={(acq?.settlement_extraction as SettlementExtraction | null) ?? null}
          allocations={(acq?.settlement_allocations as SettlementAllocationSummary | null) ?? null}
        />

        <Section title="Deal Terms">
          <Field label="Purchase Price ($)" type="number" value={form.purchase_price} onChange={(v) => set("purchase_price", v as number | null)} />
          <Field label="Contract Date" type="date" value={form.contract_date} onChange={(v) => set("contract_date", v as string | null)} />
          <Field label="Tentative Close" type="date" value={form.tentative_close_date} onChange={(v) => set("tentative_close_date", v as string | null)} />
          <Field label="Actual Close" type="date" value={form.actual_close_date} onChange={(v) => set("actual_close_date", v as string | null)} />
          <Field label="Commission / Transaction Fees ($)" type="number" value={form.commission_fees} onChange={(v) => set("commission_fees", v as number | null)} />
          <Field label="Other Acquisition Costs ($)" type="number" value={form.other_acquisition_costs} onChange={(v) => set("other_acquisition_costs", v as number | null)} />
        </Section>

        <Section title="Agents">
          <Field label="Listing Agent" value={form.listing_agent} onChange={(v) => set("listing_agent", v as string | null)} />
          <Field label="Buyer Agent" value={form.buyer_agent} onChange={(v) => set("buyer_agent", v as string | null)} />
        </Section>

        <Section title="Lender">
          <Field label="Lender Name" value={form.lender_name} onChange={(v) => set("lender_name", v as string | null)} />
          <Field label="Lender Contact" value={form.lender_contact} onChange={(v) => set("lender_contact", v as string | null)} />
        </Section>

        <Section title="Title">
          <Field label="Title Company" value={form.title_company} onChange={(v) => set("title_company", v as string | null)} />
          <Field label="Title Company Contact" value={form.title_company_contact} onChange={(v) => set("title_company_contact", v as string | null)} />
        </Section>

        <div>
          <Label>Status</Label>
          <select
            value={form.status ?? "draft"}
            onChange={(e) => set("status", e.target.value)}
            className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm capitalize"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
            ))}
          </select>
        </div>

        <div>
          <Label>Notes / Status Log</Label>
          <textarea
            value={form.notes ?? ""}
            onChange={(e) => set("notes", e.target.value)}
            rows={5}
            placeholder="Free-text log: title issues, lender updates, walk-throughs, addenda…"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono leading-relaxed"
          />
        </div>

        {aiNotable.length > 0 && (
          <div className="rounded-lg border border-accent-amber/30 bg-accent-amber/5 p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-accent-amber mb-2">
              <Sparkles className="size-3" /> AI — Notable Terms
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-foreground/80">
              {aiNotable.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
          {!dirty && form.id && (
            <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
              <CheckCircle2 className="size-3.5 text-emerald-500" /> Saved
            </span>
          )}
          <Button size="sm" onClick={save} disabled={!dirty}>Save Acquisition</Button>
        </div>
      </div>
    </div>
  );
}

function FeasibilityTracker({
  contractDate,
  days,
  onChangeContractDate,
  onChangeDays,
  fp,
}: {
  contractDate: string | null;
  days: number | null;
  onChangeContractDate: (v: string | null) => void;
  onChangeDays: (v: number | null) => void;
  fp: { deadline: Date; remaining: number; tone: "red" | "amber" | "green" } | null;
}) {
  const toneClasses =
    fp?.tone === "red"
      ? "from-red-500/15 to-red-500/5 border-red-500/40 text-red-600"
      : fp?.tone === "amber"
      ? "from-accent-amber/20 to-accent-amber/5 border-accent-amber/40 text-accent-amber"
      : fp?.tone === "green"
      ? "from-emerald-500/15 to-emerald-500/5 border-emerald-500/40 text-emerald-600"
      : "from-muted to-muted/30 border-border text-muted-foreground";

  return (
    <div className={`rounded-xl border bg-gradient-to-br p-4 ${toneClasses}`}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Timer className="size-5" />
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest opacity-80">Feasibility Period</div>
            {fp ? (
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="font-display font-bold text-3xl leading-none">
                  {fp.remaining > 0 ? fp.remaining : 0}
                </span>
                <span className="text-xs font-mono uppercase tracking-wider">
                  {fp.remaining < 0 ? `expired ${Math.abs(fp.remaining)}d ago` : "days remaining"}
                </span>
              </div>
            ) : (
              <div className="mt-0.5 text-sm">Set contract date + DD period to start the countdown.</div>
            )}
            {fp && (
              <div className="text-[11px] font-mono mt-1 opacity-90">
                Deadline: <span className="font-bold">{fp.deadline.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <label className="block">
            <div className="text-[10px] font-mono uppercase tracking-widest opacity-80 mb-1">Contract Date</div>
            <input
              type="date"
              value={contractDate ?? ""}
              onChange={(e) => onChangeContractDate(e.target.value || null)}
              className="h-8 rounded-md border border-input bg-background/80 px-2 text-sm text-foreground"
            />
          </label>
          <label className="block">
            <div className="text-[10px] font-mono uppercase tracking-widest opacity-80 mb-1">DD Days</div>
            <input
              type="number"
              min={0}
              value={days ?? ""}
              onChange={(e) => onChangeDays(e.target.value === "" ? null : Number(e.target.value))}
              className="h-8 w-20 rounded-md border border-input bg-background/80 px-2 text-sm text-foreground"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">{title}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1.5">{children}</div>;
}

function Field({
  label,
  value,
  type = "text",
  onChange,
}: {
  label: string;
  value: string | number | null;
  type?: "text" | "number" | "date";
  onChange: (v: string | number | null) => void;
}) {
  return (
    <label className="block">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1.5">{label}</div>
      {type === "number" ? (
        <NumericInput
          value={value == null ? "" : String(value)}
          onCommit={(plain: string) => onChange(plain === "" ? null : Number(plain))}
          className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm tabular-nums"
        />
      ) : (
        <input
          type={type}
          value={value == null ? "" : String(value)}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") return onChange(null);
            onChange(raw);
          }}
          className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
        />
      )}
    </label>
  );
}
