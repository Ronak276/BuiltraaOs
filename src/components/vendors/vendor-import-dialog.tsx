import { useState, useEffect, useMemo } from "react";
import * as XLSX from "xlsx";
import {
  FileSpreadsheet,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Upload,
  Loader2,
  X,
  Search,
  Filter,
  Check,
  Building2,
  Phone,
  Mail,
  User,
  MapPin,
  RefreshCw,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { CompanyVendor } from "@/hooks/use-company-vendors";

export interface ParsedVendorRow {
  id: string; // temp unique client id
  name: string;
  category: string;
  legal_name?: string;
  dba?: string;
  ein?: string;
  contact_name: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  license_number: string;
  license_expiration_date: string;
  coi_expiration_date: string;
  deposit_pct: number | null;
  net_days: number | null;
  payment_terms: string;
  isDuplicate: boolean;
  duplicateReasons: string[];
  matchedVendor?: CompanyVendor;
  isInvalid?: boolean;
  invalidReasons?: string[];
  selected: boolean;
}

interface VendorImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: File | null;
  existingVendors: CompanyVendor[];
  onSuccess: () => Promise<void>;
  onCreateVendor: (vendor: Partial<CompanyVendor> & { name: string }) => Promise<any>;
  onUpdateVendor?: (id: string, patch: Partial<CompanyVendor>) => Promise<any>;
}

export function VendorImportDialog({
  open,
  onOpenChange,
  file,
  existingVendors,
  onSuccess,
  onCreateVendor,
  onUpdateVendor,
}: VendorImportDialogProps) {
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [rows, setRows] = useState<ParsedVendorRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<"all" | "new" | "duplicates" | "invalid">("all");
  const [duplicateStrategy, setDuplicateStrategy] = useState<"skip" | "update" | "all">("skip");
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [importDoneSummary, setImportDoneSummary] = useState<{
    imported: number;
    updated: number;
    skipped: number;
  } | null>(null);

  // Parse Excel file when opened or file changes
  useEffect(() => {
    if (!open || !file) {
      setRows([]);
      setParseError(null);
      setImportDoneSummary(null);
      setIsImporting(false);
      setSearchQuery("");
      setFilterTab("all");
      return;
    }

    let isMounted = true;
    setIsParsing(true);
    setParseError(null);
    setImportDoneSummary(null);

    const parseSpreadsheet = async () => {
      try {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: "array" });
        const firstSheetName = wb.SheetNames[0];
        if (!firstSheetName) {
          throw new Error("The selected spreadsheet contains no sheets.");
        }

        const ws = wb.Sheets[firstSheetName];
        const rawRows: Record<string, any>[] = XLSX.utils.sheet_to_json(ws, { defval: "" });

        if (rawRows.length === 0) {
          throw new Error("Spreadsheet contains no data rows to import.");
        }

        const normalizeKey = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");

        // Build quick lookup for existing vendors
        const phoneLookup = new Map<string, CompanyVendor>();
        const emailLookup = new Map<string, CompanyVendor>();
        const nameLookup = new Map<string, CompanyVendor>();
        const einLookup = new Map<string, CompanyVendor>();

        for (const v of existingVendors) {
          const rawPhone = (v.phone || "").replace(/\D/g, "");
          const cleanPhone = rawPhone.length >= 10 ? rawPhone.slice(-10) : "";
          if (cleanPhone && !phoneLookup.has(cleanPhone)) {
            phoneLookup.set(cleanPhone, v);
          }
          const cleanEmail = (v.email || "").trim().toLowerCase();
          if (cleanEmail && !emailLookup.has(cleanEmail)) {
            emailLookup.set(cleanEmail, v);
          }
          const cleanName = (v.name || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
          if (cleanName && !nameLookup.has(cleanName)) {
            nameLookup.set(cleanName, v);
          }
          const rawEin = (v.ein || "").replace(/\D/g, "");
          if (rawEin && !einLookup.has(rawEin)) {
            einLookup.set(rawEin, v);
          }
        }

        // Track intra-file occurrences as well
        const seenPhonesInFile = new Map<string, number>();
        const seenEmailsInFile = new Map<string, number>();
        const seenEinsInFile = new Map<string, number>();

        const parsedList: ParsedVendorRow[] = [];

        for (let i = 0; i < rawRows.length; i++) {
          const raw = rawRows[i];
          const rowNorm: Record<string, any> = {};
          for (const [k, v] of Object.entries(raw)) {
            rowNorm[normalizeKey(k)] = v;
          }

          const name = (
            rowNorm["vendorname"] ||
            rowNorm["name"] ||
            rowNorm["companyname"] ||
            rowNorm["vendor"] ||
            rowNorm["company"] ||
            ""
          ).toString().trim();

          const invalidReasons: string[] = [];
          if (!name) {
            invalidReasons.push("Missing required vendor/company name");
          }

          const category = (
            rowNorm["tradecategory"] ||
            rowNorm["category"] ||
            rowNorm["trade"] ||
            "general"
          ).toString().trim();

          const contactName = (
            rowNorm["primarycontact"] ||
            rowNorm["contactname"] ||
            rowNorm["contact"] ||
            ""
          ).toString().trim();

          const legalName = (
            rowNorm["legalname"] ||
            rowNorm["legalentityname"] ||
            rowNorm["legalentity"] ||
            ""
          ).toString().trim();

          const dba = (
            rowNorm["dba"] ||
            rowNorm["doingbusinessas"] ||
            ""
          ).toString().trim();

          const rawEinVal = (
            rowNorm["eintaxid"] ||
            rowNorm["ein"] ||
            rowNorm["taxid"] ||
            rowNorm["federalein"] ||
            rowNorm["federaltaxid"] ||
            rowNorm["einnumber"] ||
            rowNorm["taxidnumber"] ||
            ""
          ).toString().trim();

          const phone = (rowNorm["phone"] || rowNorm["phonenumber"] || "").toString().trim();
          const email = (rowNorm["email"] || rowNorm["emailaddress"] || "").toString().trim();

          // Validate email format if provided
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            invalidReasons.push(`Invalid email format: "${email}"`);
          }

          // VM-06: Validate EIN format if provided (standard US EIN: XX-XXXXXXX or 9 digits)
          let formattedEin = rawEinVal;
          if (rawEinVal) {
            const cleanEinDigits = rawEinVal.replace(/\D/g, "");
            // Valid EIN must have exactly 9 digits and match XX-XXXXXXX or 9 digits
            if (cleanEinDigits.length !== 9 || (!/^\d{2}-\d{7}$/.test(rawEinVal) && !/^\d{9}$/.test(rawEinVal))) {
              invalidReasons.push(`Invalid EIN format: "${rawEinVal}" (expected XX-XXXXXXX or 9 digits)`);
            } else if (/^\d{9}$/.test(rawEinVal)) {
              formattedEin = `${rawEinVal.slice(0, 2)}-${rawEinVal.slice(2)}`;
            }
          }

          const isInvalid = invalidReasons.length > 0;
          const city = (rowNorm["city"] || "").toString().trim();
          const state = (rowNorm["state"] || "").toString().trim();
          const licenseNumber = (
            rowNorm["contractorlicense"] ||
            rowNorm["licensenumber"] ||
            rowNorm["license"] ||
            ""
          ).toString().trim();

          const licExp = (
            rowNorm["licenseexpirationyyyymmdd"] ||
            rowNorm["licenseexpiration"] ||
            rowNorm["licexpiration"] ||
            ""
          ).toString().trim();

          const coiExp = (
            rowNorm["coiexpirationyyyymmdd"] ||
            rowNorm["coiexpiration"] ||
            rowNorm["insuranceexpiration"] ||
            ""
          ).toString().trim();

          const rawDeposit = rowNorm["deposit"] || rowNorm["depositpct"] || "";
          const depositPct = rawDeposit !== "" ? Number(rawDeposit) : null;

          const rawNetDays = rowNorm["netdays"] || rowNorm["termsdays"] || "";
          const netDays = rawNetDays !== "" ? Number(rawNetDays) : null;

          const paymentTerms = (
            rowNorm["paymentterms"] ||
            (netDays != null ? `Net ${netDays}` : "")
          ).toString().trim();

          // Check duplicates against existing database
          const duplicateReasons: string[] = [];
          let matchedVendor: CompanyVendor | undefined = undefined;

          const rawPhoneDigits = phone.replace(/\D/g, "");
          const cleanPhone = rawPhoneDigits.length >= 10 ? rawPhoneDigits.slice(-10) : "";
          const cleanEmail = email.toLowerCase().trim();
          const cleanName = name.toLowerCase().replace(/[^a-z0-9]/g, "");

          if (cleanPhone && phoneLookup.has(cleanPhone)) {
            const match = phoneLookup.get(cleanPhone)!;
            matchedVendor = match;
            duplicateReasons.push(`Phone matches existing: "${match.name}" (${phone})`);
          }

          if (cleanEmail && emailLookup.has(cleanEmail)) {
            const match = emailLookup.get(cleanEmail)!;
            matchedVendor = matchedVendor || match;
            duplicateReasons.push(`Email matches existing: "${match.name}" (${email})`);
          }

          if (cleanName && nameLookup.has(cleanName) && !matchedVendor) {
            const match = nameLookup.get(cleanName)!;
            matchedVendor = match;
            duplicateReasons.push(`Name matches existing: "${match.name}"`);
          }

          // Check duplicate EIN against existing directory
          const cleanEinDigits = rawEinVal.replace(/\D/g, "");
          if (cleanEinDigits.length === 9 && einLookup.has(cleanEinDigits)) {
            const match = einLookup.get(cleanEinDigits)!;
            matchedVendor = matchedVendor || match;
            duplicateReasons.push(`EIN matches existing: "${match.name}" (${formattedEin})`);
          }

          // Check intra-file duplicate
          if (cleanPhone) {
            const count = seenPhonesInFile.get(cleanPhone) || 0;
            if (count > 0) {
              duplicateReasons.push(`Repeated phone number in this file (${count + 1}x)`);
            }
            seenPhonesInFile.set(cleanPhone, count + 1);
          }
          if (cleanEmail) {
            const count = seenEmailsInFile.get(cleanEmail) || 0;
            if (count > 0) {
              duplicateReasons.push(`Repeated email in this file (${count + 1}x)`);
            }
            seenEmailsInFile.set(cleanEmail, count + 1);
          }
          if (cleanEinDigits.length === 9) {
            const count = seenEinsInFile.get(cleanEinDigits) || 0;
            if (count > 0) {
              duplicateReasons.push(`Repeated EIN in this file (${count + 1}x)`);
            }
            seenEinsInFile.set(cleanEinDigits, count + 1);
          }

          const isDuplicate = duplicateReasons.length > 0;

          parsedList.push({
            id: `row-${i}-${crypto.randomUUID().slice(0, 6)}`,
            name: name || "— (Missing Name)",
            category: category || "general",
            legal_name: legalName || undefined,
            dba: dba || undefined,
            ein: formattedEin || undefined,
            contact_name: contactName,
            phone,
            email,
            city,
            state,
            license_number: licenseNumber,
            license_expiration_date: licExp,
            coi_expiration_date: coiExp,
            deposit_pct: Number.isFinite(depositPct) ? depositPct : null,
            net_days: Number.isFinite(netDays) ? netDays : null,
            payment_terms: paymentTerms || (netDays != null ? `Net ${netDays}` : ""),
            isDuplicate,
            duplicateReasons,
            matchedVendor,
            isInvalid,
            invalidReasons,
            selected: !isInvalid,
          });
        }

        if (isMounted) {
          if (parsedList.length === 0) {
            setParseError("Could not find any valid vendor rows with names in this spreadsheet.");
          } else {
            setRows(parsedList);
          }
          setIsParsing(false);
        }
      } catch (err) {
        if (isMounted) {
          setIsParsing(false);
          setParseError(err instanceof Error ? err.message : "Failed to parse file");
        }
      }
    };

    void parseSpreadsheet();

    return () => {
      isMounted = false;
    };
  }, [open, file, existingVendors]);

  // Derived metrics
  const totalCount = rows.length;
  const invalidCount = useMemo(() => rows.filter((r) => r.isInvalid).length, [rows]);
  const duplicateCount = useMemo(() => rows.filter((r) => r.isDuplicate && !r.isInvalid).length, [rows]);
  const newCount = useMemo(() => rows.filter((r) => !r.isDuplicate && !r.isInvalid).length, [rows]);

  // Actual number of rows that will be imported/updated based on user selection & duplicate strategy
  const actionableSelectedRows = useMemo(() => {
    return rows.filter((r) => {
      if (!r.selected || r.isInvalid) return false;
      if (r.isDuplicate && duplicateStrategy === "skip") return false;
      return true;
    });
  }, [rows, duplicateStrategy]);

  // Filtered rows for table preview
  const displayRows = useMemo(() => {
    return rows.filter((row) => {
      if (filterTab === "new" && (row.isDuplicate || row.isInvalid)) return false;
      if (filterTab === "duplicates" && (!row.isDuplicate || row.isInvalid)) return false;
      if (filterTab === "invalid" && !row.isInvalid) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const combined = [
          row.name,
          row.category,
          row.contact_name,
          row.phone,
          row.email,
          row.city,
          row.state,
          ...row.duplicateReasons,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!combined.includes(q)) return false;
      }

      return true;
    });
  }, [rows, filterTab, searchQuery]);

  const toggleSelectRow = (id: string) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, selected: !r.selected } : r)),
    );
  };

  const toggleSelectAll = (select: boolean) => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: select })));
  };

  // Execution: import selected vendors
  const handleStartImport = async () => {
    const selectedRows = rows.filter((r) => r.selected);
    if (selectedRows.length === 0) {
      toast.error("Please select at least one vendor row to import.");
      return;
    }

    setIsImporting(true);
    setImportProgress({ current: 0, total: selectedRows.length });

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    try {
      // Process in batches of 4
      const BATCH_SIZE = 4;
      for (let i = 0; i < selectedRows.length; i += BATCH_SIZE) {
        const batch = selectedRows.slice(i, i + BATCH_SIZE);

        await Promise.all(
          batch.map(async (row) => {
            try {
              if (row.isInvalid) {
                skippedCount++;
                return;
              }

              if (row.isDuplicate) {
                if (duplicateStrategy === "skip") {
                  skippedCount++;
                  return;
                }

                if (duplicateStrategy === "update" && row.matchedVendor && onUpdateVendor) {
                  const patch: Partial<CompanyVendor> = {
                    category: row.category || row.matchedVendor.category,
                    contact_name: row.contact_name || row.matchedVendor.contact_name,
                    phone: row.phone || row.matchedVendor.phone,
                    email: row.email || row.matchedVendor.email,
                    city: row.city || row.matchedVendor.city,
                    state: row.state || row.matchedVendor.state,
                    legal_name: row.legal_name || row.matchedVendor.legal_name,
                    dba: row.dba || row.matchedVendor.dba,
                    ein: row.ein || row.matchedVendor.ein,
                    license_number: row.license_number || row.matchedVendor.license_number,
                    license_expiration_date:
                      row.license_expiration_date || row.matchedVendor.license_expiration_date,
                    coi_expiration_date:
                      row.coi_expiration_date || row.matchedVendor.coi_expiration_date,
                    deposit_pct:
                      row.deposit_pct != null ? row.deposit_pct : row.matchedVendor.deposit_pct,
                    net_days: row.net_days != null ? row.net_days : row.matchedVendor.net_days,
                    payment_terms:
                      row.payment_terms || row.matchedVendor.payment_terms || null,
                  };
                  await onUpdateVendor(row.matchedVendor.id, patch);
                  updatedCount++;
                  return;
                }
              }

              // Default: Create new vendor
              await onCreateVendor({
                name: row.name,
                category: row.category || "general",
                legal_name: row.legal_name || null,
                dba: row.dba || null,
                ein: row.ein || null,
                contact_name: row.contact_name || null,
                phone: row.phone || null,
                email: row.email || null,
                city: row.city || null,
                state: row.state || null,
                license_number: row.license_number || null,
                license_expiration_date: row.license_expiration_date || null,
                coi_expiration_date: row.coi_expiration_date || null,
                deposit_pct: row.deposit_pct,
                net_days: row.net_days,
                payment_terms: row.payment_terms || null,
                is_active: true,
              });
              importedCount++;
            } catch (err) {
              console.error("[VendorImportDialog] Error saving row:", row.name, err);
            }
          }),
        );

        setImportProgress({
          current: Math.min(i + batch.length, selectedRows.length),
          total: selectedRows.length,
        });
      }

      await onSuccess();

      toast.success(
        `🎉 Import complete! ${importedCount} vendor(s) added, ${updatedCount} updated, ${skippedCount} skipped.`,
        { duration: 4000 },
      );

      // Auto-close dialog so user immediately sees their refreshed vendor directory
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed during vendor import");
    } finally {
      setIsImporting(false);
    }
  };

  const progressPercent =
    importProgress.total > 0
      ? Math.round((importProgress.current / importProgress.total) * 100)
      : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isImporting) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 gap-0 overflow-hidden sm:rounded-2xl border-border bg-card">
        {/* Header */}
        <DialogHeader className="p-5 pb-4 border-b border-border bg-muted/20">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                <FileSpreadsheet className="size-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold flex items-center gap-2">
                  Import Vendor Directory
                  {file && (
                    <Badge variant="outline" className="text-xs font-normal font-mono py-0 px-2 bg-background">
                      {file.name}
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Review spreadsheet rows, detect duplicate phone numbers &amp; emails, and import into your company directory.
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Loading parsing state */}
          {isParsing && (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="size-8 animate-spin text-primary mx-auto" />
              <p className="text-sm font-medium text-foreground">Analyzing spreadsheet and scanning for duplicates…</p>
              <p className="text-xs text-muted-foreground">Checking contact numbers, email addresses, and names against existing directory.</p>
            </div>
          )}

          {/* Parse error */}
          {!isParsing && parseError && (
            <div className="p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-sm flex items-start gap-3">
              <AlertTriangle className="size-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Unable to import spreadsheet</p>
                <p className="text-xs mt-1 opacity-90">{parseError}</p>
              </div>
            </div>
          )}

          {/* Import Complete Success Screen */}
          {importDoneSummary && (
            <div className="py-8 text-center space-y-4">
              <div className="size-16 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center mx-auto">
                <CheckCircle2 className="size-9" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-foreground">Import Completed Successfully!</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Your vendor directory has been updated and refreshed in real-time.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 max-w-md mx-auto pt-2">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center">
                  <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    {importDoneSummary.imported}
                  </div>
                  <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">New Vendors Added</div>
                </div>

                <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-center">
                  <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                    {importDoneSummary.updated}
                  </div>
                  <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300">Existing Updated</div>
                </div>

                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-center">
                  <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                    {importDoneSummary.skipped}
                  </div>
                  <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">Duplicates Skipped</div>
                </div>
              </div>

              <div className="pt-4">
                <Button onClick={() => onOpenChange(false)} className="rounded-full px-6">
                  Done &amp; View Directory
                </Button>
              </div>
            </div>
          )}

          {/* Active Rows Preview & Strategy Form */}
          {!isParsing && !parseError && !importDoneSummary && rows.length > 0 && (
            <>
              {/* Metric summary badges */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-border bg-card/60 flex items-center justify-between shadow-2xs">
                  <div>
                    <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                      Total in File
                    </span>
                    <p className="text-xl font-bold text-foreground mt-0.5">{totalCount}</p>
                  </div>
                  <div className="p-2 rounded-lg bg-muted text-muted-foreground">
                    <FileSpreadsheet className="size-4" />
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 flex items-center justify-between shadow-2xs">
                  <div>
                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                      Ready to Import (New)
                    </span>
                    <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{newCount}</p>
                  </div>
                  <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="size-4" />
                  </div>
                </div>

                <div className={cn(
                  "p-3 rounded-xl border flex items-center justify-between shadow-2xs transition-colors",
                  duplicateCount > 0
                    ? "border-amber-500/40 bg-amber-500/10"
                    : "border-border bg-card/60 opacity-60"
                )}>
                  <div>
                    <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                      Duplicates
                    </span>
                    <p className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">{duplicateCount}</p>
                  </div>
                  <div className="p-2 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="size-4" />
                  </div>
                </div>

                <div className={cn(
                  "p-3 rounded-xl border flex items-center justify-between shadow-2xs transition-colors",
                  invalidCount > 0
                    ? "border-rose-500/40 bg-rose-500/10"
                    : "border-border bg-card/60 opacity-60"
                )}>
                  <div>
                    <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400 uppercase tracking-wider">
                      Invalid Rows
                    </span>
                    <p className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-0.5">{invalidCount}</p>
                  </div>
                  <div className="p-2 rounded-lg bg-rose-500/20 text-rose-600 dark:text-rose-400">
                    <AlertCircle className="size-4" />
                  </div>
                </div>
              </div>

              {/* Deduplication Strategy Selection Card */}
              {duplicateCount > 0 && (
                <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      {duplicateCount} duplicate vendor(s) found in existing directory:
                    </span>
                  </div>

                  <RadioGroup
                    value={duplicateStrategy}
                    onValueChange={(val: any) => setDuplicateStrategy(val)}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs"
                    disabled={isImporting}
                  >
                    <Label
                      htmlFor="strat-skip"
                      className={cn(
                        "flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors",
                        duplicateStrategy === "skip"
                          ? "border-amber-500 bg-amber-500/10 text-foreground font-medium shadow-2xs"
                          : "border-border bg-card hover:bg-muted/40 text-muted-foreground",
                      )}
                    >
                      <RadioGroupItem value="skip" id="strat-skip" className="mt-0.5" />
                      <div>
                        <div className="font-semibold text-foreground flex items-center gap-1.5">
                          Skip Duplicates
                          <Badge variant="secondary" className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            Recommended
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                          Only insert new vendors; ignore rows matching existing phone/email.
                        </p>
                      </div>
                    </Label>

                    <Label
                      htmlFor="strat-update"
                      className={cn(
                        "flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors",
                        duplicateStrategy === "update"
                          ? "border-blue-500 bg-blue-500/10 text-foreground font-medium shadow-2xs"
                          : "border-border bg-card hover:bg-muted/40 text-muted-foreground",
                      )}
                    >
                      <RadioGroupItem value="update" id="strat-update" className="mt-0.5" />
                      <div>
                        <div className="font-semibold text-foreground">Update Existing</div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                          Overwrite matching existing vendor details with spreadsheet data.
                        </p>
                      </div>
                    </Label>

                    <Label
                      htmlFor="strat-all"
                      className={cn(
                        "flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors",
                        duplicateStrategy === "all"
                          ? "border-rose-500 bg-rose-500/10 text-foreground font-medium shadow-2xs"
                          : "border-border bg-card hover:bg-muted/40 text-muted-foreground",
                      )}
                    >
                      <RadioGroupItem value="all" id="strat-all" className="mt-0.5" />
                      <div>
                        <div className="font-semibold text-foreground">Import All Anyway</div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                          Create duplicate vendor entries regardless of existing contact info.
                        </p>
                      </div>
                    </Label>
                  </RadioGroup>
                </div>
              )}

              {/* Real-time Import Progress Bar */}
              {isImporting && (
                <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="flex items-center gap-2 text-primary font-semibold">
                      <Loader2 className="size-4 animate-spin" />
                      Importing vendors... ({importProgress.current} of {importProgress.total})
                    </span>
                    <span className="text-muted-foreground font-mono">{progressPercent}%</span>
                  </div>
                  <Progress value={progressPercent} className="h-2" />
                  <p className="text-[11px] text-muted-foreground">
                    Please keep this window open while contacts and compliance terms are being synchronized.
                  </p>
                </div>
              )}

              {/* Table Controls (Search, Filters, Selection) */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1 text-xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setFilterTab("all")}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-medium transition-colors",
                      filterTab === "all"
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground",
                    )}
                  >
                    All ({totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab("new")}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-medium transition-colors",
                      filterTab === "new"
                        ? "bg-emerald-600 text-white shadow-2xs"
                        : "bg-muted text-muted-foreground hover:text-foreground",
                    )}
                  >
                    New Only ({newCount})
                  </button>
                  {duplicateCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterTab("duplicates")}
                      className={cn(
                        "px-2.5 py-1 rounded-lg font-medium transition-colors",
                        filterTab === "duplicates"
                          ? "bg-amber-600 text-white shadow-2xs"
                          : "bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20",
                      )}
                    >
                      Duplicates ({duplicateCount})
                    </button>
                  )}
                  {invalidCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterTab("invalid")}
                      className={cn(
                        "px-2.5 py-1 rounded-lg font-medium transition-colors",
                        filterTab === "invalid"
                          ? "bg-rose-600 text-white shadow-2xs"
                          : "bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-500/20",
                      )}
                    >
                      Invalid ({invalidCount})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter rows…"
                      className="h-8 pl-8 pr-2 text-xs w-44 rounded-lg bg-background"
                    />
                  </div>

                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(true)}
                      className="hover:text-foreground hover:underline px-1"
                    >
                      Select All
                    </button>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(false)}
                      className="hover:text-foreground hover:underline px-1"
                    >
                      None
                    </button>
                  </div>
                </div>
              </div>

              {/* Preview Table */}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="max-h-[320px] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 z-10 border-b border-border">
                      <tr>
                        <th className="w-10 px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={rows.length > 0 && rows.every((r) => r.selected)}
                            onChange={(e) => toggleSelectAll(e.target.checked)}
                            className="rounded border-input text-primary cursor-pointer"
                          />
                        </th>
                        <th className="px-3 py-2 text-left">Vendor Name</th>
                        <th className="px-3 py-2 text-left">EIN / Tax ID</th>
                        <th className="px-3 py-2 text-left">Trade</th>
                        <th className="px-3 py-2 text-left">Contact Info</th>
                        <th className="px-3 py-2 text-left">Terms / Expiry</th>
                        <th className="px-3 py-2 text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {displayRows.map((row) => (
                        <tr
                          key={row.id}
                          className={cn(
                            "transition-colors",
                            row.isDuplicate
                              ? "bg-amber-500/5 hover:bg-amber-500/10"
                              : "hover:bg-muted/30",
                            !row.selected && "opacity-40",
                          )}
                        >
                          <td className="px-3 py-2 text-center align-middle">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={() => toggleSelectRow(row.id)}
                              className="rounded border-input text-primary cursor-pointer"
                            />
                          </td>

                          <td className="px-3 py-2 font-medium text-foreground align-middle">
                            <div className="flex items-center gap-1.5">
                              <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                              <span className="font-semibold">{row.name}</span>
                            </div>
                            {row.city && (
                              <span className="text-[10px] text-muted-foreground pl-5 block">
                                {row.city}{row.state ? `, ${row.state}` : ""}
                              </span>
                            )}
                          </td>

                          {/* VM-06: Dedicated EIN / Tax ID Column */}
                          <td className="px-3 py-2 align-middle">
                            {row.ein ? (
                              <span className="font-mono text-[11px] font-medium text-foreground/90 bg-muted/50 px-1.5 py-0.5 rounded border border-border/50">
                                {row.ein}
                              </span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground italic">—</span>
                            )}
                          </td>

                          <td className="px-3 py-2 align-middle">
                            <Badge variant="outline" className="text-[10px] py-0 px-2 font-normal">
                              {row.category}
                            </Badge>
                          </td>

                          <td className="px-3 py-2 align-middle space-y-0.5">
                            {row.contact_name && (
                              <div className="flex items-center gap-1 text-foreground">
                                <User className="size-3 text-muted-foreground shrink-0" />
                                <span>{row.contact_name}</span>
                              </div>
                            )}
                            {row.phone && (
                              <div className="flex items-center gap-1 text-muted-foreground font-mono text-[11px]">
                                <Phone className="size-3 text-muted-foreground shrink-0" />
                                <span>{row.phone}</span>
                              </div>
                            )}
                            {row.email && (
                              <div className="flex items-center gap-1 text-muted-foreground text-[11px]">
                                <Mail className="size-3 text-muted-foreground shrink-0" />
                                <span className="truncate max-w-[160px]">{row.email}</span>
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-2 align-middle text-[11px] text-muted-foreground">
                            {row.payment_terms ? (
                              <div className="font-medium text-foreground">{row.payment_terms}</div>
                            ) : (
                              <span>No terms specified</span>
                            )}
                            {row.coi_expiration_date && (
                              <div className="text-[10px]">COI: {row.coi_expiration_date}</div>
                            )}
                          </td>

                          <td className="px-3 py-2 align-middle">
                            {row.isInvalid ? (
                              <div className="space-y-1">
                                <Badge
                                  variant="outline"
                                  className="border-rose-500/50 bg-rose-500/15 text-rose-800 dark:text-rose-300 gap-1 text-[10px] py-0.5"
                                >
                                  <AlertCircle className="size-3 shrink-0 text-rose-600 dark:text-rose-400" />
                                  Invalid
                                </Badge>
                                {row.invalidReasons?.map((reason, idx) => (
                                  <div
                                    key={idx}
                                    className="text-[10px] text-rose-700 dark:text-rose-400 leading-tight max-w-[220px]"
                                  >
                                    ⛔ {reason}
                                  </div>
                                ))}
                              </div>
                            ) : row.isDuplicate ? (
                              <div className="space-y-1">
                                <Badge
                                  variant="outline"
                                  className="border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300 gap-1 text-[10px] py-0.5"
                                >
                                  <AlertTriangle className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
                                  Duplicate
                                </Badge>
                                {row.duplicateReasons.map((reason, idx) => (
                                  <div
                                    key={idx}
                                    className="text-[10px] text-amber-700 dark:text-amber-400 leading-tight max-w-[220px]"
                                  >
                                    ⚠️ {reason}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 gap-1 text-[10px] py-0.5"
                              >
                                <CheckCircle2 className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                Ready
                              </Badge>
                            )}
                          </td>
                        </tr>
                      ))}

                      {displayRows.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-muted-foreground text-xs">
                            No rows match your current filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <DialogFooter className="p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-muted-foreground">
            {!importDoneSummary && rows.length > 0 && (
              <span>
                {actionableSelectedRows.length} of {rows.length} rows selected for import
                {duplicateStrategy === "skip" && duplicateCount > 0 && (
                  <span className="text-muted-foreground/80 italic ml-1.5">
                    ({rows.filter((r) => r.selected && r.isDuplicate && !r.isInvalid).length} duplicates skipped)
                  </span>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isImporting}
              className="rounded-full h-9 px-4 text-xs"
            >
              Cancel
            </Button>

            {!importDoneSummary && rows.length > 0 && (
              <Button
                onClick={handleStartImport}
                disabled={isImporting || actionableSelectedRows.length === 0}
                className="rounded-full h-9 px-5 text-xs font-semibold gap-1.5 shadow-sm"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Importing ({importProgress.current}/{importProgress.total})…</span>
                  </>
                ) : (
                  <>
                    <Upload className="size-3.5" />
                    <span>
                      Start Import ({actionableSelectedRows.length})
                    </span>
                  </>
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
