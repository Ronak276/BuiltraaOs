import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";

type RecoveryState = "checking" | "ready" | "invalid";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Builtraa — Set new password" },
      { name: "description", content: "Set a new password for your Builtraa account." },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recoveryState, setRecoveryState] = useState<RecoveryState>("checking");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const setReady = () => {
      if (!active) return;
      setRecoveryState("ready");
      setErrorMsg(null);
    };

    const setInvalid = (message: string) => {
      if (!active) return;
      setRecoveryState("invalid");
      setErrorMsg(message);
    };

    const stripRecoveryParams = () => {
      const url = new URL(window.location.href);
      url.hash = "";
      url.searchParams.delete("code");
      url.searchParams.delete("token_hash");
      url.searchParams.delete("type");
      window.history.replaceState({}, document.title, url.toString());
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session) {
        setReady();
      }
    });

    const initializeRecovery = async () => {
      const url = new URL(window.location.href);
      const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      const authCode = url.searchParams.get("code");
      const tokenHash = url.searchParams.get("token_hash");
      const resetType = url.searchParams.get("type");

      try {
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          stripRecoveryParams();
          setReady();
          return;
        }

        if (authCode) {
          const { error } = await supabase.auth.exchangeCodeForSession(authCode);
          if (error) throw error;
          stripRecoveryParams();
          setReady();
          return;
        }

        if (tokenHash && resetType === "recovery") {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });
          if (error) throw error;
          stripRecoveryParams();
          setReady();
          return;
        }

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (data.session) {
          setReady();
          return;
        }

        setInvalid("This reset link is invalid or has expired. Request a new one.");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not validate this reset link";
        setInvalid(
          msg.toLowerCase().includes("expired") || msg.toLowerCase().includes("invalid")
            ? msg
            : "This reset link is invalid or has expired. Request a new one.",
        );
      }
    };

    initializeRecovery();

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);

    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success("Password updated. Signing you in…");
      navigate({ to: "/dashboard" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update password";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen blueprint-grid flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-card border border-border rounded-xl p-8 shadow-xl shadow-primary/5">
        <Link to="/" className="inline-block mb-8">
          <BrandLogo height={36} />
        </Link>
        <h1 className="font-display font-extrabold text-2xl mb-1">Set a new password</h1>
        <p className="text-sm text-muted-foreground mb-6">
          {recoveryState === "ready"
            ? "Choose a new password for your account."
            : recoveryState === "invalid"
              ? "Your reset link needs to be replaced before you can continue."
              : "Validating your reset link…"}
        </p>

        {errorMsg && (
          <div className="mb-4 border border-destructive/40 bg-destructive/10 rounded-md p-3 text-xs text-destructive">
            {errorMsg}
          </div>
        )}

        {recoveryState === "ready" ? (
          <form onSubmit={submit} className="space-y-3">
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                placeholder="New password"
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
              {busy ? "..." : "Update password"}
            </button>
          </form>
        ) : recoveryState === "invalid" ? (
          <Link
            to="/forgot-password"
            className="flex w-full items-center justify-center rounded-md border border-border bg-muted/40 px-3 py-2.5 text-sm font-display font-bold text-foreground transition hover:bg-muted"
          >
            Send a fresh reset link
          </Link>
        ) : (
          <div className="rounded-md border border-border bg-muted/30 px-3 py-3 text-sm text-muted-foreground">
            Checking your recovery session…
          </div>
        )}

        <Link
          to="/auth"
          className="block w-full text-center text-xs text-muted-foreground hover:text-foreground mt-6"
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
