import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import fs from "fs";
import path from "path";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  type CompanyRole,
  type PermissionMap,
  ROLE_LABEL,
  ROLE_DESC,
  ROLE_PRESET,
} from "@/lib/permissions";
import { sendEmail } from "@/lib/email.service";

// Helper to map 8 platform industry roles to standard Postgres company_role enum
export function toDbRole(role: CompanyRole): "super_admin" | "admin" | "member" | "limited" {
  if (role === "developer" || role === "admin") return "admin";
  if (role === "gc" || role === "member") return "member";
  if (role === "capital" || role === "owner" || role === "limited") return "limited";
  if (role === "super_admin") return "super_admin";
  return "member";
}

// Helper to resolve company for user securely
async function resolveCompanyForUser(userId: string, requestedCompanyId?: string) {
  if (requestedCompanyId) {
    const { data: owned } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, name, owner_id")
      .eq("id", requestedCompanyId)
      .eq("owner_id", userId)
      .maybeSingle();
    if (owned?.id) return owned;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id")
      .eq("company_id", requestedCompanyId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
    if (member?.company_id) {
      const { data: memberComp } = await (supabaseAdmin as any)
        .from("companies")
        .select("id, name, owner_id")
        .eq("id", requestedCompanyId)
        .maybeSingle();
      if (memberComp?.id) return memberComp;
    }
  }

  // 1. Check active company memberships for current user (team member takes priority)
  const { data: memberRows } = await (supabaseAdmin as any)
    .from("company_members")
    .select("company_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1);

  if (memberRows?.[0]?.company_id) {
    const { data: memberComp } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, name, owner_id")
      .eq("id", memberRows[0].company_id)
      .maybeSingle();
    if (memberComp?.id) return memberComp;
  }

  // 2. Check companies owned by current user
  const { data: ownedList } = await (supabaseAdmin as any)
    .from("companies")
    .select("id, name, owner_id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (ownedList?.[0]?.id) return ownedList[0];

  // 3. Auto-initialize user's own company so they NEVER see or leak another company's data
  const { data: userProfile } = await (supabaseAdmin as any)
    .from("profiles")
    .select("company, full_name, display_name")
    .eq("id", userId)
    .maybeSingle();

  const defaultName =
    userProfile?.company?.trim() ||
    (userProfile?.full_name ? `${userProfile.full_name}'s Company` : "My Company");

  const { data: created, error: createErr } = await (supabaseAdmin as any)
    .from("companies")
    .insert({ owner_id: userId, name: defaultName, work_days: [1, 2, 3, 4, 5] })
    .select("id, name, owner_id")
    .single();

  if (createErr || !created?.id) {
    console.error("[resolveCompanyForUser] Error creating company for user:", createErr);
    return null;
  }

  return created;
}

// 1. Get Team Context
const GetTeamContextInput = z.object({
  companyId: z.string().uuid().optional(),
});

export const getTeamContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GetTeamContextInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const company = await resolveCompanyForUser(userId, data.companyId);
    if (!company?.id) {
      throw new Error("No company found for this user.");
    }

    // Get owner details
    const { data: ownerUser } = await (supabaseAdmin as any).auth.admin.getUserById(company.owner_id);
    const ownerEmail = ownerUser?.user?.email || "";

    const { data: ownerProfile } = await (supabaseAdmin as any)
      .from("profiles")
      .select("full_name, display_name")
      .eq("id", company.owner_id)
      .maybeSingle();

    const ownerName = ownerProfile?.full_name || ownerProfile?.display_name || ownerEmail.split("@")[0] || "Account Owner";

    // Query members
    const { data: members, error: mErr } = await (supabaseAdmin as any)
      .from("company_members")
      .select("*")
      .eq("company_id", company.id)
      .order("invited_at", { ascending: false });

    if (mErr) throw new Error(mErr.message);

    const memberList = (members ?? []).map((m: any) => ({
      ...m,
      role: (m.permissions?._industry_role || m.role) as CompanyRole,
      display_name: m.permissions?.display_name || m.display_name || m.email.split("@")[0],
    }));

    const pendingCount = memberList.filter((m: any) => m.status === "pending").length;
    const activeCount = memberList.filter((m: any) => m.status === "active").length + 1; // +1 for owner

    return {
      company,
      owner: {
        userId: company.owner_id,
        email: ownerEmail,
        name: ownerName,
        role: "super_admin" as CompanyRole,
      },
      isOwner: company.owner_id === userId,
      members: memberList,
      counts: {
        people: activeCount + pendingCount,
        active: activeCount,
        pending: pendingCount,
      },
    };
  });

// 2. Invite Team Member
const InviteMemberInput = z.object({
  companyId: z.string().uuid(),
  email: z.string().email(),
  role: z.enum([
    "developer",
    "gc",
    "capital",
    "owner",
    "super_admin",
    "admin",
    "member",
    "limited",
  ] as const),
  displayName: z.string().optional(),
  message: z.string().optional(),
  origin: z.string().optional(),
  allowedEntities: z.array(z.string()).optional(),
});

export const inviteTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => InviteMemberInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const company = await resolveCompanyForUser(userId, data.companyId);
    if (!company?.id) throw new Error("Company not found.");

    const email = data.email.trim().toLowerCase();

    // Check if inviting owner email
    const { data: ownerUser } = await (supabaseAdmin as any).auth.admin.getUserById(company.owner_id);
    if (ownerUser?.user?.email?.toLowerCase() === email) {
      throw new Error("This email is already the account owner.");
    }

    // Check if already an active member
    const { data: existingActive } = await (supabaseAdmin as any)
      .from("company_members")
      .select("id, status")
      .eq("company_id", company.id)
      .eq("email", email)
      .maybeSingle();

    if (existingActive && existingActive.status === "active") {
      throw new Error("This user is already an active member of your team.");
    }

    // Get inviter info
    const { data: inviterUser } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
    const inviterEmail = inviterUser?.user?.email || "";
    const { data: inviterProfile } = await (supabaseAdmin as any)
      .from("profiles")
      .select("full_name, display_name")
      .eq("id", userId)
      .maybeSingle();
    const inviterName = inviterProfile?.full_name || inviterProfile?.display_name || inviterEmail.split("@")[0] || "A team member";

    // Generate secure token
    const token = `${crypto.randomUUID()}-${crypto.randomUUID()}`.replace(/-/g, "");
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(); // 14 days

    // Store custom display_name, token, exact industry role, and entity scope in permissions JSON
    const permissionsPayload = {
      ...(ROLE_PRESET[data.role] || {}),
      display_name: data.displayName?.trim() || null,
      _invite_token: token,
      _allowed_entities: data.allowedEntities && data.allowedEntities.length > 0 ? data.allowedEntities : ["*"],
      _industry_role: data.role,
    };

    const dbRole = toDbRole(data.role);
    let memberId = existingActive?.id;

    if (memberId) {
      const { error: uErr } = await (supabaseAdmin as any)
        .from("company_members")
        .update({
          role: dbRole,
          status: "pending",
          invited_by: userId,
          invited_at: new Date().toISOString(),
          permissions: permissionsPayload,
        })
        .eq("id", memberId);
      if (uErr) throw new Error(uErr.message);
    } else {
      const { data: created, error: cErr } = await (supabaseAdmin as any)
        .from("company_members")
        .insert({
          company_id: company.id,
          email,
          role: dbRole,
          status: "pending",
          invited_by: userId,
          permissions: permissionsPayload,
        })
        .select("id")
        .single();
      if (cErr) throw new Error(cErr.message);
      memberId = created.id;
    }

    // Store token payload in app_settings
    const invitePayload = {
      token,
      memberId,
      companyId: company.id,
      companyName: company.name || "BuildOS Builder",
      email,
      role: data.role,
      roleLabel: ROLE_LABEL[data.role],
      inviterName,
      inviterEmail,
      message: data.message || "",
      createdAt: new Date().toISOString(),
      expiresAt,
    };

    try {
      await (supabaseAdmin as any)
        .from("app_settings")
        .insert({
          key: `team_invite_${token}`,
          value: JSON.stringify(invitePayload),
          description: `Invitation for ${email} to ${company.name}`,
          updated_by: userId,
        });
    } catch (saveErr) {
      console.warn("[inviteTeamMember] Could not write invite token to app_settings:", saveErr);
    }

    // Determine host origin for invite link dynamically
    const rawHost = data.origin || process.env.VITE_SITE_URL || process.env.SITE_URL || "http://localhost:5173";
    const host = rawHost.replace(/\/+$/, "");
    const inviteUrl = `${host}/accept-invite?token=${token}`;

    let emailSent = false;
    let emailError: string | null = null;

    // 1. Send branded email via Resend or Nodemailer fallback
    try {
      const logoAttachments: any[] = [];
      let hasLogo = false;
      try {
        const logoPath = path.join(process.cwd(), "public", "buildos-logo.png");
        if (fs.existsSync(logoPath)) {
          logoAttachments.push({
            filename: "buildos-logo.png",
            content: fs.readFileSync(logoPath),
            contentType: "image/png",
            cid: "buildos-brand-logo",
            disposition: "inline",
          });
          hasLogo = true;
        }
      } catch (err) {
        console.warn("[inviteTeamMember] Could not read buildos-logo.png:", err);
      }

      const emailHtml = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 32px 24px; color: #181a22; background-color: #ffffff; border: 1px solid #e1e3eb; border-radius: 12px; box-shadow: 0 4px 16px rgba(0,0,0,0.04);">
            <!-- Brand Header -->
            <div style="border-bottom: 2px solid #28306e; padding-bottom: 20px; margin-bottom: 24px;">
              <table cellpadding="0" cellspacing="0" border="0" style="width: 100%;">
                <tr>
                  <td style="vertical-align: middle;">
                    ${
                      hasLogo
                        ? `<img src="cid:buildos-brand-logo" alt="BuildOS" height="34" style="height: 34px; max-height: 34px; width: auto; display: block; border: 0;" />`
                        : `<table cellpadding="0" cellspacing="0" border="0">
                            <tr>
                              <td style="background-color: #28306e; border-radius: 8px; width: 38px; height: 38px; text-align: center; vertical-align: middle;">
                                <span style="color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 20px; font-weight: 800;">B</span>
                              </td>
                              <td style="padding-left: 12px; vertical-align: middle;">
                                <span style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 22px; font-weight: 800; color: #28306e; letter-spacing: -0.02em;">BUILDOS</span>
                              </td>
                            </tr>
                          </table>`
                    }
                  </td>
                  <td style="text-align: right; vertical-align: middle;">
                    <span style="display: inline-block; background-color: #f0f3ff; border: 1px solid #d4ddf7; border-radius: 6px; padding: 5px 12px; font-size: 11px; font-weight: 700; color: #28306e; text-transform: uppercase; letter-spacing: 0.05em;">
                      Team Invitation
                    </span>
                  </td>
                </tr>
              </table>
            </div>

            <!-- Main Greeting -->
            <h2 style="font-size: 20px; color: #181a22; margin: 0 0 12px; font-weight: 700; letter-spacing: -0.01em;">
              Join ${company.name} on BuildOS
            </h2>
            
            <p style="font-size: 15px; line-height: 1.6; color: #374151; margin-bottom: 20px;">
              <strong>${inviterName}</strong> has invited you to join the <strong>${company.name}</strong> workspace as <strong>${ROLE_LABEL[data.role]}</strong>.
            </p>

            ${
              data.message
                ? `<div style="background-color: #f8fafc; border-left: 4px solid #28306e; padding: 14px 18px; margin-bottom: 24px; font-size: 14px; line-height: 1.5; color: #334155; border-radius: 0 8px 8px 0;">
                    "${data.message}"
                  </div>`
                : ""
            }

            <!-- Role Summary Box -->
            <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px 18px; margin-bottom: 28px;">
              <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 2px;">
                Assigned Role
              </div>
              <div style="font-size: 16px; font-weight: 700; color: #111827;">
                ${ROLE_LABEL[data.role]}
              </div>
            </div>

            <!-- Call to Action Button -->
            <div style="text-align: center; margin: 32px 0;">
              <a href="${inviteUrl}" style="display: inline-block; background-color: #28306e; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 700; font-size: 15px; letter-spacing: 0.01em; box-shadow: 0 2px 8px rgba(40,48,110,0.25);">
                Accept Invitation &amp; Join Team
              </a>
            </div>

            <!-- Direct URL fallback -->
            <p style="font-size: 12px; line-height: 1.6; color: #6b7280; margin-top: 24px; word-break: break-all;">
              Or copy and paste this link into your browser:<br/>
              <a href="${inviteUrl}" style="color: #28306e; text-decoration: underline;">${inviteUrl}</a>
            </p>

            <!-- Footer Note -->
            <div style="border-top: 1px solid #e1e3eb; margin-top: 28px; padding-top: 16px; font-size: 11px; color: #9ca3af; line-height: 1.5;">
              This invitation was sent to <strong>${email}</strong> by ${company.name}. If you were not expecting this invitation, you can safely ignore this email.
            </div>
          </div>
        `;

      const mailRes = await sendEmail({
        to: email,
        subject: `${inviterName} invited you to join ${company.name} on BuildOS`,
        html: emailHtml,
        attachments: logoAttachments.length > 0 ? logoAttachments : undefined,
      });

      if (mailRes.success) {
        emailSent = true;
      } else {
        emailError = mailRes.error || "Email delivery failed";
      }
    } catch (err: any) {
      emailError = err?.message || String(err);
      console.warn("[inviteTeamMember] Email error:", emailError);
    }

    return {
      success: true,
      memberId,
      inviteLink: inviteUrl,
      emailSent,
      emailError,
    };
  });

// 3. Resend Team Invite
const ResendInviteInput = z.object({
  memberId: z.string().uuid(),
  origin: z.string().optional(),
});

export const resendTeamInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ResendInviteInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;

    const { data: member, error: mErr } = await (supabaseAdmin as any)
      .from("company_members")
      .select("*")
      .eq("id", data.memberId)
      .single();

    if (mErr || !member) throw new Error("Member not found.");

    const company = await resolveCompanyForUser(userId, member.company_id);
    if (!company?.id) throw new Error("Company not found.");

    // Call inviteTeamMember with member data
    const res = await (inviteTeamMember as any)({
      data: {
        companyId: company.id,
        email: member.email,
        role: member.role,
        displayName: member.permissions?.display_name || undefined,
        origin: data.origin,
      },
    });

    return res;
  });

// 4. Revoke Team Invite
const RevokeInviteInput = z.object({
  memberId: z.string().uuid(),
});

export const revokeTeamInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => RevokeInviteInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id, email, status, permissions")
      .eq("id", data.memberId)
      .single();

    if (!member) throw new Error("Invite record not found.");

    const company = await resolveCompanyForUser(userId, member.company_id);
    if (!company?.id) throw new Error("Permission denied.");

    // Delete member row
    const { error: dErr } = await (supabaseAdmin as any)
      .from("company_members")
      .delete()
      .eq("id", data.memberId);

    if (dErr) throw new Error(dErr.message);

    // Clean up app_settings invite token if present
    const token = member.permissions?._invite_token;
    if (token) {
      try {
        await (supabaseAdmin as any)
          .from("app_settings")
          .delete()
          .eq("key", `team_invite_${token}`);
      } catch {
        // ignore
      }
    }

    return { success: true };
  });

// 5. Update Member Role & Permissions
const UpdateRoleInput = z.object({
  memberId: z.string().uuid(),
  role: z.enum([
    "developer",
    "gc",
    "capital",
    "owner",
    "super_admin",
    "admin",
    "member",
    "limited",
  ] as const),
  displayName: z.string().optional(),
  permissions: z.record(z.boolean()).optional(),
  allowedEntities: z.array(z.string()).optional(),
});

export const updateTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => UpdateRoleInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id, user_id, permissions")
      .eq("id", data.memberId)
      .single();

    if (!member) throw new Error("Member not found.");

    const company = await resolveCompanyForUser(userId, member.company_id);
    if (!company?.id) throw new Error("Permission denied.");

    const dbRole = toDbRole(data.role);
    const updatedPermissions = {
      ...(member.permissions || {}),
      ...(data.permissions || {}),
      ...(data.displayName !== undefined ? { display_name: data.displayName.trim() || null } : {}),
      ...(data.allowedEntities !== undefined ? { _allowed_entities: data.allowedEntities } : {}),
      _industry_role: data.role,
    };

    const payload: any = {
      role: dbRole,
      permissions: updatedPermissions,
      updated_at: new Date().toISOString(),
    };

    const { error } = await (supabaseAdmin as any)
      .from("company_members")
      .update(payload)
      .eq("id", data.memberId);

    if (error) throw new Error(error.message);

    return { success: true };
  });

// 6. Update Member Status (Active / Disabled)
const UpdateStatusInput = z.object({
  memberId: z.string().uuid(),
  status: z.enum(["active", "disabled"] as const),
});

export const updateMemberStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => UpdateStatusInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id, user_id")
      .eq("id", data.memberId)
      .single();

    if (!member) throw new Error("Member not found.");

    const company = await resolveCompanyForUser(userId, member.company_id);
    if (!company?.id) throw new Error("Permission denied.");

    if (member.user_id === company.owner_id) {
      throw new Error("Cannot pause access for the account owner.");
    }

    const { error } = await (supabaseAdmin as any)
      .from("company_members")
      .update({
        status: data.status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.memberId);

    if (error) throw new Error(error.message);

    return { success: true };
  });

// 7. Remove Team Member
const RemoveMemberInput = z.object({
  memberId: z.string().uuid(),
});

export const removeTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => RemoveMemberInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id, user_id, permissions")
      .eq("id", data.memberId)
      .single();

    if (!member) throw new Error("Member not found.");

    const company = await resolveCompanyForUser(userId, member.company_id);
    if (!company?.id) throw new Error("Permission denied.");

    if (member.user_id === company.owner_id) {
      throw new Error("Cannot remove the account owner.");
    }

    const { error } = await (supabaseAdmin as any)
      .from("company_members")
      .delete()
      .eq("id", data.memberId);

    if (error) throw new Error(error.message);

    return { success: true };
  });

// 8. Get Invite Details by Token (Public)
const GetInviteInput = z.object({
  token: z.string().min(1),
});

export const getInviteDetails = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => GetInviteInput.parse(input))
  .handler(async ({ data }) => {
    const token = data.token.trim();

    // Look up in app_settings
    let inviteData: any = null;
    try {
      const { data: setting } = await (supabaseAdmin as any)
        .from("app_settings")
        .select("value")
        .eq("key", `team_invite_${token}`)
        .maybeSingle();

      if (setting?.value) {
        inviteData = JSON.parse(setting.value);
      }
    } catch {
      // ignore
    }

    // If not found in app_settings, look up member with this token in permissions
    if (!inviteData) {
      const { data: member } = await (supabaseAdmin as any)
        .from("company_members")
        .select("id, company_id, email, role, permissions, status")
        .contains("permissions", { _invite_token: token })
        .maybeSingle();

      if (member) {
        const { data: comp } = await (supabaseAdmin as any)
          .from("companies")
          .select("id, name")
          .eq("id", member.company_id)
          .single();

        inviteData = {
          token,
          memberId: member.id,
          companyId: member.company_id,
          companyName: comp?.name || "BuildOS Builder",
          email: member.email,
          role: member.role,
          roleLabel: ROLE_LABEL[member.role as CompanyRole] || member.role,
          status: member.status,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 14 * 86400000).toISOString(),
        };
      }
    }

    if (!inviteData) {
      return { valid: false, error: "This invitation link is invalid or has expired." };
    }

    // Check expiration
    if (inviteData.expiresAt && new Date(inviteData.expiresAt).getTime() < Date.now()) {
      return { valid: false, error: "This invitation link has expired. Please ask the administrator to resend." };
    }

    // Check if already claimed
    const { data: currentMember } = await (supabaseAdmin as any)
      .from("company_members")
      .select("id, status, user_id")
      .eq("id", inviteData.memberId)
      .maybeSingle();

    if (currentMember?.status === "active") {
      return {
        valid: false,
        alreadyAccepted: true,
        companyName: inviteData.companyName,
        email: inviteData.email,
        error: "This invitation has already been accepted.",
      };
    }

    let userExists = false;
    try {
      const { data: userList } = await (supabaseAdmin as any).auth.admin.listUsers();
      const existingUser = userList?.users?.find(
        (u: any) => u.email?.toLowerCase() === inviteData.email?.toLowerCase()
      );
      userExists = !!(existingUser && (existingUser.email_confirmed_at || existingUser.confirmed_at));
    } catch {}

    return {
      valid: true,
      token,
      memberId: inviteData.memberId,
      companyId: inviteData.companyId,
      companyName: inviteData.companyName,
      email: inviteData.email,
      role: inviteData.role,
      roleLabel: inviteData.roleLabel || ROLE_LABEL[inviteData.role as CompanyRole] || inviteData.role,
      inviterName: inviteData.inviterName || "A team member",
      message: inviteData.message || "",
      userExists,
    };
  });

// 9. Accept Team Invite
const AcceptInviteInput = z.object({
  token: z.string().min(1),
  userId: z.string().uuid().optional(),
  fullName: z.string().optional(),
});

export const acceptTeamInvite = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => AcceptInviteInput.parse(input))
  .handler(async ({ data }) => {
    const details = await (getInviteDetails as any)({ data: { token: data.token } });
    if (!details.valid) {
      throw new Error(details.error || "Invalid invitation token.");
    }

    const email = details.email.toLowerCase();

    // Resolve which user is accepting
    let targetUserId = data.userId;

    if (!targetUserId) {
      // Find auth user by email
      const { data: userRecord } = await (supabaseAdmin as any).auth.admin.listUsers();
      const match = userRecord?.users?.find((u: any) => u.email?.toLowerCase() === email);
      if (match) targetUserId = match.id;
    }

    if (!targetUserId) {
      throw new Error("Could not link user account. Please ensure your account is registered.");
    }

    // Get current member to preserve existing permissions
    let curMember: any = null;
    if (details.memberId) {
      const { data: m } = await (supabaseAdmin as any)
        .from("company_members")
        .select("id, permissions")
        .eq("id", details.memberId)
        .maybeSingle();
      curMember = m;
    }

    if (!curMember) {
      const { data: m } = await (supabaseAdmin as any)
        .from("company_members")
        .select("id, permissions")
        .eq("company_id", details.companyId)
        .eq("email", email)
        .maybeSingle();
      curMember = m;
    }

    const updatedPermissions = {
      ...(curMember?.permissions || {}),
      display_name: data.fullName || details.email.split("@")[0],
    };

    // Update company_members to active
    let uQuery = (supabaseAdmin as any).from("company_members").update({
      user_id: targetUserId,
      status: "active",
      joined_at: new Date().toISOString(),
      permissions: updatedPermissions,
    });

    if (curMember?.id) {
      uQuery = uQuery.eq("id", curMember.id);
    } else {
      uQuery = uQuery.eq("company_id", details.companyId).eq("email", email);
    }

    const { error: uErr } = await uQuery;
    if (uErr) throw new Error(uErr.message);

    // Derive platform user role & type from the invited role so RoleGate is completely bypassed
    const effectiveIndustryRole = (curMember?.permissions?._industry_role || details.role || "member").toLowerCase();
    const mappedUserRole = effectiveIndustryRole === "owner" ? "homeowner" : "pro";
    const mappedUserType =
      effectiveIndustryRole === "gc"
        ? "builder_gc"
        : effectiveIndustryRole === "capital"
        ? "investor"
        : effectiveIndustryRole === "owner"
        ? "landowner"
        : "developer";

    // Update profile onboarding status and mark role confirmed
    try {
      await (supabaseAdmin as any)
        .from("profiles")
        .update({
          company: details.companyName,
          onboarding_completed: true,
          role_confirmed: true,
          user_role: mappedUserRole,
          user_type: mappedUserType,
          full_name: data.fullName || undefined,
          display_name: data.fullName || undefined,
        })
        .eq("id", targetUserId);
    } catch {
      // ignore
    }

    // Clean up invite token in app_settings
    try {
      await (supabaseAdmin as any)
        .from("app_settings")
        .delete()
        .eq("key", `team_invite_${data.token}`);
    } catch {
      // ignore
    }

    return {
      success: true,
      companyId: details.companyId,
      companyName: details.companyName,
      role: details.role,
    };
  });

// 10. Setup Invite Account (Create or Update password for invited member)
const SetupInviteAccountInput = z.object({
  token: z.string().min(1),
  password: z.string().min(6),
  fullName: z.string().optional(),
});

export const setupInviteAccount = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => SetupInviteAccountInput.parse(input))
  .handler(async ({ data }) => {
    const details = await (getInviteDetails as any)({ data: { token: data.token } });
    if (!details.valid) {
      throw new Error(details.error || "Invalid invitation token.");
    }

    const email = details.email.toLowerCase();

    // Check if user already exists in auth.users
    const { data: userList } = await (supabaseAdmin as any).auth.admin.listUsers();
    const existingUser = userList?.users?.find((u: any) => u.email?.toLowerCase() === email);

    let userId: string;

    if (existingUser) {
      // If user exists and is already confirmed, prompt them to sign in
      if (existingUser.email_confirmed_at || existingUser.confirmed_at) {
        return { needSignIn: true, email };
      }

      // If user exists but is an unconfirmed/invite stub, set their password and confirm them directly
      const { data: updated, error: updateErr } = await (supabaseAdmin as any).auth.admin.updateUserById(
        existingUser.id,
        {
          password: data.password,
          email_confirm: true,
          user_metadata: {
            ...(existingUser.user_metadata || {}),
            full_name: data.fullName || existingUser.user_metadata?.full_name,
          },
        }
      );
      if (updateErr) throw new Error(updateErr.message);
      userId = updated.user.id;
    } else {
      // User does not exist at all in auth.users -> create them confirmed
      const { data: created, error: createErr } = await (supabaseAdmin as any).auth.admin.createUser({
        email,
        password: data.password,
        email_confirm: true,
        user_metadata: {
          full_name: data.fullName,
        },
      });
      if (createErr) throw new Error(createErr.message);
      userId = created.user.id;
    }

    return { success: true, userId, email };
  });
