import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  HardHat,
  Loader2,
  Mail,
  Receipt,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PaneHeader, SectionCard } from "@/components/settings/shared";
import { sendNotificationEmail } from "@/lib/notifications.functions";

export type NotificationSettings = {
  // Email alerts
  billing_invoices: boolean;
  project_updates: boolean;
  foreman_digest: boolean;
  // In-app alerts
  team_mentions: boolean;
  orders_quotes: boolean;
  toast_popups: boolean;
  // Quiet hours
  quiet_hours: boolean;
};

const DEFAULT_SETTINGS: NotificationSettings = {
  billing_invoices: true,
  project_updates: true,
  foreman_digest: true,
  team_mentions: true,
  orders_quotes: true,
  toast_popups: true,
  quiet_hours: false,
};

const STORAGE_KEY = "buildbuddy_notification_prefs";

export function NotificationsPane() {
  const qc = useQueryClient();
  const [prefs, setPrefs] = useState<NotificationSettings>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      return cached ? JSON.parse(cached) : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // 1. Load preferences from Supabase (with localStorage fallback)
  const { data: userAccount, isLoading } = useQuery({
    queryKey: ["notification_preferences"],
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return { email: "", settings: DEFAULT_SETTINGS, userId: "" };

      const settingKey = `notification_preferences:${user.id}`;
      const { data, error } = await (supabase as any)
        .from("app_settings")
        .select("value")
        .eq("key", settingKey)
        .maybeSingle();

      if (!error && data?.value) {
        try {
          const parsed = JSON.parse(data.value);
          return { email: user.email ?? "", settings: { ...DEFAULT_SETTINGS, ...parsed }, userId: user.id };
        } catch {
          // fallback to defaults
        }
      }
      return { email: user.email ?? "", settings: DEFAULT_SETTINGS, userId: user.id };
    },
  });

  useEffect(() => {
    if (userAccount?.settings) {
      setPrefs(userAccount.settings);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userAccount.settings));
    }
  }, [userAccount]);

  // 2. Instant Toggle & Sync
  async function toggle(key: keyof NotificationSettings) {
    const updated = { ...prefs, [key]: !prefs[key] };
    setPrefs(updated);
    setSavingKey(key);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const settingKey = `notification_preferences:${user.id}`;
        await (supabase as any).from("app_settings").upsert(
          {
            key: settingKey,
            value: JSON.stringify(updated),
            description: `Notification preferences for user ${user.id}`,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "key" },
        );
      }
      toast.success("Notification preferences saved", { duration: 1500 });
    } catch {
      toast.error("Failed to sync preference to server, saved locally.");
    } finally {
      setSavingKey(null);
    }
  }

  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [testCategory, setTestCategory] = useState<"billing_invoices" | "project_updates" | "test">("test");

  useEffect(() => {
    if (userAccount?.email && !testEmail) {
      setTestEmail(userAccount.email);
    }
  }, [userAccount, testEmail]);

  // 3. Test Alert Trigger (In-App)
  function sendTestAlert() {
    toast("🔔 Test Notification", {
      description: "Foreman Alert: Daily site log for 124 Main St has been approved by the Site Lead.",
      action: {
        label: "View Project",
        onClick: () => {},
      },
    });
  }

  // 4. Real Email Dispatch via Resend
  async function handleSendTestEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!testEmail.trim() || !testEmail.includes("@")) {
      toast.error("Please enter a valid email address.");
      return;
    }

    setSendingTest(true);
    const toastId = toast.loading("Dispatching test notification via Resend…");

    try {
      const res = await sendNotificationEmail({
        data: {
          recipientEmail: testEmail.trim(),
          userId: userAccount?.userId,
          category: testCategory,
          title:
            testCategory === "billing_invoices"
              ? "⚡ Builtraa: New Invoice #INV-2026-042 Ready"
              : testCategory === "project_updates"
              ? "⚡ Builtraa Site Alert: Milestone #3 Completed"
              : "⚡ Builtraa Test Notification: Email Delivery Verified",
          message:
            testCategory === "billing_invoices"
              ? "Your monthly subscription invoice has been processed. A receipt has been attached to your account."
              : testCategory === "project_updates"
              ? "Daily foreman logs have been updated for 124 Ocean Ave. Structural framing is now 100% complete."
              : "This is a real-time verification email confirming that your Builtraa notification delivery pipeline via Resend is operational.",
          details: [
            { label: "Notification Type", value: testCategory.replace("_", " ").toUpperCase() },
            { label: "Recipient", value: testEmail.trim() },
            { label: "Dispatch Time", value: new Date().toLocaleTimeString() },
            { label: "Status", value: "Verified & Active" },
          ],
          actionLabel: "View in Builtraa",
          actionUrl: window.location.origin + "/settings",
        },
      });

      if (res.success) {
        if (res.skipped) {
          toast.info(res.error || "Notification skipped per user preference settings.", { id: toastId });
        } else {
          toast.success(`Email sent! Check ${testEmail.trim()} (Resend ID: ${res.id?.slice(0, 12)}…)`, { id: toastId });
          setTestModalOpen(false);
        }
      } else {
        toast.error(res.error || "Failed to deliver email.", { id: toastId, duration: 6000 });
      }
    } catch (err: any) {
      toast.error(err?.message || "Error sending email.", { id: toastId });
    } finally {
      setSendingTest(false);
    }
  }

  if (isLoading && !prefs) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground text-sm gap-2">
        <Loader2 className="size-4 animate-spin" /> Loading preferences…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PaneHeader
        title="Notifications"
        subtitle="Choose what email and in-app alerts you receive."
        icon={Bell}
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTestModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider hover:bg-primary/90 transition cursor-pointer shadow-sm"
            >
              <Mail className="size-3.5" /> Send test email
            </button>
            <button
              onClick={sendTestAlert}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider transition cursor-pointer"
            >
              <BellRing className="size-3.5 text-primary" /> In-app alert
            </button>
          </div>
        }
      />

      {/* Card 1: Email Notifications */}
      <SectionCard
        title="Email notifications"
        description={
          userAccount?.email
            ? `Alerts delivered directly to ${userAccount.email}`
            : "Choose which updates are sent to your registered email address."
        }
        icon={Mail}
      >
        <div className="divide-y divide-border/50">
          <ToggleRow
            icon={Receipt}
            title="Billing & Invoices"
            description="Receive invoices, payment receipts, and upcoming subscription renewal alerts."
            checked={prefs.billing_invoices}
            busy={savingKey === "billing_invoices"}
            onChange={() => toggle("billing_invoices")}
          />

          <ToggleRow
            icon={HardHat}
            title="Project & Site Updates"
            description="Get alerts for critical path delays, schedule milestone shifts, and newly filed daily site logs."
            checked={prefs.project_updates}
            busy={savingKey === "project_updates"}
            onChange={() => toggle("project_updates")}
          />

          {/* <ToggleRow
            icon={Sparkles}
            title="Daily Foreman AI Digest"
            description="Receive a morning summary email outlining today's active tasks, weather forecast, and project status."
            checked={prefs.foreman_digest}
            busy={savingKey === "foreman_digest"}
            onChange={() => toggle("foreman_digest")}
          /> */}
        </div>
      </SectionCard>

      {/* Card 2: In-App Alerts */}
      <SectionCard
        title="In-app alerts"
        description="Notifications and toasts delivered while you are actively working in Builtraa."
        icon={Bell}
      >
        <div className="divide-y divide-border/50">
          <ToggleRow
            icon={Users}
            title="Team Mentions & Assignments"
            description="Notify you whenever a team member tags you (@mention) or assigns you a new work order or task."
            checked={prefs.team_mentions}
            busy={savingKey === "team_mentions"}
            onChange={() => toggle("team_mentions")}
          />

          <ToggleRow
            icon={ShoppingBag}
            title="Marketplace & Vendor Bids"
            description="Receive alerts when vendors update order fulfillment status or submit new bids on your RFQs."
            checked={prefs.orders_quotes}
            busy={savingKey === "orders_quotes"}
            onChange={() => toggle("orders_quotes")}
          />

          <ToggleRow
            icon={BellRing}
            title="Desktop & Toast Popups"
            description="Display interactive popups at the bottom corner of your screen when important events occur."
            checked={prefs.toast_popups}
            busy={savingKey === "toast_popups"}
            onChange={() => toggle("toast_popups")}
          />
        </div>
      </SectionCard>

      {/* Card 3: Quiet Hours & Automation */}
      <SectionCard
        title="Quiet hours"
        description="Mute non-urgent notifications during off-work hours."
        icon={Clock}
      >
        <div className="flex items-center justify-between gap-4 py-2">
          <div className="min-w-0">
            <div className="text-sm font-medium">Pause alerts during night hours</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Non-urgent notifications will be queued and delivered at 8:00 AM the next business day (9:00 PM – 7:00 AM ET).
            </p>
          </div>
          <Switch
            checked={prefs.quiet_hours}
            busy={savingKey === "quiet_hours"}
            onChange={() => toggle("quiet_hours")}
          />
        </div>
      </SectionCard>

      {/* Test Email Modal Dialog */}
      {testModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-background border border-border rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4.5 border-b border-border">
              <div className="flex items-center gap-3">
                <div className="size-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                  <Mail className="size-4" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm">Send Test Notification</h3>
                  <p className="text-[11px] text-muted-foreground">Verify real-time email delivery via Resend</p>
                </div>
              </div>
              <button
                onClick={() => setTestModalOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted/50 transition cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSendTestEmail} className="p-6 space-y-4">
              {/* Recipient Input */}
              <div>
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                  Recipient Email Address <span className="text-destructive">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="e.g. guptaronak243@gmail.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              {/* Template Category Selector */}
              <div>
                <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                  Select Email Template
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "test", label: "System Test" },
                      { id: "billing_invoices", label: "Billing / Invoice" },
                      { id: "project_updates", label: "Site Update" },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setTestCategory(cat.id)}
                      className={`px-2.5 py-2 rounded-xl text-xs font-medium border text-center transition cursor-pointer ${
                        testCategory === cat.id
                          ? "border-primary bg-primary/10 text-primary font-bold shadow-xs"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Resend Sandbox Guidance Note */}
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-900 dark:text-amber-200 text-xs leading-relaxed space-y-1">
                <div className="flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>Resend Test Mode Note</span>
                </div>
                <p className="text-[11px] opacity-90">
                  Resend free test accounts only deliver to registered account emails (e.g.{" "}
                  <span className="font-semibold underline">guptaronak243@gmail.com</span>). Enter your registered email to inspect the live HTML template!
                </p>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setTestModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingTest}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-primary text-primary-foreground font-display font-bold text-xs uppercase tracking-wider hover:bg-primary/90 transition disabled:opacity-50 cursor-pointer shadow-sm"
                >
                  {sendingTest ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" /> Sending…
                    </>
                  ) : (
                    <>
                      <Send className="size-3.5" /> Send Test Email
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Reusable Toggle Row
function ToggleRow({
  icon: Icon,
  title,
  description,
  checked,
  busy,
  onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  checked: boolean;
  busy?: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-4 first:pt-1 last:pb-1">
      <div className="flex items-start gap-3 min-w-0">
        <div className="size-8 rounded-lg bg-muted/50 border border-border/70 flex items-center justify-center text-muted-foreground shrink-0 mt-0.5">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground">{title}</div>
          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{description}</p>
        </div>
      </div>
      <Switch checked={checked} busy={busy} onChange={onChange} />
    </div>
  );
}

// Clean Accessible Switch Toggle
function Switch({
  checked,
  busy,
  onChange,
}: {
  checked: boolean;
  busy?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={busy}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2 ${
        checked ? "bg-primary" : "bg-muted-foreground/30"
      } ${busy ? "opacity-60 cursor-wait" : ""}`}
    >
      <span
        className={`pointer-events-none inline-block size-5 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}
