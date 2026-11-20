ALTER TYPE public.company_role ADD VALUE IF NOT EXISTS 'limited';
ALTER TABLE public.company_contacts ADD COLUMN IF NOT EXISTS access_user_ids uuid[];

CREATE OR REPLACE FUNCTION public.cu_workspace_permission(resource_owner uuid, permission_key text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  membership public.company_members%ROWTYPE;
  industry_role text;
BEGIN
  IF uid IS NULL OR resource_owner IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.companies c WHERE c.owner_id = uid AND
    (resource_owner = uid OR EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = c.id AND m.user_id = resource_owner AND m.status = 'active'))) THEN
    RETURN true;
  END IF;
  SELECT m.* INTO membership FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
    WHERE m.user_id = uid AND m.status = 'active' AND (
      c.owner_id = resource_owner OR EXISTS (SELECT 1 FROM public.company_members other WHERE other.company_id = c.id AND other.user_id = resource_owner AND other.status = 'active')
    ) ORDER BY m.company_id LIMIT 1;
  IF NOT FOUND THEN RETURN uid = resource_owner AND NOT EXISTS (
    SELECT 1 FROM public.company_members m WHERE m.user_id = uid AND m.status = 'active'
  ); END IF;
  industry_role := coalesce(membership.permissions->>'_industry_role', membership.role::text);
  IF industry_role = 'limited' OR (membership.role::text = 'limited' AND industry_role NOT IN ('capital', 'owner')) THEN RETURN false; END IF;
  IF jsonb_typeof(membership.permissions->permission_key) = 'boolean' THEN
    RETURN (membership.permissions->>permission_key)::boolean;
  END IF;
  RETURN CASE permission_key
    WHEN 'deal_financials' THEN industry_role IN ('developer','admin','super_admin','capital')
    WHEN 'edit' THEN industry_role IN ('developer','admin','super_admin','gc','member')
    WHEN 'team_manage' THEN industry_role IN ('developer','admin','super_admin')
    ELSE false END;
END;
$$;

CREATE OR REPLACE FUNCTION public.cu_customer_allowed(
  resource_owner uuid, company uuid, allowed_users uuid[]
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (
    allowed_users IS NULL OR auth.uid() = resource_owner OR auth.uid() = ANY(allowed_users)
    OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = company AND c.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = company AND m.user_id = auth.uid()
      AND m.status = 'active' AND m.role::text IN ('admin','super_admin'))
  );
$$;

CREATE OR REPLACE FUNCTION public.cu_edit_customer_access() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.access_user_ids IS DISTINCT FROM OLD.access_user_ids AND
    NOT (auth.uid() = OLD.owner_id OR public.cu_workspace_permission(OLD.owner_id, 'team_manage')) THEN
    RAISE EXCEPTION 'Only the customer owner or a company administrator can change access.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER cu_edit_customer_access BEFORE UPDATE OF access_user_ids ON public.company_contacts
FOR EACH ROW EXECUTE FUNCTION public.cu_edit_customer_access();

CREATE POLICY cu_customer_visibility ON public.company_contacts AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.cu_customer_allowed(owner_id, company_id, access_user_ids));
CREATE POLICY cu_customer_insert ON public.company_contacts AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.cu_workspace_permission(owner_id, 'edit'));
CREATE POLICY cu_customer_update ON public.company_contacts AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.cu_workspace_permission(owner_id, 'edit') AND public.cu_customer_allowed(owner_id, company_id, access_user_ids))
WITH CHECK (public.cu_workspace_permission(owner_id, 'edit') AND public.cu_customer_allowed(owner_id, company_id, access_user_ids));
CREATE POLICY cu_customer_delete ON public.company_contacts AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.cu_workspace_permission(owner_id, 'edit') AND public.cu_customer_allowed(owner_id, company_id, access_user_ids));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['company_contact_locations','company_contact_messages','company_contact_activity'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('CREATE POLICY cu_edit_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.company_contacts c WHERE c.id = contact_id AND public.cu_workspace_permission(c.owner_id, ''edit'')))',t);
    EXECUTE format('CREATE POLICY cu_edit_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_contacts c WHERE c.id = contact_id AND public.cu_workspace_permission(c.owner_id, ''edit''))) WITH CHECK (EXISTS (SELECT 1 FROM public.company_contacts c WHERE c.id = contact_id AND public.cu_workspace_permission(c.owner_id, ''edit'')))',t);
    EXECUTE format('CREATE POLICY cu_edit_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_contacts c WHERE c.id = contact_id AND public.cu_workspace_permission(c.owner_id, ''edit'')))',t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.cu_project_entity_allowed(resource_owner uuid, project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT resource_owner = auth.uid() OR EXISTS (
    SELECT 1 FROM public.companies c
    LEFT JOIN public.company_members m ON m.company_id = c.id AND m.user_id = auth.uid() AND m.status = 'active'
    WHERE (c.owner_id = resource_owner OR EXISTS (
      SELECT 1 FROM public.company_members r WHERE r.company_id = c.id AND r.user_id = resource_owner AND r.status = 'active'
    )) AND (c.owner_id = auth.uid() OR (
      m.user_id IS NOT NULL AND (
        m.permissions->'_allowed_entities' IS NULL OR
        (m.permissions->'_allowed_entities') ? '*' OR
        (m.permissions->'_allowed_entities') ? coalesce(
          (SELECT to_jsonb(s.value) #>> '{}' FROM public.app_settings s WHERE s.key = 'project_entity:' || project_id::text),
          'entity_main_' || c.id::text
        )
      )
    ))
  );
$$;
REVOKE ALL ON FUNCTION public.cu_project_entity_allowed(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cu_project_entity_allowed(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.cu_project_overviews(project_id uuid DEFAULT NULL)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'name', p.name, 'address', to_jsonb(p)->'address', 'description', p.description,
    'photo_url', p.photo_url, 'status', p.status, 'current_phase', p.current_phase, 'phase', p.phase,
    'progress_pct', p.progress_pct, 'start_date', p.start_date, 'target_completion', p.target_completion,
    'updated_at', p.updated_at, 'created_at', p.created_at, 'owner_id', p.owner_id,
    'deal_id', p.deal_id, 'source_deal_id', p.source_deal_id, 'estimate_id', p.estimate_id,
    'coordinator', p.coordinator, 'superintendent', p.superintendent, 'project_manager', p.project_manager,
    'property_type', p.property_type, 'finished_living_sf', p.finished_living_sf
  )
  FROM public.projects p
  WHERE auth.uid() IS NOT NULL AND ($1 IS NULL OR p.id = $1)
    AND public.cu_project_entity_allowed(p.owner_id, p.id)
  ORDER BY p.created_at DESC;
$$;

CREATE POLICY cu_project_finance_read ON public.projects AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.cu_workspace_permission(owner_id, 'deal_financials') AND public.cu_project_entity_allowed(owner_id, id));
CREATE POLICY cu_estimate_finance_read ON public.estimates AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.cu_workspace_permission(owner_id, 'deal_financials'));
CREATE POLICY cu_estimate_item_finance_read ON public.estimate_items AS RESTRICTIVE FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.estimates e WHERE e.id = estimate_id));
CREATE POLICY cu_deal_finance_read ON public.deals AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.cu_workspace_permission(owner_id, 'deal_financials'));

CREATE POLICY cu_bill_finance ON public.estimate_item_bills AS RESTRICTIVE FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.estimates e WHERE e.id = estimate_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.estimates e WHERE e.id = estimate_id AND public.cu_workspace_permission(e.owner_id, 'edit')));

CREATE POLICY cu_project_cost_finance ON public.project_cost_items AS RESTRICTIVE FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id));

CREATE OR REPLACE FUNCTION public.cu_bill_setting_allowed(setting_key text, writing boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN split_part(setting_key, ':', 1) IN ('estimate_bills','estimate_unlinked_bills','estimate_bills_dismissed')
  THEN EXISTS (SELECT 1 FROM public.estimates e WHERE e.id::text = split_part(setting_key, ':', 2) AND (NOT writing OR public.cu_workspace_permission(e.owner_id, 'edit')))
  ELSE true END;
$$;
CREATE POLICY cu_bill_settings_read ON public.app_settings AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.cu_bill_setting_allowed(key));
CREATE POLICY cu_bill_settings_insert ON public.app_settings AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.cu_bill_setting_allowed(key, true));
CREATE POLICY cu_bill_settings_update ON public.app_settings AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.cu_bill_setting_allowed(key, true)) WITH CHECK (public.cu_bill_setting_allowed(key, true));
CREATE POLICY cu_bill_settings_delete ON public.app_settings AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.cu_bill_setting_allowed(key, true));

REVOKE ALL ON FUNCTION public.cu_project_overviews(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cu_project_overviews(uuid) TO authenticated;

CREATE POLICY cu_bill_delete ON public.estimate_item_bills AS RESTRICTIVE FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.estimates e WHERE e.id = estimate_id AND public.cu_workspace_permission(e.owner_id, 'edit')));

CREATE POLICY cu_funding_visibility ON public.project_funding AS RESTRICTIVE FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.deals d WHERE d.id = deal_id));

CREATE POLICY cu_funding_draw_visibility ON public.funding_draws AS RESTRICTIVE FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.project_funding f WHERE f.id = funding_id));

CREATE POLICY cu_funding_loan_visibility ON public.funding_loans AS RESTRICTIVE FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.project_funding f WHERE f.id = funding_id));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['projects', 'schedules', 'schedule_tasks'] LOOP
    EXECUTE format('CREATE POLICY cu_edit_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.cu_workspace_permission(owner_id, ''edit''))', t);
    EXECUTE format('CREATE POLICY cu_edit_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.cu_workspace_permission(owner_id, ''edit'')) WITH CHECK (public.cu_workspace_permission(owner_id, ''edit''))', t);
    EXECUTE format('CREATE POLICY cu_edit_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.cu_workspace_permission(owner_id, ''edit''))', t);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.cu_workspace_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cu_workspace_permission(uuid, text) TO authenticated;

CREATE POLICY cu_schedule_task_finance_read ON public.schedule_tasks AS RESTRICTIVE FOR SELECT TO authenticated
USING ((amount IS NULL AND task_type::text <> 'draw_request') OR public.cu_workspace_permission(owner_id, 'deal_financials'));

CREATE OR REPLACE FUNCTION public.cu_bill_file_allowed(file_bucket text, file_name text, writing boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN file_bucket = 'deal-files' AND split_part(file_name, '/', 2) = 'bills'
    THEN CASE WHEN split_part(file_name, '/', 1) = 'general'
      THEN public.cu_workspace_permission(auth.uid(), 'deal_financials')
        AND (NOT writing OR public.cu_workspace_permission(auth.uid(), 'edit'))
      ELSE EXISTS (SELECT 1 FROM public.deals d WHERE d.id::text = split_part(file_name, '/', 1)
        AND (NOT writing OR public.cu_workspace_permission(d.owner_id, 'edit')))
      END
    ELSE true END;
$$;

CREATE POLICY cu_bill_file_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.cu_bill_file_allowed(bucket_id, name, false));
CREATE POLICY cu_bill_file_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.cu_bill_file_allowed(bucket_id, name, true));
CREATE POLICY cu_bill_file_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.cu_bill_file_allowed(bucket_id, name, true))
WITH CHECK (public.cu_bill_file_allowed(bucket_id, name, true));
CREATE POLICY cu_bill_file_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.cu_bill_file_allowed(bucket_id, name, true));