import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "student";

let cachedRole: { userId: string; role: AppRole | null } | null = null;

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AppRole | null>(cachedRole?.role ?? null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const loadRole = async (userId: string | undefined) => {
      if (!userId) {
        cachedRole = null;
        if (active) setRole(null);
        return;
      }
      if (cachedRole?.userId === userId && active) {
        setRole(cachedRole.role);
      }
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", userId);
      if (!active) return;
      const roles = (data ?? []).map((row) => row.role as AppRole);
      const nextRole: AppRole | null = roles.includes("admin")
        ? "admin"
        : roles.includes("student")
          ? "student"
          : null;
      cachedRole = { userId, role: nextRole };
      setRole(nextRole);
    };

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        setSession(data.session);
        await loadRole(data.session?.user.id);
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession?.user.id) {
        cachedRole = null;
      }
      void loadRole(nextSession?.user.id);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { session, role, loading, user: session?.user ?? null };
}
