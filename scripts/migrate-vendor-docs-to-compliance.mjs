import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

async function listAll(bucket, prefix = "") {
  let files = [];
  const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error || !data) return files;
  
  for (const item of data) {
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.id) {
      files.push({ ...item, fullPath });
    } else {
      const sub = await listAll(bucket, fullPath);
      files = files.concat(sub);
    }
  }
  return files;
}

async function main() {
  console.log("=== STARTING MIGRATION OF VENDOR DOCUMENTS TO 'vendor-compliance' BUCKET ===");
  
  // 1. Get all files in deal-files/vendors/
  const filesToMigrate = await listAll("deal-files", "vendors");
  console.log(`Found ${filesToMigrate.length} files to migrate.`);

  let copied = 0;
  for (const file of filesToMigrate) {
    try {
      // Download from deal-files
      const { data: fileData, error: dlErr } = await supabase.storage
        .from("deal-files")
        .download(file.fullPath);
      
      if (dlErr || !fileData) {
        console.error(`Error downloading ${file.fullPath}:`, dlErr?.message);
        continue;
      }

      const buffer = Buffer.from(await fileData.arrayBuffer());
      
      // Upload to vendor-compliance with same path
      const { error: upErr } = await supabase.storage
        .from("vendor-compliance")
        .upload(file.fullPath, buffer, {
          contentType: file.metadata?.mimetype || "application/pdf",
          upsert: true,
        });

      if (upErr) {
        console.error(`Error uploading to vendor-compliance (${file.fullPath}):`, upErr.message);
      } else {
        copied++;
        console.log(`[${copied}/${filesToMigrate.length}] Migrated: ${file.fullPath}`);
      }
    } catch (err) {
      console.error(`Exception on ${file.fullPath}:`, err);
    }
  }

  console.log(`\nSuccessfully migrated ${copied} of ${filesToMigrate.length} files to 'vendor-compliance'.`);

  // 2. Update Database records: app_settings
  console.log("\n=== UPDATING DATABASE REFERENCES ===");
  const { data: settings } = await supabase.from("app_settings").select("id, name, value");
  for (const s of (settings || [])) {
    if (typeof s.value === "string" && s.value.includes("deal-files/vendors")) {
      const updatedValue = s.value.replaceAll("deal-files/vendors", "vendor-compliance/vendors");
      await supabase.from("app_settings").update({ value: updatedValue }).eq("id", s.id);
      console.log(`Updated app_settings row: ${s.name || s.id}`);
    }
  }

  // 3. Update vendors table URLs
  const { data: vendors } = await supabase.from("vendors").select("id, name, w9_url, coi_url, license_url, documents");
  for (const v of (vendors || [])) {
    const patch = {};
    if (v.w9_url && v.w9_url.includes("deal-files/vendors")) {
      patch.w9_url = v.w9_url.replaceAll("deal-files/vendors", "vendor-compliance/vendors");
    }
    if (v.coi_url && v.coi_url.includes("deal-files/vendors")) {
      patch.coi_url = v.coi_url.replaceAll("deal-files/vendors", "vendor-compliance/vendors");
    }
    if (v.license_url && v.license_url.includes("deal-files/vendors")) {
      patch.license_url = v.license_url.replaceAll("deal-files/vendors", "vendor-compliance/vendors");
    }
    if (v.documents && JSON.stringify(v.documents).includes("deal-files/vendors")) {
      patch.documents = JSON.parse(JSON.stringify(v.documents).replaceAll("deal-files/vendors", "vendor-compliance/vendors"));
    }
    if (Object.keys(patch).length > 0) {
      await supabase.from("vendors").update(patch).eq("id", v.id);
      console.log(`Updated vendors table row for: ${v.name}`);
    }
  }

  // 4. Verify vendor-compliance contents
  const complianceFiles = await listAll("vendor-compliance", "");
  console.log(`\n=== VERIFICATION: Total files now in 'vendor-compliance' bucket: ${complianceFiles.length} ===`);
}

main().catch(console.error);
