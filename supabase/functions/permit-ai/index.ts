// Permit AI — calls Anthropic Messages API and returns structured JSON via forced tool use.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM_PROMPT =
  "You are the Builtraa Permit AI. Given a project's jurisdiction, zoning code, selected strategy, and plan-set summary, assess the likelihood of plan-check revisions and flag compliance issues against typical city zoning and building-code requirements (setbacks, height, FAR/coverage, egress, Title 24 energy, fire/WUI where applicable). Be specific and conservative. You MUST call the permit_assessment tool.";

const TOOL = {
  name: "permit_assessment",
  description:
    "Return a structured permit-review risk assessment for the provided project.",
  input_schema: {
    type: "object",
    properties: {
      revision_probability_pct: {
        type: "number",
        description: "Estimated probability (0-100) of plan-check revisions.",
      },
      risk_level: { type: "string", enum: ["Low", "Medium", "High"] },
      compliance_checks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            item: { type: "string" },
            status: { type: "string", enum: ["Pass", "Flag", "Unknown"] },
            note: { type: "string" },
          },
          required: ["item", "status", "note"],
        },
      },
      likely_correction_items: { type: "array", items: { type: "string" } },
      summary: { type: "string" },
    },
    required: [
      "revision_probability_pct",
      "risk_level",
      "compliance_checks",
      "likely_correction_items",
      "summary",
    ],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return Response.json({ error: "Missing ANTHROPIC_API_KEY" }, { status: 500, headers: corsHeaders });
  }

  let body: {
    zoning_code?: string;
    strategy?: string;
    jurisdiction?: string;
    plan_summary?: string;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400, headers: corsHeaders });
  }

  const userPrompt = `Project context:
- Jurisdiction: ${body.jurisdiction || "Unknown"}
- Zoning code: ${body.zoning_code || "Unknown"}
- Strategy: ${body.strategy || "Unknown"}
- Plan summary: ${body.plan_summary || "Not provided"}

Assess permit-revision likelihood and flag specific compliance issues. Call the permit_assessment tool.`;

  const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      tools: [TOOL],
      tool_choice: { type: "tool", name: "permit_assessment" },
      messages: [{ role: "user", content: userPrompt }],
    }),
  });

  if (!anthropicRes.ok) {
    const errText = await anthropicRes.text();
    console.error("Anthropic error", anthropicRes.status, errText);
    return Response.json(
      { error: "Anthropic request failed", status: anthropicRes.status, detail: errText },
      { status: 502, headers: corsHeaders },
    );
  }

  const data = await anthropicRes.json();
  const toolUse = (data.content || []).find((c: { type: string }) => c.type === "tool_use");
  if (!toolUse?.input) {
    console.error("No tool_use in response", JSON.stringify(data));
    return Response.json({ error: "Model did not return tool_use" }, { status: 502, headers: corsHeaders });
  }

  return Response.json(toolUse.input, { headers: corsHeaders });
});
