"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ALLERGENS, DIETS } from "@/lib/vocab";
import { api } from "../api";

const label = (s: string) => s.replace("_", " ").replace(/^./, (c) => c.toUpperCase());

/** Guests join with a name, diet and allergens; the server only offers them dishes that fit. */
export function JoinForm({
  token,
  restaurantName,
  closed,
  reason,
}: {
  token: string;
  restaurantName: string;
  closed: boolean;
  reason: string | null;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<string>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api<{ group_id: string }>("/api/groups/join", {
      method: "POST",
      body: { token, name, diet, allergens },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-md rounded-xl border bg-card p-6">
      <h1 className="text-fluid-h2 font-medium">Join the group order</h1>
      <p className="mt-1 text-sm text-muted-foreground">From {restaurantName}</p>
      {closed ? (
        <p role="alert" className="mt-4 text-sm" data-testid="join-closed">
          {reason}
        </p>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="g-name" className="text-sm font-medium">
              Your name
            </label>
            <input
              id="g-name"
              required
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border bg-background px-3"
            />
          </div>
          <div>
            <label htmlFor="g-diet" className="text-sm font-medium">
              Your diet
            </label>
            <select
              id="g-diet"
              value={diet}
              onChange={(e) => setDiet(e.target.value)}
              className="mt-1 h-11 w-full rounded-lg border bg-background px-3"
            >
              {DIETS.map((d) => (
                <option key={d} value={d}>
                  {label(d)}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Allergies</legend>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
              {ALLERGENS.map((a) => (
                <label key={a} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={allergens.includes(a)}
                    onChange={(e) =>
                      setAllergens((cur) =>
                        e.target.checked ? [...cur, a] : cur.filter((x) => x !== a),
                      )
                    }
                  />
                  {label(a)}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              You&apos;ll only be able to add dishes that fit your choices and the host&apos;s
              profile.
            </p>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="pill" className="w-full" disabled={busy}>
            {busy ? "Joining…" : "Join"}
          </Button>
        </form>
      )}
    </div>
  );
}
