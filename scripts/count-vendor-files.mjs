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
  const vendorFiles = await listAll("deal-files", "vendors");
  console.log(`TOTAL FILES IN deal-files/vendors: ${vendorFiles.length}`);
  vendorFiles.forEach((f, i) => {
    console.log(`${i + 1}. ${f.fullPath} (${f.metadata?.size || 'unknown'} bytes)`);
  });

  const allDealFiles = await listAll("deal-files", "");
  console.log(`\nTOTAL FILES IN ENTIRE deal-files BUCKET: ${allDealFiles.length}`);
}

main().catch(console.error);
