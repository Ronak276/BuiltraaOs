DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['deals','projects','estimates','estimate_items','schedules','schedule_tasks','tasks','deal_checklist_items','orders','daily_logs'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
  END LOOP;
END $$;