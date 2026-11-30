import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Builtraa — Reset password" },
      { name: "description", content: "Reset your Builtraa password." },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      setSent(true);
      toast.success("Reset link sent. Check your email.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send reset link";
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
        <h1 className="font-display font-extrabold text-2xl mb-1">Forgot your password?</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Enter your email and we'll send a reset link.
        </p>

        {sent ? (
          <div className="border border-primary/30 bg-primary/5 rounded-md p-4">
            <p className="text-sm font-display font-bold text-primary">Check your inbox</p>
            <p className="text-xs text-muted-foreground mt-1">
              We sent a reset link to <span className="text-foreground">{email}</span>. Click it to set a new password.
            </p>
          </div>
        ) : (
          <>
            {errorMsg && (
              <div className="mb-4 border border-destructive/40 bg-destructive/10 rounded-md p-3 text-xs text-destructive">
                {errorMsg}
              </div>
            )}
            <form onSubmit={submit} className="space-y-3">
              <input
                type="email"
                required
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-input/40 border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/20"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full brand-gradient text-white font-display font-bold text-sm py-2.5 rounded-md hover:opacity-95 transition disabled:opacity-50 shadow-md shadow-primary/20"
              >
                {busy ? "..." : "Send reset link"}
              </button>
            </form>
          </>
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
