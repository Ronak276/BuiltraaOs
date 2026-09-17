-- Add missing material_lead_days column to platform_defaults
-- Used by Estimate & Cash-Flow Defaults in platform settings

ALTER TABLE public.platform_defaults 
  ADD COLUMN IF NOT EXISTS material_lead_days integer NOT NULL DEFAULT 5;
