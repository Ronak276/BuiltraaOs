import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AccountingPane() {
  const qc = useQueryClient();
  const queryKey = ["payment-accounting-preferences"];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("payment_accounting_preferences")
        .select("*")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const field = (name: string) => String(form.get(name) ?? "").trim();
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("Sign in to configure accounting.");
      const { error } = await supabase.from("payment_accounting_preferences").upsert({
        user_id: data.user.id,
        received_account: field("received"),
        paid_out_account: field("paid"),
        class_name: field("class") || null,
        cost_code: field("costCode") || null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey });
      toast.success("Accounting settings saved");
    },
  });
  if (query.isPending) return <p>Loading accounting settings…</p>;
  if (query.isError) return <p role="alert">{query.error.message}</p>;
  return (
    <section className="max-w-xl space-y-4">
      <h2 className="text-xl font-semibold">QuickBooks CSV</h2>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(new FormData(event.currentTarget));
        }}
      >
        <label>
          Received account
          <Input
            name="received"
            defaultValue={query.data?.received_account ?? ""}
            required
            maxLength={150}
          />
        </label>
        <label>
          Paid-out account
          <Input
            name="paid"
            defaultValue={query.data?.paid_out_account ?? ""}
            required
            maxLength={150}
          />
        </label>
        <label>
          Class override
          <Input
            name="class"
            defaultValue={query.data?.class_name ?? ""}
            placeholder="Project name"
            maxLength={150}
          />
        </label>
        <label>
          Default cost code
          <Input name="costCode" defaultValue={query.data?.cost_code ?? ""} maxLength={100} />
        </label>
        {save.isError && <p role="alert">{save.error.message}</p>}
        <Button type="submit" disabled={save.isPending}>
          Save settings
        </Button>
      </form>
    </section>
  );
}
