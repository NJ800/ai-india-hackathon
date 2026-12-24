"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "./api";
import { ProfileFields, type ProfileDraft } from "./profile-fields";

const inputClass = "h-11 rounded-lg bg-card px-3.5 text-base md:text-sm";

/**
 * Sign in, or create an account in two steps: the account (email, password),
 * then what you eat (diet, allergies, city, budget), which every order is
 * checked against. One submit at a time; errors keep what was typed.
 */
export function AuthForm({ demoAvailable = true }: { demoAvailable?: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [profile, setProfile] = useState<ProfileDraft>({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 500,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"form" | "demo" | null>(null);
  const [demoMissing, setDemoMissing] = useState(false);
  const stepTwo = useRef<HTMLHeadingElement>(null);

  const signupStep1 = mode === "signup" && step === 1;

  function done() {
    router.replace("/");
    router.refresh();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (signupStep1) {
      // The browser has already checked the email and the 8-character minimum.
      setStep(2);
      requestAnimationFrame(() => stepTwo.current?.focus());
      return;
    }
    setBusy("form");
    const r =
      mode === "login"
        ? await api("/api/auth/login", { method: "POST", body: { email, password } })
        : await api("/api/auth/signup", {
            method: "POST",
            body: { email, password, ...profile },
          });
    setBusy(null);
    if (!r.ok) {
      setError(
        r.error.code === "VALIDATION_ERROR"
          ? "Please check the fields (password: at least 8 characters)."
          : r.error.message,
      );
      return;
    }
    done();
  }

  async function tryDemo() {
    if (busy) return;
    setBusy("demo");
    setError(null);
    const r = await api("/api/auth/demo", { method: "POST", body: {} });
    setBusy(null);
    if (r.ok) return done();
    if (r.error.code === "DEMO_UNAVAILABLE") setDemoMissing(true);
    setError(r.error.message);
  }

  return (
    <form onSubmit={submit}>
      <Tabs
        className="gap-5"
        value={mode}
        onValueChange={(v) => {
          setMode(v as "login" | "signup");
          setStep(1);
          setError(null);
        }}
      >
        <TabsList className="h-11 w-full rounded-full p-1">
          <TabsTrigger value="login" className="rounded-full">
            Sign in
          </TabsTrigger>
          <TabsTrigger value="signup" className="rounded-full">
            Create account
          </TabsTrigger>
        </TabsList>
        {/* One panel for both tabs: the fields stay mounted, so what was typed is kept. */}
        <TabsContent value={mode} tabIndex={-1} className="space-y-5 text-base">
          {mode === "signup" && (
            <p className="num text-xs font-[650] tracking-wide text-muted-foreground uppercase">
              Step {step} of 2 · {step === 1 ? "Your account" : "What you eat"}
            </p>
          )}

          {/* Step 1 fields stay mounted (hidden) on step 2 so the password manager and the
          submit still see them. */}
          <div className={mode === "signup" && step === 2 ? "hidden" : "space-y-5"}>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                className={inputClass}
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  className={`${inputClass} pr-16`}
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-controls="password"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute inset-y-0 right-0 flex min-w-14 items-center justify-center rounded-r-lg px-3 text-xs font-[650] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {mode === "signup" && (
                <p className="text-xs text-muted-foreground">At least 8 characters.</p>
              )}
            </div>
          </div>

          {mode === "signup" && step === 2 && (
            <div className="space-y-3">
              <h2
                ref={stepTwo}
                tabIndex={-1}
                className="font-heading text-lg font-[700] outline-none"
              >
                What you eat
              </h2>
              <p className="text-sm text-muted-foreground">
                Your diet, allergens and budget are checked on every order, by this site and by
                Genie.
              </p>
              <ProfileFields value={profile} onChange={setProfile} idPrefix="signup" />
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button
            type="submit"
            disabled={busy !== null}
            size="pill-lg"
            className="h-12 w-full bg-action text-action-ink hover:bg-action/90"
          >
            {busy === "form"
              ? "Please wait…"
              : mode === "login"
                ? "Sign in"
                : step === 1
                  ? "Continue"
                  : "Create account"}
          </Button>
          {mode === "signup" && step === 2 && (
            <Button
              type="button"
              variant="ghost"
              size="pill"
              className="h-11 w-full"
              onClick={() => setStep(1)}
              disabled={busy !== null}
            >
              Back
            </Button>
          )}
          {mode === "login" && demoAvailable && !demoMissing && (
            <Button
              type="button"
              variant="outline"
              size="pill"
              className="h-11 w-full"
              onClick={() => void tryDemo()}
              disabled={busy !== null}
              data-testid="try-demo"
            >
              {busy === "demo" ? "Signing in…" : "Try the demo"}
            </Button>
          )}
        </TabsContent>
      </Tabs>
    </form>
  );
}
