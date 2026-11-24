import { sendCustomerEmail } from "@/lib/customer-workflows.functions";
import { CustomerAccessPanel } from "@/components/customer-access-panel";
import { usePermissions } from "@/hooks/use-permissions";
import { CustomerProfileSections } from "@/components/customer-profile-sections";
import { useEffect, useMemo, useState, useRef, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MapPin, MessageSquare, Plus, UserRound } from "lucide-react";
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

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

export const Route = createFileRoute("/_authenticated/contacts/$contactId")({
  head: () => ({ meta: [{ title: "BuildOS — Client Profile" }] }),
  component: ContactProfilePage,
});

function ContactProfilePage() {
  const { contactId } = Route.useParams();
  const { can } = usePermissions();
  const qc = useQueryClient();
  const [activityType, setActivityType] = useState("all");
  const [emailDraft, setEmailDraft] = useState({ subject: "", body: "" });
  const [sendingEmail, setSendingEmail] = useState(false);
  const [form, setForm] = useState<Partial<Contact>>({});
  const profileDraft = useRef<Partial<Contact>>({});
  const profileSaveTimer = useRef<number | null>(null);
  const profileSaveInFlight = useRef(false);
  const profileInFlightValues = useRef<Partial<Contact> | null>(null);
  const queuedProfileDraft = useRef<Partial<Contact> | null>(null);
  const saveProfileRef = useRef<(values: Partial<Contact>) => Promise<void>>(async () => {});
  const [profileSaveStatus, setProfileSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const [location, setLocation] = useState({ label: "Location", street: "", city: "", state: "", postal_code: "" });
  const [mapAddress, setMapAddress] = useState<string | null>(null);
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
    if (contact) {
      setForm((current) => current.id === contact.id ? current : contact);
      if (profileDraft.current.id !== contact.id) profileDraft.current = contact;
    }
  }, [contact]);
  useEffect(() => () => {
    if (profileSaveTimer.current !== null) window.clearTimeout(profileSaveTimer.current);
  }, []);

  const { data: locations = [], refetch: refetchLocations } = useQuery({
    queryKey: ["contact-locations", contactId],
    enabled: !!contact,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("company_contact_locations").select("*").eq("contact_id", contactId).order("created_at");
      if (error) throw error;
      return (data ?? []) as ContactLocation[];
    },
  });
  const { data: messages = [], error: messagesError, refetch: refetchMessages } = useQuery({
    queryKey: ["contact-messages", contactId],
    enabled: !!contact,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("company_contact_messages").select("*").eq("contact_id", contactId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ContactMessage[];
    },
  });
  const { data: activity = [], error: activityError, refetch: refetchActivity } = useQuery({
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
  const saveProfile = async (values: Partial<Contact>) => {
    if (!contact) return;
    if (profileSaveInFlight.current) {
      if (JSON.stringify(values) !== JSON.stringify(profileInFlightValues.current)) queuedProfileDraft.current = values;
      return;
    }
    const payload = {
      name: values.name?.trim() || contact.name || "New Client",
      company_name: values.company_name || null,
      email: values.email || null,
      phone: values.phone || null,
      city: values.city || null,
      state: values.state || null,
      notes: values.notes || null,
      contact_type: values.contact_type || "client",
    };
    const changed = Object.entries(payload).some(([key, value]) => value !== (contact as any)[key]);
    if (!changed) {
      setProfileSaveStatus("saved");
      return;
    }
    profileSaveInFlight.current = true;
    profileInFlightValues.current = values;
    setProfileSaveStatus("saving");
    setProfileSaveError(null);
    try {
      const { data, error } = await supabase.from("company_contacts").update(payload as never).eq("id", contactId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Contact was not saved. Check that you still have access to this profile.");
      try {
        await recordActivity("Contact profile updated");
      } catch (activityErr) {
        console.warn("Client profile was saved but its activity entry failed:", activityErr);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["company-contacts"] }),
        qc.invalidateQueries({ queryKey: ["contact-profile", contactId] }),
      ]);
      setProfileSaveStatus("saved");
    } catch (err) {
      const errorText = getErrorMessage(err, "Could not auto-save profile");
      setProfileSaveStatus("error");
      setProfileSaveError(errorText);
      toast.error(errorText);
    } finally {
      profileSaveInFlight.current = false;
      profileInFlightValues.current = null;
      if (queuedProfileDraft.current) {
        const next = queuedProfileDraft.current;
        queuedProfileDraft.current = null;
        void saveProfileRef.current(next);
      }
    }
  };
  saveProfileRef.current = saveProfile;
  const flushProfileSave = () => {
    if (profileSaveTimer.current !== null) {
      window.clearTimeout(profileSaveTimer.current);
      profileSaveTimer.current = null;
    }
    void saveProfileRef.current(profileDraft.current);
  };
  const addLocation = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again to continue.");
      const { error } = await (supabase as any).from("company_contact_locations").insert({ contact_id: contactId, owner_id: auth.user.id, ...location, label: location.label.trim() || "Location" });
      if (error) throw error;
      await recordActivity(`Location added: ${location.label || "Address"}`);
      setLocation({ label: "Location", street: "", city: "", state: "", postal_code: "" });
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
      setMessage({ direction: "internal", subject: "", body: "" });
      await refetchMessages();
      toast.success("Conversation logged");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not log conversation"));
    }
  };

  const timeline = useMemo(() => {
    // Older versions wrote every conversation twice: once to the messages table
    // and once to contact activity. Pair those rows so existing profiles display
    // one entry while preserving unrelated activity events.
    const pairedMessageIds = new Set<string>();
    const duplicateActivityIds = new Set<string>();
    for (const event of activity) {
      if (event.title !== "Note logged" && event.title !== "Message logged") continue;
      const expectedDirection = event.title === "Note logged" ? "internal" : null;
      const eventTime = new Date(event.created_at).getTime();
      const matchingMessage = messages.find((item) => {
        if (pairedMessageIds.has(item.id)) return false;
        if (expectedDirection && item.direction !== expectedDirection) return false;
        const messageDetail = item.subject?.trim() || item.body.trim().slice(0, 160);
        return event.details === messageDetail && Math.abs(new Date(item.created_at).getTime() - eventTime) < 2 * 60 * 1000;
      });
      if (matchingMessage) {
        pairedMessageIds.add(matchingMessage.id);
        duplicateActivityIds.add(event.id);
      }
    }

    return [
      ...activity.filter((item) => !duplicateActivityIds.has(item.id)).map((item) => ({ id: `a-${item.id}`, date: item.created_at, title: item.title, detail: item.details, kind: item.activity_type })),
      ...messages.map((item) => ({ id: `m-${item.id}`, date: item.created_at, title: item.subject || `${item.direction} note`, detail: item.body, kind: item.direction })),
    ].sort((a, b) => b.date.localeCompare(a.date));
  }, [activity, messages]);
  const primary = contact?.related_contacts?.find((person) => person.id === contact.primary_contact_id);
  const emailRecipient = primary ? primary.email : contact?.email;
  const activityTypes = [...new Set(timeline.map((item) => item.kind))].sort();

  if (isLoading) return <><TopBar title="Client Profile" /><div className="p-8 text-sm text-muted-foreground">Loading client…</div></>;
  if (error || !contact) return <><TopBar title="Client Profile" /><div className="mx-auto max-w-3xl p-8"><p className="mb-3">Client profile not found or you do not have access.</p><Button asChild variant="outline"><Link to="/contacts"><ArrowLeft className="mr-2 size-4" />Back to contacts</Link></Button></div></>;

  const update = (key: keyof Contact, value: string) => {
    const next = { ...profileDraft.current, [key]: value };
    profileDraft.current = next;
    setForm(next);
    setProfileSaveStatus("idle");
    setProfileSaveError(null);
    if (profileSaveTimer.current !== null) window.clearTimeout(profileSaveTimer.current);
    profileSaveTimer.current = window.setTimeout(() => void saveProfileRef.current(profileDraft.current), 700);
  };
  return (
    <div className="min-h-full">
      <TopBar title={contact.name || "Client Profile"} />
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div><Button asChild size="sm" variant="ghost"><Link to="/contacts"><ArrowLeft className="mr-2 size-4" />Contacts</Link></Button><h1 className="mt-2 flex items-center gap-2 text-2xl font-bold"><UserRound className="size-6 text-primary" />{contact.name}</h1></div>
          {linkedDeal && <Button asChild variant="outline"><Link to="/deals/$dealId" params={{ dealId: linkedDeal.id }}>Open Deal Hub: {[linkedDeal.address, linkedDeal.city].filter(Boolean).join(", ")}</Link></Button>}
        </div>
        <div className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
          <form onSubmit={(e) => { e.preventDefault(); flushProfileSave(); }} className="space-y-4 rounded-xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Profile</h2><span role="status" className={`text-xs ${profileSaveStatus === "error" ? "text-destructive" : "text-muted-foreground"}`}>{profileSaveStatus === "saving" ? "Saving…" : profileSaveStatus === "saved" ? "Saved" : profileSaveError || "Changes save automatically"}</span></div>
            <div className="grid gap-3 sm:grid-cols-2">
              {([ ["name", "Name"], ["company_name", "Company"], ["email", "Email"], ["phone", "Phone"], ["city", "City"], ["state", "State"] ] as const).map(([key, label]) => (
                <div key={key} className="space-y-1"><Label htmlFor={`contact-${key}`}>{label}</Label><Input readOnly={!can.edit} id={`contact-${key}`} value={String(form[key] ?? "")} onChange={(e) => update(key, e.target.value)} onBlur={flushProfileSave} /></div>
              ))}
              <div className="space-y-1"><Label htmlFor="contact-type">Contact role</Label><select disabled={!can.edit} id="contact-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={String(form.contact_type || "client")} onChange={(e) => update("contact_type", e.target.value)} onBlur={flushProfileSave}>{CONTACT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
            </div>
            <div className="space-y-1"><Label htmlFor="contact-notes">Notes</Label><Textarea readOnly={!can.edit} id="contact-notes" rows={4} value={String(form.notes ?? "")} onChange={(e) => update("notes", e.target.value)} onBlur={flushProfileSave} /></div>
          </form>
          <section className="space-y-4 rounded-xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><MapPin className="size-5 text-primary" />Locations</h2>
            <div className="space-y-2">
              {locations.map((item) => {
                const address = [item.street, item.city, item.state, item.postal_code, item.country].filter(Boolean).join(", ");
                const primary = contact.primary_location_id === item.id;
                return <article key={item.id} className="space-y-2 rounded-lg border border-border p-3">
                  <strong>{item.label}</strong>{primary && <span className="ml-2 text-xs font-medium text-primary">Primary location</span>}
                  <p className="text-sm text-muted-foreground">{address}</p>
                  <div className="flex flex-wrap gap-2">
                    {can.edit && !primary && <Button type="button" size="sm" variant="outline" onClick={async () => {
                      const { error } = await supabase.from("company_contacts").update({ primary_location_id: item.id } as never).eq("id", contactId);
                      if (error) toast.error(error.message);
                      else await qc.invalidateQueries({ queryKey: ["contact-profile", contactId] });
                    }}>Set primary location</Button>}
                    {address && (
                      <div className="flex items-center gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => setMapAddress(mapAddress === address ? null : address)}>
                          {mapAddress === address ? "Hide map" : "Show map"}
                        </Button>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium"
                        >
                          <MapPin className="size-3" /> Open in Maps
                        </a>
                      </div>
                    )}
                  </div>
                  {mapAddress === address && <iframe title={`Map of ${item.label}`} className="h-52 w-full rounded-lg border" loading="lazy"
                    referrerPolicy="no-referrer" src={`https://maps.google.com/maps?q=${encodeURIComponent(address)}&output=embed`} />}
                </article>;
              })}
              {locations.length === 0 && <p className="text-sm text-muted-foreground">No locations yet.</p>}
            </div>
            {can.edit && <form onSubmit={addLocation} className="grid gap-2 sm:grid-cols-2">
              <Input aria-label="Location label" placeholder="Label (e.g. Billing)" value={location.label} onChange={(e) => setLocation({ ...location, label: e.target.value })} />
              <Input aria-label="Street address" placeholder="Street address" value={location.street} onChange={(e) => setLocation({ ...location, street: e.target.value })} />
              <Input aria-label="City" placeholder="City" value={location.city} onChange={(e) => setLocation({ ...location, city: e.target.value })} />
              <div className="flex gap-2"><Input aria-label="State" placeholder="State" value={location.state} onChange={(e) => setLocation({ ...location, state: e.target.value })} /><Input aria-label="Postal code" placeholder="Postal code" value={location.postal_code} onChange={(e) => setLocation({ ...location, postal_code: e.target.value })} /></div>
              <Button type="submit" variant="outline" className="sm:col-span-2"><Plus className="mr-2 size-4" />Add location</Button>
            </form>}
          </section>
      </div>
        <section className="grid gap-5 lg:grid-cols-2">
          {can.edit && <form onSubmit={addMessage} className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><MessageSquare className="size-5 text-primary" />Log a conversation</h2>
            <p className="text-xs text-muted-foreground">Record a message or internal note here. This does not send email or text.</p>
            <div className="grid gap-2 sm:grid-cols-2"><select aria-label="Conversation direction" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={message.direction} onChange={(e) => setMessage({ ...message, direction: e.target.value as ContactMessage["direction"] })}><option value="internal">Internal note</option><option value="inbound">Received</option><option value="outbound">Sent</option></select><Input placeholder="Subject (optional)" value={message.subject} onChange={(e) => setMessage({ ...message, subject: e.target.value })} /></div>
            <Textarea required rows={3} placeholder="Conversation details" value={message.body} onChange={(e) => setMessage({ ...message, body: e.target.value })} /><Button type="submit">Log conversation</Button>
          </form>}
          {can.edit && emailRecipient && <form className="space-y-2 rounded-xl border bg-card p-5" onSubmit={async (event) => {
            event.preventDefault();
            setSendingEmail(true);
            try {
              const result = await sendCustomerEmail({ data: { customerId: contactId, ...emailDraft } });
              setEmailDraft({ subject: "", body: "" });
              await refetchActivity();
              toast.success(result.logged ? "Email sent." : "Email sent. Activity could not be recorded.");
            } catch (error) {
              toast.error(getErrorMessage(error, "Email could not be sent."));
            } finally { setSendingEmail(false); }
          }}>
            <h2 className="text-lg font-semibold">Email customer</h2>
            <p className="text-sm text-muted-foreground">To {emailRecipient}</p>
            <Input required aria-label="Email subject" placeholder="Subject" value={emailDraft.subject} onChange={(event) => setEmailDraft({ ...emailDraft, subject: event.target.value })} />
            <Textarea required aria-label="Email message" placeholder="Message" value={emailDraft.body} onChange={(event) => setEmailDraft({ ...emailDraft, body: event.target.value })} />
            <Button disabled={sendingEmail}>Send email</Button>
          </form>}          <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-3 text-lg font-semibold">Activity</h2><select aria-label="Activity type" className="mb-3 rounded border bg-background p-2 text-sm" value={activityType} onChange={(event) => setActivityType(event.target.value)}><option value="all">All activity</option>{activityTypes.map((type) => <option key={type} value={type}>{type.replace(/_/g, " ")}</option>)}</select>{(messagesError || activityError) && <p role="alert" className="mb-3 text-sm text-destructive">Could not load {messagesError && activityError ? "activity and conversations" : messagesError ? "conversations" : "activity"}: {getErrorMessage(messagesError || activityError, "Unknown database error")}</p>}<div className="max-h-[480px] space-y-3 overflow-y-auto">{timeline.filter((item) => activityType === "all" || activityType === item.kind).map((item) => <article key={item.id} className="border-l-2 border-primary/30 pl-3"><p className="text-xs text-muted-foreground">{item.kind} · {new Date(item.date).toLocaleString()}</p><p className="font-medium">{item.title}</p>{item.detail && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{item.detail}</p>}</article>)}{timeline.length === 0 && <p className="text-sm text-muted-foreground">Profile changes and logged conversations will appear here.</p>}</div></section>
        </section>
        <CustomerAccessPanel key={contact.id} contact={contact} onSaved={() => qc.invalidateQueries({ queryKey: ["contact-profile", contact.id] })} />
        <CustomerProfileSections contact={contact} />
      </main>
    </div>
  );
}
