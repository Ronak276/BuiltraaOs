
-- Design service split
UPDATE public.services
SET name = 'Design Service — Project Management',
    base_price = 2500,
    price_unit = 'flat',
    description = 'A dedicated BuildOS project manager runs your design phase end-to-end — selecting and coordinating the architect, structural engineer and MEP consultants, managing revisions and reviews, and keeping the plan set on schedule to permit-ready. Includes the Permit AI compliance check. Architectural production and third-party fees are billed separately.'
WHERE name ILIKE '%Design Service%';

INSERT INTO public.services (name, category, type, base_price, price_unit, description, fulfillment, pre_dev_stage, is_active, includes_permit_ai)
SELECT 'Architectural & Design Plan Set', 'design', 'buildos', 4, 'per_sf',
  'Florida only. A complete, permit-ready plan set produced by our licensed design team: architectural plans, structural plans, all MEP drawings, energy calculations, site plan and drainage plan. Priced from $4.00 per square foot of conditioned/buildable area; final scope confirmed before production begins.',
  'offshore_team', 4, true, false
WHERE NOT EXISTS (SELECT 1 FROM public.services WHERE name = 'Architectural & Design Plan Set');

UPDATE public.services SET base_price = 2500 WHERE name ILIKE '%Permit Runner%';
UPDATE public.services SET base_price = 1500 WHERE name ILIKE '%Bid-Out%';

UPDATE public.services
SET base_price = 10000,
    price_unit = 'flat',
    description = 'Independent owner''s representation on your build — three tiers priced as a percentage of construction cost (cost-to-complete), with a $10,000 per-project minimum. Tier 1 Oversight 1.5%, Tier 2 Owner''s Rep 2.0% (recommended), Tier 3 Full Delivery 3.0%. Billing: 25% mobilization plus a one-time $2,500 onboarding/cleanup fee at signing; the 75% balance amortized over 10 monthly installments.'
WHERE name ILIKE '%Owner%Rep%';
