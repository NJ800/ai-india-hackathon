"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, rupees, type Profile } from "../api";
import { allergenLabel, ProfileFields, type ProfileDraft } from "../profile-fields";

/** Profile summary with an inline editor (PUT /api/me) and sign-out. */
export function ProfileCard({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft>(profile);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    const r = await api("/api/me", { method: "PUT", body: draft });
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    setEditing(false);
    router.refresh();
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST", body: {} });
    router.replace("/login");
    router.refresh();
  }

  return (
    <section aria-labelledby="profile-h" className="rounded-lg border border-neutral-200 p-4">
      <h2 id="profile-h" className="flex items-center justify-between font-semibold">
        <span>Profile</span>
        <span className="flex gap-2 text-xs font-normal">
          {!editing && (
            <button type="button" className="underline" onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          <button type="button" className="underline" onClick={logout}>
            Sign out
          </button>
        </span>
      </h2>
      {!editing ? (
        <dl
          className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm"
          data-testid="profile"
        >
          <dt className="text-neutral-500">Diet</dt>
          <dd>{profile.diet}</dd>
          <dt className="text-neutral-500">Allergens</dt>
          <dd>
            {profile.allergens.length ? profile.allergens.map(allergenLabel).join(", ") : "none"}
          </dd>
          <dt className="text-neutral-500">City</dt>
          <dd>{profile.city}</dd>
          <dt className="text-neutral-500">Budget</dt>
          <dd>{rupees(profile.budget)} per order</dd>
        </dl>
      ) : (
        <div className="mt-3 space-y-3">
          <ProfileFields value={draft} onChange={setDraft} />
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={save}
              className="rounded-md bg-orange-600 px-3 py-1 text-sm text-white hover:bg-orange-700"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(profile);
                setEditing(false);
              }}
              className="rounded-md border border-neutral-300 px-3 py-1 text-sm"
            >
              Cancel
            </button>
          </div>
          <p className="text-xs text-neutral-500">
            Genie and every MCP client enforce these rules on the server.
          </p>
        </div>
      )}
    </section>
  );
}
