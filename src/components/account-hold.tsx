import { Link } from "@tanstack/react-router";
import { AlertTriangle, CreditCard, Lock } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { SUPPORT } from "@/lib/subscription-plans";

/** Shown to everyone on an account once payment is more than five days late. */
export function AccountHold({ isOwner, daysPastDue }: { isOwner: boolean; daysPastDue: number }) {
  return (
    <div className="min-h-screen grid place-items-center p-6 bg-background text-foreground">
      <div className="w-full max-w-lg text-center">
        <BrandLogo height={34} />
        <div className="mt-8 p-8 rounded-2xl border border-border bg-card">
          <div className="mx-auto size-12 rounded-full bg-accent-amber/10 border border-accent-amber/30 grid place-items-center">
            <Lock className="size-5 text-accent-amber" />
          </div>
          <h1 className="font-display font-bold text-2xl mt-4">Your account is on hold</h1>
          <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
            {isOwner
              ? `A payment has been outstanding for ${daysPastDue} days, so access is paused for you and your team. Add or update a payment method and everything comes straight back — nothing has been deleted.`
              : `Payment on your company's account is ${daysPastDue} days overdue, so access is paused for the whole team. The account owner can settle it in Settings and everything comes straight back.`}
          </p>
          {isOwner ? (
            <Link
              to="/settings"
              className="mt-6 inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider"
            >
              <CreditCard className="size-4" /> Update payment
            </Link>
          ) : (
            <p className="mt-6 text-xs text-muted-foreground">
              Need it sorted fast? Email {SUPPORT.email} — {SUPPORT.responseWindow.toLowerCase()}.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Warning strip during the five-day grace period. */
export function PastDueBanner({ daysLeft, isOwner }: { daysLeft: number; isOwner: boolean }) {
  return (
    <div className="bg-accent-amber/15 border-b border-accent-amber/30 px-4 py-2.5 flex items-center justify-center gap-3 text-center">
      <AlertTriangle className="size-4 text-accent-amber shrink-0" />
      <p className="text-xs">
        A payment didn't go through.{" "}
        {daysLeft > 0
          ? `Access for your whole team pauses in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}.`
          : "Access pauses today."}{" "}
        {isOwner && (
          <Link to="/settings" className="font-display font-bold underline">
            Update payment
          </Link>
        )}
      </p>
    </div>
  );
}
