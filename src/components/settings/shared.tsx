import type { LucideIcon } from "lucide-react";

/**
 * Shared visual primitives for the Settings area.
 * Presentation only — no logic or data behaviour lives here.
 */

export function PaneHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 flex-wrap border-b border-border/60 pb-5">
      <div className="flex items-start gap-3 min-w-0">
        {Icon && (
          <div className="size-10 grid place-items-center rounded-xl bg-primary/10 text-primary shrink-0">
            <Icon className="size-5" />
          </div>
        )}
        <div className="min-w-0">
          <h1 className="font-display font-bold text-2xl text-foreground leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  icon: Icon,
  actions,
  children,
  padded = true,
}: {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children: React.ReactNode;
  padded?: boolean;
}) {
  const hasHead = !!title;
  return (
    <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
      {hasHead && (
        <div className="flex items-start justify-between gap-3 sm:gap-4 flex-wrap px-4 sm:px-6 py-4 sm:py-5 border-b border-border/60">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base flex items-center gap-2 text-foreground">
              {Icon && <Icon className="size-4 text-primary" />}
              {title}
            </h3>
            {description && (
              <p className="text-xs text-muted-foreground mt-1 max-w-xl leading-relaxed">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
      )}
      <div className={padded ? "p-4 sm:p-6 space-y-5" : ""}>{children}</div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`text-center px-6 border-2 border-dashed border-border/70 rounded-2xl bg-muted/10 ${
        compact ? "py-8" : "py-12"
      }`}
    >
      <div className="mx-auto size-12 grid place-items-center rounded-xl bg-primary/10 text-primary mb-4">
        <Icon className="size-6" />
      </div>
      <h4 className="font-display font-bold text-base text-foreground">{title}</h4>
      <p className="text-sm text-muted-foreground mt-1.5 max-w-sm mx-auto leading-relaxed">
        {body}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
      {children}
    </label>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <FieldLabel>{label}</FieldLabel>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="text-[11px] text-destructive flex items-center gap-1 mt-1 font-medium animate-in fade-in-50">
          <span className="size-1 rounded-full bg-destructive" />
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-muted-foreground mt-1.5">{hint}</p>
      ) : null}
    </div>
  );
}
