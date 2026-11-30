import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";
import { getInviteDetails, acceptTeamInvite, setupInviteAccount } from "@/lib/team-members.functions";
import {
  Users, CheckCircle2, ShieldCheck, ArrowRight, Loader2,
  AlertCircle, Lock, Mail, User as UserIcon, Building2, Eye, EyeOff
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/accept-invite")({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === "string" ? search.token : "",
  }),
  head: () => ({
    meta: [
      { title: "Builtraa — Accept Team Invitation" },
      { name: "description", content: "Join your company workspace on Builtraa." },
    ],
  }),
  component: AcceptInvitePage,
});

function AcceptInvitePage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();

  const fetchInviteFn = useServerFn(getInviteDetails);
  const acceptInviteFn = useServerFn(acceptTeamInvite);
  const setupAccountFn = useServerFn(setupInviteAccount);

  const [currentUser, setCurrentUser] = useState<{ id: string; email?: string } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Form states for new or existing user
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setCurrentUser(data.user ? { id: data.user.id, email: data.user.email } : null);
      setAuthChecked(true);
    });
  }, []);

  const { data: invite, isLoading, error } = useQuery({
    queryKey: ["team-invite", token],
    enabled: !!token,
    queryFn: () => fetchInviteFn({ data: { token } }),
  });

  // If invited email already has an account in the system, automatically default to Sign In
  useEffect(() => {
    if (invite?.valid && (invite as any).userExists) {
      setMode("signin");
    }
  }, [invite]);

  const handleAcceptLoggedIn = async () => {
    if (!currentUser || !invite?.valid) return;
    setSubmitting(true);
    try {
      await acceptInviteFn({
        data: {
          token,
          userId: currentUser.id,
          fullName: fullName || currentUser.email?.split("@")[0],
        },
      });
      toast.success(`Welcome to ${invite.companyName}!`);
      navigate({ to: "/dashboard" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to accept invitation");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAuthAndAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite?.valid) return;
    if (!password || password.length < 6) {
      return toast.error("Password must be at least 6 characters");
    }
    if (mode === "signup" && !fullName.trim()) {
      return toast.error("Please enter your full name");
    }

    setSubmitting(true);
    try {
      let activeUserId = "";

      if (mode === "signup") {
        const setupRes = await setupAccountFn({
          data: {
            token,
            password,
            fullName: fullName.trim(),
          },
        });

        if (setupRes.needSignIn) {
          setMode("signin");
          throw new Error("An account already exists for this email. Please enter your existing password to join the team.");
        }

        const { data: signData, error: signErr } = await supabase.auth.signInWithPassword({
          email: invite.email,
          password,
        });
        if (signErr) throw signErr;
        activeUserId = signData.user?.id || setupRes.userId || "";
      } else {
        const { data: signData, error: signErr } = await supabase.auth.signInWithPassword({
          email: invite.email,
          password,
        });
        if (signErr) throw signErr;
        activeUserId = signData.user?.id || "";
      }

      await acceptInviteFn({
        data: {
          token,
          userId: activeUserId || undefined,
          fullName: fullName.trim() || invite.email.split("@")[0],
        },
      });

      toast.success(`Welcome to ${invite.companyName}!`);
      navigate({ to: "/dashboard" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not complete account setup");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setCurrentUser(null);
  };

  if (!token) {
    return (
      <div className="min-h-screen blueprint-grid flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 shadow-xl text-center space-y-4">
          <div className="size-12 rounded-2xl bg-destructive/10 text-destructive grid place-items-center mx-auto">
            <AlertCircle className="size-6" />
          </div>
          <h2 className="font-display font-bold text-xl">Missing Invitation Token</h2>
          <p className="text-sm text-muted-foreground">
            Please use the complete invitation link provided in your invite email.
          </p>
          <Button asChild className="w-full">
            <Link to="/auth">Go to Sign In</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (isLoading || !authChecked) {
    return (
      <div className="min-h-screen blueprint-grid flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 shadow-xl text-center space-y-4">
          <Loader2 className="size-8 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground font-medium">Verifying invitation…</p>
        </div>
      </div>
    );
  }

  if (!invite?.valid) {
    return (
      <div className="min-h-screen blueprint-grid flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 shadow-xl text-center space-y-4">
          <div className="size-12 rounded-2xl bg-accent-amber/15 text-accent-amber grid place-items-center mx-auto">
            <AlertCircle className="size-6" />
          </div>
          <h2 className="font-display font-bold text-xl">Invitation Notice</h2>
          <p className="text-sm text-muted-foreground">
            {invite?.error || "This invitation link is invalid or has already been accepted."}
          </p>
          <Button asChild className="w-full mt-2">
            <Link to="/dashboard">Go to Dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  const isMatchingUser =
    currentUser && currentUser.email?.toLowerCase() === invite.email.toLowerCase();

  return (
    <div className="min-h-screen blueprint-grid flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-card border border-border rounded-2xl p-8 shadow-2xl shadow-primary/5 space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between pb-4 border-b border-border/60">
          <Link to="/">
            <BrandLogo height={32} />
          </Link>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-mono uppercase tracking-wider font-semibold">
            <ShieldCheck className="size-3.5" /> Official Invite
          </span>
        </div>

        {/* Company & Role Greeting */}
        <div className="space-y-2">
          <div className="size-12 rounded-2xl bg-primary/10 text-primary grid place-items-center mb-3">
            <Building2 className="size-6" />
          </div>
          <h1 className="font-display font-bold text-2xl tracking-tight text-foreground">
            Join {invite.companyName}
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            <strong>{invite.inviterName}</strong> has invited you to collaborate as{" "}
            <span className="font-semibold text-foreground">{invite.roleLabel}</span>.
          </p>
        </div>

        {/* Optional Custom Message from Inviter */}
        {invite.message && (
          <div className="bg-muted/40 border-l-4 border-primary p-3.5 rounded-r-lg text-sm text-foreground italic">
            "{invite.message}"
          </div>
        )}

        {/* Recipient Details Badge */}
        <div className="bg-muted/30 border border-border rounded-xl p-3.5 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Mail className="size-4 text-primary shrink-0" />
            <span className="truncate font-mono">{invite.email}</span>
          </div>
          <span className="font-semibold px-2 py-0.5 rounded bg-primary/10 text-primary">
            {invite.roleLabel}
          </span>
        </div>

        {/* State 1: User is already logged in with the matching email */}
        {isMatchingUser ? (
          <div className="space-y-4 pt-2">
            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-start gap-3">
              <CheckCircle2 className="size-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-950 dark:text-emerald-200">
                <p className="font-semibold">Signed in as {currentUser.email}</p>
                <p className="mt-0.5 text-emerald-800 dark:text-emerald-300">
                  Click below to activate your team access and enter the workspace.
                </p>
              </div>
            </div>

            <Button
              onClick={handleAcceptLoggedIn}
              disabled={submitting}
              className="w-full h-11 text-sm font-display font-bold uppercase tracking-wider gap-2 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Activating access…
                </>
              ) : (
                <>
                  Accept Invitation & Enter Dashboard <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </div>
        ) : currentUser ? (
          /* State 2: User is logged in, but with a different email */
          <div className="space-y-4 pt-2">
            <div className="bg-accent-amber/15 border border-accent-amber/30 rounded-xl p-4 flex items-start gap-3">
              <AlertCircle className="size-5 text-accent-amber shrink-0 mt-0.5" />
              <div className="text-xs text-foreground space-y-1">
                <p className="font-semibold">Signed in as {currentUser.email}</p>
                <p className="text-muted-foreground">
                  This invitation was sent to <strong>{invite.email}</strong>. You can accept and join with your current account ({currentUser.email}) or sign out to switch accounts.
                </p>
              </div>
            </div>

            <Button
              onClick={handleAcceptLoggedIn}
              disabled={submitting}
              className="w-full h-11 text-sm font-display font-bold uppercase tracking-wider gap-2 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Activating access…
                </>
              ) : (
                <>
                  Join Team as {currentUser.email} <ArrowRight className="size-4" />
                </>
              )}
            </Button>

            <Button variant="outline" onClick={handleSignOut} className="w-full text-xs">
              Sign out and continue as {invite.email}
            </Button>
          </div>
        ) : (
          /* State 3: User is not logged in yet — Provide fast signup or signin */
          <form onSubmit={handleAuthAndAccept} className="space-y-4 pt-2">
            <div className="flex border-b border-border text-sm mb-4">
              <button
                type="button"
                onClick={() => setMode("signup")}
                className={`flex-1 pb-2.5 font-semibold text-center border-b-2 transition ${
                  mode === "signup"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => setMode("signin")}
                className={`flex-1 pb-2.5 font-semibold text-center border-b-2 transition ${
                  mode === "signin"
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                Sign In
              </button>
            </div>

            {(invite as any)?.userExists && mode === "signin" && (
              <div className="bg-primary/10 border border-primary/20 rounded-lg p-2.5 text-xs text-foreground mb-2 flex items-center gap-2">
                <CheckCircle2 className="size-4 text-primary shrink-0" />
                <span>You already have an account with this email. Enter your password to join this team.</span>
              </div>
            )}

            {mode === "signup" && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  Your Full Name
                </label>
                <div className="relative">
                  <UserIcon className="size-4 text-muted-foreground absolute left-3 top-3" />
                  <Input
                    autoFocus
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="First and last name"
                    className="pl-9 h-10"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                Email Address
              </label>
              <div className="relative">
                <Mail className="size-4 text-muted-foreground absolute left-3 top-3" />
                <Input
                  disabled
                  value={invite.email}
                  className="pl-9 h-10 bg-muted/40 cursor-not-allowed opacity-90"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  {mode === "signup" ? "Create Password" : "Password"}
                </label>
                {mode === "signin" && (
                  <Link to="/forgot-password" className="text-xs text-primary hover:underline">
                    Forgot?
                  </Link>
                )}
              </div>
              <div className="relative">
                <Lock className="size-4 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
                <Input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "signup" ? "At least 6 characters" : "Enter password"}
                  className="pl-9 pr-10 h-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="w-full h-11 text-sm font-display font-bold uppercase tracking-wider gap-2 shadow-sm mt-4"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Activating…
                </>
              ) : mode === "signup" ? (
                <>
                  Create Account & Join Team <ArrowRight className="size-4" />
                </>
              ) : (
                <>
                  Sign In & Join Team <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
