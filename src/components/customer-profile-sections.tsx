import { usePermissions } from "@/hooks/use-permissions";
import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useContactActions, type Contact } from "@/hooks/use-contacts";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const blankPerson = { name: "", role: "", email: "", phone: "" };

export function CustomerProfileSections({ contact }: { contact: Contact }) {
  const { can, ready } = usePermissions();
  const [person, setPerson] = useState(blankPerson);
  const [projectId, setProjectId] = useState("");
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();
  const { update } = useContactActions();
  const ids = contact.linked_project_ids ?? [];
  const people = contact.related_contacts ?? [];
  const projects = useQuery({
    queryKey: ["customer-project-options", can.deal_financials],
    enabled: ready,
    queryFn: async () => {
      if (!can.deal_financials) {
        const { data, error } = await supabase.rpc("cu_project_overviews");
        if (error) throw error;
        return (data ?? []) as { id: string; name: string; source_deal_id: string | null; deal_id: string | null; estimate_id: string | null }[];
      }
      const { data, error } = await supabase.from("projects").select("id,name,source_deal_id,deal_id,estimate_id").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const linked = (projects.data ?? []).filter((project) =>
    ids.includes(project.id) || (!!contact.deal_id && [project.source_deal_id, project.deal_id].includes(contact.deal_id)),
  );
  const linkedProjectIds = linked.map((project) => project.id);
  const dealIds = [...new Set([contact.deal_id, ...linked.flatMap((project) => [project.source_deal_id, project.deal_id])]
    .filter((id): id is string => !!id))].sort();
  const explicitEstimates = linked.flatMap((project) => project.estimate_id ? [project.estimate_id] : []).sort();

  const customerDeals = useQuery({
    queryKey: ["customer-deals", contact.id, contact.deal_id],
    queryFn: async () => {
      let query = supabase.from("deals").select("id,address,city,state,project_id").order("created_at", { ascending: false });
      query = contact.deal_id
        ? query.or(`customer_id.eq.${contact.id},id.eq.${contact.deal_id}`)
        : query.eq("customer_id", contact.id);
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
  });
  const allDealIds = [...new Set([...dealIds, ...(customerDeals.data?.map((deal) => deal.id) ?? [])])].sort();
  const visibleIds = [...new Set([...linkedProjectIds, ...(customerDeals.data?.flatMap((deal) => deal.project_id ? [deal.project_id] : []) ?? [])])].sort();
  const [uploadDeal, setUploadDeal] = useState("");
  const [uploading, setUploading] = useState(false);

  async function uploadDocument(file: File) {
    const dealId = uploadDeal || customerDeals.data?.[0]?.id;
    if (!dealId) return;
    setUploading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sign in to upload.");
      const fileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${user.id}/${dealId}/docs/${crypto.randomUUID()}-${fileName}`;
      const storage = supabase.storage.from("deal-files");
      const { error: uploadError } = await storage.upload(path, file);
      if (uploadError) throw uploadError;
      const { error: documentError } = await supabase.from("deal_documents").insert({
        deal_id: dealId, owner_id: user.id, kind: "file", name: file.name,
        storage_path: path, mime_type: file.type || null, size_bytes: file.size,
      });
      if (documentError) {
        await storage.remove([path]);
        throw documentError;
      }
      await Promise.all([qc.invalidateQueries({ queryKey: ["customer-assets", contact.id] }), qc.invalidateQueries({ queryKey: ["deal-documents", dealId] })]);
      toast.success("Document uploaded to the deal vault.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Document upload failed.");
    } finally { setUploading(false); }
  }

  const assets = useQuery({
    queryKey: ["customer-assets", contact.id, visibleIds, allDealIds, explicitEstimates],
    enabled: can.deal_financials && !projects.isLoading && !projects.isError && !customerDeals.isLoading,
    queryFn: async () => {
      const related = [
        ...(visibleIds.length ? [`project_id.in.(${visibleIds.join(",")})`] : []),
        ...(allDealIds.length ? [`deal_id.in.(${allDealIds.join(",")})`] : []),
        ...(explicitEstimates.length ? [`id.in.(${explicitEstimates.join(",")})`] : []),
      ];
      const [documents, estimates, funding] = await Promise.all([
        allDealIds.length ? supabase.from("deal_documents").select("id,name,storage_path").in("deal_id", allDealIds)
          .not("storage_path", "is", null).order("name") : null,
        related.length ? supabase.from("estimates").select("id").or(related.join(",")) : null,
        allDealIds.length ? supabase.from("project_funding").select("id").in("deal_id", allDealIds) : null,
      ]);
      if (documents?.error) throw documents.error;
      if (estimates?.error) throw estimates.error;
      if (funding?.error) throw funding.error;
      const estimateIds = estimates?.data?.map((estimate) => estimate.id) ?? [];
      const fundingIds = funding?.data?.map((item) => item.id) ?? [];
      const [estimateFiles, payments] = await Promise.all([
        estimateIds.length ? supabase.from("estimate_files").select("id,file_name,storage_path").in("estimate_id", estimateIds) : null,
        fundingIds.length ? supabase.from("funding_draws").select("id,description,trigger_label,date_funded,amount_funded,draw_number")
          .in("funding_id", fundingIds).is("loan_id", null).gt("amount_funded", 0).order("date_funded", { ascending: false }) : null,
      ]);
      if (estimateFiles?.error) throw estimateFiles.error;
      if (payments?.error) throw payments.error;
      return {
        documents: [
          ...(documents?.data ?? []).map((file) => ({ ...file, bucket: "deal-files" })),
          ...(estimateFiles?.data ?? []).map((file) => ({ id: file.id, name: file.file_name, storage_path: file.storage_path, bucket: "estimate-files" })),
        ],
        payments: (payments?.data ?? []).map((payment) => ({
          id: payment.id,
          reference: payment.description || payment.trigger_label || `Draw ${payment.draw_number}`,
          date: payment.date_funded,
          amount: Number(payment.amount_funded),
        })),
      };
    },
  });

  async function save(patch: Partial<Contact>) {
    setSaving(true);
    try {
      await update(contact.id, patch);
      await qc.invalidateQueries({ queryKey: ["contact-profile", contact.id] });
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the customer profile.");
      return false;
    } finally { setSaving(false); }
  }

  async function addContact(event: FormEvent) {
    event.preventDefault();
    if (!person.name.trim()) return;
    const id = crypto.randomUUID();
    const saved = await save({
      related_contacts: [...people, { id, name: person.name.trim(), email: person.email.trim() || null, phone: person.phone.trim() || null, role: person.role.trim() || null }],
      primary_contact_id: contact.primary_contact_id ?? id,
    });
    if (saved) setPerson(blankPerson);
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Related contacts</h2>
        {people.length === 0 && <p className="text-sm text-muted-foreground">No related contacts yet.</p>}
        {people.map((entry) => <article key={entry.id} className="space-y-1 rounded-md border p-3 text-sm">
          <strong>{entry.name}</strong>{entry.role && <span> · {entry.role}</span>}
          <p className="text-muted-foreground">{[entry.email, entry.phone].filter(Boolean).join(" · ")}</p>
          {entry.id === contact.primary_contact_id ? <span className="text-xs font-medium text-primary">Primary contact</span> :
            can.edit ? <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => void save({ primary_contact_id: entry.id })}>Set primary contact</Button> : null}
        </article>)}
        {can.edit && <form className="grid gap-2 sm:grid-cols-2" onSubmit={addContact}>
          <Input aria-label="Related contact name" placeholder="Name" required value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
          <Input aria-label="Related contact role" placeholder="Role" value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })} />
          <Input type="email" aria-label="Related contact email" placeholder="Email" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} />
          <Input aria-label="Related contact phone" placeholder="Phone" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} />
          <Button type="submit" variant="outline" disabled={saving} className="sm:col-span-2">Add related contact</Button>
        </form>}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Projects</h2>
        {projects.isError && <p role="alert" className="text-sm text-destructive">Projects could not be loaded.</p>}
        {!projects.isLoading && !projects.isError && !visibleIds.length && !customerDeals.isLoading && <p className="text-sm text-muted-foreground">No projects linked yet.</p>}
        <ul className="space-y-2 text-sm">{(projects.data ?? []).filter((project) => visibleIds.includes(project.id)).map((project) => <li key={project.id} className="flex items-center justify-between gap-2">
          <Link className="text-primary hover:underline" to="/projects/$projectId" params={{ projectId: project.id }}>{project.name}</Link>
          {can.edit && ids.includes(project.id) && <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void save({ linked_project_ids: ids.filter((id) => id !== project.id) })}>Unlink</Button>}
        </li>)}</ul>
        {can.edit && <form className="flex flex-wrap items-center gap-2" onSubmit={async (event) => {
          event.preventDefault();
          if (projectId && await save({ linked_project_ids: [...ids, projectId] })) setProjectId("");
        }}>
          <select aria-label="Project to link" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="">Select a project</option>
            {projects.data?.filter((project) => !visibleIds.includes(project.id)).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <Button type="submit" variant="outline" disabled={!projectId || saving}>Link project</Button>
        </form>}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Deals</h2>
        {customerDeals.isError && <p role="alert">Deals could not be loaded.</p>}
        {customerDeals.data?.length === 0 && <p className="text-sm text-muted-foreground">No accessible deals linked.</p>}
        <ul className="space-y-2 text-sm">{customerDeals.data?.map((deal) => <li key={deal.id}>
          <Link to="/deals/$dealId" params={{ dealId: deal.id }} className="text-primary hover:underline">{[deal.address, deal.city, deal.state].filter(Boolean).join(", ")}</Link>
        </li>)}</ul>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Documents</h2>
        {can.edit && !!customerDeals.data?.length && <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Document Vault deal" className="h-9 rounded-md border bg-background px-2 text-sm" value={uploadDeal || customerDeals.data[0].id} onChange={(event) => setUploadDeal(event.target.value)}>
            {customerDeals.data.map((deal) => <option key={deal.id} value={deal.id}>{deal.address}</option>)}
          </select>
          <label className="cursor-pointer rounded-md border px-3 py-2 text-sm">
            {uploading ? "Uploading…" : "Upload to Document Vault"}
            <input className="sr-only" type="file" disabled={uploading} aria-label="Upload to Document Vault" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadDocument(file);
            }} />
          </label>
        </div>}
        {can.edit && customerDeals.data?.length === 0 && <p className="text-xs text-muted-foreground">Link a deal to upload to its Document Vault.</p>}
        {assets.isError && <p role="alert" className="text-sm text-destructive">Linked documents could not be loaded.</p>}
        {assets.data?.documents.length === 0 && <p className="text-sm text-muted-foreground">No documents on linked projects or deals.</p>}
        <ul className="space-y-2 text-sm">{assets.data?.documents.map((document) => <li key={document.id}>
          <button type="button" className="text-primary hover:underline" onClick={async () => {
            if (!document.storage_path) return;
            const { data, error } = await supabase.storage.from(document.bucket).createSignedUrl(document.storage_path, 300);
            if (error) toast.error("Could not open the document.");
            else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
          }}>{document.name}</button>
        </li>)}</ul>
      </section>

      {can.deal_financials && <>
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Payments</h2>
        {assets.isError && <p role="alert" className="text-sm text-destructive">Linked payments could not be loaded.</p>}
        {assets.data && <p className="text-sm font-medium">Recorded client payments on linked deals: {money.format(assets.data.payments.reduce((sum, bill) => sum + bill.amount, 0))}</p>}
        <ul className="space-y-2 text-sm">{assets.data?.payments.map((bill) => <li key={bill.id} className="flex justify-between gap-2 border-b pb-1">
          <span>{bill.reference}{bill.date && ` · ${bill.date}`}</span><strong>{money.format(bill.amount)}</strong>
        </li>)}</ul>
      </section></>}
    </div>
  );
}
