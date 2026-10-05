import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Info, ArrowRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ROLE_OPTIONS, ROLE_INFO, type UserRole } from "@/lib/user-role";

/**
 * Blocking, non-dismissible one-time role picker.
 *
 * Shown only to authenticated users whose profiles.role_confirmed is explicitly
 * false — i.e. existing accounts that were backfilled from an ambiguous
 * user_type ('other' / NULL) and defaulted to the 'homeowner' placeholder.
 * Brand-new users confirm their role in the onboarding wizard instead, so they
 * never reach this gate. Fails open: if the flag can't be read it renders
 * nothing rather than locking anyone out.
 */
export function RoleGate() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["profile", "role_confirmed"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      // Check if profile role is already confirmed
      const { data: profile } = await supabase
        .from("profiles")
        .select("role_confirmed, user_type")
        .eq("id", user.id)
        .maybeSingle();

      if (profile?.role_confirmed) {
        return { role_confirmed: true };
      }

      // Active team members inherit their role from their company invitation
      const { data: membership } = await supabase
        .from("company_members")
        .select("id, role, permissions")
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

      if (membership) {
        const rawRole = ((membership.permissions as any)?._industry_role || membership.role || "member").toLowerCase();
        const mappedUserRole: UserRole = rawRole === "owner" ? "homeowner" : "pro";
        const mappedUserType =
          rawRole === "gc"
            ? "builder_gc"
            : rawRole === "capital"
            ? "investor"
            : rawRole === "owner"
            ? "landowner"
            : "developer";

        await supabase
          .from("profiles")
          .update({
            role_confirmed: true,
            onboarding_completed: true,
            user_role: mappedUserRole,
            user_type: profile?.user_type ?? mappedUserType,
          })
          .eq("id", user.id);

        return { role_confirmed: true };
      }

      return profile;
    },
    staleTime: 30_000,
  });

  if (isLoading || !data || data.role_confirmed !== false) return null;

  const choose = async (role: UserRole) => {
    if (busy) return;
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase
        .from("profiles")
        .update({ user_role: role, role_confirmed: true })
        .eq("id", user.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["profile"] });
      await qc.invalidateQueries({ queryKey: ["profile-dashboard"] });
      toast.success("Thanks — your workspace is set.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-background/80 backdrop-blur-md">
      <div className="w-full max-w-lg bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-xl shadow-primary/5">
        <BrandLogo height={28} />

        <div className="mt-6 flex items-start justify-between gap-3">
          <h1 className="font-display font-extrabold text-xl sm:text-2xl tracking-tight">
            One quick thing — which best describes you?
          </h1>
          <button
            type="button"
            aria-label="What do these mean?"
            onClick={() => setShowInfo((s) => !s)}
            className="shrink-0 size-8 grid place-items-center rounded-md text-muted-foreground hover:text-primary hover:bg-accent/60"
          >
            <Info className="size-4" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground mt-1.5">
          This sets which dashboard and tools you see. Pick one to continue.
        </p>

        {showInfo && (
          <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground leading-relaxed">
            {ROLE_INFO}
          </div>
        )}

        <div className="mt-6 space-y-3">
          {ROLE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={busy}
              onClick={() => choose(opt.value)}
              className="group w-full text-left border border-border rounded-xl p-4 bg-background hover:border-primary/50 hover:bg-primary/5 transition disabled:opacity-60 flex items-center justify-between gap-3"
            >
              <span>
                <span className="block font-display font-bold text-sm text-foreground">{opt.title}</span>
                <span className="block text-xs text-muted-foreground mt-0.5">{opt.blurb}</span>
              </span>
              <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary shrink-0" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
