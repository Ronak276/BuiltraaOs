import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import ws from 'ws';

const envFile = readFileSync('.env', 'utf-8');
for (const line of envFile.split('\n')) {
  const [k, ...rest] = line.split('=');
  if (k && rest.length) process.env[k.trim()] = rest.join('=').replace(/^"|"$/g, '').trim();
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  realtime: { transport: ws },
  auth: { persistSession: false }
});

async function main() {
  const { data } = await supabase.from('app_settings').select('*').in('key', [
    'vendor_compliance:b3d776b5-98a1-455a-b7c6-22aa3de10057',
    'vendor_invite:vond_1792389756586_8ioxxbt'
  ]);
  for (const row of data || []) {
    console.log('KEY:', row.key);
    console.log(JSON.stringify(JSON.parse(row.value), null, 2));
  }
}

main().catch(console.error);
