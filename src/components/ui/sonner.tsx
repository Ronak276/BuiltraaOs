import { Toaster as Sonner } from "sonner";
import { CheckCircle2, XCircle, AlertTriangle, Info, Loader2 } from "lucide-react";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * App-wide toast surface. Standardizes:
 * - placement: top-right (top-center on small screens via Sonner's built-in mobile stacking)
 * - duration: 4s (success/info) — errors linger longer via Sonner defaults
 * - close button + rich colors + tokenized styling
 * - consistent icon set (lucide) across success / error / warning / info / loading
 *
 * Individual `toast.*` call sites don't need to pass styling — everything is
 * centralized here so success/error/info feedback looks the same everywhere.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      position="top-right"
      richColors
      closeButton
      expand
      offset={16}
      gap={10}
      duration={4000}
      visibleToasts={4}
      icons={{
        success: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />,
        error: <XCircle className="h-4 w-4" aria-hidden="true" />,
        warning: <AlertTriangle className="h-4 w-4" aria-hidden="true" />,
        info: <Info className="h-4 w-4" aria-hidden="true" />,
        loading: <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-lg group-[.toaster]:px-4 group-[.toaster]:py-3 group-[.toaster]:text-sm group-[.toaster]:font-medium group-[.toaster]:items-start",
          title: "text-sm font-semibold leading-snug",
          description:
            "group-[.toast]:text-muted-foreground group-[.toast]:text-xs group-[.toast]:leading-relaxed group-[.toast]:mt-0.5",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-md group-[.toast]:text-xs group-[.toast]:font-medium",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground group-[.toast]:rounded-md group-[.toast]:text-xs",
          closeButton:
            "group-[.toast]:border-border group-[.toast]:bg-background group-[.toast]:text-muted-foreground hover:group-[.toast]:text-foreground",
          icon: "group-[.toast]:mt-0.5",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
