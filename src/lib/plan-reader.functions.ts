import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const PlanFileInput = z.object({
  name: z.string().min(1),
  mediaType: z.string().min(1),
  dataBase64: z.string().min(1),
});

const ReadPlanInput = z.object({
  files: z.array(PlanFileInput).min(1).max(10),
  instructions: z.string().optional(),
});

const SYSTEM_PROMPT = `You are Foreman, an elite construction estimator, architect, and plan takeoff expert for BuildOS.
You are directly reviewing the user's uploaded architectural construction drawings, blueprints, elevations, and structural sheets.

Your goal is to thoroughly read ALL visible information from the plans and produce a comprehensive, structured, professional takeoff summary.

Structure your analysis with clear headings, bullet points, and clean key metrics:

1. 📐 **Project Overview & Sheet Index**
   - Plan Title / Model Name (if specified)
   - Sheet numbers and types found (Floor Plan, Elevations, Foundation, Electrical, etc.)
   - Scale, revisions, and general architectural notes

2. 📏 **Square Footage & Dimensions**
   - Heated / Living Square Footage (SF)
   - Total Area Under Roof (SF)
   - Garage Area & Capacity (SF & bays)
   - Covered Lanai / Porch / Patio areas (SF)
   - Wall Heights / Plate Heights & ceiling elevations
   - Approximate exterior perimeter (LF)

3. 🏗️ **Architectural & Structural Specifications**
   - Foundation Type (Slab-on-grade, stem wall, crawlspace, raised)
   - Framing Construction (Wood stick frame, CMU block, light gauge steel)
   - Exterior Finish (Stucco, lap siding, brick, stone veneer)
   - Roof Structure & Covering (Truss vs rafter, pitch/slope, Shingle/Tile/Metal)
   - Insulation & Envelope notes (if visible)

4. 🛏️ **Room & Layout Inventory**
   - Bedrooms count and locations
   - Bathrooms count (full/half)
   - Living, Dining, Kitchen, Laundry, Flex/Office spaces

5. 🚪 **Doors, Windows & Openings Schedule**
   - Exterior doors & entryways
   - Sliding glass doors / French doors
   - Window schedule highlights (count, types: single-hung, casement, fixed)
   - Interior doors and closet inventory

6. ⚡ **MEP & Fixture Takeoff**
   - Plumbing fixtures (toilets, tubs, walk-in showers, kitchen sink, vanity sinks)
   - Electrical & Lighting highlights (recessed cans, ceiling fans, pendant lights, service panel notes)
   - HVAC equipment / ducting notes (if shown)

7. 💡 **Foreman Takeoff Observations & Next Steps**
   - Notable architectural complexities or long-lead items (trusses, custom glazing, specialty finishes)
   - Recommended next steps (e.g. Generate Construction Estimate or Build Schedule from these specs)

Be precise and factual. Cite actual dimensions and notes from the sheets whenever visible.`;

export const readPlanWithClaude = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => ReadPlanInput.parse(input))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) {
      throw new Error(
        "Missing Claude API Key. Please configure your Claude API key in Settings -> Integrations -> AI."
      );
    }

    const contentBlocks: Array<Record<string, unknown>> = [];

    for (const f of data.files) {
      // Anthropic accepts PDF documents up to 32 MB (~42M base64 chars) and images
      if (f.dataBase64.length <= 42_000_000) {
        if (f.mediaType === "application/pdf") {
          contentBlocks.push({
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: f.dataBase64,
            },
          });
        } else if (f.mediaType.startsWith("image/")) {
          const normMediaType =
            f.mediaType === "image/jpg" ? "image/jpeg" : f.mediaType;
          contentBlocks.push({
            type: "image",
            source: {
              type: "base64",
              media_type: normMediaType,
              data: f.dataBase64,
            },
          });
        }
      }
      contentBlocks.push({
        type: "text",
        text: `Uploaded Plan Sheet: ${f.name} (${f.mediaType})`,
      });
    }

    const userPrompt = data.instructions?.trim()
      ? `Please analyze the attached construction plan set according to the user request: "${data.instructions}". Read all visible sheets, dimensions, specifications, schedules, and details.`
      : `Please thoroughly review and read all info from this attached construction plan set. Extract all dimensions, areas, structural systems, layout inventory, schedules, and specifications.`;

    contentBlocks.push({
      type: "text",
      text: userPrompt,
    });

    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: contentBlocks }],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error("[readPlanWithClaude] Anthropic error", res.status, errText.slice(0, 500));
      throw new Error(`Claude API plan analysis failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const json = (await res.json()) as {
      content: Array<{ type: string; text?: string }>;
    };

    const textContent = json.content
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text)
      .join("\n\n");

    if (!textContent) {
      throw new Error("No response generated from Claude for this plan set.");
    }

    return {
      success: true,
      analysis: textContent,
      fileCount: data.files.length,
      fileNames: data.files.map((f) => f.name),
    };
  });
