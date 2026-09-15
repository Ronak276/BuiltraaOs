import { useState } from "react";
import { Timer } from "lucide-react";
import { PaneHeader } from "./shared";
import { TimeActivitiesTab } from "./time-activities";
import { TimeLogTab } from "./time-log";
import { TeamActivityTab } from "./team-activity";

const VIEWS = [
  { id: "activities", label: "Activities and Rates" },
  { id: "log", label: "Log Time" },
  { id: "team", label: "Team Activity" },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

export function TimeManagementPane() {
  const [view, setView] = useState<ViewId>("activities");

  return (
    <div className="space-y-6">
      <PaneHeader
        title="Time Management"
        subtitle="Set the activities and rates your team bills against, log hours to projects, and see how your team is using the platform."
        icon={Timer}
      />

      <div className="flex gap-1 border-b border-border/60 -mb-px overflow-x-auto">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition ${
              view === v.id
                ? "border-primary text-foreground font-semibold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>

      {view === "activities" && <TimeActivitiesTab />}
      {view === "log" && <TimeLogTab />}
      {view === "team" && <TeamActivityTab />}
    </div>
  );
}
