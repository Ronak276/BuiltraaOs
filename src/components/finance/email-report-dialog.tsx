import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Mail, FileText, FileSpreadsheet, Loader2, Send } from "lucide-react";

export interface ReportAttachment {
  filename: string;
  content: string; // Base64 encoded string
  format: "pdf" | "xlsx";
  contentType?: string;
}

export interface EmailReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportTitle: string;
  companyName?: string;
  availableFormats?: ("pdf" | "xlsx")[];
  onGenerateAttachments: (selectedFormats: ("pdf" | "xlsx")[]) => Promise<ReportAttachment[]>;
}

const DEFAULT_FORMATS: ("pdf" | "xlsx")[] = ["pdf", "xlsx"];

export function EmailReportDialog({
  open,
  onOpenChange,
  reportTitle,
  companyName = "Builtraa",
  availableFormats = DEFAULT_FORMATS,
  onGenerateAttachments,
}: EmailReportDialogProps) {
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState(`${reportTitle} — ${companyName}`);
  const [message, setMessage] = useState("");
  const [selectedFormats, setSelectedFormats] = useState<Set<"pdf" | "xlsx">>(
    () => new Set(availableFormats)
  );
  const [isSending, setIsSending] = useState(false);

  // Sync defaults only when modal transitions to open
  useEffect(() => {
    if (open) {
      setSubject(`${reportTitle} — ${companyName}`);
      setSelectedFormats(new Set(availableFormats));
      setMessage("");
    }
  }, [open]);

  if (!open) return null;

  const toggleFormat = (fmt: "pdf" | "xlsx") => {
    const next = new Set(selectedFormats);
    if (next.has(fmt)) {
      if (next.size === 1) {
        toast.warning("At least one export format must be selected");
        return;
      }
      next.delete(fmt);
    } else {
      next.add(fmt);
    }
    setSelectedFormats(next);
  };

  const handleSend = async () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const recipients = recipient
      .split(/[,;\s]+/)
      .map((r) => r.trim())
      .filter(Boolean);

    if (recipients.length === 0) {
      toast.error("Please enter at least one recipient email address.");
      return;
    }

    for (const email of recipients) {
      if (!emailRegex.test(email)) {
        toast.error(`Invalid email address: "${email}"`);
        return;
      }
    }

    if (selectedFormats.size === 0) {
      toast.error("Please select at least one attachment format (PDF or Excel).");
      return;
    }

    setIsSending(true);
    try {
      toast.info("Generating report attachments...");
      const attachments = await onGenerateAttachments(Array.from(selectedFormats));

      if (!attachments || attachments.length === 0) {
        throw new Error("Could not generate attachments.");
      }

      toast.info("Dispatching email via platform...");
      const { data: { session } } = await supabase.auth.getSession();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (session?.access_token) {
        headers["Authorization"] = `Bearer ${session.access_token}`;
      }

      const res = await fetch("/api/send-report-email", {
        method: "POST",
        headers,
        body: JSON.stringify({
          to: recipients,
          subject: subject.trim() || `${reportTitle} — ${companyName}`,
          message: message.trim() || undefined,
          reportTitle,
          companyName,
          attachments: attachments.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType:
              a.contentType ||
              (a.format === "pdf"
                ? "application/pdf"
                : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send email.");
      }

      toast.success(`Report emailed to ${recipients.join(", ")}!`);
      onOpenChange(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Email Report Directly
          </DialogTitle>
          <DialogDescription>
            Send static, branded attachments to partners, lenders or investors directly from Builtraa.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Recipient */}
          <div className="space-y-1.5">
            <Label htmlFor="email-recipients">Recipients (separated by comma or space)</Label>
            <Input
              id="email-recipients"
              placeholder="guptaronak243@gmail.com"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              disabled={isSending}
            />
            <p className="text-[11px] text-muted-foreground">
              Tip: In Resend test mode, enter your account email (<strong className="text-primary font-medium">guptaronak243@gmail.com</strong>) to receive the test report.
            </p>
          </div>

          {/* Subject */}
          <div className="space-y-1.5">
            <Label htmlFor="email-subject">Subject Line</Label>
            <Input
              id="email-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              disabled={isSending}
            />
          </div>

          {/* Attachments Selection */}
          <div className="space-y-2">
            <Label>Attachments to Include</Label>
            <div className="flex items-center gap-6 rounded-md border p-3 bg-muted/30">
              {availableFormats.includes("pdf") && (
                <label className="flex items-center gap-2 cursor-pointer text-sm font-medium">
                  <Checkbox
                    checked={selectedFormats.has("pdf")}
                    onCheckedChange={() => toggleFormat("pdf")}
                    disabled={isSending}
                  />
                  <FileText className="h-4 w-4 text-rose-500" />
                  Branded PDF
                </label>
              )}

              {availableFormats.includes("xlsx") && (
                <label className="flex items-center gap-2 cursor-pointer text-sm font-medium">
                  <Checkbox
                    checked={selectedFormats.has("xlsx")}
                    onCheckedChange={() => toggleFormat("xlsx")}
                    disabled={isSending}
                  />
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  Tabular Excel (.xlsx)
                </label>
              )}
            </div>
          </div>

          {/* Optional Message */}
          <div className="space-y-1.5">
            <Label htmlFor="email-message">Personal Note (Optional)</Label>
            <Textarea
              id="email-message"
              placeholder="e.g. Hi team, please find attached the latest report for review..."
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={isSending}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSending}>
            Cancel
          </Button>
          <Button onClick={handleSend} disabled={isSending}>
            {isSending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send className="mr-2 h-4 w-4" />
                Send Email
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
