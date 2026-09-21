import { jsPDF } from "jspdf";
import fs from "fs";
import path from "path";

const outDir = path.resolve(process.cwd(), "public/sample-docs");
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// 1. Builder's Risk Policy PDF
function createBuildersRiskPdf() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setFontSize(20);
  doc.text("US ASSURE INSURANCE SERVICES", 48, 50);
  doc.setFontSize(10);
  doc.text("BUILDER'S RISK DECLARATIONS & PREMIUM INVOICE", 48, 70);
  doc.setLineWidth(1);
  doc.line(48, 80, 560, 80);

  doc.setFontSize(12);
  doc.text("Policyholder: BuildOS Construction LLC", 48, 110);
  doc.text("Jobsite Address: 19230 116th Ave SE, Tampa, FL 33602", 48, 130);
  doc.text("Policy Term: 12 Months (New Construction)", 48, 150);
  doc.text("Coverage Limit: $500,000 Total Completed Value", 48, 170);

  doc.setFillColor(240, 243, 255);
  doc.roundedRect(48, 200, 512, 60, 6, 6, "F");
  doc.setFontSize(14);
  doc.setTextColor(40, 48, 110);
  doc.text("TOTAL BUILDER'S RISK PREMIUM: $1,850.00", 64, 236);

  doc.setTextColor(80, 80, 80);
  doc.setFontSize(10);
  doc.text("Status: Paid in Full · Policy # US-BR-2026-9921", 48, 290);
  doc.text("Coverage Type: Commercial & Residential Builders Risk", 48, 310);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Sample_Builders_Risk_Policy.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created:", filePath);
}

// 2. Utility Bill PDF
function createUtilityInvoicePdf() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setFontSize(20);
  doc.text("TAMPA ELECTRIC COMPANY (TECO)", 48, 50);
  doc.setFontSize(10);
  doc.text("MONTHLY ELECTRIC UTILITY INVOICE", 48, 70);
  doc.setLineWidth(1);
  doc.line(48, 80, 560, 80);

  doc.setFontSize(12);
  doc.text("Account Name: BuildOS Development LLC", 48, 110);
  doc.text("Service Address: 19230 116th Ave SE, Meter # 88291", 48, 130);
  doc.text("Billing Period: Aug 01, 2026 - Aug 31, 2026", 48, 150);

  doc.setFillColor(240, 243, 255);
  doc.roundedRect(48, 180, 512, 60, 6, 6, "F");
  doc.setFontSize(14);
  doc.setTextColor(40, 48, 110);
  doc.text("TOTAL MONTHLY AMOUNT DUE: $245.50", 64, 216);

  doc.setTextColor(80, 80, 80);
  doc.setFontSize(10);
  doc.text("Monthly Usage: 1,850 kWh", 48, 270);
  doc.text("Status: Current Monthly Billing", 48, 290);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Sample_Electric_Utility_Invoice.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created:", filePath);
}

// 3. Property Tax Bill PDF
function createPropertyTaxBillPdf() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setFontSize(20);
  doc.text("COUNTY TAX COLLECTOR", 48, 50);
  doc.setFontSize(10);
  doc.text("ANNUAL AD VALOREM PROPERTY TAX NOTICE", 48, 70);
  doc.setLineWidth(1);
  doc.line(48, 80, 560, 80);

  doc.setFontSize(12);
  doc.text("Owner: BuildOS Properties Inc", 48, 110);
  doc.text("Parcel ID: 19230-116-000", 48, 130);
  doc.text("Tax Year: 2026 Annual Assessment", 48, 150);

  doc.setFillColor(240, 243, 255);
  doc.roundedRect(48, 180, 512, 60, 6, 6, "F");
  doc.setFontSize(14);
  doc.setTextColor(40, 48, 110);
  doc.text("TOTAL ANNUAL PROPERTY TAX: $3,120.00", 64, 216);

  doc.setTextColor(80, 80, 80);
  doc.setFontSize(10);
  doc.text("Annual Millage Rate: 17.842", 48, 270);
  doc.text("Gross Annual Assessment: $3,120.00", 48, 290);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Sample_County_Property_Tax_Bill.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created:", filePath);
}

createBuildersRiskPdf();
createUtilityInvoicePdf();
createPropertyTaxBillPdf();
