import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

export type ManagedRole = "admin" | "student";

export type ManagedAccount = {
  id: string;
  email: string | null;
  fullName: string | null;
  role: ManagedRole;
  createdAt: string;
  isSelf: boolean;
};

async function requireAdminContext(supabase: SupabaseClient<Database>, userId: string) {
  const { data: isAdmin, error } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (error || !isAdmin) {
    throw new Error("Only admin accounts can manage account roles.");
  }
}

/** Signed-in admin: list registered profiles and their effective role. */
export const listManagedAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ accounts: ManagedAccount[] }> => {
    await requireAdminContext(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: profiles, error: profilesErr }, { data: roles, error: rolesErr }] =
      await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("id, email, full_name, created_at")
          .order("created_at", { ascending: false }),
        supabaseAdmin.from("user_roles").select("user_id, role"),
      ]);

    if (profilesErr) throw profilesErr;
    if (rolesErr) throw rolesErr;

    const adminUserIds = new Set<string>();
    for (const row of roles ?? []) {
      if (row.role === "admin") adminUserIds.add(row.user_id);
    }

    return {
      accounts: (profiles ?? []).map((p) => ({
        id: p.id,
        email: p.email,
        fullName: p.full_name,
        role: adminUserIds.has(p.id) ? "admin" : "student",
        createdAt: p.created_at,
        isSelf: p.id === context.userId,
      })),
    };
  });

const updateRoleSchema = z.object({
  targetUserId: z.string().uuid(),
  nextRole: z.enum(["admin", "student"]),
});

/** Signed-in admin: promote a student to admin or revert an admin back to student. */
export const updateAccountRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => updateRoleSchema.parse(input))
  .handler(async ({ data, context }): Promise<{ targetUserId: string; role: ManagedRole }> => {
    await requireAdminContext(context.supabase, context.userId);
    if (data.targetUserId === context.userId && data.nextRole !== "admin") {
      throw new Error("You cannot remove your own admin access.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: targetProfile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("id", data.targetUserId)
      .maybeSingle();
    if (profileErr) throw profileErr;
    if (!targetProfile) throw new Error("Account not found.");

    if (data.nextRole === "student") {
      const { data: adminRows, error: adminsErr } = await supabaseAdmin
        .from("user_roles")
        .select("user_id")
        .eq("role", "admin");
      if (adminsErr) throw adminsErr;
      const otherAdmins = (adminRows ?? []).filter((r) => r.user_id !== data.targetUserId);
      if (otherAdmins.length === 0) {
        throw new Error("Keep at least one admin account active.");
      }
    }

    const { error: upsertErr } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: data.targetUserId, role: data.nextRole }, { onConflict: "user_id,role" });
    if (upsertErr) throw upsertErr;

    const { error: cleanupErr } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", data.targetUserId)
      .neq("role", data.nextRole);
    if (cleanupErr) throw cleanupErr;

    return { targetUserId: data.targetUserId, role: data.nextRole };
  });

/** Signed-in admin: list papers that already have attached original page scans. */
export const listPapersWithAttachedPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{ papers: Array<{ id: string; title: string; pageCount: number }> }> => {
      await requireAdminContext(context.supabase, context.userId);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const [{ data: paperRows, error: pErr }, { data: pageRows, error: pgErr }] =
        await Promise.all([
          supabaseAdmin
            .from("papers")
            .select("id, title")
            .order("created_at", { ascending: false }),
          supabaseAdmin.from("paper_pages").select("paper_id, page"),
        ]);
      if (pErr) throw pErr;
      if (pgErr) throw pgErr;

      const counts = new Map<string, number>();
      for (const r of pageRows ?? []) {
        counts.set(r.paper_id, (counts.get(r.paper_id) ?? 0) + 1);
      }

      return {
        papers: (paperRows ?? [])
          .map((p) => ({ id: p.id, title: p.title, pageCount: counts.get(p.id) ?? 0 }))
          .filter((p) => p.pageCount > 0),
      };
    },
  );

const copyPagesSchema = z.object({
  sourcePaperId: z.string().uuid(),
  targetPaperId: z.string().uuid(),
});

/** Signed-in admin: copy attached PDF page scans from one paper (e.g. multi-set PDF) to another. */
export const copyPaperPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => copyPagesSchema.parse(input))
  .handler(async ({ data, context }): Promise<{ copied: number }> => {
    await requireAdminContext(context.supabase, context.userId);
    if (data.sourcePaperId === data.targetPaperId) {
      throw new Error("Source and target papers must be different.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: pageNums, error: listErr } = await supabaseAdmin
      .from("paper_pages")
      .select("page")
      .eq("paper_id", data.sourcePaperId)
      .order("page", { ascending: true });
    if (listErr) throw listErr;

    const pages = (pageNums ?? []).map((r) => r.page);
    if (pages.length === 0) throw new Error("Source paper has no attached pages.");

    const { error: delErr } = await supabaseAdmin
      .from("paper_pages")
      .delete()
      .eq("paper_id", data.targetPaperId);
    if (delErr) throw delErr;

    for (let i = 0; i < pages.length; i += 8) {
      const slice = pages.slice(i, i + 8);
      const { data: batch, error: readErr } = await supabaseAdmin
        .from("paper_pages")
        .select("page, image")
        .eq("paper_id", data.sourcePaperId)
        .in("page", slice);
      if (readErr) throw readErr;
      if (batch && batch.length > 0) {
        const { error: insErr } = await supabaseAdmin
          .from("paper_pages")
          .insert(
            batch.map((r) => ({ paper_id: data.targetPaperId, page: r.page, image: r.image })),
          );
        if (insErr) throw insErr;
      }
    }

    return { copied: pages.length };
  });

const deletePagesSchema = z.object({
  paperId: z.string().uuid(),
  pages: z.array(z.number().int().min(1)).min(1),
});

/** Signed-in admin: remove selected original PDF pages (e.g. cover or answer key pages). */
export const deletePaperPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => deletePagesSchema.parse(input))
  .handler(async ({ data, context }): Promise<{ deleted: number }> => {
    await requireAdminContext(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const uniquePages = Array.from(new Set(data.pages));
    const { error } = await supabaseAdmin
      .from("paper_pages")
      .delete()
      .eq("paper_id", data.paperId)
      .in("page", uniquePages);
    if (error) throw error;

    return { deleted: uniquePages.length };
  });
