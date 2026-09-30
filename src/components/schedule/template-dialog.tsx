import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Loader2, LayoutTemplate, Save, Sparkles, FolderArchive, Clock, Layers, CheckCircle2 } from "lucide-react";
import { addDays } from "@/lib/schedule-graph";
import { CATEGORY_COLORS, type ScheduleCategory, type ScheduleTask } from "@/lib/schedule-types";

type TemplateTaskDef = {
  category_name: string;
  name: string;
  description?: string | null;
  task_type: "build" | "milestone" | "inspection" | "material_order";
  duration_days: number;
  offset_days: number;
  cost_code?: string | null;
};

export const BUILTIN_TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  is_builtin: boolean;
  tasks: TemplateTaskDef[];
}> = [
  {
    id: "builtin-single-family-slab",
    name: "Single-Family Residential (Slab on Grade)",
    description: "Complete 30-task lifecycle from Survey & Permitting, Site Pad Prep, Monolithic Slab Pour, Framing, Dry-in, MEP Roughs, Drywall, Finishes, to Final Inspections and CO.",
    is_builtin: true,
    tasks: [
      { category_name: "Pre-Construction", name: "Boundary Survey & Soil Borings", task_type: "build", duration_days: 4, offset_days: 0, cost_code: "01-1000" },
      { category_name: "Pre-Construction", name: "Builder's Risk Insurance Placement", task_type: "build", duration_days: 2, offset_days: 4, cost_code: "01-2000" },
      { category_name: "Pre-Construction", name: "Building Permit Plan Review & Issuance", task_type: "build", duration_days: 10, offset_days: 6, cost_code: "01-3000" },
      { category_name: "Pre-Construction", name: "Mobilization & Deposit Draw Request", task_type: "milestone", duration_days: 1, offset_days: 16, cost_code: "01-4000" },
      { category_name: "Site Prep", name: "Raw Land Clearing & Tree Grubbing", task_type: "build", duration_days: 4, offset_days: 17, cost_code: "02-1000" },
      { category_name: "Site Prep", name: "Silt Fence & Erosion Control Installation", task_type: "build", duration_days: 2, offset_days: 21, cost_code: "02-2000" },
      { category_name: "Site Prep", name: "Dirt Fill Import & House Pad Compaction", task_type: "build", duration_days: 5, offset_days: 23, cost_code: "02-3000" },
      { category_name: "Site Prep", name: "Compaction Test & Soil Bearing Inspection", task_type: "inspection", duration_days: 1, offset_days: 28, cost_code: "02-4000" },
      { category_name: "Foundation", name: "Footing Excavation & Trenching", task_type: "build", duration_days: 3, offset_days: 29, cost_code: "03-1000" },
      { category_name: "Foundation", name: "Under-Slab Plumbing Groundwork", task_type: "build", duration_days: 4, offset_days: 32, cost_code: "03-2000" },
      { category_name: "Foundation", name: "Under-Slab Plumbing Inspection", task_type: "inspection", duration_days: 1, offset_days: 36, cost_code: "03-3000" },
      { category_name: "Foundation", name: "Monolithic Concrete Slab Pour & Cure", task_type: "build", duration_days: 5, offset_days: 37, cost_code: "03-4000" },
      { category_name: "Foundation", name: "Foundation & Slab Inspection", task_type: "inspection", duration_days: 1, offset_days: 42, cost_code: "03-5000" },
      { category_name: "Foundation", name: "Foundation Milestone Draw Request", task_type: "milestone", duration_days: 1, offset_days: 43, cost_code: "03-6000" },
      { category_name: "Framing", name: "Exterior & Interior Wall Framing", task_type: "build", duration_days: 8, offset_days: 44, cost_code: "06-1000" },
      { category_name: "Framing", name: "Truss Delivery & Crane Erection", task_type: "build", duration_days: 3, offset_days: 52, cost_code: "06-2000" },
      { category_name: "Framing", name: "Roof Deck Sheathing & Tie-Downs", task_type: "build", duration_days: 4, offset_days: 55, cost_code: "06-3000" },
      { category_name: "Framing", name: "Framing & Roof Tie-Down Inspection", task_type: "inspection", duration_days: 1, offset_days: 59, cost_code: "06-4000" },
      { category_name: "Dry-In", name: "Roof Peel-and-Stick Underlayment Dry-In", task_type: "build", duration_days: 3, offset_days: 60, cost_code: "07-1000" },
      { category_name: "Dry-In", name: "Window & Exterior Door Installation", task_type: "build", duration_days: 3, offset_days: 63, cost_code: "08-1000" },
      { category_name: "Dry-In", name: "Dry-In & Flashing Inspection", task_type: "inspection", duration_days: 1, offset_days: 66, cost_code: "07-2000" },
      { category_name: "Dry-In", name: "Dry-In Milestone Draw Request", task_type: "milestone", duration_days: 1, offset_days: 67, cost_code: "07-3000" },
      { category_name: "MEP Rough-In", name: "Plumbing Top-Out Supply & Waste Lines", task_type: "build", duration_days: 5, offset_days: 68, cost_code: "22-1000" },
      { category_name: "MEP Rough-In", name: "HVAC Ductwork & Equipment Rough", task_type: "build", duration_days: 5, offset_days: 68, cost_code: "23-1000" },
      { category_name: "MEP Rough-In", name: "Electrical Wiring & Panel Rough", task_type: "build", duration_days: 6, offset_days: 73, cost_code: "26-1000" },
      { category_name: "MEP Rough-In", name: "Rough MEP Combo Inspection", task_type: "inspection", duration_days: 1, offset_days: 79, cost_code: "26-2000" },
      { category_name: "Insulation & Drywall", name: "Batt & Spray Foam Insulation", task_type: "build", duration_days: 3, offset_days: 80, cost_code: "09-1000" },
      { category_name: "Insulation & Drywall", name: "Insulation & Air Barrier Inspection", task_type: "inspection", duration_days: 1, offset_days: 83, cost_code: "09-2000" },
      { category_name: "Insulation & Drywall", name: "Drywall Hang, Tape, Mud & Sand", task_type: "build", duration_days: 8, offset_days: 84, cost_code: "09-3000" },
      { category_name: "Insulation & Drywall", name: "Drywall Milestone Draw Request", task_type: "milestone", duration_days: 1, offset_days: 92, cost_code: "09-4000" },
      { category_name: "Interior Finishes", name: "Interior Trim, Baseboards & Doors", task_type: "build", duration_days: 5, offset_days: 93, cost_code: "09-5000" },
      { category_name: "Interior Finishes", name: "Cabinetry & Countertop Installation", task_type: "build", duration_days: 5, offset_days: 98, cost_code: "12-1000" },
      { category_name: "Interior Finishes", name: "Tile & Hardwood Flooring", task_type: "build", duration_days: 6, offset_days: 103, cost_code: "09-6000" },
      { category_name: "Interior Finishes", name: "Plumbing & Electrical Fixture Trim", task_type: "build", duration_days: 4, offset_days: 109, cost_code: "26-3000" },
      { category_name: "Exterior & Final", name: "Roof Shingles / Tile Installation", task_type: "build", duration_days: 4, offset_days: 68, cost_code: "07-4000" },
      { category_name: "Exterior & Final", name: "Exterior Stucco / Siding & Paint", task_type: "build", duration_days: 8, offset_days: 72, cost_code: "09-7000" },
      { category_name: "Exterior & Final", name: "Driveway & Walkway Concrete Flatwork", task_type: "build", duration_days: 4, offset_days: 105, cost_code: "32-1000" },
      { category_name: "Closeout", name: "Final MEP Inspection", task_type: "inspection", duration_days: 1, offset_days: 113, cost_code: "01-5000" },
      { category_name: "Closeout", name: "Final Building Inspection", task_type: "inspection", duration_days: 1, offset_days: 114, cost_code: "01-6000" },
      { category_name: "Closeout", name: "Certificate of Occupancy (CO) Issued", task_type: "milestone", duration_days: 1, offset_days: 115, cost_code: "01-7000" },
      { category_name: "Closeout", name: "Final Closeout Draw Request", task_type: "milestone", duration_days: 1, offset_days: 116, cost_code: "01-8000" },
    ],
  },
  {
    id: "builtin-single-family-crawlspace",
    name: "Single-Family Residential (Crawlspace / Stem Wall)",
    description: "Standard residential build on raised stem wall foundation with crawlspace vapor barrier, subfloor framing, wall framing, rough MEPs, and complete finishes.",
    is_builtin: true,
    tasks: [
      { category_name: "Pre-Construction", name: "Boundary Survey & Soil Borings", task_type: "build", duration_days: 4, offset_days: 0, cost_code: "01-1000" },
      { category_name: "Pre-Construction", name: "Building Permit Plan Review & Issuance", task_type: "build", duration_days: 10, offset_days: 4, cost_code: "01-3000" },
      { category_name: "Site Prep", name: "Excavation & Stem Wall Trenching", task_type: "build", duration_days: 4, offset_days: 14, cost_code: "02-1000" },
      { category_name: "Foundation", name: "Continuous Concrete Footing Pour", task_type: "build", duration_days: 3, offset_days: 18, cost_code: "03-1000" },
      { category_name: "Foundation", name: "Stem Wall CMU Block / Poured Wall", task_type: "build", duration_days: 5, offset_days: 21, cost_code: "03-2000" },
      { category_name: "Foundation", name: "Crawlspace Vapor Barrier & Drainage", task_type: "build", duration_days: 3, offset_days: 26, cost_code: "03-3000" },
      { category_name: "Foundation", name: "Stem Wall & Foundation Inspection", task_type: "inspection", duration_days: 1, offset_days: 29, cost_code: "03-4000" },
      { category_name: "Framing", name: "Floor Joists, Girders & Subfloor Decking", task_type: "build", duration_days: 5, offset_days: 30, cost_code: "06-1000" },
      { category_name: "Framing", name: "Exterior & Interior Wall Framing", task_type: "build", duration_days: 7, offset_days: 35, cost_code: "06-2000" },
      { category_name: "Framing", name: "Truss Installation & Roof Decking", task_type: "build", duration_days: 5, offset_days: 42, cost_code: "06-3000" },
      { category_name: "Framing", name: "Framing & Sheathing Inspection", task_type: "inspection", duration_days: 1, offset_days: 47, cost_code: "06-4000" },
      { category_name: "Dry-In", name: "Roof Underlayment & Shingle Dry-In", task_type: "build", duration_days: 4, offset_days: 48, cost_code: "07-1000" },
      { category_name: "Dry-In", name: "Exterior Windows & Doors Installation", task_type: "build", duration_days: 3, offset_days: 52, cost_code: "08-1000" },
      { category_name: "MEP Rough-In", name: "Crawlspace & Wall Plumbing Rough", task_type: "build", duration_days: 5, offset_days: 55, cost_code: "22-1000" },
      { category_name: "MEP Rough-In", name: "HVAC Ductwork & Equipment Rough", task_type: "build", duration_days: 5, offset_days: 55, cost_code: "23-1000" },
      { category_name: "MEP Rough-In", name: "Electrical Wiring & Panel Rough", task_type: "build", duration_days: 5, offset_days: 60, cost_code: "26-1000" },
      { category_name: "MEP Rough-In", name: "Rough MEP Inspection", task_type: "inspection", duration_days: 1, offset_days: 65, cost_code: "26-2000" },
      { category_name: "Insulation & Drywall", name: "Insulation & Drywall Hang, Mud & Tape", task_type: "build", duration_days: 10, offset_days: 66, cost_code: "09-1000" },
      { category_name: "Interior Finishes", name: "Trim, Paint, Cabinets & Flooring", task_type: "build", duration_days: 12, offset_days: 76, cost_code: "09-2000" },
      { category_name: "Closeout", name: "Final Inspections & Certificate of Occupancy", task_type: "milestone", duration_days: 2, offset_days: 88, cost_code: "01-5000" },
    ],
  },
  {
    id: "builtin-adu-garage-conversion",
    name: "ADU / Detached Garage Conversion",
    description: "Fast-track 50-day schedule for accessory dwelling units and garage conversions (demolition, trenching, subpanel, framing, drywall, mini-split HVAC, finishes, final CO).",
    is_builtin: true,
    tasks: [
      { category_name: "Pre-Construction", name: "ADU Permit Expediting & Site Plan Approval", task_type: "build", duration_days: 7, offset_days: 0, cost_code: "01-1000" },
      { category_name: "Demolition & Site", name: "Garage Interior Demolition & Slab Prep", task_type: "build", duration_days: 3, offset_days: 7, cost_code: "02-1000" },
      { category_name: "Plumbing Underground", name: "Sewer Line Trenching & Plumbing Groundwork", task_type: "build", duration_days: 4, offset_days: 10, cost_code: "22-1000" },
      { category_name: "Plumbing Underground", name: "Trench & Plumbing Underground Inspection", task_type: "inspection", duration_days: 1, offset_days: 14, cost_code: "22-2000" },
      { category_name: "Framing & Envelope", name: "Exterior Door Infill & Partition Framing", task_type: "build", duration_days: 5, offset_days: 15, cost_code: "06-1000" },
      { category_name: "Framing & Envelope", name: "Window & Door Installation", task_type: "build", duration_days: 2, offset_days: 20, cost_code: "08-1000" },
      { category_name: "MEP Rough-In", name: "Mini-Split Line Set & HVAC Rough", task_type: "build", duration_days: 3, offset_days: 22, cost_code: "23-1000" },
      { category_name: "MEP Rough-In", name: "Electrical 100A Subpanel & Branch Wiring", task_type: "build", duration_days: 4, offset_days: 25, cost_code: "26-1000" },
      { category_name: "MEP Rough-In", name: "ADU Rough-In Combo Inspection", task_type: "inspection", duration_days: 1, offset_days: 29, cost_code: "26-2000" },
      { category_name: "Insulation & Drywall", name: "Insulation & Drywall Hang, Tape & Sand", task_type: "build", duration_days: 6, offset_days: 30, cost_code: "09-1000" },
      { category_name: "Interior Finishes", name: "Kitchenette Cabinets & Countertops", task_type: "build", duration_days: 4, offset_days: 36, cost_code: "12-1000" },
      { category_name: "Interior Finishes", name: "Bathroom Tile, Vanity & Plumbing Fixtures", task_type: "build", duration_days: 4, offset_days: 40, cost_code: "09-2000" },
      { category_name: "Interior Finishes", name: "Flooring, Baseboards & Interior Paint", task_type: "build", duration_days: 4, offset_days: 44, cost_code: "09-3000" },
      { category_name: "Closeout", name: "Final Inspections & Certificate of Occupancy", task_type: "milestone", duration_days: 1, offset_days: 48, cost_code: "01-5000" },
    ],
  },
  {
    id: "builtin-duplex-middle-housing",
    name: "Duplex / SB 9 Middle Housing",
    description: "Multi-family 2-unit residential build with split meters, 1-hour firewall partition, dual plumbing/electrical systems, and phased draw schedule.",
    is_builtin: true,
    tasks: [
      { category_name: "Pre-Construction", name: "Entitlement / SB 9 Verification & Building Permit", task_type: "build", duration_days: 12, offset_days: 0, cost_code: "01-1000" },
      { category_name: "Site & Utilities", name: "Dual Water & Sewer Lateral Excavation", task_type: "build", duration_days: 5, offset_days: 12, cost_code: "02-1000" },
      { category_name: "Foundation", name: "Monolithic Dual-Unit Slab Pour & Cure", task_type: "build", duration_days: 6, offset_days: 17, cost_code: "03-1000" },
      { category_name: "Framing", name: "Framing, 1-Hour Firewall & Roof Structure", task_type: "build", duration_days: 12, offset_days: 23, cost_code: "06-1000" },
      { category_name: "Dry-In", name: "Roof Dry-In, Windows & Exterior Doors", task_type: "build", duration_days: 5, offset_days: 35, cost_code: "07-1000" },
      { category_name: "MEP Rough-In", name: "Unit A & Unit B Dual MEP Rough-In", task_type: "build", duration_days: 8, offset_days: 40, cost_code: "26-1000" },
      { category_name: "MEP Rough-In", name: "Rough MEP & Firewall Inspection", task_type: "inspection", duration_days: 1, offset_days: 48, cost_code: "26-2000" },
      { category_name: "Insulation & Drywall", name: "Insulation & Type-X Drywall Assemblies", task_type: "build", duration_days: 10, offset_days: 49, cost_code: "09-1000" },
      { category_name: "Interior Finishes", name: "Dual Unit Cabinetry, Paint & Flooring", task_type: "build", duration_days: 12, offset_days: 59, cost_code: "09-2000" },
      { category_name: "Closeout", name: "Final Inspections & Certificate of Occupancy", task_type: "milestone", duration_days: 2, offset_days: 71, cost_code: "01-5000" },
    ],
  },
  {
    id: "builtin-commercial-vanilla-shell",
    name: "Commercial Vanilla Shell",
    description: "Core & shell buildout including civil grading, structural steel framing, storefront glass, rooftop HVAC units (RTU), concrete slab, electrical mains, and shell CO.",
    is_builtin: true,
    tasks: [
      { category_name: "Pre-Construction", name: "Commercial Site Plan & Building Permit", task_type: "build", duration_days: 14, offset_days: 0, cost_code: "01-1000" },
      { category_name: "Civil & Site", name: "Civil Utilities & Commercial Building Pad", task_type: "build", duration_days: 6, offset_days: 14, cost_code: "02-1000" },
      { category_name: "Structural", name: "Concrete Footings, Grade Beams & Slab", task_type: "build", duration_days: 8, offset_days: 20, cost_code: "03-1000" },
      { category_name: "Structural", name: "Structural Steel / Masonry Wall Erection", task_type: "build", duration_days: 10, offset_days: 28, cost_code: "05-1000" },
      { category_name: "Building Envelope", name: "Commercial TPO Roofing & Storefront Glazing", task_type: "build", duration_days: 7, offset_days: 38, cost_code: "07-1000" },
      { category_name: "MEP Infrastructure", name: "Rooftop RTU Units, 400A Service & Fire Sprinkler", task_type: "build", duration_days: 10, offset_days: 45, cost_code: "23-1000" },
      { category_name: "Interior Shell", name: "Demising Walls, Insulation & Concrete Polish", task_type: "build", duration_days: 8, offset_days: 55, cost_code: "09-1000" },
      { category_name: "Closeout", name: "Commercial Shell Final Inspection & CO", task_type: "milestone", duration_days: 2, offset_days: 63, cost_code: "01-5000" },
    ],
  },
];

type TemplateItem = {
  id: string;
  name: string;
  description: string | null;
  source: "builtin" | "saved" | "previous_schedule";
  taskCount?: number;
  durationDays?: number;
};

export function TemplateDialog({
  open, onOpenChange, scheduleId, ownerId, scheduleStart, tasks, categories, onImported,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  scheduleId: string;
  ownerId: string;
  scheduleStart: string;
  tasks: ScheduleTask[];
  categories: ScheduleCategory[];
  onImported: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"import" | "save">("import");
  const [templateSource, setTemplateSource] = useState<"all" | "builtin" | "saved" | "previous">("all");
  const [selected, setSelected] = useState<string>("builtin-single-family-slab");
  const [importMode, setImportMode] = useState<"replace" | "append">("replace");
  const [busy, setBusy] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");

  // Query user-saved templates from DB
  const { data: dbTemplates = [], isLoading: dbLoading } = useQuery({
    queryKey: ["schedule_templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_templates")
        .select("id, name, description, is_builtin")
        .order("is_builtin", { ascending: false })
        .order("name");
      if (error) return [];
      return data ?? [];
    },
    enabled: open,
  });

  // Query other user schedules to allow applying from a previous project
  const { data: otherSchedules = [] } = useQuery({
    queryKey: ["user_other_schedules", scheduleId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedules")
        .select("id, title, start_date, created_at")
        .neq("id", scheduleId)
        .order("created_at", { ascending: false });
      if (error) return [];
      return data ?? [];
    },
    enabled: open,
  });

  // Unified list of templates
  const allTemplates: TemplateItem[] = useMemo(() => {
    const list: TemplateItem[] = [];

    // Builtin industry templates
    for (const b of BUILTIN_TEMPLATES) {
      list.push({
        id: b.id,
        name: b.name,
        description: b.description,
        source: "builtin",
        taskCount: b.tasks.length,
        durationDays: Math.max(...b.tasks.map((t) => t.offset_days + t.duration_days)),
      });
    }

    // User saved templates from database
    for (const d of dbTemplates) {
      // Don't duplicate if already in builtins
      if (!list.some((x) => x.id === d.id)) {
        list.push({
          id: d.id,
          name: d.name,
          description: d.description,
          source: "saved",
        });
      }
    }

    // Previous schedules from other projects
    for (const s of otherSchedules) {
      list.push({
        id: `prev-schedule-${s.id}`,
        name: `${s.title || "Untitled Schedule"} (Previous Project)`,
        description: `Clone tasks and milestone structure from schedule created on ${new Date(s.created_at).toLocaleDateString()}.`,
        source: "previous_schedule",
      });
    }

    return list;
  }, [dbTemplates, otherSchedules]);

  const filteredTemplates = useMemo(() => {
    if (templateSource === "builtin") return allTemplates.filter((t) => t.source === "builtin");
    if (templateSource === "saved") return allTemplates.filter((t) => t.source === "saved");
    if (templateSource === "previous") return allTemplates.filter((t) => t.source === "previous_schedule");
    return allTemplates;
  }, [allTemplates, templateSource]);

  const selectedTemplate = useMemo(() => {
    return allTemplates.find((t) => t.id === selected) ?? allTemplates[0];
  }, [allTemplates, selected]);

  const applyTemplate = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      let taskDefs: TemplateTaskDef[] = [];

      // 1. Check if it's a builtin template
      const builtin = BUILTIN_TEMPLATES.find((b) => b.id === selected);
      if (builtin) {
        taskDefs = builtin.tasks;
      } else if (selected.startsWith("prev-schedule-")) {
        // 2. Clone from previous schedule
        const prevScheduleId = selected.replace("prev-schedule-", "");
        const { data: prevTasks, error: prevErr } = await supabase
          .from("schedule_tasks")
          .select("*, schedule_categories(name)")
          .eq("schedule_id", prevScheduleId)
          .order("sort_order");
        if (prevErr) throw prevErr;
        if (!prevTasks?.length) throw new Error("The selected previous schedule has no tasks to copy.");

        const firstStart = prevTasks[0]?.start_date ?? scheduleStart;
        taskDefs = prevTasks.map((pt: any) => ({
          category_name: pt.schedule_categories?.name || pt.phase || "General",
          name: pt.name,
          description: pt.description,
          task_type: pt.task_type || "build",
          duration_days: pt.duration_days || 3,
          offset_days: Math.max(
            0,
            Math.round((new Date(pt.start_date).getTime() - new Date(firstStart).getTime()) / 86400000),
          ),
          cost_code: pt.cost_code,
        }));
      } else {
        // 3. Database saved template
        const { data: rows, error } = await supabase
          .from("schedule_template_tasks")
          .select("*")
          .eq("template_id", selected)
          .order("sort_order");
        if (error) throw error;
        if (!rows?.length) throw new Error("This template has no tasks saved.");

        taskDefs = rows.map((r: any) => ({
          category_name: r.category_name,
          name: r.name,
          description: r.description,
          task_type: (r.task_type as any) || "build",
          duration_days: r.duration_days,
          offset_days: r.offset_days,
          cost_code: r.cost_code,
        }));
      }

      if (!taskDefs.length) throw new Error("No tasks found in the selected template.");

      // Ensure a category exists for every category name in the template.
      const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
      const missing = [...new Set(taskDefs.map((r) => r.category_name))].filter(
        (n) => !byName.has(n.toLowerCase()),
      );
      if (missing.length) {
        const { data: created, error: cErr } = await supabase
          .from("schedule_categories")
          .insert(
            missing.map((name, i) => ({
              owner_id: ownerId,
              schedule_id: scheduleId,
              name,
              color: CATEGORY_COLORS[(categories.length + i) % CATEGORY_COLORS.length],
              position: categories.length + i,
            })) as never,
          )
          .select("id, name");
        if (cErr) throw cErr;
        for (const c of created ?? []) byName.set(c.name.toLowerCase(), c.id);
      }

      // If replace mode, clear existing tasks first
      if (importMode === "replace" && tasks.length > 0) {
        const { error: delErr } = await supabase
          .from("schedule_tasks")
          .delete()
          .eq("schedule_id", scheduleId);
        if (delErr) throw delErr;
      }

      let sort = importMode === "replace" ? 0 : tasks.length;
      const inserts = taskDefs.map((r) => {
        const start = addDays(scheduleStart, r.offset_days);
        return {
          schedule_id: scheduleId,
          owner_id: ownerId,
          category_id: byName.get(r.category_name.toLowerCase()) ?? null,
          phase: r.category_name,
          name: r.name,
          description: r.description ?? null,
          cost_code: r.cost_code ?? null,
          task_type: r.task_type,
          start_date: start,
          end_date: addDays(start, Math.max(1, r.duration_days) - 1),
          duration_days: Math.max(1, r.duration_days),
          status: "Open",
          sort_order: sort++,
        };
      });

      const { error: iErr } = await supabase.from("schedule_tasks").insert(inserts as never);
      if (iErr) throw iErr;

      toast.success(
        importMode === "replace"
          ? `Applied template "${selectedTemplate?.name}" (${inserts.length} tasks)`
          : `Appended ${inserts.length} tasks from "${selectedTemplate?.name}"`,
      );
      onImported();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to apply template");
    } finally {
      setBusy(false);
    }
  };

  const saveAsTemplate = async () => {
    const name = saveName.trim();
    if (!name) return toast.error("Name your template first");
    if (!tasks.length) return toast.error("This schedule has no tasks to save");
    setBusy(true);
    try {
      const { data: tpl, error } = await supabase
        .from("schedule_templates")
        .insert({ owner_id: ownerId, name, description: saveDesc.trim() || null } as never)
        .select("id")
        .single();
      if (error) throw error;

      const catName = (id: string | null, phase: string) =>
        categories.find((c) => c.id === id)?.name ?? phase ?? "General";

      const rows = tasks.map((t, i) => ({
        template_id: tpl.id,
        owner_id: ownerId,
        category_name: catName(t.category_id, t.phase),
        name: t.name,
        description: t.description,
        cost_code: t.cost_code,
        task_type: t.task_type,
        duration_days: t.duration_days,
        offset_days: Math.max(
          0,
          Math.round(
            (new Date(t.start_date + "T00:00:00Z").getTime() -
              new Date(scheduleStart + "T00:00:00Z").getTime()) /
              86400000,
          ),
        ),
        sort_order: i,
      }));
      const { error: tErr } = await supabase.from("schedule_template_tasks").insert(rows as never);
      if (tErr) throw tErr;

      qc.invalidateQueries({ queryKey: ["schedule_templates"] });
      toast.success(`Saved "${name}" as a template`);
      setSaveName("");
      setSaveDesc("");
      setSelected(tpl.id);
      setTab("import");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save template");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display uppercase tracking-widest text-base flex items-center gap-2">
            <LayoutTemplate className="size-4 text-primary" /> Schedule Templates
          </DialogTitle>
          <DialogDescription>
            Apply a pre-built industry template, reuse tasks from a previous project, or save this schedule as a reusable template.
          </DialogDescription>
        </DialogHeader>

        {/* Main Tabs */}
        <div className="inline-flex border border-border rounded self-start">
          <button
            onClick={() => setTab("import")}
            className={cn(
              "px-3.5 py-1.5 text-xs font-mono uppercase transition",
              tab === "import" ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Apply Template ({allTemplates.length})
          </button>
          <button
            onClick={() => setTab("save")}
            className={cn(
              "px-3.5 py-1.5 text-xs font-mono uppercase transition",
              tab === "save" ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Save Current as Template
          </button>
        </div>

        {tab === "import" ? (
          <div className="space-y-4">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-mono text-muted-foreground uppercase mr-1">Source:</span>
              <button
                type="button"
                onClick={() => setTemplateSource("all")}
                className={cn(
                  "px-2.5 py-1 rounded-full text-xs font-medium transition",
                  templateSource === "all" ? "bg-muted text-foreground font-semibold" : "text-muted-foreground hover:text-foreground",
                )}
              >
                All ({allTemplates.length})
              </button>
              <button
                type="button"
                onClick={() => setTemplateSource("builtin")}
                className={cn(
                  "px-2.5 py-1 rounded-full text-xs font-medium transition",
                  templateSource === "builtin" ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:text-foreground",
                )}
              >
                BuildOS Standard ({BUILTIN_TEMPLATES.length})
              </button>
              {dbTemplates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTemplateSource("saved")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-xs font-medium transition",
                    templateSource === "saved" ? "bg-emerald-500/10 text-emerald-600 font-semibold" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  My Saved ({dbTemplates.length})
                </button>
              )}
              {otherSchedules.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTemplateSource("previous")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-xs font-medium transition",
                    templateSource === "previous" ? "bg-sky-500/10 text-sky-600 font-semibold" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Previous Projects ({otherSchedules.length})
                </button>
              )}
            </div>

            {/* Template List */}
            <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
              {dbLoading && <div className="text-sm text-muted-foreground">Loading templates…</div>}
              {filteredTemplates.map((t) => {
                const isSelected = selected === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelected(t.id)}
                    className={cn(
                      "w-full text-left border rounded-xl p-3.5 transition flex flex-col gap-1.5",
                      isSelected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "border-border hover:border-border/80 hover:bg-muted/30",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {t.source === "builtin" ? (
                          <Sparkles className="size-4 text-primary shrink-0" />
                        ) : t.source === "previous_schedule" ? (
                          <FolderArchive className="size-4 text-sky-600 shrink-0" />
                        ) : (
                          <LayoutTemplate className="size-4 text-emerald-600 shrink-0" />
                        )}
                        <span className="text-sm font-semibold text-foreground truncate">{t.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {t.source === "builtin" && (
                          <Badge variant="secondary" className="text-[10px] bg-primary/10 text-primary border-primary/20">
                            BuildOS
                          </Badge>
                        )}
                        {t.source === "previous_schedule" && (
                          <Badge variant="secondary" className="text-[10px] bg-sky-500/10 text-sky-600 border-sky-500/20">
                            Project Clone
                          </Badge>
                        )}
                        {t.source === "saved" && (
                          <Badge variant="secondary" className="text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                            Custom
                          </Badge>
                        )}
                        {isSelected && <CheckCircle2 className="size-4 text-primary shrink-0 ml-1" />}
                      </div>
                    </div>
                    {t.description && (
                      <p className="text-xs text-muted-foreground line-clamp-2">{t.description}</p>
                    )}
                    {t.taskCount && (
                      <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground mt-0.5">
                        <span className="flex items-center gap-1">
                          <Layers className="size-3" /> {t.taskCount} tasks
                        </span>
                        {t.durationDays && (
                          <span className="flex items-center gap-1">
                            <Clock className="size-3" /> ~{t.durationDays} days duration
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Import Mode Selection */}
            <div className="p-3 bg-muted/40 border border-border/80 rounded-xl space-y-2">
              <span className="text-xs font-semibold text-foreground">Application Mode:</span>
              <RadioGroup
                value={importMode}
                onValueChange={(v) => setImportMode(v as "replace" | "append")}
                className="flex items-center gap-6"
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="replace" id="r-replace" />
                  <Label htmlFor="r-replace" className="text-xs cursor-pointer">
                    Replace existing schedule ({tasks.length} current tasks)
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="append" id="r-append" />
                  <Label htmlFor="r-append" className="text-xs cursor-pointer">
                    Append tasks to schedule
                  </Label>
                </div>
              </RadioGroup>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Template Name</Label>
              <Input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="Template name (e.g. Single-family slab build)"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Description</Label>
              <Textarea
                value={saveDesc}
                onChange={(e) => setSaveDesc(e.target.value)}
                placeholder="What type of project is this template suited for?"
                rows={3}
              />
            </div>
            <div className="p-3 rounded-lg bg-muted/40 border border-border/70 text-xs text-muted-foreground flex items-center gap-2">
              <Layers className="size-4 text-primary shrink-0" />
              <span>
                Will save all <strong>{tasks.length} tasks</strong> with their categories, durations, and day offsets from the schedule start date.
              </span>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          {tab === "import" ? (
            <Button onClick={applyTemplate} disabled={!selected || busy} className="gap-1.5">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <LayoutTemplate className="size-3.5" />}
              {importMode === "replace" ? "Apply Template" : "Append Template Tasks"}
            </Button>
          ) : (
            <Button onClick={saveAsTemplate} disabled={busy || !tasks.length} className="gap-1.5">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              Save Template
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
