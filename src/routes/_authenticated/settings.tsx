import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search, ShieldCheck, UserCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/hooks/useSession";
import {
  listManagedAccounts,
  updateAccountRole,
  type ManagedAccount,
  type ManagedRole,
} from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Admin settings — TruCBT" },
      {
        name: "description",
        content: "Manage registered accounts and administrator roles across TruCBT.",
      },
      { property: "og:title", content: "Admin settings — TruCBT" },
      {
        property: "og:description",
        content: "Manage registered accounts and administrator roles across TruCBT.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminSettingsPage,
});

type RoleFilter = "all" | ManagedRole;

function AdminSettingsPage() {
  const { role, loading: sessionLoading, user } = useSession();
  const queryClient = useQueryClient();
  const fetchAccounts = useServerFn(listManagedAccounts);
  const saveRole = useServerFn(updateAccountRole);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [pendingChange, setPendingChange] = useState<{
    account: ManagedAccount;
    nextRole: ManagedRole;
  } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["managed-accounts"],
    enabled: role === "admin",
    queryFn: () => fetchAccounts({}),
  });

  const accounts = useMemo(() => data?.accounts ?? [], [data?.accounts]);

  const roleMutation = useMutation({
    mutationFn: async (input: { targetUserId: string; nextRole: ManagedRole }) =>
      saveRole({ data: input }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["managed-accounts"] });
      const label = pendingChange?.account.email ?? pendingChange?.account.fullName ?? "Account";
      toast.success(`${label} is now ${result.role === "admin" ? "an admin" : "a student"}.`);
      setPendingChange(null);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update account role.");
      setPendingChange(null);
    },
  });

  const adminCount = useMemo(
    () => accounts.filter((account) => account.role === "admin").length,
    [accounts],
  );
  const studentCount = Math.max(0, accounts.length - adminCount);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((account) => {
      if (roleFilter !== "all" && account.role !== roleFilter) return false;
      if (!q) return true;
      return (
        (account.fullName ?? "").toLowerCase().includes(q) ||
        (account.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, search]);

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-5 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="label-eyebrow">Admin settings</p>
            <h1 className="mt-2 font-serif text-3xl tracking-tight">Accounts &amp; roles</h1>
          </div>
          <Button asChild variant="outline">
            <Link to="/dashboard">Back to papers</Link>
          </Button>
        </div>

        {sessionLoading ? (
          <div className="panel mt-8 p-6 text-sm text-muted-foreground">Checking access…</div>
        ) : role !== "admin" ? (
          <div className="panel mt-8 p-6">
            <h2 className="font-serif text-xl tracking-tight">Admin access required</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Only administrator accounts can view registered accounts or change roles.
            </p>
            <Button asChild className="mt-5" variant="outline">
              <Link to="/dashboard">Return to dashboard</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="mt-7 grid gap-4 sm:grid-cols-3">
              <div className="panel min-w-0 p-5">
                <p className="label-eyebrow flex items-center gap-1.5">
                  <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  Total accounts
                </p>
                <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">
                  {accounts.length}
                </p>
              </div>
              <div className="panel min-w-0 p-5">
                <p className="label-eyebrow flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
                  Administrators
                </p>
                <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">{adminCount}</p>
              </div>
              <div className="panel min-w-0 p-5">
                <p className="label-eyebrow flex items-center gap-1.5">
                  <UserCheck className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  Students
                </p>
                <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">{studentCount}</p>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or email…"
                  aria-label="Search accounts by name or email"
                  className="pl-9"
                />
              </div>
              <div role="group" aria-label="Filter accounts by role" className="flex gap-1.5">
                {(
                  [
                    { key: "all", label: `All (${accounts.length})` },
                    { key: "admin", label: `Admins (${adminCount})` },
                    { key: "student", label: `Students (${studentCount})` },
                  ] as const
                ).map((tab) => (
                  <Button
                    key={tab.key}
                    type="button"
                    size="sm"
                    variant={roleFilter === tab.key ? "secondary" : "ghost"}
                    onClick={() => setRoleFilter(tab.key)}
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
            </div>

            {error ? (
              <div className="panel mt-5 p-6 text-sm text-destructive">
                {error instanceof Error ? error.message : "Could not load registered accounts."}
              </div>
            ) : isLoading ? (
              <div className="panel mt-5 p-6 text-sm text-muted-foreground">Loading accounts…</div>
            ) : filteredAccounts.length === 0 ? (
              <div className="panel mt-5 p-6 text-sm text-muted-foreground">
                No accounts match the current search or filter.
              </div>
            ) : (
              <div className="mt-5 space-y-2.5">
                {filteredAccounts.map((account) => {
                  const displayName = account.fullName?.trim() || account.email || "Unnamed user";
                  const joinedLabel = new Intl.DateTimeFormat("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }).format(new Date(account.createdAt));

                  return (
                    <div
                      key={account.id}
                      className="panel flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-medium">{displayName}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                              account.role === "admin"
                                ? "bg-accent-soft text-accent"
                                : "bg-secondary text-muted-foreground"
                            }`}
                          >
                            {account.role}
                          </span>
                          {account.isSelf ? (
                            <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                              You
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-xs text-muted-foreground">
                          {account.email ?? "No email"} · Joined {joinedLabel}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {account.isSelf ? (
                          <span className="font-mono text-xs text-muted-foreground">
                            Current session
                          </span>
                        ) : account.role === "student" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={roleMutation.isPending}
                            onClick={() => setPendingChange({ account, nextRole: "admin" })}
                          >
                            Promote to admin
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            disabled={roleMutation.isPending || adminCount <= 1}
                            title={
                              adminCount <= 1
                                ? "At least one admin must stay active"
                                : "Revert role back to student"
                            }
                            onClick={() => setPendingChange({ account, nextRole: "student" })}
                          >
                            Make student
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <AlertDialog
        open={Boolean(pendingChange)}
        onOpenChange={(open) => {
          if (!open && !roleMutation.isPending) setPendingChange(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingChange?.nextRole === "admin"
                ? "Promote account to admin?"
                : "Revert admin to student?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingChange?.nextRole === "admin"
                ? `${pendingChange.account.email ?? pendingChange.account.fullName ?? "This account"} will gain access to upload, review, publish, and delete papers, and manage user roles.`
                : `${pendingChange?.account.email ?? pendingChange?.account.fullName ?? "This account"} will lose administrator access and return to Student mode immediately on their next refresh.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={roleMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={roleMutation.isPending || !pendingChange}
              onClick={(e) => {
                e.preventDefault();
                if (!pendingChange) return;
                roleMutation.mutate({
                  targetUserId: pendingChange.account.id,
                  nextRole: pendingChange.nextRole,
                });
              }}
            >
              {roleMutation.isPending
                ? "Updating…"
                : pendingChange?.nextRole === "admin"
                  ? "Confirm promotion"
                  : "Make student"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
