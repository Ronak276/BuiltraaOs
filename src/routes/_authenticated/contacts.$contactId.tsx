import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MapPin, MessageSquare, Plus, Save, UserRound } from "lucide-react";
import { toast } from "sonner";
import { TopBar } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { CONTACT_TYPES, type Contact } from "@/hooks/use-contacts";

type ContactLocation = {
  id: string;
  label: string;
  street: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string;
  created_at: string;
};
type ContactMessage = {
  id: string;
  direction: "inbound" | "outbound" | "internal";
  channel: string;
  subject: string | null;
  body: string;
  created_at: string;
};
type Activity = {
  id: string;
  activity_type: string;
  title: string;
  details: string | null;
  created_at: string;
};

export const Route = createFileRoute("/_authenticated/contacts/$contactId")({
  head: () => ({ meta: [{ title: "BuildOS — Client Profile" }] }),
  component: ContactProfilePage,
});

function ContactProfilePage() {
  const { contactId } = Route.useParams();
  const qc = useQueryClient();
  const [form, setForm] = useState<Partial<Contact>>({});
  const [location, setLocation] = useState({ label: "Primary", street: "", city: "", state: "", postal_code: "" });
  const [message, setMessage] = useState({ direction: "internal" as ContactMessage["direction"], subject: "", body: "" });

  const { data: contact, isLoading, error } = useQuery({
    queryKey: ["contact-profile", contactId],
    queryFn: async () => {
      const { data, error } = await supabase.from("company_contacts").select("*").eq("id", contactId).single();
      if (error) throw error;
      return data as unknown as Contact;
    },
  });
  useEffect(() => {
    if (contact) setForm(contact);
  }, [contact]);

  const { data: locations = [], refetch: refetchLocations } = useQuery({
    queryKey: ["contact-locations", contactId],
    enabled: !!contact,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("company_contact_locations").select("*").eq("contact_id", contactId).order("created_at");
      if (error) throw error;
      return (data ?? []) as ContactLocation[];
    },
  });
  const { data: messages = [], refetch: refetchMessages } = useQuery({
    queryKey: ["contact-messages", contactId],
    enabled: !!contact,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("company_contact_messages").select("*").eq("contact_id", contactId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ContactMessage[];
    },
  });
  const { data: activity = [], refetch: refetchActivity } = useQuery({
    queryKey: ["contact-activity", contactId],
    enabled: !!contact,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("company_contact_activity").select("*").eq("contact_id", contactId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Activity[];
    },
  });
  const { data: linkedDeal } = useQuery({
    queryKey: ["contact-deal", contact?.deal_id],
    enabled: !!contact?.deal_id,
    queryFn: async () => {
      const { data, error } = await supabase.from("deals").select("id,address,city,state").eq("id", contact!.deal_id!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const recordActivity = async (title: string, details?: string) => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in again to continue.");
    const { error } = await (supabase as any).from("company_contact_activity").insert({
      contact_id: contactId, owner_id: auth.user.id, activity_type: "profile_update", title, details: details || null,
    });
    if (error) throw error;
    await refetchActivity();
  };
  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { data, error } = await supabase.from("company_contacts").update({
        name: form.name?.trim() || "New Client",
        company_name: form.company_name || null,
        email: form.email || null,
        phone: form.phone || null,
        city: form.city || null,
        state: form.state || null,
        notes: form.notes || null,
        contact_type: form.contact_type || "client",
      } as never).eq("id", contactId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Contact was not saved. Check that you still have access to this profile.");
      await recordActivity("Contact profile updated");
      await qc.invalidateQueries({ queryKey: ["company-contacts"] });
      await qc.invalidateQueries({ queryKey: ["contact-profile", contactId] });
      toast.success("Client profile saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile");
    }
  };
  const addLocation = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again to continue.");
      const { error } = await (supabase as any).from("company_contact_locations").insert({ contact_id: contactId, owner_id: auth.user.id, ...location });
      if (error) throw error;
      await recordActivity(`Location added: ${location.label || "Address"}`);
      setLocation({ label: "Primary", street: "", city: "", state: "", postal_code: "" });
      await refetchLocations();
      toast.success("Location added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add location");
    }
  };
  const addMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.body.trim()) return;
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again to continue.");
      const { error } = await (supabase as any).from("company_contact_messages").insert({
        contact_id: contactId, owner_id: auth.user.id, direction: message.direction, channel: "note",
        subject: message.subject.trim() || null, body: message.body.trim(),
      });
      if (error) throw error;
      await recordActivity(`${message.direction === "internal" ? "Note" : "Message"} logged`, message.subject.trim() || message.body.trim().slice(0, 160));
      setMessage({ direction: "internal", subject: "", body: "" });
      await refetchMessages();
      toast.success("Conversation logged");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log conversation");
    }
  };

  const timeline = useMemo(
    () => [
      ...activity.map((item) => ({ id: `a-${item.id}`, date: item.created_at, title: item.title, detail: item.details, kind: "Activity" })),
      ...messages.map((item) => ({ id: `m-${item.id}`, date: item.created_at, title: item.subject || `${item.direction} note`, detail: item.body, kind: item.direction })),
    ].sort((a, b) => b.date.localeCompare(a.date)),
    [activity, messages],
  );

  if (isLoading) return <><TopBar title="Client Profile" /><div className="p-8 text-sm text-muted-foreground">Loading client…</div></>;
  if (error || !contact) return <><TopBar title="Client Profile" /><div className="mx-auto max-w-3xl p-8"><p className="mb-3">Client profile not found or you do not have access.</p><Button asChild variant="outline"><Link to="/contacts"><ArrowLeft className="mr-2 size-4" />Back to contacts</Link></Button></div></>;

  const update = (key: keyof Contact, value: string) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <div className="min-h-full">
      <TopBar title={contact.name || "Client Profile"} />
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div><Button asChild size="sm" variant="ghost"><Link to="/contacts"><ArrowLeft className="mr-2 size-4" />Contacts</Link></Button><h1 className="mt-2 flex items-center gap-2 text-2xl font-bold"><UserRound className="size-6 text-primary" />{contact.name}</h1></div>
          {linkedDeal && <Button asChild variant="outline"><Link to="/deals/$dealId" params={{ dealId: linkedDeal.id }}>Open Deal Hub: {[linkedDeal.address, linkedDeal.city].filter(Boolean).join(", ")}</Link></Button>}
        </div>
        <div className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
          <form onSubmit={saveProfile} className="space-y-4 rounded-xl border border-border bg-card p-5">
            <h2 className="text-lg font-semibold">Profile</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {([ ["name", "Name"], ["company_name", "Company"], ["email", "Email"], ["phone", "Phone"], ["city", "City"], ["state", "State"] ] as const).map(([key, label]) => (
                <div key={key} className="space-y-1"><Label htmlFor={`contact-${key}`}>{label}</Label><Input id={`contact-${key}`} value={String(form[key] ?? "")} onChange={(e) => update(key, e.target.value)} /></div>
              ))}
              <div className="space-y-1"><Label htmlFor="contact-type">Contact role</Label><select id="contact-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={String(form.contact_type || "client")} onChange={(e) => update("contact_type", e.target.value)}>{CONTACT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
            </div>
            <div className="space-y-1"><Label htmlFor="contact-notes">Notes</Label><Textarea id="contact-notes" rows={4} value={String(form.notes ?? "")} onChange={(e) => update("notes", e.target.value)} /></div>
            <Button type="submit"><Save className="mr-2 size-4" />Save profile</Button>
          </form>
          <section className="space-y-4 rounded-xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><MapPin className="size-5 text-primary" />Locations</h2>
            <div className="space-y-2">{locations.map((item) => <article key={item.id} className="rounded-lg border border-border p-3"><strong>{item.label}</strong><p className="text-sm text-muted-foreground">{[item.street, item.city, item.state, item.postal_code, item.country].filter(Boolean).join(", ")}</p></article>)}{locations.length === 0 && <p className="text-sm text-muted-foreground">No additional locations yet.</p>}</div>
            <form onSubmit={addLocation} className="grid gap-2 sm:grid-cols-2">
              <Input aria-label="Location label" placeholder="Label (e.g. Billing)" value={location.label} onChange={(e) => setLocation({ ...location, label: e.target.value })} />
              <Input aria-label="Street address" placeholder="Street address" value={location.street} onChange={(e) => setLocation({ ...location, street: e.target.value })} />
              <Input aria-label="City" placeholder="City" value={location.city} onChange={(e) => setLocation({ ...location, city: e.target.value })} />
              <div className="flex gap-2"><Input aria-label="State" placeholder="State" value={location.state} onChange={(e) => setLocation({ ...location, state: e.target.value })} /><Input aria-label="Postal code" placeholder="Postal code" value={location.postal_code} onChange={(e) => setLocation({ ...location, postal_code: e.target.value })} /></div>
              <Button type="submit" variant="outline" className="sm:col-span-2"><Plus className="mr-2 size-4" />Add location</Button>
            </form>
          </section>
        </div>
        <section className="grid gap-5 lg:grid-cols-2">
          <form onSubmit={addMessage} className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><MessageSquare className="size-5 text-primary" />Log a conversation</h2>
            <p className="text-xs text-muted-foreground">Record a message or internal note here. This does not send email or text.</p>
            <div className="grid gap-2 sm:grid-cols-2"><select aria-label="Conversation direction" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={message.direction} onChange={(e) => setMessage({ ...message, direction: e.target.value as ContactMessage["direction"] })}><option value="internal">Internal note</option><option value="inbound">Received</option><option value="outbound">Sent</option></select><Input placeholder="Subject (optional)" value={message.subject} onChange={(e) => setMessage({ ...message, subject: e.target.value })} /></div>
            <Textarea required rows={3} placeholder="Conversation details" value={message.body} onChange={(e) => setMessage({ ...message, body: e.target.value })} /><Button type="submit">Log conversation</Button>
          </form>
          <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-3 text-lg font-semibold">Activity</h2><div className="max-h-[480px] space-y-3 overflow-y-auto">{timeline.map((item) => <article key={item.id} className="border-l-2 border-primary/30 pl-3"><p className="text-xs text-muted-foreground">{item.kind} · {new Date(item.date).toLocaleString()}</p><p className="font-medium">{item.title}</p>{item.detail && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{item.detail}</p>}</article>)}{timeline.length === 0 && <p className="text-sm text-muted-foreground">Profile changes and logged conversations will appear here.</p>}</div></section>
        </section>
      </main>
    </div>
  );
}
