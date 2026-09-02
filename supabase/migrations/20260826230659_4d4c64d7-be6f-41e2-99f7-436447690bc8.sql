REVOKE ALL ON FUNCTION public.trigger_foreman_briefing_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_foreman_briefing_job() TO postgres;