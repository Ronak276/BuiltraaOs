-- 1. schedule_tasks enrichment
ALTER TABLE public.schedule_tasks
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS cost_code text,
  ADD COLUMN IF NOT EXISTS category_id uuid,
  ADD COLUMN IF NOT EXISTS baseline_start date,
  ADD COLUMN IF NOT EXISTS baseline_end date,
  ADD COLUMN IF NOT EXISTS actual_start date,
  ADD COLUMN IF NOT EXISTS actual_end date,
  ADD COLUMN IF NOT EXISTS start_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS end_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repeat_rule text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS percent_complete integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assignee_kind text NOT NULL DEFAULT 'unassigned',
  ADD COLUMN IF NOT EXISTS assignee_member_id uuid;

-- 2. categories
CREATE TABLE IF NOT EXISTS public.schedule_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  schedule_id uuid REFERENCES public.schedules(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  name text NOT NULL,
  color text NOT NULL DEFAULT 'sky',
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_categories TO authenticated;
GRANT ALL ON public.schedule_categories TO service_role;
ALTER TABLE public.schedule_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own schedule_categories" ON public.schedule_categories
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE TRIGGER schedule_categories_touch BEFORE UPDATE ON public.schedule_categories
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.schedule_tasks
  ADD CONSTRAINT schedule_tasks_category_fk FOREIGN KEY (category_id)
  REFERENCES public.schedule_categories(id) ON DELETE SET NULL;

-- 3. dependency links
CREATE TABLE IF NOT EXISTS public.schedule_task_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  schedule_id uuid NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  predecessor_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  successor_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  link_type text NOT NULL DEFAULT 'finish_to_start',
  lag_days integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (predecessor_id, successor_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_task_links TO authenticated;
GRANT ALL ON public.schedule_task_links TO service_role;
ALTER TABLE public.schedule_task_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own schedule_task_links" ON public.schedule_task_links
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- backfill existing single-parent dependencies
INSERT INTO public.schedule_task_links (owner_id, schedule_id, predecessor_id, successor_id)
SELECT t.owner_id, t.schedule_id, t.depends_on, t.id
FROM public.schedule_tasks t
WHERE t.depends_on IS NOT NULL
ON CONFLICT DO NOTHING;

-- 4. task files
CREATE TABLE IF NOT EXISTS public.schedule_task_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  task_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_task_files TO authenticated;
GRANT ALL ON public.schedule_task_files TO service_role;
ALTER TABLE public.schedule_task_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own schedule_task_files" ON public.schedule_task_files
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- 5. task comments
CREATE TABLE IF NOT EXISTS public.schedule_task_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  task_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  author_name text,
  body text NOT NULL,
  mentioned_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_task_comments TO authenticated;
GRANT ALL ON public.schedule_task_comments TO service_role;
ALTER TABLE public.schedule_task_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own schedule_task_comments" ON public.schedule_task_comments
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- 6. templates
CREATE TABLE IF NOT EXISTS public.schedule_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  name text NOT NULL,
  description text,
  is_builtin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_templates TO authenticated;
GRANT ALL ON public.schedule_templates TO service_role;
ALTER TABLE public.schedule_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own or builtin schedule_templates" ON public.schedule_templates
  FOR SELECT TO authenticated USING (auth.uid() = owner_id OR is_builtin);
CREATE POLICY "write own schedule_templates" ON public.schedule_templates
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "update own schedule_templates" ON public.schedule_templates
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "delete own schedule_templates" ON public.schedule_templates
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);
CREATE TRIGGER schedule_templates_touch BEFORE UPDATE ON public.schedule_templates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.schedule_template_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.schedule_templates(id) ON DELETE CASCADE,
  owner_id uuid,
  category_name text NOT NULL DEFAULT 'General',
  name text NOT NULL,
  description text,
  task_type text NOT NULL DEFAULT 'build',
  cost_code text,
  offset_days integer NOT NULL DEFAULT 0,
  duration_days integer NOT NULL DEFAULT 1,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_template_tasks TO authenticated;
GRANT ALL ON public.schedule_template_tasks TO service_role;
ALTER TABLE public.schedule_template_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own or builtin schedule_template_tasks" ON public.schedule_template_tasks
  FOR SELECT TO authenticated USING (
    auth.uid() = owner_id OR EXISTS (
      SELECT 1 FROM public.schedule_templates t WHERE t.id = template_id AND t.is_builtin
    )
  );
CREATE POLICY "write own schedule_template_tasks" ON public.schedule_template_tasks
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "update own schedule_template_tasks" ON public.schedule_template_tasks
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "delete own schedule_template_tasks" ON public.schedule_template_tasks
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);

CREATE INDEX IF NOT EXISTS idx_schedule_task_links_schedule ON public.schedule_task_links(schedule_id);
CREATE INDEX IF NOT EXISTS idx_schedule_task_files_task ON public.schedule_task_files(task_id);
CREATE INDEX IF NOT EXISTS idx_schedule_task_comments_task ON public.schedule_task_comments(task_id);
CREATE INDEX IF NOT EXISTS idx_schedule_categories_schedule ON public.schedule_categories(schedule_id);