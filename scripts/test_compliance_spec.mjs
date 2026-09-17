async function printComplianceSpec() {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/`, {
    headers: {
      "apikey": process.env.SUPABASE_SERVICE_ROLE_KEY,
      "Authorization": `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
    }
  });
  const spec = await res.json();
  console.log("company_compliance_items properties:", JSON.stringify(spec.definitions.company_compliance_items?.properties, null, 2));
}

printComplianceSpec();
