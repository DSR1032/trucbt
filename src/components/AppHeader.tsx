import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import type { AppRole } from "@/hooks/useSession";

export function AppHeader({ role, email }: { role: AppRole | null; email?: string | null | undefined }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
        <Link to="/dashboard" className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground">
            QM
          </span>
          <span className="leading-none">
            <span className="block text-sm font-semibold tracking-tight">Quillmark</span>
            <span className="label-eyebrow">Examination portal</span>
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground sm:inline">{email}</span>
          {role ? (
            <span className="rounded-full bg-accent-soft px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-accent">
              {role}
            </span>
          ) : null}
          <Button variant="outline" size="sm" onClick={handleSignOut}>
            Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
