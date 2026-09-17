import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function inspectCompliance() {
  const { data: users } = await supabase.auth.admin.listUsers();
  const testUser = users.users[0];
  console.log("User:", testUser.id);

  // Check companies
  const { data: comps } = await supabase.from("companies").select("*");
  console.log("Companies:", comps);

  // Check company_compliance_items
  const { data: items, error: iErr } = await supabase.from("company_compliance_items").select("*");
  console.log("Items count:", items?.length, iErr ?? "");

  // Try insert with service role
  if (comps?.[0]?.id) {
    const testRow = {
      company_id: comps[0].id,
      owner_id: testUser.id,
      kind: "general_liability",
      label: "Test GL",
      carrier: "Travelers",
      coverage_limit: 1000000,
      annual_premium: 6500,
    };
    const { data: ins, error: insErr } = await supabase.from("company_compliance_items").insert(testRow).select().single();
    console.log("Insert result:", ins, insErr);
    if (ins?.id) {
      await supabase.from("company_compliance_items").delete().eq("id", ins.id);
    }
  }
}

inspectCompliance();
