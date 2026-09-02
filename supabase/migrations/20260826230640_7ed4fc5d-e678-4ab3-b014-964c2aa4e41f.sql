ALTER TABLE public.foreman_briefing_runs
  ADD COLUMN IF NOT EXISTS cron_token text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex');

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.trigger_foreman_briefing_job()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  tok text;
BEGIN
  SELECT cron_token INTO tok FROM public.foreman_briefing_runs WHERE lock_key = 'daily';
  IF tok IS NULL THEN
    RAISE NOTICE 'foreman briefing job token missing';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://code-build-buddy.lovable.app/api/public/foreman-briefing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || tok
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_foreman_briefing_job() FROM PUBLIC;

SELECT cron.schedule(
  'foreman-daily-briefing',
  '0 9 * * *',
  $$SELECT public.trigger_foreman_briefing_job();$$
);