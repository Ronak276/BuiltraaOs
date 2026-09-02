import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";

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

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function seedAll() {
  const { data: authUsers } = await supabase.auth.admin.listUsers();
  const users = authUsers?.users ?? [];

  console.log(`Found ${users.length} users. Ensuring each has a sample project with Build Sheet actuals...`);

  for (const u of users) {
    // Check if user has a project
    let { data: existing } = await supabase.from("projects").select("id").eq("owner_id", u.id).limit(1);
    let projectId = existing?.[0]?.id;

    if (!projectId) {
      const { data: newProj, error: pErr } = await supabase
        .from("projects")
        .insert({
          name: "123 Main St — Luxury Custom Build",
          owner_id: u.id,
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
        .select("id")
        .single();

      if (pErr) {
        console.warn(`Could not create project for ${u.email}:`, pErr.message);
        continue;
      }
      projectId = newProj.id;
    }

    // Seed cost items for this project
    await supabase.from("project_cost_items").delete().eq("project_id", projectId);

    const items = [
      {
        project_id: projectId,
        owner_id: u.id,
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
      },
      {
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
        project_id: projectId,
        owner_id: u.id,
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
    ];

    await supabase.from("project_cost_items").insert(items);
  }

  console.log("✅ All users now have their own seeded project and Build Sheet actuals!");
}

seedAll().catch(console.error);
