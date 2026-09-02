# Owner's Rep — sign the agreement before ordering

Today a client picks an Owner's Rep tier and goes straight to Foreman to place the order. This adds a real, auditable signing step in between: tier selected → agreement generated → client reads every section and initials each one → types and draws a signature → only then can the order be placed.

## Flow

```text
Pick tier (existing dialog)
        ↓
"Review & Sign Agreement"
        ↓
Agreement viewer — one section per page
  · scroll to the bottom of a page to unlock its initial box
  · client initials each page (typed initials, stamped with time)
        ↓
Final page: payment terms + signature (typed name + drawn signature)
        ↓
Agreement saved as signed → Download PDF copy
        ↓
"Place Order" unlocks and opens Foreman with the signed agreement attached
```

If a signed agreement already exists for that deal and tier, the client skips straight to ordering and can re-download the executed copy.

## The agreement

Generated from the tier the client chose, with their numbers filled in — construction cost basis, tier percentage, calculated fee, the $10,000 minimum where it applies, and the onboarding fee. Sections, each needing an initial:

1. Parties, project and engagement scope
2. Services included at the selected tier (the full inclusions list for that tier)
3. Fee calculation and how it is trued up
4. Payment terms — 25% mobilization plus the $2,500 onboarding/cleanup fee due at signing, the 75% balance in ten equal monthly installments, with the actual dollar schedule shown
5. Minimum fee and long-engagement terms
6. Standard of care, independence, and affiliate disclosure
7. Term, termination and non-refundable fees
8. Acknowledgements and signature

Content comes from the tier data and disclosures already in the app — no new legal language invented beyond the structure above.

## Payment presentation

A clear money block on the payment page: due at signing (25% mobilization + $2,500 onboarding), then the monthly installment amount × 10, and the total engagement fee. Same figures carry into the order Foreman drafts.

## Technical notes

- New table `public.owners_rep_agreements` (deal_id, owner_id, tier, construction_cost, fee breakdown, a frozen JSON snapshot of the rendered sections, per-section initials with timestamps, signed name, signature image, signed_at, IP, status). RLS scoped to the owner; GRANTs to `authenticated` and `service_role` in the same migration.
- New `src/lib/owners-rep-agreement.ts` — builds the section content and the payment schedule from the existing `OWNERS_REP_TIERS` / disclosures, so pricing stays single-sourced.
- New `src/lib/owners-rep.functions.ts` — server functions to create a draft agreement, record initials, and finalize the signature (server computes fee and timestamps; the client can't post its own numbers).
- New `src/components/owners-rep-agreement-dialog.tsx` — the paged viewer, initial boxes, signature pad (same drawn-signature approach as the existing estimate signing page), and PDF download.
- `OwnersRepTierDialog` gains a "Review & Sign Agreement" step; the deal page and Marketplace only call `openForeman` once an agreement is signed, and pass the agreement id + fee in the order context.
- `api/foreman.ts`: the order tool takes an `owners_rep_agreement_id`; Foreman refuses to draft an Owner's Rep order without one, and prices strictly from the signed agreement.
- Executed copy is saved to the deal's document vault so it lives with the project.
