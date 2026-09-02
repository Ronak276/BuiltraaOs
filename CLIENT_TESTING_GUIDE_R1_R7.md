# Client Acceptance Testing Guide: Sprint 2 (R1–R7)
**BuildOS — Six-Category Spine, AI Document Extraction & The Build Sheet**

---

## 🎯 Purpose & Scope

This testing guide provides a step-by-step checklist to test and verify all **Sprint 2 Deliverables (R1 through R7)**:
- **R1**: Six-Category Spine & Cost Code Framework (`ACQ`, `PRE`, `CON`, `FIN`, `HOLD`, `DIS`)
- **R2**: Line-Level Document Rules Engine (Exclusions & Offsets)
- **R3**: Five Core Document Rule Sets (ALTA, Invoices, Lender Statements, Tax Bills, Insurance)
- **R4**: Confidence Scoring & Human Review Queue
- **R5**: Posting to Project Actuals with Live Document Links
- **R6**: The Build Sheet v1 Statement & 3-Level Drill-Down
- **R7**: Manual Expense Entry, Inline Reclassification & Document Attachments

---

## 📁 Test Files Provided

The following realistic test documents are located in your project's `sample-documents/` folder:

| Test File Name | Document Type | What It Tests |
|---|---|---|
| `ALTA_Settlement_Statement_Sample.jpg` | ALTA Settlement Statement | Multi-category split (`ACQ`, `FIN`, `HOLD`) + Excluded Escrow Impounds |
| `Apex_Lumber_Invoice_Sample.jpg` | Vendor Materials Invoice | High-confidence `CON` Framing & Sheathing trade lines + Sales Tax |
| `Builders_Risk_Insurance_Binder_Sample.jpg` | Insurance Policy Binder | `HOLD` Builder's Risk & Liability policy routing |
| `Tri_Valley_Multi_Trade_Invoice_Low_Confidence_Sample.jpg` | Mixed Contractor Invoice | **Review Queue**: High-confidence lines vs. Low-confidence ambiguous lines (`<85%`) |

---

## 🧪 Step-by-Step Test Tasks

---

### Task 1: Multi-File Upload & Document Vault
**Goal**: Verify that documents can be uploaded simultaneously via file selector or drag-and-drop.

1. Open your browser and navigate to **[http://localhost:5174/projects](http://localhost:5174/projects)**.
2. Click into any project (e.g. `123 Main St — Luxury Custom Build` or create a new project).
3. Scroll down to **Section I: Documents & Vault**.
4. Click **`Select Multiple Files`** (or drag and drop multiple sample files into the dropzone).
5. Select 2 or 3 files from `sample-documents/` (e.g., `ALTA_Settlement_Statement_Sample.jpg` and `Apex_Lumber_Invoice_Sample.jpg`).
6. **Expected Result**:
   - Both documents upload concurrently to Supabase Storage.
   - The files appear in the Documents list with file size, upload date, and an **`Extract Lines`** button next to each file.

---

### Task 2: Multi-Category Extraction & 6-Spine Routing (ALTA Statement)
**Goal**: Verify that a single ALTA statement correctly splits lines across multiple spine categories and excludes balance-sheet reserves.

1. Under **Documents & Vault**, click **`Extract Lines`** next to `ALTA_Settlement_Statement_Sample.jpg`.
2. Observe the modal titled **"Extracted Financial Lines & Spine Routing"**.
3. **Verify Line Item Routing**:
   - **Contract Sales Price** ($450,000) $\rightarrow$ `ACQ · Acquisition` (`ACQ-100`)
   - **Owner's Title Insurance Policy** ($1,850) $\rightarrow$ `ACQ · Acquisition` (`ACQ-120`)
   - **Loan Origination Points** ($6,500) $\rightarrow$ `FIN · Financing` (`FIN-400`)
   - **County Property Tax Prorations** ($1,250) $\rightarrow$ `HOLD · Holding` (`HOLD-500`)
   - **Initial Escrow Reserves** ($3,800) $\rightarrow$ **`Excluded Non-Cost`** (Purple badge — flagged as balance sheet buffer, not project cost).
4. Click the **`Excluded (1)`** tab at the top $\rightarrow$ isolates the excluded reserve line.
5. Click the **`All (8)`** tab.
6. Check the **Net Qualified Amount** at the bottom $\rightarrow$ verifies that excluded items are deducted from the qualified cost total.
7. Click **`Confirm & Post to Build Sheet`**.
8. **Expected Result**:
   - Success toast appears: *"Successfully posted 8 cost items to The Build Sheet!"*
   - Lines immediately populate across `ACQ`, `FIN`, and `HOLD` in **The Build Sheet**.

---

### Task 3: Confidence Scoring & Review Queue (Low-Confidence Invoice)
**Goal**: Verify that ambiguous lines are flagged with `<85%` confidence, isolated in the Review Queue tab, and require human confirmation.

1. Under **Documents & Vault**, click **`Extract Lines`** next to `Tri_Valley_Multi_Trade_Invoice_Low_Confidence_Sample.jpg`.
2. In the extraction modal, observe the **Queue Filter Tabs**:
   - `All (5)`
   - `⚠️ Needs Review (2)`
   - `✅ High Confidence (3)`
3. Click the **`⚠️ Needs Review (2)`** tab:
   - Notice line 2 (*"Miscellaneous Jobsite Shop Supplies..."*) has an amber **`🟡 65% Needs Review`** badge.
   - Notice line 4 (*"Special Site Prep Contingency..."*) has an amber **`🟡 68% Needs Review`** badge.
   - Read the **`[AI Audit Note]`** callout box explaining why human review is required.
4. Click **`Confirm Line`** on line 2 $\rightarrow$ changes status to verified with a green checkmark.
5. Click **`Confirm & Post to Build Sheet`**.
6. **Expected Result on The Build Sheet**:
   - At the top of The Build Sheet, a highlighted **Review Queue Alert Banner** appears:  
     `⚠️ 1 Line Item Requires PM Confirmation — Low AI extraction confidence (<85%)`
   - Inside the category row, the unverified line item shows an inline `⚠️ Needs Review (68%)` pill and a **`✓ Approve`** button.
   - Click **`Approve All (1)`** on the top banner $\rightarrow$ marks all items verified and dismisses the alert.

---

### Task 4: The Build Sheet Drill-Down & Live Invoice Link
**Goal**: Verify the 3-level financial statement drill-down from margin down to the source PDF/image.

1. Scroll to **The Build Sheet** table.
2. Review the top KPI cards:
   - **Contract Revenue**: Gross contract value.
   - **Budget vs. Actuals**: Live progress bar of actual spend vs. baseline budget.
   - **Net Variance**: Under/over budget indicator.
   - **Gross Margin**: Calculated project margin with target comparison.
   - **Cost per SF**: Calculated actual cost/SF based on living area.
3. Click on the **`CON · Construction`** (or `ACQ`) category row $\rightarrow$ the accordion expands to show itemized line items.
4. Locate any posted item and check the **`Doc`** column.
5. Click the **Document File Icon** (`📄`) next to any line.
6. **Expected Result**:
   - The source invoice image opens in a new browser tab directly from Supabase Storage.
   - Demonstrates the **"3-click drill-down from margin to invoice"**.

---

### Task 5: Manual Cost Entry & Inline Reclassification
**Goal**: Verify adding a cost by hand and reclassifying an existing line to another category.

1. At the top right of The Build Sheet, click **`+ Add Cost Item`** (or click `+ Add item to CON` inside an expanded category).
2. Fill in the modal:
   - **Category Spine**: Select `HOLD · Holding Costs`
   - **Subcategory**: `Site Security & Fencing`
   - **Description**: `Temporary Site Perimeter Security Fencing`
   - **Vendor**: `Pacific Fence Rentals`
   - **Amount**: `$1,450.00`
   - *(Optional)* Attach a receipt or file via the file picker.
3. Click **`Post to Build Sheet`**.
4. **Reclassify a Line Item**:
   - In the table, find the newly posted line (or any existing line).
   - Under the **Reclassify / Actions** column, click the **`Move to...`** dropdown.
   - Select `PRE · Pre-Development`.
5. **Expected Result**:
   - Line instantly moves from `HOLD` to `PRE` in the database.
   - All category totals, budget vs. actuals, and variance recompute immediately.

---

### Task 6: Brand New Project Clean $0 Baseline Verification
**Goal**: Verify that a newly created project without an estimate cleanly initializes with $0 budget, $0 actuals, and $0 variance.

1. Return to the Projects list and click **`+ New Project`**.
2. Enter project name (e.g. `100 Ocean Ave Test Project`) and click create.
3. Open the project and scroll to **The Build Sheet**.
4. **Expected Result**:
   - **Budget vs. Actuals**: `$0 / $0 baseline`
   - **Net Variance**: `$0 · No baseline budget` (no artificial `+$450,000` or hardcoded defaults).
   - **Category Budgets & Actuals**: All categories cleanly display `$0`.

---

## ✅ Acceptance Criteria Sign-Off Checklist

| Test Item | Verification Criteria | Pass / Fail |
|---|---|:---:|
| **1. Multi-Upload** | Batch upload handles multiple files simultaneously with drag-and-drop support. | [ ] |
| **2. Spine Taxonomy** | Line items map to the 6 fixed categories (`ACQ`, `PRE`, `CON`, `FIN`, `HOLD`, `DIS`). | [ ] |
| **3. Line-Level Split** | ALTA statement accurately splits into `ACQ`, `FIN`, `HOLD`, and flags escrow impounds as `Excluded`. | [ ] |
| **4. Review Queue** | Lines with $<85\%$ confidence show amber badges, AI audit notes, and filter in the review tab. | [ ] |
| **5. Post to Actuals** | Confirmed lines post directly to Supabase `project_cost_items` with live storage document links. | [ ] |
| **6. The Build Sheet** | Live budget vs. actuals, net variance, gross margin %, and 3-level drill-down to invoices. | [ ] |
| **7. Reclassification** | Instant inline category dropdown moves lines and updates live database records. | [ ] |
| **8. Zero State** | Brand-new projects without linked estimates cleanly display `$0` baseline and `$0` net variance. | [ ] |
