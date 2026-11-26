import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, LayoutDashboard, LibraryBig, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AppRole } from "@/hooks/useSession";

export function AppHeader({ role, email }: { role: AppRole | null; email?: string | null | undefined }) {
  const pathname = useLocation({ select: (location) => location.pathname });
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
            TC
          </span>
          <span className="leading-none">
            <span className="block text-sm font-semibold tracking-tight">TruCBT</span>
            <span className="label-eyebrow">Examination portal</span>
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <nav aria-label="Main navigation" className="flex items-center gap-1">
            <Button variant={pathname === "/library" ? "secondary" : "ghost"} size="sm" asChild>
              <Link to="/library">
                <LibraryBig aria-hidden="true" />
                Library
              </Link>
            </Button>
            {pathname !== "/dashboard" ? (
              <Button variant="ghost" size="sm" asChild>
                <Link to="/dashboard">
                  <LayoutDashboard aria-hidden="true" />
                  Dashboard
                </Link>
              </Button>
            ) : null}
          </nav>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label="Open account menu">
                <span className="font-mono text-[11px] uppercase tracking-wider">
                  {role ?? "Account"}
                </span>
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="truncate" title={email ?? undefined}>
                {email ?? "Signed in"}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void handleSignOut()}>
                <LogOut aria-hidden="true" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
