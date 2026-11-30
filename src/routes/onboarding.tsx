import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";
import { syncSignupToPipedrive } from "@/lib/pipedrive-sync.functions";
import { Check, ArrowRight, ArrowLeft, Sparkles, Info } from "lucide-react";
import { ROLE_OPTIONS, ROLE_INFO, type UserRole } from "@/lib/user-role";

export const Route = createFileRoute("/onboarding")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  head: () => ({ meta: [{ title: "Builtraa — Complete your profile" }] }),
  component: OnboardingPage,
});

const USER_TYPES = [
  { value: "developer", label: "Developer" },
  { value: "builder_gc", label: "Builder / GC" },
  { value: "investor", label: "Investor" },
  { value: "landowner", label: "Landowner / Homeowner" },
  { value: "other", label: "Other" },
] as const;

const VOLUMES = ["1-2", "3-5", "6-10", "10+"] as const;

const STEPS = ["About you", "Your work", "Finishing touches"] as const;

function OnboardingPage() {
  const navigate = useNavigate();
  const { user } = Route.useRouteContext();
  const pipedriveSync = useServerFn(syncSignupToPipedrive);

  const [step, setStep] = useState(0);
  const [fullName, setFullName] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [phone, setPhone] = useState("");
  const [userRole, setUserRole] = useState<UserRole | "">("");
  const [showRoleInfo, setShowRoleInfo] = useState(false);
  const [userType, setUserType] = useState<string>("");
  const [primaryUseCase, setPrimaryUseCase] = useState("");
  const [annualVolume, setAnnualVolume] = useState<string>("");
  const [heardAbout, setHeardAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
      if (!data) return;

      // Active team members bypass onboarding wizard automatically
      const { data: member } = await supabase
        .from("company_members")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

      if (data.onboarding_completed || member) {
        if (!data.onboarding_completed) {
          await supabase
            .from("profiles")
            .update({ onboarding_completed: true, role_confirmed: true })
            .eq("id", user.id);
        }
        navigate({ to: "/dashboard" });
        return;
      }
      setFullName(data.full_name ?? data.display_name ?? "");
      setCompany(data.company ?? "");
      setRole(data.role ?? "");
      setPhone(data.phone ?? "");
      if (data.user_role === "homeowner" || data.user_role === "pro") setUserRole(data.user_role);
      setUserType(data.user_type ?? "");
      setPrimaryUseCase(data.primary_use_case ?? "");
      setAnnualVolume(data.annual_volume ?? "");
      setHeardAbout(data.heard_about ?? "");
    })();
  }, [user.id, navigate]);

  const goNext = () => {
    if (step === 0) {
      if (!fullName.trim()) return toast.error("Please add your name so we know what to call you");
    }
    if (step === 1) {
      if (!userRole) return toast.error("Pick the option that best describes you");
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) { setStep(0); return toast.error("Full name is required"); }
    if (!userRole) { setStep(1); return toast.error("Please tell us which best describes you"); }
    setBusy(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: fullName.trim(),
          display_name: fullName.trim(),
          company: company.trim() || null,
          role: role.trim() || null,
          phone: phone.trim() || null,
          user_role: userRole,
          role_confirmed: true,
          user_type: userType || null,
          primary_use_case: primaryUseCase.trim() || null,
          annual_volume: annualVolume || null,
          heard_about: heardAbout.trim() || null,
          onboarding_completed: true,
        })
        .eq("id", user.id);
      if (error) throw error;

      // Fire-and-forget Pipedrive sync. Must NOT block entry.
      void Promise.resolve(pipedriveSync()).catch((e: unknown) => {
        console.warn("[pipedrive] background sync failed", e);
      });

      setDone(true);
      toast.success("Welcome to Builtraa");
      setTimeout(() => navigate({ to: "/dashboard" }), 1400);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen blueprint-grid flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-card border border-border rounded-2xl p-8 md:p-10 shadow-xl shadow-primary/5">
        <BrandLogo height={32} />

        {done ? (
          <ConfirmationState name={fullName.trim().split(" ")[0]} />
        ) : (
          <>
            <div className="mt-7 mb-2 flex items-baseline justify-between">
              <h1 className="font-display font-extrabold text-2xl tracking-tight">
                {step === 0 && "Let's get you set up"}
                {step === 1 && "Tell us about your work"}
                {step === 2 && "Almost there"}
              </h1>
              <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                Step {step + 1} / {STEPS.length}
              </span>
            </div>
            <p className="text-sm text-muted-foreground mb-6">
              {step === 0 && "A few basics so Builtraa knows who you are."}
              {step === 1 && "We'll tailor the workspace to how you build."}
              {step === 2 && "Optional details that help us improve Builtraa."}
            </p>

            <Stepper current={step} />

            <form onSubmit={submit} className="space-y-5 mt-7">
              {step === 0 && (
                <>
                  <Field label="Full name" required helper="How we'll address you inside Builtraa.">
                    <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} placeholder="Alex Rivera" />
                  </Field>
                  <div>
                    <label className={labelCls}>Email</label>
                    <input value={user.email ?? ""} disabled className={`${inputCls} opacity-60 mt-1.5`} />
                    <p className={helperCls}>Linked to your account.</p>
                  </div>
                  <Field label="Phone" helper="Optional — only used if we need to reach you about your account.">
                    <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="(555) 123-4567" />
                  </Field>
                </>
              )}

              {step === 1 && (
                <>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className={labelCls}>Which best describes you?<span className="text-primary ml-1">*</span></label>
                      <button
                        type="button"
                        aria-label="What do these mean?"
                        onClick={() => setShowRoleInfo((s) => !s)}
                        className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-muted-foreground hover:text-primary"
                      >
                        <Info className="w-3.5 h-3.5" /> What's this?
                      </button>
                    </div>
                    <p className={helperCls}>This sets which dashboard and tools you see.</p>
                    {showRoleInfo && (
                      <div className="mt-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground leading-relaxed">
                        {ROLE_INFO}
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-2 mt-3">
                      {ROLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setUserRole(opt.value)}
                          className={`border rounded-lg px-4 py-3 text-left transition ${
                            userRole === opt.value
                              ? "border-primary bg-primary/10 text-foreground shadow-sm ring-1 ring-primary/20"
                              : "border-border bg-background hover:border-primary/40"
                          }`}
                        >
                          <span className="block text-sm font-medium">{opt.title}</span>
                          <span className="block text-xs text-muted-foreground mt-0.5">{opt.blurb}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>
                      Which best describes your work? <span className="text-muted-foreground normal-case">(optional)</span>
                    </label>
                    <p className={helperCls}>Helps us tailor tips and defaults.</p>
                    <div className="grid grid-cols-2 gap-2 mt-3">
                      {USER_TYPES.map((t) => (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => setUserType(t.value)}
                          className={`border rounded-lg px-3 py-2.5 text-sm text-left transition ${
                            userType === t.value
                              ? "border-primary bg-primary/10 text-foreground shadow-sm ring-1 ring-primary/20"
                              : "border-border bg-background hover:border-primary/40"
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Company" helper="Optional.">
                      <input value={company} onChange={(e) => setCompany(e.target.value)} className={inputCls} placeholder="Acme Builders" />
                    </Field>
                    <Field label="Role / Title" helper="Optional.">
                      <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Project Manager" className={inputCls} />
                    </Field>
                  </div>

                  <Field label="Projects per year" helper="Rough estimate — helps us right-size defaults.">
                    <div className="grid grid-cols-4 gap-2 mt-1">
                      {VOLUMES.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setAnnualVolume(v)}
                          className={`border rounded-lg px-2 py-2.5 text-sm font-mono transition ${
                            annualVolume === v
                              ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/20"
                              : "border-border bg-background hover:border-primary/40"
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </Field>
                </>
              )}

              {step === 2 && (
                <>
                  <Field label="What will you use Builtraa for?" helper="One sentence is plenty — this helps us prioritize the roadmap.">
                    <textarea
                      value={primaryUseCase}
                      onChange={(e) => setPrimaryUseCase(e.target.value)}
                      rows={3}
                      placeholder="e.g. Managing draw schedules and subs across spec builds"
                      className={`${inputCls} resize-none`}
                    />
                  </Field>
                  <Field label="How did you hear about us?" helper="Optional.">
                    <input value={heardAbout} onChange={(e) => setHeardAbout(e.target.value)} className={inputCls} placeholder="Referral, search, podcast…" />
                  </Field>
                </>
              )}

              <div className="flex items-center gap-3 pt-3">
                {step > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.max(0, s - 1))}
                    className="inline-flex items-center gap-1.5 border border-border bg-background hover:border-primary/40 text-sm font-medium px-4 py-2.5 rounded-md transition"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                )}
                {step < STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={goNext}
                    className="ml-auto inline-flex items-center gap-1.5 brand-gradient text-white font-display font-bold text-sm px-5 py-2.5 rounded-md hover:opacity-95 transition shadow-md shadow-primary/20"
                  >
                    Continue <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={busy}
                    className="ml-auto inline-flex items-center gap-1.5 brand-gradient text-white font-display font-bold text-sm px-5 py-2.5 rounded-md hover:opacity-95 transition disabled:opacity-50 shadow-md shadow-primary/20"
                  >
                    {busy ? "Saving…" : "Enter Builtraa"} <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function Stepper({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-2" aria-label="Onboarding progress">
      {STEPS.map((label, i) => {
        const state = i < current ? "done" : i === current ? "active" : "upcoming";
        return (
          <div key={label} className="flex items-center gap-2 flex-1">
            <div
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                state === "done"
                  ? "bg-primary"
                  : state === "active"
                  ? "bg-primary/70"
                  : "bg-border"
              }`}
            />
          </div>
        );
      })}
    </div>
  );
}

function ConfirmationState({ name }: { name: string }) {
  return (
    <div className="py-10 text-center">
      <div className="mx-auto w-14 h-14 rounded-full brand-gradient flex items-center justify-center shadow-elegant ring-1 ring-white/20">
        <Check className="w-7 h-7 text-white" strokeWidth={2.5} />
      </div>
      <h1 className="font-display font-extrabold text-2xl mt-6 tracking-tight">
        Welcome{name ? `, ${name}` : ""} 👋
      </h1>
      <p className="text-sm text-muted-foreground mt-2 max-w-sm mx-auto">
        Your workspace is ready. Taking you to your dashboard…
      </p>
      <div className="mt-6 inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-muted-foreground">
        <Sparkles className="w-3.5 h-3.5 text-primary" />
        Loading Builtraa
      </div>
    </div>
  );
}

const inputCls =
  "w-full bg-input/40 border border-border rounded-md px-3 py-2.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/20";
const labelCls = "text-[10px] font-mono uppercase tracking-wider text-muted-foreground";
const helperCls = "text-xs text-muted-foreground mt-1.5";

function Field({
  label,
  required,
  helper,
  children,
}: {
  label: string;
  required?: boolean;
  helper?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className={labelCls}>
        {label}
        {required && <span className="text-primary ml-1">*</span>}
      </label>
      <div className="mt-1.5">{children}</div>
      {helper && <p className={helperCls}>{helper}</p>}
    </div>
  );
}
