import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Home,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Settings,
  Zap,
} from "lucide-react";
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

export function AppHeader({
  role,
  email,
}: {
  role: AppRole | null;
  email?: string | null | undefined;
}) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const onDashboard = pathname === "/dashboard";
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
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
        <Link
          to={onDashboard ? "/" : "/dashboard"}
          aria-label={onDashboard ? "Go to TruCBT home page" : "Go to TruCBT dashboard"}
          className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground sm:size-8">
            {onDashboard ? <Home className="size-4" aria-hidden="true" /> : "TC"}
          </span>
          <span className="min-w-0 leading-none">
            <span className="block whitespace-nowrap text-sm font-semibold tracking-tight">
              TruCBT
            </span>
            <span className="label-eyebrow hidden whitespace-nowrap sm:block">
              Examination portal
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <nav aria-label="Main navigation" className="flex items-center gap-0.5 sm:gap-1">
            {pathname !== "/library" ? (
              <Button
                variant="ghost"
                size="sm"
                className="px-1.5 text-xs sm:px-3 sm:text-sm"
                asChild
              >
                <Link to="/library">
                  <LibraryBig aria-hidden="true" className="hidden sm:block" />
                  Library
                </Link>
              </Button>
            ) : null}
            {pathname !== "/quick-test" ? (
              <Button
                variant="ghost"
                size="sm"
                className="hidden sm:inline-flex sm:px-3 sm:text-sm"
                asChild
              >
                <Link to="/quick-test">
                  <Zap aria-hidden="true" className="hidden sm:block" />
                  Quick test
                </Link>
              </Button>
            ) : null}
            {pathname !== "/dashboard" ? (
              <Button
                variant="ghost"
                size="sm"
                className="px-1.5 text-xs sm:px-3 sm:text-sm"
                asChild
              >
                <Link to="/dashboard">
                  <LayoutDashboard aria-hidden="true" className="hidden sm:block" />
                  Dashboard
                </Link>
              </Button>
            ) : null}
          </nav>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="px-2 sm:px-3"
                aria-label="Open account menu"
              >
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
              {pathname !== "/quick-test" ? (
                <>
                  <DropdownMenuItem asChild className="sm:hidden">
                    <Link to="/quick-test">
                      <Zap aria-hidden="true" />
                      Quick test
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="sm:hidden" />
                </>
              ) : null}
              {role === "admin" && pathname !== "/settings" ? (
                <>
                  <DropdownMenuItem asChild>
                    <Link to="/settings">
                      <Settings aria-hidden="true" />
                      Admin settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              ) : null}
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
