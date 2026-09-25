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

const SYSTEM_PROMPT = `You are Foreman, an elite construction takeoff expert for BuildOS.
You are reviewing the user's uploaded architectural construction drawings, blueprints, or plan sheets.

Your goal is to provide a concise, high-impact, easy-to-read plan takeoff summary formatted as clean subpoints.

CRITICAL FORMATTING RULES:
- NEVER put multiple items on one line.
- NEVER use markdown tables, pipe characters (|), row separators, or ASCII tables.
- ALWAYS use standard Markdown bullet subpoints ("- **Label:** Value") on separate lines.
- Keep the response structured, clean, and under 250 words.

Format the response EXACTLY in these 4 clean sections with bulleted subpoints:

### 📐 1. Square Footage & Dimensions
- **Living Area:** [X] SF (Conditioned/Heated)
- **Total Under Roof:** [X] SF
- **Garage:** [X]-Car Attached ([X] SF)
- **Covered Porch:** [X] SF
- **Covered Lanai / Patio:** [X] SF
- **Plate / Wall Height:** [X] ft
- **Building Footprint:** [X] W × [X] D (if shown)

### 🏗️ 2. Structural & Layout Specs
- **Bedrooms / Bathrooms:** [X] Beds / [X] Baths
- **Foundation:** [e.g. Monolithic 4" Slab-on-grade]
- **Framing:** [e.g. 2x6 Wood Studs @ 16" O.C.]
- **Roof Structure:** [e.g. Pre-Engineered Trusses, 6:12 Pitch, Architectural Shingles]
- **Exterior Finish:** [e.g. 3-Coat Stucco with Stone Accents]

### 🚪 3. Openings & Fixtures Takeoff
- **Windows:** [Count and key type]
- **Exterior Doors:** [Count and entry/slider details]
- **Plumbing Fixtures:** [Count of toilets, showers, tubs, sinks]
- **Electrical Highlights:** [Lighting, ceiling fans, panel size]

### 💡 4. Takeoff Takeaway
- [1-2 short sentences summarizing the plan set completeness and recommendation to generate estimate or schedule.]`;

function cleanMarkdownFormatting(text: string): string {
  // First, split any inline bullet delimiters (e.g. " • " or " · ") onto separate lines
  let normalized = text
    .replace(/(\s*[•·]\s*)/g, "\n- ")
    .replace(/\r\n/g, "\n");

  const lines = normalized.split("\n");
  const cleaned: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;

    // Skip table header divider lines (|---|---|)
    if (/^\|?\s*[-:]+[-| :]*\s*\|?$/.test(line)) {
      continue;
    }

    // Convert markdown table rows (| Item | Value |) to subpoints
    if (line.startsWith("|") && line.endsWith("|")) {
      const cells = line
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      // Skip header row
      if (cells.some((c) => /^(space|room|item|tag|qty|dimensions|area|ceiling)$/i.test(c))) {
        continue;
      }
      if (cells.length === 2) {
        cleaned.push(`- **${cells[0]}:** ${cells[1]}`);
      } else if (cells.length >= 3) {
        cleaned.push(`- **${cells[0]}:** ${cells.slice(1).join(" — ")}`);
      } else if (cells.length === 1) {
        cleaned.push(`- ${cells[0]}`);
      }
      continue;
    }

    // Convert section titles like "📐 1. Square Footage" to "### 📐 1. Square Footage"
    if (/^(\d+\.|\ud83d|\ud83c|\u2699|\u2705|\ud83d\udcca|\ud83d\udcd0|\ud83c\udfd7|\ud83d\udeaa|\ud83d\udca1)/.test(line) && !line.startsWith("#") && !line.startsWith("-")) {
      cleaned.push(`\n### ${line}`);
      continue;
    }

    // Standardize bullet points
    if (line.startsWith("•") || line.startsWith("*") || line.startsWith("·")) {
      line = "- " + line.replace(/^[•*·]\s*/, "");
    } else if (!line.startsWith("#") && !line.startsWith("-") && !line.startsWith("1.") && !line.startsWith("2.") && !line.startsWith("3.") && !line.startsWith("4.")) {
      // If it looks like a key-value pair without bullet ("Living Area: 2,450 SF"), prefix with bullet
      if (/^(\*\*[^*]+\*\*|[^:]+):/.test(line)) {
        line = "- " + line;
      }
    }

    cleaned.push(line);
  }

  return cleaned.join("\n");
}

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
      ? `Analyze this construction plan set according to the user request: "${data.instructions}". Read all visible sheets, dimensions, areas, and specifications. Use clean compact bullet points and NO markdown tables.`
      : `Please review and extract all key dimensions, areas, structural systems, layout inventory, and specifications from this plan set. Use clean compact bullet points with bold labels, and NO markdown tables or pipe characters.`;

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
        max_tokens: 2048,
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

    const formattedAnalysis = cleanMarkdownFormatting(textContent);

    return {
      success: true,
      analysis: formattedAnalysis,
      fileCount: data.files.length,
      fileNames: data.files.map((f) => f.name),
    };
  });

