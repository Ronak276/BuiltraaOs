import { useEffect, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AuthForm } from "./auth-form";
import { supabase } from "@/integrations/supabase/client";
import { BrandLogo } from "./brand-logo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode?: "signin" | "signup";
}

export function AuthDialog({ open, onOpenChange, initialMode = "signin" }: Props) {
  const [, setSessionTick] = useState(0);

  // Close automatically if a session shows up (e.g. Google OAuth returns)
  useEffect(() => {
    if (!open) return;
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") {
        onOpenChange(false);
        setSessionTick((t) => t + 1);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [open, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6 sm:p-8">
        <div className="mb-5">
          <BrandLogo height={32} />
        </div>
        <AuthForm
          initialMode={initialMode}
          showHomeLink={false}
          onSuccess={(kind) => {
            onOpenChange(false);
            // Let the route guards/navigate handle redirect via the route
            window.location.assign(kind === "signup" ? "/onboarding" : "/dashboard");
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
