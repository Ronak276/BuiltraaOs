import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import fs from "fs";
import path from "path";

export function generateClientClosingStatement() {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
  });

  // Header Banner
  doc.setFillColor(30, 41, 59);
  doc.rect(0, 0, 612, 54, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text("CLOSING STATEMENT (BUYER) / ALTA SETTLEMENT", 40, 34);

  // Metadata Box
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");

  const metaY = 66;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, metaY, 532, 85, 4, 4, "FD");

  doc.setFont("helvetica", "bold");
  doc.text("Settlement Agent:", 50, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("Stewart Title Company", 150, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("Closing Date:", 350, metaY + 18);
  doc.setFont("helvetica", "normal");
  doc.text("07/26/2023", 440, metaY + 18);

  doc.setFont("helvetica", "bold");
  doc.text("File No. / Escrow:", 50, metaY + 34);
  doc.setFont("helvetica", "normal");
  doc.text("1885440 (Officer: Amy King)", 150, metaY + 34);

  doc.setFont("helvetica", "bold");
  doc.text("Disbursement Date:", 350, metaY + 34);
  doc.setFont("helvetica", "normal");
  doc.text("07/26/2023", 440, metaY + 34);

  doc.setFont("helvetica", "bold");
  doc.text("Buyer / Borrower:", 50, metaY + 50);
  doc.setFont("helvetica", "normal");
  doc.text("NW Green Homes LLC", 150, metaY + 50);

  doc.setFont("helvetica", "bold");
  doc.text("Lender:", 350, metaY + 50);
  doc.setFont("helvetica", "normal");
  doc.text("Spreo Capital Manager, LLC", 440, metaY + 50);

  doc.setFont("helvetica", "bold");
  doc.text("Property Address:", 50, metaY + 66);
  doc.setFont("helvetica", "normal");
  doc.text("1004 NE 71st St, Seattle, WA 98115", 150, metaY + 66);

  doc.setFont("helvetica", "bold");
  doc.text("Seller:", 350, metaY + 66);
  doc.setFont("helvetica", "normal");
  doc.text("James M. Reynolds, Trustee", 440, metaY + 66);

  // Line items matching the client screenshot exactly
  const tableData = [
    // Section 1: Financial Considerations
    [{ content: "1. FINANCIAL CONSIDERATIONS & SALES PRICE", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["101", "Sale Price of Property (1004 NE 71st St)", "$1,010,000.00", ""],
    ["102", "Buyer Credit Seller for Closing Costs", "$10,515.00", ""],
    ["103", "Buyer Deposit / Earnest Money to Escrow", "", "($33,935.34)"],
    ["104", "Buyer 1031 Exchange Relinquished Funds", "", "($109,370.11)"],
    ["105", "Loan Amount (Spreo Capital Manager, LLC)", "", "($1,500,000.00)"],

    // Section 2: Prorations & Taxes
    [{ content: "2. PRORATIONS / COUNTY TAX ADJUSTMENTS", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["201", "County Taxes 7/1/2023 to 7/26/2023", "$596.78", ""],

    // Section 3: Loan Charges
    [{ content: "3. LOAN CHARGES TO SPREO CAPITAL MANAGER, LLC", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["301", "Our origination charge", "$24,000.00", ""],
    ["302", "Appraisal Fee to Kidder Mathews (POC $2,550.00)", "$2,550.00", ""],
    ["303", "Loan Documents/Due Diligence to Spreo Capital Manager, LLC", "$2,500.00", ""],
    ["304", "Prepaid Interest 7/26/2023 to 7/31/2023 @ $179.53/day", "$1,077.18", ""],

    // Section 4: Loan Escrow Holdbacks & Reserves
    [{ content: "4. LENDER HOLDBACKS & ESCROW RESERVES (EXCLUDED DIRECT EXPENSE)", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["401", "Debt Service Reserve Holdback (Lender Escrow)", "$98,000.00", ""],
    ["402", "Construction Reserve Holdback (Disbursed per Draw Schedule)", "$892,000.00", ""],

    // Section 5: Title & Endorsement Charges
    [{ content: "5. TITLE & ESCROW CLOSING CHARGES (STEWART TITLE)", colSpan: 4, styles: { fontStyle: "bold", fillColor: [241, 245, 249] } }],
    ["501", "Title - Lender's Title Insurance", "$1,348.00", ""],
    ["502", "Title - ALTA 32.2 Construction Loan Endorsements", "$250.00", ""],
    ["503", "Title - Settlement & Escrow Closing Service Fee", "$1,850.00", ""],
    ["504", "Government Recording Fee - Deed & Mortgage", "$407.00", ""],
  ];

  autoTable(doc, {
    startY: 165,
    head: [["Line #", "Description & Allocation Line Item", "Debit (USD)", "Credit (USD)"]],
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
      1: { cellWidth: 312 },
      2: { cellWidth: 90, halign: "right", fontStyle: "bold" },
      3: { cellWidth: 90, halign: "right", fontStyle: "bold" },
    },
  });

  const finalY = doc.lastAutoTable.finalY + 12;
  doc.setDrawColor(30, 41, 59);
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(40, finalY, 532, 45, 4, 4, "FD");

  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("TOTAL BUYER DEBITS:", 55, finalY + 18);
  doc.text("$2,045,043.96", 200, finalY + 18);

  doc.text("TOTAL CREDITS & LOAN PROCEEDS:", 55, finalY + 34);
  doc.text("($1,643,305.45)", 200, finalY + 34);

  doc.setFontSize(10);
  doc.setTextColor(16, 185, 129);
  doc.text("FINAL CASH FROM BUYER TO CLOSE:", 320, finalY + 26);
  doc.text("$401,738.51", 525, finalY + 26, { align: "right" });

  const rootPath = path.resolve(process.cwd(), "ClosingStatementBuyer_7-26-2023.pdf");
  const publicPath = path.resolve(process.cwd(), "public", "ClosingStatementBuyer_7-26-2023.pdf");

  const buffer = Buffer.from(doc.output("arraybuffer"));
  fs.writeFileSync(rootPath, buffer);
  fs.writeFileSync(publicPath, buffer);

  console.log("Successfully generated test ALTA statement at:");
  console.log("1. Root: " + rootPath);
  console.log("2. Public: " + publicPath);
}

generateClientClosingStatement();
