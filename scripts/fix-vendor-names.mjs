// Fix vendor names in vendors table from compliance records
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

const envFile = readFileSync('.env', 'utf-8');
for (const line of envFile.split('\n')) {
  const [k, ...rest] = line.split('=');
  if (k && rest.length) process.env[k.trim()] = rest.join('=').replace(/^"|"$/g, '').trim();
}

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { realtime: { transport: (await import('ws')).default } }
);

// 1. Get all compliance records
const { data: sdata } = await supabase.from('app_settings').select('key,value').like('key', 'vendor_compliance:%');

// 2. Build map: vendor_id → correct name, category, email, phone etc.
const fixes = [];
for (const row of (sdata || [])) {
  try {
    const parsed = JSON.parse(row.value);
    const vendorId = row.key.replace('vendor_compliance:', '');
    const correctName = parsed.vendor_name || parsed.name;
    const correctCategory = parsed.trade_category || parsed.category || 'general';
    if (correctName && vendorId && !vendorId.includes('test') && vendorId.length > 10) {
      fixes.push({ id: vendorId, name: correctName, category: correctCategory });
    }
  } catch {}
}

console.log('Fixes to apply:', fixes);

// 3. Update vendors table
for (const fix of fixes) {
  const { error } = await supabase
    .from('vendors')
    .update({ name: fix.name, updated_at: new Date().toISOString() })
    .eq('id', fix.id);
  
  if (error) {
    console.log(`❌ Failed to update ${fix.id} (${fix.name}):`, error.message);
  } else {
    console.log(`✅ Updated vendor ${fix.id} → name: "${fix.name}"`);
  }
}

// 4. Verify
const { data: result } = await supabase.from('vendors').select('id,name,category').order('created_at', { ascending: false });
console.log('\nFinal vendors table:');
console.log(result?.map(v => ({ id: v.id, name: v.name })));

process.exit(0);
