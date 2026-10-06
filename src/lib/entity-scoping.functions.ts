import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getRoleCapabilities, type CompanyRole } from "@/lib/permissions";

export interface CompanyEntity {
  id: string;
  company_id: string;
  name: string;
  code: string;
  entity_type: "personal" | "fund" | "joint_venture" | "operations";
  created_at: string;
}

export const DEFAULT_PRIMARY_ENTITY = (companyId: string): CompanyEntity => ({
  id: `entity_main_${companyId}`,
  company_id: companyId,
  name: "Main Portfolio & Operations",
  code: "MAIN",
  entity_type: "operations",
  created_at: new Date().toISOString(),
});

function entityKey(companyId: string) {
  return `company_entities:${companyId}`;
}

/**
 * Lists all legal operating entities for a company (e.g. Personal Portfolio vs Fund I).
 */
export async function getCompanyEntitiesList(companyId: string): Promise<CompanyEntity[]> {
  const { data } = await (supabaseAdmin as any)
    .from("app_settings")
    .select("value")
    .eq("key", entityKey(companyId))
    .maybeSingle();

  if (!data?.value) {
    return [DEFAULT_PRIMARY_ENTITY(companyId)];
  }

  try {
    const list = JSON.parse(data.value) as CompanyEntity[];
    return list.length > 0 ? list : [DEFAULT_PRIMARY_ENTITY(companyId)];
  } catch {
    return [DEFAULT_PRIMARY_ENTITY(companyId)];
  }
}

/**
 * Server function to list entities for a company.
 */
export const listCompanyEntities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { companyId: string }) => data)
  .handler(async ({ data }) => {
    const entities = await getCompanyEntitiesList(data.companyId);
    return { entities };
  });

/**
 * Server function to create a new entity for a company.
 */
export const createCompanyEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    companyId: string;
    name: string;
    code: string;
    entityType?: "personal" | "fund" | "joint_venture" | "operations";
  }) => data)
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const existing = await getCompanyEntitiesList(data.companyId);

    const newEntity: CompanyEntity = {
      id: `entity_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      company_id: data.companyId,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      entity_type: data.entityType || "fund",
      created_at: new Date().toISOString(),
    };

    const updated = [...existing, newEntity];
    await (supabaseAdmin as any)
      .from("app_settings")
      .upsert(
        {
          key: entityKey(data.companyId),
          value: JSON.stringify(updated),
          description: `Operating entities for company ${data.companyId}`,
          updated_by: userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "key" }
      );

    return { ok: true, entity: newEntity };
  });

/**
 * Get user's role and allowed entity IDs.
 */
export async function getUserRoleAndEntityScope(
  userId: string,
  companyId: string
): Promise<{
  role: CompanyRole;
  isOwnerOrDeveloper: boolean;
  allowedEntityIds: string[];
}> {
  // Check if company owner
  const { data: comp } = await (supabaseAdmin as any)
    .from("companies")
    .select("owner_id")
    .eq("id", companyId)
    .maybeSingle();

  if (comp?.owner_id === userId) {
    return {
      role: "developer",
      isOwnerOrDeveloper: true,
      allowedEntityIds: ["*"], // Full portfolio access
    };
  }

  // Check company membership
  const { data: member } = await (supabaseAdmin as any)
    .from("company_members")
    .select("role, permissions")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (!member) {
    return {
      role: "limited",
      isOwnerOrDeveloper: false,
      allowedEntityIds: [],
    };
  }

  const role = (member.permissions?._industry_role || member.role || "member") as CompanyRole;
  const isOwnerOrDeveloper = role === "developer" || role === "super_admin" || role === "admin";

  const memberPermissions = member.permissions || {};
  const allowedEntityIds: string[] = isOwnerOrDeveloper
    ? ["*"]
    : Array.isArray(memberPermissions._allowed_entities)
    ? memberPermissions._allowed_entities
    : ["*"];

  return {
    role,
    isOwnerOrDeveloper,
    allowedEntityIds,
  };
}

/**
 * Strict Server-Side Project Access Verification Guard (Task X2).
 * Verifies that the user has permission to view the specified project.
 * If out-of-scope, access is refused rather than rendered.
 */
export const verifyProjectAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { projectId: string }) => data)
  .handler(async ({ data, context }) => {
    const userId = context.userId;

    // 1. Fetch project and its owner/company
    let { data: project } = await (supabaseAdmin as any)
      .from("projects")
      .select("id, name, owner_id")
      .eq("id", data.projectId)
      .maybeSingle();

    if (!project) {
      // Also check if data.projectId was passed as a deal_id
      const { data: deal } = await (supabaseAdmin as any)
        .from("deals")
        .select("id, project_id, owner_id")
        .eq("id", data.projectId)
        .maybeSingle();

      if (deal?.project_id) {
        const { data: linkedProj } = await (supabaseAdmin as any)
          .from("projects")
          .select("id, name, owner_id")
          .eq("id", deal.project_id)
          .maybeSingle();
        if (linkedProj) {
          project = linkedProj;
        }
      }
    }

    if (!project) {
      return { allowed: false, reason: "Project not found", status: 404 };
    }

    // Direct project owner always allowed
    if (project.owner_id === userId) {
      return { allowed: true, role: "developer" as CompanyRole, capabilities: getRoleCapabilities("developer") };
    }

    // Find user's company membership
    const { data: memberRows } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id, role, permissions")
      .eq("user_id", userId)
      .eq("status", "active");

    const matchingMember = memberRows?.[0] || null;
    if (!matchingMember) {
      // Check if user is company owner in companies table
      const { data: ownedCompanies } = await (supabaseAdmin as any)
        .from("companies")
        .select("id")
        .eq("owner_id", userId);

      if (ownedCompanies && ownedCompanies.length > 0) {
        return { allowed: true, role: "developer" as CompanyRole, capabilities: getRoleCapabilities("developer") };
      }

      return { allowed: false, reason: "Access denied: You do not have permissions for this project.", status: 403 };
    }

    const role = (matchingMember.permissions?._industry_role || matchingMember.role || "member") as CompanyRole;
    const permissions = matchingMember.permissions || {};
    const allowedEntities: string[] = permissions._allowed_entities || ["*"];

    // Check entity scope
    const { data: entitySetting } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", `project_entity:${project.id}`)
      .maybeSingle();

    const projectEntityId = entitySetting?.value || `entity_main_${matchingMember.company_id}`;
    if (!allowedEntities.includes("*") && !allowedEntities.includes(projectEntityId)) {
      return {
        allowed: false,
        reason: "Access denied: This project belongs to a separate fund/entity outside your assigned scope.",
        status: 403,
      };
    }

    const capabilities = getRoleCapabilities(role);

    return {
      allowed: true,
      role,
      capabilities,
      projectEntityId,
    };
  });
