ALTER TABLE public.deal_acquisition
  ADD COLUMN IF NOT EXISTS settlement_storage_path text,
  ADD COLUMN IF NOT EXISTS settlement_file_name text,
  ADD COLUMN IF NOT EXISTS settlement_doc_type text,
  ADD COLUMN IF NOT EXISTS settlement_extraction jsonb,
  ADD COLUMN IF NOT EXISTS settlement_allocations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS settlement_extracted_at timestamptz;