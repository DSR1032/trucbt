import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Quillmark" },
      { name: "description", content: "Sign in or create a Quillmark admin or student account." },
      { property: "og:title", content: "Sign in — Quillmark" },
      { property: "og:description", content: "Sign in or create a Quillmark admin or student account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<"student" | "admin">("student");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard", replace: true });
    });
  }, [navigate]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName, role },
          },
        });
        if (error) throw error;
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) {
          toast.success("Account created. Check your email to confirm, then sign in.");
          setMode("signin");
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      navigate({ to: "/dashboard", replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error("Google sign-in failed. Try email instead.");
      return;
    }
    if (result.redirected) return;
    navigate({ to: "/dashboard", replace: true });
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[1.1fr_1fr]">
      <div className="hidden flex-col justify-between border-r border-border p-12 lg:flex">
        <p className="label-eyebrow">Quillmark examination portal</p>
        <div>
          <h1 className="max-w-[18ch] font-serif text-5xl leading-[1.05] tracking-tight">
            The quiet room, ready for you.
          </h1>
          <p className="mt-5 max-w-[46ch] text-muted-foreground">
            Admins upload and review papers. Students sit them under a countdown. Every answer is saved
            as you go.
          </p>
        </div>
        <p className="font-mono text-xs text-muted-foreground">Encrypted session · Role-based access</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={handleSubmit} className="panel w-full max-w-sm p-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              {mode === "signin" ? "Sign in" : "Create an account"}
            </h2>
            <button
              type="button"
              className="text-xs text-accent hover:underline"
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
            >
              {mode === "signin" ? "Need an account?" : "Have an account?"}
            </button>
          </div>

          {mode === "signup" ? (
            <div className="mt-5 space-y-1.5">
              <Label htmlFor="fullName" className="text-xs text-muted-foreground">
                Full name
              </Label>
              <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
          ) : null}

          <div className="mt-4 space-y-1.5">
            <Label htmlFor="email" className="text-xs text-muted-foreground">
              Email
            </Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="mt-4 space-y-1.5">
            <Label htmlFor="password" className="text-xs text-muted-foreground">
              Password
            </Label>
            <Input
              id="password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {mode === "signup" ? (
            <div className="mt-4">
              <span className="text-xs text-muted-foreground">I am a</span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(["student", "admin"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setRole(option)}
                    className={
                      role === option
                        ? "rounded-md bg-accent px-3 py-2 text-sm font-medium capitalize text-accent-foreground"
                        : "rounded-md border border-border px-3 py-2 text-sm capitalize text-muted-foreground"
                    }
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <Button type="submit" className="mt-6 w-full" disabled={busy}>
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
          </Button>

          <div className="mt-4 flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>

          <Button type="button" variant="outline" className="mt-4 w-full" onClick={handleGoogle}>
            Continue with Google
          </Button>
        </form>
      </div>
    </div>
  );
}
