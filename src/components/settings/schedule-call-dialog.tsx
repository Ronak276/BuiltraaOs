import { useState } from "react";
import { Calendar, CheckCircle2, Clock, Loader2, PhoneCall, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SUPPORT } from "@/lib/subscription-plans";

const TIME_SLOTS = [
  "As soon as possible (Within 1 hour)",
  "Morning (9:00 AM – 12:00 PM ET)",
  "Afternoon (12:00 PM – 3:00 PM ET)",
  "Late Afternoon (3:00 PM – 6:00 PM ET)",
  "Tomorrow morning (9:00 AM – 12:00 PM ET)",
];

const TOPICS = [
  "Product Walkthrough & Onboarding",
  "Plan Upgrades & Enterprise Features",
  "Custom AI & Foreman Workflow",
  "Billing, Invoices & Payment Setup",
  "Technical Support & Integrations",
  "Other / General Inquiry",
];

export function ScheduleCallDialog({
  userId,
  subscriptionId,
  userEmail,
  onClose,
}: {
  userId: string;
  subscriptionId: string;
  userEmail?: string;
  onClose: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[0]);
  const [topic, setTopic] = useState(TOPICS[0]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!phone.trim()) {
      toast.error("Please provide a contact phone number.");
      return;
    }

    setSubmitting(true);
    try {
      const callData = {
        phone: phone.trim(),
        preferred_time: timeSlot,
        topic,
        notes: notes.trim() || undefined,
        email: userEmail,
        requested_at: new Date().toISOString(),
      };

      const { error } = await supabase.from("subscription_events").insert({
        owner_id: userId,
        subscription_id: subscriptionId,
        kind: "call_requested",
        note: JSON.stringify(callData),
        via_foreman: false,
      });

      if (error) throw new Error(error.message);

      setSubmitted(true);
      toast.success("Call request received! A Client Success Specialist will reach out.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit call request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-background border border-border rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <PhoneCall className="size-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Schedule a Call</h3>
              <p className="text-xs text-muted-foreground">
                Connect directly with your dedicated Client Success Specialist
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted/50 transition"
          >
            <X className="size-5" />
          </button>
        </div>

        {submitted ? (
          <div className="p-8 text-center space-y-4">
            <div className="size-14 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
              <CheckCircle2 className="size-8" />
            </div>
            <h4 className="text-lg font-display font-bold">Call Request Confirmed!</h4>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
              We received your request. An account specialist will contact you at{" "}
              <span className="font-medium text-foreground">{phone}</span> during your selected window ({timeSlot}).
            </p>
            <div className="pt-3">
              <button
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground font-display font-bold text-xs uppercase tracking-wider hover:bg-primary/90 transition"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                Contact Phone Number <span className="text-destructive">*</span>
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (555) 019-2834"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                Preferred Time Window
              </label>
              <div className="relative">
                <select
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 appearance-none pr-8 cursor-pointer"
                >
                  {TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
                <Clock className="size-4 text-muted-foreground absolute right-3 top-3 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                What can we help you with?
              </label>
              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
              >
                {TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                Additional Details (Optional)
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Share any specific deal, feature, or question you'd like to cover..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-muted/30 border border-border flex items-start gap-2.5 text-xs text-muted-foreground">
              <Calendar className="size-4 text-primary shrink-0 mt-0.5" />
              <p>
                Our team is active {SUPPORT.hours}. For urgent emergencies, email{" "}
                <span className="text-foreground font-medium">{SUPPORT.email}</span>.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/50 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-display font-bold text-xs uppercase tracking-wider hover:bg-primary/90 transition disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" /> Submitting…
                  </>
                ) : (
                  <>
                    <PhoneCall className="size-3.5" /> Request Call
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
