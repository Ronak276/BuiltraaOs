import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { toast } from "sonner";

type Mode = "signin" | "signup";

const DUPLICATE_PATTERNS = [
  "already registered",
  "already exists",
  "user already",
  "duplicate",
  "email_exists",
];

function isDuplicateEmailError(msg: string): boolean {
  const m = msg.toLowerCase();
  return DUPLICATE_PATTERNS.some((p) => m.includes(p));
}

export interface AuthFormProps {
  initialMode?: Mode;
  /** Called after successful sign-in (or sign-up). Defaults to navigating to /dashboard or /onboarding. */
  onSuccess?: (kind: "signin" | "signup") => void;
  /** Shown in the header area; pass null to hide */
  showHomeLink?: boolean;
}

export function AuthForm({ initialMode = "signin", onSuccess, showHomeLink = true }: AuthFormProps) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);

  useEffect(() => {
    setErrorMsg(null);
    setDuplicate(false);
  }, [mode]);

  const success = (kind: "signin" | "signup") => {
    if (onSuccess) return onSuccess(kind);
    navigate({ to: kind === "signup" ? "/onboarding" : "/dashboard" });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setDuplicate(false);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/onboarding` },
        });
        if (error) throw error;
        toast.success("Account created. Let's set up your profile…");
        success("signup");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        success("signin");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Auth failed";
      if (mode === "signup" && isDuplicateEmailError(msg)) {
        setDuplicate(true);
        setErrorMsg(null);
      } else {
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
        },
      });
      if (error) throw error;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google sign-in failed";
      toast.error(msg);
      setErrorMsg(msg);
      setBusy(false);
    }
  };

  return (
    <div>
      <h2 className="font-display font-extrabold text-2xl mb-1">
        {mode === "signin" ? "Sign in to Builtraa" : "Create your Builtraa account"}
      </h2>
      <p className="text-sm text-muted-foreground mb-5">
        {mode === "signin" ? "Welcome back." : "Start managing jobs in minutes."}
      </p>

      {duplicate && (
        <div className="mb-4 border border-amber-500/40 bg-amber-500/10 rounded-md p-3">
          <p className="text-sm font-display font-bold text-amber-600 dark:text-amber-400">
            An account already exists for this email
          </p>
          <p className="text-xs text-muted-foreground mt-1 mb-2">
            Looks like <span className="text-foreground">{email}</span> is already registered. Sign in instead, or reset your password.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode("signin")}
              className="brand-gradient text-white text-xs font-display font-bold px-3 py-1.5 rounded-sm"
            >
              Sign in instead
            </button>
            <Link
              to="/forgot-password"
              className="border border-border bg-card text-xs font-medium px-3 py-1.5 rounded-sm hover:border-primary/40"
            >
              Reset password
            </Link>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="mb-4 border border-destructive/40 bg-destructive/10 rounded-md p-3 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      <button
        type="button"
        onClick={google}
        disabled={busy}
        className="w-full flex items-center justify-center gap-2.5 border border-border bg-card hover:bg-accent/60 rounded-md py-2.5 text-sm font-medium hover:border-primary/40 transition mb-4 shadow-xs disabled:opacity-50"
      >
        <svg className="size-4 shrink-0" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
          />
        </svg>
        {busy ? "Connecting to Google..." : "Continue with Google"}
      </button>

      <div className="flex items-center gap-3 mb-4">
        <div className="flex-1 h-px bg-border" />
        <span className="text-[10px] font-mono uppercase text-muted-foreground">or</span>
        <div className="flex-1 h-px bg-border" />
      </div>

      <form onSubmit={submit} className="space-y-3">
        <input
          type="email"
          required
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full bg-input/40 border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/20"
        />
        <div className="relative">
          <input
            type={showPassword ? "text" : "password"}
            required
            minLength={6}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full bg-input/40 border border-border rounded-md px-3 py-2 pr-16 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground hover:text-primary px-1.5 py-1"
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="w-full brand-gradient text-white font-display font-bold text-sm py-2.5 rounded-md hover:opacity-95 transition disabled:opacity-50 shadow-md shadow-primary/20"
        >
          {busy ? "..." : mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>

      <div className="mt-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          {mode === "signin" ? "No account? Create one" : "Already signed up? Sign in"}
        </button>
        {mode === "signin" && (
          <Link to="/forgot-password" className="text-xs text-muted-foreground hover:text-primary">
            Forgot password?
          </Link>
        )}
      </div>

      {showHomeLink && (
        <div className="mt-5 pt-4 border-t border-border">
          <Link
            to="/"
            className="text-xs font-mono uppercase tracking-wider text-muted-foreground hover:text-primary"
          >
            ← Back to home
          </Link>
        </div>
      )}
    </div>
  );
}
