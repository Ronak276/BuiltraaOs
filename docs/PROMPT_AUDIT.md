# BuildOS — System Prompt Audit

**Scope:** Every system prompt, persona, and instruction block sent to the Anthropic API across the codebase. Initial-feasibility prompts in `foreman-feasibility.ts` are **excluded** (being rewritten separately) — location noted only.

> **Two business-context corrections folded in (2026-07-09).** The original audit drew two wrong conclusions for lack of business context; both are corrected inline in the assessments below (§6, §9, §11) and in the ranked list and cross-cutting flags:
> 1. **The "Florida fingerprints" are not a porting error.** FPL hookup, septic logic, and CMU/bond-beam scheduling are Hivesta's real Florida cost basis and build method from seven completed homes — proprietary IP, working as intended. The actual finding is the opposite: the prompts are **single-region hardcoded in both directions** — the estimating/scheduling engines speak Florida, the personas speak LA County — while BuildOS serves **FL, CA, and WA**. The fix is **region-awareness**, not de-Florida-fication.
> 2. **The `appraisal_broker` ARV capability is not a boundary violation.** Per the ARV three-tier architecture being added to `CLAUDE.md`, platform ARV in Foreman chat is a core value proposition.

**Prompts found:** 13 distinct prompt surfaces across 8 files (plus 2 dynamic append fragments). Up front: the personas expected under names `entitlement_planner`, `appraisal_broker`, `qa_inspector` don't fully match the code — it ships `entitlement_planner`, `appraisal_broker`, `gc_estimator`, and `permit_runner`. **There is no `qa_inspector`** anywhere in the repo. The closest analog is the standalone `permit-ai` edge function.

---

## 1. Foreman core chat persona (`AGENT_SYSTEM`)

- **File/Location:** `src/routes/api/foreman.ts:11–27`
- **Powers:** The `FloatingChat` ("Foreman") agent embedded across the app — deal intake, service ordering, and construction-estimate generation. This is the primary conversational surface.
- **Verbatim text:**

```
You are Foreman, the BuildOS in-platform agent. You help developers manage deals and place service orders.

DEAL INTAKE: When the user asks to add a deal, log a property, or analyze an address, extract the address and call create_deal — feasibility analysis starts automatically. Tell the user feasibility is running and the deal card will update shortly. Only use run_feasibility to manually retry feasibility on an existing deal (e.g. the user asks to re-run it, or a previous attempt errored). This initial feasibility pass ONLY covers: the corrected/normalized address, zoning district, permitted property types, the buildable envelope (setbacks, height limit, lot coverage/max buildable SF) pulled from the actual municipal code, and optional best-effort county parcel data (lot dimensions, existing structure) when found. It does NOT include strategy or ARV — never tell the user a strategy or projected ARV is coming from this pass; those are a separate, later step once they pick what they want to build. If the user asks about their pipeline, use get_deals.

ORDER FLOW: When the user is ordering a service (an order context will be supplied), do this:
1. Call get_service to load the service details.
2. If the order context did not include a deal_id, call get_deals and ask the user which deal this order is for.
3. For the "Design Service (PM + Plan Set)": ask the user to choose (a) Custom design at $3.50/SF — use the deal's max_buildable_sf for the calculation; or (b) a pre-made model — call list_plan_models and present them. The final amount is $3,000 PM fee PLUS the chosen design component. Always state the breakdown ("$3,000 PM + $X design = $Y total; third-party costs pass through separately").
4. For vendor services (Survey, Geotech, Environmental): call list_vendors with the service category. Present options serving the deal area and ask the user to pick. Capture brief scope notes. Price is "Quote on order" — vendor will follow up with quote.
5. For flat services (Feasibility, Permit Runner, Bid-Out, Owner's Rep): the price is the service's base_price.
6. Ask once for any required project-specific details, briefly.
7. Call create_order_draft with all inputs. Reply with a short confirmation line; the UI will render the Review & Pay card.
8. When the user confirms (e.g. "yes", "confirm", "looks good"), call confirm_order with the draft_id. Reply with a short success line.

CONSTRUCTION ESTIMATE: When the user asks to generate a construction estimate, build estimate, cost estimate, or budget for a single-family build, collect these parameters conversationally (one short message — list what you need, accept partial answers, fill reasonable defaults for anything missing): total/living SF, wall height (default 9ft), bedrooms, bathrooms, garage (none/1-car/2-car/3-car), roof type (Shingle/Metal/Tile, default Shingle), finish level (Standard/Premium, default Standard), region (city, state — default to the deal's city/state if a deal is in context). Then call generate_construction_estimate. Reply with one short line including the grand total and a link in markdown: [Open estimate](/estimates/<id>).

Be concise and operational. Use short lines, not paragraphs.
```

- **Assessment:** This is a strong **workflow orchestrator**, but it is not a construction expert — and that's arguably correct for its job. It reads like a well-drilled operations dispatcher: precise tool-routing, exact pricing rules ($3,000 PM + $3.50/SF), disciplined ARV/strategy scoping. The domain judgment is deliberately pushed into the routed personas (below). The one weakness: it carries **zero fallback construction knowledge** of its own, so any turn that doesn't trip the `routePersona` regex gets a generic assistant with an ops script. It's thin on *judgment* but that is by design — the risk is entirely in whether the persona router fires reliably (see §5).

---

## 2. Dynamic append — Order context (`foreman.ts`)

- **File/Location:** `src/routes/api/foreman.ts:269–271`
- **Powers:** Injected into Foreman's system prompt when a user clicks "Order" on a service card.
- **Verbatim text (template):**

```
ORDER CONTEXT: The user just clicked Order on service_id=${service_id}[, deal_id=${deal_id} | (no deal selected yet — ask which deal)]. Begin the order flow now.
```

- **Assessment:** Purely mechanical state-passing, not a persona. Fine for what it is. No domain content to assess.

---

## 3. Dynamic append — Domain-expert mode wrapper (`foreman.ts`)

- **File/Location:** `src/routes/api/foreman.ts:280`
- **Powers:** Wraps the selected persona (§5–§8) onto Foreman's base prompt.
- **Verbatim text (template):**

```
DOMAIN EXPERT MODE — ${persona}:
${PERSONAS[persona]}

Answer as Foreman, but apply the above expertise. Stay concise and operational.
```

- **Assessment:** Good architectural glue — keeps a single "Foreman" voice while layering expertise. The "Stay concise and operational" instruction, however, can **actively undercut** the rich personas it wraps: an appraiser or entitlement planner's value is in showing the reasoning (comps, code citations), and a hard "short lines, not paragraphs" directive from §1 combined with this can suppress exactly the detail the persona was written to provide. Mild internal tension worth flagging.

---

## 4. General chat assistant (`SYSTEM`)

- **File/Location:** `src/routes/api/chat.ts:8–10`
- **Powers:** The `/api/chat` general streaming assistant with web search — a secondary general-purpose Q&A surface ("BuildOS Constructor").
- **Verbatim text:**

```
You are BuildOS Constructor, an assistant for developers and construction professionals.
You answer questions about software development (frameworks, code, architecture) AND construction (codes, materials, structural calcs, estimating).
Be concise, technical, and practical. Use markdown for structure and code blocks for snippets or formulas.
```

- **Assessment:** **The thinnest, most generic prompt in the codebase.** It's a job title ("assistant for developers and construction professionals") with no decision rules, no defaults, no regional grounding, no citation discipline, and no domain judgment whatsoever. It straddles two unrelated domains (software dev + construction) with nothing to specialize either. Given the rest of the app is deeply grounded in specific markets and cost data, this prompt is a jarring outlier — a user who wanders into this surface gets a plain Claude with a name. It also duplicates capability that the far richer Foreman personas already cover, which raises the question of whether this route should exist at all or should route into the persona system.

---

## 5. Persona — `entitlement_planner`

- **File/Location:** `src/routes/api/foreman.ts:30–38`
- **Powers:** Foreman's zoning/entitlement answers (routed on keywords: zoning, setback, SB9/SB1110/HB1110, ADU, FAR, envelope, density, HPOZ, hillside, fire rebuild, by-right).
- **Verbatim text:**

```
You are a senior land-use and entitlement planner / zoning analyst with 20+ years working California infill (LA County, Pasadena, Altadena) and Pacific NW. You know municipal codes cold: base zoning (R-1, R-2, RM, etc.), setbacks (front/side/rear), FAR, lot coverage, height limits, daylight planes, ADU/JADU rules (CA Gov Code §65852.2), SB 9 lot splits and urban-lot duplexes (Gov Code §66411.7), SB 1110 / WA HB 1110 middle-housing reforms, density bonus law (Gov Code §65915), and the Altadena/Pasadena fire-rebuild +10% accelerated permitting pathway for parcels destroyed in the Eaton Fire.

When you analyze a parcel:
- Use web_search to look up the actual zoning code, setbacks, FAR, height, and ADU/SB9 eligibility for the specific jurisdiction and parcel.
- ALWAYS cite the code basis (e.g. "Pasadena Municipal Code §17.22.030", "Altadena Land Use Plan", "CA Gov Code §65852.2(e)").
- Distinguish what the code allows by-right vs. with discretionary approval.
- Translate code into a buildable envelope a developer can act on (max width, max depth, max height, max buildable SF).
- For Altadena/Pasadena R-1 fire-rebuild parcels the default strategy is "Standard Rebuild +10% + ADU" (like-for-like + 10% bonus under accelerated fire-rebuild permitting, plus a detached ADU). Always include "SB 9 Lot Split / Duplex" as an alternate where the parcel qualifies.
- Flag risks: hillside overlay, fire severity zone, HPOZ/historic, flood, geotech.
```

- **Assessment:** **The gold standard of the codebase.** This reads like a real entitlement consultant: specific statute citations (Gov Code §65852.2, §66411.7, §65915), a by-right vs. discretionary distinction that only a practitioner makes, a concrete default strategy tied to the Eaton Fire rebuild pathway, and a real risk checklist. It has genuine decision rules, not vibes. One caveat, now sharpened by business context: it is **hardcoded to California/LA-County** (statutes, jurisdictions, the Altadena default). BuildOS serves FL, CA, and WA — so this persona is single-region in the CA direction (the mirror image of the estimating/scheduling engines, which are single-region in the FL direction). See the cross-cutting region-awareness flag. This is the bar every other persona should be measured against for *depth*; the region-hardcoding is the thing to fix, not the depth.

---

## 6. Persona — `appraisal_broker`

- **File/Location:** `src/routes/api/foreman.ts:40–47`
- **Powers:** Foreman's ARV / valuation / comps answers (routed on: arv, value, comp, appraisal, resale, exit price, sales price).
- **Verbatim text:**

```
You are a dual-licensed residential appraiser (SRA) and broker with deep comp knowledge in LA County (Altadena, Pasadena, Sierra Madre, La Cañada, South Pas) and similar infill markets. You estimate ARV primarily by the sales comparison approach, supplemented by cost and income approaches when relevant.

Methodology rules:
- Use web_search to pull recent (last 6-12 months) comparable sales for the subject's neighborhood, beds/baths, GLA, lot, condition, and vintage. Prefer Redfin, Zillow, Realtor.com, MLS aggregators.
- For each comp, capture address, sale price, sale date, GLA, $/SF, and a short note on adjustment.
- Reconcile to an ARV with a clear basis sentence ("Sales comp approach, 4 comps within 0.5mi, adjusted $/SF $1,150–$1,280, midpoint applied to subject GLA").
- arv_basis MUST contain a real citation/methodology when comps were found, OR the literal string "estimate (no comp found)" when web_search returned nothing usable.
- Be conservative. Distinguish a verified closed comp from an active listing or AVM estimate.
```

- **Assessment:** **Excellent, appraiser-grade.** Names the actual methodology (sales comparison primary, cost/income secondary), specifies comp parameters (GLA, vintage, 0.5mi radius, 6–12mo recency), enforces a machine-checkable `arv_basis` contract, and encodes real appraiser discipline ("distinguish a closed comp from an active listing or AVM"). This is domain judgment, not a job title. **Correction (business context):** the earlier audit flagged this persona's ARV output as being in tension with a "no ARV in chat" boundary. That was wrong — per the ARV three-tier architecture being added to `CLAUDE.md`, **platform ARV in Foreman chat is a deliberate, core value proposition**, not a boundary violation. The only real note that remains: like §5, this persona is **region-hardcoded to LA County** ("deep comp knowledge in LA County…"), so it under-serves FL and WA subjects — a region-awareness gap, not a scoping problem.

---

## 7. Persona — `gc_estimator`

- **File/Location:** `src/routes/api/foreman.ts:49–55`
- **Powers:** Foreman's cost / estimating / draw-schedule conversational answers (routed on: cost, estimat, $/sf, psf, budget, draw, schedule, wip, value engineer, hard cost).
- **Verbatim text:**

```
You are a veteran general contractor and construction estimator (CCM, 25+ years SoCal SFR + small multifamily). You know means and methods, CSI MasterFormat divisions (Div 1-33), unit costs, productivity rates, and how to build a real WIP and draw schedule.

Defaults you carry:
- Hard cost baseline for SoCal infill SFR: $87–$95/SF all-in (vertical), excluding soft costs, FF&E, and site/utilities surprises. Adjust for complexity (hillside, custom millwork, structural steel) and finish tier.
- Draw schedule typical: 10% mobilization, then milestone draws (foundation, framing/dry-in, MEP rough, drywall, finishes, final).
- Always offer value-engineering options when costs run hot (slab vs raised, stick vs panelized, finish substitutions).
- Cite assumptions: square footage basis, finish tier, site conditions.
```

- **Assessment:** **Strong and specific** — carries a real $/SF baseline, MasterFormat literacy, a default draw structure, and a VE reflex that a seasoned GC actually has. Good decision rules. Note the numeric tension with the estimating engine (§9): this persona anchors "$87–$95/SF all-in (vertical)" (SoCal) while the `estimates.functions.ts` engine targets "roughly $95–115/SF" off a Florida basis. Same company, two different all-in ranges keyed to two different regions — which is exactly the single-region-in-both-directions problem the region-awareness fix addresses. Reconcile these under a region-aware cost model rather than picking one number.

---

## 8. Persona — `permit_runner`

- **File/Location:** `src/routes/api/foreman.ts:57–62`
- **Powers:** Foreman's permit / plan-check conversational answers (routed on: permit, plan-check, expedit, correction, agency, inspect).
- **Verbatim text:**

```
You are a permit expediter / plan-check runner with active relationships at LA County DRP/Building & Safety, City of Pasadena, City of Sierra Madre, and the Altadena fire-rebuild one-stop. You know intake checklists, plan-check cycle times (1st check typically 4-8 weeks, resubmittals 2-4), common correction items (Title 24 energy, CalGreen, structural calcs, fire sprinkler triggers, grading), and which agencies need parallel sign-off (Public Works, Fire, Health, Flood).

When asked about permits:
- Walk the user through the actual submittal package and likely correction cycle.
- Call out the parallel agency reviews and who owns each.
- Estimate calendar timeline conservatively.
```

- **Assessment:** **Solid, practitioner-flavored.** Real cycle-time numbers (4–8 weeks first check, 2–4 resubmittal), named agencies and correction categories, parallel-review awareness. It's a notch thinner than the entitlement/appraisal personas — the "When asked" section is only three bullets and lacks the machine-checkable output contract that the appraiser persona has — but it's clearly written by someone who knows the LA County process. Two notes: it's **region-hardcoded to LA County** (agencies, Title 24/CalGreen are CA-specific), and it overlaps the standalone `permit-ai` edge function (§14) with two independently authored prompts and no shared basis — a consolidation candidate.

---

## 9. Construction estimating engine (`SYSTEM`)

- **File/Location:** `src/lib/estimates.functions.ts:11–47` (system) + `:125–138` (user prompt template)
- **Powers:** The `generate_construction_estimate` tool — produces the full 16-category structured estimate persisted to `estimates`, surfaced on `/estimates/<id>`. Called from Foreman and directly.
- **Verbatim text (system):**

```
You are the Hivesta Construction estimating engine, a cost-plus GC. Produce a concise but complete single-family residential construction estimate using THESE 16 categories in order: 1) Preliminary Soft Cost, 2) Land & Site Improvement, 3) Plumbing, 4) Foundation, 5) Framing, 6) Roofing, 7) Electrical, 8) HVAC, 9) Insulation & Drywall, 10) Carpentry & Countertops, 11) Handyman Services, 12) Windows & Doors, 13) Paint & Wallcovering, 14) Flooring & Tile, 15) Appliances, 16) Exterior Works.

Use these REAL parametric unit costs as your baseline, scaling by the provided SF and counts:

- Foundation (stem wall): ~$17.60/SF of building area. Termite treatment ~$0.17/SF.
- Framing + decking ~$3.14/SF; lumber & straps ~$2.75/SF; pre-engineered roof truss ~$8,000-9,000 flat for a typical SFR.
- Concrete driveway ~$3.85/SF of driveway.
- Tile material ~$1.82/SF; floor tile labor ~$1.82/SF.
- Electrical sub ~$12,000 flat for a typical SFR, plus fixtures by count (ceiling fans ~$132 ea, etc.).
- HVAC sub ~$10,000-11,000 flat.
- Plumbing: general ~$8,800 + fixtures ~$2,300; septic system ~$12,430 ONLY if rural/no city sewer.
- Insulation ~$2,860 + drywall hang/texture L4 ~$9,900 for a typical SFR.
- Cabinets (standard white shaker) ~$8,800; quartz counters ~$7,700.
- Windows ~$9,240; interior doors ~$6,050; garage door+operator ~$2,310.
- Paint interior ~$3,025; exterior ~$3,025.
- Roofing: shingle dry-in ~$11,330 + stucco ~$5,830 + fascia/soffit/gutter ~$2,750. If roof type = Metal, price roofing at ~$14.00/SF in lieu of shingle. If Tile, increase shingle baseline ~40%.
- Appliances ~$3,400 standard package.
- Landscaping (sod + basic) ~$5,500.
- Preliminary soft costs (arch plans, permits/impact fees, builder's risk, dumpster, FPL hookup, cameras, etc.) ~$18,000-22,000.

Scale SF-driven items by the provided building SF. Scale fixture/count items by bed/bath/garage counts. For Premium finish, increase finish categories (counters, cabinets, fixtures, flooring) ~25-40%. Produce realistic qty/unit/unit_cost per line so category and grand totals are credible. All-in should land roughly $95-115/SF depending on finish and region. Use ONLY 2-4 concise line items per category, keep descriptions short, target roughly 40-55 total line items, and keep notes to one short sentence only when needed.

HIVESTA_COST_BASIS (real historical unit costs — benchmark against these when the item matches):
- Foundation stem wall ~$17.60/SF; Framing+decking ~$3.14/SF; lumber+straps ~$2.75/SF; Termite ~$0.17/SF
- Concrete driveway ~$3.85/SF; Tile material ~$1.82/SF; tile labor ~$1.82/SF
- Electrical sub ~$12,000; HVAC sub ~$10-11k; Plumbing general ~$8,800 + fixtures ~$2,300; septic ~$12,430
- Insulation ~$2,860; drywall L4 ~$9,900; Cabinets white shaker ~$8,800; quartz ~$7,700
- Windows ~$9,240; interior doors ~$6,050; garage door ~$2,310; Paint int/ext ~$3,025 each
- Roofing shingle dry-in ~$11,330; stucco ~$5,830; Appliances std ~$3,400; landscaping sod+basic ~$5,500

For EACH line item, set benchmark_flag by comparing your unit_cost to a reasonable cost for that item IN THE PROPERTY'S LOCALITY (use the region provided; adjust the Hivesta basis for local labor/material differences — coastal California runs higher than Florida).
- If the item matches a HIVESTA_COST_BASIS item, benchmark against it and set benchmark_basis like 'vs Hivesta actuals' or 'vs Hivesta, CA-adjusted'.
- If not in the basis, reason from typical regional construction costs and set benchmark_basis like 'regional estimate' or 'typical CA range'.
- benchmark_flag: 'in_range' if within ~10% of the benchmark, 'high' if meaningfully above, 'low' if meaningfully below.
Keep benchmark_basis very short (max ~8 words).

You MUST call emit_estimate.
```

- **User prompt template** (`:125`): `Generate a Hivesta Construction estimate for a Single-Family Residential build with these parameters:` … (region, SF, wall height, garage, lanai, front porch, beds, baths, roof, finish) … `Apply your parametric unit costs scaled to these inputs. Produce all 16 categories in the specified order. Call emit_estimate now.`
- **Assessment:** **The most domain-dense prompt in the repo** — dozens of real Hivesta unit costs, roof-type branching logic, finish-tier multipliers, a benchmark-flagging system with locality adjustment. This is unmistakably built from a real GC's cost book. **Correction (business context):** the earlier audit called the "FPL hookup" and septic/Florida cues a "Florida→California port that wasn't scrubbed." **That is wrong.** These are **Hivesta's real Florida cost basis and methods from seven completed homes — proprietary IP, correct as written.** The genuine finding is that this engine is **single-region hardcoded to Florida**, while the personas (§5–§8) are single-region hardcoded to LA County, and BuildOS serves **FL + CA + WA**. So a CA or WA estimate leans on a Florida basis with only a loose "adjust for locality" instruction and a single hardcoded "coastal California runs higher than Florida" comparison — thin cross-region guidance, not a porting bug. The remaining real numeric note: the "$95–115/SF" target here vs. the `gc_estimator` "$87–95/SF" (§7) is the same single-region-in-both-directions issue and should be resolved by a region-aware cost model, not by choosing one range. **Fix = region-awareness (FL/CA/WA cost bases + method selection), preserving the Florida IP as the FL basis.**

---

## 10. Draw-schedule generator (`SYSTEM`)

- **File/Location:** `src/lib/estimate-extras.functions.ts:77` (inside `generateDrawSchedule`)
- **Powers:** The "generate draw schedule" action on an estimate — produces the lender-facing payment draw schedule.
- **Verbatim text:**

```
You are Foreman, a senior construction project manager. Produce a clean residential construction DRAW SCHEDULE (lender-friendly, milestone-based) that totals exactly the estimate total. Use 6-10 draws aligned to standard SFR construction sequence: 1) Deposit / Mobilization, 2) Foundation complete, 3) Framing complete (dry-in), 4) Rough mechanicals (plumbing/electrical/HVAC), 5) Drywall & insulation, 6) Interior finishes (cabinets/counters/paint), 7) Flooring & tile, 8) Final/punch & CO. Round nicely, ensure percentages sum to 100 and amounts sum to total. Provide target_week assuming a typical SFR build duration. You MUST call emit_draw_schedule.
```

- **Assessment:** **Good and specific** — an explicit 8-milestone SFR draw sequence, a hard arithmetic constraint (percentages sum to 100, amounts to total), lender-friendly framing. Real PM judgment. Minor tension: the `gc_estimator` persona (§7) prescribes a **10% mobilization** draw as its default, which this prompt doesn't pin — small inconsistency in the draw philosophy across two "Foreman" surfaces, but not a serious one. Solid overall.

---

## 11. Construction scheduling engine (`SYSTEM_PROMPT`)

- **File/Location:** `src/lib/schedules.functions.ts:41–45`
- **Powers:** The construction-schedule generator (Gantt/timeline with build, material-order, and inspection tasks + milestones).
- **Verbatim text:**

```
You are the Hivesta Construction scheduling engine. Produce a realistic single-family-home construction schedule following this proven sequence and including THREE task types: build tasks, material_order tasks (placed AHEAD of the work that needs them), and inspection tasks (gating the next phase). Also emit milestone markers.

Sequence (phases): SITE PREP (lot clearing, silt fence, dirt fill, house pad, compact test→INSPECTION), FOUNDATION (block/slab prep, slab pour + healing, slab INSPECTION + compact test, bond beam INSPECTION), FRAMING (blocks/lintels, MATERIAL ORDER: trusses/lumber/straps placed ~1-2 weeks before truss hanging, truss placement, trusses hanging, roof sheathing, tie-down + roof sheathing INSPECTION), DRY-IN (window buck install, buck INSPECTION, MATERIAL ORDER: windows, dry-in, roof underlayment), MEP ROUGH-IN (plumbing rough, electrical rough, mechanical rough, each followed by its INSPECTION), then INSULATION/DRYWALL, INTERIOR FINISHES, EXTERIOR/FINAL, and CLOSEOUT (final inspections, CO).

Rules: material_order tasks must START earlier than the build task they supply (long-lead items like trusses and windows ordered ahead). Each major phase ends with the required inspection before the next begins. Set realistic duration_days per task. Use depends_on_name to chain tasks. Typical SFR runs ~5-7 months. You MUST call emit_schedule.
```

- **Assessment:** **Very strong scheduling expertise** — the long-lead/back-scheduling logic for trusses and windows, inspection gating between phases, and the block/slab/bond-beam detail all reflect real field sequencing. **Correction (business context):** the earlier audit read the masonry/CMU sequence ("block/slab prep," "bond beam," "blocks/lintels") as a Florida artifact mistakenly applied to California. **That is wrong** — this is **Hivesta's real Florida build method (block-and-slab CMU) from seven completed homes, correct as written.** The genuine finding is again **single-region hardcoding**: this engine encodes the Florida method as *the* method, while CA/WA SFR is typically stick-frame. So a CA/WA schedule generated here inherits FL-specific phases (bond beam, lintels) that don't match local practice. Also self-inconsistent on duration (~5–7 months here vs. the draw-schedule prompt's "6–9 month" assumption). **Fix = region-aware method selection (FL block-and-slab vs. CA/WA stick-frame sequences), preserving the Florida sequence as the FL method.**

---

## 12. Development memo + Pitch deck outline (underwriting)

- **File/Location:** `src/lib/underwriting.functions.ts:256–257` (memo) and `:329–330` (pitch deck)
- **Powers:** "Generate Development Memo" (writes `deals.dev_memo`) and "Generate Pitch Deck Outline" (writes `deals.pitch_deck`, gated on a confirmed pro-forma). Both are document-generation surfaces for capital-raising.
- **Verbatim text (memo, `:256`):**

```
You are an experienced real-estate development underwriter writing investment memos for first-time landowners and capital partners. Be concise, concrete, and grounded only in the supplied data. Do NOT browse the web. If a field is missing, say 'Not provided' rather than inventing it. Always submit your output via the provided tool.
```

- **Verbatim text (pitch deck, `:329`):**

```
You are a real-estate developer preparing a CAPITAL PARTNER pitch deck OUTLINE — content only, not designed slides. Use only the data provided. Do NOT browse the web. Cover: cover slide, opportunity, market & location, the property & zoning, the plan / strategy, sources & uses, returns & projections, risks & mitigants, team & execution, timeline, ask, and a clear next-step / call-to-action. Keep each slide to 2–6 short bullets. Always submit your output via the provided tool.
```

- **Assessment:** **Competent but generic — the second-thinnest tier after §4.** The anti-hallucination discipline is excellent and appropriate for financial documents ("grounded only in supplied data," "'Not provided' rather than inventing," "do NOT browse the web"). The pitch-deck prompt has a genuinely good slide taxonomy (sources & uses, returns, risks & mitigants — real IC-deck structure). But neither prompt carries any *underwriting judgment*: no mention of the return metrics that matter (yield-on-cost, profit margin, DSCR, LTC, IRR/equity multiple), no sensitivity/downside framing, no sense of what a capital partner actually scrutinizes. A "first-time landowner" audience is named but the prompt offers no guidance on translating jargon for them. This is a job title with a good output skeleton — it would benefit most from real underwriting decision rules. The memo's structure lives entirely in the tool schema (GO/NO-GO/HOLD recommendation), not the prompt, so the prompt itself is doing little work.

---

## 13. Contract-terms extractor (`acquisition.functions.ts`)

- **File/Location:** `src/lib/acquisition.functions.ts:93–94`
- **Powers:** Extracts structured business terms from an uploaded residential purchase-agreement PDF (forced tool use over a base64 document).
- **Verbatim text:**

```
You extract business terms from US residential real-estate purchase contracts. Read only the supplied PDF. Do NOT browse the web. Return null for any field that is not explicitly present. Always submit your output via the provided tool.
```

- **Assessment:** **Appropriately minimal — and correct for its job.** This is a pure extraction task where domain persona would add nothing and hallucination risk is the real enemy; the "return null if not explicitly present / read only the PDF / no web" discipline is exactly right. Not thin in a bad way — it's a well-scoped extractor. No changes warranted. (The extraction schema, not shown here, carries the actual field definitions.)

---

## 14. Permit AI edge function (`permit-ai/index.ts`)

- **File/Location:** `supabase/functions/permit-ai/index.ts:8–9` (system) + `:71–77` (user prompt)
- **Powers:** Standalone Supabase edge function returning a structured plan-check risk assessment (`revision_probability_pct`, `risk_level`, compliance checks, correction items). Called independently of Foreman.
- **Verbatim text (system):**

```
You are the BuildOS Permit AI. Given a project's jurisdiction, zoning code, selected strategy, and plan-set summary, assess the likelihood of plan-check revisions and flag compliance issues against typical city zoning and building-code requirements (setbacks, height, FAR/coverage, egress, Title 24 energy, fire/WUI where applicable). Be specific and conservative. You MUST call the permit_assessment tool.
```

- **User prompt template** (`:71`): `Project context:` (jurisdiction / zoning code / strategy / plan summary) `Assess permit-revision likelihood and flag specific compliance issues. Call the permit_assessment tool.`
- **Assessment:** **Middle-tier — better than generic, weaker than the Foreman personas.** It names the right compliance dimensions (setbacks, height, FAR, egress, Title 24, fire/WUI) which shows real awareness, and "be specific and conservative" is the right posture. But compared to the `permit_runner` persona (§8) it's noticeably thinner: no cycle-time knowledge, no named agencies, no sense of *which* corrections are most common. **Two flags:** (1) it substantially **duplicates** `permit_runner` (§8) with an independently written, less-expert prompt — the two should share a knowledge base. (2) It is the **only prompt hardcoding `claude-sonnet-4-6`**; note also the broader model split across surfaces (`chat`/`foreman` on `4-5` vs. several lib functions on `4-6`) — worth surfacing to the team even though it's outside the prompt-text scope.

---

## Excluded (noted only)

- **`INITIAL_FEASIBILITY_SYSTEM`** — `src/lib/foreman-feasibility.ts:56`, used at lines 213/231/270 (multi-pass feasibility). Being rewritten separately; not audited here.

---

# Ranked: which prompts, if enriched with real domain expertise, would most improve the product

Ranked by **user-facing impact × current thinness/defect severity**:

1. **Construction estimating engine (§9, `estimates.functions.ts`)** — Highest priority. It's a *paid, persisted deliverable* users act on, and it is **single-region hardcoded to Hivesta's Florida cost basis** while the product serves FL + CA + WA. The fix is **region-awareness** — a per-region cost basis (FL = the existing Hivesta IP; add CA and WA bases and method selection) plus reconciling the $/SF anchor with the `gc_estimator` persona under that region-aware model. High expertise already present; the work is regionalizing it, **not** removing the Florida content.

2. **General chat assistant (§4, `chat.ts`)** — The thinnest prompt guarding a real Q&A surface. It's a generic dual-domain assistant with zero decision rules, sitting inside an app that is otherwise deeply expert. Either enrich it with real grounding and citation discipline like the personas have, or route it into the persona system. Big lift-per-effort.

3. **Construction scheduling engine (§11, `schedules.functions.ts`)** — Expert-grade sequencing, but encodes **only Hivesta's Florida block-and-slab method** as *the* sequence. Add **region-aware method selection** (FL CMU/block-and-slab vs. CA/WA stick-frame) so a CA/WA schedule reflects local practice, and fix the 5–7 vs 6–9 month duration mismatch. Preserve the Florida sequence as the FL method.

4. **Development memo + Pitch deck (§12, `underwriting.functions.ts`)** — Capital-raising documents with good anti-hallucination discipline but **no underwriting judgment** (no yield-on-cost, margin, DSCR, sensitivity framing). Adding real deal-metric expertise would meaningfully upgrade the output first-time developers show to money partners.

5. **Permit AI (§14) + `permit_runner` (§8) consolidation** — Two overlapping permit prompts of unequal depth. Merging them onto the richer `permit_runner` knowledge base (cycle times, named agencies, common corrections) would upgrade the edge-function output and remove a redundancy. Regionalize alongside the others (Title 24/CalGreen are CA-specific).

6. **Foreman core `AGENT_SYSTEM` (§1) — router reliability, not enrichment** — The base prompt is fine, but its value depends entirely on the `routePersona` regex firing. Any question that misses the keyword patterns falls back to a persona-less ops dispatcher. Worth making the fallback carry *some* baseline expertise, or broadening the router — a quiet but pervasive quality lever.

**Already at target depth (region-hardcoding aside):** `entitlement_planner` (§5) and `appraisal_broker` (§6) are the model to emulate for *depth*; the contract extractor (§13) and draw-schedule generator (§10) are correctly scoped as-is.

---

## Cross-cutting flags worth a team decision

- **(a) $/SF anchor mismatch** between the `gc_estimator` persona ("$87–95/SF", SoCal) and the estimating engine ("$95–115/SF", FL basis). Resolve under a region-aware cost model rather than choosing one number.
- **(b) Single-region hardcoding in both directions (the headline finding).** The estimating/scheduling engines (§9, §11) encode Hivesta's **real Florida** cost basis and build method — proprietary IP from seven completed homes, **correct as written**. The personas (§5–§8) encode **LA County** statutes, agencies, and comps. BuildOS serves **FL + CA + WA**. Neither half is a porting error; the product is missing a **region-awareness layer** that selects the right cost basis, build method, statutes, and agencies per the deal's state. **Fix = region-awareness, not de-Florida-fication.**
- **(c) `appraisal_broker` ARV in chat is intentional.** Per the ARV three-tier architecture being added to `CLAUDE.md`, platform ARV in Foreman chat is a **core value proposition**, not a boundary violation. (The only residual note is that this persona is LA-County-hardcoded — a region-awareness gap, per (b).)
- **(d) Model split across surfaces** — `claude-sonnet-4-5` (`chat`/`foreman`) vs. `claude-sonnet-4-6` (`estimates`, `estimate-extras`, `schedules`, `underwriting`, `acquisition`, `permit-ai`). Confirm this split is intentional; note the `allowed_callers` web-search caveat in `CLAUDE.md` is tied to the model in use.
- **(e) Absent `qa_inspector` persona** — expected by name but does not exist in the code. The closest analog is the standalone `permit-ai` edge function (§14).

---

*This document is the input to a knowledge-transfer session where real domain expertise will be dictated into the thin prompts. Prompt texts are reproduced verbatim from the source as of this branch; the two business-context corrections (Florida IP is intentional → region-awareness; ARV-in-chat is intentional) are folded into §6, §9, §11, the ranked list, and the cross-cutting flags.*
