import { useEffect, useState } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type ConfirmOptions = {
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type Pending = ConfirmOptions & { resolve: (v: boolean) => void };

let emit: ((p: Pending) => void) | null = null;

export function confirm(opts: ConfirmOptions | string): Promise<boolean> {
  const options = typeof opts === "string" ? { description: opts } : opts;
  return new Promise((resolve) => {
    if (!emit) {
      // Fallback if host not mounted
      resolve(window.confirm(options.description ?? options.title ?? "Are you sure?"));
      return;
    }
    emit({ ...options, resolve });
  });
}

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    emit = (p) => setPending(p);
    return () => {
      emit = null;
    };
  }, []);

  const close = (value: boolean) => {
    pending?.resolve(value);
    setPending(null);
  };

  const destructive = pending?.destructive ?? false;

  return (
    <AlertDialog open={!!pending} onOpenChange={(o) => !o && close(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-start gap-3">
            <div
              className={
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full " +
                (destructive
                  ? "bg-destructive/10 text-destructive"
                  : "bg-muted text-muted-foreground")
              }
              aria-hidden="true"
            >
              {destructive ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <HelpCircle className="h-4 w-4" />
              )}
            </div>
            <div className="flex-1 space-y-1.5">
              <AlertDialogTitle className="text-base leading-snug">
                {pending?.title ?? "Are you sure?"}
              </AlertDialogTitle>
              {pending?.description && (
                <AlertDialogDescription className="text-sm leading-relaxed">
                  {pending.description}
                </AlertDialogDescription>
              )}
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => close(false)}>
            {pending?.cancelLabel ?? "Cancel"}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => close(true)}
            className={destructive ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}
          >
            {pending?.confirmLabel ?? "Confirm"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
