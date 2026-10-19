import { jsPDF } from "jspdf";
import fs from "fs";
import path from "path";

const outDir = path.resolve(process.cwd(), "public/sample-docs/ronak");
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// 1. IRS Form W-9
function generateW9() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });

  // Top header
  doc.setFontSize(8);
  doc.setFont("helvetica", "bold");
  doc.text("Form W-9", 40, 45);
  doc.setFont("helvetica", "normal");
  doc.text("(Rev. March 2024)", 40, 56);
  doc.text("Department of the Treasury\nInternal Revenue Service", 40, 68);

  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("Request for Taxpayer Identification Number and Certification", 160, 55);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text("Go to www.irs.gov/FormW9 for instructions and the latest information.", 160, 72);

  doc.setLineWidth(1.5);
  doc.line(40, 90, 570, 90);

  // Line 1: Name
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("1 Name of entity/individual (as shown on your income tax return):", 40, 108);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Ronak", 40, 125);
  doc.setLineWidth(0.5);
  doc.line(40, 132, 570, 132);

  // Line 2: Business Name
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("2 Business name/disregarded entity name, if different from above:", 40, 148);
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("Ronak Plumbing & Piping", 40, 163);
  doc.line(40, 170, 570, 170);

  // Line 3: Federal Tax Classification
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("3 Check appropriate box for federal tax classification:", 40, 186);
  doc.setFont("helvetica", "normal");
  doc.text("[X] Individual/sole proprietor or single-member LLC     [ ] C Corporation     [ ] S Corporation     [ ] Partnership", 40, 204);
  doc.line(40, 214, 570, 214);

  // Line 5: Address
  doc.setFont("helvetica", "bold");
  doc.text("5 Address (number, street, and apt. or suite no.):", 40, 230);
  doc.setFont("helvetica", "normal");
  doc.text("100 Construction Way, Suite 200, Tampa, FL 33602", 40, 245);
  doc.line(40, 252, 570, 252);

  // Part I: Taxpayer Identification Number
  doc.setFillColor(240, 240, 240);
  doc.rect(40, 265, 530, 20, "F");
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Part I        Taxpayer Identification Number (TIN)", 45, 279);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text("Enter your TIN in the appropriate box. The TIN provided must match the name given on line 1.", 40, 302);
  doc.setFont("helvetica", "bold");
  doc.text("Employer Identification Number (EIN):  ** - ***9921", 40, 322);

  // Part II: Certification
  doc.setFillColor(240, 240, 240);
  doc.rect(40, 340, 530, 20, "F");
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Part II       Certification", 45, 354);

  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text("Under penalties of perjury, I certify that:", 40, 375);
  doc.text("1. The number shown on this form is my correct taxpayer identification number (or I am waiting for a number to be issued to me); and", 40, 390);
  doc.text("2. I am not subject to backup withholding because: (a) I am exempt from backup withholding, or (b) I have not been notified by the IRS that I am subject to backup withholding; and", 40, 405);
  doc.text("3. I am a U.S. citizen or other U.S. person; and", 40, 420);
  doc.text("4. The FATCA code(s) entered on this form (if any) indicating that I am exempt from FATCA reporting is correct.", 40, 435);

  // Signature box
  doc.setLineWidth(1);
  doc.line(40, 455, 570, 455);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Sign Here     Signature of U.S. person: /s/ Ronak (Digitally Verified)", 40, 478);
  doc.text("Date: 10/19/2026", 420, 478);
  doc.line(40, 490, 570, 490);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Ronak_W9_Signed.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created:", filePath);
}

// 2. ACORD 25 Certificate of Liability Insurance (COI)
function generateCOI() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });

  // Top header banner
  doc.setFillColor(28, 44, 76);
  doc.rect(40, 35, 532, 42, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("ACORD 25        CERTIFICATE OF LIABILITY INSURANCE", 55, 60);

  doc.setTextColor(30, 30, 30);
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.text("DATE (MM/DD/YYYY): 10/19/2026", 410, 92);

  // Producer and Insured box
  doc.setDrawColor(180, 180, 180);
  doc.rect(40, 100, 260, 95);
  doc.setFont("helvetica", "bold");
  doc.text("PRODUCER:", 45, 114);
  doc.setFont("helvetica", "normal");
  doc.text("Marsh & McLennan Agency LLC\n400 N Tampa St, Suite 2800\nTampa, FL 33602\nPhone: (813) 555-0199", 45, 128);

  doc.rect(310, 100, 262, 95);
  doc.setFont("helvetica", "bold");
  doc.text("INSURED:", 315, 114);
  doc.setFontSize(11);
  doc.text("Ronak", 315, 130);
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text("DBA: Ronak Plumbing & Piping\n100 Construction Way, Suite 200\nTampa, FL 33602\nEmail: ronakjain90048@gmail.com", 315, 145);

  // Insurers Affording Coverage
  doc.rect(40, 202, 532, 40);
  doc.setFont("helvetica", "bold");
  doc.text("INSURERS AFFORDING COVERAGE:", 45, 215);
  doc.setFont("helvetica", "normal");
  doc.text("INSURER A: Travelers Property Casualty Company of America  (NAIC # 25674)\nINSURER B: Hartford Fire Insurance Company", 45, 227);

  // Coverages Table
  doc.setFillColor(240, 245, 255);
  doc.rect(40, 250, 532, 22, "F");
  doc.setFont("helvetica", "bold");
  doc.text("TYPE OF INSURANCE", 45, 264);
  doc.text("POLICY NUMBER", 215, 264);
  doc.text("EFF DATE", 320, 264);
  doc.text("EXP DATE", 380, 264);
  doc.text("LIMITS", 450, 264);

  // General Liability row
  doc.rect(40, 272, 532, 110);
  doc.setFont("helvetica", "bold");
  doc.text("[X] COMMERCIAL GENERAL LIABILITY", 45, 290);
  doc.setFont("helvetica", "normal");
  doc.text("     [X] CLAIMS-MADE   [X] OCCUR\n     [X] Policy includes Contractual Liability", 45, 305);

  // Policy number and dates
  doc.setFont("helvetica", "bold");
  doc.text("GL-99281-2026-FL", 215, 295);
  doc.setFont("helvetica", "normal");
  doc.text("01/01/2026", 320, 295);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(180, 20, 20);
  doc.text("12/31/2027", 380, 295); // Clearly unexpired future date
  doc.setTextColor(30, 30, 30);

  // Limits column
  doc.setFontSize(8);
  doc.text("EACH OCCURRENCE:              $1,000,000", 435, 290);
  doc.text("DAMAGE TO RENTED PREMISES:     $300,000", 435, 304);
  doc.text("MED EXP (Any one person):       $10,000", 435, 318);
  doc.text("PERSONAL & ADV INJURY:        $1,000,000", 435, 332);
  doc.text("GENERAL AGGREGATE:            $2,000,000", 435, 346);
  doc.text("PRODUCTS - COMP/OP AGG:       $2,000,000", 435, 360);

  // Certificate Holder Box
  doc.rect(40, 395, 260, 80);
  doc.setFont("helvetica", "bold");
  doc.text("CERTIFICATE HOLDER:", 45, 410);
  doc.setFont("helvetica", "normal");
  doc.text("Apex Construction & Development\nBuildOS Network Partner\n100 Central Ave, Tampa, FL", 45, 425);

  // Cancellation and Signature Box
  doc.rect(310, 395, 262, 80);
  doc.setFont("helvetica", "bold");
  doc.text("AUTHORIZED REPRESENTATIVE:", 315, 410);
  doc.setFont("helvetica", "normal");
  doc.text("Should any of the above policies be cancelled before expiration, notice will be delivered per policy conditions.", 315, 423, { maxWidth: 250 });
  doc.setFont("helvetica", "bold");
  doc.text("/s/ Travelers Casualty Group LLC", 315, 465);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Ronak_COI_Insurance.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created:", filePath);
}

// 3. Trade / Contractor License
function generateLicense() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });

  // Border & Header
  doc.setLineWidth(3);
  doc.setDrawColor(28, 44, 76);
  doc.rect(30, 30, 552, 732);
  doc.setLineWidth(1);
  doc.rect(35, 35, 542, 722);

  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(28, 44, 76);
  doc.text("STATE OF FLORIDA", 306, 70, { align: "center" });
  doc.setFontSize(11);
  doc.text("DEPARTMENT OF BUSINESS AND PROFESSIONAL REGULATION", 306, 88, { align: "center" });
  doc.setFontSize(10);
  doc.text("CONSTRUCTION INDUSTRY LICENSING BOARD", 306, 104, { align: "center" });

  doc.setLineWidth(1.5);
  doc.line(60, 116, 552, 116);

  // Certificate Title
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(180, 20, 20);
  doc.text("CERTIFIED PLUMBING CONTRACTOR LICENSE", 306, 146, { align: "center" });

  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  doc.setFont("helvetica", "normal");
  doc.text("This official credential certifies that the licensee named below has met all state statutory qualifications\nand is hereby granted active authorization to practice as a Certified Contractor in the State of Florida.", 306, 170, { align: "center" });

  // License Credentials Box
  doc.setFillColor(245, 248, 255);
  doc.roundedRect(60, 205, 492, 220, 6, 6, "FD");

  doc.setFontSize(11);
  doc.setTextColor(28, 44, 76);
  doc.setFont("helvetica", "bold");
  doc.text("LICENSEE / CREDENTIAL HOLDER:", 80, 235);
  doc.setFontSize(16);
  doc.setTextColor(0, 0, 0);
  doc.text("Ronak", 80, 258);

  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(80, 80, 80);
  doc.text("DBA / BUSINESS NAME:", 80, 285);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(0, 0, 0);
  doc.text("Ronak Plumbing & Piping", 220, 285);

  doc.setFont("helvetica", "bold");
  doc.setTextColor(80, 80, 80);
  doc.text("STATE LICENSE NUMBER:", 80, 312);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(28, 44, 76);
  doc.text("CFC-1428901", 220, 312);

  doc.setFont("helvetica", "bold");
  doc.setTextColor(80, 80, 80);
  doc.text("LICENSE STATUS:", 80, 339);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(16, 120, 50);
  doc.text("ACTIVE / CURRENT (In Good Standing)", 220, 339);

  doc.setFont("helvetica", "bold");
  doc.setTextColor(80, 80, 80);
  doc.text("INITIAL ISSUE DATE:", 80, 366);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(0, 0, 0);
  doc.text("01/15/2024", 220, 366);

  doc.setFont("helvetica", "bold");
  doc.setTextColor(80, 80, 80);
  doc.text("EXPIRATION DATE:", 80, 393);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(180, 20, 20);
  doc.text("08/31/2028", 220, 393); // Clearly in the future

  // Scope of Work
  doc.setFontSize(9.5);
  doc.setTextColor(50, 50, 50);
  doc.setFont("helvetica", "bold");
  doc.text("SCOPE OF PRACTICE & STATUTORY AUTHORIZATION:", 60, 460);
  doc.setFont("helvetica", "normal");
  doc.text("Authorized under Florida Statutes Chapter 489 to execute all commercial, residential, and industrial plumbing, piping systems, water distribution, drain-waste-vent, gas piping, and backflow certification throughout all counties and jurisdictions.", 60, 478, { maxWidth: 492 });

  // Verification Seal & Signatures
  doc.setLineWidth(1);
  doc.line(60, 545, 552, 545);

  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("ISSUING AUTHORITY:", 80, 575);
  doc.setFont("helvetica", "normal");
  doc.text("Florida Department of Business and Professional Regulation\n2601 Blair Stone Road, Tallahassee, FL 32399", 80, 592);

  doc.setFont("helvetica", "bold");
  doc.text("STATE REGISTRAR:", 360, 575);
  doc.setFont("helvetica", "normal");
  doc.text("/s/ Melanie S. Griffin, Secretary\nState Licensing Board Registrar", 360, 592);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Ronak_Trade_License.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created:", filePath);
}

console.log("Generating sample documents tailored for Ronak...");
generateW9();
generateCOI();
generateLicense();
console.log("All sample documents generated successfully!");
