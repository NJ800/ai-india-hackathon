"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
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

  const field = "mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm";
  return (
    <form onSubmit={submit} className="mt-8 space-y-4">
      <div role="tablist" className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-md py-1.5 ${mode === m ? "bg-white font-medium shadow-sm" : "text-neutral-600"}`}
          >
            {m === "login" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      <label className="block text-sm font-medium">
        Email
        <input
          className={field}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="block text-sm font-medium">
        Password
        <input
          className={field}
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {mode === "signup" && <ProfileFields value={profile} onChange={setProfile} />}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-md bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
      >
        {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
    </form>
  );
}
