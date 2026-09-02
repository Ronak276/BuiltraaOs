import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";

// Load .env
const envPath = path.resolve(process.cwd(), ".env");
let SUPABASE_URL = "https://vagmlwffogmiggmzfwka.supabase.co";
let SUPABASE_SERVICE_ROLE_KEY = "";

if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, "utf-8");
  const urlMatch = content.match(/SUPABASE_URL=["']?([^"'\r\n]+)["']?/);
  const keyMatch = content.match(/SUPABASE_SERVICE_ROLE_KEY=["']?([^"'\r\n]+)["']?/);
  if (urlMatch) SUPABASE_URL = urlMatch[1].trim();
  if (keyMatch) SUPABASE_SERVICE_ROLE_KEY = keyMatch[1].trim();
}

console.log("Connecting to Supabase:", SUPABASE_URL);
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function main() {
  console.log("Checking project_cost_items table...");
  const { data: testCheck, error } = await supabase.from("project_cost_items").select("id").limit(1);
  if (error) {
    console.error("Table check error:", error.message);
    return;
  }
  console.log("✅ Table project_cost_items is ready!");

  // Find a user or profile
  const { data: profiles } = await supabase.from("profiles").select("id").limit(1);
  let userId = profiles?.[0]?.id;

  if (!userId) {
    const { data: authUsers } = await supabase.auth.admin.listUsers();
    userId = authUsers?.users?.[0]?.id;
  }

  if (!userId) {
    console.log("No user found in profiles or auth. Checking deals...");
    const { data: deals } = await supabase.from("deals").select("id, owner_id").limit(1);
    userId = deals?.[0]?.owner_id;
  }

  if (!userId) {
    userId = "00000000-0000-0000-0000-000000000000";
  }

  console.log("Using Owner ID:", userId);

  // Fetch or create a project
  let { data: projects } = await supabase.from("projects").select("id, name, owner_id").limit(1);
  let project = projects?.[0];

  if (!project) {
    console.log("Creating default sample Project: '123 Main St — Luxury Custom Build'...");
    const { data: newProj, error: pCreateErr } = await supabase
      .from("projects")
      .insert({
        name: "123 Main St — Luxury Custom Build",
        owner_id: userId,
        status: "Active",
        current_phase: "Pre-Construction",
        property_type: "Single Family Residential",
        finished_living_sf: 2850,
        gross_construction_sf: 3200,
        bedrooms: 4,
        bathrooms: 3.5,
        contract_value: 750000,
        budget_allocated: 485000,
        start_date: "2026-08-01",
        target_completion: "2027-04-30",
        budget_by_category: {
          ACQ: 140000,
          PRE: 35000,
          CON: 250000,
          FIN: 28000,
          HOLD: 16000,
          DIS: 16000,
        },
      })
      .select("id, name, owner_id")
      .single();

    if (pCreateErr) {
      console.error("Project creation error:", pCreateErr.message);
      return;
    }
    project = newProj;
  }

  console.log(`\nSeeding comprehensive line items into Project "${project.name}" (ID: ${project.id})...`);

  // Clear existing cost items for this project to ensure clean idempotent seed
  await supabase.from("project_cost_items").delete().eq("project_id", project.id);

  const sampleItems = [
    // 1. ACQ — Acquisition
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "ACQ",
      subcategory: "Land / purchase price",
      cost_code: "ACQ-100",
      description: "Contract Purchase Price (123 Main St Parcel)",
      vendor: "First American Title & Escrow Co.",
      invoice_number: "ALTA-2026-8819",
      doc_date: "2026-08-10",
      quantity: 1,
      unit: "ls",
      unit_cost: 135000,
      amount: 135000,
      source_type: "extracted",
      source_doc_name: "ALTA_Settlement_Statement.pdf",
      confidence_score: 0.98,
      needs_review: false,
      audit_note: "Extracted from ALTA settlement statement line 101",
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "ACQ",
      subcategory: "Title and escrow",
      cost_code: "ACQ-120",
      description: "Owner Title Insurance Policy & Escrow Settlement Closing Fee",
      vendor: "First American Title & Escrow Co.",
      invoice_number: "ALTA-2026-8819",
      doc_date: "2026-08-10",
      quantity: 1,
      unit: "ls",
      unit_cost: 2150,
      amount: 2150,
      source_type: "extracted",
      source_doc_name: "ALTA_Settlement_Statement.pdf",
      confidence_score: 0.96,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "ACQ",
      subcategory: "Recording and transfer tax",
      cost_code: "ACQ-130",
      description: "County Deed Recording & State Documentary Stamp Tax",
      vendor: "County Recorder",
      invoice_number: "REC-2026-4412",
      doc_date: "2026-08-10",
      quantity: 1,
      unit: "ls",
      unit_cost: 1320,
      amount: 1320,
      source_type: "extracted",
      source_doc_name: "ALTA_Settlement_Statement.pdf",
      confidence_score: 0.95,
      needs_review: false,
    },

    // 2. PRE — Pre-Development
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "PRE",
      subcategory: "Architecture and engineering",
      cost_code: "PRE-200",
      description: "Architectural Construction Documents & Structural Engineering Calcs",
      vendor: "Pacific Coast Architectural Design Group",
      invoice_number: "PLN-2026-A101",
      doc_date: "2026-08-15",
      quantity: 1,
      unit: "ls",
      unit_cost: 18500,
      amount: 18500,
      source_type: "extracted",
      source_doc_name: "Architectural_Contract_PacificDesign.pdf",
      confidence_score: 0.97,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "PRE",
      subcategory: "Permits and plan review",
      cost_code: "PRE-220",
      description: "Municipal Building Permit Intake & Plan Review Fees",
      vendor: "City Building & Safety Department",
      invoice_number: "BLD-2026-0941",
      doc_date: "2026-08-20",
      quantity: 1,
      unit: "ls",
      unit_cost: 7420,
      amount: 7420,
      source_type: "manual",
      confidence_score: 1.0,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "PRE",
      subcategory: "Testing and special inspection",
      cost_code: "PRE-250",
      description: "Geotechnical Soils Compaction & Boring Test Report",
      vendor: "GeoTech Engineering Associates",
      invoice_number: "GEO-8812",
      doc_date: "2026-08-22",
      quantity: 1,
      unit: "ls",
      unit_cost: 3200,
      amount: 3200,
      source_type: "extracted",
      source_doc_name: "Geotech_Soils_Report_Invoice.pdf",
      confidence_score: 0.94,
      needs_review: false,
    },

    // 3. CON — Construction
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "CON",
      subcategory: "16-category hard cost structure (existing estimate)",
      cost_code: "03-3000",
      description: "Foundation Monolithic Slab Pour & Grade Beam Footings",
      vendor: "Apex Concrete & Foundations LLC",
      invoice_number: "INV-4402",
      doc_date: "2026-08-25",
      quantity: 2850,
      unit: "sqft",
      unit_cost: 14.50,
      amount: 41325,
      source_type: "extracted",
      source_doc_name: "Apex_Concrete_Foundation_INV4402.pdf",
      confidence_score: 0.98,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "CON",
      subcategory: "16-category hard cost structure (existing estimate)",
      cost_code: "06-1000",
      description: "2x4 and 2x6 Framing Lumber Package, Headers & Pre-cut Studs",
      vendor: "Apex Lumber & Building Supplies",
      invoice_number: "INV-2026-8841",
      doc_date: "2026-08-26",
      quantity: 1,
      unit: "pkg",
      unit_cost: 39500,
      amount: 39500,
      source_type: "extracted",
      source_doc_name: "Apex_Lumber_Framing_8841.pdf",
      confidence_score: 0.98,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "CON",
      subcategory: "16-category hard cost structure (existing estimate)",
      cost_code: "26-0000",
      description: "Rough-in Electrical Wiring & 200A Distribution Panel",
      vendor: "METRO ELECTRICAL & LIGHTING CORP",
      invoice_number: "INV-2026-9012",
      doc_date: "2026-08-27",
      quantity: 1,
      unit: "ls",
      unit_cost: 16500,
      amount: 16500,
      source_type: "extracted",
      source_doc_name: "Metro_Electrical_RoughIn_9012.pdf",
      confidence_score: 0.97,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "CON",
      subcategory: "General conditions",
      cost_code: "CON-310",
      description: "Jobsite Dumpster Rentals, Temp Toilet & Construction Power",
      vendor: "United Site Services",
      invoice_number: "USS-2026-11",
      doc_date: "2026-08-28",
      quantity: 1,
      unit: "mo",
      unit_cost: 2450,
      amount: 2450,
      source_type: "manual",
      confidence_score: 1.0,
      needs_review: false,
    },

    // 4. FIN — Financing
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "FIN",
      subcategory: "Origination and points",
      cost_code: "FIN-400",
      description: "Construction Debt Origination Fee (1.5% on $400k Note)",
      vendor: "Pacific Coast Capital Bank",
      invoice_number: "LN-2026-09",
      doc_date: "2026-08-11",
      quantity: 1,
      unit: "ls",
      unit_cost: 6000,
      amount: 6000,
      source_type: "extracted",
      source_doc_name: "Construction_Loan_Statement.pdf",
      confidence_score: 0.95,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "FIN",
      subcategory: "Lender legal, appraisal, inspection fees",
      cost_code: "FIN-440",
      description: "Lender Commercial Appraisal & Monthly Draw Inspection Fee",
      vendor: "Pacific Coast Capital Bank",
      invoice_number: "LN-2026-09",
      doc_date: "2026-08-11",
      quantity: 1,
      unit: "ls",
      unit_cost: 2250,
      amount: 2250,
      source_type: "extracted",
      source_doc_name: "Construction_Loan_Statement.pdf",
      confidence_score: 0.94,
      needs_review: false,
    },

    // 5. HOLD — Holding Costs
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "HOLD",
      subcategory: "Insurance",
      cost_code: "HOLD-510",
      description: "12-Month Builder's Risk & Comprehensive General Liability Policy",
      vendor: "Liberty Mutual Insurance",
      invoice_number: "POL-992140",
      doc_date: "2026-08-12",
      quantity: 1,
      unit: "yr",
      unit_cost: 3850,
      amount: 3850,
      source_type: "extracted",
      source_doc_name: "Builders_Risk_Insurance_Binder.pdf",
      confidence_score: 0.96,
      needs_review: false,
    },
    {
      project_id: project.id,
      owner_id: project.owner_id || userId,
      spine_category: "HOLD",
      subcategory: "Property tax",
      cost_code: "HOLD-500",
      description: "County Ad Valorem Property Tax Proration (Q3 Holding)",
      vendor: "County Tax Collector",
      invoice_number: "TAX-2026-Q3",
      doc_date: "2026-08-14",
      quantity: 1,
      unit: "ls",
      unit_cost: 1680,
      amount: 1680,
      source_type: "manual",
      confidence_score: 1.0,
      needs_review: false,
    },
  ];

  const { error: insErr } = await supabase.from("project_cost_items").insert(sampleItems);
  if (insErr) {
    console.error("Failed to seed items:", insErr.message);
    return;
  }

  console.log(`\n🎉 SUCCESS! Seeded ${sampleItems.length} line items across ACQ, PRE, CON, FIN, HOLD into:`);
  console.log(`👉 Project Name: "${project.name}"`);
  console.log(`👉 Project ID:   ${project.id}`);
  console.log(`👉 URL:          http://localhost:5173/projects/${project.id}`);
}

main().catch(console.error);
