import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import fs from "fs";
import path from "path";

// 1. Generate ALTA Settlement Statement PDF
function generateAltaStatement() {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
  });

  // Header
  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, 612, 54, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text("ALTA SETTLEMENT STATEMENT (COMBINED / BUYER)", 40, 34);

  // Metadata Box
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");

  const metaY = 70;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, metaY, 532, 70, 4, 4, "FD");

  doc.setFont("helvetica", "bold");
  doc.text("File No / Escrow #:", 50, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("FAT-2026-994182-WA", 150, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("Settlement Date:", 340, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("September 25, 2026", 440, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("Property Address:", 50, metaY + 36);
  doc.setFont("helvetica", "normal");
  doc.text("3312 Lake Washington Blvd N, Renton, WA 98056", 150, metaY + 36);

  doc.setFont("helvetica", "bold");
  doc.text("Disbursement Date:", 340, metaY + 36);
  doc.setFont("helvetica", "normal");
  doc.text("September 26, 2026", 440, metaY + 36);

  doc.setFont("helvetica", "bold");
  doc.text("Buyer / Borrower:", 50, metaY + 54);
  doc.setFont("helvetica", "normal");
  doc.text("Voyager Development Group LLC", 150, metaY + 54);

  doc.setFont("helvetica", "bold");
  doc.text("Settlement Agent:", 340, metaY + 54);
  doc.setFont("helvetica", "normal");
  doc.text("First American Title & Escrow", 440, metaY + 54);

  // Table Lines
  const tableData = [
    // Financial Considerations
    [{ content: "1. FINANCIAL CONSIDERATIONS & PURCHASE CONTRACT", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["101", "Contract Purchase Sales Price (3312 Lake Washington)", "Debit", "$1,450,000.00"],
    ["102", "Earnest Money Deposit with Escrow", "Credit", "($50,000.00)"],
    ["103", "Seller Credit for Closing Costs & Repairs", "Credit", "($15,000.00)"],
    ["104", "New First Mortgage Construction Loan Amount (First Sound Bank)", "Credit", "($1,160,000.00)"],

    // Prorations / Adjustments
    [{ content: "2. PRORATIONS / COUNTY TAX & MUNICIPAL ADJUSTMENTS", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["201", "County Real Property Tax Prorations (08/01/26 to 12/31/26)", "Debit", "$3,842.50"],
    ["202", "Municipal Stormwater & Sewer Utility Assessment Proration", "Debit", "$425.00"],
    ["203", "Commercial HOA / Maintenance Assessment Dues", "Debit", "$650.00"],

    // Loan Charges
    [{ content: "3. LOAN & UNDERWRITING CHARGES (FIRST SOUND BANK)", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["301", "Loan Origination Points (1.25% of note amount)", "Debit", "$14,500.00"],
    ["302", "Lender Feasibility & Commercial Appraisal Fee", "Debit", "$1,250.00"],
    ["303", "Construction Draw Management & Admin Fee (12 inspections)", "Debit", "$2,500.00"],
    ["304", "Environmental Phase I ESA Review & Compliance Fee", "Debit", "$1,800.00"],

    // Title & Escrow
    [{ content: "4. TITLE CHARGES & ESCROW SETTLEMENT FEES", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["401", "Settlement & Escrow Closing Fee (First American Title)", "Debit", "$1,950.00"],
    ["402", "Owner's Title Insurance Policy ($1,450,000 Coverage)", "Debit", "$2,850.00"],
    ["403", "Lender's Extended Title Insurance Policy & ALTA Endorsements", "Debit", "$1,450.00"],

    // Government & Recording
    [{ content: "5. GOVERNMENT RECORDING & TRANSFER TAXES", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["501", "State / County Real Estate Excise Tax (REET)", "Debit", "$18,560.00"],
    ["502", "Statutory Warranty Deed Recording Fee", "Debit", "$203.50"],
    ["503", "Lender Deed of Trust & Assignment Recording Fee", "Debit", "$203.50"],

    // Reserves
    [{ content: "6. INITIAL ESCROW & PREPAID RESERVES", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["601", "County Property Tax Escrow Reserve (4 months initial impound)", "Debit", "$3,600.00"],
    ["602", "Builder's Risk Insurance Premium Reserve (12 months prepaid)", "Debit", "$4,200.00"],
  ];

  autoTable(doc, {
    startY: 150,
    head: [["Line #", "Description & Allocation Line Item", "Type", "Amount (USD)"]],
    body: tableData,
    theme: "grid",
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: "bold",
    },
    styles: {
      fontSize: 8,
      cellPadding: 3.5,
      textColor: [51, 65, 85],
    },
    columnStyles: {
      0: { cellWidth: 40, halign: "center", fontStyle: "bold" },
      1: { cellWidth: 320 },
      2: { cellWidth: 60, halign: "center" },
      3: { cellWidth: 112, halign: "right", fontStyle: "bold" },
    },
  });

  // Summary Box at bottom
  const finalY = doc.lastAutoTable.finalY + 15;
  doc.setDrawColor(30, 41, 59);
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(40, finalY, 532, 45, 4, 4, "FD");

  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("TOTAL SETTLEMENT CHARGES (DEBITS):", 55, finalY + 18);
  doc.text("$1,507,484.50", 280, finalY + 18);

  doc.text("TOTAL CREDITS & LOAN PROCEEDS:", 55, finalY + 34);
  doc.text("($1,225,000.00)", 280, finalY + 34);

  doc.setFontSize(11);
  doc.setTextColor(16, 185, 129);
  doc.text("FINAL CASH DUE FROM BORROWER:", 360, finalY + 26);
  doc.text("$282,484.50", 475, finalY + 26);

  const outPath = path.resolve(process.cwd(), "public", "ALTA_Settlement_Statement_Closing_Disclosure_3312_Lake_Washington.pdf");
  const buffer = Buffer.from(doc.output("arraybuffer"));
  fs.writeFileSync(outPath, buffer);

  // Also copy to root for easy file selection
  const rootPath = path.resolve(process.cwd(), "ALTA_Settlement_Statement_Closing_Disclosure_3312_Lake_Washington.pdf");
  fs.writeFileSync(rootPath, buffer);

  console.log("Generated ALTA Statement at:", outPath, rootPath);
}

// 2. Generate Complex Subcontractor / Contractor Draw Invoice PDF
function generateContractorInvoice() {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
  });

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 612, 60, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text("APEX COMMERCIAL BUILDERS & GENERAL CONTRACTORS", 40, 28);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(148, 163, 184);
  doc.text("14022 NE 8th St, Suite 400, Bellevue, WA 98007 | (425) 555-0199 | accounting@apexbuilders.com", 40, 46);

  // Invoice Details Box
  const metaY = 75;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, metaY, 532, 65, 4, 4, "FD");

  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("INVOICE / DRAW APPLICATION:", 50, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("INV-APEX-2026-DRAW-04", 210, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("INVOICE DATE:", 360, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("September 25, 2026", 450, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("PROJECT / JOB SITE:", 50, metaY + 36);
  doc.setFont("helvetica", "normal");
  doc.text("Voyager 3312 Lake Washington Blvd N", 210, metaY + 36);

  doc.setFont("helvetica", "bold");
  doc.text("PAYMENT TERMS:", 360, metaY + 36);
  doc.setFont("helvetica", "normal");
  doc.text("Net 30 Days", 450, metaY + 36);

  doc.setFont("helvetica", "bold");
  doc.text("BILL TO CLIENT:", 50, metaY + 54);
  doc.setFont("helvetica", "normal");
  doc.text("Voyager Development Group LLC", 210, metaY + 54);

  doc.setFont("helvetica", "bold");
  doc.text("CSI DIVISIONS:", 360, metaY + 54);
  doc.setFont("helvetica", "normal");
  doc.text("Divisions 02, 03, 06, 07, 08, 09, 22, 26", 450, metaY + 54);

  // Line items
  const lines = [
    ["[02-4100]", "Site Demolition, Concrete Sawcutting & Structural Removal", "1", "ls", "$14,250.00", "$14,250.00"],
    ["[03-3000]", "Ready-Mix 4000 PSI Foundation Concrete Pour (32 CY @ $195.00)", "32", "CY", "$195.00", "$6,240.00"],
    ["[06-1000]", "Structural Wood Framing, Header Lumber & 2x6 Exterior Wall Assembly", "1", "ls", "$38,500.00", "$38,500.00"],
    ["[07-2100]", "R-21 Closed-Cell Spray Foam Thermal Insulation & Vapor Barrier", "4,200", "SF", "$2.12", "$8,900.00"],
    ["[08-5000]", "Milgard High-Efficiency Dual-Pane Low-E Window Package (28 units)", "28", "ea", "$587.50", "$16,450.00"],
    ["[09-2200]", "5/8\" Firecode Drywall Hanging, Level 4 Mud & Tape Finish", "18,400", "SF", "$1.24", "$22,800.00"],
    ["[09-9000]", "Interior Low-VOC Satin Paint & Casing Trim Enamel Finish", "1", "ls", "$11,500.00", "$11,500.00"],
    ["[22-1000]", "Rough-In Sanitary Waste Lines, PEX Water Supply & Vent Stacks", "1", "ls", "$19,200.00", "$19,200.00"],
    ["[26-0500]", "200A Main Service Distribution Panel, Conduit & Branch Romex", "1", "ls", "$18,750.00", "$18,750.00"],
  ];

  autoTable(doc, {
    startY: 155,
    head: [["CSI Code", "Description of Construction Work / Materials", "Qty", "Unit", "Unit Price", "Total (USD)"]],
    body: lines,
    theme: "striped",
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: "bold",
    },
    styles: {
      fontSize: 8,
      cellPadding: 4,
      textColor: [30, 41, 59],
    },
    columnStyles: {
      0: { cellWidth: 55, fontStyle: "bold", halign: "center" },
      1: { cellWidth: 260 },
      2: { cellWidth: 35, halign: "center" },
      3: { cellWidth: 32, halign: "center" },
      4: { cellWidth: 65, halign: "right" },
      5: { cellWidth: 85, halign: "right", fontStyle: "bold" },
    },
  });

  // Summary Calculation
  const subtotal = 156590.00;
  const retainage = 15659.00; // 10%
  const tax = 0; // Tax exempt commercial construction
  const netDue = subtotal - retainage;

  const tableFinalY = doc.lastAutoTable.finalY + 12;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(300, tableFinalY, 272, 70, 4, 4, "FD");

  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(71, 85, 105);

  doc.text("GROSS COMPLETED WORK SUBTOTAL:", 310, tableFinalY + 18);
  doc.setFont("helvetica", "bold");
  doc.text(`$${subtotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}`, 560, tableFinalY + 18, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.text("LESS CONTRACTOR RETAINAGE (10%):", 310, tableFinalY + 34);
  doc.setTextColor(220, 38, 38);
  doc.text(`-$${retainage.toLocaleString("en-US", { minimumFractionDigits: 2 })}`, 560, tableFinalY + 34, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(16, 185, 129);
  doc.text("CURRENT NET AMOUNT DUE:", 310, tableFinalY + 56);
  doc.text(`$${netDue.toLocaleString("en-US", { minimumFractionDigits: 2 })}`, 560, tableFinalY + 56, { align: "right" });

  // Payment instructions
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(148, 163, 184);
  doc.text("Wire Transfer Instructions: First Sound Bank | Routing: 125000024 | Account: 884102941 (Apex Builders LLC)", 40, tableFinalY + 95);

  const outPath = path.resolve(process.cwd(), "public", "INVOICE_APEX_BUILDERS_CONTRACTOR_DRAW_AIA_G702.pdf");
  const buffer = Buffer.from(doc.output("arraybuffer"));
  fs.writeFileSync(outPath, buffer);

  const rootPath = path.resolve(process.cwd(), "INVOICE_APEX_BUILDERS_CONTRACTOR_DRAW_AIA_G702.pdf");
  fs.writeFileSync(rootPath, buffer);

  console.log("Generated Contractor Invoice at:", outPath, rootPath);
}

// 3. Generate Signature OCI Interior Painting Invoice PDF
function generatePainterInvoice() {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
  });

  // Header Banner
  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, 612, 60, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text("SIGNATURE OCI PAINTING & FINISHES", 40, 28);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(148, 163, 184);
  doc.text("Commercial & Residential Interior Finish Specialists | (206) 555-0182 | info@signatureoci.com", 40, 46);

  // Invoice Details Box
  const metaY = 75;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, metaY, 532, 65, 4, 4, "FD");

  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("INVOICE #:", 50, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("INV-SIG-3312", 150, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("INVOICE DATE:", 360, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("September 24, 2026", 450, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("JOB LOCATION:", 50, metaY + 36);
  doc.setFont("helvetica", "normal");
  doc.text("3312 Lake Washington Blvd N, Renton, WA", 150, metaY + 36);

  doc.setFont("helvetica", "bold");
  doc.text("TERMS:", 360, metaY + 36);
  doc.setFont("helvetica", "normal");
  doc.text("Due Upon Receipt", 450, metaY + 36);

  doc.setFont("helvetica", "bold");
  doc.text("BILLED TO:", 50, metaY + 54);
  doc.setFont("helvetica", "normal");
  doc.text("Voyager Development Group", 150, metaY + 54);

  // Line items
  const lines = [
    ["[09-2000]", "Interior Low-VOC Satin Paint - Touchup & Trim Casing Application", "1", "ea", "$500.00", "$500.00"],
  ];

  autoTable(doc, {
    startY: 155,
    head: [["Cost Code", "Description of Painting Work / Materials", "Qty", "Unit", "Unit Price", "Total (USD)"]],
    body: lines,
    theme: "striped",
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: "bold",
    },
    styles: {
      fontSize: 8.5,
      cellPadding: 5,
      textColor: [30, 41, 59],
    },
    columnStyles: {
      0: { cellWidth: 70, fontStyle: "bold", halign: "center" },
      1: { cellWidth: 260 },
      2: { cellWidth: 35, halign: "center" },
      3: { cellWidth: 35, halign: "center" },
      4: { cellWidth: 65, halign: "right" },
      5: { cellWidth: 67, halign: "right", fontStyle: "bold" },
    },
  });

  const tableFinalY = doc.lastAutoTable.finalY + 15;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(320, tableFinalY, 252, 45, 4, 4, "FD");

  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(16, 185, 129);
  doc.text("TOTAL AMOUNT DUE:", 335, tableFinalY + 26);
  doc.text("$500.00", 555, tableFinalY + 26, { align: "right" });

  const outPath = path.resolve(process.cwd(), "public", "INVOICE_SIGNATUREOCI_VOYAGER3312_INTERIORPAINT.pdf");
  const buffer = Buffer.from(doc.output("arraybuffer"));
  fs.writeFileSync(outPath, buffer);

  const rootPath = path.resolve(process.cwd(), "INVOICE_SIGNATUREOCI_VOYAGER3312_INTERIORPAINT.pdf");
  fs.writeFileSync(rootPath, buffer);

  console.log("Generated Painter Invoice at:", outPath, rootPath);
}

generateAltaStatement();
generateContractorInvoice();
generatePainterInvoice();
