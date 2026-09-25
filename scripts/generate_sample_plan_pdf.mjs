import { jsPDF } from "jspdf";
import fs from "fs";
import path from "path";

const outDir = path.resolve(process.cwd(), "public/sample-docs");
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

function createArchitecturalPlanSet() {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" }); // 792 x 612

  // ===== PAGE 1: ARCHITECTURAL FLOOR PLAN & COVER =====
  // Border & Title Block
  doc.setDrawColor(30, 58, 138); // Navy Blueprint color
  doc.setLineWidth(2);
  doc.rect(20, 20, 752, 572);
  doc.setLineWidth(1);
  doc.rect(24, 24, 744, 564);

  // Title Block (Bottom Right)
  doc.setFillColor(240, 245, 255);
  doc.rect(530, 480, 238, 108, "F");
  doc.rect(530, 480, 238, 108);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(30, 58, 138);
  doc.text("HIGHLAND ARCHITECTURAL GROUP", 540, 500);
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text("PROJECT: The Coronado Modern Ranch", 540, 516);
  doc.text("ADDRESS: 1420 W Palm Ave, Tampa, FL 33606", 540, 530);
  doc.text("SHEET: A-101 (MAIN LEVEL FLOOR PLAN)", 540, 544);
  doc.text("SCALE: 1/4\" = 1'-0\"   |   REV DATE: 2026-08-15", 540, 558);
  doc.text("ARCHITECT: Marcus Vance, AIA #84291", 540, 572);

  // Header Title
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("SHEET A-101: ARCHITECTURAL FLOOR PLAN & SUMMARY", 40, 55);

  // Area Schedule Box (Top Right)
  doc.setFillColor(248, 250, 252);
  doc.rect(530, 50, 238, 150, "F");
  doc.rect(530, 50, 238, 150);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("SQUARE FOOTAGE SUMMARY", 540, 68);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(40, 40, 40);
  doc.text("• Main Living (Heated/Cooled):   2,450 SF", 540, 86);
  doc.text("• 2-Car Attached Garage:              480 SF", 540, 102);
  doc.text("• Covered Rear Lanai:                  220 SF", 540, 118);
  doc.text("• Covered Entry Porch:                  80 SF", 540, 134);
  doc.setFont("helvetica", "bold");
  doc.text("TOTAL UNDER ROOF:                 3,230 SF", 540, 154);
  doc.text("LOT SIZE (Per Survey):              9,500 SF", 540, 170);
  doc.text("EXTERIOR PERIMETER:                 218 LF", 540, 186);

  // Room Inventory Box (Middle Right)
  doc.setFillColor(248, 250, 252);
  doc.rect(530, 210, 238, 120, "F");
  doc.rect(530, 210, 238, 120);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("PROGRAM / ROOM INVENTORY", 540, 228);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(40, 40, 40);
  doc.text("• 4 Bedrooms (Primary Suite + 3 Guest)", 540, 246);
  doc.text("• 3 Full Bathrooms (Primary, En-Suite, Jack&Jill)", 540, 262);
  doc.text("• Great Room with 10' Coffered Ceiling", 540, 278);
  doc.text("• Chef Kitchen with 9' Island & Walk-in Pantry", 540, 294);
  doc.text("• Dedicated Laundry & Drop Zone / Mudroom", 540, 310);

  // Floor Plan Diagram (Vector Blueprint Lines)
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(1.8);
  // Main exterior perimeter (40, 90 to 500, 550)
  doc.rect(40, 90, 460, 400); // 460 x 400

  // Garage partition
  doc.line(40, 330, 180, 330);
  doc.line(180, 330, 180, 490);

  // Primary Suite
  doc.line(40, 90, 200, 90);
  doc.line(200, 90, 200, 250);
  doc.line(40, 250, 200, 250);

  // Great Room / Kitchen Center
  doc.line(200, 90, 380, 90);
  doc.line(380, 90, 380, 360);
  doc.line(200, 360, 380, 360);

  // Bed 2 & 3 (Right Wing)
  doc.line(380, 90, 500, 90);
  doc.line(380, 220, 500, 220);
  doc.line(380, 360, 500, 360);

  // Lanai (Top of Great room)
  doc.setDrawColor(100, 116, 139);
  doc.setLineDashPattern([4, 4], 0);
  doc.rect(210, 95, 160, 60);
  doc.setLineDashPattern([], 0);

  // Labels on Blueprint
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("2-CAR GARAGE\n20'-0\" x 24'-0\"\n[480 SF]", 70, 400);
  doc.text("PRIMARY SUITE\n15'-6\" x 18'-0\"\n[10' Ceiling]", 65, 160);
  doc.text("GREAT ROOM / DINING\n22'-0\" x 26'-0\"\n[10' Ceiling]", 230, 220);
  doc.text("KITCHEN & ISLAND\n14'-0\" x 16'-0\"", 245, 300);
  doc.text("COVERED LANAI\n12'-0\" x 18'-4\" [220 SF]", 230, 130);
  doc.text("BEDROOM 2\n12'-0\" x 13'-0\"", 405, 140);
  doc.text("BEDROOM 3\n12'-0\" x 13'-0\"", 405, 270);
  doc.text("BEDROOM 4 / OFFICE\n11'-6\" x 12'-0\"", 400, 410);

  // Notes area (Bottom Left)
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(80, 80, 80);
  doc.text("GENERAL ARCHITECTURAL NOTES:\n1. All exterior walls to be 2x6 wood stud framing @ 16\" O.C. with 1/2\" CDX sheathing.\n2. Interior partition walls to be 2x4 wood studs @ 16\" O.C. with 1/2\" gypsum board.\n3. Slab-on-grade foundation with 4\" 3000 PSI reinforced concrete & vapor barrier.", 40, 510);


  // ===== PAGE 2: ELEVATIONS & STRUCTURAL SPECIFICATIONS =====
  doc.addPage("letter", "landscape");

  // Border & Title Block
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(2);
  doc.rect(20, 20, 752, 572);
  doc.setLineWidth(1);
  doc.rect(24, 24, 744, 564);

  // Title Block
  doc.setFillColor(240, 245, 255);
  doc.rect(530, 480, 238, 108, "F");
  doc.rect(530, 480, 238, 108);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(30, 58, 138);
  doc.text("HIGHLAND ARCHITECTURAL GROUP", 540, 500);
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text("PROJECT: The Coronado Modern Ranch", 540, 516);
  doc.text("SHEET: A-201 (ELEVATIONS & SPECS)", 540, 530);
  doc.text("SCALE: 1/4\" = 1'-0\"   |   REV DATE: 2026-08-15", 540, 544);
  doc.text("STATUS: Approved for Permitting", 540, 558);

  // Header Title
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("SHEET A-201: EXTERIOR ELEVATIONS & STRUCTURAL SPECS", 40, 55);

  // Specs Table Left
  doc.setFillColor(248, 250, 252);
  doc.rect(40, 80, 460, 400, "F");
  doc.rect(40, 80, 460, 400);

  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("STRUCTURAL & BUILDING ENVELOPE SPECIFICATIONS", 55, 105);

  doc.setFontSize(9.5);
  doc.setTextColor(40, 40, 40);

  const specs = [
    ["Foundation System:", "Monolithic 4\" slab-on-grade with continuous 12\"x24\" perimeter footings."],
    ["Wall Heights / Ceiling:", "Typical 9'-4\" plate height (1st floor), 10'-0\" in Great Room & Primary."],
    ["Framing Type:", "Wood lumber 2x6 exterior framing @ 16\" O.C. with hurricane tie-downs."],
    ["Roof Structure:", "Pre-engineered wood roof trusses @ 24\" O.C. with 5/8\" plywood deck."],
    ["Roof Pitch & Material:", "6:12 pitch, Architectural 30-year Dimensional Fiberglass Shingles (Charcoal)."],
    ["Exterior Cladding:", "3-coat smooth stucco system with stacked stone masonry veneer accents."],
    ["Fascia & Soffit:", "6\" aluminum fascia with vented aluminum soffit system."],
    ["Thermal Insulation:", "R-38 blown fiberglass attic insulation, R-19 batt exterior walls."],
    ["Windows & Glazing:", "Impact-resistant Low-E double pane vinyl windows (Design Pressure +50/-50)."],
    ["Exterior Doors:", "Fiberglass 8'-0\" front entry door with sidelites, impact rated."],
    ["Sliding Glass Doors:", "Two (2) 8'-0\" x 8'-0\" 3-panel impact pocket sliders leading to lanai."]
  ];

  let y = 130;
  specs.forEach(([k, v]) => {
    doc.setFont("helvetica", "bold");
    doc.text(k, 55, y);
    doc.setFont("helvetica", "normal");
    doc.text(v, 185, y);
    y += 28;
  });

  // Elevation Callouts (Right side)
  doc.setFillColor(248, 250, 252);
  doc.rect(520, 80, 248, 380, "F");
  doc.rect(520, 80, 248, 380);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("ELEVATION HIGHLIGHTS", 535, 105);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(50, 50, 50);
  doc.text("• FRONT ELEVATION (East Facing):", 535, 130);
  doc.text("  - Stone masonry entry columns\n  - Architectural gable brackets\n  - Board & batten accent in gables\n  - Carriage-style insulated garage door", 545, 145);

  doc.text("• REAR ELEVATION (West Facing):", 535, 215);
  doc.text("  - Expansive 12'x18' covered lanai\n  - Dual 8' impact slider doors\n  - Recessed outdoor soffit lighting", 545, 230);

  doc.text("• LEFT / RIGHT ELEVATIONS:", 535, 290);
  doc.text("  - Symmetrical window placement\n  - 18\" overhangs with drip edge\n  - Hose bibb & GFI outlets marked", 545, 305);


  // ===== PAGE 3: OPENINGS & FIXTURE TAKEOFF SCHEDULE =====
  doc.addPage("letter", "landscape");

  // Border & Title Block
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(2);
  doc.rect(20, 20, 752, 572);
  doc.setLineWidth(1);
  doc.rect(24, 24, 744, 564);

  // Title Block
  doc.setFillColor(240, 245, 255);
  doc.rect(530, 480, 238, 108, "F");
  doc.rect(530, 480, 238, 108);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(30, 58, 138);
  doc.text("HIGHLAND ARCHITECTURAL GROUP", 540, 500);
  doc.setFontSize(9);
  doc.setTextColor(60, 60, 60);
  doc.text("PROJECT: The Coronado Modern Ranch", 540, 516);
  doc.text("SHEET: A-301 (SCHEDULES & FIXTURES)", 540, 530);
  doc.text("SCALE: None (Schedule) | REV: 2026-08-15", 540, 544);

  // Header Title
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("SHEET A-301: OPENINGS SCHEDULE & MEP FIXTURE TAKEOFF", 40, 55);

  // Window Schedule Table
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("WINDOW SCHEDULE (TOTAL COUNT: 14 WINDOWS)", 40, 85);

  const windowRows = [
    ["TAG", "QTY", "SIZE (W x H)", "TYPE", "ROOM / LOCATION"],
    ["W1", "4", "36\" x 60\"", "Single Hung Low-E", "Bedrooms 2, 3, 4"],
    ["W2", "2", "48\" x 60\"", "Single Hung Low-E", "Primary Bedroom Suite"],
    ["W3", "3", "36\" x 48\"", "Single Hung Low-E", "Dining & Front Office"],
    ["W4", "2", "30\" x 36\"", "Obscure Fixed", "Bathrooms 1 & 2"],
    ["W5", "1", "48\" x 36\"", "Awning / Slider", "Kitchen over Sink"],
    ["W6", "2", "24\" x 48\"", "Fixed Transom", "Great Room High Wall"]
  ];

  let wy = 100;
  windowRows.forEach((r, idx) => {
    if (idx === 0) {
      doc.setFillColor(30, 58, 138);
      doc.rect(40, wy - 10, 460, 16, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
    } else {
      doc.setFillColor(idx % 2 === 0 ? 245 : 255, idx % 2 === 0 ? 248 : 255, 255);
      doc.rect(40, wy - 10, 460, 16, "F");
      doc.setTextColor(50, 50, 50);
      doc.setFont("helvetica", "normal");
    }
    doc.setFontSize(8);
    doc.text(r[0], 50, wy + 2);
    doc.text(r[1], 90, wy + 2);
    doc.text(r[2], 140, wy + 2);
    doc.text(r[3], 240, wy + 2);
    doc.text(r[4], 370, wy + 2);
    wy += 16;
  });

  // Door Schedule
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("DOOR SCHEDULE (TOTAL: 18 DOORS)", 40, 245);

  const doorRows = [
    ["TAG", "QTY", "SIZE", "TYPE", "DESCRIPTION"],
    ["D1", "1", "3'-0\" x 8'-0\"", "Exterior Fiberglass", "Front Entry Door with Glass Insert"],
    ["D2", "1", "3'-0\" x 6'-8\"", "Exterior Steel 20-min", "Garage to Mudroom Fire Door"],
    ["D3", "2", "8'-0\" x 8'-0\"", "Impact Pocket Slider", "Great Room to Covered Lanai"],
    ["D4", "7", "2'-8\" x 6'-8\"", "Interior Solid Core", "Bedrooms, Bathrooms, Office"],
    ["D5", "5", "2'-6\" x 6'-8\"", "Interior Hollow Core", "Closets, Pantry, Linen"],
    ["D6", "2", "5'-0\" x 6'-8\"", "Double Bypass Slider", "Guest Bedroom Closets"]
  ];

  let dy = 260;
  doorRows.forEach((r, idx) => {
    if (idx === 0) {
      doc.setFillColor(30, 58, 138);
      doc.rect(40, dy - 10, 460, 16, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
    } else {
      doc.setFillColor(idx % 2 === 0 ? 245 : 255, idx % 2 === 0 ? 248 : 255, 255);
      doc.rect(40, dy - 10, 460, 16, "F");
      doc.setTextColor(50, 50, 50);
      doc.setFont("helvetica", "normal");
    }
    doc.setFontSize(8);
    doc.text(r[0], 50, dy + 2);
    doc.text(r[1], 90, dy + 2);
    doc.text(r[2], 140, dy + 2);
    doc.text(r[3], 240, dy + 2);
    doc.text(r[4], 370, dy + 2);
    dy += 16;
  });

  // MEP Fixture Takeoff Right Column
  doc.setFillColor(248, 250, 252);
  doc.rect(520, 80, 248, 380, "F");
  doc.rect(520, 80, 248, 380);

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 58, 138);
  doc.text("PLUMBING & ELECTRICAL TAKEOFF", 535, 105);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(40, 40, 40);
  doc.text("• PLUMBING FIXTURES:", 535, 130);
  doc.text("  - Toilets (Elongated Dual-Flush):   3\n  - Walk-in Tile Showers:                   2\n  - Acrylic Soaking Tub (Primary):       1\n  - Undermount Vanity Sinks:             4\n  - Kitchen Apron Sink & Disposal:    1\n  - 50-Gal Hybrid Heat Pump HWH:   1", 545, 145);

  doc.text("• ELECTRICAL & LIGHTING:", 535, 245);
  doc.text("  - 6\" LED Recessed Cans:               28\n  - Ceiling Fans with Light Kits:           5\n  - Island Pendant Fixtures:                3\n  - Bathroom Vanity Light Bars:          3\n  - 200A Main Service Electrical Panel: 1\n  - EV Charger 240V Outlet in Garage:  1", 545, 260);

  const buf = Buffer.from(doc.output("arraybuffer"));
  const filePath = path.join(outDir, "Sample_Architectural_Plan_Set.pdf");
  fs.writeFileSync(filePath, buf);
  console.log("Created Architectural Plan Set:", filePath);
}

createArchitecturalPlanSet();
