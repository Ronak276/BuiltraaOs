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

async function inspect() {
  const { data: authUsers } = await supabase.auth.admin.listUsers();
  console.log("Auth Users:", authUsers?.users?.map(u => ({ id: u.id, email: u.email })));

  const { data: profiles } = await supabase.from("profiles").select("id, full_name, display_name");
  console.log("Profiles:", profiles);

  const { data: projects } = await supabase.from("projects").select("id, name, owner_id");
  console.log("Projects:", projects);
}

inspect().catch(console.error);
