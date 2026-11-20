import { usePermissions } from "@/hooks/use-permissions";
import React, { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Contact as ContactIcon,
  Mail,
  Phone,
  Building2,
  MapPin,
  Briefcase,
  Calendar,
  Edit3,
  Trash2,
  ExternalLink,
  Copy,
  Check,
  Loader2,
  ArrowUpRight,
  X,
} from "lucide-react";
import { CONTACT_TYPES, useContactActions, type Contact } from "@/hooks/use-contacts";

export interface ContactDetailSheetProps {
  contact: Contact | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deals?: { id: string; address: string | null; city: string | null; lot_number?: string | null }[];
  onContactUpdated?: () => void;
  onDeleteContact?: (id: string) => Promise<void>;
  initialEditMode?: boolean;
}

export function ContactDetailSheet({
  contact,
  open,
  onOpenChange,
  deals = [],
  onContactUpdated,
  onDeleteContact,
  initialEditMode = false,
}: ContactDetailSheetProps) {
  const { update } = useContactActions();
  const { can } = usePermissions();
  const [isEditing, setIsEditing] = useState(initialEditMode);
  const [isSaving, setIsSaving] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Form State for editing
  const [form, setForm] = useState({
    name: "",
    contact_type: "client",
    company_name: "",
    email: "",
    phone: "",
    city: "",
    state: "",
    deal_id: "",
    notes: "",
  });

  // Sync state whenever active contact changes or sheet opens
  useEffect(() => {
    if (contact) {
      setForm({
        name: contact.name || "",
        contact_type: contact.contact_type || "client",
        company_name: contact.company_name || "",
        email: contact.email || "",
        phone: contact.phone || "",
        city: contact.city || "",
        state: contact.state || "",
        deal_id: contact.deal_id || "",
        notes: contact.notes || "",
      });
      setIsEditing(initialEditMode);
    }
  }, [contact, initialEditMode, open]);

  if (!contact) return null;

  const roleLabel =
    CONTACT_TYPES.find((t) => t.value === contact.contact_type)?.label ||
    contact.contact_type ||
    "Client";

  const linkedDeal = deals.find((d) => d.id === contact.deal_id);
  const dealLabel = linkedDeal
    ? `${[linkedDeal.address, linkedDeal.city].filter(Boolean).join(", ") || "Untitled Job"}${
        linkedDeal.lot_number ? ` (Lot ${linkedDeal.lot_number})` : ""
      }`
    : null;

  // Initials for avatar
  const initials = contact.name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("") || "CL";

  const handleCopyEmail = () => {
    if (!contact.email) return;
    navigator.clipboard.writeText(contact.email);
    setCopiedEmail(true);
    toast.success("Email copied to clipboard");
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  const handleCopyPhone = () => {
    if (!contact.phone) return;
    navigator.clipboard.writeText(contact.phone);
    setCopiedPhone(true);
    toast.success("Phone copied to clipboard");
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Contact name is required");
      return;
    }

    setIsSaving(true);
    try {
      await update(contact.id, {
        name: form.name.trim(),
        contact_type: form.contact_type,
        company_name: form.company_name.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        deal_id: form.deal_id || null,
        notes: form.notes.trim() || null,
      });
      toast.success("Client details updated successfully");
      setIsEditing(false);
      onContactUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update client");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (onDeleteContact) {
      await onDeleteContact(contact.id);
      onOpenChange(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl md:max-w-2xl p-0 flex flex-col bg-card border-l border-border shadow-2xl"
      >
        {/* Header Banner */}
        <div className="p-6 border-b border-border/80 bg-muted/20">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="size-12 rounded-2xl bg-primary/10 text-primary font-bold text-base flex items-center justify-center shrink-0 border border-primary/20 shadow-xs">
                {initials}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold tracking-tight text-foreground">
                    {contact.name}
                  </h2>
                  <Badge variant="outline" className="text-xs font-medium capitalize bg-background/80">
                    {roleLabel}
                  </Badge>
                </div>
                {contact.company_name ? (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Building2 className="size-3.5 shrink-0 text-muted-foreground/70" />
                    <span>{contact.company_name}</span>
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">Individual Contact</p>
                )}
              </div>
            </div>

            {/* Quick Actions in Header */}
            {can.edit && <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant={isEditing ? "default" : "outline"}
                size="sm"
                onClick={() => setIsEditing(!isEditing)}
                className="h-8 gap-1.5 text-xs font-medium"
              >
                <Edit3 className="size-3.5" />
                {isEditing ? "Viewing" : "Edit Details"}
              </Button>
              {onDeleteContact && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleDelete}
                  className="size-8 text-muted-foreground hover:text-destructive"
                  title="Remove contact"
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>}
          </div>
        </div>

        {/* Body Content */}
        <ScrollArea className="flex-1 p-6">
          {can.edit && isEditing ? (
            /* ================= EDIT MODE ================= */
            <form onSubmit={handleSave} className="space-y-5">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Edit Client Information
                </span>
                <span className="text-[11px] text-muted-foreground">* Indicates required</span>
              </div>

              {/* Name & Role */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground flex items-center gap-1">
                    <span>Client / Contact Name</span>
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Full Name"
                    required
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Contact Role</Label>
                  <select
                    value={form.contact_type}
                    onChange={(e) => setForm((f) => ({ ...f, contact_type: e.target.value }))}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {CONTACT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Company & Deal */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Company / Organization</Label>
                  <Input
                    value={form.company_name}
                    onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))}
                    placeholder="Company or Firm Name"
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Tied Job / Deal</Label>
                  <select
                    value={form.deal_id}
                    onChange={(e) => setForm((f) => ({ ...f, deal_id: e.target.value }))}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring truncate"
                  >
                    <option value="">No deal linked</option>
                    {deals.map((d) => (
                      <option key={d.id} value={d.id}>
                        {[d.address, d.city].filter(Boolean).join(", ") || "Untitled Job"}
                        {d.lot_number ? ` (Lot ${d.lot_number})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Email & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Email Address</Label>
                  <Input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="name@example.com"
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Phone Number</Label>
                  <Input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="(555) 000-0000"
                    className="h-9 text-sm"
                  />
                </div>
              </div>

              {/* Location */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">City</Label>
                  <Input
                    value={form.city}
                    onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                    placeholder="e.g. Seattle"
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">State</Label>
                  <Input
                    value={form.state}
                    onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                    placeholder="WA"
                    maxLength={20}
                    className="h-9 text-sm uppercase"
                  />
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Notes & Preferences</Label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Additional context, preferred meeting days, or notes on this client..."
                  rows={3}
                  className="text-sm resize-none"
                />
              </div>

              {/* Edit Mode Buttons */}
              <div className="pt-4 flex items-center justify-end gap-2.5 border-t border-border/80">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsEditing(false)}
                  disabled={isSaving}
                  className="h-9 px-4 text-xs font-medium"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSaving}
                  className="h-9 px-4 text-xs font-medium gap-1.5"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Check className="size-3.5" /> Save Changes
                    </>
                  )}
                </Button>
              </div>
            </form>
          ) : (
            /* ================= VIEW MODE ================= */
            <div className="space-y-6">
              {/* Primary Contact Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Email Card */}
                <div className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
                    <span className="flex items-center gap-1.5">
                      <Mail className="size-3.5 text-primary" /> Email
                    </span>
                    {contact.email && (
                      <button
                        onClick={handleCopyEmail}
                        className="text-muted-foreground hover:text-foreground p-0.5 rounded transition"
                        title="Copy email"
                      >
                        {copiedEmail ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                      </button>
                    )}
                  </div>
                  {contact.email ? (
                    <a
                      href={`mailto:${contact.email}`}
                      className="text-sm font-semibold text-foreground hover:text-primary transition truncate block"
                    >
                      {contact.email}
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground italic">No email provided</span>
                  )}
                </div>

                {/* Phone Card */}
                <div className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
                    <span className="flex items-center gap-1.5">
                      <Phone className="size-3.5 text-primary" /> Phone
                    </span>
                    {contact.phone && (
                      <button
                        onClick={handleCopyPhone}
                        className="text-muted-foreground hover:text-foreground p-0.5 rounded transition"
                        title="Copy phone"
                      >
                        {copiedPhone ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                      </button>
                    )}
                  </div>
                  {contact.phone ? (
                    <a
                      href={`tel:${contact.phone}`}
                      className="text-sm font-semibold text-foreground hover:text-primary transition truncate block"
                    >
                      {contact.phone}
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground italic">No phone provided</span>
                  )}
                </div>
              </div>

              {/* Tied Job / Deal Card */}
              <div className="rounded-xl border border-border/70 bg-muted/20 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Briefcase className="size-3.5 text-primary" /> Tied Job / Deal
                  </span>
                  {linkedDeal && (
                    <Link
                      to="/deals/$dealId"
                      params={{ dealId: linkedDeal.id }}
                      className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
                    >
                      Open Deal <ArrowUpRight className="size-3" />
                    </Link>
                  )}
                </div>
                {dealLabel ? (
                  <p className="text-sm font-semibold text-foreground">{dealLabel}</p>
                ) : (
                  <p className="text-xs text-muted-foreground italic">No deal or project linked to this contact.</p>
                )}
              </div>

              {/* Location Card */}
              <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <MapPin className="size-3.5 text-primary" /> Location
                </span>
                {contact.city || contact.state ? (
                  <p className="text-sm font-medium text-foreground">
                    {[contact.city, contact.state].filter(Boolean).join(", ")}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground italic">No city or state recorded.</p>
                )}
              </div>

              {/* Notes Card */}
              <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Notes & Details
                </span>
                {contact.notes ? (
                  <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{contact.notes}</p>
                ) : (
                  <p className="text-xs text-muted-foreground italic">No notes recorded yet for this client.</p>
                )}
              </div>

              {/* Timestamps & Full Profile Link */}
              <div className="rounded-xl border border-border/60 bg-muted/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-muted-foreground">
                <div className="space-y-0.5">
                  {contact.created_at && (
                    <div>Added on {new Date(contact.created_at).toLocaleDateString()}</div>
                  )}
                </div>
                <Link
                  to="/contacts/$contactId"
                  params={{ contactId: contact.id }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  View Full Profile Page <ExternalLink className="size-3.5" />
                </Link>
              </div>
            </div>
          )}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
