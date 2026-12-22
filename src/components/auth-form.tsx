"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "./api";
import { ProfileFields, type ProfileDraft } from "./profile-fields";

export function AuthForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState<ProfileDraft>({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 500,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r =
      mode === "login"
        ? await api("/api/auth/login", { method: "POST", body: { email, password } })
        : await api("/api/auth/signup", {
            method: "POST",
            body: { email, password, ...profile },
          });
    setBusy(false);
    if (!r.ok) {
      setError(
        r.error.code === "VALIDATION_ERROR"
          ? "Please check the fields (password: at least 8 characters)."
          : r.error.message,
      );
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <Tabs value={mode} onValueChange={(v) => setMode(v as "login" | "signup")}>
        <TabsList className="h-11 w-full rounded-full p-1">
          <TabsTrigger value="login" className="rounded-full">
            Sign in
          </TabsTrigger>
          <TabsTrigger value="signup" className="rounded-full">
            Create account
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          className="h-11 rounded-lg bg-card px-3.5 text-base md:text-sm"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          className="h-11 rounded-lg bg-card px-3.5 text-base md:text-sm"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {mode === "signup" && (
          <p className="text-xs text-muted-foreground">At least 8 characters.</p>
        )}
      </div>
      {mode === "signup" && (
        <div className="space-y-3 border-t pt-5">
          <p className="text-sm text-muted-foreground">
            Your diet, allergens and budget are checked on every order, by this site and by Genie.
          </p>
          <ProfileFields value={profile} onChange={setProfile} idPrefix="signup" />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} size="pill-lg" className="w-full">
        {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
      </Button>
    </form>
  );
}
