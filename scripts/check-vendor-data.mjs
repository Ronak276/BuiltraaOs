// Check what's actually in Supabase for vendors
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

// Load .env manually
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

async function checkVendors() {
  console.log('\n=== 1. vendors table ===');
  const { data: vendors, error: ve } = await supabase.from('vendors').select('*').order('created_at', { ascending: false });
  if (ve) console.error('vendors error:', ve);
  else console.log(`Found ${vendors?.length} vendors:`, vendors?.map(v => ({ id: v.id, name: v.name, category: v.category, is_active: v.is_active })));

  console.log('\n=== 2. company_vendors table ===');
  const { data: cv, error: cve } = await supabase.from('company_vendors').select('*').order('created_at', { ascending: false });
  if (cve) console.error('company_vendors error:', cve);
  else console.log(`Found ${cv?.length} company_vendors:`, cv?.map(v => ({ id: v.id, name: v.name, company_id: v.company_id })));

  console.log('\n=== 3. app_settings (vendor_compliance) ===');
  const { data: settings, error: se } = await supabase.from('app_settings').select('key, value').like('key', 'vendor_compliance:%');
  if (se) console.error('app_settings error:', se);
  else {
    console.log(`Found ${settings?.length} compliance records:`);
    for (const s of (settings || [])) {
      try {
        const parsed = JSON.parse(s.value);
        console.log(`  ${s.key}:`, {
          vendor_name: parsed.vendor_name,
          email: parsed.email,
          onboarding_status: parsed.onboarding_status,
          compliance_status: parsed.compliance_status,
          company_id: parsed.company_id,
        });
      } catch { console.log(`  ${s.key}: [parse error]`); }
    }
  }

  console.log('\n=== 4. vendor_invite records (app_settings) ===');
  const { data: invites, error: ie } = await supabase.from('app_settings').select('key, value').like('key', 'vendor_invite:%');
  if (ie) console.error('vendor_invite error:', ie);
  else {
    console.log(`Found ${invites?.length} invite records:`);
    for (const s of (invites || [])) {
      try {
        const parsed = JSON.parse(s.value);
        console.log(`  ${s.key}:`, {
          vendor_name: parsed.vendor_name,
          email: parsed.email,
          onboarding_status: parsed.onboarding_status,
          compliance_status: parsed.compliance_status,
          company_id: parsed.company_id,
          vendor_id: parsed.vendor_id,
        });
      } catch { console.log(`  ${s.key}: [parse error]`); }
    }
  }
}

checkVendors().then(() => process.exit(0));
