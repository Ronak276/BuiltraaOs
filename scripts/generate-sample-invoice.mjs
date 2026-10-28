import { jsPDF } from "jspdf";
import fs from "fs";
import path from "path";

const doc = new jsPDF({
  orientation: "portrait",
  unit: "pt",
  format: "letter",
});

const pageWidth = doc.internal.pageSize.getWidth();
const margin = 40;

// Header
doc.setFillColor(15, 23, 42); // #0f172a
doc.rect(0, 0, pageWidth, 90, "F");

doc.setFont("helvetica", "bold");
doc.setFontSize(22);
doc.setTextColor(255, 255, 255);
doc.text("APEX LUMBER & BUILDING SUPPLIES", margin, 42);

doc.setFont("helvetica", "normal");
doc.setFontSize(10);
doc.setTextColor(148, 163, 184);
doc.text("Commercial Framing, Sheathing, Fasteners & Engineered Timber", margin, 62);
doc.text("1402 Industrial Way, Building 4B · Seattle, WA 98134 · (206) 555-0192", margin, 76);

// Invoice Meta
doc.setFont("helvetica", "bold");
doc.setFontSize(18);
doc.setTextColor(15, 23, 42);
doc.text("INVOICE", pageWidth - margin - 100, 130);

doc.setFont("helvetica", "normal");
doc.setFontSize(10);
doc.setTextColor(71, 85, 105);
doc.text(`Invoice Number:`, pageWidth - margin - 140, 150);
doc.text(`Invoice Date:`, pageWidth - margin - 140, 166);
doc.text(`Payment Terms:`, pageWidth - margin - 140, 182);
doc.text(`Due Date:`, pageWidth - margin - 140, 198);

doc.setFont("helvetica", "bold");
doc.setTextColor(15, 23, 42);
doc.text("INV-2026-8842", pageWidth - margin - 50, 150);
doc.text("Oct 28, 2026", pageWidth - margin - 50, 166);
doc.text("Net 30", pageWidth - margin - 50, 182);
doc.text("Nov 27, 2026", pageWidth - margin - 50, 198);

// Bill To
doc.setFont("helvetica", "bold");
doc.setFontSize(11);
doc.setTextColor(71, 85, 105);
doc.text("BILL TO / JOB SITE:", margin, 130);

doc.setFont("helvetica", "bold");
doc.setFontSize(12);
doc.setTextColor(15, 23, 42);
doc.text("BuildOS Construction & Development", margin, 148);
doc.setFont("helvetica", "normal");
doc.setFontSize(10);
doc.setTextColor(71, 85, 105);
doc.text("Project: 123 Main St — Luxury Custom Build", margin, 164);
doc.text("Attn: Site Superintendent & Project Accounting", margin, 180);
doc.text("Accounts Payable: billing@buildos.internal", margin, 196);

// Table Header
let y = 230;
doc.setFillColor(241, 245, 249);
doc.rect(margin, y, pageWidth - (margin * 2), 24, "F");

doc.setFont("helvetica", "bold");
doc.setFontSize(9.5);
doc.setTextColor(71, 85, 105);
doc.text("ITEM / DESCRIPTION", margin + 10, y + 16);
doc.text("QTY", 370, y + 16);
doc.text("UNIT", 415, y + 16);
doc.text("RATE", 465, y + 16);
doc.text("TOTAL", pageWidth - margin - 50, y + 16);

// Items
const items = [
  {
    desc: "2x6x16 Premium Douglas Fir Framing Studs (Package of 240)",
    qty: "8",
    unit: "pk",
    rate: "$485.00",
    total: "$3,880.00",
  },
  {
    desc: "3/4 in. T&G Plywood Subfloor Sheathing (4x8 ft CDX Grade)",
    qty: "95",
    unit: "sht",
    rate: "$46.50",
    total: "$4,417.50",
  },
  {
    desc: "Engineered LVL Header Beams 1-3/4 in. x 11-7/8 in. x 24 ft",
    qty: "6",
    unit: "ea",
    rate: "$320.00",
    total: "$1,920.00",
  },
  {
    desc: "Simpson Strong-Tie Heavy Duty Structural Joist Hangers & Framing Nails",
    qty: "1",
    unit: "lot",
    rate: "$650.00",
    total: "$650.00",
  },
];

y += 24;
doc.setFont("helvetica", "normal");
doc.setFontSize(9.5);
doc.setTextColor(15, 23, 42);

for (const it of items) {
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y + 26, pageWidth - margin, y + 26);

  doc.text(it.desc, margin + 10, y + 17);
  doc.text(it.qty, 370, y + 17);
  doc.text(it.unit, 415, y + 17);
  doc.text(it.rate, 465, y + 17);
  doc.text(it.total, pageWidth - margin - 50, y + 17);
  y += 26;
}

// Summary Box
y += 15;
const rightBoxX = 350;
doc.setFont("helvetica", "normal");
doc.setFontSize(10);
doc.setTextColor(71, 85, 105);

doc.text("Subtotal:", rightBoxX, y);
doc.text("$10,867.50", pageWidth - margin - 50, y);
y += 18;

doc.text("Sales Tax (9.5% WA):", rightBoxX, y);
doc.text("$1,032.41", pageWidth - margin - 50, y);
y += 18;

doc.text("Delivery & Drop Charge:", rightBoxX, y);
doc.text("$150.00", pageWidth - margin - 50, y);
y += 22;

doc.setFillColor(248, 250, 252);
doc.roundedRect(rightBoxX - 10, y - 14, (pageWidth - margin) - rightBoxX + 10, 32, 4, 4, "FD");

doc.setFont("helvetica", "bold");
doc.setFontSize(12);
doc.setTextColor(15, 23, 42);
doc.text("TOTAL DUE:", rightBoxX, y + 6);
doc.setTextColor(16, 185, 129); // green
doc.text("$12,049.91", pageWidth - margin - 60, y + 6);

// Remittance note
y += 60;
doc.setFont("helvetica", "bold");
doc.setFontSize(9.5);
doc.setTextColor(71, 85, 105);
doc.text("REMITTANCE & PAYMENT INSTRUCTIONS:", margin, y);

doc.setFont("helvetica", "normal");
doc.setFontSize(8.5);
doc.setTextColor(100, 116, 139);
y += 14;
doc.text("ACH Routing #: 125000024  |  Account #: 9928174620  |  Bank of America Business Checking", margin, y);
y += 12;
doc.text("Please reference invoice number INV-2026-8842 with your wire or ACH remittance.", margin, y);

// Output
const pdfBuffer = Buffer.from(doc.output("arraybuffer"));

const targetDir1 = path.resolve("public");
const targetDir2 = path.resolve("sample-documents");

if (!fs.existsSync(targetDir1)) fs.mkdirSync(targetDir1, { recursive: true });
if (!fs.existsSync(targetDir2)) fs.mkdirSync(targetDir2, { recursive: true });

fs.writeFileSync(path.join(targetDir1, "Apex_Lumber_Invoice_Sample.pdf"), pdfBuffer);
fs.writeFileSync(path.join(targetDir2, "Apex_Lumber_Invoice_Sample.pdf"), pdfBuffer);

console.log("Successfully generated Apex_Lumber_Invoice_Sample.pdf in public/ and sample-documents/");

