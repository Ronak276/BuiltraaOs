import { createClient } from "@supabase/supabase-js";


const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: { persistSession: false },
  }
);

async function main() {
  console.log("=== LISTING ALL STORAGE BUCKETS ===");
  const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
  if (bErr) {
    console.error("Error listing buckets:", bErr);
    return;
  }
  console.log("Buckets found:", buckets.map((b) => b.name));

  for (const b of buckets) {
    console.log(`\n--- Files in bucket: ${b.name} ---`);
    const { data: rootFiles, error: rErr } = await supabase.storage.from(b.name).list("", { limit: 100 });
    if (rErr) {
      console.log(`Error listing root of ${b.name}:`, rErr.message);
      continue;
    }
    console.log(`Items at root of ${b.name} (${rootFiles?.length || 0}):`, rootFiles?.map(f => `${f.name} (${f.id ? 'file' : 'folder'})`));
    
    // Check 'vendors' folder in this bucket:
    const vendorFolder = rootFiles?.find(f => f.name === "vendors");
    if (vendorFolder) {
      const { data: vSub } = await supabase.storage.from(b.name).list("vendors", { limit: 100 });
      console.log(`  Items in ${b.name}/vendors/ (${vSub?.length || 0}):`, vSub?.map(f => f.name));
      for (const sub of (vSub || []).slice(0, 10)) {
        const { data: subFiles } = await supabase.storage.from(b.name).list(`vendors/${sub.name}`, { limit: 100 });
        console.log(`    Files in ${b.name}/vendors/${sub.name}/:`, subFiles?.map(f => f.name));
      }
    }
  }

  console.log("\n=== CHECKING VENDOR ONBOARDING / SETTINGS IN DATABASE ===");
  const { data: settings } = await supabase.from("app_settings").select("id, name, value").limit(50);
  console.log("app_settings keys:", settings?.map(s => s.name));
  
  const vendorSetting = settings?.find(s => s.name === "vendor_onboarding_sessions");
  if (vendorSetting) {
    const sessions = typeof vendorSetting.value === "string" ? JSON.parse(vendorSetting.value) : vendorSetting.value;
    console.log("Total vendor onboarding sessions:", Object.keys(sessions || {}).length);
    let docsCount = 0;
    for (const [id, s] of Object.entries(sessions || {})) {
      const docs = s.documents || [];
      if (docs.length > 0 || s.w9_url || s.coi_url) {
        console.log(`Vendor session ${id} (${s.vendor_name}): docs=${docs.length}, w9=${!!s.w9_url}, coi=${!!s.coi_url}`);
        docsCount += docs.length;
      }
    }
    console.log("Total documents in sessions:", docsCount);
  }

  // Also check vendors table
  const { data: vendors } = await supabase.from("vendors").select("id, name, w9_url, coi_url, license_url, documents").limit(100);
  console.log("\nTotal vendors in 'vendors' table:", vendors?.length);
  const withDocs = vendors?.filter(v => v.documents?.length || v.w9_url || v.coi_url || v.license_url);
  console.log("Vendors with docs/w9/coi in 'vendors' table:", withDocs?.length);
  for (const v of (withDocs || []).slice(0, 10)) {
    console.log(`Vendor ${v.name}: w9=${v.w9_url}, coi=${v.coi_url}, docs=${JSON.stringify(v.documents)}`);
  }
}

main().catch(console.error);
