import { useState } from "react";
import { format } from "date-fns";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Loader2,
  PhoneCall,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SUPPORT } from "@/lib/subscription-plans";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";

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
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [selectedTime, setSelectedTime] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [topic, setTopic] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  function formatTime12h(timeStr: string) {
    if (!timeStr) return "";
    const [hStr, mStr] = timeStr.split(":");
    const h = parseInt(hStr, 10);
    if (isNaN(h)) return timeStr;
    const ampm = h >= 12 ? "PM" : "AM";
    const displayH = h % 12 || 12;
    return `${displayH}:${mStr || "00"} ${ampm} ET`;
  }

  // Formatted preferred time string
  const dateStr = selectedDate ? format(selectedDate, "EEE, MMM d, yyyy") : "";
  const timeStr = selectedTime ? formatTime12h(selectedTime) : "";
  const preferredTime = dateStr && timeStr ? `${dateStr} at ${timeStr}` : dateStr || timeStr || "Next available window";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!phone.trim()) {
      toast.error("Please provide a contact phone number.");
      return;
    }

    if (!selectedDate) {
      toast.error("Please select a preferred date for the call.");
      setCalendarOpen(true);
      return;
    }

    if (!selectedTime) {
      toast.error("Please select a preferred time for the call.");
      return;
    }

    setSubmitting(true);
    try {
      const callData = {
        phone: phone.trim(),
        preferred_time: preferredTime,
        topic: topic.trim() || "General Inquiry",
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
        {/* Header */}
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
              <span className="font-medium text-foreground">{phone}</span> on{" "}
              <span className="font-medium text-foreground">{preferredTime}</span>.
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
            {/* Phone Number */}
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

            {/* Calendar Date Picker & Time Input */}
            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                Preferred Date & Time Window <span className="text-destructive">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Visual Calendar Popover Picker */}
                <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="w-full h-[42px] flex items-center justify-between px-3.5 rounded-xl border border-border bg-background hover:border-primary/40 text-sm text-left font-normal focus:outline-none focus:ring-2 focus:ring-primary/30 transition cursor-pointer"
                    >
                      <span className={selectedDate ? "text-foreground font-medium" : "text-muted-foreground"}>
                        {selectedDate ? format(selectedDate, "EEE, MMM d, yyyy") : "Pick a date"}
                      </span>
                      <CalendarIcon className="size-4 text-primary shrink-0" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 z-50 bg-background border border-border shadow-xl rounded-2xl" align="start">
                    <CalendarPicker
                      mode="single"
                      selected={selectedDate}
                      onSelect={(d) => {
                        setSelectedDate(d);
                        setCalendarOpen(false);
                      }}
                      disabled={(d) => d < new Date(new Date().setHours(0, 0, 0, 0))}
                      className="p-3 pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>

                {/* Native Time Picker Input */}
                <div className="relative flex items-center">
                  <input
                    type="time"
                    required
                    value={selectedTime}
                    onChange={(e) => setSelectedTime(e.target.value)}
                    className="w-full h-[42px] px-3.5 rounded-xl border border-border bg-background hover:border-primary/40 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 transition cursor-pointer dark:[color-scheme:dark]"
                  />
                </div>
              </div>
            </div>

            {/* Topic Input */}
            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                What can we help you with?
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Product Walkthrough, Plan Upgrade, or Billing"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            {/* Additional Details */}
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

            {/* Support Working Hours Note */}
            <div className="p-3.5 rounded-xl bg-muted/30 border border-border flex items-start gap-2.5 text-xs text-muted-foreground">
              <CalendarIcon className="size-4 text-primary shrink-0 mt-0.5" />
              <p>
                Our team is active {SUPPORT.hours}. For urgent emergencies, email{" "}
                <span className="text-foreground font-medium">{SUPPORT.email}</span>.
              </p>
            </div>

            {/* Form Actions */}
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
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-display font-bold text-xs uppercase tracking-wider hover:bg-primary/90 transition disabled:opacity-50 cursor-pointer"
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
