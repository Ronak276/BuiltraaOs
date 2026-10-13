# Implementation Plan: Vendor Document Expiry AI Extraction, Directory Alerts & Automated Email Notification System

This plan outlines the architecture and execution steps to extract expiration dates from vendor-uploaded compliance documents (PDFs/Images), display them dynamically with countdown badges in the vendor directory, and dispatch automated reminder emails when documents are nearing expiration or expired.

---

## 1. System Architecture & Workflow

```mermaid
flowchart TD
    A["Vendor Uploads Document (PDF / Image)"] --> B["API /api/extract-document (Gemini Flash OCR)"]
    B --> C["Extract Expiry Date, Policy No, Document Type"]
    C --> D["Auto-fill Expiry in Form & Save to Database"]
    D --> E["Vendor Directory & Dashboard View"]
    E --> F["Live Countdown Badges: Valid / Expiring Soon / Expired"]
    
    subgraph Email Notification Engine
      G["Scheduled Job / API Endpoint (/api/vendor-expiry-check)"] --> H["Scan vendors with coi_expiration_date / license_expiration_date"]
      H -->|Expiring in <= 30, 15, 7 days| I["Send 'Upcoming Expiry' Email Notice"]
      H -->|Already Expired| J["Send 'Document Expired - Action Required' Alert"]
      I --> K["Supabase Edge Function (send-email via Gmail SMTP)"]
      J --> K
    end
```

---

## 2. Phase-by-Phase Implementation Steps

### Phase 1: AI Expiry Date Extraction on Document Upload
**Target Files:**
- `src/routes/api/vendor-extract-doc.ts` (or reuse `src/routes/api/extract-document.ts`)
- `src/routes/vendor-onboard.$token.tsx`

**Tasks:**
1. **Gemini Vision Prompt Tuning for Compliance Documents:**
   - Detect document types: COI (Certificate of Liability Insurance - ACORD 25), Workers Comp, State License, W-9.
   - Specifically extract:
     - `expiration_date` (Policy expiration date / End of coverage)
     - `effective_date`
     - `policy_number`
     - `producer_or_agency`
2. **Auto-fill in Vendor Onboarding UI:**
   - When a vendor uploads a COI/License PDF or image:
     - Show a subtle loading state: *"Scanning document dates with AI..."*
     - Auto-populate `coi_expiration_date` or `license_expiration_date`.
     - Display a badge: *"AI Detected Expiry: YYYY-MM-DD (Click to edit if needed)"*.

---

## Phase 2: Directory & Dashboard Visual Status Flags
**Target Files:**
- `src/routes/_authenticated/vendors.tsx`
- `src/components/vendor-detail-sheet.tsx`

**Tasks:**
1. **Directory Table Enhancement:**
   - Display column **Compliance Expiry**:
     - 🟢 **Valid** (More than 30 days remaining): e.g. `Expires 14 Oct 2026 (7 months)`
     - 🟡 **Expiring Soon** (Within 30 days): e.g. `⚠️ Expiring in 12 days (25 Mar 2026)`
     - 🔴 **Expired** (Past date): e.g. `🚨 Expired 3 days ago`
2. **Filter & Quick Actions:**
   - Filter pills on top: `All`, `Active`, `Expiring Soon (Count)`, `Expired (Count)`.
   - Action button in table row and sheet:
     - **"Send Expiry Reminder"** button to manually trigger a renewal email anytime with 1 click.

---

## Phase 3: Automated Expiry Alert Email Engine
**Target Files:**
- `src/routes/api/vendor-expiry-check.ts` (API route that can be called on page load or via cron)
- `src/lib/vendor-expiry-notifications.ts`

**Tasks:**
1. **Query & Thresholds:**
   - Check vendors with valid email addresses.
   - Thresholds:
     - **30 Days Notice**: Advance reminder to prepare renewal with broker.
     - **7 Days Notice**: Urgent final notice before expiration.
     - **0 Days (Expired)**: Stop-work / compliance breach warning.
2. **Deduplication Logic:**
   - Store `last_expiry_email_sent_at` and `last_expiry_email_stage` (e.g. `30_day`, `7_day`, `expired`) to avoid spamming the vendor multiple times for the same threshold.
3. **Email Template:**
   - Branded BuildOS email including:
     - Company name & Vendor name
     - Expiring document details (e.g. "Certificate of Liability Insurance expires on [Date]")
     - Direct button to upload updated certificate: `[Upload Renewal Document]` (links directly to their vendor onboarding/profile portal).
4. **Delivery via Supabase Edge Function:**
   - Dispatches through the already verified and working `send-email` Supabase Edge Function.

---

## 3. Database Fields & Verifications

The `vendors` and `vendor_onboarding_records` tables already contain:
- `coi_expiration_date` (text / date)
- `license_expiration_date` (text / date)
- `coi_url` & `license_url`

Add optional metadata tracking (via `app_settings` or vendor metadata JSON):
- `expiry_notification_history` (tracks date and alert stage so repeat alerts are throttled).

---

## 4. Acceptance Criteria
- [ ] Uploading a COI PDF or image in the vendor onboarding portal automatically detects the expiration date and populates the field.
- [ ] Vendor directory shows clearly categorized expiry status (Green, Yellow, Red) with exact dates and days countdown.
- [ ] When a vendor's document enters the 30-day/7-day/expired window, an automated email is sent to the vendor.
- [ ] Admin has a "Send Reminder" button to trigger the email on demand.
